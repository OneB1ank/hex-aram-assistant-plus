import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { matchesSearchQuery } from '@shared/pinyin'
import { isMayhem1624, mayhemNote, mayhemNotesUrl } from '@shared/mayhemPatch'
import type {
  AugmentHeroFit,
  AugmentMeta,
  AugmentRarity,
  AugmentReverseDetail,
  DatasetMetadata,
  HeroMeta
} from '@shared/types'
import { useCatalogWindow } from '../hooks/catalogWindow'
import { CatalogIcon } from './GuideElements'
import { RARITY_LABEL } from './heroGuideStyles'
import { findHeroFits, numberLabel, rateLabel, type HeroMetric } from './guideRows'
import '../theme/dex.css'

interface AugmentDexProps {
  meta?: DatasetMetadata
  augments: Record<string, AugmentMeta>
  heroes: Record<string, HeroMeta>
  initialAugmentId?: string | null
  focusSeq?: number
  onJumpToHero: (heroId: string) => void
}

const order = { prismatic: 0, gold: 1, silver: 2 }
const rarityLabels = { all: '全部品阶', prismatic: '棱彩', gold: '黄金', silver: '白银' }
const pageSize = 12
const byName = new Intl.Collator('zh-CN')
const metricNames = {
  games: '样本最多',
  smoothedWinRate: '平滑胜率最高',
  deltaWinRate: '相对基准最高'
}

function fitButton(
  fit: AugmentHeroFit,
  rank: number,
  type: 'best' | 'trap' | 'all',
  heroes: Record<string, HeroMeta>,
  jump: (id: string) => void
) {
  const hero = heroes[fit.heroId]
  if (!hero) return null
  const css =
    type === 'best'
      ? 'p-2.5 rounded-lg'
      : type === 'trap'
        ? 'rounded-lg border-l-2 border-rose-500/25'
        : 'rounded-lg'
  const delta = Math.round(fit.deltaWinRate * 1000) / 10
  return (
    <button
      key={fit.heroId}
      type="button"
      className={css + ' hb-dex-hero'}
      title={hero.name + ' · 英雄基准 ' + rateLabel(hero.smoothedWinRate) + ' · 查看英雄攻略'}
      onClick={() => jump(fit.heroId)}
    >
      <span className="hb-dex-rank">{rank}</span>
      <CatalogIcon label={hero.name} src={hero.avatarUrl} kind="hero" />
      <span className="hb-dex-fit-name">
        <b>{hero.name}</b>
        <small data-small={fit.games < 3000}>
          {fit.games < 3000 && '小样本 · '}
          {numberLabel(fit.games)} 场
        </small>
      </span>
      <span className="hb-dex-tier">{hero.tier}</span>
      <span className="hb-dex-values">
        <b>{rateLabel(fit.smoothedWinRate)}</b>
        <small data-sign={Math.sign(delta)} title="相对英雄基准，单位为百分点">
          {delta > 0 ? '+' : ''}
          {delta.toFixed(1)}
        </small>
      </span>
    </button>
  )
}

export const AugmentDex: React.FC<AugmentDexProps> = ({
  meta,
  augments,
  heroes,
  initialAugmentId,
  focusSeq,
  onJumpToHero
}) => {
  const [rarity, setRarity] = useState<'all' | AugmentRarity>('all')
  const [query, setQuery] = useState('')
  const [changedOnly, setChangedOnly] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(initialAugmentId || null)
  const [detail, setDetail] = useState<AugmentReverseDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [all, setAll] = useState(false)
  const [heroQuery, setHeroQuery] = useState('')
  const [metric, setMetric] = useState<HeroMetric>('games')
  const [page, setPage] = useState(0)
  const mainScrollRef = useRef<HTMLElement | null>(null)

  // Locale sorting is independent of the current query.
  const catalog = useMemo(
    () =>
      Object.values(augments).sort(
        (a, b) => order[a.rarity] - order[b.rarity] || byName.compare(a.name, b.name)
      ),
    [augments]
  )
  const notes = useMemo(() => {
    const byId = new Map<string, string>()
    if (isMayhem1624(meta)) {
      for (const card of catalog) {
        const note = mayhemNote(meta, card)
        if (note) byId.set(card.id, note)
      }
    }
    return byId
  }, [catalog, meta])
  const changes = changedOnly && notes.size > 0
  const note = detail && notes.get(detail.augment.id)
  const filteredList = useMemo(
    () =>
      catalog.filter(
        (a) =>
          (!changes || notes.has(a.id)) &&
          (rarity === 'all' || a.rarity === rarity) &&
          matchesSearchQuery(query, {
            name: a.name,
            pinyinFull: a.pinyinFull,
            pinyinInitials: a.pinyinInitials,
            extraKeywords: notes.has(a.id) ? a.desc + ' ' + notes.get(a.id) : a.desc
          })
      ),
    [catalog, rarity, query, changes, notes]
  )
  const list = useCatalogWindow(
    filteredList.length,
    query ? -1 : filteredList.findIndex((a) => a.id === selectedId),
    rarity + ':' + changes + ':' + query,
    focusSeq
  )
  useEffect(() => {
    if (initialAugmentId) {
      setQuery('')
      setRarity('all')
      setChangedOnly(false)
      setSelectedId(initialAugmentId)
      setAll(false)
      setHeroQuery('')
    }
  }, [initialAugmentId, focusSeq])
  useEffect(() => {
    if (!selectedId || !augments[selectedId]) setSelectedId(catalog[0]?.id ?? null)
  }, [catalog, selectedId, augments])

  useEffect(() => {
    if (!selectedId || !augments[selectedId]) {
      setDetail(null)
      return
    }
    let current = true
    setPage(0)
    setFailed(false)
    setDetail(null)
    window.hexbuddy
      .getAugmentReverse(selectedId)
      .then((next) => {
        if (!current) return
        if (next?.augment.id === selectedId) setDetail(next)
        else setFailed(true)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [selectedId, augments, retry])

  const matches = useMemo(
    () =>
      all && detail?.allHeroes ? findHeroFits(detail.allHeroes, heroes, heroQuery, metric) : [],
    [all, detail, heroes, heroQuery, metric]
  )
  const pages = Math.max(1, Math.ceil(matches.length / pageSize))
  const start = Math.min(page, pages - 1) * pageSize
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 })
  }, [selectedId, all, start])

  const choose = (id: string) => {
    if (failed && id === selectedId) setRetry((n) => n + 1)
    else setSelectedId(id)
  }

  return (
    <div className="hb-dex">
      <aside aria-label="强化列表">
        <div className="hb-dex-controls">
          <div className="hb-dex-label">
            <h2>强化百科</h2>
            <small>{filteredList.length} 项</small>
            {notes.size > 0 && (
              <button
                type="button"
                className="hb-dex-toggle"
                aria-pressed={changes}
                title="只看 26.24 调整与修复的强化"
                onClick={() => {
                  if (!changes && !notes.has(selectedId ?? '')) {
                    const first = filteredList.find((a) => notes.has(a.id))
                    if (first) choose(first.id)
                  }
                  setChangedOnly(!changes)
                }}
              >
                本版改动
              </button>
            )}
          </div>
          <label className="hb-dex-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="搜索强化"
              placeholder="强化名、拼音或效果"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && filteredList[0])
                  choose(filteredList[0].id)
              }}
            />
          </label>
          <div className="hb-dex-filters">
            {(Object.keys(rarityLabels) as (keyof typeof rarityLabels)[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={rarity === key}
                onClick={() => setRarity(key)}
              >
                {rarityLabels[key]}
              </button>
            ))}
          </div>
        </div>
        <div className="hb-window-list hb-dex-list" ref={list.ref} style={list.style}>
          <span className="hb-row-size" aria-hidden />
          {!filteredList.length && (
            <div className="hb-blank">
              没有匹配的强化
              <button
                className="hb-link"
                type="button"
                onClick={() => {
                  setQuery('')
                  setRarity('all')
                  setChangedOnly(false)
                }}
              >
                清空筛选
              </button>
            </div>
          )}
          {filteredList.slice(list.start, list.end).map((aug, index) => (
            <button
              type="button"
              key={aug.id}
              className="w-full px-3.5 hb-dex-choice"
              data-hb-index={list.start + index}
              title={aug.name + ' · ' + aug.desc}
              aria-pressed={aug.id === selectedId}
              onClick={() => choose(aug.id)}
            >
              <CatalogIcon src={aug.iconUrl} label={aug.name} />
              <span className="hb-dex-name">
                <span>
                  <b>{aug.name}</b>
                  <small data-rarity={aug.rarity}>{RARITY_LABEL[aug.rarity]}</small>
                </span>
                <small>{aug.desc}</small>
              </span>
            </button>
          ))}
        </div>
      </aside>
      <main className="hb-dex-main" ref={mainScrollRef}>
        {detail && detail.augment.id === selectedId ? (
          <>
            <header className="hb-dex-banner">
              <CatalogIcon label={detail.augment.name} src={detail.augment.iconUrl} />
              <div className="hb-dex-title">
                <div>
                  <h1>{detail.augment.name}</h1>
                  <small data-rarity={detail.augment.rarity}>
                    {RARITY_LABEL[detail.augment.rarity]}
                  </small>
                </div>
                <p>{detail.augment.desc}</p>
              </div>
              <div className="hb-dex-stat">
                <span>全英雄观测胜率</span>
                <b>{detail.avgWinRate === null ? '暂无样本' : rateLabel(detail.avgWinRate)}</b>
              </div>
              <div className="hb-dex-stat">
                <span>总选取人次</span>
                <b>{numberLabel(detail.totalPickGames)}</b>
              </div>
            </header>
            {note && (
              <div className="hb-dex-change">
                <a
                  href={mayhemNotesUrl}
                  className="hb-link"
                  target="_blank"
                  rel="noreferrer"
                  title="在浏览器中打开 Riot 官方版本公告"
                  onClick={(event) => {
                    event.preventDefault()
                    void window.hexbuddy.openExternal(mayhemNotesUrl)
                  }}
                >
                  26.24 公告 ↗
                </a>
                <span>{note}</span>
              </div>
            )}
            <div className="hb-dex-body">
              <div className="hb-dex-tools">
                <div className="hb-dex-filters">
                  <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
                    重点英雄
                  </button>
                  {detail.allHeroes && (
                    <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
                      全部英雄 · {detail.allHeroes.length}
                    </button>
                  )}
                </div>
                {all && detail.allHeroes && (
                  <div className="hb-dex-lookup">
                    <label className="hb-dex-search">
                      <Search size={15} aria-hidden />
                      <input
                        type="search"
                        aria-label="在强化样本中查英雄"
                        placeholder="英雄、称号或拼音"
                        value={heroQuery}
                        onChange={(event) => {
                          setHeroQuery(event.target.value)
                          setPage(0)
                        }}
                      />
                    </label>
                    <select
                      aria-label="英雄样本排序"
                      value={metric}
                      onChange={(event) => {
                        const key = event.currentTarget.value
                        if (
                          key === 'games' ||
                          key === 'smoothedWinRate' ||
                          key === 'deltaWinRate'
                        ) {
                          setMetric(key)
                          setPage(0)
                        }
                      }}
                    >
                      {(Object.keys(metricNames) as HeroMetric[]).map((key) => (
                        <option value={key} key={key}>
                          {metricNames[key]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <p className="hb-dex-note">
                国服单卡 ·
                右侧为平滑胜率和相对英雄基准的差值（百分点）。排名靠前也可能低于基准，差值不代表选择收益。
              </p>
              {all && detail.allHeroes ? (
                <section className="hb-section">
                  <div className="hb-dex-pages">
                    <span>匹配 {matches.length} 位 · 至少 80 场</span>
                    {pages > 1 && (
                      <div>
                        <button
                          type="button"
                          aria-label="上一页英雄"
                          disabled={start === 0}
                          onClick={() => setPage((n) => n - 1)}
                        >
                          <ChevronLeft size={15} />
                        </button>
                        <span>
                          {start / pageSize + 1} / {pages}
                        </span>
                        <button
                          type="button"
                          aria-label="下一页英雄"
                          disabled={start + pageSize >= matches.length}
                          onClick={() => setPage((n) => n + 1)}
                        >
                          <ChevronRight size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="hb-dex-all">
                    {matches
                      .slice(start, start + pageSize)
                      .map((fit, i) => fitButton(fit, start + i + 1, 'all', heroes, onJumpToHero))}
                  </div>
                  {!matches.length && <p className="hb-blank">没有符合条件的英雄样本。</p>}
                </section>
              ) : (
                <div className="hb-dex-columns">
                  <section className="hb-section">
                    <h2>综合排名{detail.bestHeroes.length === 10 && ' Top 10'}</h2>
                    {detail.bestHeroes.map((fit, i) =>
                      fitButton(fit, i + 1, 'best', heroes, onJumpToHero)
                    )}
                    {!detail.bestHeroes.length && (
                      <p className="hb-blank">暂无达到 80 场的英雄样本。</p>
                    )}
                  </section>
                  <section className="hb-section">
                    <h2>慎选英雄</h2>
                    {detail.trapHeroes.map((fit, i) =>
                      fitButton(fit, i + 1, 'trap', heroes, onJumpToHero)
                    )}
                    {!detail.trapHeroes.length && (
                      <p className="hb-blank">暂无高频选出且胜率低于基准至少 2 个百分点的记录。</p>
                    )}
                  </section>
                </div>
              )}
              <p className="hb-dex-note">
                {!all && '综合排名参考基准差与胜率。慎选需至少 150 场且低于基准至少 2 个百分点。'}
                不到 3,000 场标记为小样本。点击英雄查看出装与强化。
              </p>
            </div>
          </>
        ) : (
          <div className="hb-dex-idle" role="status">
            {failed && (
              <div>
                强化详情读取失败。
                <button type="button" className="hb-link" onClick={() => setRetry((n) => n + 1)}>
                  重新加载
                </button>
              </div>
            )}
            <p>点击左侧任意海克斯查看适配英雄。</p>
          </div>
        )}
      </main>
    </div>
  )
}
