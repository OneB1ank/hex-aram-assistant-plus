import type {
  CombatObservation,
  MayhemChunk,
  PurchaseObservations,
  PurchaseCatalog
} from '@shared/mayhem'
import type { SeedBundle } from '@shared/types'

function table(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rate(value: unknown): boolean {
  return typeof value === 'number' && value >= 0 && value <= 1
}

function games(value: unknown, min = 100): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= 1e9
}

export function validCombat(value: unknown): value is CombatObservation {
  return (
    Array.isArray(value) &&
    value.length === 7 &&
    games(value[0], 1000) &&
    value.slice(1).every((n) => Number.isFinite(n) && n >= 0 && n <= 1e6) &&
    value[1] + value[2] > 0
  )
}

function rows(value: unknown, max: number, ok: (row: unknown[]) => boolean) {
  return (
    Array.isArray(value) && value.length <= max && value.every((r) => Array.isArray(r) && ok(r))
  )
}

export function validChunk(
  value: unknown,
  heroId: string,
  bundle: SeedBundle
): value is MayhemChunk {
  if (!table(value) || value.heroId !== heroId) return false
  const excluded = new Set(bundle.excludedAugmentIds)
  const card = (id: unknown) =>
    typeof id === 'string' && Object.hasOwn(bundle.augments, id) && !excluded.has(id)
  const item = (id: unknown) => typeof id === 'string' && Object.hasOwn(bundle.items, id)
  const singles = (data: unknown) =>
    rows(data, 1024, ([id, n, r]) => card(id) && games(n) && rate(r))
  const combos = (data: unknown, size: number, max = 128) =>
    rows(
      data,
      max,
      ([ids, n, r]) =>
        Array.isArray(ids) &&
        ids.length === size &&
        ids.every(card) &&
        new Set(ids).size === size &&
        games(n, size === 3 ? 151 : 100) &&
        rate(r)
    )
  const view = (data: unknown): data is PurchaseObservations =>
    table(data) &&
    rows(
      data.routes,
      12,
      ([style, ids, n, r]) =>
        typeof style === 'string' &&
        /^[a-z_]{1,32}$/.test(style) &&
        Array.isArray(ids) &&
        ids.length === 3 &&
        ids.every(item) &&
        new Set(ids).size === 3 &&
        games(n) &&
        rate(r)
    ) &&
    Array.isArray(data.slots) &&
    data.slots.length === 6 &&
    data.slots.every((s) => rows(s, 6, ([id, n, r]) => item(id) && games(n) && rate(r)))
  if (value.resg !== undefined) {
    const extra = value.resg
    if (
      !table(extra) ||
      extra.date !== '2026-12-22' ||
      bundle.meta.patch !== '16.24' ||
      !singles(extra.singles) ||
      !combos(extra.pairs, 2, 4096) ||
      !Array.isArray(extra.pairs) ||
      !table(extra.equipment)
    )
      return false
    const totals = new Map<string, number>()
    for (const [ids, total] of extra.pairs) {
      const key = ids.join('-')
      if (totals.has(key) || ids[0] >= ids[1]) return false
      totals.set(key, total)
    }
    for (const [key, samples] of Object.entries(extra.equipment)) {
      const total = totals.get(key)
      if (
        !total ||
        !rows(
          samples,
          5,
          ([items, n, wr]) =>
            Array.isArray(items) &&
            items.length === 3 &&
            items.every(item) &&
            new Set(items).size === 3 &&
            games(n) &&
            n <= total &&
            rate(wr)
        )
      )
        return false
    }
  }
  if (!view(value.general)) return false
  if (value.routeBoots !== undefined) {
    if (!table(value.routeBoots)) return false
    const sizes = new Map(value.general.routes.map(([, order, n]) => [order.join('-'), n]))
    for (const [order, sample] of Object.entries(value.routeBoots)) {
      const total = sizes.get(order)
      if (!total || !Array.isArray(sample) || sample.length !== 3) return false
      const [id, count, winRate] = sample
      if (
        !item(id) ||
        !bundle.items[id].types.includes('Boots') ||
        !games(count) ||
        count > total ||
        !rate(winRate)
      )
        return false
    }
  }
  // Udyr can also rank his fourth stance, including before any of Q, W and E.
  const skillPattern = heroId === '77' ? /^[QWER](?:>[QWER]){2,3}$/ : /^[QWE](?:>[QWE]){2}$/
  const validOrder = (order: unknown) => {
    if (typeof order !== 'string' || !skillPattern.test(order)) return false
    const spells = order.split('>')
    return new Set(spells).size === spells.length
  }
  const stages = value.stages
  return (
    table(stages) &&
    ['1', '2', '3', '4'].every((s) => singles(stages[s])) &&
    singles(value.overall) &&
    singles(value.trioSingles) &&
    combos(value.pairs, 2) &&
    combos(value.trios, 3) &&
    rows(
      value.skills,
      6,
      ([order, n, r, pick]) => validOrder(order) && games(n) && rate(r) && rate(pick)
    ) &&
    rows(
      value.bands,
      1024,
      ([id, a, b, x, y]) =>
        card(id) &&
        games(a, 3000) &&
        games(b, 3000) &&
        typeof x === 'number' &&
        Math.abs(x) <= 1 &&
        typeof y === 'number' &&
        Math.abs(y) <= 1
    ) &&
    table(value.builds) &&
    Object.entries(value.builds).every(([id, data]) => card(id) && view(data))
  )
}

export function validPurchases(
  value: unknown,
  heroId: string,
  augmentId: string | null,
  bundle: SeedBundle
): value is PurchaseCatalog {
  if (!table(value) || value.heroId !== heroId || value.augmentId !== augmentId) return false
  return (
    validRows(value, bundle) &&
    (value.unfiltered === undefined ||
      (augmentId === null && table(value.unfiltered) && validRows(value.unfiltered, bundle)))
  )
}

function validRows(value: Record<string, unknown>, bundle: SeedBundle): boolean {
  const item = (id: unknown): id is string =>
    typeof id === 'string' && Object.hasOwn(bundle.items, id)
  const validList = (data: unknown, limit = 512, total = 1e9, boots = false) =>
    rows(
      data,
      limit,
      ([id, n, r]) =>
        item(id) &&
        (!boots || bundle.items[id].types.includes('Boots')) &&
        games(n) &&
        n <= total &&
        rate(r)
    )
  return (
    validList(value.all) &&
    Array.isArray(value.slots) &&
    value.slots.length === 6 &&
    value.slots.every((slot) => validList(slot)) &&
    rows(value.routes, 512, ([style, ids, n, r, extra]) => {
      if (
        typeof style !== 'string' ||
        !/^[a-z_]{1,32}$/.test(style) ||
        !Array.isArray(ids) ||
        ids.length !== 3 ||
        !ids.every(item) ||
        new Set(ids).size !== 3 ||
        !games(n) ||
        !rate(r) ||
        !table(extra)
      )
        return false
      const count = n
      return (
        rows(
          extra.starters,
          3,
          ([kit, total, wr]) =>
            Array.isArray(kit) &&
            kit.length >= 1 &&
            kit.length <= 6 &&
            kit.every(item) &&
            games(total) &&
            total <= count &&
            rate(wr)
        ) &&
        validList(extra.boots, 3, count, true) &&
        validList(extra.later, 6, count)
      )
    })
  )
}
