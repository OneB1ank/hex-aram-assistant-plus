import { MANALESS_HERO_IDS } from './heroResources'
import type { GameLiveState, SeedBundle } from '@shared/types'
import type { ItemConstraint } from '@shared/seedExtensions'
import { ITEM_EVOLUTIONS, ITEM_EXCLUSIVE_GROUPS } from '@shared/seedMechanics'
import { augmentEffect } from './augmentItemRules'

export type ItemRecommendationState = Pick<
  GameLiveState,
  'myHeroId' | 'currentItemIds' | 'pickedAugmentIds' | 'liveStats'
>

export const ULTIMATE_DEPENDENT_ITEM_IDS = new Set(['6696', '3118', '3073', '2512', '3050'])
const ULTIMATE_DEPENDENT_ITEM_RE =
  /(?<!非)终极技能急速|施放你的终极技能|终极技能对一个英雄造成伤害|终极技能总冷却时间|返还.*终极技能/
const QUEST_CONSUMED_BASES: Readonly<Record<string, readonly string[]>> = {
  '228002': ['3089', '3157', '2420'],
  '223069': ['3068', '6664', '6660'],
  '226668': ['3077', '3074', '3748', '6631', '6698']
}
const DROWNED_GIFT_BLOCKED_ITEM_IDS = new Set(['3083', '3084'])

export function isBackToBasicsPicked(
  bundle: SeedBundle,
  pickedAugmentIds: readonly string[]
): boolean {
  return pickedAugmentIds.some(
    (aid) => aid === '1004' || Boolean(bundle.augments[aid]?.name.includes('回归基本功'))
  )
}

export function isBootQuestAugmentPicked(
  bundle: SeedBundle,
  pickedAugmentIds: readonly string[]
): boolean {
  return pickedAugmentIds.some(
    (aid) => aid === '1343' || Boolean(bundle.augments[aid]?.name.includes('王中王，靴中靴'))
  )
}

export function isPureSpellbladePicked(
  bundle: SeedBundle,
  pickedAugmentIds: readonly string[]
): boolean {
  return pickedAugmentIds.some(
    (aid) => aid === '2018' || /纯粹主义者\s*[-－]\s*术师/.test(bundle.augments[aid]?.name ?? '')
  )
}

export function isBigSpenderPicked(
  bundle: SeedBundle,
  pickedAugmentIds: readonly string[]
): boolean {
  return pickedAugmentIds.some((aid) => aid === '3018' || bundle.augments[aid]?.name === '大腕')
}

export function isDrownedGiftPicked(
  bundle: SeedBundle,
  pickedAugmentIds: readonly string[]
): boolean {
  return pickedAugmentIds.some(
    (aid) => aid === '3063' || bundle.augments[aid]?.name === '溺水之赠礼'
  )
}

export function isUltimateDependentItem(bundle: SeedBundle, id: string): boolean {
  if (id === '226668') return false
  if (ULTIMATE_DEPENDENT_ITEM_IDS.has(id)) return true
  const item = bundle.items[id]
  if (!item) return false
  return ULTIMATE_DEPENDENT_ITEM_RE.test(`${item.brief ?? ''} ${item.fullDesc ?? ''}`)
}

// Index patch rules once. Live overrides are still read on every request.
const groupsByItem = new Map<string, string[]>()
for (const [group, ids] of Object.entries(ITEM_EXCLUSIVE_GROUPS)) {
  for (const id of ids) {
    const groups = groupsByItem.get(id) ?? []
    groups.push(group)
    groupsByItem.set(id, groups)
  }
}

const questOnly = (id: string) => id === '994403' || id === '223069'
const RANGED_ONLY = '3085'
const none: readonly string[] = []
function exclusiveGroups(id: string, stored: ItemConstraint | undefined): readonly string[] {
  const fixed = groupsByItem.get(id)
  const live = stored?.exclusiveGroups
  if (!live?.length) return fixed ?? none
  if (!fixed?.length) return live
  return [...live, ...fixed]
}

export function itemConstraint(bundle: SeedBundle, id: string): ItemConstraint {
  const item = bundle.items[id]
  const stored = bundle.itemConstraints?.[id]
  return {
    purchasable: Boolean(item && item.totalGold > 0),
    acquisition: 'shop',
    hasCrit: item?.types.includes('CriticalStrike'),
    hasOnHit: item?.types.includes('OnHit'),
    ...stored,
    // Cached v0.8.0 constraints must not bypass newly completed deterministic rules.
    ...(questOnly(id) ? { purchasable: false, acquisition: 'quest' as const } : {}),
    evolvesInto:
      stored?.evolvesInto || ITEM_EVOLUTIONS[id]
        ? [...new Set([...(stored?.evolvesInto ?? []), ...(ITEM_EVOLUTIONS[id] ?? [])])]
        : undefined,
    exclusiveGroups: [...new Set(exclusiveGroups(id, stored))],
    ...(id === RANGED_ONLY ? { rangeReq: 'ranged' as const } : {})
  }
}
/** Recognize upgrades transitively; components in an ordinary recipe do not imply ownership. */
export function ownsItemOrEvolution(
  bundle: SeedBundle,
  owned: readonly string[],
  id: string,
  visited?: Set<string>
): boolean {
  if (owned.includes(id)) return true
  if (
    !owned.length ||
    (!bundle.itemConstraints?.[id]?.evolvesInto?.length && !ITEM_EVOLUTIONS[id]?.length)
  )
    return false
  visited ??= new Set<string>()
  if (visited.has(id)) return false
  visited.add(id)
  const follows = (next: string) => ownsItemOrEvolution(bundle, owned, next, visited)
  return Boolean(
    bundle.itemConstraints?.[id]?.evolvesInto?.some(follows) || ITEM_EVOLUTIONS[id]?.some(follows)
  )
}

/** Only real recipe/evolution edges can exempt an owned component from a unique group. */
export function isRecipeComponentOf(
  bundle: SeedBundle,
  componentId: string,
  targetId: string
): boolean {
  if (componentId === targetId) return false
  const visited = new Set<string>()
  // Only inspect actual upgrade edges. Computing every item's full rule
  // (including exclusive groups) for every ingredient dominated this walk.
  const bases = new Map<string, string[]>()
  const addEdges = (base: string, upgrades?: readonly string[]) => {
    for (const upgrade of upgrades ?? []) {
      const parents = bases.get(upgrade) ?? []
      parents.push(base)
      bases.set(upgrade, parents)
    }
  }
  for (const [base, upgrades] of Object.entries(ITEM_EVOLUTIONS)) addEdges(base, upgrades)
  for (const base in bundle.itemConstraints) {
    const upgrades = bundle.itemConstraints[base].evolvesInto
    if (upgrades?.length) addEdges(base, upgrades)
  }
  const visit = (id: string): boolean => {
    if (visited.has(id)) return false
    visited.add(id)
    const components = bundle.itemRecipes?.[id]?.from ?? []
    if (components.includes(componentId) || components.some(visit)) return true
    for (const baseId of bases.get(id) ?? []) {
      if (baseId === componentId || visit(baseId)) return true
    }
    return false
  }
  return visit(targetId)
}

export type ItemEligibility = (id: string, planned?: readonly string[]) => boolean

/**
 * One inventory snapshot per call. The shop, observed routes and later slots
 * share the checks. Only conflicts with the growing plan need to be rechecked.
 */
export function createItemEligibility(
  bundle: SeedBundle,
  state: ItemRecommendationState
): ItemEligibility {
  const backToBasics = isBackToBasicsPicked(bundle, state.pickedAugmentIds)
  const bootQuest = isBootQuestAugmentPicked(bundle, state.pickedAugmentIds)
  const drownedGift = isDrownedGiftPicked(bundle, state.pickedAugmentIds)
  const effects = state.pickedAugmentIds.map((aid) => augmentEffect(bundle, aid))
  const range = effects.some((e) => e.rangeChange === 'melee')
    ? 125
    : (state.liveStats?.stats.attackRange ??
      (state.myHeroId ? bundle.heroCombatProfiles?.[state.myHeroId]?.attackRange : undefined))
  const allowed = new Set<string>()
  for (const effect of effects) {
    if (!effect.allowsExclusiveGroups?.length) continue
    if (
      effect.combinesInto &&
      ownsItemOrEvolution(bundle, state.currentItemIds, effect.combinesInto)
    )
      continue
    for (const group of effect.allowsExclusiveGroups) allowed.add(group)
  }

  const conflicts = (other: string, groups: readonly string[]) =>
    groups.some(
      (group) =>
        groupsByItem.get(other)?.includes(group) ||
        bundle.itemConstraints?.[other]?.exclusiveGroups?.includes(group)
    )
  const available = new Map<string, readonly string[] | false>()
  function checkInventory(id: string): readonly string[] | false {
    const item = bundle.items[id]
    if (
      !item ||
      (backToBasics && isUltimateDependentItem(bundle, id)) ||
      (bootQuest && item.types.includes('Boots')) ||
      (drownedGift && DROWNED_GIFT_BLOCKED_ITEM_IDS.has(id)) ||
      state.currentItemIds.some((other) => QUEST_CONSUMED_BASES[other]?.includes(id))
    )
      return false
    if (
      state.myHeroId &&
      MANALESS_HERO_IDS.has(state.myHeroId) &&
      (bundle.items[id].types.includes('Mana') ||
        [
          '3003',
          '3040',
          '3004',
          '3042',
          '6657',
          '3110',
          '3119',
          '3121',
          '2526',
          '2530',
          '2503',
          '6655'
        ].includes(id))
    )
      return false
    // Only the four shop fields participate here. Avoid constructing hit/crit
    // and upgrade metadata for every item in the shop on every offer.
    const stored = bundle.itemConstraints?.[id]
    if (
      questOnly(id) ||
      !(stored?.purchasable ?? item.totalGold > 0) ||
      (stored?.acquisition && stored.acquisition !== 'shop')
    )
      return false
    if (effects.some((effect) => effect.laterFreeItems?.includes(id))) return false
    const requirement = id === RANGED_ONLY ? 'ranged' : stored?.rangeReq
    if (requirement && (range === undefined || (requirement === 'ranged') !== range >= 300))
      return false
    const groups = exclusiveGroups(id, stored)
    const enforced = allowed.size ? groups.filter((group) => !allowed.has(group)) : groups
    if (
      enforced.length &&
      state.currentItemIds.some(
        (other) =>
          other !== id &&
          conflicts(other, enforced) &&
          !ownsItemOrEvolution(bundle, [other], id) &&
          !isRecipeComponentOf(bundle, other, id)
      )
    )
      return false
    return enforced
  }
  return (id, planned) => {
    let groups = available.get(id)
    if (groups === undefined) {
      groups = checkInventory(id)
      available.set(id, groups)
    }
    if (groups === false) return false
    if (planned)
      for (const other of planned) {
        if (other === id) continue
        if (
          (groups.length && conflicts(other, groups)) ||
          ownsItemOrEvolution(bundle, [other], id) ||
          ownsItemOrEvolution(bundle, [id], other)
        )
          return false
      }
    return true
  }
}

export function canRecommendItem(
  bundle: SeedBundle,
  state: ItemRecommendationState,
  id: string,
  planned?: readonly string[]
): boolean {
  return createItemEligibility(bundle, state)(id, planned)
}

export interface AugmentRequiredItemConflict {
  requiredItemId: string
  requiredItemName: string
  ownedItemId: string
  ownedItemName: string
}

export function findAugmentRequiredItemConflict(
  bundle: SeedBundle,
  state: Pick<GameLiveState, 'currentItemIds' | 'pickedAugmentIds'>,
  candidateAugmentId: string,
  effect = augmentEffect(bundle, candidateAugmentId)
): AugmentRequiredItemConflict | null {
  if (!state.currentItemIds.length) return null
  if (!effect.requiredItems?.length && !effect.anyOfItems?.length) return null
  if (effect.combinesInto && ownsItemOrEvolution(bundle, state.currentItemIds, effect.combinesInto))
    return null
  const augName = bundle.augments[candidateAugmentId]?.name ?? ''
  const combinedEffects = [
    ...state.pickedAugmentIds.map((aid) => augmentEffect(bundle, aid)),
    effect
  ]
  const allowed = new Set(
    combinedEffects
      .filter(
        (eff) =>
          !(eff.combinesInto && ownsItemOrEvolution(bundle, state.currentItemIds, eff.combinesInto))
      )
      .flatMap((eff) => eff.allowsExclusiveGroups ?? [])
  )
  const isSatisfied = (reqId: string): boolean =>
    ownsItemOrEvolution(bundle, state.currentItemIds, reqId) ||
    (augName.startsWith('升级：中娅') &&
      reqId === '3157' &&
      state.currentItemIds.includes('228002'))

  const findBlockingOwned = (reqId: string): string | undefined => {
    const reqGroups = itemConstraint(bundle, reqId).exclusiveGroups ?? []
    return state.currentItemIds.find((ownedId) => {
      if (ownedId === reqId) return false
      if (!QUEST_CONSUMED_BASES[ownedId]?.includes(reqId)) {
        if (!reqGroups.length) return false
        const ownedGroups = itemConstraint(bundle, ownedId).exclusiveGroups ?? []
        if (!reqGroups.some((group) => !allowed.has(group) && ownedGroups.includes(group)))
          return false
      }
      return (
        !ownsItemOrEvolution(bundle, [ownedId], reqId) &&
        !isRecipeComponentOf(bundle, ownedId, reqId)
      )
    })
  }

  for (const reqId of effect.requiredItems ?? []) {
    if (isSatisfied(reqId)) continue
    const ownedId = findBlockingOwned(reqId)
    if (ownedId) {
      return {
        requiredItemId: reqId,
        requiredItemName: bundle.items[reqId]?.name ?? reqId,
        ownedItemId: ownedId,
        ownedItemName: bundle.items[ownedId]?.name ?? ownedId
      }
    }
  }

  const anyOf = effect.anyOfItems ?? []
  if (anyOf.length > 0 && !anyOf.some(isSatisfied)) {
    const blockers = anyOf
      .map((reqId) => ({ reqId, ownedId: findBlockingOwned(reqId) }))
      .filter((row): row is { reqId: string; ownedId: string } => Boolean(row.ownedId))
    if (blockers.length === anyOf.length) {
      const first = blockers[0]
      return {
        requiredItemId: first.reqId,
        requiredItemName: bundle.items[first.reqId]?.name ?? first.reqId,
        ownedItemId: first.ownedId,
        ownedItemName: bundle.items[first.ownedId]?.name ?? first.ownedId
      }
    }
  }

  return null
}
export function completedItemIds(bundle: SeedBundle, ids: readonly string[]): string[] {
  return ids.filter(
    (id) => bundle.items[id]?.totalGold >= 2000 && !bundle.items[id].types.includes('Boots')
  )
}
