import type { ComboObservation, MayhemObservations, Observation, Round } from '@shared/mayhem'
import type { SeedBundle, SituationalAugmentEval } from '@shared/types'
import type { PairEvidence } from './augmentPairEvidence'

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

/** A triple replaces its overlapping pairs. Within a table prefer sample size, not peak win rate. */
export function jointObservation(
  bundle: SeedBundle,
  heroId: string,
  id: string,
  partners: readonly { id: string }[]
): PairEvidence | undefined {
  const data = observationsFor(bundle, heroId)
  if (!data || !partners.length) return
  function strongestSample(rows: ComboObservation[]) {
    let best: ComboObservation | undefined
    for (const row of rows) {
      const [ids, games, rate] = row
      if (best && (games < best[1] || (games === best[1] && rate >= best[2]))) continue
      if (ids.includes(id) && ids.every((k) => k === id || partners.some((a) => a.id === k)))
        best = row
    }
    return best
  }
  const triple = partners.length >= 2 ? strongestSample(data.trios) : undefined
  const row = triple ?? strongestSample(data.pairs)
  if (!row) return
  const [ids, games, winRate] = row
  const source = triple ? 'ARAMGG' : 'ARAMKit'
  const label = triple ? '三卡' : '双卡'
  const partnersText = ids
    .filter((key) => key !== id)
    .map((key) => bundle.augments[key].name)
    .join('、')
  const rows = triple ? data.trioSingles : data.overall
  const rates = ids
    .map((key) => single(rows, key))
    .filter((v): v is Observation => Boolean(v && v[1] >= 300))
  // Only selected combinations are published. Shrink towards zero and cap their influence.
  // A cross-region rate must never be compared to the domestic hero prior.
  const delta = rates.length === ids.length ? winRate - Math.max(...rates.map((r) => r[2])) : 0
  const reliability = games / (games + (triple ? 1500 : 700))
  const points = Math.min(triple ? 1.6 : 2.4, Math.max(-1.6, delta * 32)) * reliability
  const highlight = points >= 0.8 && games >= 500
  const sample: SituationalAugmentEval['comboSample'] = {
    ids,
    games,
    winRate,
    source,
    partial: ids.length < partners.length + 1
  }
  const suffix = triple ? '全球样本' : '同英雄样本'
  return {
    points,
    observed: true,
    sample,
    reason: `${source} ${label} · 搭配${partnersText}，${games} 场，胜率 ${(winRate * 100).toFixed(2)}%（${suffix}）`,
    comboName: highlight ? `${label}观测联动` : undefined,
    // Identifying the sample's partners never grants the keep bonus.
    partnerNames: partnersText
  }
}
