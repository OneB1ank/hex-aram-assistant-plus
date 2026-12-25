import { hardAugmentConflict } from '@shared/augmentCompatibility'
import type { MayhemGuide, ComboObservation } from '@shared/mayhem'
import type { AugmentMeta, AugmentRarity } from '@shared/types'

export interface NextAugment {
  id: string
  kind: 'pair' | 'trio' | 'partial' | 'round'
  partner?: string
  focus?: string
  games: number
  rate: number
}

const tags: Record<string, string> = {
  haste: '技能急速',
  crit: '暴击',
  onhit: '攻击特效',
  heal: '治疗',
  shield: '护盾',
  mobility: '机动性',
  burn: '灼烧',
  tank: '坦度'
}

// Conservative ordering only. Display the published rate, never this bound as a prediction.
function supportAdjusted(row: NextAugment) {
  const { rate, games } = row
  const z = 1.96
  const k = (z * z) / games
  return (rate + k / 2 - Math.sqrt(k * (rate * (1 - rate) + k / 4))) / (1 + k)
}

function compare(a: NextAugment, b: NextAugment) {
  if (a.games < 500 || b.games < 500) return b.games - a.games || a.id.localeCompare(b.id)
  return supportAdjusted(b) - supportAdjusted(a) || b.games - a.games || a.id.localeCompare(b.id)
}

export function nextAugments(
  data: MayhemGuide,
  catalog: Record<string, AugmentMeta>,
  selected: readonly string[],
  rarity?: AugmentRarity
): NextAugment[] {
  if (selected.length < 1 || selected.length > 2 || new Set(selected).size !== selected.length)
    return []
  const picked = selected.map((id) => catalog[id])
  if (picked.some((card) => !card)) return []
  const third = picked.length === 2
  if (third && hardAugmentConflict([picked[0]], picked[1], data.source)) return []

  const candidates = new Map<string, NextAugment>()
  const consider = (row: NextAugment) => {
    const card = catalog[row.id]
    if (
      !card ||
      selected.includes(row.id) ||
      (rarity && card.rarity !== rarity) ||
      hardAugmentConflict(picked, card, data.source) ||
      !(row.games > 0 && row.rate >= 0 && row.rate <= 1)
    )
      return
    const prev = candidates.get(row.id)
    // Overlapping pairs cannot be added together or interpreted as a trio.
    if (!prev || row.games > prev.games || (row.games === prev.games && row.rate < prev.rate)) {
      const common = card.tags.find((tag) => tags[tag] && picked.some((p) => p.tags.includes(tag)))
      candidates.set(row.id, { ...row, focus: common ? tags[common] : undefined })
    }
  }
  const collect = (rows: ComboObservation[], kind: 'pair' | 'trio' | 'partial') => {
    for (const [ids, games, rate] of rows) {
      if (ids.length !== (kind === 'trio' ? 3 : 2) || new Set(ids).size !== ids.length) continue
      const missing = ids.filter((id) => !selected.includes(id))
      if (missing.length !== 1) continue
      const partner = kind === 'partial' ? ids.find((id) => id !== missing[0]) : undefined
      consider({ id: missing[0], kind, games, rate, partner })
    }
  }
  // Only compare rows of one kind. The two sources use different populations.
  if (third) collect(data.trios, 'trio')
  if (!candidates.size) collect(data.pairs, third ? 'partial' : 'pair')
  if (!candidates.size) {
    for (const [id, games, rate] of data.stages[third ? '3' : '2']) {
      if (games >= 500) consider({ id, kind: 'round', games, rate })
    }
  }
  const ranked = [...candidates.values()].sort(compare)
  const shortlist = ranked.slice(0, 3)
  // Keep the leading two single cards. A matching tag can break a near tie for
  // the final slot, without changing a measured rate or implying synergy.
  if (ranked.length > 3 && ranked[0].kind === 'round' && !shortlist.some((row) => row.focus)) {
    const similar = ranked.find((row) => row.focus)
    if (similar && supportAdjusted(shortlist[2]) - supportAdjusted(similar) <= 0.01)
      shortlist[2] = similar
  }
  return shortlist
}
