import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import type { DetailedRoute, PurchaseCatalog, PurchaseRows, RouteBreakdown } from '@shared/mayhem'
import type { ItemMeta } from '@shared/types'
import { toPinyinIndex } from '@shared/pinyin'
import { ItemLine, SampleLabel } from './GuideElements'
import { numberLabel, styleLabel } from './guideRows'

type Position = 'routes' | 'all' | number
type Items = Record<string, ItemMeta>
const positions: Position[] = ['routes', 'all', 1, 2, 3, 4, 5, 6]
const positionName = (key: Position) =>
  key === 'routes' ? '三件套' : key === 'all' ? '全部装备' : `第 ${key} 件`
const spellings = new WeakMap<ItemMeta, ReturnType<typeof toPinyinIndex>>()

export function searchPurchases(
  page: PurchaseRows,
  items: Items,
  position: Position,
  query: string,
  large: boolean,
  style = ''
) {
  const term = query.trim().toLowerCase()
  const min = large ? 500 : 0
  const match = (id: string) => {
    const item = items[id]
    if (!item) return false
    if (!term || item.name.toLowerCase().includes(term)) return true
    if (!/^[a-z]+$/.test(term)) return false
    let index = spellings.get(item)
    if (!index) {
      index = toPinyinIndex(item.name)
      spellings.set(item, index)
    }
    return index.full.includes(term) || index.initials.includes(term)
  }
  const rows =
    position === 'all' ? page.all : position === 'routes' ? [] : (page.slots[position - 1] ?? [])
  return {
    rows: rows.filter(([id, n]) => n >= min && match(id)),
    routes:
      position === 'routes'
        ? page.routes.filter(
            ([key, ids, n]) => (!style || key === style) && n >= min && ids.some(match)
          )
        : []
  }
}

function RouteNotes({ details, items }: { details: RouteBreakdown; items: Items }) {
  const [all, setAll] = useState(false)
  const groups = [
    { label: '出门装', rows: details.starters },
    { label: '鞋子', rows: details.boots },
    { label: '后续', rows: details.later }
  ]
  const more = groups.some((g) => g.rows.length > 1)
  return (
    <div className="hb-route-notes">
      {groups.map((g) =>
        g.rows.slice(0, all ? g.rows.length : 1).map(([id, n, r], index) => {
          const ids = typeof id === 'string' ? [id] : id
          return (
            <div key={g.label + ids.join('-')} className="hb-breakdown">
              <small>{index ? '' : g.label}</small>
              <ItemLine ids={ids} items={items} ordered={false} compact />
              <SampleLabel games={n} rate={r} />
            </div>
          )
        })
      )}
      {groups.every((g) => !g.rows.length) ? (
        <p className="hb-hint">暂未收录这条路线的细分样本。</p>
      ) : (
        <div className="hb-page-foot">
          <small>各行分开统计，后续装备没有固定顺序。</small>
          {more && (
            <button
              className="hb-link"
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? '只看最常见' : '更多搭配'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function OrderRow({ row, items, first }: { row: DetailedRoute; items: Items; first: boolean }) {
  const [style, ids, n, r, details] = row
  const [open, setOpen] = useState(first)
  return (
    <div className="hb-order-entry">
      <div className="hb-route-row hb-row">
        <span className="hb-route-label">{styleLabel(style)}</span>
        <ItemLine ids={ids} items={items} ordered compact />
        <SampleLabel games={n} rate={r} />
        <button
          type="button"
          className="hb-expand-order"
          aria-expanded={open}
          aria-label={`${open ? '收起' : '展开'}${ids.map((id) => items[id]?.name).join('、')}的路线明细`}
          onClick={() => setOpen(!open)}
        >
          <ChevronDown size={16} />
        </button>
      </div>
      {open && <RouteNotes details={details} items={items} />}
    </div>
  )
}

function ItemPositions({
  id,
  page,
  large,
  position,
  items
}: {
  id: string
  page: PurchaseRows
  large: boolean
  position: Position
  items: Items
}) {
  return (
    <div className="hb-position-compare" role="group" aria-label={items[id].name + '的购买顺位'}>
      {page.slots.map((rows, index) => {
        const sample = rows.find(([key]) => key === id)
        const hidden = large && sample && sample[1] < 500
        return (
          <div key={index} className="hb-slot-sample" data-current={position === index + 1}>
            <small>{positionName(index + 1)}</small>
            {sample && !hidden ? (
              <SampleLabel games={sample[1]} rate={sample[2]} />
            ) : (
              <span className="hb-ratio">
                <strong>—</strong>
                <small>{hidden ? '不足 500 场' : '未收录'}</small>
              </span>
            )}
          </div>
        )
      })}
      <small className="hb-slot-note">
        同一件装备在不同顺位的独立样本。后期成装受对局时长和经济影响。
      </small>
    </div>
  )
}

export function PurchaseTable({
  page: catalog,
  items,
  initialPosition,
  initialStyle
}: {
  page: PurchaseCatalog
  items: Items
  initialPosition?: Position
  initialStyle?: string
}) {
  const [includeLinked, setIncludeLinked] = useState(false)
  const raw = catalog.augmentId === null ? catalog.unfiltered : undefined
  const page = includeLinked && raw ? raw : catalog
  const [position, setPosition] = useState<Position>(
    initialPosition ?? (page.routes.length ? 'routes' : 'all')
  )
  const styles = useMemo(() => [...new Set(page.routes.map((r) => r[0]))], [page])
  const [preference, setStyle] = useState(initialStyle ?? '')
  const style = styles.includes(preference) ? preference : ''
  const [query, setQuery] = useState('')
  const [large, setLarge] = useState(false)
  const [expandedId, setExpandedId] = useState<string>()
  const { rows, routes } = useMemo(
    () => searchPurchases(page, items, position, query, large, style),
    [page, items, position, query, large, style]
  )
  return (
    <>
      <div className="hb-positions" role="group" aria-label="选择购买顺位">
        {positions.map((key) => (
          <button
            type="button"
            key={key}
            onClick={() => {
              setPosition(key)
              setExpandedId(undefined)
            }}
            aria-pressed={position === key}
          >
            {positionName(key)}
          </button>
        ))}
        {raw && (
          <label
            className="hb-raw-choice"
            title="勾选后查看 ARAMKit 原始数据，包含与强化高度绑定的装备"
          >
            <input
              type="checkbox"
              checked={includeLinked}
              onChange={(event) => {
                setIncludeLinked(event.currentTarget.checked)
                setExpandedId(undefined)
              }}
            />
            含强化联动
          </label>
        )}
      </div>
      <p className="hb-hint">
        {position === 'routes'
          ? '仅统计完成这三件的对局。展开可查同路线的出门装、鞋子和后续装备。'
          : position === 'all'
            ? '按整局持有该装备的场次排列，同一局可以有多件装备。'
            : '各购买位置独立统计，鞋子也占一个位置。不同位置的热门装备不能拼成实测套装。'}
        {catalog.augmentId && ' 获得强化的时间可能晚于购买装备。'}
        {raw && (includeLinked ? ' 原始口径，含强化绑定装备。' : ' 已排除强化高度绑定的装备。')}
      </p>
      <div className="hb-buy-tools">
        <label className="hb-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            placeholder={position === 'routes' ? '搜三件套中的装备' : '装备名或拼音'}
            aria-label="筛选装备"
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </label>
        {position === 'routes' && styles.length > 1 && (
          <label className="hb-select">
            <span>{style ? styleLabel(style) : '全部路线'}</span>
            <ChevronDown size={13} />
            <select
              value={style}
              aria-label="筛选三件套路线"
              onChange={(e) => setStyle(e.currentTarget.value)}
            >
              <option value="">全部路线</option>
              {styles.map((key) => (
                <option value={key} key={key}>
                  {styleLabel(key)}路线
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} />
          至少 500 场
        </label>
        <small>
          {rows.length + routes.length} 条<span className="hb-sort-hint"> · 按场次排序</span>
        </small>
      </div>
      <div
        key={JSON.stringify([position, query, large, style, includeLinked])}
        className="hb-purchase-rows"
      >
        {routes.map((row, index) => (
          <OrderRow key={row[1].join('-')} row={row} items={items} first={!index} />
        ))}
        {rows.map(([id, n, r]) => {
          const open = expandedId === id
          return (
            <React.Fragment key={id}>
              <div className="hb-row hb-position-entry" title={items[id].brief}>
                <ItemLine ids={[id]} items={items} ordered={false} compact />
                <small>{numberLabel(items[id].totalGold)} 金币</small>
                <SampleLabel games={n} rate={r} />
                <button
                  type="button"
                  className="hb-expand-order"
                  aria-expanded={open}
                  title="比较这件装备在六个购买顺位的记录"
                  aria-label={(open ? '收起' : '展开') + items[id].name + '的顺位比较'}
                  onClick={() => setExpandedId(open ? undefined : id)}
                >
                  <ChevronDown size={16} />
                </button>
              </div>
              {open && (
                <ItemPositions
                  id={id}
                  page={page}
                  items={items}
                  position={position}
                  large={large}
                />
              )}
            </React.Fragment>
          )
        })}
        {!rows.length && !routes.length && (
          <p className="hb-blank">暂无符合条件的{positionName(position)}记录。</p>
        )}
      </div>
    </>
  )
}

export function PurchasePanel({
  heroId,
  augmentId,
  items,
  title,
  date,
  initialStyle
}: {
  heroId: string
  augmentId: string | null
  items: Items
  title: string
  date: string
  initialStyle?: string
}) {
  const [page, setPage] = useState<PurchaseCatalog | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    void window.hexbuddy
      .getHeroPurchases(heroId, augmentId)
      .then((data) => {
        if (current) setPage(data?.heroId === heroId && data.augmentId === augmentId ? data : null)
      })
      .catch(() => {
        if (current) setPage(null)
      })
    return () => {
      current = false
    }
  }, [heroId, augmentId, attempt])
  return (
    <div className="hb-lab-results hb-purchases">
      <section className="hb-section">
        <div className="hb-section-heading">
          <h2>{title}</h2>
          <small>ARAMKit · {date}</small>
        </div>
        {page ? (
          <PurchaseTable page={page} items={items} initialStyle={initialStyle} />
        ) : page === undefined ? (
          <p className="hb-blank" role="status">
            读取本地样本…
          </p>
        ) : (
          <div className="hb-blank">
            这组出装明细暂不可用。
            <button
              type="button"
              className="hb-link"
              onClick={() => {
                setPage(undefined)
                setAttempt((n) => n + 1)
              }}
            >
              重新读取
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
