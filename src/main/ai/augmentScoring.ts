import { buildHeroDetailGuide } from '../data/synergyEngine'
import type {
  ArchetypeCard,
  GameLiveState,
  HeroDetailGuide,
  SeedBundle,
  SituationalAugmentEval,
  ThreatRadar
} from '@shared/types'
import { analyzeMatchContext, type GlobalMatchContext } from './matchContext'
import { inferBuildRoute } from './playstyleEngine'
import { selectBoundFirstItem } from '../data/boundItemSelection'
import { createPeerLookup, prepareRoundRows, scoringBaseline } from './scoringBaseline'
import { bandObservation } from './mayhemEvidence'
import { prepareScoreContext, scoreFactors } from './augmentScoreFactors'
import { buildAugmentActionDirective } from './augmentActionDirective'
import { createItemEligibility } from './itemConstraints'

/** Compare the actual contributions used by the ranking, including caps, not raw win rates. */
function compareChoice(
  card: SituationalAugmentEval,
  leader?: SituationalAugmentEval,
  second?: SituationalAugmentEval
): string | undefined {
  if (card.hasConflict) return '与已有机制冲突'
  if (card.excluded) return '结算不可靠，不参与排名'
  if (card.referenceOnly)
    return card.statistics ? '单卡不足 200 场，仅供参考' : '缺少单卡统计，仅供参考'
  if (!leader) return
  const first = card === leader
  const other = first ? second : card
  if (!other) return '其余候选冲突或缺可靠样本'
  const gap = leader.rankingScore - other.rankingScore
  if (gap < 0.01) return '推荐分相同，按卡位顺序'
  const a = leader.adjustmentBuckets
  const b = other.adjustmentBuckets
  const differences: [string, number][] = [
    ['单卡基础', (leader.baselineScore ?? 0) - (other.baselineScore ?? 0)],
    ['强化联动', (a?.combo ?? 0) - (b?.combo ?? 0)],
    ['出装契合', (a?.route ?? 0) - (b?.route ?? 0)],
    ['阵容适配', (a?.team ?? 0) - (b?.team ?? 0)],
    ['轮次适配', (a?.timing ?? 0) - (b?.timing ?? 0)],
    ['机制兼容', (a?.conflict ?? 0) - (b?.conflict ?? 0)],
    ['玩法契合', (a?.fun ?? 0) - (b?.fun ?? 0)],
    ['加分上限', (a?.cap ?? 0) - (b?.cap ?? 0)]
  ]
  const [factor] = differences.reduce((max, v) => (v[1] > max[1] ? v : max))
  const margin = gap < 0.1 ? '<0.1' : gap.toFixed(1)
  return first ? `${factor}占优 · 领先次选 ${margin} 分` : `${factor}偏弱 · 落后首选 ${margin} 分`
}

export interface AugmentScoringOptions {
  activeArchetype?: ArchetypeCard | null
  includeRoutePreview?: boolean
  /** Score the reference pool without generating display copy or simulating each route. */
  referenceOnly?: boolean
}
export function evaluateSituationalAugments(
  bundle: SeedBundle,
  state: GameLiveState,
  heroId: string,
  _threat: ThreatRadar,
  candidateIds: string[],
  precomputedGuide?: HeroDetailGuide | null,
  precomputedCtx?: GlobalMatchContext,
  options?: AugmentScoringOptions
): SituationalAugmentEval[] {
  if (!candidateIds.length) return []
  const guide = precomputedGuide ?? buildHeroDetailGuide(bundle, heroId)
  if (!guide) return []
  const cleanState = { ...state, selectedArchetypeId: null }
  const scoringCtx =
    state.selectedArchetypeId || !precomputedCtx
      ? analyzeMatchContext(bundle, cleanState, heroId)
      : precomputedCtx
  const context = prepareScoreContext(bundle, cleanState, scoringCtx)
  const round = prepareRoundRows(bundle, heroId, context.stage, candidateIds.length)
  const lookup = createPeerLookup(bundle, guide)
  const statMap = new Map(guide.augments.map((s) => [s.augmentId, s]))
  const slotMap = new Map(state.cardSlots.map((slot) => [slot.augmentId, slot.slotIndex]))
  const maxSample = Math.max(0, ...candidateIds.map((id) => statMap.get(id)?.games ?? 0))
  const raw: SituationalAugmentEval[] = []
  for (const id of candidateIds) {
    const meta = bundle.augments[id]
    if (!meta) continue
    const excluded = bundle.excludedAugmentIds?.includes(id) ?? false
    const stat = excluded ? undefined : statMap.get(id)
    const { baseline, hasStage, highBandSignal, rarityRank, roundSample } = scoringBaseline(
      bundle,
      state,
      heroId,
      id,
      guide,
      stat,
      lookup,
      round
    )
    const result = scoreFactors(
      bundle,
      cleanState,
      scoringCtx,
      meta,
      baseline,
      hasStage,
      highBandSignal,
      context
    )
    const lowSampleRelative =
      (stat?.games ?? 0) < 200 ||
      ((stat?.games ?? 0) < 500 && (stat?.games ?? 0) < maxSample * 0.08)
    if (options?.referenceOnly) {
      raw.push({
        augmentId: id,
        excluded,
        lowSampleRelative,
        referenceOnly: (stat?.games ?? 0) < 200,
        isRecommendedPick: false,
        hasConflict: result.hasConflict,
        rankingScore: excluded ? 0 : Number((baseline + result.adjustment).toFixed(2)),
        ruleAdjustment: excluded ? 0 : Number(result.adjustment.toFixed(2)),
        primaryTag: '',
        verdict: stat?.verdict ?? 'B',
        verdictLabel: '',
        situationReasons: [],
        statistics: stat
          ? {
              games: stat.games,
              wins: stat.wins,
              observedWinRate: stat.rawWinRate,
              smoothedWinRate: stat.smoothedWinRate,
              deltaFromHero: stat.deltaWinRate,
              lowSample: stat.lowSample
            }
          : null
      })
      continue
    }
    const reasons = excluded
      ? ['任务替换卡·无可靠结算统计，不参与评分与首选']
      : result.factors.map((f) => f.reason)
    if (roundSample && !excluded)
      reasons.push(
        `ARAMKit 第 ${roundSample.stage} 轮 · ${roundSample.games} 场，胜率 ${(roundSample.winRate * 100).toFixed(1)}%`
      )
    if (!stat && !excluded) reasons.unshift('暂无有效单卡统计，仅供机制参考')
    if (lowSampleRelative) reasons.unshift('样本偏少，谨防虚高（低于200场或相对同屏样本偏少）')
    const previewState = {
      ...cleanState,
      pickedAugmentIds: [...new Set([...state.pickedAugmentIds, id])]
    }
    const preview =
      options?.includeRoutePreview === false || excluded
        ? null
        : inferBuildRoute(bundle, previewState, guide.hero)
    const eligible =
      preview && !result.hasConflict && stat?.boundItems?.length
        ? createItemEligibility(bundle, previewState)
        : undefined
    const topBound =
      preview && eligible
        ? selectBoundFirstItem(
            stat?.boundItems?.filter((row) => eligible(row.itemId)),
            preview.style,
            bundle
          )
        : null
    raw.push({
      augmentId: id,
      slotIndex: slotMap.get(id),
      excluded,
      lowSampleRelative,
      rarityRank,
      roundSample,
      comboSample: result.comboSample,
      secondaryCombo: result.secondaryCombo,
      comboBasis: result.comboBasis,
      bandSample: excluded ? undefined : bandObservation(bundle, heroId, id),
      isRecommendedPick: false,
      referenceOnly: (stat?.games ?? 0) < 200,
      funSignal: result.funSignal,
      routeFitTag: result.routeFitTag,
      hasConflict: result.hasConflict,
      comboName: result.comboName,
      comboPartnerName: result.comboPartnerName,
      statistics: stat
        ? {
            games: stat.games,
            wins: stat.wins,
            observedWinRate: stat.rawWinRate,
            smoothedWinRate: stat.smoothedWinRate,
            deltaFromHero: stat.deltaWinRate,
            lowSample: stat.lowSample
          }
        : null,
      baselineScore: excluded ? 0 : baseline,
      rankingScore: excluded ? 0 : Number((baseline + result.adjustment).toFixed(2)),
      ruleAdjustment: excluded ? 0 : Number(result.adjustment.toFixed(2)),
      adjustmentBuckets: excluded ? undefined : result.buckets,
      verdict: result.hasConflict ? 'TRAP' : (stat?.verdict ?? 'B'),
      verdictLabel: excluded
        ? '已排除'
        : result.hasConflict
          ? '避坑 · 机制冲突'
          : (stat?.verdictLabel ?? '机制参考'),
      primaryTag: excluded
        ? '任务替换卡·无可靠结算统计'
        : (result.factors.find((f) => f.tag)?.tag ?? stat?.verdictLabel ?? '暂无统计·机制参考'),
      situationReasons: reasons.length
        ? [...new Set(reasons)].slice(0, 2)
        : ['基于同英雄单卡平滑统计排序，非选择收益'],
      routePreview: preview
        ? {
            title: `若选【${meta.name}】：${result.hasConflict ? '与已有机制冲突' : preview.title}`,
            itemIds: result.hasConflict ? [] : preview.itemIds.slice(0, 3),
            reason: preview.evidence.join('；'),
            warning: preview.warning,
            style: preview.style
          }
        : undefined,
      pivotItem: topBound
        ? { itemId: topBound.itemId, name: topBound.name, winRate: topBound.winRate }
        : undefined
    })
  }
  if (options?.referenceOnly) return raw
  const reliable = raw
    .filter((ev) => !ev.excluded && !ev.hasConflict && (ev.statistics?.games ?? 0) >= 200)
    .sort((a, b) => b.rankingScore - a.rankingScore)
  const leader = reliable[0]
  return raw.map((ev) => {
    const evaluated = {
      ...ev,
      comparison: raw.length < 2 ? undefined : compareChoice(ev, leader, reliable[1]),
      isRecommendedPick: raw.length >= 2 && ev.augmentId === reliable[0]?.augmentId
    }
    return {
      ...evaluated,
      actionDirective: buildAugmentActionDirective(bundle, evaluated, scoringCtx, guide, cleanState)
    }
  })
}
