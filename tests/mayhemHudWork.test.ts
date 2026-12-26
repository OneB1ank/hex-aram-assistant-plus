import { describe, it, expect } from 'vitest'
import { createSimulatorScene, makeDefaultCardSlots } from '../src/main/game/mockSimulator'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { adviceContextKey } from '../src/renderer/src/features/hud/hudPresentation'
import { buildHudStateProjectionKey } from '../src/shared/hudProjection'
import { buildHudAdviceRenderKey } from '../src/shared/hudAdviceProjection'
import { makeGameState } from './helpers/regressionFixtures'
import { mayhemFixture } from './helpers/mayhemFixture'

const seed = mayhemFixture()
const hero = '22'
const live = makeGameState({
  myHeroId: hero,
  connectionMode: 'live-in-game',
  allyHeroIds: [hero, '63', '32', '101', '51'],
  enemyHeroIds: ['36', '154', '238', '16', '53'],
  pickedAugmentIds: ['1373'],
  currentLevel: 7,
  currentItemIds: ['4005']
})
describe('HUD workload follows visible panels', () => {
  it('keeps full scoring and reroll results for all slots while omitting unused equipment and draft UI', () => {
    for (const cards of [
      ['2087', '1030', '1068'],
      ['2087', '1030', '1068', '1079']
    ]) {
      const state = {
        ...live,
        candidateAugmentIds: cards,
        cardSlots: makeDefaultCardSlots(cards),
        isDead: true
      }
      const full = computeLocalTacticalAdvice(seed, state, hero)
      const hud = computeLocalTacticalAdvice(seed, state, hero, { forHud: true, drawerOpen: false })
      expect(hud.situationalCandidates).toEqual(full.situationalCandidates)
      expect(hud.rerollAdvice).toEqual(full.rerollAdvice)
      expect(hud.situationalCandidates[0].comboSample?.games).toBe(53036)
      expect(hud.immediateNextItem).toBeNull()
      expect(hud.dynamicBuildPlan).toEqual([])
      expect(hud.availableArchetypes).toEqual([])
      expect(hud.champSelectBrief).toBeUndefined()
      expect(hud.anvilFocus).toBeUndefined()
      expect(full.dynamicBuildPlan.length).toBeGreaterThan(0)
    }
  })
  it('drops stale, missing and already taken cards before choosing or recommending a refresh', () => {
    const cards = ['2087', '1030', '1079', '1068']
    const state = {
      ...live,
      pickedAugmentIds: ['1030'],
      candidateAugmentIds: cards,
      cardSlots: makeDefaultCardSlots(cards).slice(1)
    }
    const result = computeLocalTacticalAdvice(seed, state, hero, { forHud: true })
    expect(result.situationalCandidates.map((c) => c.augmentId)).toEqual(['1079', '1068'])
    expect(result.rerollAdvice?.summary).not.toMatch(/大法师|尤里卡/)
    expect(result.situationalCandidates.filter((c) => c.isRecommendedPick)).toHaveLength(1)
    const blank = computeLocalTacticalAdvice(seed, { ...state, cardSlots: [] }, hero, {
      forHud: true
    })
    expect(blank.situationalCandidates).toEqual([])
    expect(blank.rerollAdvice).toBeNull()
  })
  it('ties the visible offer to the current picks, slots and remaining rerolls', () => {
    const cards = ['2087', '1030', '1079']
    const state = { ...live, candidateAugmentIds: cards, cardSlots: makeDefaultCardSlots(cards) }
    const key = adviceContextKey(state, hero)
    for (const change of [
      { pickedAugmentIds: ['1373', '2018'] },
      { cardSlots: state.cardSlots.slice(1) },
      { candidateAugmentIds: cards.slice(1) },
      { upgradeFirstReroll: true }
    ]) {
      expect(adviceContextKey({ ...state, ...change }, hero)).not.toBe(key)
    }
    expect(adviceContextKey({ ...state, currentGold: 1 }, hero)).toBe(key)
  })
  it('updates the open shop when gold changes and never invents missing gold', () => {
    const dead = { ...live, isDead: true, currentGold: 800 }
    const rich = { ...dead, currentGold: 5000 }
    const options = { forHud: true, drawerOpen: true }
    expect(buildHudStateProjectionKey(dead, false)).toBe(buildHudStateProjectionKey(rich, false))
    expect(buildHudStateProjectionKey(dead, true)).not.toBe(buildHudStateProjectionKey(rich, true))
    const plan = computeLocalTacticalAdvice(seed, rich, hero, options)
    expect(plan.fountainShopping).toMatchObject({ currentGold: 5000, canCompleteNow: true })
    const missing = computeLocalTacticalAdvice(
      seed,
      { ...rich, goldUnavailable: true },
      hero,
      options
    )
    expect(missing.fountainShopping).toBeUndefined()
    expect(missing.immediateNextItem?.affordableNow).toBe(false)
    expect(missing.goldUnavailable).toBe(true)
  })
  it('keeps draft coverage without doing live shopping', () => {
    const state = createSimulatorScene('champ-select', seed)
    const full = computeLocalTacticalAdvice(seed, state, state.myHeroId)
    const hud = computeLocalTacticalAdvice(seed, state, state.myHeroId, { forHud: true })
    expect(hud.champSelectBrief).toEqual(full.champSelectBrief)
    expect(hud.champSelectBrief?.lineup).toBeDefined()
    expect(hud.immediateNextItem).toBeNull()
    expect(hud.dynamicBuildPlan).toEqual([])
    expect(hud.anvilFocus).toBeUndefined()
  })
  it('retains the same visible next item and only adds purchase observations on opening the drawer', () => {
    const spellBuild = { ...live, pickedAugmentIds: ['1373', '1030'] }
    const closed = computeLocalTacticalAdvice(seed, spellBuild, hero, { forHud: true })
    const open = computeLocalTacticalAdvice(seed, spellBuild, hero, {
      forHud: true,
      drawerOpen: true
    })
    expect(open.route.style).toBe('AP')
    expect(open.dynamicBuildPlan.length).toBeGreaterThan(1)
    expect(open.champSelectBrief).toBeUndefined()
    expect(closed.champSelectBrief).toBeUndefined()
    expect(buildHudAdviceRenderKey(closed, spellBuild, false)).toBe(
      buildHudAdviceRenderKey(open, spellBuild, false)
    )
    expect(closed.purchaseOptions).toBeUndefined()
    expect(open.purchaseOptions?.[0]).toMatchObject({ itemId: '3118', games: 119416 })
    expect(buildHudAdviceRenderKey(open, spellBuild, true)).not.toBe(
      buildHudAdviceRenderKey({ ...open, purchaseOptions: undefined }, spellBuild, true)
    )
    expect(JSON.stringify(closed).length).toBeLessThan(JSON.stringify(open).length)
  })
})
