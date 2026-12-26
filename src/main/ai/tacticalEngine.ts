import { enemyPurchaseNote } from './enemyPurchaseNote'
import { planDynamicItems } from './dynamicItemPlanner'
import { buildHeroDetailGuide } from '../data/synergyEngine'
import { shoppingAvailability } from '@shared/augmentSelection'
import { modeRestriction } from '@shared/gameMode'
import { buildRouteOptions } from './buildRouteOptions'
import type { GameLiveState, SeedBundle, TacticalAdvice } from '@shared/types'
import { computeStatAnvilFocus } from './augmentCombos'
import { evaluateSituationalAugments } from './augmentScoring'
import { analyzeMatchContext } from './matchContext'
import { evaluateRerollAdvice, rerollTier } from './rerollAdvisor'
import { currentAugmentStage } from './scoringBaseline'
import { observationsFor } from './mayhemEvidence'
import { buildChampSelectBrief } from './champSelectBrief'

export { evaluateSituationalAugments }

export function computeLocalTacticalAdvice(
  bundle: SeedBundle,
  state: GameLiveState,
  selectedHeroId: string | null,
  options: { forHud?: boolean; drawerOpen?: boolean } = {}
): TacticalAdvice {
  if (options.forHud) {
    const detailed = state.isDead || options.drawerOpen
    const normalizePlayer = <Player extends { kills: number; deaths: number }>(
      player: Player
    ): Player => ({
      ...player,
      kills: detailed
        ? player.kills
        : player.kills >= 6 && player.kills - player.deaths >= 4
          ? 6
          : 0,
      deaths: detailed ? player.deaths : 0
    })
    state = {
      ...state,
      currentGold: options.drawerOpen && state.isDead ? state.currentGold : 0,
      allyPlayers: state.allyPlayers?.map(normalizePlayer),
      enemyPlayers: state.enemyPlayers.map(normalizePlayer),
      lastKillerHeroId: state.isDead ? state.lastKillerHeroId : null,
      liveStats: state.liveStats
        ? {
            ...state.liveStats,
            stats: {
              ...state.liveStats.stats,
              attackRange:
                state.isMelee === undefined
                  ? state.liveStats.stats.attackRange
                  : state.isMelee
                    ? 150
                    : 550
            }
          }
        : state.liveStats
    }
  }
  const heroId = selectedHeroId || state.myHeroId || Object.keys(bundle.heroes)[0]
  const guide = buildHeroDetailGuide(bundle, heroId)
  const ctx = analyzeMatchContext(bundle, state, heroId)
  const { myHero, threatRadar, fedBoss, fedBossHero } = ctx
  const shopping = shoppingAvailability(state)
  const route = ctx.route
  const restriction = modeRestriction(state)
  if (restriction)
    return {
      route,
      shopping,
      headline: restriction,
      threatRadar,
      recommendedSpells: null,
      availableArchetypes: [],
      activeArchetypeId: null,
      recommendedShoe: null,
      immediateNextItem: null,
      dynamicBuildPlan: [],
      situationalCandidates: [],
      rerollAdvice: null,
      counterItemIds: [],
      fountainRationale: null,
      nextAugmentFocus: restriction,
      playstyleTips: [restriction]
    }
  // The overlay never displays equipment while picking a card or a champion.
  // The desktop guide and the simulator's full advice keep every field.
  const draft =
    state.connectionMode === 'lcu-champ-select' || state.simulatorScene === 'champ-select'
  const showItems = !options.forHud || (!draft && shopping.status !== 'blocked')
  const details = !options.forHud || (showItems && options.drawerOpen === true)
  const availableArchetypes = details ? buildRouteOptions(bundle, myHero, guide) : []
  const activeArchetype = guide?.archetypes.find((a) => a.id === state.selectedArchetypeId) || null

  const {
    purchaseOptions,
    recommendedShoe,
    dynamicBuildPlan,
    immediateNextItem,
    fountainShopping,
    fountainRationale,
    counterItemIds
  } = showItems
    ? planDynamicItems(
        bundle,
        state,
        guide,
        ctx,
        !options.forHud || (details && shopping.status === 'ready'),
        !details
      )
    : {
        purchaseOptions: undefined,
        recommendedShoe: null,
        dynamicBuildPlan: [],
        immediateNextItem: null,
        fountainShopping: undefined,
        fountainRationale: null,
        counterItemIds: []
      }

  // OCR can replace individual slots before the offer list catches up. Never
  // recommend an invisible card, a stale duplicate or a card already taken.
  const offerIds = state.candidateAugmentIds.filter(
    (id, index, ids) =>
      ids.indexOf(id) === index &&
      !state.pickedAugmentIds.includes(id) &&
      (!options.forHud ||
        state.cardSlots.some(
          (slot) => slot.augmentId === id && !state.unrecognizedCardSlots?.includes(slot.slotIndex)
        ))
  )
  const rawSituationalCandidates = evaluateSituationalAugments(
    bundle,
    state,
    heroId,
    threatRadar,
    offerIds,
    guide,
    ctx
  )
  const spentSlots = state.augmentSelection?.spentSlots
  const upgrade = !!state.upgradeFirstReroll && !spentSlots?.length
  const available = rawSituationalCandidates.filter(
    (c, i) => !spentSlots?.includes(c.slotIndex ?? i)
  )
  const offerRarities = new Set(
    available.map((c) => rerollTier(bundle.augments[c.augmentId]?.rarity ?? 'gold', upgrade))
  )
  const excluded = new Set([
    ...state.pickedAugmentIds,
    ...state.candidateAugmentIds,
    ...(state.seenAugmentIds ?? [])
  ])
  const referenceIds =
    rawSituationalCandidates.length < 2 ||
    !available.length ||
    state.augmentSelection?.rerolls?.remaining === 0
      ? []
      : (guide?.augments || [])
          .filter(
            (s) =>
              s.games > 0 &&
              !s.lowSample &&
              !excluded.has(s.augmentId) &&
              offerRarities.has(bundle.augments[s.augmentId]?.rarity)
          )
          .map((s) => s.augmentId)
  const referenceCandidates = referenceIds.length
    ? evaluateSituationalAugments(bundle, state, heroId, threatRadar, referenceIds, guide, ctx, {
        referenceOnly: true
      })
    : []
  const { annotatedCandidates: situationalCandidates, rerollAdvice } = evaluateRerollAdvice(
    bundle,
    state.pickedAugmentIds,
    rawSituationalCandidates,
    referenceCandidates,
    state.augmentSelection?.rerolls?.remaining,
    {
      spentSlots,
      upgradeFirst: upgrade,
      seenAugmentIds: state.seenAugmentIds,
      round: currentAugmentStage(state),
      roundIds:
        referenceIds.length && bundle.mayhem
          ? new Set(
              observationsFor(bundle, heroId)
                ?.stages[currentAugmentStage(state)].filter((row) => row[1] >= 500)
                .map((row) => row[0])
            )
          : undefined
    }
  )

  const headline = activeArchetype
    ? `流派路线 · ${activeArchetype.title}（${activeArchetype.badge}）`
    : route.source === 'manual'
      ? `流派路线 · ${route.title}（手动锁定）`
      : fedBossHero
        ? `综合全局 · 留意敌方 ${fedBoss!.kills} 杀【${fedBossHero.name}】威胁`
        : ctx.inferredFromItems && ctx.effectiveStyle === 'AP' && myHero?.damageType === 'TANK'
          ? '综合全局 · 已识别法强变阵，后续装备按法术方向补齐'
          : state.pickedAugmentIds.length > 0
            ? '综合全局 · 联动已出装备、海克斯与敌我阵容动态推演'
            : '综合全局 · 联动已出装备与敌我阵容动态推演'

  const playstyleTips: string[] = route.warning ? [route.warning] : []
  if (threatRadar.allyDamageWarning) playstyleTips.push(threatRadar.allyDamageWarning)
  if (ctx.enemyPokeThreat >= 2) {
    playstyleTips.push(`敌方 ${ctx.enemyPokeThreat} 长手消耗，优先续航或果断开团`)
  }
  if (ctx.enemyShieldThreat >= 2) {
    playstyleTips.push('敌方护盾较厚，AD 刺客/战士可考虑巨蛇之牙破盾')
  }

  const anvilFocus = details
    ? computeStatAnvilFocus(ctx, { bundle, state, pendingItems: dynamicBuildPlan })
    : undefined

  return {
    route,
    shopping,
    headline,
    threatRadar,
    recommendedSpells: guide?.bestSpells?.[0]?.label || null,
    availableArchetypes,
    activeArchetypeId: route.source === 'manual' ? state.selectedArchetypeId : null,
    recommendedShoe,
    immediateNextItem,
    fountainShopping,
    goldUnavailable:
      !!state.goldUnavailable || !Number.isFinite(state.currentGold) || state.currentGold < 0,
    fountainRationale,
    purchaseOptions,
    enemyPurchaseNote: details
      ? enemyPurchaseNote(bundle, state, ctx, dynamicBuildPlan)
      : undefined,
    champSelectBrief:
      !options.forHud || draft ? buildChampSelectBrief(bundle, guide, ctx, state) : undefined,
    dynamicBuildPlan,
    situationalCandidates,
    rerollAdvice,
    counterItemIds: counterItemIds.slice(0, 3),
    anvilFocus,
    nextAugmentFocus: headline,
    playstyleTips: playstyleTips.slice(0, 2),
    dataScopeNotice: `统计参考当前版本 ${bundle.meta.patch} · ${bundle.meta.modeLabel}`
  }
}
