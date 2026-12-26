import React from 'react'
import { Crown, Dices, Scale, Sparkles } from 'lucide-react'
import type { AugmentMeta, HudDensityMode, OverlayOpacityMode, TacticalAdvice } from '@shared/types'

interface SpatialCardBadgeProps {
  meta: AugmentMeta
  ev: NonNullable<TacticalAdvice['situationalCandidates'][number]>
  isBest: boolean
  isTrap: boolean
  opacityMode: OverlayOpacityMode
  densityMode: HudDensityMode
  spent?: boolean
  budgetUnknown?: boolean
}

function formatSampleTag(statistics: SpatialCardBadgeProps['ev']['statistics']): {
  text: string
  tone: string
} {
  if (!statistics) {
    return { text: '暂无样本', tone: 'text-amber-300/90 bg-amber-500/15' }
  }
  const sampleGames = statistics.games
  const numStr =
    sampleGames >= 10000
      ? measuredGames(sampleGames)
      : sampleGames >= 1000
        ? `${(sampleGames / 1000).toFixed(1)}k场`
        : `${sampleGames}场`
  if (statistics.lowSample) {
    return { text: `${numStr}·低样本`, tone: 'text-amber-300/95 bg-amber-500/15' }
  }
  return { text: numStr, tone: 'text-[#94A3B8] bg-white/10' }
}

function measuredGames(n: number): string {
  return n >= 10000 ? (n / 10000).toFixed(1) + '万场' : n.toLocaleString('zh-CN') + '场'
}

function observedLine(ev: SpatialCardBadgeProps['ev'], detailed: boolean) {
  if (ev.excluded || ev.hasConflict || !ev.statistics || ev.referenceOnly) return null
  const combo = ev.comboSample
  const round = ev.roundSample
  const observation = combo ?? round
  if (!observation) return null
  const small = observation.games < 500
  const size = combo?.ids.length === 3 ? '三卡' : '双卡'
  const label = combo
    ? (combo.partial ? '仅' : '') + size + (ev.comboName && !small ? '联动' : '')
    : '第 ' + round!.stage + ' 轮单卡'
  return (
    <div
      data-hud-role="observed-sample"
      className="flex items-center gap-1.5 min-w-0 text-[12px] leading-[18px] tabular-nums"
    >
      <span className="min-w-0 truncate font-semibold text-slate-100">
        {label}
        {small && <span className="text-amber-200"> · 小样本</span>}
      </span>
      {detailed && <span className="text-[11px] text-slate-300">{combo?.source ?? 'ARAMKit'}</span>}
      <span className={'shrink-0 ml-auto ' + (small ? 'text-amber-200' : 'text-slate-300')}>
        {measuredGames(observation.games)}
      </span>
      <b className="shrink-0 font-semibold text-slate-100">
        {(observation.winRate * 100).toFixed(combo ? 2 : 1)}%
      </b>
    </div>
  )
}

const signed = (value: number) => (value > 0 ? '+' : '') + (value * 100).toFixed(1)
export const SpatialCardBadge: React.FC<SpatialCardBadgeProps> = ({
  meta,
  ev,
  isBest,
  isTrap,
  opacityMode,
  densityMode,
  spent = false,
  budgetUnknown = false
}) => {
  isBest =
    isBest &&
    ev.isRecommendedPick &&
    !ev.excluded &&
    !ev.hasConflict &&
    !ev.referenceOnly &&
    ev.rerollAction !== 'reroll'
  const surfaceClass =
    opacityMode === 'clear'
      ? isBest
        ? 'bg-[#05151E]/72 border-2 border-[#0AC8B9]'
        : isTrap
          ? 'bg-[#1D0810]/72 border border-rose-500/80'
          : 'bg-[#080E18]/68 border border-[#C8AA6E]/55'
      : opacityMode === 'glass'
        ? isBest
          ? 'bg-[#072230]/86 border-2 border-[#0AC8B9] shadow-[0_0_16px_rgba(10,200,185,0.28)]'
          : isTrap
            ? 'bg-[#240B15]/88 border border-rose-500/75'
            : 'bg-[#0A111E]/86 border border-[#C8AA6E]/50'
        : isBest
          ? 'bg-[#072230]/96 border-2 border-[#0AC8B9] shadow-[0_0_20px_rgba(10,200,185,0.34)]'
          : isTrap
            ? 'bg-[#240B15]/96 border border-rose-500/75'
            : 'bg-[#0A111E]/96 border border-[#C8AA6E]/50'

  const statistics =
    ev.statistics && ev.statistics.games > 0 && Number.isFinite(ev.statistics.deltaFromHero)
      ? ev.statistics
      : null
  const detailed = densityMode === 'detailed'
  const sample = ev.comboBasis && !detailed ? null : observedLine(ev, detailed)
  const partner =
    !ev.hasConflict && !ev.excluded && (ev.comboName || (sample && ev.comboSample))
      ? ev.comboPartnerName
      : undefined
  const feature =
    !partner &&
    !isTrap &&
    !ev.hasConflict &&
    !ev.excluded &&
    !(sample && ev.primaryTag.startsWith('🎯')) &&
    ev.funSignal?.label
  const sampleBadge = formatSampleTag(statistics)
  const delta = statistics ? Number((statistics.deltaFromHero * 100).toFixed(1)) : 0
  const deltaLabel = ev.excluded
    ? '—'
    : statistics
      ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}点`
      : '暂无样本'
  const deltaTone =
    ev.excluded || !statistics || delta === 0
      ? 'text-[#94A3B8]'
      : delta > 0
        ? 'text-[#5CF2E5]'
        : 'text-rose-300'

  return (
    <div
      data-hud-density={densityMode}
      className={`w-full rounded-[10px] px-2 ${ev.secondaryCombo && ev.bandSample && detailed ? 'py-1 space-y-0' : 'py-1.5 space-y-0.5'} ${surfaceClass}`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5 min-w-0">
          {!spent && ev.rerollAction === 'reroll' && !ev.referenceOnly ? (
            <span className="inline-flex items-center gap-1 rounded bg-amber-300/15 text-amber-200 px-1.5 py-0.5 text-[11px] font-bold shrink-0">
              <Dices className="w-3 h-3" />
              {budgetUnknown ? '有余再刷' : '建议重随'}
            </span>
          ) : isBest ? (
            <span className="px-1.5 py-0.5 rounded bg-[#0AC8B9] text-[#070B12] text-[11px] font-extrabold flex items-center gap-0.5 shrink-0 [text-shadow:none]">
              <Crown className="w-3 h-3" />
              首选
            </span>
          ) : isTrap ? (
            <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[11px] font-bold shrink-0">
              避坑
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-white/18 text-[#F8FAFC] text-[11px] font-semibold shrink-0">
              {ev.excluded
                ? '已排除'
                : ev.referenceOnly
                  ? statistics
                    ? '小样本参考'
                    : '机制参考'
                  : spent
                    ? '已刷'
                    : '备选'}
            </span>
          )}
          {!spent && ev.referenceOnly && ev.rerollAction === 'reroll' && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/22 text-amber-300 border border-amber-400/40 text-[10px] font-bold flex items-center gap-0.5 shrink-0">
              <Dices className="w-2.5 h-2.5" />
              {budgetUnknown ? '有余再刷' : '建议重随'}
            </span>
          )}
          <span
            className={`leading-5 font-bold text-[#F8FAFC] truncate ${meta.name.length >= 9 ? 'text-[14px]' : 'text-[15px]'}`}
          >
            {meta.name}
          </span>
        </div>

        <div className="flex gap-1 items-baseline shrink-0">
          {statistics && !ev.excluded && <span className="text-[11px] text-slate-300">单卡</span>}
          <span
            data-hud-role="win-rate-delta"
            aria-label={
              statistics && !ev.excluded ? `单卡较英雄基础胜率 ${deltaLabel}` : deltaLabel
            }
            className={`text-right tabular-nums font-bold text-[14px] ${deltaTone}`}
          >
            {deltaLabel}
          </span>
        </div>
      </div>

      {ev.comparison && !isTrap && !ev.excluded && (
        <div
          data-hud-role="pick-comparison"
          className={`flex items-center gap-1 text-[12px] leading-4 font-semibold ${isBest ? 'text-[#5CF2E5]' : 'text-slate-200'}`}
        >
          <Scale className="w-3 h-3 shrink-0" aria-hidden />
          <span className="truncate">
            {ev.rerollAction === 'reroll' && ev.isRecommendedPick
              ? '同屏最高，仍低于同阶参考'
              : ev.comparison}
          </span>
        </div>
      )}
      {sample}
      <div className="flex items-center justify-between gap-1 min-w-0 text-[12px] leading-[18px]">
        {partner ? (
          <span
            data-hud-role="combo-partners"
            className="flex items-center min-w-0 gap-1 font-semibold"
          >
            <Sparkles className="w-3 h-3 shrink-0 text-[#E2C992]" />
            <span className="shrink-0 text-[#E2C992]">
              {ev.comboSample ? '搭配' : ev.comboBasis === 'mechanism' ? '机制推断' : '组合参考'}
            </span>
            <span className="text-slate-100 truncate">{partner.replaceAll('、', ' + ')}</span>
          </span>
        ) : (
          <span className={`font-semibold truncate ${isTrap ? 'text-rose-300' : 'text-[#F3DC9E]'}`}>
            {ev.primaryTag}
          </span>
        )}
        {!sample && statistics && (
          <span
            className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded font-medium tabular-nums ${sampleBadge.tone}`}
          >
            单卡 {ev.lowSampleRelative ? '低样本' : sampleBadge.text}
          </span>
        )}
        {sample && !partner && ev.routeFitTag && (
          <span className="truncate text-[11px] text-slate-300">{ev.routeFitTag}</span>
        )}
        {sample && partner && ev.adjustmentBuckets && ev.adjustmentBuckets.combo < 0 && (
          <span className="shrink-0 text-[11px] text-rose-300">组合偏低</span>
        )}
      </div>
      {(feature || ev.actionDirective) && (
        <div
          data-hud-role="card-feature"
          className="flex items-center gap-1 min-w-0 text-[12px] leading-[18px] font-semibold"
        >
          {feature && (
            <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[11px] text-amber-300">
              {feature}
            </span>
          )}
          {ev.actionDirective && (
            <span className={`truncate ${isTrap ? 'text-rose-200' : 'text-[#5CF2E5]'}`}>
              {ev.actionDirective}
            </span>
          )}
        </div>
      )}
      {detailed && (sample || ev.situationReasons[0] || ev.routePreview) && (
        <div
          data-hud-role="card-detail"
          className="truncate text-[12px] leading-4 text-slate-200 border-t border-white/15 pt-0.5"
        >
          {sample && statistics ? (
            <>
              <div className="flex gap-2 justify-between tabular-nums">
                <span>
                  国服单卡 {measuredGames(statistics.games)} ·{' '}
                  {(statistics.smoothedWinRate * 100).toFixed(1)}%
                </span>
                {ev.comboSample && ev.roundSample && (
                  <span>
                    第 {ev.roundSample.stage} 轮 {(ev.roundSample.winRate * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              {ev.secondaryCombo && (
                <div
                  className="flex justify-between gap-1 text-amber-200 tabular-nums"
                  title="补充样本供参考，未叠加到推荐分"
                >
                  <span>
                    {ev.secondaryCombo.ids.length === 3 ? '三卡' : '双卡'}参考{' '}
                    {ev.secondaryCombo.source}
                  </span>
                  <span>
                    {measuredGames(ev.secondaryCombo.games)}{' '}
                    {(ev.secondaryCombo.winRate * 100).toFixed(1)}%
                    {ev.secondaryCombo.games < 500 ? ' 小样本' : ''}
                  </span>
                </div>
              )}
              {ev.bandSample && (
                <div className="tabular-nums">
                  高分 {signed(ev.bandSample.highLift)} / 娱乐 {signed(ev.bandSample.casualLift)} 点
                </div>
              )}
              {ev.routePreview && !ev.actionDirective?.startsWith('路线 · ') && (
                <div className="truncate text-slate-100">{ev.routePreview.title}</div>
              )}
            </>
          ) : (
            <>
              {ev.hasConflict || ev.excluded
                ? ev.situationReasons[0]
                : !statistics
                  ? '缺少单卡统计，仅供机制参考'
                  : ev.lowSampleRelative
                    ? '单卡样本偏少，谨防虚高'
                    : ev.situationReasons[0]}
              {ev.routePreview && !ev.hasConflict && (
                <div className="truncate text-slate-100">{ev.routePreview.title}</div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
