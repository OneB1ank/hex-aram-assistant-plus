import { describe, expect, it } from 'vitest'
import type { GameLiveState, SeedBundle } from '../src/shared/types'
import { analyzeMatchContext } from '../src/main/ai/matchContext'
import { evaluateSituationalAugments } from '../src/main/ai/augmentScoring'
import { evaluatePairs } from '../src/main/ai/augmentPairEvidence'
import { currentAugmentStage } from '../src/main/ai/scoringBaseline'
import { planDynamicItems } from '../src/main/ai/dynamicItemPlanner'
import { counterSuggestions } from '../src/main/ai/counterItemPlanner'
import { routeId } from '../src/main/ai/buildProfiles'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const seed = readSeedBundle()
const player = (heroId: string, itemIds: string[], kills = 0) => ({
  heroId,
  itemIds,
  kills,
  deaths: 0,
  assists: 0,
  isFedCarry: false,
  isFedBoss: false
})
function evaluate(ids: string[], bundle: SeedBundle = seed, candidates = ['1048']) {
  const state = makeGameState({ myHeroId: '99', pickedAugmentIds: ids })
  const ctx = analyzeMatchContext(bundle, state, '99')
  return evaluateSituationalAugments(bundle, state, '99', ctx.threatRadar, candidates, null, ctx)
}
describe('picked augment evidence', () => {
  it('counts each distinct partner once and caps diminishing rule bonuses', () => {
    const evidence = (ids: string[]) =>
      evaluatePairs(
        seed,
        analyzeMatchContext(seed, makeGameState({ myHeroId: '12', pickedAugmentIds: ids }), '12'),
        seed.augments['1018']
      )!
    const two = evidence(['1041', '1353'])
    expect(two.points).toBeGreaterThan(evidence(['1041']).points)
    expect(two.points).toBeLessThanOrEqual(2.8)
    expect(two.reason).toContain('歌利亚巨人')
    expect(two.reason).toContain('坦克引擎')
    expect(two).toEqual(evidence(['1353', '1041', '1353', '1018']))
    expect(currentAugmentStage(makeGameState({ pickedAugmentIds: ['1041', '1041'] }))).toBe('2')
  })
  it('changes the recommended pick for otherwise similar cards and leaves sparse samples ineligible', () => {
    const guide = buildHeroDetailGuide(seed, '99')!
    const stat = guide.augments.find((a) => a.augmentId === '1048')!
    const bundle = { ...seed, heroAugmentsHigh: undefined }
    const run = (pickedAugmentIds: string[], games = 50000) => {
      const state = makeGameState({ myHeroId: '99', pickedAugmentIds })
      const ctx = analyzeMatchContext(bundle, state, '99')
      const augments = [
        { ...stat, games, smoothedWinRate: 0.5 },
        { ...stat, augmentId: '1038', games: 50000, smoothedWinRate: 0.51 }
      ]
      return evaluateSituationalAugments(
        bundle,
        state,
        '99',
        ctx.threatRadar,
        ['1048', '1038'],
        { ...guide, augments },
        ctx
      )
    }
    expect(run([])[1].isRecommendedPick).toBe(true)
    expect(run(['1047', '1077'])[0].isRecommendedPick).toBe(true)
    expect(run(['1047', '1077'], 50)[0].isRecommendedPick).toBe(false)
  })
  it('uses signed double-card observations instead of stacking a matching mechanism twice', () => {
    const loss = { augmentIds: ['1047', '1048'], games: 800, wins: 240 }
    const gain = { augmentIds: ['1048', '1077'], games: 450, wins: 320 }
    const bundle = {
      ...seed,
      heroAugmentCombos: {
        '99': [loss, gain, { augmentIds: ['1048', '1047'], games: 300, wins: 288 }]
      }
    }
    const [negative] = evaluate(['1047'], bundle)
    expect(negative.adjustmentBuckets?.combo).toBeLessThan(0)
    expect(negative.comboName).toBeUndefined()
    expect(negative.funSignal).toBeUndefined()
    const [mixed] = evaluate(['1077', '1047'], bundle)
    expect(mixed.adjustmentBuckets!.combo).toBeGreaterThan(negative.adjustmentBuckets!.combo)
    expect(mixed.situationReasons[0]).toContain('800 场')
    expect(mixed.situationReasons[0]).toContain('450 场')
    expect(mixed.situationReasons[0]).not.toContain('300 场')
    const [partial] = evaluate(['1047', '1077'], {
      ...seed,
      heroAugmentCombos: { '99': [gain, { ...loss, games: 99, wins: 20 }] }
    })
    expect(partial.situationReasons[0]).toContain('机制推断')
    expect(partial.situationReasons[0]).toContain('关键暴击')
    expect(partial.situationReasons[0]).toContain('灵魂虹吸')
  })
  it('keeps hard conflicts above both rule and observation evidence', () => {
    const [blocked] = evaluate(
      ['1004', '1048'],
      {
        ...seed,
        heroAugmentCombos: { '99': [{ augmentIds: ['1088', '1048'], games: 600, wins: 510 }] }
      },
      ['1088']
    )
    expect(blocked.hasConflict).toBe(true)
    expect(blocked.comboName).toBeUndefined()
    expect(blocked.adjustmentBuckets?.combo).toBe(0)
  })
})
function matchup(overrides: Partial<GameLiveState> = {}) {
  const state = makeGameState({
    connectionMode: 'live-in-game',
    myHeroId: '222',
    currentItemIds: ['3031'],
    currentLevel: 12,
    isDead: true,
    ...overrides
  })
  const ctx = analyzeMatchContext(seed, state, state.myHeroId!)
  return {
    ctx,
    counters: counterSuggestions(seed, state, ctx),
    plan: planDynamicItems(seed, state, null, ctx)
  }
}
describe('team-aware counters', () => {
  it('moves QSS into the actual AD plan for suppression and avoids repeating owned cleanses', () => {
    const enemyHeroIds = ['90', '222', '51', '11', '238']
    const { plan } = matchup({ enemyHeroIds })
    const order = plan.dynamicBuildPlan.map((row) => row.itemId)
    expect(order).toContain('3139')
    expect(order.indexOf('3139')).toBeLessThanOrEqual(2)
    expect(plan.fountainRationale?.detail).toContain('玛尔扎哈')
    for (const item of ['3140', '3139'])
      expect(
        matchup({ enemyHeroIds, currentItemIds: ['3031', item] }).counters.some((c) => c.control)
      ).toBe(false)
    expect(
      matchup({ enemyHeroIds, currentItemIds: [] }).counters.find((c) => c.control)?.defer
    ).toBe(true)
  })
  it('uses cleanseable control for boots and ally cleansing and excludes airborne and suppression', () => {
    const enemyHeroIds = ['1', '25', '99', '11', '238']
    const { plan } = matchup({ myHeroId: '12', currentItemIds: [], enemyHeroIds })
    expect(plan.recommendedShoe?.reason).toContain('韧性')
    const support = {
      myHeroId: '16',
      selectedArchetypeId: routeId('16', 'SUPPORT'),
      currentItemIds: ['6617'],
      enemyHeroIds
    }
    expect(matchup(support).counters.find((c) => c.control)?.itemId).toBe('3222')
    expect(
      matchup({
        ...support,
        allyHeroIds: ['16', '40'],
        allyPlayers: [player('40', ['3222'])]
      }).counters.some((c) => c.control)
    ).toBe(false)
    const air = matchup({ ...support, enemyHeroIds: ['54', '62', '157', '72', '90'] })
    expect(air.ctx.team.control.reducible).toHaveLength(0)
    expect(air.counters.some((c) => c.control)).toBe(false)
    expect(air.plan.recommendedShoe?.reason).not.toContain('韧性')
    expect(
      matchup({ myHeroId: '99', enemyHeroIds, currentItemIds: ['3089'] }).counters.find(
        (c) => c.control
      )?.itemId
    ).toBe('3102')
  })
  it('detects healing sources from observed items and defers to allied coverage', () => {
    const pressure = {
      enemyHeroIds: ['51', '22', '238'],
      enemyPlayers: [
        player('51', ['3072', '3153']),
        player('22', ['3072'], 8),
        player('238', ['6609'])
      ]
    }
    const { ctx, counters } = matchup(pressure)
    expect(ctx.threatRadar.enemyHealThreat).toBe(2)
    expect(counters.find((row) => row.sourceTag === '重伤克制')?.reason).toContain('凯特琳')
    const ally = matchup({
      ...pressure,
      allyHeroIds: ['222', '99'],
      allyPlayers: [player('99', ['3916'])]
    })
    expect(ally.counters.find((row) => row.sourceTag === '重伤克制')?.defer).toBe(true)
    const owned = matchup({ ...pressure, currentItemIds: ['3031', '6609'] })
    expect(owned.counters.some((row) => row.sourceTag === '重伤克制')).toBe(false)
    expect(owned.plan.dynamicBuildPlan.map((step) => step.itemId)).not.toContain('3033')
    expect(
      matchup({ enemyHeroIds: ['16'] }).counters.some((row) => row.sourceTag === '重伤克制')
    ).toBe(true)
  })
  it('matches penetration to actual enemy resistances when the allied team is one-sided', () => {
    const setup = { allyHeroIds: ['222', '51', '238', '11'], enemyHeroIds: ['51', '11'] }
    const right = matchup({ ...setup, enemyPlayers: [player('51', ['3143'])] })
    expect(right.ctx.relevantResistance).toBe(true)
    expect(right.counters.find((c) => c.sourceTag === '打坦穿透')?.reason).toContain('已堆护甲')
    const wrong = matchup({
      ...setup,
      enemyPlayers: [player('51', ['3065']), player('11', ['3065'])]
    })
    expect(wrong.ctx.relevantResistance).toBe(false)
    expect(wrong.counters.some((c) => c.sourceTag === '打坦穿透')).toBe(false)
  })
})
