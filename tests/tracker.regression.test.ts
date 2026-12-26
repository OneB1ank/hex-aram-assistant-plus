import { describe, it, expect } from 'vitest'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import { makeDefaultCardSlots } from '../src/main/game/mockSimulator'
import {
  observeAugmentOffer,
  setRerollBudget,
  confirmAugmentChoice
} from '../src/main/game/augmentSelection'
import { evaluateRerollAdvice } from '../src/main/ai/rerollAdvisor'
import { EnemyInventory } from '../src/main/game/enemyInventory'
import { analyzeMatchContext } from '../src/main/ai/matchContext'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { buildHudStateProjectionKey } from '../src/shared/hudProjection'
import { buildHudAdviceRenderKey } from '../src/shared/hudAdviceProjection'
import type { SituationalAugmentEval, EnemyPlayerLiveInfo } from '../src/shared/types'

const seed = readSeedBundle()
const ids = Object.values(seed.augments)
  .filter((a) => a.rarity === 'gold')
  .slice(0, 10)
  .map((a) => a.id)
const card = (n: number, rankingScore: number): SituationalAugmentEval => ({
  augmentId: ids[n],
  rankingScore,
  hasConflict: false,
  ruleAdjustment: 0,
  isRecommendedPick: false,
  primaryTag: '',
  verdict: 'A',
  verdictLabel: 'A',
  situationReasons: [],
  statistics: {
    games: 4000,
    wins: 2000,
    deltaFromHero: 0,
    lowSample: false,
    observedWinRate: 0.5,
    smoothedWinRate: 0.5
  }
})
const pool = ids.slice(3).map((_, i) => card(i + 3, 20))

describe('reroll decisions', () => {
  it('requires explicit replacement evidence and resets on a new round', () => {
    const initial = ids.slice(0, 3)
    const state = observeAugmentOffer(
      makeGameState({ connectionMode: 'live-in-game' }),
      initial,
      makeDefaultCardSlots(initial)
    )
    const token = state.augmentSelection!.offerId
    expect(setRerollBudget(state, 'stale', 1)).toBe(state)
    expect(setRerollBudget(state, token, -1)).toBe(state)
    const manual = setRerollBudget(state, token, 2)
    expect(buildHudStateProjectionKey(manual, false)).not.toBe(
      buildHudStateProjectionKey(state, false)
    )
    const next = [ids[4], ...initial.slice(1)]
    const slots = makeDefaultCardSlots(next)
    const ocr = observeAugmentOffer(manual, next, slots)
    expect(ocr.augmentSelection?.rerolls).toEqual({ observed: 0, remaining: 2 })
    const rolled = observeAugmentOffer(manual, next, slots, undefined, [0, 0])
    expect(rolled.augmentSelection?.rerolls).toEqual({ observed: 1, remaining: 1 })
    const unchanged = observeAugmentOffer(rolled, next, slots, undefined, [0])
    expect(unchanged.augmentSelection?.rerolls?.remaining).toBe(1)
    const picked = confirmAugmentChoice(rolled, seed, next[0], rolled.augmentSelection!.offerId)
    const fresh = observeAugmentOffer(
      { ...picked, currentLevel: 7 },
      initial,
      makeDefaultCardSlots(initial)
    )
    expect(fresh.augmentSelection?.rerolls).toBeUndefined()
  })
  it('ignores unknown and low samples, protects the final roll and never recommends spending zero', () => {
    const cards = [card(0, 12), card(1, 9), card(2, 8)]
    const advise = (n?: number) => evaluateRerollAdvice(seed, [], cards, pool, n)
    expect(advise(3).rerollAdvice?.suggestedRerollIds).toHaveLength(3)
    expect(advise().rerollAdvice?.suggestedRerollIds).toEqual([ids[2]])
    expect(advise().rerollAdvice?.shouldReroll).toBe(false)
    expect(advise().rerollAdvice?.summary).toContain('若有刷新')
    expect(advise(0).annotatedCandidates.some((c) => c.rerollAction === 'reroll')).toBe(false)
    expect(advise(0).rerollAdvice?.shouldReroll).toBe(false)
    cards[1].hasConflict = true
    expect(advise(1).rerollAdvice?.suggestedRerollIds).toEqual([ids[1]])
    cards[0].rankingScore = 25
    expect(advise(1).rerollAdvice?.suggestedRerollIds).toEqual([])
    cards[2].statistics!.lowSample = true
    cards[0].statistics = null
    expect(advise(2).rerollAdvice?.suggestedRerollIds).toEqual([ids[1]])
  })
})
const enemy = (itemIds: string[], heroId = '222'): EnemyPlayerLiveInfo => ({
  heroId,
  itemIds,
  kills: 0,
  deaths: 0,
  assists: 0,
  isFedBoss: false
})
describe('enemy purchases', () => {
  it('does not invent buys on entry, reorder, transient blanks, sale, missing roster or game reset', () => {
    const tracker = new EnemyInventory()
    const tick = (time: number, items: string[], key = 'g') =>
      tracker.observe(key, time, [enemy(items)])
    expect(tick(120, ['1011', '1011']).purchases).toEqual([])
    expect(tick(122, []).players[0].itemIds).toHaveLength(2)
    expect(tick(124, ['1011', '1011']).purchases).toEqual([])
    expect(tick(126, ['3075', '1011']).purchases).toEqual([])
    const event = tick(128, ['1011', '3075']).purchases
    expect(event).toEqual([{ heroId: '222', itemId: '3075', atSec: 128 }])
    expect(tick(130, ['3075', '1011']).purchases).toEqual(event)
    tick(132, ['1011'])
    expect(tick(134, ['1011']).purchases).toEqual([])
    tracker.observe('g', 136, [])
    expect(tick(138, ['3075']).purchases).toEqual([])
    expect(tick(140, ['3156'], 'h').purchases).toEqual([])
    expect(tick(1, ['2504'], 'h').purchases).toEqual([])
  })
  it('distinguishes multiple copies and expires the note', () => {
    const tracker = new EnemyInventory()
    const tick = (t: number, items: string[]) => tracker.observe('g', t, [enemy(items)])
    tick(1, ['1011'])
    tick(2, ['1011', '1011'])
    expect(tick(3, ['1011', '1011']).purchases).toHaveLength(1)
    expect(tick(184, ['1011', '1011']).purchases).toEqual([])
  })
  it('updates an actual AP build against stacked MR without mistaking armor for MR', () => {
    const make = (items: string[]) =>
      makeGameState({
        connectionMode: 'live-in-game',
        isDead: true,
        currentLevel: 13,
        myHeroId: '1',
        allyHeroIds: ['1', '22', '222', '67', '51'],
        currentItemIds: ['3118', '3020', '3089'],
        enemyPlayers: [enemy(items)],
        enemyHeroIds: ['222'],
        enemyPurchases: [{ heroId: '222', itemId: '2504', atSec: 603 }]
      })
    const armored = make(['3075', '3143'])
    const mr = make(['2504', '3156'])
    expect(analyzeMatchContext(seed, armored, '1').relevantResistance).toBe(false)
    expect(analyzeMatchContext(seed, mr, '1').relevantResistance).toBe(true)
    const before = computeLocalTacticalAdvice(seed, armored, '1')
    const after = computeLocalTacticalAdvice(seed, mr, '1')
    const plan = (a: typeof after) =>
      a.dynamicBuildPlan.filter((s) => !s.owned).map((s) => s.itemId)
    expect(plan(after)).toContain('3135')
    expect(plan(before)).not.toContain('3135')
    expect(after.enemyPurchaseNote).toContain('10:03')
    expect(after.enemyPurchaseNote).toContain(seed.items['2504'].name)
    expect(plan(after)).not.toEqual(plan(before))
    expect(after.enemyPurchaseNote).toContain('应对')
    expect(buildHudAdviceRenderKey(after, mr, true)).not.toBe(
      buildHudAdviceRenderKey({ ...after, enemyPurchaseNote: undefined }, mr, true)
    )
  })
})
