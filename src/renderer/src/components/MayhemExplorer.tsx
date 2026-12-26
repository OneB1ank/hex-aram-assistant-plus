import React, { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, Search, X, Layers3 } from 'lucide-react'
import { matchesSearchQuery } from '@shared/pinyin'
import { mostPlayedSkill } from '@shared/mayhem'
import type { MayhemGuide, Round } from '@shared/mayhem'
import type { HeroDetailGuide, AugmentMeta, ItemMeta } from '@shared/types'
import { CatalogIcon, ComboNames, ItemLine, SampleLabel } from './GuideElements'
import { NextAugmentPanel } from './NextAugmentPanel'
import { RoundOdds } from './RoundOdds'
import { PurchasePanel } from './PurchaseTable'
import { type ExplorerStart, matchingCombos, numberLabel, rateLabel, styleLabel } from './guideRows'

interface Props extends ExplorerStart {
  guide: HeroDetailGuide
  data: MayhemGuide
  augments: Record<string, AugmentMeta>
  items: Record<string, ItemMeta>
  onOpen: (id: string) => void
}
const CommunityReference = React.lazy(() =>
  import('./CommunityReference')
    .then((module) => ({ default: module.CommunityReference }))
    .catch(() => ({
      default: () => <p className="hb-hint">社区资料暂不可用，实测数据仍可查看。</p>
    }))
)

const views = {
  matches: '强化组合',
  purchases: '出装明细',
  stages: '分轮表现',
  bands: '分段差异',
  skills: '加点样本'
}
type View = keyof typeof views

function ObservedRoutes({
  selected,
  data,
  items,
  augments,
  show
}: Pick<Props, 'data' | 'items' | 'augments'> & {
  selected: string[]
  show: (card: string | null) => void
}) {
  return (
    <>
      {(selected.length ? selected : ['']).map((card) => {
        const hasPage = !card || Object.hasOwn(data.byAugment, card)
        const routes = card ? (data.byAugment[card] ?? []) : data.general.routes
        return (
          <section className="hb-section" key={card}>
            <div className="hb-section-heading">
              <div>
                <h2>{card ? '持有「' + augments[card].name + '」的出装' : '本英雄出装顺序'}</h2>
              </div>
              {hasPage && (
                <button type="button" className="hb-link" onClick={() => show(card || null)}>
                  查完整出装 <ArrowUpRight size={14} />
                </button>
              )}
            </div>
            {routes.map(([style, ids, games, rate]) => (
              <div className="hb-row hb-route-row" key={ids.join('-')}>
                <span className="hb-route-label">{styleLabel(style)}</span>
                <ItemLine ids={ids} ordered items={items} compact />
                <SampleLabel games={games} rate={rate} />
              </div>
            ))}
            {!routes.length && (
              <p className="hb-blank">
                {hasPage ? '暂无三件套记录，可查看其他出装样本。' : '暂无这张强化的出装样本。'}
              </p>
            )}
            {routes.length > 0 && (
              <p className="hb-hint">
                ARAMKit · 按三件套完成场次排序。
                {card
                  ? '每组单独统计一张强化，获得强化的时点可能在购买之后。'
                  : '已排除强化高度绑定的装备。未完成三件的对局不计入。'}
              </p>
            )}
          </section>
        )
      })}
    </>
  )
}

function SkillRows({ data }: Pick<Props, 'data'>) {
  return (
    <section className="hb-section">
      <div className="hb-section-heading">
        <h2>技能加点优先级</h2>
        <small>ARAMKit · {data.source.kitDate}</small>
      </div>
      <div className="hb-stat-head hb-stat-grid">
        <span>加点顺序</span>
        <span>选择率</span>
        <span>场次</span>
        <span>胜率</span>
      </div>
      {data.skills.map(([order, n, rate, pick]) => (
        <div className="hb-stat-grid hb-row" key={order}>
          <b>{order.split('>').join('  ›  ')}</b>
          <span>{rateLabel(pick, 2)}</span>
          <span>{numberLabel(n)}</span>
          <strong>{rateLabel(rate, 2)}</strong>
        </div>
      ))}
      {!data.skills.length && <p className="hb-blank">当前英雄没有可用的海克斯加点样本。</p>}
      {data.skills.length > 0 && (
        <p className="hb-hint">
          {data.heroId === '77' && '乌迪尔的 R 也是基础姿态，按来源列出三或四项加点优先级。'}
          {data.heroId === '523' && '厄斐琉斯的 Q、W、E 对应被动属性加点。'}
          来源收录了 {data.skills.length} 种加点，选择率合计{' '}
          {rateLabel(data.skills.reduce((n, r) => n + r[3], 0))}，按场次排列。
          {!mostPlayedSkill(data.skills) && '未收录的顺序可能更常见，暂不推荐主加技能。'}
        </p>
      )}
    </section>
  )
}

export function MayhemExplorer({
  guide,
  data,
  augments,
  items,
  initialCards,
  initialPurchases,
  initialStyle,
  onOpen
}: Props) {
  const [view, setView] = useState<View>(initialPurchases ? 'purchases' : 'matches')
  const [selected, setSelected] = useState<string[]>(() =>
    [...new Set(initialCards)].filter((id) => augments[id]).slice(0, 2)
  )
  const [purchaseId, setPurchaseId] = useState<string | null>(selected.at(-1) ?? null)
  const purchases = view === 'purchases'
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickedNames = purchases
    ? purchaseId
      ? augments[purchaseId]?.name
      : '不限强化'
    : selected.map((id) => augments[id]?.name).join(' + ') || '选择强化'
  const showPurchases = (card: string | null) => {
    setPurchaseId(card)
    setPickerOpen(false)
    setView('purchases')
    setQuery('')
  }
  const [query, setQuery] = useState('')
  const [round, setRound] = useState<Round>('1')
  const [visibleCount, setVisibleCount] = useState(24)
  useEffect(() => setVisibleCount(24), [data, selected])
  const [withCombos, setWithCombos] = useState(false)
  const [communityOpen, setCommunityOpen] = useState(false)
  const { combos, pinned } = useMemo(() => {
    const rows = matchingCombos(data, selected)
    // Filter by two slots and keep the exact pair/trio clicked in the overview visible.
    const pin =
      initialCards && selected.length === 2 && selected.every((id, i) => id === initialCards[i])
        ? rows.findIndex(
            ({ ids }) =>
              ids.length === initialCards.length && ids.every((id, i) => id === initialCards[i])
          )
        : -1
    if (pin > 0) rows.unshift(...rows.splice(pin, 1))
    return { combos: rows, pinned: pin >= 0 }
  }, [data, selected, initialCards])
  const related = useMemo(
    () => new Set([...data.pairs, ...(data.resg?.pairs ?? []), ...data.trios].flatMap((r) => r[0])),
    [data]
  )
  const available = useMemo(() => new Set(combos.flatMap((combo) => combo.ids)), [combos])
  const byId = useMemo(() => new Map(data.overall.map((row) => [row[0], row])), [data])
  const roster = useMemo(() => {
    const keys = new Set([
      ...related,
      ...Object.keys(data.byAugment),
      ...data.overall.map((r) => r[0]),
      ...guide.augments.map((c) => c.augmentId)
    ])
    return [...keys].filter((id) => augments[id])
  }, [guide, data, related, augments])
  const match = (id: string) =>
    !!augments[id] &&
    matchesSearchQuery(query, {
      name: augments[id].name,
      pinyinFull: augments[id].pinyinFull,
      pinyinInitials: augments[id].pinyinInitials,
      extraKeywords: augments[id].desc
    })
  const cards = purchases
    ? roster.filter((id) => Object.hasOwn(data.byAugment, id) && match(id))
    : view === 'matches'
      ? roster.filter(
          (id) => (!withCombos || available.has(id) || selected.includes(id)) && match(id)
        )
      : []
  const toggle = (id: string) =>
    setSelected((list) =>
      list.includes(id) ? list.filter((k) => k !== id) : [...list.slice(-1), id]
    )
  const opener = (id: string) => (
    <button
      type="button"
      className="hb-card-label"
      onClick={() => onOpen(id)}
      title={augments[id].name + ' · 查看百科'}
    >
      <CatalogIcon label={augments[id].name} src={augments[id].iconUrl} />
      <b>{augments[id].name}</b>
      <ArrowUpRight size={13} />
    </button>
  )
  const stageRows = view === 'stages' ? data.stages[round].filter(([id]) => match(id)) : []
  const bandRows = view === 'bands' ? data.bands.filter(([id]) => match(id)) : []
  const segment = (delta: number, games: number) => (
    <span className="hb-compare">
      <b data-positive={delta > 0}>{(delta > 0 ? '+' : '') + (delta * 100).toFixed(2)}</b>
      <small>{numberLabel(games)} 场</small>
    </span>
  )
  return (
    <div
      className="hb-explorer"
      data-view="explorer"
      data-has-picker={view === 'matches' || purchases}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setPickerOpen(false)
      }}
    >
      <div className="hb-lab-nav">
        {(Object.keys(views) as View[]).map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={view === k}
            onClick={() => {
              setPickerOpen(false)
              if (k === 'purchases' && view === 'matches') showPurchases(selected.at(-1) ?? null)
              else {
                setView(k)
                setQuery('')
              }
            }}
          >
            {views[k]}
          </button>
        ))}
        {(view === 'matches' || purchases) && (
          <button
            type="button"
            className="hb-toggle-picker"
            aria-expanded={pickerOpen}
            aria-label="展开或收起强化列表"
            onClick={() => setPickerOpen(!pickerOpen)}
          >
            <span>{pickedNames}</span>
            <ChevronDown size={15} />
          </button>
        )}
        {view !== 'skills' && (
          <label className="hb-search">
            <Search size={15} />
            <input
              aria-label="筛选联动强化"
              placeholder="强化名、拼音或效果"
              type="search"
              value={query}
              onFocus={() => setPickerOpen(true)}
              onChange={(e) => {
                setPickerOpen(true)
                setQuery(e.currentTarget.value)
              }}
            />
          </label>
        )}
      </div>
      {view === 'matches' || purchases ? (
        <div className="hb-lab-grid">
          <div className="hb-source-list" key={view} data-open={pickerOpen}>
            {purchases ? (
              <div className="hb-general-choice">
                <button
                  type="button"
                  aria-pressed={purchaseId === null}
                  onClick={() => {
                    setPurchaseId(null)
                    setPickerOpen(false)
                  }}
                >
                  不限强化
                </button>
                <small>或选择一张强化</small>
              </div>
            ) : (
              <>
                <div className="hb-source-header">
                  <b>已选强化 · {selected.length}/2</b>
                  <button
                    type="button"
                    className="hb-link"
                    disabled={!selected.length}
                    onClick={() => setSelected([])}
                  >
                    重置
                  </button>
                </div>
                <div className="hb-selected">
                  {selected.map((id) => (
                    <button
                      type="button"
                      key={id}
                      title={'移除' + augments[id].name}
                      onClick={() => toggle(id)}
                    >
                      <CatalogIcon label={augments[id].name} src={augments[id].iconUrl} />
                      <b>{augments[id].name}</b>
                      <X size={13} />
                    </button>
                  ))}
                  {!selected.length && <p>选择一至两张，查看下一张建议</p>}
                </div>
                <label className="hb-only">
                  <input
                    type="checkbox"
                    checked={withCombos}
                    onChange={(e) => setWithCombos(e.target.checked)}
                  />
                  {selected.length ? '只看能与已选联动的强化' : '只看有组合记录的强化'}
                </label>
              </>
            )}
            <div className="hb-choices">
              {cards.map((id) => (
                <button
                  type="button"
                  key={id}
                  title={augments[id].name + ' · ' + augments[id].desc}
                  onClick={() => {
                    if (purchases) setPurchaseId(id)
                    else {
                      toggle(id)
                      setQuery('')
                    }
                    setPickerOpen(false)
                  }}
                  aria-pressed={purchases ? purchaseId === id : selected.includes(id)}
                >
                  <CatalogIcon label={augments[id].name} src={augments[id].iconUrl} />
                  <b>{augments[id].name}</b>
                  {!purchases && available.has(id) && <Layers3 aria-label="有组合记录" size={14} />}
                </button>
              ))}
              {!cards.length && <p className="hb-blank">没有匹配的强化</p>}
            </div>
          </div>
          {purchases && purchaseId && !Object.hasOwn(data.byAugment, purchaseId) ? (
            <div className="hb-lab-results hb-purchases">
              <section className="hb-section">
                <h2 role="status">暂无「{augments[purchaseId].name}」的出装样本</h2>
                <p className="hb-hint">可选择其他有记录的强化，或查看本英雄的全部样本。</p>
                <button type="button" className="hb-link" onClick={() => showPurchases(null)}>
                  查看不限强化的出装 <ArrowUpRight size={14} />
                </button>
              </section>
            </div>
          ) : purchases ? (
            <PurchasePanel
              key={data.heroId + ':' + purchaseId}
              heroId={data.heroId}
              augmentId={purchaseId}
              items={items}
              title={
                purchaseId
                  ? '持有「' + augments[purchaseId].name + '」'
                  : guide.hero.name + ' · 出装样本'
              }
              date={data.source.kitDate}
              initialStyle={purchaseId === null ? initialStyle : undefined}
            />
          ) : (
            <div className="hb-lab-results" key={selected.join(',')}>
              {selected.length > 0 && (
                <NextAugmentPanel
                  data={data}
                  augments={augments}
                  selected={selected}
                  onPick={(id) => {
                    toggle(id)
                    setPickerOpen(false)
                    setQuery('')
                  }}
                />
              )}
              <section className="hb-section">
                <div className="hb-section-heading">
                  <div>
                    <h2>实测组合</h2>
                    <small>{combos.length} 组</small>
                  </div>
                  <small>{pinned ? '概览组合置顶' : '按场次排序'} · 组合胜率</small>
                </div>
                {combos.slice(0, visibleCount).map(({ ids, games, rate, source }, i) => (
                  <div
                    className="hb-row hb-combo-row"
                    aria-current={pinned && i === 0 ? true : undefined}
                    key={source + ids.join('_')}
                  >
                    <small
                      title={
                        source === 'ARAMGG'
                          ? 'PEARLJAM HEX 收录的全球三卡样本'
                          : source + ' 同英雄双卡样本'
                      }
                    >
                      {source}
                    </small>
                    <ComboNames ids={ids} augments={augments} selected={selected} />
                    <SampleLabel games={games} rate={rate} />
                  </div>
                ))}
                {visibleCount < combos.length && (
                  <button
                    type="button"
                    className="hb-link"
                    onClick={() => setVisibleCount((n) => n + 24)}
                  >
                    再看 {Math.min(combos.length - visibleCount, 24)} 组
                  </button>
                )}
                {selected.length === 2 &&
                  data.resg?.equipment[[...selected].sort().join('-')]?.map(([order, n, rate]) => (
                    <div key={order.join('-')} className="hb-row hb-route-row">
                      <span className="hb-route-label" title="同双卡持有的三件套，未验证购买次序">
                        ResG 双卡
                      </span>
                      <ItemLine ids={order} items={items} ordered={false} compact />
                      <SampleLabel games={n} rate={rate} />
                    </div>
                  ))}
                {!combos.length && (
                  <p className="hb-blank">目前没有收录这组搭配，不能据此判断强弱。</p>
                )}
                <p className="hb-hint">
                  双卡来自 ARAMKit{data.resg && ' 和 ResG（' + data.resg.date + '）'}，三卡来自
                  ARAMGG 全球样本（PEARLJAM HEX）。收录范围有限，各组场次可能重叠。
                </p>
              </section>
              {data.source.patch === '16.24' && data.source.mode === 'normal' && (
                <section className="hb-section hb-community">
                  <button
                    type="button"
                    className="hb-community-toggle"
                    aria-expanded={communityOpen}
                    onClick={() => setCommunityOpen((open) => !open)}
                  >
                    版本热度与社区攻略 <ChevronDown size={16} aria-hidden />
                  </button>
                  {communityOpen && (
                    <React.Suspense fallback={<p className="hb-hint">正在读取社区资料…</p>}>
                      <CommunityReference guide={guide} selected={selected} augments={augments} />
                    </React.Suspense>
                  )}
                </section>
              )}
              <ObservedRoutes
                data={data}
                selected={selected}
                items={items}
                augments={augments}
                show={showPurchases}
              />
            </div>
          )}
        </div>
      ) : (
        <div key={view + round} className="hb-lab-results">
          {view === 'skills' ? (
            <SkillRows data={data} />
          ) : view === 'stages' ? (
            <section className="hb-section">
              <div className="hb-section-heading">
                <h2>同英雄分轮统计</h2>
                <div className="hb-rounds">
                  {(['1', '2', '3', '4'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={round === k}
                      onClick={() => setRound(k)}
                    >
                      第 {k} 轮
                    </button>
                  ))}
                </div>
              </div>
              <p className="hb-hint">
                ARAMKit · {data.source.kitDate} ·
                按本轮场次排列。各轮能选到的强化不同，胜率差不能直接解释为早拿或晚拿的收益。
              </p>
              <RoundOdds source={data.source} round={round} />
              <div className="hb-stat-head hb-stat-grid">
                <span>强化</span>
                <span>本轮场次</span>
                <span>本轮胜率</span>
                <span>全轮胜率</span>
              </div>
              {stageRows.map(([id, n, r]) => {
                const all = byId.get(id)
                return (
                  <div className="hb-stat-grid hb-row" key={id}>
                    {opener(id)}
                    <span>{numberLabel(n)}</span>
                    <strong>{rateLabel(r, 2)}</strong>
                    <span title={all ? numberLabel(all[1]) + ' 场' : undefined}>
                      {all ? rateLabel(all[2], 2) : '—'}
                    </span>
                  </div>
                )
              })}
              {!stageRows.length && <p className="hb-blank">本轮没有匹配的有效样本。</p>}
            </section>
          ) : (
            <section className="hb-section">
              <div className="hb-section-heading">
                <h2>分段差异</h2>
                <small>国服 · AramHex #{data.source.seq}</small>
              </div>
              <p className="hb-hint">
                每列显示该强化胜率减去本英雄在相同分段的胜率，单位为百分点。两边各需 3,000
                场，差距达到 2 个百分点且超过 3 倍估算标准误才展示。
              </p>
              <div className="hb-stat-grid hb-stat-head">
                <span>强化</span>
                <span>高分段</span>
                <span>娱乐分段</span>
                <span>两段差距</span>
              </div>
              {bandRows.map(([id, a, b, x, y]) => (
                <div className="hb-stat-grid hb-row" key={id}>
                  {opener(id)}
                  {segment(x, a)}
                  {segment(y, b)}
                  <strong>{(Math.abs(x - y) * 100).toFixed(2)}</strong>
                </div>
              ))}
              {!bandRows.length && <p className="hb-blank">未找到符合筛选条件的差异样本。</p>}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
