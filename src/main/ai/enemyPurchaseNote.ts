import type { DynamicBuildStep, GameLiveState, SeedBundle } from '@shared/types'
import type { GlobalMatchContext } from './matchContext'
import { itemConstraint } from './itemConstraints'
import { LIFESTEAL, SHIELD_ITEMS, ANTI_HEAL } from './teamCompAnalyzer'

export function enemyPurchaseNote(
  bundle: SeedBundle,
  state: GameLiveState,
  ctx: GlobalMatchContext,
  plan: DynamicBuildStep[]
): string | undefined {
  if (state.connectionMode !== 'live-in-game') return
  const style = ctx.effectiveStyle
  const pending = plan.filter((row) => !row.owned)
  let latest: string | undefined
  for (const row of state.enemyPurchases ?? []) {
    const item = bundle.items[row.itemId]
    const hero = bundle.heroes[row.heroId]
    if (
      !item ||
      !hero ||
      item.totalGold < 2000 ||
      item.types.includes('Boots') ||
      !state.enemyPlayers.some(
        (player) => player.heroId === row.heroId && player.itemIds.includes(row.itemId)
      )
    )
      continue
    const clock = Math.floor(row.atSec / 60) + ':' + String(row.atSec % 60).padStart(2, '0')
    const note = `${clock} ${hero.name} 新出${item.name}`
    const c = itemConstraint(bundle, row.itemId)
    const pen =
      style === 'AP' && (c.mr ?? 0) > 0
        ? 'voidpen'
        : style.startsWith('AD_') && (c.armor ?? 0) > 0
          ? 'lastwhisper'
          : null
    const response = pending.find((step) => {
      if (
        pen &&
        ctx.relevantResistance &&
        itemConstraint(bundle, step.itemId).exclusiveGroups?.includes(pen)
      )
        return true
      if (
        SHIELD_ITEMS.has(row.itemId) &&
        step.itemId === '6695' &&
        ctx.enemyShieldThreat >= 2 &&
        !ctx.team.allyAntiShieldNames.length
      )
        return true
      return (
        LIFESTEAL.has(row.itemId) &&
        ANTI_HEAL.has(step.itemId) &&
        ctx.team.enemies.some((p) => p.heroId === row.heroId && p.isHealer) &&
        !ctx.team.allyAntiHealNames.length
      )
    })
    if (response) {
      const reason =
        response.itemId === '6695'
          ? '破盾'
          : ANTI_HEAL.has(response.itemId)
            ? '压回复'
            : pen === 'voidpen'
              ? '穿魔抗'
              : '穿护甲'
      return note + ' · 应对 ' + bundle.items[response.itemId].name + '（' + reason + '）'
    }
    latest ??= note
  }
  return latest
}
