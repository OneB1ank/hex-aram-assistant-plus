export interface PersonalGame {
  playedAt: number
  patch: string
  heroId: string
  win: boolean
  augments: string[]
  items: string[]
}
export interface HistoryView {
  enabled: boolean
  games: PersonalGame[]
  heroNames: Record<string, string>
  message: string
}
export type HistoryAction = 'view' | 'enable' | 'pause' | 'sync' | 'clear'
export interface PersonalStat {
  ids: string[]
  games: number
  wins: number
}

export function summarizePersonalGames(rows: PersonalGame[]) {
  const pairs = new Map<string, PersonalStat>()
  const equipment = new Map<string, PersonalStat>()
  const heroes = new Map<string, PersonalStat>()
  function count(table: Map<string, PersonalStat>, ids: string[], won: boolean) {
    const key = ids.join('+')
    const row = table.get(key) ?? { ids, games: 0, wins: 0 }
    row.games++
    if (won) row.wins++
    table.set(key, row)
  }
  let wins = 0
  for (const game of rows) {
    if (game.win) wins++
    count(heroes, [game.heroId], game.win)
    for (const id of new Set(game.items)) count(equipment, [id], game.win)
    const ids = [...new Set(game.augments)].sort()
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) count(pairs, [ids[i], ids[j]], game.win)
  }
  const sorted = (table: Map<string, PersonalStat>) =>
    [...table.values()].sort((a, b) => b.games - a.games || b.wins - a.wins)
  return {
    games: rows.length,
    wins,
    heroes: sorted(heroes),
    pairs: sorted(pairs),
    equipment: sorted(equipment)
  }
}
