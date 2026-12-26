import type { EffectiveBuildStyle, GameLiveState, SeedBundle } from '@shared/types'
import type { PurchaseChoice } from '@shared/mayhem'
import { itemFitsStyle } from '../data/boundItemSelection'
import {
  createItemEligibility,
  completedItemIds,
  ownsItemOrEvolution,
  type ItemEligibility
} from './itemConstraints'
import { observationsFor } from './mayhemEvidence'

const styles: Record<EffectiveBuildStyle, string[]> = {
  AD_CRIT: ['crit', 'ad'],
  AD_ONHIT: ['on_hit'],
  AD_CASTER: ['lethality', 'ad', 'bruiser'],
  AP: ['ap'],
  TANK: ['tank'],
  SUPPORT: ['utility', 'support', 'enchanter']
}

/**
 * A single-card equipment sample does not tell us which came first (item or augment).
 * Keep one source per next item and match owned cores as a set: inventory order can change.
 */
export function purchaseChoices(
  bundle: SeedBundle,
  state: GameLiveState,
  heroId: string,
  style: EffectiveBuildStyle,
  canBuy?: ItemEligibility
): PurchaseChoice[] {
  const data = observationsFor(bundle, heroId)
  if (!data) return []
  const local = state.myHeroId === heroId ? state : { ...state, myHeroId: heroId }
  const owned = completedItemIds(bundle, local.currentItemIds)
  const shoe = local.currentItemIds.some(
    (id) => bundle.items[id]?.types.includes('Boots') && (bundle.items[id]?.totalGold ?? 0) >= 700
  )
  const position = owned.length + (shoe ? 1 : 0)
  if (position >= 6 || owned.length >= 5) return []
  const choices: PurchaseChoice[] = []
  const eligible = canBuy ?? createItemEligibility(bundle, local)
  const allowed = (id: string, planned?: readonly string[]) =>
    !ownsItemOrEvolution(bundle, local.currentItemIds, id) && eligible(id, planned)
  const cards = [...new Set(local.pickedAugmentIds)].filter((id) => data.builds[id]).reverse()
  // ResG reports an item combination, without guaranteeing purchase chronology.
  // Require a matching inventory and style. Never treat this as an ordered build.
  if (data.resg && owned.length < 3) {
    const picked = [...new Set(local.pickedAugmentIds)].sort()
    for (const [index, first] of picked.entries()) {
      for (const second of picked.slice(index + 1)) {
        const pairIds = [first, second]
        for (const [items, games, winRate] of data.resg.equipment[pairIds.join('-')] ?? []) {
          if (
            games < 500 ||
            !owned.every((id) => items.some((k) => ownsItemOrEvolution(bundle, [id], k)))
          )
            continue
          for (const itemId of items) {
            if (allowed(itemId) && itemFitsStyle(bundle, itemId, style, true))
              choices.push({ itemId, pairIds, games, winRate })
          }
        }
      }
    }
  }
  for (const augmentId of [...cards, undefined]) {
    const rows = augmentId ? data.builds[augmentId] : data.general
    if (owned.length < 3) {
      for (const [kind, order, games, winRate] of rows.routes) {
        if (!styles[style].includes(kind) || games < 300) continue
        if (!order.slice(0, owned.length).every((id) => ownsItemOrEvolution(bundle, owned, id)))
          continue
        const pending = order.slice(owned.length)
        if (!pending.every((id, i) => allowed(id, pending.slice(0, i)))) continue
        choices.push({ itemId: pending[0], augmentId, order, games, winRate })
      }
    }
    for (const [itemId, games, winRate] of rows.slots[position] ?? []) {
      if (games < 500 || !itemFitsStyle(bundle, itemId, style, true) || !allowed(itemId)) continue
      choices.push({ itemId, augmentId, position: position + 1, games, winRate })
    }
  }
  // Order evidence has priority over isolated slot rows. Never sum counts from overlapping picks.
  const seen = new Set<string>()
  return choices
    .sort(
      (a, b) =>
        Number(!!a.pairIds) - Number(!!b.pairIds) ||
        Number(!!b.order) - Number(!!a.order) ||
        Number(!!b.augmentId) - Number(!!a.augmentId) ||
        b.games - a.games ||
        b.winRate - a.winRate
    )
    .filter((row) => {
      if (seen.has(row.itemId)) return false
      seen.add(row.itemId)
      return true
    })
    .slice(0, 3)
}

export function purchaseReason(bundle: SeedBundle, row: PurchaseChoice): string {
  if (row.pairIds) {
    const names = row.pairIds.map((id) => bundle.augments[id].name).join(' + ')
    return `搭配${names} · 含此装备的三件套 · ${row.games} 场 · ResG，购买先后未知`
  }
  const card = row.augmentId ? bundle.augments[row.augmentId]?.name : undefined
  const sample = row.order ? '前三件顺序' : `第 ${row.position} 件独立样本`
  return `${card ? '搭配' + card + ' · ' : ''}${sample} · ${row.games} 场 · ARAMKit`
}
