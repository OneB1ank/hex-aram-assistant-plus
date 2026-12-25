import React from 'react'
import type { MayhemSource, Round } from '@shared/mayhem'

// ARAMKit · https://aramkit.cn/zh-CN/augment-rarity
// Published to one decimal place. Keep the marginal and conditional tables separate.
// Columns and conditioning rows are silver, gold, prismatic. These are not reroll rates.
const tiers = ['白银', '黄金', '棱彩'] as const
type Distribution = readonly [number, number, number]
type Rates = { current: Distribution; next?: readonly [Distribution, Distribution, Distribution] }
const published: Record<Round, Rates> = {
  '1': {
    current: [11.5, 60.7, 27.8],
    next: [
      [2.7, 57.0, 40.2],
      [33.4, 40.3, 26.3],
      [32.6, 48.8, 18.6]
    ]
  },
  '2': {
    current: [29.7, 44.6, 25.7],
    next: [
      [27.1, 42.3, 30.6],
      [28.4, 43.7, 28.0],
      [35.2, 48.1, 16.7]
    ]
  },
  '3': {
    current: [29.8, 44.4, 25.8],
    next: [
      [31.5, 40.0, 28.5],
      [26.8, 47.0, 26.2],
      [34.7, 47.3, 18.0]
    ]
  },
  '4': { current: [30.2, 45.0, 24.7] }
}

export function RoundOdds({ source, round }: { source: MayhemSource; round: Round }) {
  if (
    source.mode !== 'normal' ||
    source.patch !== '16.24' ||
    source.kitDate !== '2026-12-20' ||
    source.kitMatches !== 49582740
  )
    return null
  const { current, next } = published[round]
  const summary = (
    <>
      <span>全英雄 · 本轮档位</span>
      {tiers.map((name, i) => (
        <span key={name}>
          {name} <b>{current[i].toFixed(1)}%</b>
        </span>
      ))}
    </>
  )
  if (!next) return <div className="hb-odds hb-odds-line">{summary}</div>
  return (
    <details className="hb-odds">
      <summary className="hb-odds-line">
        {summary}
        <span className="hb-odds-more">下轮分布</span>
      </summary>
      <table>
        <caption>本轮已知时，第 {Number(round) + 1} 轮的档位分布</caption>
        <thead>
          <tr>
            <th scope="col">本轮</th>
            {tiers.map((name) => (
              <th scope="col" key={name}>
                下轮{name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {next.map((values, i) => (
            <tr key={tiers[i]}>
              <th scope="row">{tiers[i]}</th>
              {values.map((n, k) => (
                <td key={tiers[k]}>{n.toFixed(1)}%</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        ARAMKit ·
        全英雄历史分布，仅按相邻两轮统计。单次刷新和具体强化的出现概率未知。数据已四舍五入。
      </small>
    </details>
  )
}
