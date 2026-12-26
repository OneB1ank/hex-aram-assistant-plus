import type { AugmentHeroFit, AugmentMeta, HeroDetailGuide, HeroMeta } from '@shared/types'
import { matchesSearchQuery } from '@shared/pinyin'
import type { MayhemGuide } from '@shared/mayhem'

export interface ExplorerStart {
  initialCards?: string[]
  initialPurchases?: boolean
  initialStyle?: string
}

export const numberLabel = (n: number): string => n.toLocaleString('zh-CN')
export const shortCount = (n: number): string =>
  n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : numberLabel(n)
export const rateLabel = (n: number, digits = 1): string => (n * 100).toFixed(digits) + '%'
export const liftLabel = (n: number): string => (n > 0 ? '+' : '') + (n * 100).toFixed(1)

const classes: Record<string, string> = {
  ap: '法强',
  ad: '物理',
  crit: '暴击',
  bruiser: '战士',
  on_hit: '特效',
  support: '辅助',
  utility: '功能',
  tank: '坦克',
  lethality: '穿甲',
  hybrid: '混伤',
  enchanter: '增益',
  healer: '治疗',
  other: '综合'
}
export const styleLabel = (key: string): string => classes[key] ?? key

export function overviewGroups(guide: HeroDetailGuide, augments: Record<string, AugmentMeta>) {
  return (['prismatic', 'gold', 'silver'] as const).map((rarity) => ({
    rarity,
    rows: guide.augments
      .filter(
        (row) =>
          !row.lowSample &&
          row.games >= 3000 &&
          augments[row.augmentId]?.rarity === rarity &&
          row.verdict !== 'TRAP'
      )
      .sort((a, b) => b.smoothedWinRate - a.smoothedWinRate || b.games - a.games)
      .slice(0, 3)
  }))
}

export function matchingCombos(data: MayhemGuide, selected: string[]) {
  const available = ([ids]: [string[], number, number]) =>
    selected.every((card) => ids.includes(card))
  const sources = [
    { rows: data.pairs, source: 'ARAMKit' as const },
    { rows: data.resg?.pairs ?? [], source: 'ResG' as const },
    { rows: data.trios, source: 'ARAMGG' as const }
  ]
  return sources
    .flatMap(({ rows, source }) =>
      rows.filter(available).map(([ids, games, rate]) => ({ ids, games, rate, source }))
    )
    .sort((a, b) => b.games - a.games)
}

export type HeroMetric = 'games' | 'deltaWinRate' | 'smoothedWinRate'

export function findHeroFits(
  rows: readonly AugmentHeroFit[],
  heroes: Record<string, HeroMeta>,
  query: string,
  metric: HeroMetric
) {
  return rows
    .filter(({ heroId }) => {
      const hero = heroes[heroId]
      return (
        hero &&
        matchesSearchQuery(query, {
          name: [hero.name, hero.title, hero.alias].join(' '),
          pinyinFull: hero.pinyinFull,
          pinyinInitials: hero.pinyinInitials
        })
      )
    })
    .sort((a, b) => b[metric] - a[metric] || b.games - a.games)
}
