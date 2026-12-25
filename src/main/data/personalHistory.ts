import { readFile } from 'node:fs/promises'
import type { HistoryAction, HistoryView } from '@shared/personalHistory'
import { cnRecord } from '@shared/cnStatsSchema'
import type { LcuCredentials } from '../game/lcuCredentials'
import {
  extractPersonalMatch,
  fingerprint,
  localAccount,
  numericId,
  parseDatabase,
  type PersonalDatabase
} from './personalMatch'

interface Dependencies {
  path: () => string
  save: (path: string, value: object) => Promise<void>
  read: (credentials: LcuCredentials, path: string) => Promise<unknown>
  blocked: () => boolean
  heroName: (id: string) => string
  log: () => void
}

const safe = new Set(['None', 'Lobby', 'EndOfGame'])
const empty = (): PersonalDatabase => ({ owner: null, enabled: false, games: [] })
export class PersonalHistory {
  private db = empty()
  private phase = ''
  private credentials: LcuCredentials | null = null
  private needsScan = false
  private generation = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy: Promise<void> | null = null
  private error = false
  private message = ''
  constructor(private deps: Dependencies) {}

  async init(): Promise<void> {
    try {
      this.db = parseDatabase(JSON.parse(await readFile(this.deps.path(), 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.error = true
        this.message = '本地记录读取失败，已暂停写入。请先检查或备份文件。'
        this.deps.log()
      }
    }
  }

  onPhase(phase: string | null, credentials: LcuCredentials | null): void {
    if (
      credentials?.port !== this.credentials?.port ||
      credentials?.token !== this.credentials?.token ||
      !phase ||
      !safe.has(phase)
    )
      this.cancel()
    this.phase = phase ?? ''
    this.credentials = credentials
    if (!this.db.enabled) return
    if (['InProgress', 'Reconnect', 'WaitingForStats', 'PreEndOfGame'].includes(this.phase))
      this.needsScan = true
    if (this.needsScan && safe.has(this.phase) && credentials && !this.timer) this.schedule(0)
  }
  private schedule(attempt: number): void {
    this.timer = setTimeout(
      async () => {
        this.timer = null
        if (!this.needsScan || !this.db.enabled) return
        const generation = this.generation
        const before = this.db.games[0]?.key
        this.needsScan = false
        try {
          await this.request('sync', true)
        } catch {
          this.deps.log()
        }
        if (
          generation === this.generation &&
          this.db.enabled &&
          attempt === 0 &&
          this.db.games[0]?.key === before
        ) {
          this.needsScan = true
          this.schedule(1)
        }
      },
      attempt === 0 ? 6000 : 20000
    )
    this.timer.unref?.()
  }
  private cancel(): void {
    this.generation++
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
  stop(): void {
    this.cancel()
    this.needsScan = false
    this.credentials = null
  }

  private async persist(db: PersonalDatabase): Promise<void> {
    await this.deps.save(this.deps.path(), db)
    this.db = db
  }
  private async scan(enable: boolean, auto: boolean): Promise<void> {
    const creds = this.credentials
    const epoch = this.generation
    const active = () => epoch === this.generation && safe.has(this.phase) && !this.deps.blocked()
    if (!creds || !active()) {
      this.message = '请在登录客户端后回到大厅再同步'
      return
    }
    if (!enable && !this.db.enabled) {
      this.message = '已暂停记录'
      return
    }
    const account = localAccount(await this.deps.read(creds, '/lol-summoner/v1/current-summoner'))
    if (!active()) return
    if (!account) {
      this.message = '未能核实当前账号，已跳过'
      return
    }
    if (this.db.owner && this.db.owner !== account.owner) {
      this.message = '当前账号与本地战绩绑定账号不同，已跳过同步'
      return
    }
    if (enable && !this.db.enabled)
      await this.persist({ ...this.db, owner: account.owner, enabled: true })
    if (!active()) return
    const limit = auto ? 3 : 20
    const history = await this.deps.read(
      creds,
      `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=${limit}`
    )
    if (!active()) return
    if (!cnRecord(history) || !cnRecord(history.games) || !Array.isArray(history.games.games)) {
      this.message = '客户端暂未返回战绩，稍后可重试'
      return
    }
    const games = new Map(this.db.games.map((g) => [g.key, g]))
    let added = 0,
      skipped = 0,
      updated = 0
    for (const row of history.games.games.slice(0, limit)) {
      if (!cnRecord(row) || row.queueId !== 2400) continue
      const id = numericId(row.gameId)
      if (!id) continue
      const existing = games.get(fingerprint(id))
      if (existing && (auto || (existing.augments.length && existing.items.length))) continue
      let game = extractPersonalMatch(row, id, account)
      if (!game || !game.augments.length || !game.items.length) {
        if (!active()) return
        const detail = await this.deps.read(creds, `/lol-match-history/v1/games/${id}`)
        if (!active()) return
        game = extractPersonalMatch(detail, id, account) ?? game
      }
      if (!game) {
        skipped++
        continue
      }
      if (existing) {
        if (
          existing.heroId !== game.heroId ||
          existing.win !== game.win ||
          existing.playedAt !== game.playedAt
        )
          continue
        if (
          existing.augments.length >= game.augments.length &&
          existing.items.length >= game.items.length
        )
          continue
        if (existing.augments.length > game.augments.length) game.augments = existing.augments
        if (existing.items.length > game.items.length) game.items = existing.items
        updated++
      } else added++
      games.set(game.key, game)
    }
    if (!active()) return
    if (added || updated)
      await this.persist({
        ...this.db,
        games: [...games.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, 1000)
      })
    this.message =
      `本次新增 ${added} 局` +
      (updated ? `，补全 ${updated} 局` : '') +
      (skipped ? `，另有 ${skipped} 局信息不全或未达 5 分钟` : '')
  }

  private async run(action: HistoryAction, auto = false): Promise<void> {
    if (this.error && action !== 'clear') return
    if (action === 'clear' || action === 'pause') {
      this.cancel()
      this.needsScan = false
      await this.persist(action === 'clear' ? empty() : { ...this.db, enabled: false })
      this.error = false
      this.message = action === 'clear' ? '本地记录已清空，自动记录已关闭' : '已暂停，原有记录保留'
    } else if (action === 'enable' || action === 'sync') await this.scan(action === 'enable', auto)
  }

  async request(action: unknown, auto = false): Promise<HistoryView> {
    if (action === 'clear' || action === 'pause') this.cancel()
    while (this.busy) await this.busy
    if (action === 'clear' || action === 'pause' || action === 'enable' || action === 'sync') {
      this.busy = this.run(action, auto)
        .catch(() => {
          this.message = '战绩操作失败，请检查客户端和本地存储后重试'
          this.deps.log()
        })
        .finally(() => {
          this.busy = null
        })
      await this.busy
    }
    const heroNames: Record<string, string> = {}
    const games = this.db.games.map(({ heroId, patch, playedAt, items, augments, win }) => {
      heroNames[heroId] ??= this.deps.heroName(heroId)
      return { heroId, patch, playedAt, items, augments, win }
    })
    return { enabled: this.db.enabled, games, heroNames, message: this.message }
  }
}
