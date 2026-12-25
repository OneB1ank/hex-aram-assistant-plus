import { createHash } from 'node:crypto'
import { cnRecord, cnId } from '@shared/cnStatsSchema'
import type { PersonalGame } from '@shared/personalHistory'

export type StoredGame = PersonalGame & { key: string }
export const fingerprint = (key: string): string =>
  createHash('sha256')
    .update('hexbuddy-local:' + key)
    .digest('hex')
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
export const numericId = (id: unknown): string | null => {
  if (typeof id === 'number' && !Number.isSafeInteger(id)) return null
  return (typeof id === 'string' || typeof id === 'number') && /^[1-9]\d{0,19}$/.test(String(id))
    ? String(id)
    : null
}
export function localAccount(raw: unknown) {
  if (!cnRecord(raw) || typeof raw.puuid !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(raw.puuid))
    return null
  return { puuid: raw.puuid, summonerId: numericId(raw.summonerId), owner: fingerprint(raw.puuid) }
}
type Account = NonNullable<ReturnType<typeof localAccount>>
const list = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 6 && value.every(cnId)

export function parseStoredGame(raw: unknown): StoredGame | null {
  if (
    !cnRecord(raw) ||
    !digest(raw.key) ||
    !cnId(raw.heroId) ||
    typeof raw.win !== 'boolean' ||
    typeof raw.playedAt !== 'number' ||
    !Number.isSafeInteger(raw.playedAt) ||
    raw.playedAt < 1_600_000_000_000 ||
    raw.playedAt > Date.now() + 86400000 ||
    typeof raw.patch !== 'string' ||
    !/^\d{2}\.\d{1,2}$/.test(raw.patch) ||
    !list(raw.augments) ||
    !list(raw.items)
  )
    return null
  const { key, heroId, win, playedAt, patch, augments, items } = raw
  return { key, heroId, win, playedAt, patch, augments, items }
}

export function extractPersonalMatch(
  raw: unknown,
  gameId: string,
  account: Account
): StoredGame | null {
  if (
    !cnRecord(raw) ||
    raw.queueId !== 2400 ||
    numericId(raw.gameId) !== gameId ||
    raw.gameMode !== 'KIWI' ||
    raw.mapId !== 12 ||
    typeof raw.gameVersion !== 'string' ||
    typeof raw.gameDuration !== 'number' ||
    !Number.isInteger(raw.gameDuration) ||
    raw.gameDuration < 300 ||
    raw.gameDuration > 7200 ||
    !Array.isArray(raw.participantIdentities) ||
    !Array.isArray(raw.participants)
  )
    return null
  const matches = raw.participantIdentities.filter(cnRecord).filter(({ player }) => {
    if (!cnRecord(player)) return false
    if (player.puuid) return player.puuid === account.puuid
    return account.summonerId !== null && numericId(player.summonerId) === account.summonerId
  })
  if (matches.length !== 1 || !numericId(matches[0].participantId)) return null
  const mine = raw.participants
    .filter(cnRecord)
    .filter((row) => row.participantId === matches[0].participantId)
  if (mine.length !== 1) return null
  const { stats, championId } = mine[0]
  if (
    !cnRecord(stats) ||
    stats.gameEndedInEarlySurrender === true ||
    typeof stats.win !== 'boolean'
  )
    return null
  const items: string[] = [],
    augments: string[] = []
  for (let i = 0; i < 6; i++) {
    const item = numericId(stats[`item${i}`])
    const augment = numericId(stats[`playerAugment${i + 1}`])
    if (cnId(item)) items.push(item)
    if (cnId(augment) && !augments.includes(augment)) augments.push(augment)
  }
  return parseStoredGame({
    key: fingerprint(gameId),
    heroId: numericId(championId),
    patch: /^(\d{2}\.\d{1,2})(?:\.|$)/.exec(raw.gameVersion)?.[1],
    playedAt: raw.gameCreation,
    win: stats.win,
    items,
    augments
  })
}

export interface PersonalDatabase {
  enabled: boolean
  owner: string | null
  games: StoredGame[]
}
export function parseDatabase(data: unknown): PersonalDatabase {
  if (
    !cnRecord(data) ||
    typeof data.enabled !== 'boolean' ||
    !Array.isArray(data.games) ||
    data.games.length > 1000 ||
    !(digest(data.owner) || (data.owner === null && data.games.length === 0 && !data.enabled))
  )
    throw new Error('invalid local history')
  const games = data.games.map(parseStoredGame)
  if (games.some((g) => !g) || new Set(games.map((g) => g?.key)).size !== games.length)
    throw new Error('bad history row')
  return { enabled: data.enabled, owner: data.owner, games: games as StoredGame[] }
}
