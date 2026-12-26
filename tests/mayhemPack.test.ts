import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSeedBundle } from './helpers/regressionFixtures'
import { validChunk, validPurchases } from '../src/main/data/mayhemSchema'
import { MayhemPack, mayhemLocation } from '../src/main/data/mayhemPack'
import {
  MayhemUpdates,
  localMayhemFile,
  newerEdition,
  reviewedEdition
} from '../src/main/data/mayhemUpdates'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { withGuideSamples } from '../src/main/data/guideSamples'

const seed = readSeedBundle()
const empty = { routes: [], slots: [[], [], [], [], [], []] }
const sample = {
  heroId: '22',
  pairs: [[['1373', '2087'], 53036, 0.6425]],
  trios: [[['1373', '2018', '2087'], 223, 0.8744]],
  trioSingles: [],
  overall: [['2087', 384962, 0.5571]],
  stages: { 1: [['2087', 98654, 0.564]], 2: [], 3: [], 4: [] },
  skills: [['Q>W>E', 1082778, 0.4623, 0.1577]],
  bands: [['1373', 34001, 67213, 0.031, -0.023]],
  builds: { 1373: { ...empty, routes: [['ap', ['4005', '3118', '4628'], 119416, 0.4147]] } },
  general: empty
}
const dirs: string[] = []
const packs: MayhemPack[] = []
async function openPack(filename: string) {
  const pack = await MayhemPack.open(filename)
  if (pack) packs.push(pack)
  return pack
}
afterEach(async () => {
  await Promise.all(packs.splice(0).map((pack) => pack.close()))
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})
const catalog = {
  heroId: '22',
  augmentId: '1373',
  all: [['4005', 456000, 0.4142]],
  slots: [[['4005', 292100, 0.4265]], [], [], [], [], []],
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
async function dataFile(
  data: unknown = sample,
  badHash = false,
  extra?: unknown,
  badPage = false,
  secondHero = false
) {
  const dir = await mkdtemp(join(tmpdir(), 'hb-mayhem-'))
  dirs.push(dir)
  const filename = join(dir, 'mayhem.hbm')
  const body = gzipSync(JSON.stringify(data))
  const digest = badHash ? '0'.repeat(64) : createHash('sha256').update(body).digest('hex')
  const page = gzipSync(JSON.stringify(extra ?? {}))
  const pageHash = badPage ? '0'.repeat(64) : createHash('sha256').update(page).digest('hex')
  const lookup = gzipSync(JSON.stringify({ 1373: [body.length, page.length, pageHash] }))
  const lookupHash = createHash('sha256').update(lookup).digest('hex')
  const catalogs = extra
    ? { 22: [body.length + page.length, lookup.length, lookupHash] }
    : undefined
  const second = gzipSync(JSON.stringify({ ...sample, heroId: '157' }))
  const secondHash = createHash('sha256').update(second).digest('hex')
  const directory = Buffer.from(
    JSON.stringify({
      catalogs,
      patch: seed.meta.patch,
      mode: 'normal',
      seq: seed.meta.seq,
      kitDate: '2026-12-20',
      kitMatches: 49582740,
      trioVersion: seed.meta.patch + '.5',
      trioDate: '2026-12-24',
      heroes: {
        22: [0, body.length, digest, [7253645, 12679, 13218, 1270, 114, 0, 61.2]],
        157: secondHero
          ? [
              body.length + (extra ? page.length + lookup.length : 0),
              second.length,
              secondHash,
              [9000, 25000, 1000, 500, 0, 0, 11.5]
            ]
          : undefined
      }
    })
  )
  const prefix = Buffer.alloc(8)
  prefix.write('HBM1')
  prefix.writeUInt32LE(directory.length, 4)
  await writeFile(
    filename,
    Buffer.concat([
      prefix,
      directory,
      body,
      ...(extra ? [page, lookup] : []),
      ...(secondHero ? [second] : [])
    ])
  )
  return filename
}

describe('Mayhem data pack', () => {
  it('isolates extension data on Windows and rejects a rollback from any newer source', () => {
    const folder = win32.join('D:\\', 'Plus', '本地数据')
    expect(localMayhemFile(win32.join(folder, 'base.json'), win32)).toBe(
      win32.join(folder, 'mayhem-local.hbm')
    )
    const source = {
      ...reviewedEdition,
      seq: 29,
      mode: 'normal',
      kitMatches: 49582740,
      trioVersion: '16.24.5'
    }
    expect(newerEdition(source)).toBe(false)
    expect(newerEdition({ ...source, resgDate: undefined })).toBe(true)
    expect(newerEdition({ ...source, kitDate: '2026-12-25', resgDate: undefined })).toBe(false)
  })
  it('verifies before activation, rejects tampering and falls back after local damage', async () => {
    const file = await dataFile()
    const target = localMayhemFile(file)
    const bytes = await readFile(file)
    const digest = createHash('sha256').update(bytes).digest('hex')
    const edition = {
      ...reviewedEdition,
      patch: seed.meta.patch,
      bytes: bytes.length,
      heroes: 1,
      sha256: digest
    }
    const updates = new MayhemUpdates(target, undefined, edition)
    expect(updates.status(seed)).toMatchObject({ active: 'none', available: true })
    const signal = new AbortController().signal
    await expect(updates.install(file, seed, AbortSignal.abort())).rejects.toThrow()
    await updates.install(file, seed, signal)
    expect(updates.status(seed)).toMatchObject({ active: 'local', available: false, heroes: 1 })
    await expect(updates.install(file, seed, signal)).rejects.toThrow()
    const reload = new MayhemUpdates(target, undefined, edition)
    await reload.load()
    expect(reload.status(seed).active).toBe('local')
    expect(reload.status({ ...seed, meta: { ...seed.meta, patch: '99.1' } }).active).toBe('none')
    bytes[bytes.length - 1] ^= 1
    await writeFile(target, bytes)
    const fallback = new MayhemUpdates(target, await openPack(file), edition)
    await fallback.load()
    expect(fallback.status(seed)).toMatchObject({ active: 'bundled', canRestore: true })
    await fallback.restore()
    expect(fallback.status(seed).canRestore).toBe(false)
    await writeFile(file, bytes)
    await expect(fallback.install(file, seed, signal)).rejects.toThrow('SHA-256')
    expect(fallback.status(seed).active).toBe('bundled')
    await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('allows three or four distinct stances for Udyr only', () => {
    const valid = (heroId: string, order: string) =>
      validChunk({ ...sample, heroId, skills: [[order, 321154, 0.52, 0.1452]] }, heroId, seed)
    expect(valid('77', 'R>W>E>Q')).toBe(true)
    expect(valid('77', 'R>W>E')).toBe(true)
    expect(valid('77', 'Q>W>E')).toBe(true)
    expect(valid('77', 'R>W>W>Q')).toBe(false)
    expect(valid('77', 'R>W>E>Q>W')).toBe(false)
    expect(valid('22', 'R>W>E')).toBe(false)
    expect(valid('22', 'Q>W>E>R')).toBe(false)
  })
  it('keeps both general populations separate from single-card records and validates each', () => {
    const unfiltered = {
      all: [['3118', 199, 0.4312]],
      slots: catalog.slots,
      routes: catalog.routes
    }
    const general = { ...catalog, augmentId: null, unfiltered }
    expect(validPurchases(general, '22', null, seed)).toBe(true)
    expect(validPurchases({ ...catalog, unfiltered }, '22', '1373', seed)).toBe(false)
    for (const change of [
      { all: [['404040', 10000, 0.1]] },
      { slots: [] },
      { routes: [['ap', ['4005', '3118', '4628'], 9999, 1.51, {}]] }
    ]) {
      expect(
        validPurchases({ ...general, unfiltered: { ...unfiltered, ...change } }, '22', null, seed)
      ).toBe(false)
    }
  })
  it('keeps equipment-only choices and validates shoe samples against their exact triple', async () => {
    const boots = { '4005-3118-4628': ['3158', 31033, 0.3974] }
    const input = {
      ...sample,
      general: sample.builds[1373],
      builds: { ...sample.builds, 2087: empty },
      routeBoots: boots
    }
    const pack = (await openPack(await dataFile(input)))!
    const hero = await pack.forHero(seed, '22')
    const guide = withGuideSamples(buildHeroDetailGuide(hero, '22'), seed, hero.mayhem)!
    expect(guide.mayhem?.byAugment['2087']).toEqual([])
    expect(guide.mayhem?.routeBoots).toEqual(boots)
    for (const routeBoots of [
      { '4628-3118-4005': boots['4005-3118-4628'] },
      { '4005-3118-4628': ['4005', 31033, 0.3974] },
      { '4005-3118-4628': ['3158', 119417, 0.3974] },
      { '4005-3118-4628': ['3158', 31033, 1.15] }
    ]) {
      const other = (await openPack(await dataFile({ ...input, routeBoots })))!
      expect((await other.forHero(seed, '22')).mayhem).toBeUndefined()
    }
  })
  it('resolves a path next to the seed, also on UNC volumes', () => {
    const source = String.raw`\\server\games\resources\seed-data\seed-bundle.json`
    expect(mayhemLocation(source, win32)).toBe(win32.join(win32.dirname(source), 'mayhem.hbm'))
  })
  it('only enriches the requested hero and returns a small workspace projection', async () => {
    const pack = await openPack(await dataFile())
    expect(pack).toBeDefined()
    const base = pack!.withProfiles(seed)
    expect(base.heroCombatProfiles?.['22'].magicDamageShare).toBeCloseTo(13218 / (12679 + 13218))
    expect(seed.heroCombatProfiles?.['22'].damageShareSource).toBe('role-prior')
    expect(pack!.withProfiles(seed)).toBe(base)
    const [hero, again] = await Promise.all([pack!.forHero(base, '22'), pack!.forHero(base, '22')])
    expect(hero).toBe(again)
    expect(hero.mayhem?.pairs).toEqual(sample.pairs)
    expect(hero.mayhem?.builds['1373'].routes).toEqual(sample.builds[1373].routes)
    expect(base.mayhem).toBeUndefined()
    expect(await pack!.forHero(base, '157')).toBe(base)
    const cached = buildHeroDetailGuide(hero, '22')
    expect(cached?.mayhem).toBeUndefined()
    const guide = withGuideSamples(cached, seed, hero.mayhem)
    expect(guide?.mayhem?.trios).toEqual(sample.trios)
    expect(guide?.mayhem).not.toHaveProperty('builds')
    expect(guide?.mayhem?.byAugment['1373']).toEqual(sample.builds[1373].routes)
    expect(
      withGuideSamples(buildHeroDetailGuide(seed, '157'), seed, hero.mayhem)?.mayhem
    ).toBeUndefined()
  })
  it('falls back without crossing patches, modes, bands or band snapshots', async () => {
    const pack = (await openPack(await dataFile()))!
    for (const change of [
      { patch: '16.25' },
      { mode: 'mayhem-special' },
      { activeBand: 'high' as const }
    ]) {
      const other = { ...seed, meta: { ...seed.meta, ...change } }
      expect(pack.withProfiles(other)).toBe(other)
      expect(await pack.forHero(other, '22')).toBe(other)
    }
    const newer = { ...seed, meta: { ...seed.meta, seq: seed.meta.seq + 1 } }
    const hero = await pack.forHero(newer, '22')
    expect(hero.mayhem?.bands).toEqual([])
    expect(hero.mayhem?.stages[1]).toEqual(sample.stages[1])
  })
  it('retains the last revisited hero and drops older views when idle', async () => {
    const pack = (await openPack(await dataFile(sample, false, undefined, false, true)))!
    const base = pack.withProfiles(seed)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const first = await pack.forHero(base, '22')
      const second = await pack.forHero(base, '157')
      expect(second.mayhem?.heroId).toBe('157')
      expect(await pack.forHero(base, '22')).toBe(first)
      vi.advanceTimersByTime(6000)
      expect(await pack.forHero(base, '22')).toBe(first)
      const restored = await pack.forHero(base, '157')
      expect(restored).not.toBe(second)
      expect(restored.mayhem).toEqual(second.mayhem)
    } finally {
      await pack.close()
      vi.useRealTimers()
    }
  })
  it('recovers after a transient short read without retaining the unaugmented result', async () => {
    const file = await dataFile()
    const saved = await readFile(file)
    const pack = (await openPack(file))!
    await writeFile(file, saved.subarray(0, saved.length - 20))
    const first = await pack.forHero(seed, '22')
    expect(first).toBe(seed)
    await writeFile(file, saved)
    expect((await pack.forHero(seed, '22')).mayhem?.pairs).toEqual(sample.pairs)
    await pack.close()
    await pack.close()
    const again = pack.forHero({ ...seed }, '22')
    await pack.close()
    expect((await again).mayhem?.heroId).toBe('22')
    expect((await pack.forHero({ ...seed }, '22')).mayhem?.heroId).toBe('22')
  })
  it('reads only the requested purchase table and keeps unrelated data out of the hero view', async () => {
    const pack = (await openPack(await dataFile(sample, false, catalog)))!
    const base = pack.withProfiles(seed)
    const [view, table] = await Promise.all([
      pack.forHero(base, '22'),
      pack.purchases(base, '22', '1373')
    ])
    expect(table).toEqual(catalog)
    expect(view.mayhem).not.toHaveProperty('catalogs')
    expect(view.mayhem?.builds['1373'].slots[0]).toEqual([])
    for (const card of [null, '3176', '2087', '__proto__', 'constructor']) {
      expect(await pack.purchases(base, '22', card)).toBeNull()
    }
    expect(await pack.purchases(base, '157', '1373')).toBeNull()
    for (const change of [{ mode: 'other' }, { patch: '16.22' }, { activeBand: 'high' as const }]) {
      expect(
        await pack.purchases({ ...base, meta: { ...base.meta, ...change } }, '22', '1373')
      ).toBeNull()
    }
  })
  it('rejects a corrupted or inconsistent detail page without affecting live recommendations', async () => {
    for (const bad of [
      catalog,
      { ...catalog, heroId: '81' },
      { ...catalog, augmentId: null },
      { ...catalog, all: [['4005', 1100, 1.3]] },
      { ...catalog, slots: [[]] },
      {
        ...catalog,
        routes: [
          [
            'ap',
            ['4005', '3118', '4628'],
            1000,
            0.42,
            {
              starters: [[['4642'], 2000, 0.434]],
              boots: [],
              later: []
            }
          ]
        ]
      }
    ]) {
      const pack = (await openPack(await dataFile(sample, false, bad, bad === catalog)))!
      expect(await pack.purchases(seed, '22', '1373')).toBeNull()
      expect((await pack.forHero(seed, '22')).mayhem?.pairs).toEqual(sample.pairs)
    }
  })
  it('rejects damaged headers, chunks, mismatched heroes, invalid rates and excluded cards', async () => {
    const file = await dataFile()
    await writeFile(file, 'HBM1')
    expect(await openPack(file)).toBeUndefined()
    for (const [data, corrupt] of [
      [sample, true],
      [{ ...sample, heroId: '81' }, false],
      [{ ...sample, pairs: [[['2087', '1373'], 345, 1.05]] }, false],
      [{ ...sample, trios: [[['3176', '2087', '1373'], 255, 0.72]] }, false]
    ] as const) {
      const pack = await openPack(await dataFile(data, corrupt))
      expect((await pack!.forHero(seed, '22')).mayhem).toBeUndefined()
    }
  })
})
