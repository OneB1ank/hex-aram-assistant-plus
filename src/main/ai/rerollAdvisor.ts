import type {
  AugmentRarity,
  RerollAction,
  RerollOfferAdvice,
  SeedBundle,
  SituationalAugmentEval
} from '@shared/types'

const RARITY_LABELS: Record<AugmentRarity, string> = {
  prismatic: '棱彩',
  gold: '黄金',
  silver: '白银'
}

const LIMITATION =
  '仅按已收录、未见的参考卡等权估算一次刷新后的最佳推荐分变化。实际卡池与抽取概率未知，推荐分不能解释为胜率。'

interface RerollContext {
  round?: string
  spentSlots?: readonly number[]
  seenAugmentIds?: readonly string[]
  upgradeFirst?: boolean
  roundIds?: ReadonlySet<string>
}

export function rerollTier(rarity: AugmentRarity, upgrade: boolean): AugmentRarity {
  return upgrade ? (rarity === 'silver' ? 'gold' : 'prismatic') : rarity
}

function reliable(card: SituationalAugmentEval): boolean {
  return (
    !!card.statistics &&
    !card.statistics.lowSample &&
    !card.referenceOnly &&
    !card.lowSampleRelative &&
    !card.excluded &&
    !card.hasConflict &&
    Number.isFinite(card.rankingScore)
  )
}

function keepReason(best: SituationalAugmentEval): string {
  const combo = best.comboSample
  if (combo) {
    const size = combo.ids.length === 3 ? '三卡' : '双卡'
    const scope = combo.partial ? '仅' + size : size
    if (combo.games < 500) return '综合靠前，' + scope + '样本少'
    if (best.comboName) return scope + '联动参考'
    return '综合靠前，' + scope + '仅供参考'
  }
  if (best.comboBasis === 'mechanism') return '机制推断 · ' + best.comboName
  if (best.comboName) return '组合参考'
  return best.funSignal?.level === 'high' ? best.funSignal.label : '同阶推荐分靠前'
}

interface ReferenceScores {
  scores: number[]
  average: number | null
  upperQuartile: number | null
  inRound: boolean
}

/** One replacement at a time. The other cards are retained and can still be picked. */
export function evaluateRerollAdvice(
  bundle: SeedBundle,
  pickedAugmentIds: string[],
  candidates: SituationalAugmentEval[],
  referenceCandidates: SituationalAugmentEval[],
  remaining?: number,
  context: RerollContext = {}
): {
  annotatedCandidates: SituationalAugmentEval[]
  rerollAdvice: RerollOfferAdvice | null
} {
  if (candidates.length < 2) return { annotatedCandidates: candidates, rerollAdvice: null }

  const spent = new Set(context.spentSlots)
  const upgrade = !!context.upgradeFirst && spent.size === 0
  const targetTier = (card: SituationalAugmentEval) =>
    rerollTier(bundle.augments[card.augmentId]?.rarity ?? 'gold', upgrade)
  const used = (ev: SituationalAugmentEval) =>
    spent.has(ev.slotIndex ?? candidates.findIndex((c) => c.augmentId === ev.augmentId))
  const excluded = new Set([
    ...pickedAugmentIds,
    ...(context.seenAugmentIds ?? []),
    ...candidates.map((c) => c.augmentId)
  ])
  const references = [...new Map(referenceCandidates.map((c) => [c.augmentId, c])).values()].filter(
    (c) => !excluded.has(c.augmentId) && reliable(c)
  )
  const trusted = candidates.filter(reliable)
  const bestScore = Math.max(...trusted.map((c) => c.rankingScore))
  const cache = new Map<AugmentRarity, ReferenceScores>()
  const getReference = (rarity: AugmentRarity): ReferenceScores => {
    const cached = cache.get(rarity)
    if (cached) return cached
    const byTier = references.filter((c) => bundle.augments[c.augmentId]?.rarity === rarity)
    const byRound = context.roundIds ? byTier.filter((c) => context.roundIds?.has(c.augmentId)) : []
    const inRound = byRound.length >= 4
    const scores = (inRound ? byRound : byTier).map((c) => c.rankingScore).sort((a, b) => b - a)
    const result = {
      inRound,
      scores,
      average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
      upperQuartile: scores.length ? scores[Math.floor(scores.length * 0.25)] : null
    }
    cache.set(rarity, result)
    return result
  }

  const annotatedCandidates = candidates.map((ev): SituationalAugmentEval => {
    const rarity = targetTier(ev)
    const reference = getReference(rarity)
    const higherCount = reference.scores.filter((score) => score > ev.rankingScore + 0.5).length
    let rerollAction: RerollAction = 'consider'
    let rerollReason = '推荐分接近同阶参考，结合路线与剩余刷新次数决定'

    if (ev.hasConflict) {
      rerollAction = 'reroll'
      rerollReason = '机制冲突，建议优先刷掉'
    } else if (ev.excluded) {
      rerollReason = '结算口径失真，按机制判断'
    } else if (
      !ev.statistics ||
      ev.statistics.lowSample ||
      ev.referenceOnly ||
      ev.lowSampleRelative
    ) {
      if (ev.funSignal?.level === 'high' && ev.comboName) {
        rerollAction = 'keep'
        rerollReason = `${ev.funSignal.label}：${ev.funSignal.reason}；小样本机制提示，非联合胜率`
      } else {
        rerollReason = '样本不足，仅供参考，不据此强推保留或刷新'
      }
    } else if (ev.comboName || (ev.funSignal?.level === 'high' && ev.ruleAdjustment >= 1.5)) {
      rerollAction = 'keep'
      rerollReason = ev.comboName
        ? ev.comboSample
          ? '同英雄组合有实测记录，可保留'
          : '机制组合匹配，优先保留；未验证组合胜率'
        : `${ev.funSignal!.label}：${ev.funSignal!.reason}；机制提示，非联合胜率`
    } else if (
      reference.scores.length < 4 ||
      reference.average === null ||
      reference.upperQuartile === null
    ) {
      rerollReason = '同阶参考不足，不能据此判断刷新收益'
    } else if (ev.rankingScore >= Math.max(reference.upperQuartile, reference.average + 1.8)) {
      rerollAction = 'keep'
      rerollReason = '推荐分位于同阶参考前列，可优先保留'
    } else if (ev.funSignal?.level === 'high') {
      rerollAction = 'consider'
      rerollReason = `${ev.funSignal.label}：${ev.funSignal.reason}；机制提示，非联合胜率`
    } else if (
      ev.rankingScore < reference.average - 0.4 &&
      higherCount >= Math.min(4, Math.ceil(reference.scores.length * 0.75))
    ) {
      rerollAction = 'reroll'
      rerollReason = `推荐分低于同阶参考均分${reference.average.toFixed(1)}分，可考虑刷新`
    }
    let rerollGain: number | undefined
    if (used(ev)) {
      if (rerollAction === 'reroll') rerollAction = 'consider'
      rerollReason = '这个卡位本轮已刷，仍可选择当前卡'
    } else if (
      remaining !== 0 &&
      reference.scores.length >= 4 &&
      Number.isFinite(bestScore) &&
      (reliable(ev) || ev.hasConflict)
    ) {
      const retained = Math.max(
        ...trusted.filter((c) => c.augmentId !== ev.augmentId).map((c) => c.rankingScore)
      )
      const projected =
        reference.scores.reduce((sum, value) => sum + Math.max(retained, value), 0) /
        reference.scores.length
      rerollGain = Number((projected - bestScore).toFixed(2))
      if (rerollAction === 'reroll' && !ev.hasConflict && rerollGain <= 0.05) {
        rerollAction = 'consider'
        rerollReason = '保留其他卡后，预计改善很小'
      }
    }
    return { ...ev, rerollAction, rerollReason, rerollGain }
  })

  const usable = annotatedCandidates.filter((c) => !c.excluded && !c.hasConflict)
  const ranked = [...(usable.length ? usable : annotatedCandidates)].sort(
    (a, b) => b.rankingScore - a.rankingScore
  )
  const best =
    ranked.find((c) => c.isRecommendedPick && reliable(c)) ??
    ranked.find((c) => c.rerollAction === 'keep') ??
    ranked.find((c) => c.isRecommendedPick) ??
    ranked[0]
  const bestName = bundle.augments[best.augmentId]?.name || '当前候选'
  const rarity = targetTier(best)
  const rarityLabel = RARITY_LABELS[rarity]
  const reference = getReference(rarity)
  const allWeak = annotatedCandidates.every(
    (c) =>
      c.rerollAction === 'reroll' ||
      (used(c) &&
        (c.hasConflict ||
          (reliable(c) && c.rankingScore < best.rankingScore && best.rerollAction === 'reroll')))
  )
  const saveLast =
    remaining === 1 &&
    !allWeak &&
    !best.hasConflict &&
    !best.excluded &&
    (best.rerollAction === 'keep' ||
      (best.rerollAction !== 'reroll' &&
        best.statistics &&
        !best.statistics.lowSample &&
        !best.referenceOnly &&
        !best.lowSampleRelative &&
        reference.scores.length >= 4 &&
        reference.average !== null &&
        best.rankingScore >= reference.average))
  const targets = annotatedCandidates
    .filter((c) => c.rerollAction === 'reroll')
    .sort(
      (a, b) =>
        Number(b.hasConflict) - Number(a.hasConflict) ||
        (b.rerollGain ?? 0) - (a.rerollGain ?? 0) ||
        a.rankingScore - b.rankingScore
    )
  const directLock = best.rerollAction === 'keep' && reliable(best)
  const suggestedRerollIds = targets
    .slice(0, saveLast || directLock ? 0 : upgrade || remaining === undefined ? 1 : remaining)
    .map((c) => c.augmentId)
  for (const ev of targets) {
    if (!suggestedRerollIds.includes(ev.augmentId)) {
      ev.rerollAction = 'consider'
      ev.rerollReason =
        remaining === 0
          ? '本轮刷新已用完'
          : directLock
            ? '已有可直接选择的强化，保留刷新'
            : saveLast
              ? '已有可用选项，保留最后一次刷新'
              : '刷新有限，优先处理更弱的卡'
    }
  }
  const suggested = suggestedRerollIds.length ? targets[0] : undefined
  const estimate =
    suggested && suggested.rerollGain !== undefined
      ? {
          augmentId: suggested.augmentId,
          gain: suggested.rerollGain,
          rarityLabel: RARITY_LABELS[targetTier(suggested)],
          upgraded: upgrade && bundle.augments[suggested.augmentId]?.rarity !== 'prismatic',
          count: getReference(targetTier(suggested)).scores.length
        }
      : undefined
  const shouldReroll = remaining !== undefined && allWeak && suggestedRerollIds.length > 0
  const weakest = targets[0] ?? best
  const weakestName = bundle.augments[weakest.augmentId]?.name || '较弱候选'
  let summary: string
  if (remaining === 0 || annotatedCandidates.every(used)) {
    summary = usable.length ? `刷新已用完，优先考虑【${bestName}】` : '刷新已用完，按机制取舍'
  } else if (remaining === undefined && suggested) {
    summary = `次数未知 · 若有刷新，先刷【${weakestName}】`
  } else if (saveLast) {
    summary = `保留最后一次，优先考虑【${bestName}】`
  } else if (remaining === 1 && suggestedRerollIds.length) {
    summary = `最后一次，优先刷【${weakestName}】`
  } else if (!usable.length) {
    summary = '候选存在统计排除或机制冲突，结合剩余刷新次数处理'
  } else if (shouldReroll && reference.average !== null) {
    summary = estimate?.upgraded
      ? `建议刷新 · 先刷【${weakestName}】升至${estimate.rarityLabel}`
      : `建议刷新 · 优先刷【${weakestName}】`
  } else if (directLock) {
    summary = `直接锁【${bestName}】 · ${keepReason(best)}`
  } else if (reference.scores.length < 4) {
    summary = `参考不足，按机制考虑【${bestName}】`
  } else if (
    !best.statistics ||
    best.referenceOnly ||
    best.lowSampleRelative ||
    best.statistics.lowSample
  ) {
    summary = '样本偏少，按机制和已选强化取舍'
  } else if (suggestedRerollIds.length) {
    const name = bundle.augments[suggestedRerollIds[0]]?.name || '较低分候选'
    summary = suggestedRerollIds.includes(best.augmentId)
      ? `优先刷【${name}】，其他候选按机制取舍`
      : `可拿【${bestName}】，有刷新可先刷掉【${name}】`
  } else {
    summary = `可拿【${bestName}】，本轮同阶参考接近`
  }

  return {
    annotatedCandidates,
    rerollAdvice: {
      basis: 'heuristic-ranking',
      round: context.round,
      estimate,
      estimateBasis: (suggested ? getReference(targetTier(suggested)) : reference).inRound
        ? 'round'
        : 'all',
      shouldReroll,
      rarityLabel,
      poolAverageScore: reference.average === null ? null : Number(reference.average.toFixed(2)),
      bestCandidateScore: best.rankingScore,
      higherScoreReferenceCount: reference.scores.filter((score) => score > best.rankingScore + 0.5)
        .length,
      referencePoolSize: reference.scores.length,
      suggestedRerollIds,
      summary,
      limitation: LIMITATION
    }
  }
}
