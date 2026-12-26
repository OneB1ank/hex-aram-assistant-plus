import React, { useRef, useEffect, useState } from 'react'
import type { GameLiveState, RerollOfferAdvice } from '@shared/types'
import { getAugmentSelection } from '@shared/augmentSelection'

export function RerollReadout({ advice }: { advice: RerollOfferAdvice }) {
  const estimate = advice.estimate
  return (
    <span className="inline-flex gap-2 items-center justify-center flex-wrap">
      <span>
        {advice.round && '第 ' + advice.round + ' 轮 · '}
        {advice.summary}
      </span>
      {estimate && (
        <span className="font-medium text-slate-200 tabular-nums" data-hud-role="reroll-estimate">
          {advice.estimateBasis === 'round' ? '同轮' : '全轮'}
          {estimate.rarityLabel} {estimate.count} 张 · 预计推荐分 {estimate.gain > 0 ? '+' : ''}
          {estimate.gain.toFixed(2)} 分
        </span>
      )}
    </span>
  )
}

interface Props {
  state: GameLiveState
  enter: () => void
  leave: () => void
}

export const RerollCounter: React.FC<Props> = ({ state, enter, leave }) => {
  const { offerId, rerolls } = getAugmentSelection(state)
  const remaining = rerolls?.remaining
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const hover = useRef({ active: false, leave })
  hover.current.leave = leave
  useEffect(
    () => () => {
      if (hover.current.active) hover.current.leave()
    },
    []
  )
  const update = async (value: number | null, upgrade?: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      const saved =
        upgrade === undefined
          ? await window.hexbuddy.setRerollBudget(offerId, value)
          : await window.hexbuddy.setRerollBudget(offerId, value, upgrade)
      setFailed(!saved)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <span
      data-hud-interactive="1"
      data-hud-capture-mask="1"
      className="pointer-events-auto inline-flex shrink-0 gap-1 items-center text-[11px] border-r border-white/20 pr-2"
      onMouseEnter={() => {
        hover.current.active = true
        enter()
      }}
      onMouseLeave={() => {
        hover.current.active = false
        leave()
      }}
    >
      <button
        type="button"
        aria-pressed={!!state.upgradeFirstReroll}
        aria-label="本局命令行主秀，首刷升档"
        className={
          state.upgradeFirstReroll
            ? 'rounded px-1.5 bg-cyan-300/20 text-cyan-200'
            : 'rounded px-1.5 text-slate-300 hover:bg-white/10'
        }
        title="仅在命令行主秀时开启。本轮第一个刷新的卡位升一档，之后按原阶。"
        disabled={busy}
        onClick={() => void update(remaining ?? null, !state.upgradeFirstReroll)}
      >
        {state.upgradeFirstReroll ? '首刷升档' : '常规刷新'}
      </button>
      <span className="opacity-80">{failed ? '校正失败' : `已刷 ${rerolls?.observed ?? 0}`}</span>
      <button
        type="button"
        className="px-1 rounded bg-white/10"
        aria-label="减少剩余刷新次数"
        disabled={busy || remaining === 0}
        onClick={() => void update(remaining === undefined ? 0 : remaining - 1)}
      >
        −
      </button>
      <button
        type="button"
        aria-label="清除剩余刷新次数，恢复未知"
        disabled={busy || remaining === undefined}
        onClick={() => void update(null)}
      >
        余 {remaining ?? '?'}
      </button>
      <button
        type="button"
        className="px-1 rounded bg-white/10"
        aria-label="增加剩余刷新次数"
        disabled={busy || remaining === 9}
        onClick={() => void update((remaining ?? 0) + 1)}
      >
        ＋
      </button>
    </span>
  )
}
