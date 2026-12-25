import React, { type DependencyList, type EffectCallback, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReactHookHarness } from './helpers/reactHookHarness'
import {
  changeQuery,
  clickText,
  deferred,
  findTreeElement,
  treeElements,
  treeText
} from './helpers/reactTreeUtils'
import { readSeedBundle } from './helpers/regressionFixtures'
import type { AugmentMeta, AugmentReverseDetail } from '../src/shared/types'

const mocks = vi.hoisted(() => ({ hooks: null as unknown as ReactHookHarness, reverse: vi.fn() }))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => mocks.hooks.useState(initial),
  useRef: (initial: unknown) => mocks.hooks.useRef(initial),
  useMemo: (factory: () => unknown) => factory(),
  useEffect: (effect: EffectCallback, deps?: DependencyList) => mocks.hooks.useEffect(effect, deps)
}))
import { AugmentDex } from '../src/renderer/src/components/AugmentDex'

const seed = readSeedBundle()
const augments: Record<string, AugmentMeta> = {
  '1048': { ...seed.augments['1048'], rarity: 'prismatic', tags: ['crit'] },
  '1097': { ...seed.augments['1097'], rarity: 'gold', tags: ['heal'] },
  '1404': { ...seed.augments['1404'], rarity: 'silver', tags: ['shield'] }
}
const harnesses: ReactHookHarness[] = []
function detail(id: string, traps = false): AugmentReverseDetail {
  return {
    augment: augments[id],
    avgWinRate: 0.57,
    totalPickGames: 10000,
    bestHeroes: Object.keys(seed.heroes)
      .slice(0, 10)
      .map((heroId) => ({
        heroId,
        games: 1000,
        smoothedWinRate: 0.6,
        deltaWinRate: 0.08,
        verdict: 'S'
      })),
    trapHeroes: traps
      ? [{ heroId: '99', games: 900, smoothedWinRate: 0.4, deltaWinRate: -0.12, verdict: 'TRAP' }]
      : []
  }
}
function mount(initialAugmentId?: string, initialAugments = augments) {
  const hooks = new ReactHookHarness()
  harnesses.push(hooks)
  const props: React.ComponentProps<typeof AugmentDex> = {
    augments: initialAugments,
    heroes: seed.heroes,
    initialAugmentId,
    focusSeq: 0,
    onJumpToHero: vi.fn()
  }
  const render = () => {
    mocks.hooks = hooks
    return hooks.render(() => AugmentDex(props) as ReactNode)
  }
  const flush = async () => {
    mocks.hooks = hooks
    return hooks.flush(() => AugmentDex(props) as ReactNode)
  }
  return { render, flush, props, hooks }
}
const catalogRows = (tree: ReactNode) =>
  treeElements(tree).filter(
    (node) => node.type === 'button' && node.props.className?.startsWith('w-full px-3.5')
  )
function selectCard(tree: ReactNode, id: string) {
  findTreeElement(
    tree,
    (node) =>
      node.type === 'button' &&
      node.props.className?.startsWith('w-full px-3.5') === true &&
      treeText(node).includes(augments[id].name)
  ).props.onClick?.({} as React.MouseEvent<HTMLElement>)
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.reverse.mockImplementation(async (id: string) => detail(id))
  vi.stubGlobal('window', { hexbuddy: { getAugmentReverse: mocks.reverse } })
})
afterEach(() => {
  harnesses.splice(0).forEach((hooks) => hooks.unmount())
  vi.unstubAllGlobals()
})

describe('v1.0.6 AugmentDex lifecycle and filters', () => {
  it('defaults to prismatic, then gold, then silver and asynchronously renders reverse fit', async () => {
    for (const ids of [['1048', '1097', '1404'], ['1097', '1404'], ['1404']]) {
      const view = mount(undefined, Object.fromEntries(ids.map((id) => [id, augments[id]])))
      expect(treeText(view.render())).toContain('点击左侧任意海克斯')
      expect(mocks.reverse).toHaveBeenLastCalledWith(ids[0])
      const text = treeText(await view.flush())
      expect(text).toContain('综合排名 Top 10')
      expect(text).toContain('排名靠前也可能低于基准')
      view.hooks.unmount()
    }
  })

  it('honors external initial id and re-focus sequence even after manual selection', async () => {
    const view = mount('1097')
    await view.flush()
    expect(mocks.reverse).toHaveBeenLastCalledWith('1097')
    selectCard(view.render(), '1048')
    await view.flush()
    expect(mocks.reverse).toHaveBeenLastCalledWith('1048')
    view.props.focusSeq = 1
    await view.flush()
    expect(mocks.reverse).toHaveBeenLastCalledWith('1097')
    view.props.initialAugmentId = '1404'
    await view.flush()
    expect(mocks.reverse).toHaveBeenLastCalledWith('1404')
  })

  it('filters strictly by official rarity without heuristic mechanism tag buttons', () => {
    const view = mount()
    const initial = view.render()
    expect(catalogRows(initial)).toHaveLength(3)
    expect(treeText(initial)).not.toContain('全部机制')
    expect(treeText(initial)).not.toContain('回复护盾')
    clickText(view.render(), '黄金')
    expect(catalogRows(view.render())).toHaveLength(1)
    expect(treeText(catalogRows(view.render())[0])).toContain(augments['1097'].name)
    clickText(view.render(), '棱彩')
    expect(catalogRows(view.render())).toHaveLength(1)
    expect(treeText(catalogRows(view.render())[0])).toContain('珠光护手')
    clickText(view.render(), '全部品阶')
    expect(catalogRows(view.render())).toHaveLength(3)
  })

  it.each(['zghs', 'zhuguanghushou', '暴击'])(
    'searches initials, full pinyin and description %s',
    (query) => {
      const view = mount()
      changeQuery(view.render(), query)
      expect(catalogRows(view.render()).length).toBeGreaterThan(0)
      expect(treeText(catalogRows(view.render())[0])).toContain('珠光护手')
    }
  )

  it('filters verified patch changes and finds their champion fixes on the matching ruleset only', async () => {
    const sample: Record<string, AugmentMeta> = { ...augments, '3118': seed.augments['3118'] }
    mocks.reverse.mockImplementation(async (id: string) => ({ ...detail(id), augment: sample[id] }))
    const view = mount('1048', sample)
    view.props.meta = { ...seed.meta, patch: '16.24', mode: 'normal' }
    await view.flush()
    clickText(view.render(), '本版改动')
    const shown = await view.flush()
    expect(catalogRows(shown)).toHaveLength(1)
    expect(treeText(shown)).toContain('锐雯')
    expect(treeText(shown)).toContain('26.24 公告')
    changeQuery(shown, '锐雯')
    expect(catalogRows(view.render())).toHaveLength(1)
    view.props.meta = { ...view.props.meta, patch: '16.23' }
    expect(treeText(view.render())).not.toContain('本版改动')
    expect(treeText(view.render())).not.toContain('26.24 公告')
    expect(catalogRows(view.render())).toHaveLength(0)
    clickText(view.render(), '清空筛选')
    expect(catalogRows(view.render())).toHaveLength(4)
  })

  it('renders ten best heroes and both trap states, and jumps to a selected hero', async () => {
    const view = mount('1048')
    const tree = await view.flush()
    const best = treeElements(tree).filter(
      (node) => node.type === 'button' && node.props.className?.startsWith('p-2.5 rounded')
    )
    expect(best).toHaveLength(10)
    best[0].props.onClick?.({} as React.MouseEvent<HTMLElement>)
    expect(view.props.onJumpToHero).toHaveBeenCalledWith(detail('1048').bestHeroes[0].heroId)
    expect(treeText(tree)).toContain('暂无高频选出')
    mocks.reverse.mockResolvedValue(detail('1097', true))
    selectCard(tree, '1097')
    const withTrap = await view.flush()
    const trap = findTreeElement(
      withTrap,
      (node) =>
        node.type === 'button' && node.props.className?.includes('border-rose-500/25') === true
    )
    expect(treeText(trap)).toContain(seed.heroes['99'].name)
    trap.props.onClick?.({} as React.MouseEvent<HTMLElement>)
    expect(view.props.onJumpToHero).toHaveBeenLastCalledWith('99')
  })

  it('renders a bounded list for the full catalog and exposes an empty result without dropping the current detail', async () => {
    const view = mount('1048', seed.augments)
    const first = await view.flush()
    expect(catalogRows(first).length).toBeGreaterThan(0)
    expect(catalogRows(first).length).toBeLessThan(40)
    expect(treeText(first)).toContain(String(Object.keys(seed.augments).length))
    changeQuery(first, 'not-a-real-augment-897654')
    const empty = view.render()
    expect(catalogRows(empty)).toHaveLength(0)
    expect(treeText(empty)).toContain('没有匹配的强化')
    expect(treeText(findTreeElement(empty, (node) => node.type === 'h1'))).toBe(
      augments['1048'].name
    )
    clickText(empty, '清空筛选')
    expect(catalogRows(view.render()).length).toBeGreaterThan(0)
  })

  it('clears old filters on external focus and retries the same card after a read failure', async () => {
    const view = mount('1097')
    const initial = await view.flush()
    changeQuery(initial, 'zghs')
    expect(catalogRows(view.render())).toHaveLength(1)
    mocks.reverse.mockRejectedValueOnce(new Error('transient read'))
    view.props.initialAugmentId = '1404'
    view.props.focusSeq = 1
    const pending = await view.flush()
    expect(catalogRows(pending)).toHaveLength(3)
    expect(treeText(pending)).toContain('读取失败')
    clickText(pending, '重新加载')
    const recovered = await view.flush()
    expect(mocks.reverse).toHaveBeenLastCalledWith('1404')
    expect(treeText(findTreeElement(recovered, (node) => node.type === 'h1'))).toBe(
      augments['1404'].name
    )
    expect(treeText(recovered)).not.toContain('通用性极佳')
  })

  it('ignores stale asynchronous responses and degrades safely on rejection', async () => {
    const stale = deferred<AugmentReverseDetail>()
    const active = deferred<AugmentReverseDetail>()
    mocks.reverse.mockReturnValueOnce(stale.promise).mockReturnValueOnce(active.promise)
    const view = mount('1048')
    view.render()
    selectCard(view.render(), '1097')
    view.render()
    active.resolve(detail('1097'))
    await view.flush()
    const heading = () => treeText(findTreeElement(view.render(), (node) => node.type === 'h1'))
    expect(heading()).toBe(augments['1097'].name)
    stale.resolve(detail('1048'))
    await view.flush()
    expect(heading()).toBe(augments['1097'].name)
    mocks.reverse.mockRejectedValueOnce(new Error('offline'))
    selectCard(view.render(), '1404')
    expect(treeText(await view.flush())).toContain('点击左侧任意海克斯')
    expect(treeText(view.render())).not.toContain('综合排名 Top 10')
  })
})
