import React, { useState } from 'react'

const sections = {
  core: '三件套',
  final: '六件套',
  start: '出门装',
  boots: '鞋子',
  one: '单件装备',
  skills: '技能加点'
}
type Section = keyof typeof sections
type Row = [key: string, pick: number, win: number, orders?: Row[]]
// A separate, dated fuwen_hero_rank snapshot. Both rates use basis points.
// Imported with the lazy component so the HUD and normal guide never parse it.
export interface TencentSnapshot {
  date: string
  heroes: Record<string, Record<Section, Row[]>>
  names: Record<string, string>
}
const pct = (value: number) => (value / 100).toFixed(2) + '%'

export default function TencentBuilds({
  heroId,
  snapshot
}: {
  heroId: string
  snapshot: TencentSnapshot
}) {
  const [section, setSection] = useState<Section>('core')
  const hero = snapshot.heroes[heroId]
  if (!hero) return <p>腾讯 101 本期未收录这位英雄</p>
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="腾讯 101 数据类型"
      >
        {(Object.keys(sections) as Section[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={section === key}
            onClick={() => setSection(key)}
            className={
              'rounded-md border px-2.5 py-1.5 cursor-pointer ' +
              (section === key
                ? 'text-primary bg-primary/10 border-primary/50'
                : 'text-muted-foreground border-white/10 hover:text-foreground')
            }
          >
            {sections[key]} · {hero[key].length}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground leading-relaxed">
        腾讯 101 · 海克斯大乱斗 · {snapshot.date}{' '}
        固定快照。来源未提供场次和版本号，按登场率排序，独立于国服样本更新。
        {section === 'final' && '六件套为终局组合，排列不代表购买顺序。'}
        {section === 'skills' && '展开技能优先级，可查看各条加点顺序及各自的登场率、胜率。'}
      </p>
      <table className="w-full text-right tabular-nums">
        <thead className="bg-[#101c30] text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left">{sections[section]}</th>
            <th className="px-2 py-2 whitespace-nowrap">登场率</th>
            <th className="px-2 py-2 whitespace-nowrap">胜率</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {hero[section].map(([label, pick, win, orders], index) => (
            <tr className="hover:bg-[#101c30] align-top" key={section + index}>
              <td className="text-left px-3 py-3 leading-relaxed">
                {orders ? (
                  <details>
                    <summary className="cursor-pointer text-primary">
                      {label.split('').join(' › ')} · {orders.length} 条顺序
                    </summary>
                    <div className="grid gap-2 mt-2">
                      {orders.map(([order, usage, rate], i) => (
                        <div key={i} className="flex gap-x-3 flex-wrap">
                          <strong className="font-mono tracking-wide">
                            {order.split('').join(' ')}
                          </strong>
                          <span className="text-muted-foreground">
                            登场 {pct(usage)} · 胜率 {pct(rate)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                ) : (
                  label
                    .split(',')
                    .map((id) => snapshot.names[id] || '#' + id)
                    .join(section === 'core' ? ' → ' : ' + ')
                )}
              </td>
              <td className="px-2 py-3 text-muted-foreground">{pct(pick)}</td>
              <td className="px-2 py-3 font-semibold">{pct(win)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
