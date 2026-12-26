import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import type { MayhemGuide } from '../src/shared/mayhem'
import { nextAugments } from '../src/renderer/src/components/nextAugments'
import { mayhemFixture } from './helpers/mayhemFixture'
import type {
  AugmentRarity,
  HeroDetailGuide,
  ChampSelectBrief,
  RerollOfferAdvice,
  SituationalAugmentEval
} from '../src/shared/types'
import { SpatialCardBadge } from '../src/renderer/src/features/hud/components/SpatialCardBadge'
import { HudChampSelectBriefCard } from '../src/renderer/src/features/hud/components/HudChampSelectBriefCard'
import { RerollReadout } from '../src/renderer/src/features/hud/components/RerollCounter'
import { PurchaseReference } from '../src/renderer/src/features/hud/components/HudFountainRoadmap'
import { HeroGuide } from '../src/renderer/src/components/HeroGuide'
import { CommunityReference } from '../src/renderer/src/components/CommunityReference'
import { RoundOdds } from '../src/renderer/src/components/RoundOdds'
import { MayhemExplorer } from '../src/renderer/src/components/MayhemExplorer'
import { matchingCombos, overviewGroups } from '../src/renderer/src/components/guideRows'
import { RerollCounter } from '../src/renderer/src/features/hud/components/RerollCounter'
import { makeGameState } from './helpers/regressionFixtures'
const seed = mayhemFixture()
seed.mayhem.skills = [['Q>W>E', 1082778, 0.4623, 0.1577]]
seed.mayhem.general = structuredClone(seed.mayhem.builds['1373'])
const { builds, ...metadata } = seed.mayhem
const guide: HeroDetailGuide = {
  hero: seed.heroes['22'],
  mayhem: { ...metadata, byAugment: { '1373': builds['1373'].routes } },
  bestSpells: [],
  augments: seed.heroAugments['22'].slice(0, 25).map(([id, n, w]) => ({
    augmentId: id,
    games: n,
    wins: w,
    rawWinRate: w / n,
    smoothedWinRate: w / n,
    deltaWinRate: w / n - 0.5,
    lowSample: n < 3000,
    verdict: 'A',
    verdictLabel: '可用',
    pickShare: 0.01
  })),
  trapAugments: [],
  coreBuilds: [],
  augmentPivotBuilds: [],
  situationalItems: [],
  archetypes: [],
  samples: {
    patch: seed.meta.patch,
    modeLabel: '常规',
    snapshotAt: seed.meta.snapshotAt,
    highAugments: [],
    augments: [],
    items: [],
    spells: [],
    partial: true
  }
}
const data = guide.mayhem!
const props = {
  guide,
  augments: seed.augments,
  items: seed.items,
  onToggleFavorite: () => undefined,
  isFavorite: false,
  onOpenInAugmentDex: () => undefined
}
const flat = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
describe('next augment advice', () => {
  const advise = (cards: string[], input = data, rarity?: AugmentRarity) =>
    nextAugments(input, seed.augments, cards, rarity)
  it('requires a complete next step and keeps the two sources separate', () => {
    expect(advise([])).toEqual([])
    expect(advise(['1373', '1373'])).toEqual([])
    expect(advise(['1373', '2087', '2018'])).toEqual([])
    const second = advise(['1373'])
    expect(second).toEqual([
      expect.objectContaining({ id: '2087', kind: 'pair', games: 53036, rate: 0.6425 })
    ])
    const third = advise(['1373', '2087'])
    expect(third).toEqual([
      expect.objectContaining({ id: '2018', kind: 'trio', games: 223, rate: 0.8744 })
    ])
    expect(advise(['2087', '1373'])).toEqual(third)
    expect(advise(['1373'], data, 'gold')).toEqual([])
  })
  it('keeps a reliable pair on the desktop even when there is an overlapping small trio', () => {
    const rows = advise(['1373', '2018'])
    expect(rows[0]).toMatchObject({
      id: '2087',
      games: 53036,
      kind: 'partial',
      trioContext: { games: 223 }
    })
    expect(advise(['2018', '1373'])).toEqual(rows)
  })
  it('compares calibrated support even when a pair has fewer raw games than a trio', () => {
    const input: MayhemGuide = {
      ...data,
      pairs: [[['1373', '2087'], 800, 0.6]],
      trios: [[['1373', '2018', '2087'], 1000, 0.7]]
    }
    expect(advise(['1373', '2018'], input)[0]).toMatchObject({ kind: 'partial', games: 800 })
    expect(advise(['1373', '2018'], { ...input, overall: [] })[0]).toMatchObject({ kind: 'trio' })
  })
  it('prefers established records and keeps small samples in order of support', () => {
    const input: MayhemGuide = {
      ...data,
      pairs: [
        [['1373', '2018'], 223, 0.91],
        [['1373', '1030'], 405, 0.77],
        ...data.pairs,
        [['2087', '1373'], 800, 0.99]
      ]
    }
    expect(advise(['1373'], input).map((row) => [row.id, row.games])).toEqual([
      ['2087', 53036],
      ['1030', 405],
      ['2018', 223]
    ])
    expect(input.pairs[0][1]).toBe(223)
  })
  it('shows only the best-supported pair per candidate when a full trio is unavailable', () => {
    const input: MayhemGuide = {
      ...data,
      trios: [],
      pairs: [...data.pairs, [['2018', '2087'], 1600, 0.75]]
    }
    expect(advise(['2018', '1373'], input)).toEqual([
      expect.objectContaining({ id: '2087', kind: 'partial', partner: '1373', games: 53036 })
    ])
    expect(advise(['1373', '2087'], input)[0]).toMatchObject({
      kind: 'partial',
      id: '2018',
      partner: '2087'
    })
  })
  it('falls back only to that hero and round, excluding picked and conflicting cards', () => {
    const input: MayhemGuide = {
      ...data,
      pairs: [],
      trios: [],
      stages: {
        ...data.stages,
        2: [
          ['1004', 8000, 0.7],
          ['3118', 5000, 0.68],
          ['2087', 5100, 0.55],
          ['1373', 40, 0.9]
        ],
        3: [
          ['2018', 8000, 0.58],
          ['1206', 22000, 0.71]
        ]
      }
    }
    expect(advise(['1004'], input)).toEqual([
      expect.objectContaining({ id: '2087', kind: 'round', games: 5100 })
    ])
    expect(advise(['1205', '1373'], input).map((c) => c.id)).toEqual(['2018'])
    expect(advise(['1205', '1206'], input)).toEqual([])
    expect(advise(['1004'], input, 'gold')).toEqual([])
    expect(advise(['missing'], input)).toEqual([])
  })
  it('uses a close same-focus alternative only for the last single-card slot', () => {
    const input: MayhemGuide = {
      ...data,
      pairs: [],
      trios: [],
      stages: {
        ...data.stages,
        2: [
          ['1205', 9000, 0.58],
          ['1206', 9000, 0.56],
          ['1001', 9000, 0.55],
          ['2087', 9000, 0.546]
        ]
      }
    }
    expect(advise(['1373'], input).map((row) => row.id)).toEqual(['1205', '1206', '2087'])
    expect(advise(['1373'], input)[2]).toMatchObject({
      focus: '技能急速',
      kind: 'round',
      rate: 0.546
    })
    input.stages[2][3][2] = 0.4
    expect(advise(['1373'], input).map((row) => row.id)).toEqual(['1205', '1206', '1001'])
  })
  it('labels the basis, supports previewing the third pick and never presents partial evidence as a trio', () => {
    const render = (initialCards: string[], input = data) =>
      renderToStaticMarkup(
        <MayhemExplorer
          {...props}
          data={input}
          initialCards={initialCards}
          onOpen={() => undefined}
        />
      )
    expect(render([])).not.toContain('hb-next-panel')
    expect(flat(render(['1373']))).toContain('第二张建议')
    expect(flat(render(['1004', '3118']))).toContain('禁用终极技能')
    expect(flat(render(['1205', '1206']))).toContain('转换方向相反')
    expect(flat(render(['1373']))).toContain('看第三张')
    const third = flat(render(['1373', '2087']))
    expect(third).toContain('第三张建议')
    expect(third).toContain('小样本')
    expect(third).not.toContain('看第三张')
    expect(flat(render(['1373', '2018'], { ...data, trios: [] }))).toContain('仅有双卡')
    expect(flat(render(['1373'], { ...data, pairs: [] }))).toContain('第 2 轮单卡')
  })
})

describe('overview and observations', () => {
  it('keeps editorial guides and independent patch popularity out of the win-rate table', () => {
    const panel = (selected: string[], patch = '16.24', mode = 'normal') =>
      renderToStaticMarkup(
        <CommunityReference
          guide={{ ...guide, mayhem: { ...data, source: { ...data.source, patch, mode } } }}
          selected={selected}
          augments={seed.augments}
        />
      )
    const html = panel(['1373'])
    expect(html).toContain('arammayhem.com/data/')
    expect(html).toContain('creativecommons.org/licenses/by/4.0/')
    expect(html).toContain('arammayhem.com/zh-cn/combo/ashe-')
    expect(html).toContain('仅供查阅')
    expect(flat(html)).toContain('14.57%')
    expect(flat(html)).toContain('15.16%')
    expect(flat(html)).toContain('−0.59')
    expect(flat(html)).not.toContain('53,036')
    expect(panel(['1373', '2087'])).not.toContain('arammayhem.com/zh-cn/combo/ashe-')
    expect(flat(panel(['2087']))).toContain('39.98%')
    expect(flat(panel(['1322', '3004']))).toContain('13.93%')
    expect(flat(panel(['1322', '3004']))).toContain('16.26%')
    expect(panel([], '16.25')).toBe('')
    expect(panel([], '16.24', 'special')).toBe('')
    expect(flat(panel(['1343']))).toContain('暂无数据')
    const explorer = renderToStaticMarkup(
      <MayhemExplorer
        guide={guide}
        data={data}
        augments={seed.augments}
        items={seed.items}
        onOpen={() => undefined}
      />
    )
    expect(explorer).toContain('版本热度与社区攻略')
    expect(explorer).not.toContain('arammayhem.com/')
  })
  it('shows published tier distributions only on the matching snapshot, with no next round after four', () => {
    const show = (round: '1' | '2' | '3' | '4', change: Partial<typeof data.source> = {}) =>
      flat(renderToStaticMarkup(<RoundOdds round={round} source={{ ...data.source, ...change }} />))
    expect(show('1')).toContain('11.5%')
    expect(show('1')).toContain('40.2%')
    expect(show('2')).toContain('27.1%')
    expect(show('3')).toContain('47.3%')
    expect(show('4')).toContain('24.7%')
    expect(show('4')).not.toContain('下轮')
    for (const change of [
      { patch: '16.25' },
      { mode: 'other' },
      { kitDate: '2026-12-19' },
      { kitMatches: 1 }
    ]) {
      expect(show('2', change)).toBe('')
    }
  })
  it('shows the most popular known boots for this route, separately from champion defaults', () => {
    const profile: HeroDetailGuide = {
      ...guide,
      mayhem: { ...data, routeBoots: { '4005-3118-4628': ['3158', 31033, 0.3974] } }
    }
    const html = renderToStaticMarkup(<HeroGuide {...props} guide={profile} />)
    expect(html).toContain('路线常用鞋')
    expect(flat(html)).toContain('明朗之靴')
    expect(html).toContain('31,033 场')
    expect(renderToStaticMarkup(<HeroGuide {...props} />)).not.toContain('路线常用鞋')
  })
  it('starts with one scrolling overview, separate item and augment sample counts, and no wrong-mode skills', () => {
    const rendered = renderToStaticMarkup(<HeroGuide {...props} />)
    const text = flat(rendered)
    expect(rendered).toContain('data-view="overview"')
    expect(text).toContain('出装顺序')
    expect(text).toContain('完整出装')
    expect(text).toContain('119,416')
    expect(text.indexOf('帝国指令')).toBeLessThan(text.indexOf('残疫'))
    expect(text).toContain('强化优选')
    expect(text).toContain('联动')
    expect(text).toContain('ARAMKit')
    expect(text).not.toContain('主Q · 副E')
    expect(text).not.toContain('历史记录未开启')
    expect(text).not.toContain('加点参考')
    for (const g of overviewGroups(guide, seed.augments)) {
      expect(g.rows.length).toBeLessThanOrEqual(3)
      expect(g.rows.every((r) => !r.lowSample && r.games >= 3000)).toBe(true)
    }
  })
  it('does not imply an order for unordered sets or show phantom evidence when the pack is missing', () => {
    const base = {
      ...guide,
      mayhem: undefined,
      coreBuilds: [
        {
          items: ['3118', '4005', '4628'],
          ordered: false,
          winRate: 0.424,
          pickRate: 0.3,
          games: 9999
        }
      ]
    }
    const html = renderToStaticMarkup(<HeroGuide {...props} guide={base} />)
    expect(html).toContain('核心三件套')
    expect(html).not.toContain('出装顺序')
    expect(html).not.toContain('完整出装')
    expect(html).not.toContain('ARAMKit')
    expect(html).not.toContain('主Q · 副E')
  })
  it('shows only compatible combinations, sorted by support and never combines trios and pairs', () => {
    expect(matchingCombos(data, ['1373'])).toHaveLength(2)
    expect(matchingCombos(data, ['2018', '1373'])).toHaveLength(1)
    expect(matchingCombos(data, ['2018', '1373'])[0]).toMatchObject({
      games: 223,
      source: 'ARAMGG'
    })
    expect(matchingCombos(data, ['1030'])).toEqual([])
    const html = renderToStaticMarkup(
      <MayhemExplorer
        guide={guide}
        data={data}
        augments={seed.augments}
        items={seed.items}
        initialCards={['1373']}
        onOpen={() => undefined}
      />
    )
    const text = flat(html)
    for (const term of [
      '53,036',
      '223',
      '64.25%',
      '87.44%',
      'ARAMKit',
      'ARAMGG',
      '分轮',
      '分段',
      '帝国指令',
      '出装明细'
    ])
      expect(text).toContain(term)
  })
  it('opens the exact featured trio with its first two augments selected, then ranks the rest by sample size', () => {
    const trios: typeof data.trios = [[['1373', '2087', '2018'], 223, 0.8744]]
    const html = renderToStaticMarkup(
      <MayhemExplorer
        {...props}
        data={{ ...data, trios }}
        initialCards={[...trios[0][0]]}
        onOpen={() => undefined}
      />
    )
    const text = flat(html)
    expect(text).toContain('2/2')
    expect(text).toContain('概览组合置顶')
    expect(text.indexOf('223')).toBeGreaterThan(0)
    expect(text.indexOf('223')).toBeLessThan(text.indexOf('53,036'))
    expect(html.match(/查完整出装/g)).toHaveLength(1)
    expect(matchingCombos({ ...data, trios }, ['1373', '2087']).map((v) => v.games)).toEqual([
      53036, 223
    ])
  })
  it('never substitutes an unfiltered shopping page for an augment without a record', () => {
    const render = (initialPurchases: boolean, input = data) =>
      flat(
        renderToStaticMarkup(
          <MayhemExplorer
            {...props}
            data={input}
            initialCards={['2087']}
            initialPurchases={initialPurchases}
            onOpen={() => undefined}
          />
        )
      )
    expect(render(false)).not.toContain('查完整出装')
    expect(render(false)).toContain('暂无这张强化的出装样本')
    expect(render(true)).toContain('暂无「大法师」的出装样本')
    expect(render(true)).toContain('查看不限强化的出装')
    expect(render(true)).not.toContain('艾希 · 出装样本')
    // Some records contain position samples but no completed paths.
    expect(render(false, { ...data, byAugment: { '2087': [] } })).toContain('查完整出装')
  })
  it('keeps the Command Line override explicit and off at the start of a match', () => {
    const html = renderToStaticMarkup(
      <RerollCounter state={makeGameState()} enter={() => undefined} leave={() => undefined} />
    )
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('首刷升档')
  })
})

const flatText = (node: React.ReactElement) => flat(renderToStaticMarkup(node))
const card: SituationalAugmentEval = {
  augmentId: '2087',
  rankingScore: 62,
  ruleAdjustment: 1.2,
  primaryTag: '单卡观测',
  verdictLabel: '首选',
  verdict: 'S',
  isRecommendedPick: true,
  hasConflict: false,
  comboPartnerName: '缩小引擎',
  comboName: '双卡观测联动',
  statistics: {
    games: 8881000,
    wins: 5380000,
    deltaFromHero: 0.174,
    observedWinRate: 0.606,
    smoothedWinRate: 0.613,
    lowSample: false
  },
  situationReasons: ['与当前路线契合'],
  actionDirective: '选后补【魔宗+冰霜之心】',
  comboSample: { ids: ['1373', '2087'], source: 'ARAMKit', games: 53036, winRate: 0.6425 },
  roundSample: { stage: '2', games: 15000, winRate: 0.516, shift: -0.012 },
  bandSample: { highGames: 40000, casualGames: 50000, highLift: 0.031, casualLift: -0.02 }
}
describe('Mayhem HUD evidence', () => {
  const badge = (ev: SituationalAugmentEval, detailed = false) =>
    flatText(
      <SpatialCardBadge
        ev={ev}
        meta={seed.augments[ev.augmentId]}
        opacityMode="glass"
        densityMode={detailed ? 'detailed' : 'compact'}
        isBest={ev.isRecommendedPick}
        isTrap={ev.hasConflict}
      />
    )
  it('fits one primary observation plus one action into a compact badge, retains full detail on request', () => {
    const text = badge(card)
    for (const t of ['大法师', '缩小引擎', '双卡', '64.25%', '5.3万场']) expect(text).toContain(t)
    expect(text).not.toMatch(/第 2 轮|高分段|8881/)
    expect(text).toContain('选后补【魔宗+冰霜之心】')
    expect(text).toContain('+17.4点')
    const expanded = badge(card, true)
    for (const t of ['ARAMKit', '第 2 轮', '51.6%', '高分', '+3.1', '娱乐', '-2.0'])
      expect(expanded).toContain(t)
    const round = badge({
      ...card,
      comboSample: undefined,
      comboPartnerName: undefined,
      comboName: undefined
    })
    expect(round).toContain('第 2 轮')
    expect(round).toContain('1.5万场')
    expect(round).toContain('51.6%')
    expect(
      badge({
        ...card,
        comboSample: {
          ids: ['1373', '2087', '2018'],
          games: 223,
          winRate: 0.8744,
          source: 'ARAMGG'
        }
      })
    ).toContain('小样本')
    expect(badge({ ...card, hasConflict: true, isRecommendedPick: false })).not.toContain('64.25%')
    expect(badge({ ...card, excluded: true })).not.toContain('64.25%')
  })
  it('separates small trios, partial pairs, mechanism matches and single-card deltas', () => {
    const trio = badge({
      ...card,
      comboName: undefined,
      comboPartnerName: '缩小引擎、大法师',
      augmentId: '1068',
      comboSample: { ids: ['1068', '1373', '2087'], games: 405, winRate: 0.7753, source: 'ARAMGG' }
    })
    for (const part of ['三卡', '小样本', '缩小引擎', '大法师', '405场', '77.53%'])
      expect(trio).toContain(part)
    expect(trio).not.toMatch(/联动|第 2 轮/)
    const partial = badge({ ...card, comboSample: { ...card.comboSample!, partial: true } })
    expect(partial).toContain('仅双卡')
    expect(partial).not.toMatch(/三卡|17.4%/)
    const mechanism = badge({
      ...card,
      comboName: '炼狱无限火链',
      comboBasis: 'mechanism',
      comboSample: undefined,
      comboPartnerName: '炼狱导管'
    })
    expect(mechanism).toContain('机制推断')
    expect(mechanism).toContain('炼狱导管')
    expect(mechanism).not.toMatch(/51.6%|64.25%|三卡|双卡/)
    const single = badge({
      ...card,
      comboName: undefined,
      comboPartnerName: undefined,
      comboSample: undefined
    })
    expect(single).toContain('单卡')
    expect(single).toContain('+17.4点')
    expect(badge({ ...card, rerollAction: 'reroll' })).not.toContain('首选')
  })
  it('keeps reroll gain in points and distinguishes in-round support from the all-round fallback', () => {
    const roll: RerollOfferAdvice = {
      shouldReroll: true,
      basis: 'heuristic-ranking',
      rarityLabel: '黄金',
      poolAverageScore: 51,
      bestCandidateScore: 45,
      higherScoreReferenceCount: 13,
      referencePoolSize: 20,
      suggestedRerollIds: ['2087'],
      summary: '先刷大法师',
      limitation: '仅供参考',
      estimate: { augmentId: '2087', gain: 2.35, count: 13, rarityLabel: '棱彩', upgraded: true },
      estimateBasis: 'round'
    }
    const text = flatText(<RerollReadout advice={roll} />)
    expect(text).toContain('先刷大法师')
    expect(text).toContain('+2.35 分')
    expect(text).toContain('同轮')
    expect(text).toContain('13')
    expect(text).not.toMatch(/%|胜率/)
    expect(flatText(<RerollReadout advice={{ ...roll, estimate: undefined }} />)).not.toContain(
      '分'
    )
  })
  it('never promotes a waiting hero in the fallback draft suggestion, and keeps the second chase pick in detailed mode', () => {
    const candidate = {
      heroId: '32',
      benchIndex: 1,
      tier: 'T0' as const,
      winRate: 0.55,
      deltaVsCurrent: 0.11,
      isFavorite: true,
      isMayhemBonusHero: true,
      score: 0.6,
      shortTag: '收藏',
      reason: '本命'
    }
    const brief: ChampSelectBrief = {
      heroId: '22',
      heroName: '艾希',
      heroTier: 'T4',
      primaryStyleLabel: '射手',
      chaseAugments: {
        prismatic: ['大法师', '候选二'].map((name, i) => ({
          augmentId: String(i),
          name,
          rarity: 'prismatic',
          iconUrl: '',
          deltaWinRate: 0.05,
          games: 999
        })),
        gold: [],
        silver: []
      },
      compSummary: { adCount: 1, apCount: 0, tankCount: 0 }
    }
    const props = {
      hero: seed.heroes['22'],
      heroes: seed.heroes,
      benchList: [candidate],
      waitingIds: ['32'],
      clientEffective: { x: 0, y: 0, width: 1280, height: 720 },
      hudUiScale: 0.88
    }
    expect(flatText(<HudChampSelectBriefCard {...props} brief={brief} />)).not.toContain('最值得换')
    const full = {
      ...brief,
      lineup: {
        counts: {
          physical: 5,
          magic: 0,
          frontline: 0,
          engage: 0,
          sustained: 5,
          protection: 0,
          range: 5
        }
      }
    }
    expect(flatText(<HudChampSelectBriefCard {...props} brief={full} />)).not.toContain('候选二')
    expect(flatText(<HudChampSelectBriefCard {...props} brief={full} detailed />)).toContain(
      '候选二'
    )
  })
  it('shows a single team plan, includes self and does not advertise a competing favorite', () => {
    const brief: ChampSelectBrief = {
      heroId: '22',
      heroName: '艾希',
      heroTier: 'T4',
      primaryStyleLabel: '射手',
      chaseAugments: { prismatic: [], gold: [], silver: [] },
      compSummary: { adCount: 5, apCount: 0, tankCount: 0 },
      teamCallout: { kind: 'frontline', headline: '长提示', candidateHeroIds: ['32'] },
      lineup: {
        counts: {
          physical: 5,
          magic: 0,
          frontline: 0,
          engage: 0,
          sustained: 5,
          protection: 0,
          range: 5
        },
        plan: {
          inIds: ['32', '101'],
          outIds: ['22', '51'],
          gains: ['frontline', 'engage', 'magic']
        }
      }
    }
    const text = flatText(
      <HudChampSelectBriefCard
        brief={brief}
        hero={seed.heroes['22']}
        heroes={seed.heroes}
        clientEffective={{ x: 0, y: 0, width: 1600, height: 900 }}
        hudUiScale={1}
        benchList={[
          {
            heroId: '223',
            benchIndex: 1,
            tier: 'T0',
            winRate: 0.55,
            deltaVsCurrent: 0.11,
            isFavorite: true,
            isMayhemBonusHero: true,
            score: 0.6,
            shortTag: '收藏',
            reason: '本命'
          }
        ]}
      />
    )
    for (const term of ['阿木木', '泽拉斯', '艾希', '凯特琳', '前排', '开团', '法伤', '保护'])
      expect(text).toContain(term)
    expect(text).not.toMatch(/最值得换|塔姆|长提示/)
  })
  it('labels an ordered triple and a position sample separately from the chosen situational item', () => {
    const data = {
      itemId: '3118',
      order: ['4005', '3118', '4628'],
      augmentId: '1373',
      games: 119416,
      winRate: 0.4147
    }
    const route = flatText(<PurchaseReference choice={data} items={seed.items} />)
    expect(route).toContain('残疫')
    expect(route).toContain('三件')
    expect(route).toContain('119,416')
    expect(route).toContain('ARAMKit')
    expect(
      flatText(
        <PurchaseReference choice={{ ...data, order: undefined, position: 4 }} items={seed.items} />
      )
    ).toContain('第 4 件')
  })
})
