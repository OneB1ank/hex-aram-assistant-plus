import { describe, expect, it } from 'vitest'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import { makeDefaultCardSlots } from '../src/main/game/mockSimulator'
import {
  confirmAugmentChoice,
  observeAugmentOffer,
  setRerollBudget
} from '../src/main/game/augmentSelection'
import { evaluateRerollAdvice } from '../src/main/ai/rerollAdvisor'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { buildHudStateProjectionKey } from '../src/shared/hudProjection'
import type { SituationalAugmentEval } from '../src/shared/types'
import { mayhemFixture } from './helpers/mayhemFixture'

const seed = readSeedBundle()
const pool = (k: string) =>
  Object.values(seed.augments)
    .filter((a) => a.rarity === k && !seed.excludedAugmentIds?.includes(a.id))
    .map((a) => a.id)
const gold = pool('gold'),
  silver = pool('silver')
const makeCard = (
  augmentId: string,
  rankingScore: number,
  slot?: 0 | 1 | 2
): SituationalAugmentEval => ({
  augmentId,
  rankingScore,
  slotIndex: slot,
  ruleAdjustment: 0,
  primaryTag: '',
  hasConflict: false,
  isRecommendedPick: false,
  verdict: 'A',
  verdictLabel: '',
  situationReasons: [],
  statistics: {
    games: 4312,
    wins: 2156,
    observedWinRate: 0.5,
    smoothedWinRate: 0.5,
    lowSample: false,
    deltaFromHero: 0
  }
})
const offer = gold.slice(0, 3)
const start = () =>
  observeAugmentOffer(makeGameState({ myHeroId: '22' }), offer, makeDefaultCardSlots(offer))

describe('reroll accounting', () => {
  it('keeps only confirmed replacements in the round and protects a spent slot even after a re-read', () => {
    const s = start()
    const nextIds = [gold[3], ...offer.slice(1)]
    const slots = makeDefaultCardSlots(nextIds)
    const manual = setRerollBudget(s, s.augmentSelection!.offerId, 3, true)
    expect(manual.upgradeFirstReroll).toBe(true)
    expect(buildHudStateProjectionKey(manual, false)).not.toBe(
      buildHudStateProjectionKey(setRerollBudget(s, s.augmentSelection!.offerId, 3), false)
    )
    const ocr = observeAugmentOffer(manual, nextIds, slots)
    expect(ocr.seenAugmentIds ?? []).toEqual([])
    const paid = observeAugmentOffer(manual, nextIds, slots, undefined, [0, 0])
    expect(paid.augmentSelection?.spentSlots).toEqual([0])
    expect(paid.seenAugmentIds).toContain(gold[0])
    const third = [gold[4], ...offer.slice(1)]
    const reread = observeAugmentOffer(paid, third, makeDefaultCardSlots(third), undefined, [0])
    expect(reread.augmentSelection?.rerolls).toEqual({ remaining: 2, observed: 1 })
    const picked = confirmAugmentChoice(paid, seed, gold[3], paid.augmentSelection!.offerId)
    const fresh = observeAugmentOffer(
      { ...picked, currentLevel: 7 },
      third,
      makeDefaultCardSlots(third)
    )
    expect(fresh.augmentSelection?.spentSlots ?? []).toEqual([])
    expect(fresh.seenAugmentIds).toEqual(expect.arrayContaining([...offer, gold[3]]))
    expect(fresh.upgradeFirstReroll).toBe(true)
    const skipped = observeAugmentOffer(
      { ...manual, currentLevel: 7 },
      third,
      makeDefaultCardSlots(third),
      undefined,
      [0]
    )
    expect(skipped.augmentSelection?.rerolls).toBeUndefined()
  })
  it('uses the best retained option for one replacement, without counting the discarded card', () => {
    const candidates = [
      makeCard(gold[0], 42, 0),
      makeCard(gold[1], 39, 1),
      makeCard(gold[2], 30, 2)
    ]
    const refs = [30, 45, 50, 55, 100].map((v, i) => makeCard(gold[i + 3], v))
    const result = evaluateRerollAdvice(seed, [], candidates, refs, 2, {
      spentSlots: [1],
      seenAugmentIds: [gold[7]]
    })
    expect(result.rerollAdvice?.referencePoolSize).toBe(4)
    expect(result.annotatedCandidates[1].rerollAction).not.toBe('reroll')
    expect(result.annotatedCandidates[1].rerollReason).toContain('已刷')
    expect(result.annotatedCandidates[2].rerollGain).toBe(6)
    expect(result.annotatedCandidates[0].rerollGain).toBe(5.25)
    expect(result.rerollAdvice?.suggestedRerollIds[0]).toBe(gold[2])
    expect(result.rerollAdvice?.estimate?.gain).toBe(6)
    expect(result.rerollAdvice?.limitation).toContain('等权')
    expect(result.rerollAdvice?.summary).not.toMatch(/胜率|%/)
    expect(
      evaluateRerollAdvice(seed, [], candidates, refs, 0).rerollAdvice?.estimate
    ).toBeUndefined()
  })
  it('only projects one conditional replacement for unknown budgets or a first upgrade', () => {
    const cards = [makeCard(silver[0], 19, 0), makeCard(silver[1], 15, 1)]
    const refs = gold.slice(0, 7).map((id) => makeCard(id, 56))
    const unknown = evaluateRerollAdvice(seed, [], cards, refs, undefined, { upgradeFirst: true })
    expect(unknown.rerollAdvice?.summary).toContain('次数未知')
    expect(unknown.rerollAdvice?.shouldReroll).toBe(false)
    const two = evaluateRerollAdvice(seed, [], cards, refs, 2, { upgradeFirst: true })
    expect(two.rerollAdvice?.suggestedRerollIds).toEqual([silver[1]])
  })
  it('applies upgraded tiers only to a confirmed first roll and falls back on short pools', () => {
    const cards = [makeCard(silver[0], 19, 0), makeCard(silver[1], 15, 1)]
    const refs = [
      ...gold.slice(0, 6).map((id) => makeCard(id, 56)),
      ...silver.slice(2, 7).map((id) => makeCard(id, 42))
    ]
    const first = evaluateRerollAdvice(seed, [], cards, refs, 2, { upgradeFirst: true })
    expect(first.rerollAdvice?.poolAverageScore).toBe(56)
    expect(first.rerollAdvice?.estimate?.rarityLabel).toBe('黄金')
    expect(first.rerollAdvice?.estimate?.upgraded).toBe(true)
    const following = evaluateRerollAdvice(seed, [], cards, refs, 1, {
      upgradeFirst: true,
      spentSlots: [0]
    })
    expect(following.rerollAdvice?.poolAverageScore).toBe(42)
    expect(following.rerollAdvice?.suggestedRerollIds).toEqual([silver[1]])
    const short = evaluateRerollAdvice(seed, [], cards, refs.slice(0, 3), 2, { upgradeFirst: true })
    expect(short.rerollAdvice?.estimate).toBeUndefined()
    expect(short.rerollAdvice?.suggestedRerollIds).toHaveLength(0)
  })
  it('uses reliable same-round published references and skips scoring exhausted offers', () => {
    const view = mayhemFixture(seed)
    const eligible = seed.heroAugments['22']
      .filter(([id, n]) => gold.includes(id) && n > 5000 && !offer.includes(id))
      .slice(0, 10)
    view.mayhem.stages[1] = eligible.map(([id, n]) => [id, n, 0.5])
    const result = computeLocalTacticalAdvice(view, start(), '22')
    expect(result.rerollAdvice?.estimateBasis).toBe('round')
    expect(result.rerollAdvice?.referencePoolSize).toBeLessThanOrEqual(eligible.length)
    const s = start()
    const none = computeLocalTacticalAdvice(
      view,
      setRerollBudget(s, s.augmentSelection!.offerId, 0),
      '22'
    )
    expect(none.rerollAdvice?.suggestedRerollIds).toEqual([])
    expect(none.rerollAdvice?.referencePoolSize).toBe(0)
  })
})

it('reports the basis for the actual reroll target even when another tier has the best retained card', () => {
  const keep = { ...makeCard(gold[0], 70, 0), isRecommendedPick: true }
  const weak = makeCard(silver[0], 30, 1)
  const refs = [
    ...gold.slice(1, 7).map((id) => makeCard(id, 70)),
    ...silver.slice(1, 7).map((id) => makeCard(id, 61)),
    makeCard(silver[7], 94)
  ]
  const answer = evaluateRerollAdvice(seed, [], [keep, weak], refs, 2, {
    roundIds: new Set(silver.slice(1, 8))
  })
  expect(answer.rerollAdvice?.estimate?.augmentId).toBe(weak.augmentId)
  expect(answer.rerollAdvice?.estimateBasis).toBe('round')
  expect(answer.rerollAdvice?.estimate?.count).toBe(7)
})
it('keeps the summary in agreement with the best reliable card and never promises a payable reroll after a direct lock', () => {
  const first = { ...makeCard(gold[0], 78, 0), isRecommendedPick: true }
  const second = { ...makeCard(gold[1], 35, 1), comboName: '机制提示' }
  const weak = { ...makeCard(gold[2], 25, 2), hasConflict: true }
  const answer = evaluateRerollAdvice(
    seed,
    [],
    [first, second, weak],
    gold.slice(3, 10).map((id) => makeCard(id, 53)),
    2
  )
  expect(answer.rerollAdvice?.summary).toContain(seed.augments[first.augmentId].name)
  expect(answer.rerollAdvice?.suggestedRerollIds).toEqual([])
  expect(answer.annotatedCandidates.some((c) => c.rerollAction === 'reroll')).toBe(false)
})
