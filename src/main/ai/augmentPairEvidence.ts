import { jointObservation } from './mayhemEvidence'
import type { AugmentMeta, SeedBundle, SituationalAugmentEval } from '@shared/types'
import { cnRate } from '../data/cnPriorCalibration'
import { smoothWinRate } from '../data/synergyEngine'
import { findGoldenAugmentCombo, type GoldenComboHit } from './augmentCombos'
import type { GlobalMatchContext } from './matchContext'

export interface PairEvidence {
  points: number
  reason: string
  observed: boolean
  sample?: SituationalAugmentEval['comboSample']
  secondary?: SituationalAugmentEval['comboSample']
  comboName?: string
  partnerNames?: string
}

// Two pairs sharing a card are correlated. Combine ranking signals only, never games or wins.
export function evaluatePairs(
  bundle: SeedBundle,
  ctx: GlobalMatchContext,
  candidate: AugmentMeta,
  prior = ctx.myHero?.smoothedWinRate ?? 0.5
): PairEvidence | undefined {
  if (!ctx.pickedMetas.length) return
  const heroId = ctx.myHero?.id ?? ''
  const partners = ctx.pickedMetas
    .filter((card) => card.id !== candidate.id)
    .sort((a, b) => a.id.localeCompare(b.id))
  const measured = jointObservation(bundle, heroId, candidate.id, partners)
  if (measured) return measured
  const rows = bundle.heroAugmentCombos?.[heroId] ?? []
  const best = new Map<string, (typeof rows)[number]>()
  for (const row of rows) {
    if (
      row.augmentIds.length !== 2 ||
      !(row.games >= 100 && row.wins >= 0 && row.wins <= row.games)
    )
      continue
    const [a, b] = row.augmentIds
    const id = a === candidate.id ? b : b === candidate.id ? a : undefined
    if (!id || id === candidate.id || !partners.some((partner) => partner.id === id)) continue
    const prev = best.get(id)
    if (!prev || row.games > prev.games || (row.games === prev.games && row.wins < prev.wins))
      best.set(id, row)
  }
  const rules: GoldenComboHit[] = []
  const pairs: string[] = []
  const positive: string[] = []
  let weighted = 0
  let weights = 0
  for (const partner of partners) {
    const row = best.get(partner.id)
    if (!row) {
      const rule = findGoldenAugmentCombo([partner], candidate, ctx.pickedMetas)
      if (rule) rules.push(rule)
      continue
    }
    const key = 'pair:' + heroId + ':' + [candidate.id, partner.id].sort().join('_')
    const rate = cnRate(bundle, key, smoothWinRate(row.wins, row.games, prior, 200))
    const fused = Boolean(bundle.componentSources?.['cn-' + key])
    // Smooth each pair first. Saturating weights prevent one popular pair dominating the rest.
    const weight = row.games / (row.games + 200)
    weighted += weight * Math.max(-2, Math.min(2.8, (rate - prior) * 45))
    weights += weight
    if (rate > prior) positive.push(partner.name)
    const sample = fused ? '国服融合组合（' + row.games + '加权样本）' : '（' + row.games + ' 场）'
    pairs.push(partner.name + ' ' + (rate * 100).toFixed(1) + '%' + sample)
  }
  if (!rules.length && !pairs.length) return
  rules.sort((a, b) => b.bonusPoints - a.bonusPoints)
  const first = rules[0]
  const rulePoints = first
    ? Math.min(2.8, first.bonusPoints + 0.2 * Math.min(2, rules.length - 1))
    : 0
  const observedPoints = weights ? weighted / weights : 0
  const points = Math.max(
    -2,
    Math.min(2.8, observedPoints + (weights ? rulePoints * 0.35 : rulePoints))
  )
  const names = rules.map((rule) => rule.partnerName)
  const reasons: string[] = []
  if (pairs.length)
    reasons.push(
      '同英雄双卡平滑胜率（逐对）' +
        pairs.join('、') +
        '，英雄基准 ' +
        (prior * 100).toFixed(1) +
        '%，仅供参考'
    )
  if (first)
    reasons.push(
      rules.length === 1
        ? '机制推断 · ' + first.reason
        : '机制推断【' + names.join('、') + '】分别联动，非实测多卡胜率'
    )
  // A non-positive observation must not trigger the keep/reroll shortcut.
  const highlight = points > 0 && (!weights || observedPoints > 0)
  return {
    points,
    reason: reasons.join('；'),
    observed: pairs.length > 0,
    comboName: highlight ? (first?.comboName ?? '已观测组合') : undefined,
    partnerNames: highlight ? [...positive, ...names].join('、') : undefined
  }
}
