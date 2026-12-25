import { afterEach, describe, it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { PersonalHistory } from '../src/main/data/personalHistory'
import { extractPersonalMatch, localAccount, parseDatabase } from '../src/main/data/personalMatch'
import { summarizePersonalGames } from '../src/shared/personalHistory'

const user = { puuid: 'private-player-id', summonerId: 987654 }
const account = localAccount(user)!
const creds = { port: '1234', token: 'never-on-disk' }
const fixture = (gameId = 123456789) => ({
  gameId,
  gameMode: 'KIWI',
  gameVersion: '16.24.123.1',
  gameCreation: Date.UTC(2025, 10, 5) + gameId,
  gameDuration: 1550,
  mapId: 12,
  queueId: 2400,
  participantIdentities: [
    { participantId: 1, player: { puuid: 'other-player-id' } },
    { participantId: 2, player: user }
  ],
  participants: [
    { participantId: 1, championId: 222, stats: { win: false, item0: 3001 } },
    {
      participantId: 2,
      championId: 1,
      stats: {
        win: true,
        item0: 3089,
        item1: 3020,
        playerAugment1: 1002,
        playerAugment2: 1004,
        playerAugment3: 1001
      }
    }
  ]
})
const dirs: string[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const folder of dirs.splice(0)) await rm(folder, { recursive: true, force: true })
})

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'personal-history-'))
  dirs.push(dir)
  const path = () => join(dir, 'history.json')
  const data = { current: user, game: fixture(), blocked: false }
  const read = vi.fn(async (_creds: unknown, url: string): Promise<unknown> => {
    if (url === '/lol-summoner/v1/current-summoner') return data.current
    if (url.includes('current-summoner/matches'))
      return {
        games: {
          games: [
            { gameId: data.game.gameId, queueId: 2400 },
            data.game,
            { gameId: 2, queueId: 450 }
          ]
        }
      }
    return data.game
  })
  const log = vi.fn()
  const open = async () => {
    const db = new PersonalHistory({
      path,
      read,
      blocked: () => data.blocked,
      log,
      heroName: (id) => '英雄' + id,
      save: async (f, val) => writeFile(f, JSON.stringify(val))
    })
    await db.init()
    db.onPhase('Lobby', creds)
    return db
  }
  return { db: await open(), data, open, read, path, log }
}
describe('personal history', () => {
  it('only accepts settled Mayhem games with one matching participant', () => {
    const game = fixture()
    const get = (value: unknown) => extractPersonalMatch(value, String(game.gameId), account)
    expect(get(game)).toMatchObject({
      heroId: '1',
      win: true,
      patch: '16.24',
      items: ['3089', '3020'],
      augments: ['1002', '1004', '1001']
    })
    for (const extra of [
      { queueId: 450 },
      { mapId: 11 },
      { gameMode: 'ARAM' },
      { gameId: 999 },
      { gameDuration: 210 },
      { participantIdentities: [] },
      { participantIdentities: [...game.participantIdentities, game.participantIdentities[1]] },
      {
        participantIdentities: [{ participantId: 2, player: { ...user, puuid: 'wrong-player-id' } }]
      },
      { participants: [{ participantId: 2, championId: 1, stats: {} }] }
    ])
      expect(get({ ...game, ...extra })).toBeNull()
    expect(
      get({
        ...game,
        participantIdentities: [{ participantId: 2, player: { summonerId: user.summonerId } }]
      })
    ).toMatchObject({ heroId: '1' })
  })
  it('keeps a local, deduplicated record between sessions and honors pause, blocked phases and clear', async () => {
    const { db, open, path, read, data } = await setup()
    expect(await db.request('view')).toMatchObject({ enabled: false, games: [] })
    await db.request('sync')
    expect(read).not.toHaveBeenCalled()
    await db.request('enable')
    expect((await db.request('sync')).games).toHaveLength(1)
    const file = await readFile(path(), 'utf8')
    for (const secret of [
      user.puuid,
      'other-player-id',
      creds.token,
      String(user.summonerId),
      '"gameId"',
      '"participantId"'
    ])
      expect(file).not.toContain(secret)
    const restored = await open()
    const saved = await restored.request('view')
    expect(saved.enabled).toBe(true)
    expect(saved.games[0]).not.toHaveProperty('key')
    expect(saved.heroNames).toEqual({ '1': '英雄1' })
    read.mockClear()
    data.blocked = true
    await restored.request('sync')
    expect(read).not.toHaveBeenCalled()
    data.blocked = false
    data.current = { ...user, puuid: 'different-account' }
    expect((await restored.request('sync')).message).toContain('账号不同')
    await restored.request('pause')
    expect((await restored.request('view')).games).toHaveLength(1)
    await restored.request('clear')
    expect(await (await open()).request('view')).toMatchObject({ enabled: false, games: [] })
  })
  it('automatically follows a match end and cancels pending work on clear', async () => {
    const { db, read, data } = await setup()
    await db.request('enable')
    data.game = fixture(123456790)
    vi.useFakeTimers()
    db.onPhase('InProgress', creds)
    db.onPhase('EndOfGame', creds)
    await vi.advanceTimersByTimeAsync(6100)
    expect((await db.request('view')).games).toHaveLength(2)
    read.mockClear()
    db.onPhase('InProgress', creds)
    db.onPhase('Lobby', creds)
    await db.request('clear')
    await vi.advanceTimersByTimeAsync(31000)
    expect(read).not.toHaveBeenCalled()
    expect((await db.request('view')).games).toHaveLength(0)
    db.stop()
  })
  it('does not overwrite a broken history file', async () => {
    const { path, open, log } = await setup()
    await writeFile(path(), 'not-json')
    const view = await (await open()).request('enable')
    expect(view.message).toContain('暂停写入')
    expect(log).toHaveBeenCalledOnce()
    expect(await readFile(path(), 'utf8')).toBe('not-json')
    expect(() => parseDatabase({ enabled: true, owner: null, games: [] })).toThrow()
  })
  it('counts unordered pairs and each item once per game', () => {
    const row = extractPersonalMatch(fixture(), '123456789', account)!
    const result = summarizePersonalGames([
      row,
      { ...row, win: false, items: ['3089', '3089'], augments: ['1004', '1002'] }
    ])
    expect(result).toMatchObject({ wins: 1, games: 2 })
    expect(result.pairs).toHaveLength(3)
    expect(result.pairs[0]).toEqual({ ids: ['1002', '1004'], wins: 1, games: 2 })
    expect(result.equipment[0]).toEqual({ ids: ['3089'], wins: 1, games: 2 })
  })
})
