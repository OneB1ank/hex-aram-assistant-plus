import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { MayhemPackageStatus, MayhemSource } from '@shared/mayhem'
import type { SeedBundle } from '@shared/types'
import { MayhemPack } from './mayhemPack'

// Only audited local snapshots. The public application contains no third-party archive or download URL.
export const reviewedEdition = {
  patch: '16.24',
  label: '16.24 · 12/24 · ResG 12/22',
  bytes: 57320970,
  heroes: 173,
  sha256: '85974fe7d54dbdc313dcfe8f3581b425fa52e66d58fa8a3a9c96a094b78c64e7',
  kitDate: '2026-12-20',
  trioDate: '2026-12-24',
  resgDate: '2026-12-22'
}

export function newerEdition(current: MayhemSource | undefined, next = reviewedEdition) {
  if (!current || current.patch !== next.patch) return true
  const dates = ['kitDate', 'trioDate', 'resgDate'] as const
  return (
    dates.every((key) => next[key] >= (current[key] ?? '')) &&
    dates.some((key) => next[key] > (current[key] ?? ''))
  )
}

export function localMayhemFile(
  cache: string,
  paths: Pick<typeof import('node:path'), 'dirname' | 'join'> = { dirname, join }
) {
  return paths.join(paths.dirname(cache), 'mayhem-local.hbm')
}

export class MayhemUpdates {
  private local?: MayhemPack
  private damaged = false

  constructor(
    private readonly file: string,
    private readonly bundled?: MayhemPack,
    private readonly edition = reviewedEdition
  ) {}

  private async verified(file: string, signal?: AbortSignal) {
    const info = await stat(file)
    if (!info.isFile() || info.size !== this.edition.bytes) return
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file, { signal, end: info.size - 1 }))
      hash.update(chunk)
    if (hash.digest('hex') !== this.edition.sha256) return
    const pack = await MayhemPack.open(file)
    if (
      pack?.info().heroes === this.edition.heroes &&
      pack.info().version.patch === this.edition.patch
    )
      return pack
  }

  async load() {
    try {
      this.local = await this.verified(this.file)
      this.damaged = !this.local
    } catch (error) {
      this.damaged = (error as NodeJS.ErrnoException).code !== 'ENOENT'
    }
  }

  active(base: SeedBundle) {
    const bundled = this.bundled?.compatible(base) ? this.bundled : undefined
    if (this.local?.compatible(base) && newerEdition(bundled?.info().version, this.edition))
      return this.local
    return bundled
  }

  status(base: SeedBundle): MayhemPackageStatus {
    const pack = this.active(base)
    const info = pack?.info()
    const compatible =
      base.meta.patch === this.edition.patch &&
      base.meta.mode === 'normal' &&
      (base.meta.activeBand ?? 'all') === 'all'
    const available = compatible && pack !== this.local && newerEdition(info?.version, this.edition)
    return {
      active: pack ? (pack === this.local ? 'local' : 'bundled') : 'none',
      canRestore: !!this.local || this.damaged,
      version: info?.version,
      heroes: info?.heroes ?? 0,
      latest: compatible ? this.edition.label : undefined,
      available: compatible && (!pack || available),
      message: this.damaged
        ? '本地扩展包校验失败，已回退。'
        : !compatible
          ? '当前版本或分段没有可导入的已核验扩展。'
          : !pack
            ? '仅使用基础数据，可导入已核验的扩展包。'
            : available
              ? '有更新的已核验扩展包可导入。'
              : '已启用扩展，未发现更新的已核验版本。'
    }
  }

  async install(source: string, base: SeedBundle, signal: AbortSignal) {
    if (!this.status(base).available) throw new Error('扩展版本不兼容或已经是最新版本')
    const input = await stat(source)
    if (!input.isFile() || input.size !== this.edition.bytes)
      throw new Error('文件大小与已核验版本不符')
    const staging = this.file + '.' + randomUUID() + '.tmp'
    try {
      signal.throwIfAborted()
      await copyFile(source, staging)
      const pack = await this.verified(staging, signal)
      if (!pack?.compatible(base)) throw new Error('扩展包版本或 SHA-256 校验失败')
      signal.throwIfAborted()
      await this.local?.close()
      await rename(staging, this.file)
      this.local = await MayhemPack.open(this.file)
      this.damaged = !this.local
      if (!this.local) throw new Error('扩展包无法读取')
    } finally {
      await rm(staging, { force: true })
    }
  }

  async restore() {
    await this.local?.close()
    await rm(this.file, { force: true })
    this.local = undefined
    this.damaged = false
  }
}
