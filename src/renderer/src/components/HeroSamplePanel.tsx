/// <reference types="vite/client" />
import React, { useMemo, useState } from 'react'
import type { AugmentMeta, CoreBuild, HeroDetailGuide, ItemMeta } from '@shared/types'
import type { GuideCount } from '@shared/guideSamples'
import { spellName } from '@shared/spellNames'

import type { TencentSnapshot } from './TencentBuilds'

// An optional local data file. Keep it out of the public build and load it only on demand.
const loadSnapshot = Object.values(
  import.meta.glob<TencentSnapshot>('../lib/tencentHexSnapshot.json', { import: 'default' })
).at(0)
const sources = loadSnapshot ? ['国服场次与胜率', '腾讯 101 · 出装与加点'] : ['国服场次与胜率']
const TencentBuilds = loadSnapshot
  ? React.lazy(async () => {
      const [{ default: Builds }, snapshot] = await Promise.all([
        import('./TencentBuilds'),
        loadSnapshot()
      ])
      return {
        default: ({ heroId }: { heroId: string }) => <Builds heroId={heroId} snapshot={snapshot} />
      }
    })
  : null
const sections = {
  items: '单件装备',
  augments: '强化对照',
  keystones: '基石强化',
  spells: '召唤师技能'
}
type View = keyof typeof sections
interface Props {
  heroId: string
  samples: NonNullable<HeroDetailGuide['samples']>
  coreBuilds: CoreBuild[]
  items: Record<string, ItemMeta>
  augments: Record<string, AugmentMeta>
}
const pct = (rate: number) => (rate * 100).toFixed(1) + '%'
const count = (n: number) => n.toLocaleString('zh-CN')
const minGames = 3000
const notes = {
  items:
    '按终局持有统计，剔除了受特定强化干扰的样本。后期才能做出的装备往往胜率偏高，请结合局势判断购买顺序。',
  keystones:
    '海克斯大乱斗禁用局前符文页。下表统计通过局内强化获得基石符文的对局，胜率按整张强化计算。',
  spells: '两种召唤师技能一起使用的对局，组合顺序与 D、F 键位无关。',
  augments:
    '同一张强化分全体和高分段统计。高分段按数据源评分划分，已包含在全体中。缺失的样本用横线表示。'
}

function SampleRate({ row }: { row: GuideCount | undefined }) {
  if (!row) return <span className="text-muted-foreground">—</span>
  const [, games, wins] = row
  return (
    <span
      title={count(wins) + ' 胜 / ' + count(games) + ' 局'}
      className="inline-flex items-center gap-2"
    >
      {games < minGames && <span className="text-[10px] text-amber-300">低样本</span>}
      <span className="text-muted-foreground">{count(games)} 局</span>
      <strong className="w-14 text-right text-foreground">{pct(wins / games)}</strong>
    </span>
  )
}

export function HeroSamplePanel({ heroId, samples, coreBuilds, items, augments }: Props) {
  const [tencent, setTencent] = useState(false)
  const [view, setView] = useState<View>('items')
  const [search, setSearch] = useState('')
  const [reliable, setReliable] = useState(false)
  const [byRate, setByRate] = useState(false)
  const keystones = useMemo(
    () => samples.augments.filter(([id]) => augments[id]?.desc?.includes('基石符文')),
    [samples.augments, augments]
  )
  const source = view === 'keystones' ? keystones : samples[view]
  const showHigh = view === 'augments' || view === 'keystones'
  const high = useMemo(
    () => new Map(samples.highAugments.map((row) => [row[0], row])),
    [samples.highAugments]
  )
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const visible = source.flatMap((row) => {
      const [id, games] = row
      if (reliable && games < minGames) return []
      const meta = view === 'items' ? items[id] : showHigh ? augments[id] : undefined
      const name =
        view === 'spells' ? id.split(/[+_]/).map(spellName).join(' + ') : (meta?.name ?? '#' + id)
      if (
        q &&
        !name.toLowerCase().includes(q) &&
        !id.includes(q) &&
        !(showHigh && augments[id]?.desc?.toLowerCase().includes(q))
      )
        return []
      const title =
        view === 'items' ? items[id]?.fullDesc : showHigh ? augments[id]?.desc : undefined
      return [{ row, name, title, icon: meta?.iconUrl }]
    })
    return visible.sort(
      ({ row: a }, { row: b }) => (byRate ? b[2] / b[1] - a[2] / a[1] : 0) || b[1] - a[1]
    )
  }, [source, view, search, reliable, byRate, items, augments, showHigh])
  const snapshot = Date.parse(samples.snapshotAt)
  return (
    <section
      aria-label="英雄数据明细"
      className="flex flex-1 min-h-0 flex-col overflow-y-auto px-4 py-3 text-xs bg-[#060A12] text-foreground"
    >
      <div className="mb-3 flex gap-4 border-b border-white/10" role="group" aria-label="统计来源">
        {sources.map((name, index) => (
          <button
            type="button"
            key={name}
            aria-pressed={tencent === Boolean(index)}
            onClick={() => setTencent(Boolean(index))}
            className={
              'border-b-2 pb-2 cursor-pointer ' +
              (tencent === Boolean(index)
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground')
            }
          >
            {name}
          </button>
        ))}
      </div>
      {tencent && TencentBuilds ? (
        <React.Suspense fallback={<p>读取本地快照…</p>}>
          <TencentBuilds heroId={heroId} />
        </React.Suspense>
      ) : (
        <>
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <h2 className="font-semibold text-sm text-primary">
              核心三件套 · {coreBuilds.length} 条
              {samples.coreBand && (
                <span className="text-xs font-normal text-muted-foreground">
                  {samples.coreBand === 'all' ? ' · 全体样本' : ' · 高分段样本'}
                </span>
              )}
            </h2>
            <span className="text-muted-foreground">
              国服 {samples.patch} · {samples.modeLabel} ·{' '}
              {Number.isFinite(snapshot)
                ? new Date(snapshot).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
                : '日期未知'}
              {samples.partial ? ' · 旧缓存，仅展示已有样本' : ''}
            </span>
          </div>
          <div className="grid gap-2 mb-4">
            {coreBuilds.map((build, i) => (
              <div
                key={i}
                className="flex items-center flex-wrap justify-between gap-2 rounded-lg bg-[#0d1626] border border-white/10 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-primary mr-1">0{i + 1}</span>
                  {build.items.map((id, n) => (
                    <React.Fragment key={id + '-' + n}>
                      {n > 0 && (
                        <span className="text-muted-foreground">{build.ordered ? '→' : '+'}</span>
                      )}
                      <span className="inline-flex items-center gap-1" title={items[id]?.fullDesc}>
                        {items[id]?.iconUrl && (
                          <img
                            src={items[id].iconUrl}
                            className="size-6 rounded"
                            alt=""
                            loading="lazy"
                          />
                        )}
                        {items[id]?.name ?? '#' + id}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
                <span className="tabular-nums text-muted-foreground">
                  {count(build.games)} 局 · {build.games < minGames ? '低样本 · ' : ''}胜率{' '}
                  <strong className="text-foreground">{pct(build.winRate)}</strong>
                </span>
              </div>
            ))}
            {!coreBuilds.length && <p className="text-muted-foreground">本期没有三件套样本</p>}
          </div>
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <div className="flex flex-wrap gap-1" role="group" aria-label="选择数据类型">
              {(Object.keys(sections) as View[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={key === view}
                  onClick={() => {
                    setView(key)
                    setSearch('')
                  }}
                  className={
                    'rounded-md border px-2.5 py-1.5 cursor-pointer transition ' +
                    (key === view
                      ? 'bg-primary/10 text-primary border-primary/50'
                      : 'text-muted-foreground border-white/10 hover:text-foreground')
                  }
                >
                  {sections[key]} · {key === 'keystones' ? keystones.length : samples[key].length}
                </button>
              ))}
            </div>
            <input
              aria-label="按名称或编号查找"
              placeholder="按名称或编号查找"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-md border border-primary/25 bg-[#0d1626] px-2 py-1.5 w-44 text-foreground"
            />
          </div>
          <div className="flex flex-wrap gap-3 items-center py-3 text-muted-foreground">
            <span className="mr-auto tabular-nums">
              {rows.length} / {source.length} 条
            </span>
            <label className="inline-flex gap-1 items-center cursor-pointer">
              <input
                type="checkbox"
                checked={reliable}
                onChange={(e) => setReliable(e.target.checked)}
              />
              全体样本 ≥ 3,000 局
            </label>
            <select
              aria-label="排序方式"
              className="rounded bg-[#0d1626] text-foreground px-2 py-1"
              value={byRate ? 'rate' : 'games'}
              onChange={(e) => setByRate(e.target.value === 'rate')}
            >
              <option value="games">样本量从高到低</option>
              <option value="rate">全体胜率从高到低</option>
            </select>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground mb-2">
            {notes[view]} 这里显示原始胜率，局内建议另计样本校准和阵容。
          </p>
          <div className="rounded-lg border border-white/10 overflow-x-auto shrink-0">
            <table className="w-full tabular-nums text-right whitespace-nowrap">
              <thead className="text-muted-foreground bg-[#101c30]">
                <tr>
                  <th className="text-left px-3 py-2">{sections[view]}</th>
                  <th className="px-3 py-2">全体场次 / 胜率</th>
                  {showHigh && <th className="px-3 py-2">高分段场次 / 胜率</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map(({ row, name, icon, title }) => (
                  <tr key={row[0]} className="hover:bg-[#101c30]">
                    <th scope="row" className="px-3 py-2 text-left font-medium" title={title}>
                      <span className="inline-flex items-center gap-2">
                        {icon && (
                          <img className="size-6 rounded" src={icon} alt="" loading="lazy" />
                        )}
                        {name}
                      </span>
                      {view === 'keystones' && (
                        <span className="block mt-1 text-[11px] font-normal text-muted-foreground">
                          {title}
                        </span>
                      )}
                    </th>
                    <td className="px-3 py-2">
                      <SampleRate row={row} />
                    </td>
                    {showHigh && (
                      <td className="px-3 py-2">
                        <SampleRate row={high.get(row[0])} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="py-6 text-center text-muted-foreground">没有符合条件的样本</p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
