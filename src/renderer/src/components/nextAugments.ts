import { hardAugmentConflict } from '@shared/augmentCompatibility'
import type { MayhemGuide, ComboObservation } from '@shared/mayhem'
import type { AugmentMeta, AugmentRarity } from '@shared/types'

export interface NextAugment {
  id: string
  kind: 'pair' | 'trio' | 'partial' | 'round'
  partner?: string
  focus?: string
  resg?: boolean
  trioContext?: { games: number; rate: number }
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

function compare(a: NextAugment, b: NextAugment, mixed: boolean) {
  if (mixed || a.games < 500 || b.games < 500) return b.games - a.games || a.id.localeCompare(b.id)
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
  const supported = [data.overall, data.trioSingles, data.resg?.singles ?? []].map(
    (rows) => new Set(rows.filter(([, n]) => n >= 300).map(([id]) => id))
  )
  const strength = (row: NextAugment) => {
    const trio = row.kind === 'trio'
    const singles = supported[trio ? 1 : row.resg ? 2 : 0]
    const calibrated = [row.id, ...(row.partner ? [row.partner] : selected)].every((id) =>
      singles.has(id)
    )
    return Number(calibrated) + row.games / (row.games + (trio ? 1500 : 700))
  }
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
    if (prev) {
      const difference = strength(row) - strength(prev)
      if (difference < 0 || (difference === 0 && prev.kind === row.kind && row.rate >= prev.rate))
        return
      if (prev.kind === 'trio' && row.kind === 'partial') {
        row.trioContext = { games: prev.games, rate: prev.rate }
      } else if (prev.trioContext) row.trioContext = prev.trioContext
    }
    const common = card.tags.find((tag) => tags[tag] && picked.some((p) => p.tags.includes(tag)))
    candidates.set(row.id, { ...row, focus: common ? tags[common] : undefined })
  }
  const collect = (rows: ComboObservation[], kind: 'pair' | 'trio' | 'partial', resg = false) => {
    for (const [ids, games, rate] of rows) {
      if (ids.length !== (kind === 'trio' ? 3 : 2) || new Set(ids).size !== ids.length) continue
      const missing = ids.filter((id) => !selected.includes(id))
      if (missing.length !== 1) continue
      const partner = kind === 'partial' ? ids.find((id) => id !== missing[0]) : undefined
      consider({ id: missing[0], kind, games, rate, partner, resg })
    }
  }
  if (third) collect(data.trios, 'trio')
  collect(data.pairs, third ? 'partial' : 'pair')
  if (data.resg) collect(data.resg.pairs, third ? 'partial' : 'pair', true)
  if (!candidates.size) {
    for (const [id, games, rate] of data.stages[third ? '3' : '2']) {
      if (games >= 500) consider({ id, kind: 'round', games, rate })
    }
  }
  const ranked = [...candidates.values()]
  const mixed = ranked.some((v) => v.resg !== ranked[0].resg || v.kind !== ranked[0].kind)
  ranked.sort((a, b) => compare(a, b, mixed))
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
