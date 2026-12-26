import type { AugmentMeta, GameLiveState, SeedBundle } from '@shared/types'
import { augmentEffect } from './augmentItemRules'
import { evaluateSpecialConflicts } from './augmentCombos'
import type { GlobalMatchContext } from './matchContext'
import { evaluateAugmentFunSignal } from './augmentFunSignals'
import { itemToAugmentSynergy } from './itemToAugmentSynergy'
import {
  completedItemIds,
  findAugmentRequiredItemConflict,
  isUltimateDependentItem,
  itemConstraint
} from './itemConstraints'
import { evaluatePairs } from './augmentPairEvidence'
import { currentAugmentStage } from './scoringBaseline'
import { classifyCardTraits, type ScoreBucket, type ScoreFactor } from './augmentTraits'
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

export function prepareScoreContext(
  bundle: SeedBundle,
  state: GameLiveState,
  ctx: GlobalMatchContext
) {
  const stage = currentAugmentStage(state)
  const hasHardCc = ctx.myHero ? bundle.heroCombatProfiles?.[ctx.myHero.id]?.hasHardCc : undefined
  const itemNames = (ids: readonly string[]): string[] => [
    ...new Set(
      ids.map((id) => bundle.items[id]?.name).filter((name): name is string => Boolean(name))
    )
  ]
  const ownedUltimateItemNames = itemNames(
    state.currentItemIds.filter((id) => isUltimateDependentItem(bundle, id))
  )
  const ownedRangedOnlyItemNames = itemNames(
    state.currentItemIds.filter((id) => itemConstraint(bundle, id).rangeReq === 'ranged')
  )
  const completed = completedItemIds(bundle, state.currentItemIds)
  const invested = completed.length > 0
  const isCarryFighter =
    ctx.myHero?.roles.includes('fighter') === true &&
    !ctx.myHero.roles.includes('tank') &&
    (ctx.myHero.roles.includes('assassin') ||
      ctx.myHero.roles.includes('mage') ||
      ctx.effectiveStyle === 'AD_CRIT' ||
      ctx.effectiveStyle === 'AP')
  const ownFrontline =
    (invested && ctx.effectiveStyle === 'TANK') ||
    ctx.myHero?.roles.includes('tank') === true ||
    (ctx.myHero?.roles.includes('fighter') === true && !isCarryFighter)
  const ownProtector =
    (invested && (ctx.effectiveStyle === 'TANK' || ctx.effectiveStyle === 'SUPPORT')) ||
    ctx.myHero?.roles.includes('support') === true ||
    ctx.myHero?.roles.includes('tank') === true
  const mixedDamageHero =
    ctx.myHero?.damageType === 'MIXED' || (invested && ctx.effectiveStyle === 'AD_ONHIT')
  return {
    stage,
    hasHardCc,
    ownedUltimateItemNames,
    ownedRangedOnlyItemNames,
    completed,
    ownFrontline,
    ownProtector,
    mixedDamageHero
  }
}

export function scoreFactors(
  bundle: SeedBundle,
  state: GameLiveState,
  ctx: GlobalMatchContext,
  meta: AugmentMeta,
  baseline: number,
  hasStage: boolean,
  highBandSignal?: { highGames: number; highDelta: number; allDelta: number },
  context = prepareScoreContext(bundle, state, ctx)
) {
  const effect = augmentEffect(bundle, meta.id)
  const extra = bundle.augmentEffects?.[meta.id]?.synergyTags
  const tags = extra?.length ? [...meta.tags, ...extra] : meta.tags
  const traits = classifyCardTraits(meta, tags)
  const factors: ScoreFactor[] = []
  const add = (
    bucket: ScoreBucket,
    deltaPoints: number,
    reason: string,
    tag?: string,
    priority = 50
  ): void => {
    factors.push({ bucket, deltaPoints, reason, tag, priority })
  }
  const {
    stage,
    hasHardCc,
    ownedUltimateItemNames,
    ownedRangedOnlyItemNames,
    completed,
    ownFrontline,
    ownProtector,
    mixedDamageHero
  } = context
  if (hasStage && bundle.componentSources?.[`cn-stage:${ctx.myHero?.id}:${stage}:${meta.id}`]) {
    add('timing', 0, `第 ${stage} 轮国服实测胜率`, '国服分轮观测', 70)
  }
  if (
    highBandSignal &&
    highBandSignal.highGames >= 300 &&
    highBandSignal.highDelta >= 0.025 &&
    highBandSignal.highDelta - highBandSignal.allDelta >= 0.015
  ) {
    add(
      'timing',
      0,
      `前 5% 高分段相对胜率 +${(highBandSignal.highDelta * 100).toFixed(1)}%（${highBandSignal.highGames} 场）`,
      '前5%高分强卡',
      69
    )
  }
  const requiredExclusiveConflict = findAugmentRequiredItemConflict(bundle, state, meta.id, effect)
  const conflict =
    ctx.myHero &&
    evaluateSpecialConflicts(
      ctx.pickedMetas,
      meta,
      ctx.myHero,
      ctx.isManalessHero,
      hasHardCc,
      ownedUltimateItemNames,
      {
        dataset: bundle.meta,
        ownedRangedOnlyItemNames,
        requiredExclusiveConflict
      }
    )
  if (conflict) add('conflict', conflict.penaltyPoints, conflict.reason, conflict.tag, 100)
  const pair = conflict?.hardConflict
    ? undefined
    : evaluatePairs(bundle, ctx, meta, ctx.myHero?.smoothedWinRate ?? baseline / 100)
  if (pair)
    add(
      'combo',
      pair.points,
      pair.reason,
      pair.observed ? (pair.points < 0 ? '组合观测偏低' : '组合观测参考') : '⚡ 黄金连招',
      92
    )
  const ownedSynergy = conflict?.hardConflict
    ? undefined
    : itemToAugmentSynergy(bundle, state, meta, completed)
  if (ownedSynergy) add('route', ownedSynergy.score, ownedSynergy.reason, ownedSynergy.label, 89)
  const fun = evaluateAugmentFunSignal(bundle, state, ctx, meta, pair ?? null, effect)
  if (ctx.builtTankCount >= 2 && traits.isFragilePenalty) {
    add('route', -1.2, '减生命机制背离已有坦克投入', '与肉装背离', 65)
  }
  if (!hasStage && traits.isScalingQuest) {
    if (state.currentLevel < 7)
      add('timing', 1.2, '早期有更多时间完成成长或任务；机制参考', '前期成长空间', 48)
    if (state.currentLevel >= 14)
      add('timing', -1.5, '本轮剩余成长时间有限；机制参考', '后期慢热风险', 58)
  }
  const radar = ctx.threatRadar
  const burnOnlyTankBuster =
    tags.includes('burn') &&
    !tags.includes('onhit') &&
    !/巨人杀手|侵蚀|腐蚀|真实伤害|最大生命值(?:的)?(?:额外)?(?:魔法|物理|真实)?伤害|百分比(?:最大)?生命/.test(
      traits.text
    )
  const pureAdStyle = ctx.effectiveStyle.startsWith('AD_') && ctx.myHero?.damageType === 'AD'
  if (
    (radar.enemyTankCount >= 2 || (radar.enemyHealthStackers ?? 0) >= 2) &&
    traits.isTankBuster &&
    !(burnOnlyTankBuster && pureAdStyle)
  ) {
    const reason =
      radar.enemyTankCount >= 2
        ? `针对敌方 ${radar.enemyTankCount} 名前排`
        : `针对敌方 ${radar.enemyHealthStackers} 名高血量目标`
    add('team', 1.5, reason, '🎯 敌方前排·融血牛', 68)
  }
  if (radar.enemyDiveThreat >= 2) {
    if (traits.isFragilePenalty)
      add(
        'team',
        -2,
        `敌 ${radar.enemyDiveThreat} 名突进，减血加剧生存风险`,
        `⚠️ 敌${radar.enemyDiveThreat}突脸慎选`,
        85
      )
    else if (traits.isAntiDive)
      add('team', 1.2, `防敌方 ${radar.enemyDiveThreat} 名突进`, '防突脸容错', 65)
  }
  if (ctx.fedBossHero) {
    if (traits.isAntiDive)
      add(
        'team',
        1.2,
        `防 ${radar.fedBossKills} 杀【${ctx.fedBossHero.name}】`,
        `🎯 防${ctx.fedBossHero.name}`,
        78
      )
    if (traits.isFragilePenalty)
      add(
        'team',
        -1.5,
        `敌方【${ctx.fedBossHero.name}】发育领先，慎减生命`,
        `防${ctx.fedBossHero.name}秒杀`,
        80
      )
  }
  if (ctx.enemyPokeThreat >= 2 && traits.isSustainAntiPoke)
    add('team', 1, `敌 ${ctx.enemyPokeThreat} 名消耗英雄，续航有助拉扯`, '抵抗消耗', 54)
  const hasProtectionOrCc =
    traits.isAntiDive ||
    /禁锢|定身|击飞|晕眩|眩晕|压制|恐惧|嘲讽|魅惑|stun|root|knock.?up|suppress/i.test(traits.text)
  if (ctx.allyHasNoTank && traits.isTankCard && ownFrontline) {
    add('team', 1.3, '我方实际阵容缺少坦克前排', '🤝 补全队前排', 66)
  }
  if (
    ctx.team.allyHasStrongEnchanter &&
    tags.some((tag) => ['heal', 'shield', 'haste', 'onhit'].includes(tag))
  ) {
    add('team', 0.8, '队友软辅可放大续航或持续作战收益', '🤝 联动软辅续航', 63)
  }
  if (
    ctx.team.allyHasNoEngage &&
    ownFrontline &&
    (tags.includes('mobility') || /雪球|突进|位移|进场/.test(traits.text))
  ) {
    add('team', 1, '我方缺少先手开团，进场能力可补足阵容', '🤝 补全队先手开团', 64)
  }
  if (ctx.team.allyFedCarry && ownProtector && hasProtectionOrCc) {
    add('team', 1, `保护我方发育领先的【${ctx.team.allyFedCarry.name}】`, '🤝 保护我方大核', 67)
  }
  if (
    ctx.allyApCount >= 3 &&
    (traits.isTankBuster ||
      tags.includes('onhit') ||
      /护甲穿透|穿甲|减抗|侵蚀|撕裂/.test(traits.text))
  ) {
    add('team', 1, '我方偏法伤，物理穿透或特效可补充伤害结构', '🤝 破魔抗/混伤补位', 62)
  }
  if (ctx.allyAdCount >= 3 && mixedDamageHero && (tags.includes('burn') || traits.isApFriendly)) {
    add('team', 1, '我方偏物理，混伤英雄补充法术伤害可避免叠甲', '🤝 补法伤防叠甲', 61)
  }
  const buckets = { combo: 0, route: 0, team: 0, timing: 0, conflict: 0 }
  for (const factor of factors) buckets[factor.bucket] += factor.deltaPoints
  buckets.combo = clamp(buckets.combo, -2, 2.8)
  buckets.route = clamp(buckets.route, -2.5, 1.8)
  buckets.team = clamp(buckets.team, -1.2, 1.2)
  buckets.timing = clamp(buckets.timing, -1.2, 1)
  buckets.conflict = clamp(buckets.conflict, -6, 0)
  const funBonus = fun.balancedBonus
  const nonConflict = clamp(
    buckets.combo + buckets.route + buckets.team + buckets.timing + funBonus,
    -3,
    4.8
  )
  const contributions = conflict?.hardConflict
    ? { combo: 0, route: 0, team: 0, timing: 0, conflict: -20, fun: 0, cap: 0 }
    : {
        ...buckets,
        fun: funBonus,
        cap: nonConflict - buckets.combo - buckets.route - buckets.team - buckets.timing - funBonus
      }
  return {
    hasConflict: Boolean(conflict?.hardConflict),
    comboName: pair?.comboName,
    comboSample: pair?.sample,
    secondaryCombo: pair?.secondary,
    comboBasis:
      pair?.comboName && !pair.sample
        ? pair.observed
          ? ('estimated' as const)
          : ('mechanism' as const)
        : undefined,
    comboPartnerName: pair?.partnerNames,
    funSignal: conflict?.hardConflict
      ? undefined
      : ownedSynergy
        ? {
            level: 'high' as const,
            label: ownedSynergy.label,
            reason: ownedSynergy.reason,
            bonusPoints: ownedSynergy.score
          }
        : fun.signal,
    routeFitTag: fun.routeFitTag,
    factors: factors.sort((a, b) => b.priority - a.priority),
    buckets: contributions,
    adjustment: conflict?.hardConflict ? -20 : buckets.conflict + nonConflict
  }
}
