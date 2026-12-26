import React, { useRef, useState } from 'react'
import type { PurchaseChoice } from '@shared/mayhem'
import type { ItemMeta, OverlayOpacityMode, TacticalAdvice } from '@shared/types'
import { resolveFountainSurface } from '../hudConstants'
import { HudFountainItemStrip } from './HudFountainItemStrip'

export function PurchaseReference({
  choice,
  items
}: {
  choice: PurchaseChoice
  items: Record<string, ItemMeta>
}) {
  const item = items[choice.itemId]
  if (!item) return null
  const basis = choice.pairIds
    ? '双卡三件套'
    : choice.order
      ? '三件顺序'
      : '第 ' + choice.position + ' 件'
  const details = choice.pairIds
    ? '两张已选强化共同持有此三件套，先后未知'
    : (choice.order?.map((k) => items[k]?.name).join(' → ') ?? '该购买位置的独立样本，鞋履也占一格')
  return (
    <div
      data-hud-role="purchase-observation"
      title={details + ' · 观测胜率 ' + (choice.winRate * 100).toFixed(2) + '%'}
      className="flex justify-between items-center gap-1 text-[11px] leading-4 text-slate-300"
    >
      <span className="min-w-0 truncate">
        {choice.pairIds || choice.augmentId ? '已选强化样本' : '本英雄样本'} ·{' '}
        <b className="text-slate-100">{item.name}</b>
      </span>
      <span className="shrink-0">
        {basis} · {choice.games.toLocaleString('zh-CN')} 场 · {choice.pairIds ? 'ResG' : 'ARAMKit'}
      </span>
    </div>
  )
}
interface HudFountainRoadmapProps {
  advice: TacticalAdvice
  items: Record<string, ItemMeta>
  opacityMode: OverlayOpacityMode
  maxHeight: number
  enterInteractive: () => void
  leaveInteractive: () => void
}

export const HudFountainRoadmap: React.FC<HudFountainRoadmapProps> = ({
  advice,
  items,
  opacityMode,
  maxHeight,
  enterInteractive,
  leaveInteractive
}) => {
  const [routeError, setRouteError] = useState('')
  const [changingRoute, setChangingRoute] = useState(false)
  const routeLock = useRef(false)
  const target = advice.immediateNextItem ?? advice.dynamicBuildPlan.find((row) => !row.owned)
  const reference = advice.purchaseOptions?.find((row) => row.itemId === target?.itemId)
  const plan =
    advice.shopping.status === 'ready' && advice.fountainShopping?.targetItemId === target?.itemId
      ? advice.fountainShopping
      : undefined
  const credit = plan ? plan.targetFullGold - plan.targetEffectiveCost : 0
  const routes = advice.availableArchetypes?.filter((route) => route.isRealPath) ?? []
  const tags: { label: string; reason: string }[] = advice.dynamicBuildPlan
    .filter((step) => !step.owned && ['重伤克制', '打坦穿透', '防秒抗性'].includes(step.sourceTag))
    .map((step) => ({ label: step.sourceTag, reason: step.reason }))
  if ((advice.threatRadar.enemyShieldThreat ?? 0) >= 2) {
    tags.unshift({ label: '留意破盾', reason: '敌方护盾较多' })
  }
  if (advice.anvilFocus?.highlightInFountain) {
    tags.unshift({
      label: `铁砧：${advice.anvilFocus.primary}`,
      reason: `${advice.anvilFocus.reason}；次选${advice.anvilFocus.secondary}；${advice.anvilFocus.avoid ?? ''}`
    })
  }
  const uniqueTags = tags
    .filter((tag, index) => tags.findIndex((other) => other.label === tag.label) === index)
    .slice(0, 3)
  const setRoute = async (id: string | null): Promise<void> => {
    if (routeLock.current) return
    routeLock.current = true
    setChangingRoute(true)
    setRouteError('')
    try {
      await window.hexbuddy.setArchetype(id)
    } catch {
      setRouteError('切换路线失败，请重试')
    } finally {
      routeLock.current = false
      setChangingRoute(false)
    }
  }
  return (
    <div
      data-hud-role="shopping-panel"
      data-hud-capture-mask="1"
      data-hud-interactive="1"
      onMouseEnter={enterInteractive}
      onMouseLeave={leaveInteractive}
      style={{ maxHeight: Math.min(180, maxHeight) }}
      className={`pointer-events-auto mt-1.5 w-[440px] max-w-[90vw] overflow-hidden overflow-y-auto rounded-lg border p-2.5 shadow-xl space-y-1.5 ${resolveFountainSurface(opacityMode)}`}
    >
      <HudFountainItemStrip advice={advice} items={items} />
      {advice.shopping.status === 'ready' && target && advice.goldUnavailable && (
        <div className="text-xs text-amber-200">金币未读到 · 仅显示路线</div>
      )}
      {plan && !advice.goldUnavailable && plan.targetEffectiveCost > 0 && (
        <div
          data-hud-role="buy-now"
          className="flex items-center justify-between gap-2 text-xs leading-4 tabular-nums"
        >
          <span className="min-w-0 truncate font-bold text-[#5CF2E5]">
            {plan.canCompleteNow
              ? '可合成 · 付 ' + plan.targetEffectiveCost + ' 金'
              : plan.recommendedComponents.length
                ? '先买 ' + plan.recommendedComponents.map((v) => v.name + ' ' + v.cost).join(' + ')
                : !plan.freeSlots && !credit
                  ? '背包已满，先腾一格'
                  : '还差 ' + plan.targetGoldRemaining + ' 金'}
          </span>
          <span className="shrink-0 text-slate-200">
            {credit > 0 && '已抵 ' + credit + ' · '}持有 {plan.currentGold} 金
          </span>
        </div>
      )}
      {reference && <PurchaseReference choice={reference} items={items} />}
      {advice.enemyPurchaseNote && (
        <div className="text-xs leading-4 text-sky-200" data-hud-role="enemy-purchase">
          {advice.enemyPurchaseNote}
        </div>
      )}
      <div
        data-hud-role="fountain-key-tags"
        className="flex h-6 min-w-0 items-center gap-1 overflow-hidden text-[12px] text-amber-200"
      >
        {uniqueTags
          .filter((tag) => !advice.fountainRationale || tag.label.startsWith('铁砧'))
          .map((tag) => (
            <span
              key={tag.label}
              title={tag.reason}
              data-hud-role={tag.label.startsWith('铁砧') ? 'stat-anvil-focus' : undefined}
              className="min-w-0 truncate rounded border border-amber-300/30 px-1 py-0.5"
            >
              {tag.label}
            </span>
          ))}
        {advice.fountainRationale && (
          <span
            data-hud-role="fountain-rationale"
            title={advice.fountainRationale.detail ?? advice.fountainRationale.text}
            className={
              advice.fountainRationale.kind === 'counter'
                ? 'min-w-0 flex-1 truncate text-amber-200'
                : 'min-w-0 flex-1 truncate text-[#5CF2E5]'
            }
          >
            {advice.fountainRationale.text}
          </span>
        )}
      </div>
      {(routes.length > 0 || advice.activeArchetypeId || advice.route.pivotSuggestion) && (
        <div
          className="flex h-6 items-center gap-1 overflow-hidden text-[11px]"
          aria-label="快速切换流派"
        >
          <button
            type="button"
            disabled={changingRoute}
            onClick={() => void setRoute(null)}
            className={`rounded border px-1.5 py-0.5 cursor-pointer ${!advice.activeArchetypeId ? 'border-[#5CF2E5] text-[#5CF2E5]' : 'border-white/15'}`}
          >
            自动
          </button>
          {routes.map((route) => (
            <button
              key={route.id}
              type="button"
              disabled={changingRoute}
              title={route.itemPivotTip}
              onClick={() => void setRoute(route.id)}
              className={`truncate rounded border px-1.5 py-0.5 cursor-pointer ${route.id === advice.activeArchetypeId ? 'border-[#C8AA6E] text-[#E2C992]' : 'border-white/15'}`}
            >
              {route.title}
            </button>
          ))}
          {advice.route.pivotSuggestion &&
            !routes.some((route) => route.id === advice.route.pivotSuggestion!.routeId) && (
              <button
                type="button"
                disabled={changingRoute}
                title={advice.route.pivotSuggestion.reason}
                onClick={() => void setRoute(advice.route.pivotSuggestion!.routeId)}
                className="truncate text-amber-200 cursor-pointer"
              >
                {advice.route.pivotSuggestion.title}
              </button>
            )}
        </div>
      )}
      {routeError && (
        <p role="alert" className="text-[9px] text-rose-200">
          {routeError}
        </p>
      )}
    </div>
  )
}
