import React from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { AugmentMeta, HeroDetailGuide } from '@shared/types'
import { ComboNames } from './GuideElements'
import snapshot from './communityEdition.json'

// Data: arammayhem.com (https://arammayhem.com/data/), CC BY 4.0.
// scripts/mayhem/community.py maps localized labels to this edition's game IDs.
type Popularity = readonly [current: number, rank: number, previous: number | null]
type Article = readonly [ids: string[], tag: string, slug: string]
const heroes = snapshot.heroes as unknown as Record<string, Popularity>
const cards = snapshot.augments as unknown as Record<string, Popularity>
const articles = snapshot.guides as unknown as Record<string, Article[]>

const names: Record<string, string> = {
  trap: '慎选',
  entertainment: '娱乐',
  blackTech: '特别玩法',
  strong: '强势',
  god: '高评价'
}

function Link({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a
      className="hb-link"
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        event.preventDefault()
        void window.hexbuddy.openExternal(url)
      }}
    >
      {children}
      <ArrowUpRight size={13} aria-hidden />
    </a>
  )
}

function PopularityRow({ title, row }: { title: string; row?: Popularity }) {
  if (!row)
    return (
      <div className="hb-heat-row">
        <span>{title}</span>
        <small>暂无数据</small>
      </div>
    )
  const [current, rank, previous] = row
  const gain = previous === null ? null : Math.round((current - previous) * 100) / 100
  return (
    <div className="hb-heat-row">
      <span>{title}</span>
      <b>{current.toFixed(2)}%</b>
      <span>#{rank}</span>
      <span>{previous === null ? '—' : previous.toFixed(2) + '%'}</span>
      <span>
        {gain === null ? '—' : (gain > 0 ? '+' : gain < 0 ? '−' : '') + Math.abs(gain).toFixed(2)}
      </span>
    </div>
  )
}

export function CommunityReference({
  guide,
  selected,
  augments
}: {
  guide: HeroDetailGuide
  selected: string[]
  augments: Record<string, AugmentMeta>
}) {
  const { hero, mayhem } = guide
  if (
    mayhem?.source.patch !== snapshot.seedVersion ||
    mayhem.source.mode !== 'normal' ||
    mayhem.heroId !== hero.id ||
    !heroes[hero.id]
  )
    return null

  const related = (articles[hero.id] ?? []).filter(
    ([ids]) => ids.every((id) => augments[id]) && selected.every((id) => ids.includes(id))
  )
  return (
    <div className="hb-community-data">
      <div className="hb-heat-row hb-heat-heading">
        <span>热度</span>
        <span>{snapshot.patch}</span>
        <span>排名</span>
        <span>{snapshot.previousPatch}</span>
        <span>变化</span>
      </div>
      <PopularityRow title={hero.name + ' · 登场率'} row={heroes[hero.id]} />
      {selected.map((id) =>
        augments[id] ? (
          <PopularityRow key={id} title={augments[id].name + ' · 选取率'} row={cards[id]} />
        ) : null
      )}
      <p className="hb-hint">
        {snapshot.date} · 部分区服样本，强化选取率为全英雄口径。变化单位为百分点。
        {snapshot.previousEstimated && '上版统计日期由来源估算。'}
        {!selected.length && '选中强化可查看它的热度。'}
      </p>
      <div className="hb-community-title">
        <b>社区攻略 · {related.length} 条</b>
        <small>编辑整理，仅供查阅</small>
      </div>
      {related.map(([ids, tag, slug]) => (
        <div className="hb-row hb-article" key={slug} data-caution={tag === 'trap'}>
          <small>{names[tag] ?? '攻略'}</small>
          <ComboNames ids={ids} augments={augments} selected={selected} />
          <Link url={'https://arammayhem.com/zh-cn/combo/' + encodeURIComponent(slug) + '/'}>
            原文
          </Link>
        </div>
      ))}
      {!related.length && (
        <p className="hb-hint">
          {selected.length ? '暂无包含全部已选强化的攻略。' : '该英雄暂无匹配的攻略。'}
        </p>
      )}
      <p className="hb-hint">
        攻略中的强化可含替代选项，不代表同时持有或实测胜率。热度与攻略均不参与评分。
      </p>
      <div className="hb-attribution">
        <Link url="https://arammayhem.com/data/">数据来源　arammayhem.com</Link>
        <Link url="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link>
      </div>
    </div>
  )
}
