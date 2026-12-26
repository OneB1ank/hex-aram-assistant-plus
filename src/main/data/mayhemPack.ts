import { createHash } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import type { CombatObservation, MayhemSource, PurchaseCatalog } from '@shared/mayhem'
import type { SeedBundle } from '@shared/types'
import { validChunk, validCombat, validPurchases } from './mayhemSchema'

const unzip = promisify(gunzip)
const MAX_BLOCK = 256 * 1024
const MAX_HEROES = 4
const IDLE_MS = 5000

type HeroViews = Map<string, Promise<SeedBundle>>
type Reader = { handle: Promise<FileHandle>; pending: Set<Promise<Buffer>>; idle?: NodeJS.Timeout }

type Pointer = [offset: number, size: number, sha256: string]
type Entry = [...Pointer, profile: CombatObservation]
type Header = MayhemSource & { heroes: Record<string, Entry>; catalogs?: Record<string, Pointer> }

function validPointer(value: unknown, length: number): value is Pointer | Entry {
  if (!Array.isArray(value)) return false
  const [offset, size, digest] = value
  return (
    Number.isSafeInteger(offset) &&
    offset >= 0 &&
    Number.isSafeInteger(size) &&
    size > 0 &&
    size <= MAX_BLOCK &&
    offset + size <= length &&
    typeof digest === 'string' &&
    /^[a-f0-9]{64}$/.test(digest)
  )
}

export function mayhemLocation(
  seed: string,
  platform: Pick<typeof path, 'join' | 'dirname'> = path
) {
  return platform.join(platform.dirname(seed), 'mayhem.hbm')
}

function index(value: Header, length: number): Header | undefined {
  if (
    !/^\d{2}\.\d{1,2}$/.test(value.patch) ||
    value.mode !== 'normal' ||
    !Number.isSafeInteger(value.seq) ||
    value.seq < 0 ||
    !Number.isSafeInteger(value.kitMatches) ||
    value.kitMatches <= 0 ||
    ![value.kitDate, value.trioDate].every(
      (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    ) ||
    (value.resgDate !== undefined &&
      (typeof value.resgDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.resgDate))) ||
    typeof value.trioVersion !== 'string' ||
    !value.trioVersion.startsWith(value.patch + '.') ||
    !/^\d+\.\d+\.\d+$/.test(value.trioVersion)
  )
    return
  if (!value.heroes || typeof value.heroes !== 'object' || Array.isArray(value.heroes)) return
  const entries = Object.entries(value.heroes)
  if (entries.length < 1 || entries.length > 1024) return
  for (const [id, entry] of entries) {
    if (!/^[1-9]\d{0,4}$/.test(id) || !Array.isArray(entry)) return
    if (!validPointer(entry, length) || !validCombat(entry[3])) return
  }
  return value
}

async function readAt(file: FileHandle, offset: number, size: number): Promise<Buffer> {
  const data = Buffer.allocUnsafe(size)
  let done = 0
  while (done < size) {
    const result = await file.read(data, done, size - done, offset + done)
    if (!result.bytesRead) throw new Error('Truncated Mayhem data')
    done += result.bytesRead
  }
  return data
}

/** Only the small directory stays resident. I/O and decompression never block the game loop. */
export class MayhemPack {
  private readonly views = new WeakMap<SeedBundle, SeedBundle>()
  private readonly recent = new WeakMap<SeedBundle, HeroViews>()
  private browsing?: WeakRef<HeroViews>
  private readonly source: MayhemSource
  private reader?: Reader
  private catalog?: { heroId: string; lookup: Promise<unknown> }

  private constructor(
    private filename: string,
    private start: number,
    private header: Header,
    private length: number
  ) {
    const { patch, mode, seq, kitDate, kitMatches, trioDate, trioVersion } = header
    this.source = {
      patch,
      mode,
      seq,
      kitDate,
      kitMatches,
      trioDate,
      trioVersion,
      resgDate: header.resgDate
    }
  }

  info() {
    return { version: { ...this.source }, heroes: Object.keys(this.header.heroes).length }
  }

  static async open(filename: string): Promise<MayhemPack | undefined> {
    try {
      const file = await open(filename, 'r')
      try {
        const prefix = await readAt(file, 0, 8)
        const size = prefix.readUInt32LE(4)
        if (prefix.toString('ascii', 0, 4) !== 'HBM1' || !size || size > MAX_BLOCK) return
        const bytes = await readAt(file, 8, size)
        const length = (await file.stat()).size - size - 8
        const header = index(JSON.parse(bytes.toString('utf8')), length)
        if (header) return new MayhemPack(filename, size + 8, header, length)
      } finally {
        await file.close()
      }
    } catch {
      // Optional, offline-only file. The regular guide remains available on missing or malformed data.
    }
  }

  compatible({ meta }: SeedBundle): boolean {
    return (
      meta.patch === this.source.patch &&
      meta.mode === this.source.mode &&
      (meta.activeBand ?? 'all') === 'all'
    )
  }

  withProfiles(base: SeedBundle): SeedBundle {
    if (!this.compatible(base)) return base
    const existing = this.views.get(base)
    if (existing) return existing
    const profiles = { ...base.heroCombatProfiles }
    for (const [id, [, , , combat]] of Object.entries(this.header.heroes)) {
      const old = profiles[id]
      if (!old || !base.heroes[id]) continue
      if (old.damageShareSource === 'observed') {
        if (!old.observedCombat) profiles[id] = { ...old, observedCombat: combat }
        continue
      }
      const [, physical, magic] = combat
      profiles[id] = {
        ...old,
        magicDamageShare: magic / (magic + physical),
        damageShareSource: 'observed',
        observedCombat: combat
      }
    }
    const view = { ...base, heroCombatProfiles: profiles }
    this.views.set(base, view)
    this.views.set(view, view)
    return view
  }

  async forHero(base: SeedBundle, heroId: string): Promise<SeedBundle> {
    if (
      !this.compatible(base) ||
      !Object.hasOwn(base.heroes, heroId) ||
      !Object.hasOwn(this.header.heroes, heroId)
    )
      return base
    let byId = this.recent.get(base)
    if (!byId) {
      byId = new Map()
      this.recent.set(base, byId)
    }
    const current = byId.get(heroId)
    if (current && byId.size === 1) return current
    if (current) byId.delete(heroId)
    else this.browsing = new WeakRef(byId)
    // Do not pin a network/share read failure in the four-hero LRU.
    const request: Promise<SeedBundle> =
      current ??
      this.read(base, heroId)
        .catch(() => base)
        .then((result) => {
          if (result === base && byId.get(heroId) === request) byId.delete(heroId)
          return result
        })
    byId.set(heroId, request)
    if (byId.size > MAX_HEROES) byId.delete(byId.keys().next().value!)
    return request
  }

  /** Coalesce bursts of champion changes. Explicit offsets work for concurrent reads. */
  private async block(offset: number, size: number): Promise<Buffer> {
    const reader: Reader = (this.reader ??= {
      handle: open(this.filename, 'r'),
      pending: new Set()
    })
    clearTimeout(reader.idle)
    const request = reader.handle.then((file) => readAt(file, offset, size))
    reader.pending.add(request)
    try {
      return await request
    } catch (error) {
      if (this.reader === reader) await this.close()
      throw error
    } finally {
      reader.pending.delete(request)
      if (this.reader === reader && !reader.pending.size) {
        reader.idle = setTimeout(() => {
          // Compare up to four heroes while browsing. In a match keep only the most recent
          // one. Reuse the reader timer and never keep a superseded dataset alive.
          const views = this.browsing?.deref()
          if (views) while (views.size > 1) views.delete(views.keys().next().value!)
          this.browsing = undefined
          this.catalog = undefined
          void this.close()
        }, IDLE_MS)
        reader.idle.unref()
      }
    }
  }

  async close(): Promise<void> {
    const reader = this.reader
    if (!reader) return
    this.reader = undefined
    clearTimeout(reader.idle)
    await Promise.allSettled(reader.pending)
    await reader.handle.then((file) => file.close()).catch(() => undefined)
  }

  /** The overview and live engine never inflate the detailed purchase pages. */
  async purchases(
    base: SeedBundle,
    heroId: string,
    augmentId: string | null
  ): Promise<PurchaseCatalog | null> {
    if (
      !this.compatible(base) ||
      typeof heroId !== 'string' ||
      !Object.hasOwn(base.heroes, heroId) ||
      !Object.hasOwn(this.header.heroes, heroId)
    )
      return null
    if (
      augmentId !== null &&
      (typeof augmentId !== 'string' ||
        !Object.hasOwn(base.augments, augmentId) ||
        base.excludedAugmentIds?.includes(augmentId))
    )
      return null
    const directory = this.header.catalogs?.[heroId]
    if (!directory) return null
    try {
      let cached = this.catalog
      if (cached?.heroId !== heroId) {
        cached = { heroId, lookup: this.record(directory) }
        this.catalog = cached
      }
      const pageMap = await cached.lookup
      const key = augmentId ?? 'general'
      if (
        !pageMap ||
        typeof pageMap !== 'object' ||
        Array.isArray(pageMap) ||
        !Object.hasOwn(pageMap, key)
      )
        return null
      const value = await this.record((pageMap as Record<string, unknown>)[key])
      return validPurchases(value, heroId, augmentId, base) ? value : null
    } catch {
      // A malformed page, or a disappearing optional file, cannot block live advice.
      if (this.catalog?.heroId === heroId) this.catalog = undefined
      return null
    }
  }

  private async record(address: unknown): Promise<unknown> {
    if (!validPointer(address, this.length)) throw new Error('Invalid Mayhem index')
    const [offset, size, digest] = address
    const block = await this.block(this.start + offset, size)
    if (createHash('sha256').update(block).digest('hex') !== digest)
      throw new Error('Damaged Mayhem record')
    const raw = await unzip(block, { maxOutputLength: 1024 * 1024 })
    return JSON.parse(raw.toString('utf8'))
  }

  private async read(base: SeedBundle, heroId: string): Promise<SeedBundle> {
    const entry = this.header.heroes[heroId]
    const combat = entry[3]
    const chunk = await this.record(entry)
    if (!validChunk(chunk, heroId, base)) return base
    return {
      ...base,
      mayhem: {
        ...chunk,
        combat,
        source: this.source,
        bands: base.meta.seq === this.source.seq ? chunk.bands : []
      }
    }
  }
}
