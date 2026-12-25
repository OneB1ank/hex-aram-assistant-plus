import type {
  AugmentRarity,
  GameLiveState,
  HeroAugmentStat,
  HeroDetailGuide,
  SeedBundle
} from '@shared/types'
import { smoothWinRate } from '../data/synergyEngine'
import { stageObservation } from './mayhemEvidence'
import { cnRate } from '../data/cnPriorCalibration'

export function currentAugmentStage(state: GameLiveState): '1' | '2' | '3' | '4' {
  const fallback =
    state.currentLevel >= 15 ? 4 : state.currentLevel >= 11 ? 3 : state.currentLevel >= 7 ? 2 : 1
  const pickedCount = new Set(state.pickedAugmentIds).size
  return String(Math.min(4, pickedCount > 0 ? pickedCount + 1 : fallback)) as '1' | '2' | '3' | '4'
}

/** Scope the peer statistics to one evaluation. A new catalog or exclusion list takes
 * effect on the next call, without keeping a second copy of every hero's guide alive. */
export function createPeerLookup(bundle: SeedBundle, guide: HeroDetailGuide) {
  const groups = new Map<
    AugmentRarity,
    { median: number; ranks: Map<string, number>; total: number }
  >()
  return (rarity: AugmentRarity) => {
    const cached = groups.get(rarity)
    if (cached) return cached
    const counts: number[] = []
    const ranks = new Map<string, number>()
    for (const peer of guide.augments) {
      const id = peer.augmentId
      if (bundle.augments[id]?.rarity !== rarity || bundle.excludedAugmentIds?.includes(id))
        continue
      counts.push(peer.games)
      // Ranking follows guide order, independent of the sample-size sort below.
      if (!ranks.has(id)) ranks.set(id, counts.length)
    }
    counts.sort((a, b) => a - b)
    const total = counts.length
    const median = total
      ? (counts[Math.floor((total - 1) / 2)] + counts[Math.floor(total / 2)]) / 2
      : 0
    const group = { median, ranks, total }
    groups.set(rarity, group)
    return group
  }
}

type CountRow = [string, number, number]

// With three or four offers, a short scan avoids constructing two additional
// tables. A reroll comparison can score the entire pool, so index those rows once.
function rowsById(rows: CountRow[] | undefined, size: number, minimum = 0) {
  if (!rows?.length) return () => undefined
  if (size <= 4)
    return (id: string) => rows.find((row) => row[0] === id && (!minimum || row[1] >= minimum))
  const index = new Map<string, CountRow>()
  for (const row of rows) {
    if ((!minimum || row[1] >= minimum) && !index.has(row[0])) index.set(row[0], row)
  }
  return (id: string) => index.get(id)
}

export function prepareRoundRows(
  bundle: SeedBundle,
  heroId: string,
  stage: ReturnType<typeof currentAugmentStage>,
  size: number
) {
  return {
    stage,
    byStage: rowsById(bundle.heroAugmentStages?.[heroId]?.[stage], size, 30),
    high: rowsById(bundle.heroAugmentsHigh?.[heroId], size)
  }
}

/** Stage counts blend with the all-stage prior; no synthetic observations are created. */
export function scoringBaseline(
  bundle: SeedBundle,
  state: GameLiveState,
  heroId: string,
  id: string,
  guide: HeroDetailGuide,
  stat?: HeroAugmentStat,
  lookup = createPeerLookup(bundle, guide),
  round = prepareRoundRows(bundle, heroId, currentAugmentStage(state), 1)
) {
  const stage = round.stage
  const row = round.byStage(id)
  const rarity = bundle.augments[id].rarity
  const { median, ranks, total } = lookup(rarity)
  const relative = median > 0 ? (stat?.games ?? 0) / median : 1
  const extraPrior = relative < 0.15 ? median * 0.15 * (1 - relative / 0.15) : 0
  const calibrated = bundle.cnCalibratedWinRates?.[`augment:${heroId}:${id}`]
  const allRaw =
    extraPrior && stat
      ? calibrated === undefined
        ? smoothWinRate(stat.wins, stat.games, guide.hero.smoothedWinRate, 200 + extraPrior)
        : (calibrated * stat.games + guide.hero.smoothedWinRate * extraPrior) /
          (stat.games + extraPrior)
      : (stat?.smoothedWinRate ?? guide.hero.smoothedWinRate)

  // Gently blend top-5% high-band relative winrate lift when sample is trustworthy (games >= 150).
  const highRow = round.high(id)
  const highHeroBase = bundle.heroBaseRatesHigh?.[heroId]
  let all = allRaw
  let highBandSignal: { highGames: number; highDelta: number; allDelta: number } | undefined
  if (
    stat &&
    bundle.meta.activeBand !== 'high' &&
    highRow &&
    highRow[1] >= 150 &&
    highHeroBase !== undefined
  ) {
    const highSmoothed = smoothWinRate(highRow[2], highRow[1], highHeroBase, 200)
    const highDelta = highSmoothed - highHeroBase
    const allDelta = allRaw - guide.hero.smoothedWinRate
    const highWeight = 0.3 * (highRow[1] / (highRow[1] + 300))
    all = Math.max(0.05, Math.min(0.95, allRaw + (highDelta - allDelta) * highWeight))
    highBandSignal = { highGames: highRow[1], highDelta, allDelta }
  }

  const roundSample = row || !stat ? undefined : stageObservation(bundle, heroId, id, stage)
  const weight = row ? row[1] / (row[1] + 300) : 0
  const rate = row
    ? all * (1 - weight) +
      cnRate(bundle, `stage:${heroId}:${stage}:${id}`, smoothWinRate(row[2], row[1], all)) * weight
    : roundSample
      ? Math.min(0.99, Math.max(0.01, all + roundSample.shift))
      : all
  const rank = ranks.get(id)
  const label = { prismatic: '棱彩', gold: '黄金', silver: '白银' }[rarity]
  return {
    baseline: rate * 100,
    hasStage: Boolean(row || roundSample),
    roundSample,
    highBandSignal,
    rarityRank: rank !== undefined ? { rank, total, label } : undefined
  }
}
