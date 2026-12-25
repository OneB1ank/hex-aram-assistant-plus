import React, { useState, useEffect, useMemo, useRef } from 'react'
import type { ItemMeta, AugmentMeta } from '@shared/types'
import {
  summarizePersonalGames,
  type PersonalStat,
  type HistoryView,
  type HistoryAction
} from '@shared/personalHistory'
import { Button } from '@/components/ui/button'

interface Props {
  heroId: string
  heroName: string
  items: Record<string, ItemMeta>
  augments: Record<string, AugmentMeta>
}

function record(wins: number, games: number) {
  return games
    ? `${wins} 胜 ${games - wins} 负 · ${((wins / games) * 100).toFixed(1)}%${games < 10 ? ' · 小样本' : ''}`
    : '暂无记录'
}

const Ranking: React.FC<{ title: string; rows: PersonalStat[]; label: (id: string) => string }> = ({
  title,
  rows,
  label
}) => {
  const [expanded, setExpanded] = useState(false)
  return (
    <section className="rounded-lg border border-white/10 p-3 bg-[#0d1627] min-w-0">
      <h3 className="text-primary font-semibold mb-2">{title}</h3>
      {!rows.length && <p className="text-muted-foreground">暂无对应数据</p>}
      {rows.slice(0, expanded ? rows.length : 5).map((row) => (
        <div key={row.ids.join('-')} className="py-1.5 border-t border-white/5">
          <div>{row.ids.map(label).join(' ＋ ')}</div>
          <div className="text-muted-foreground text-[11px] tabular-nums">
            {row.games} 局 · {record(row.wins, row.games)}
          </div>
        </div>
      ))}
      {rows.length > 5 && (
        <button className="text-primary mt-1" type="button" onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起' : `全部 ${rows.length} 项`}
        </button>
      )}
    </section>
  )
}

export const PersonalHistoryPanel: React.FC<Props> = ({ heroId, heroName, items, augments }) => {
  const [view, setView] = useState<HistoryView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [hero, setHero] = useState('')
  const [patch, setPatch] = useState('')
  const [limit, setLimit] = useState(10)
  const lock = useRef(false)
  useEffect(() => {
    let live = true
    window.hexbuddy
      .personalHistory('view')
      .then((v) => {
        if (live) setView(v)
      })
      .catch(() => {
        if (live) setError('无法读取本地战绩，请重新打开此页')
      })
    return () => {
      live = false
    }
  }, [])
  const act = async (action: HistoryAction) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setConfirm(false)
    setError('')
    try {
      const next = await window.hexbuddy.personalHistory(action)
      setView(next)
      if (!next.games.length) {
        setPatch('')
        setHero('')
      }
    } catch {
      setError('操作失败，请稍后重试')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  const games = useMemo(
    () =>
      view?.games.filter((g) => (!hero || g.heroId === hero) && (!patch || g.patch === patch)) ??
      [],
    [hero, patch, view]
  )
  const stats = useMemo(() => summarizePersonalGames(games), [games])
  const patches = useMemo(() => [...new Set(view?.games.map((g) => g.patch))], [view])
  const item = (id: string) => items[id]?.name ?? `装备 #${id}`
  const aug = (id: string) => augments[id]?.name ?? `强化 #${id}`
  const name = (id: string) => view?.heroNames[id] ?? id
  if (!view) return <div className="p-5 text-sm">{error || '读取本地战绩中…'}</div>
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3 text-xs bg-[#080e1a] text-[#dae3ed]">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base text-primary font-semibold mr-auto">
          本机战绩 · {view.enabled ? '自动记录中' : '未开启'} · {view.games.length} 局
        </h2>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void act(view.enabled ? 'pause' : 'enable')}
        >
          {view.enabled ? '暂停记录' : '开启并同步'}
        </Button>
        {view.enabled && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('sync')}>
            同步最近 20 场
          </Button>
        )}
        {(view.enabled || view.games.length > 0) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(!confirm)}>
            {confirm ? '取消' : '清空记录'}
          </Button>
        )}
      </div>
      {confirm && (
        <div className="flex gap-3 items-center text-rose-300">
          将删除本机全部个人战绩并停止记录，无法撤销。
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('clear')}>
            确认清空
          </Button>
        </div>
      )}
      <p className="text-muted-foreground leading-relaxed">
        开启后绑定当前账号，从客户端最近 20 场中导入已结算的海克斯大乱斗，赛后自动补录。最多保留
        1,000 局，仅存本机。国服匿名贡献由设置中的独立开关控制。
      </p>
      <p role="status" className="text-[#5CF2E5]">
        {busy ? '正在处理…' : error || view.message}
      </p>
      {view.games.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <select
              aria-label="筛选英雄"
              value={hero}
              onChange={(e) => {
                setHero(e.target.value)
                setLimit(10)
              }}
              className="rounded border border-white/15 bg-[#111b2e] p-1.5"
            >
              <option value="">全部英雄</option>
              <option value={heroId}>{heroName}（当前）</option>
              {Object.keys(view.heroNames)
                .filter((id) => id !== heroId)
                .map((id) => (
                  <option key={id} value={id}>
                    {name(id)}
                  </option>
                ))}
            </select>
            <select
              aria-label="筛选版本"
              value={patch}
              onChange={(e) => {
                setPatch(e.target.value)
                setLimit(10)
              }}
              className="rounded border border-white/15 bg-[#111b2e] p-1.5"
            >
              <option value="">全部版本</option>
              {patches.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <strong className="ml-auto tabular-nums text-sm">
              {stats.games} 局 · {record(stats.wins, stats.games)}
            </strong>
          </div>
          <p className="text-muted-foreground">
            按出场局数排序。双强化只统计同局出现的组合，同一件装备每局计一次。少于 10
            局标记为小样本，仅供个人复盘。
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
            <Ranking title="英雄表现" rows={stats.heroes} label={name} />
            <Ranking title="双强化组合" rows={stats.pairs} label={aug} />
            <Ranking title="结算装备" rows={stats.equipment} label={item} />
          </div>
          <h3 className="font-semibold text-primary">最近对局</h3>
          {games.slice(0, limit).map((g, i) => (
            <div className="border-t border-white/10 pt-2 flex gap-3" key={g.playedAt + '-' + i}>
              <div className="shrink-0 w-32">
                <strong className={g.win ? 'text-emerald-300' : 'text-rose-300'}>
                  {g.win ? '胜' : '负'} · {name(g.heroId)}
                </strong>
                <div className="text-muted-foreground text-[11px]">
                  {new Date(g.playedAt).toLocaleDateString('zh-CN')} · {g.patch}
                </div>
              </div>
              <div className="space-y-1">
                <div>{g.augments.map(aug).join(' · ') || '无强化记录'}</div>
                <div className="text-muted-foreground">
                  {g.items.map(item).join(' · ') || '无装备记录'}
                </div>
              </div>
            </div>
          ))}
          {games.length > limit && (
            <Button variant="outline" size="sm" onClick={() => setLimit(limit + 20)}>
              更多对局
            </Button>
          )}
        </>
      )}
    </div>
  )
}
