import { describe, expect, it } from 'vitest'
import { inferBuildRoute } from '../src/main/ai/playstyleEngine'
import { rankHeroStyleItems } from '../src/main/ai/heroItemPool'
import { analyzeMatchContext } from '../src/main/ai/matchContext'
import { evaluateSituationalAugments } from '../src/main/ai/augmentScoring'
import { findGoldenAugmentCombo } from '../src/main/ai/augmentCombos'
import { classifyCardTraits } from '../src/main/ai/augmentTraits'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import type { AugmentMeta } from '../src/shared/types'

const card = (name: string, id: string = name): AugmentMeta => ({
  id,
  name,
  desc: '',
  rarity: 'gold',
  tags: [],
  iconUrl: '',
  pinyinFull: '',
  pinyinInitials: ''
})

describe('recent guides without a Mayhem supplement', () => {
  it('keeps frequently viewed heroes but releases older guides after changing champions', () => {
    const seed = readSeedBundle()
    const [active, oldest, ...next] = Object.keys(seed.heroes)
    const kept = buildHeroDetailGuide(seed, active)
    const previous = buildHeroDetailGuide(seed, oldest)
    expect(kept).toBeTruthy()
    expect(previous).toBeTruthy()
    for (const id of next.slice(0, 12)) {
      buildHeroDetailGuide(seed, id)
      expect(buildHeroDetailGuide(seed, active)).toBe(kept)
    }
    const rebuilt = buildHeroDetailGuide(seed, oldest)
    expect(rebuilt).not.toBe(previous)
    expect(rebuilt).toEqual(previous)
    expect(buildHeroDetailGuide(seed, 'constructor')).toBeNull()
    expect(buildHeroDetailGuide({ ...seed }, active)).not.toBe(kept)
  })
})

describe('one batch of augment scores', () => {
  it('checks the same inventory once across a reference pool and refreshes after a purchase', () => {
    const bundle = readSeedBundle()
    const guide = buildHeroDetailGuide(bundle, '22')!
    const state = makeGameState({ myHeroId: '22', currentItemIds: ['3158'], pickedAugmentIds: [] })
    const ctx = analyzeMatchContext(bundle, state, '22')
    const ids = ['1134', '1205', '1206', '1004']
    // Trace a real range constraint while leaving item and scoring rules intact.
    let checks = 0
    const item = { purchasable: true, ...bundle.itemConstraints?.['3158'] }
    bundle.itemConstraints = {
      ...bundle.itemConstraints,
      get '3158'() {
        checks++
        return item
      }
    }
    const score = () =>
      evaluateSituationalAugments(bundle, state, '22', ctx.threatRadar, ids, guide, ctx, {
        referenceOnly: true
      })
    const before = score()
    expect(before).toHaveLength(ids.length)
    expect(checks).toBe(1)
    state.currentItemIds = ['3085']
    const after = score()
    expect(after[0].ruleAdjustment).toBeLessThan(before[0].ruleAdjustment)
    expect(checks).toBe(1)
  })
  it('reuses identical trait classifications without retaining obsolete tags or edits', () => {
    const a = card('a')
    a.tags.push('heal')
    const first = classifyCardTraits(a)
    expect(classifyCardTraits(a, ['heal'])).toBe(first)
    expect(first.isAntiDive).toBe(true)
    a.tags[0] = 'burn'
    expect(classifyCardTraits(a)).toMatchObject({ isAntiDive: false, isTankBuster: true })
    a.desc = '定身'
    expect(classifyCardTraits(a).isAntiDive).toBe(true)
    a.name = '玻璃大炮'
    expect(classifyCardTraits(a).isFragilePenalty).toBe(true)
    expect(classifyCardTraits(card('a'))).toMatchObject({ isAntiDive: false, isTankBuster: false })
  })
  it('keeps combo direction, specific rules, exclusions and in-place catalog edits', () => {
    const partner = card('死亡之环', 'p')
    const other = card('一起抱抱')
    expect(findGoldenAugmentCombo([other], partner)?.comboName).toBe('永动机奶盾折磨')
    expect(findGoldenAugmentCombo([partner], other)?.comboName).toBe('永动机奶盾折磨')
    partner.name = '炼狱导管'
    expect(findGoldenAugmentCombo([partner], other)).toBeNull()
    expect(findGoldenAugmentCombo([partner], card('高压锅'))?.comboName).toBe('贴脸无限火炉')
    partner.name = '终极刷新'
    const candidate = card('珠光护手')
    expect(findGoldenAugmentCombo([partner], candidate)).not.toBeNull()
    expect(findGoldenAugmentCombo([partner], candidate, [partner, card('回归基本功')])).toBeNull()
  })
})

describe('default build candidates', () => {
  it('checks shop availability once per distinct item and sees later catalog changes', () => {
    const seed = readSeedBundle()
    const bundle = {
      ...seed,
      heroBuildPaths: { ...seed.heroBuildPaths, '22': [] },
      heroItems: { ...seed.heroItems }
    }
    bundle.heroItems['22'] = [['3031', 15231, 8416]]
    let reads = 0
    let open = true
    bundle.itemConstraints = {
      ...seed.itemConstraints,
      '3031': {
        ...seed.itemConstraints?.['3031'],
        get purchasable() {
          reads++
          return open
        }
      }
    }
    expect(rankHeroStyleItems(bundle, '22', 'AD_CRIT')).toEqual(['3031'])
    expect(reads).toBe(1)
    open = false
    expect(rankHeroStyleItems(bundle, '22', 'AD_CRIT')).toEqual([])
    expect(reads).toBe(2)
  })
  it('does not rescan opponents in individual build route previews', () => {
    const b = readSeedBundle()
    const state = makeGameState({ myHeroId: '22', allyHeroIds: ['22', '54', '51', '222', '238'] })
    let scans = 0
    Object.defineProperty(state, 'enemyHeroIds', {
      get() {
        scans++
        return ['99', '13', '10']
      }
    })
    const route = inferBuildRoute(b, state, b.heroes['22'])
    expect(route.itemIds.length).toBeGreaterThan(0)
    expect(scans).toBe(0)
  })
})
