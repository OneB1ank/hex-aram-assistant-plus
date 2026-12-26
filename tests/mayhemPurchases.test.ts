import { describe, it, expect } from 'vitest'
import { readSeedBundle, makeGameState } from './helpers/regressionFixtures'
import { mayhemFixture } from './helpers/mayhemFixture'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { purchaseChoices } from '../src/main/ai/purchaseEvidence'
import { playerCombatProfile } from '../src/main/ai/teamCompAnalyzer'

const seed = readSeedBundle()
const state = (owned: string[] = [], cards = ['1373']) =>
  makeGameState({
    myHeroId: '22',
    pickedAugmentIds: cards,
    currentItemIds: owned,
    currentLevel: 11,
    isDead: true
  })
describe('purchases with confirmed augments', () => {
  it('requires both ResG partners and never infers purchase order from a three-item set', () => {
    const b = mayhemFixture(seed)
    b.mayhem.builds = {}
    b.mayhem.resg = {
      date: '2026-12-22',
      singles: [],
      pairs: [[['1373', '2087'], 2199, 0.7331]],
      equipment: { '1373-2087': [[['4005', '3118', '4628'], 682, 0.7493]] }
    }
    expect(purchaseChoices(b, state(), '22', 'AP')).toEqual([])
    const choices = purchaseChoices(b, state(['4005'], ['2087', '1373']), '22', 'AP')
    expect(choices.some((v) => v.pairIds?.join('-') === '1373-2087' && v.games === 682)).toBe(true)
    expect(choices.every((v) => !v.order && !v.position && v.itemId !== '4005')).toBe(true)
    b.mayhem.builds = mayhemFixture(seed).mayhem.builds
    expect(purchaseChoices(b, state([], ['2087', '1373']), '22', 'AP')[0]).toMatchObject({
      itemId: '4005',
      games: 119416,
      order: ['4005', '3118', '4628']
    })
  })
  it('maps published utility orders to support builds and respects the chosen style', () => {
    const b = mayhemFixture(seed)
    b.mayhem.heroId = '16'
    const order = ['6617', '2526', '3083']
    b.mayhem.general.routes = [['utility', order, 220073, 0.4852]]
    const soraka = { ...state([], []), myHeroId: '16' }
    expect(purchaseChoices(b, soraka, '16', 'SUPPORT')[0]).toMatchObject({
      itemId: '6617',
      order,
      games: 220073
    })
    expect(
      purchaseChoices(b, { ...soraka, currentItemIds: ['6617'] }, '16', 'SUPPORT')[0]?.itemId
    ).toBe('2526')
    expect(purchaseChoices(b, soraka, '16', 'TANK')).toEqual([])
  })
  it('uses compatible ordered triples and updates recommendations when the first item is owned', () => {
    const bundle = mayhemFixture(seed)
    const opening = purchaseChoices(bundle, state(), '22', 'AP')
    expect(opening[0]).toMatchObject({
      itemId: '4005',
      order: ['4005', '3118', '4628'],
      games: 119416,
      augmentId: '1373',
      winRate: 0.4147
    })
    expect(opening.map((x) => x.itemId)).toContain('3118')
    expect(purchaseChoices(bundle, state(['4005']), '22', 'AP')[0]?.itemId).toBe('3118')
    expect(purchaseChoices(bundle, state(['3118', '4005']), '22', 'AP')[0]?.itemId).toBe('4628')
    expect(purchaseChoices(bundle, state(['3158', '4005']), '22', 'AP')[0]?.order).toHaveLength(3)
    expect(purchaseChoices(bundle, state(['3118']), '22', 'AP').some((x) => x.order)).toBe(false)
    expect(purchaseChoices(bundle, state([]), '22', 'AD_CRIT')[0]?.itemId).toBe('3032')
  })
  it('does not invent a multi-card sequence, buy an owned item or bypass an augment restriction', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.builds['2018'] = structuredClone(bundle.mayhem.builds['1373'])
    const options = purchaseChoices(bundle, state([], ['1373', '2018']), '22', 'AP')
    expect(options.filter((r) => r.itemId === '4005')).toHaveLength(1)
    expect(options[0].games).toBe(119416)
    const blocked = purchaseChoices(bundle, state([], ['1373', '1004']), '22', 'AP')
    expect(blocked.some((x) => x.itemId === '3118' || x.order?.includes('3118'))).toBe(false)
    expect(
      purchaseChoices(bundle, state(['4005']), '22', 'AP').some((x) => x.itemId === '4005')
    ).toBe(false)
    expect(purchaseChoices(bundle, state([], []), '22', 'AP')).toEqual([])
    expect(purchaseChoices(bundle, state(), '157', 'AP')).toEqual([])
  })
  it('anchors a spell build in sample order while preserving its shopping and availability checks', () => {
    const bundle = mayhemFixture(seed)
    const s = state([], ['1373', '1030'])
    const result = computeLocalTacticalAdvice(bundle, s, '22')
    expect(result.route.style).toBe('AP')
    expect(result.purchaseOptions?.[0].order?.[0]).toBe('4005')
    expect(result.dynamicBuildPlan.find((step) => !step.owned)?.itemId).toBe('4005')
    const next = computeLocalTacticalAdvice(bundle, { ...s, currentItemIds: ['4005'] }, '22')
    expect(next.dynamicBuildPlan.filter((step) => step.itemId === '4005')).toHaveLength(1)
    expect(next.dynamicBuildPlan.find((step) => !step.owned)?.itemId).toBe('3118')
    expect(next.dynamicBuildPlan.find((step) => !step.owned)?.reason).toContain('缩小引擎')
    const combat = computeLocalTacticalAdvice(
      bundle,
      { ...s, isDead: false, connectionMode: 'live-in-game' },
      '22'
    )
    expect(combat.immediateNextItem).toBeNull()
  })
  it('uses measured damage and assistance as priors without classifying slow time as hard CC', () => {
    const bundle = mayhemFixture(seed)
    const combat = {
      ...bundle.heroCombatProfiles!['22'],
      damageShareSource: 'observed' as const,
      magicDamageShare: 0.51,
      hasHardCc: false,
      observedCombat: [10000, 12000, 12450, 1000, 4900, 4100, 94] as [
        number,
        number,
        number,
        number,
        number,
        number,
        number
      ]
    }
    const sampled = { ...bundle, heroCombatProfiles: { ...bundle.heroCombatProfiles, 22: combat } }
    const player = playerCombatProfile(sampled, bundle.heroes['22'])
    expect(player.isHealer).toBe(true)
    expect(player.isShielder).toBe(true)
    const report = computeLocalTacticalAdvice(
      sampled,
      makeGameState({ myHeroId: '157', enemyHeroIds: ['22'] }),
      '157'
    ).threatRadar
    expect(report.enemyApRatio).toBeCloseTo(0.51)
    expect(report.enemyCcThreat).toBe(0)
    expect(report.damageEstimateBasis).toContain('ARAMKit')
  })
})
