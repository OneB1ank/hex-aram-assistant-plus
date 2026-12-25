import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PurchaseCatalog } from '../src/shared/mayhem'
import { readSeedBundle } from './helpers/regressionFixtures'
import { PurchaseTable, searchPurchases } from '../src/renderer/src/components/PurchaseTable'

const { items } = readSeedBundle()
const page: PurchaseCatalog = {
  heroId: '22',
  augmentId: '1373',
  all: [
    ['4005', 456000, 0.4142],
    ['3118', 234, 0.51]
  ],
  slots: [[['4005', 292100, 0.4265]], [], [], [], [], [['3158', 226, 0.59]]],
  routes: [
    [
      'ap',
      ['4005', '3118', '4628'],
      119416,
      0.4147,
      {
        starters: [[['1052', '4642'], 86301, 0.4148]],
        boots: [['3158', 31033, 0.3974]],
        later: [['3100', 1713, 0.5038]]
      }
    ]
  ]
}
const view = (position: 'routes' | 'all' | number) =>
  renderToStaticMarkup(<PurchaseTable page={page} items={items} initialPosition={position} />)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')

describe('standalone purchase queries', () => {
  it('shows the published support archetype in Chinese', () => {
    const support: PurchaseCatalog = {
      ...page,
      routes: page.routes.map(([, ids, n, r, extra]) => ['utility', ids, n, r, extra])
    }
    const html = renderToStaticMarkup(<PurchaseTable page={support} items={items} />)
    expect(html).toContain('功能')
    expect(html).not.toContain('utility')
  })
  it('opens the regular table first and offers a linked-item view only for a second actual sample', () => {
    const general: PurchaseCatalog = {
      ...page,
      augmentId: null,
      unfiltered: { all: [['3118', 81323, 0.53]], routes: [], slots: page.slots }
    }
    const html = renderToStaticMarkup(
      <PurchaseTable page={general} items={items} initialPosition="all" />
    )
    expect(html).toContain('含强化联动')
    expect(html).toContain('456,000')
    expect(html).not.toContain('81,323')
    expect(view('all')).not.toContain('含强化联动')
    expect(searchPurchases(general.unfiltered!, items, 'all', '', false).rows[0][1]).toBe(81323)
  })
  it('retains the selected style on entry, without excluding anything when that style is absent', () => {
    const both: PurchaseCatalog = {
      ...page,
      routes: [
        ...page.routes,
        ['crit', ['3031', '3032', '3036'], 2236, 0.5943, { starters: [], boots: [], later: [] }]
      ]
    }
    const show = (style: string) =>
      renderToStaticMarkup(<PurchaseTable items={items} page={both} initialStyle={style} />)
    expect(show('crit')).toContain('2,236')
    expect(show('crit')).not.toContain('119,416')
    expect(show('tank')).toContain('119,416')
    expect(show('tank')).toContain('2,236')
    expect(show('crit')).toContain('筛选三件套路线')
  })
  it('shows completed orders and the nested examples without using them as a joint win rate', () => {
    const result = view('routes')
    for (const t of [
      '出门装',
      '鞋子',
      '后续',
      '119,416',
      '86,301',
      '41.48%',
      '增幅典籍',
      '班德尔玻璃镜',
      '帝国指令',
      '残疫',
      '视界专注',
      '明朗之靴',
      '巫妖之祸'
    ])
      expect(result).toContain(t)
    expect(result).not.toContain('292,100')
    expect(result).not.toContain('456,000')
  })
  it('separates the sixth position, whole-game and missing rows', () => {
    const sixth = view(6)
    for (const t of ['明朗之靴', '226', '59.00%', '小样本', '鞋子']) expect(sixth).toContain(t)
    expect(sixth).not.toMatch(/帝国指令|292,100|456,000/)
    expect(view('all')).toContain('456,000')
    expect(view(1)).toContain('292,100')
    expect(view(4)).toContain('暂无')
  })
  it('filters by completed item name or pinyin and never fills a missing position with another table', () => {
    expect(searchPurchases(page, items, 'routes', 'dgzl', false).routes).toHaveLength(1)
    expect(searchPurchases(page, items, 6, '明朗', true).rows).toEqual([])
    expect(searchPurchases(page, items, 6, '明朗', false).rows).toEqual(page.slots[5])
    expect(searchPurchases(page, items, 'all', '残疫', false).rows).toHaveLength(1)
    expect(searchPurchases(page, items, 4, '', false).rows).toEqual([])
    expect(searchPurchases(page, items, 1, '明朗', false).rows).toHaveLength(0)
  })
})
