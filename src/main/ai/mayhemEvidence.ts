import type { ComboObservation, MayhemObservations, Observation, Round } from '@shared/mayhem'
import type { SeedBundle, SituationalAugmentEval } from '@shared/types'
import type { PairEvidence } from './augmentPairEvidence'

// A hero can have over a thousand pairs. Index once and release it with the hero's LRU entry.
const pairTables = new WeakMap<ComboObservation[], Map<string, ComboObservation>>()
function lookupPair(rows: ComboObservation[], a: string, b: string) {
  let table = pairTables.get(rows)
  if (!table) {
    table = new Map(rows.map((row) => [row[0].join('-'), row]))
    pairTables.set(rows, table)
  }
  return table.get(a < b ? a + '-' + b : b + '-' + a)
}

const singleTables = new WeakMap<Observation[], Map<string, Observation>>()

function single(rows: Observation[], id: string) {
  let table = singleTables.get(rows)
  if (!table) {
    table = new Map(rows.map((row) => [row[0], row]))
    singleTables.set(rows, table)
  }
  return table.get(id)
}

export function observationsFor(
  bundle: SeedBundle,
  heroId: string
): MayhemObservations | undefined {
  const data = bundle.mayhem
  return data?.heroId === heroId &&
    data.source.patch === bundle.meta.patch &&
    data.source.mode === bundle.meta.mode &&
    bundle.meta.activeBand !== 'high'
    ? data
    : undefined
}

export function stageObservation(bundle: SeedBundle, heroId: string, id: string, stage: Round) {
  const data = observationsFor(bundle, heroId)
  if (!data) return
  const byStage = single(data.stages[stage], id)
  const overall = single(data.overall, id)
  if (!byStage || !overall || byStage[1] < 100 || overall[1] < byStage[1]) return
  // Transfer the same-source *difference*, not an absolute rate from another cohort.
  const [, games, winRate] = byStage
  const shift = Math.min(0.025, Math.max(-0.025, ((winRate - overall[2]) * games) / (games + 800)))
  return { stage, games, winRate, shift }
}

export function bandObservation(bundle: SeedBundle, heroId: string, id: string) {
  const data = observationsFor(bundle, heroId)
  if (!data || data.source.seq !== bundle.meta.seq) return
  const row = data.bands.find((row) => row[0] === id)
  if (row) return { highGames: row[1], casualGames: row[2], highLift: row[3], casualLift: row[4] }
}

/** Pick one calibrated observation. An overlapping subset is context, never another vote. */
export function jointObservation(
  bundle: SeedBundle,
  heroId: string,
  id: string,
  partners: readonly { id: string }[]
): PairEvidence | undefined {
  const data = observationsFor(bundle, heroId)
  if (!data || !partners.length) return
  type Match = {
    sample: NonNullable<SituationalAugmentEval['comboSample']>
    points: number
    calibrated: boolean
    reliability: number
  }
  function choose(
    best: Match | undefined,
    row: ComboObservation,
    triple: boolean,
    resg = false
  ): Match | undefined {
    const [ids, games, winRate] = row
    if (!ids.includes(id) || !ids.every((k) => k === id || partners.some((a) => a.id === k)))
      return best
    const singles = triple ? data!.trioSingles : resg ? data!.resg!.singles : data!.overall
    const rates = ids.map((k) => single(singles, k))
    const calibrated = rates.every((v) => v && v[1] >= 300)
    const delta = calibrated ? winRate - Math.max(...rates.map((v) => v![2])) : 0
    const reliability = games / (games + (triple ? 1500 : 700))
    const points = Math.min(triple ? 1.6 : 2.4, Math.max(-1.6, delta * 32)) * reliability
    if (best) {
      if (best.calibrated !== calibrated) {
        if (best.calibrated) return best
      } else if (best.reliability !== reliability) {
        if (best.reliability > reliability) return best
      } else if (
        best.sample.winRate < winRate ||
        (best.sample.winRate === winRate && best.sample.ids.join(',') <= ids.join(','))
      )
        return best
    }
    return {
      sample: {
        ids,
        games,
        winRate,
        source: triple ? 'ARAMGG' : resg ? 'ResG' : 'ARAMKit',
        partial: ids.length < partners.length + 1
      },
      points,
      calibrated,
      reliability
    }
  }
  let pair: Match | undefined
  let trio: Match | undefined
  for (const row of data.pairs) pair = choose(pair, row, false)
  if (data.resg)
    for (const partner of partners) {
      const row = lookupPair(data.resg.pairs, id, partner.id)
      if (row) pair = choose(pair, row, false, true)
    }
  if (partners.length >= 2) for (const row of data.trios) trio = choose(trio, row, true)
  const primary =
    !pair ||
    (trio &&
      (trio.calibrated !== pair.calibrated ? trio.calibrated : trio.reliability > pair.reliability))
      ? trio
      : pair
  if (!primary) return
  const other = primary === pair ? trio : pair
  const { sample, points } = primary
  const { ids, source, games, winRate } = sample
  const label = ids.length === 3 ? '三卡' : '双卡'
  const partnerNames = ids
    .filter((key) => key !== id)
    .map((key) => bundle.augments[key].name)
    .join('、')
  const opposed = other && other.sample.games >= 500 && other.points < 0
  const highlight = points >= 0.8 && games >= 500 && !opposed
  const extra = other
    ? '；另有' + (other === trio ? '三卡' : '双卡') + other.sample.games + '场，仅展示'
    : ''
  const warning = !primary.calibrated ? '，单卡基准不足，未加分' : games < 500 ? '，小样本' : ''
  return {
    points,
    observed: true,
    sample,
    secondary: other?.sample,
    reason: `${source} ${label} · 搭配${partnerNames}，${games} 场，胜率 ${(winRate * 100).toFixed(2)}%${warning}${extra}`,
    comboName: highlight ? `${label}观测联动` : undefined,
    partnerNames
  }
}
