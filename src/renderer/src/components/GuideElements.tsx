import React from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import type { AugmentMeta, ItemMeta } from '@shared/types'
import { numberLabel, rateLabel } from './guideRows'

export function CatalogIcon({
  src,
  label,
  kind = 'card'
}: {
  src?: string
  label: string
  kind?: 'card' | 'hero' | 'item'
}) {
  return (
    <span className={'hb-icon hb-icon-' + kind} aria-hidden="true">
      <span>{label[0]}</span>
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          decoding="async"
          loading="lazy"
          onLoad={(event) => {
            event.currentTarget.dataset.ready = 'true'
          }}
          onError={(event) => {
            event.currentTarget.hidden = true
          }}
        />
      )}
    </span>
  )
}

interface ItemLineProps {
  ids: string[]
  items: Record<string, ItemMeta>
  ordered: boolean
  onItem?: (item: ItemMeta | null) => void
  compact?: boolean
}
export function ItemLine({ ids, items, ordered, onItem, compact }: ItemLineProps) {
  return (
    <div className={'hb-item-line' + (compact ? ' is-small' : '')}>
      {ids.map((id, i) => {
        const item = items[id]
        if (!item) return null
        return (
          <React.Fragment key={id + '-' + i}>
            {i > 0 &&
              (ordered ? (
                <ChevronRight className="hb-order-icon" aria-hidden />
              ) : (
                <Plus className="hb-order-icon" aria-hidden />
              ))}
            <span
              className="hb-equipment"
              onMouseEnter={() => onItem?.(item)}
              onMouseLeave={() => onItem?.(null)}
              tabIndex={onItem ? 0 : undefined}
              onFocus={() => onItem?.(item)}
              onBlur={() => onItem?.(null)}
              title={onItem ? undefined : item.name + ' · ' + item.totalGold + ' 金币'}
            >
              <CatalogIcon src={item.iconUrl} label={item.name} kind="item" />
              <span>
                <b>{item.name}</b>
                {!compact && <small>{numberLabel(item.totalGold)} 金币</small>}
              </span>
            </span>
          </React.Fragment>
        )
      })}
    </div>
  )
}

export function ComboNames({
  ids,
  augments,
  selected = []
}: {
  ids: string[]
  augments: Record<string, AugmentMeta>
  selected?: string[]
}) {
  return (
    <span className="hb-combo-names">
      {ids.map((id, i) => {
        const info = augments[id]
        return !info ? null : (
          <React.Fragment key={id}>
            {i > 0 && <Plus className="hb-plus" aria-hidden />}
            <span
              className={'hb-card-label hb-' + info.rarity}
              title={info.name + ' · ' + info.desc}
              data-picked={selected.includes(id)}
            >
              <CatalogIcon src={info.iconUrl} label={info.name} />
              <b>{info.name}</b>
            </span>
          </React.Fragment>
        )
      })}
    </span>
  )
}

export function SampleLabel({ games, rate }: { games: number; rate: number }) {
  return (
    <span className="hb-ratio" data-small={games < 500}>
      <strong>{rateLabel(rate, 2)}</strong>
      <small>
        {games < 500 && '小样本 · '}
        {numberLabel(games)} 场
      </small>
    </span>
  )
}
