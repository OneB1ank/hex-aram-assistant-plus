import type { EnemyPlayerLiveInfo, GameLiveState } from '@shared/types'

type Purchases = NonNullable<GameLiveState['enemyPurchases']>
interface Inventory {
  key: string
  items: string[]
  pending?: string
}

// Match by champion within the enemy team. Reordering slots or scoreboard rows is immaterial.
export class EnemyInventory {
  private inventories = new Map<string, Inventory>()
  private recent: Purchases = []
  private lastTime = 0
  private match = ''

  reset(): void {
    this.inventories.clear()
    this.recent = []
    this.lastTime = 0
    this.match = ''
  }

  observe(
    match: string,
    atSec: number,
    players: EnemyPlayerLiveInfo[]
  ): { players: EnemyPlayerLiveInfo[]; purchases: Purchases } {
    if (match !== this.match || atSec + 5 < this.lastTime) this.reset()
    this.match = match
    this.lastTime = atSec
    const seen = new Set(players.map((p) => p.heroId))
    if (seen.size !== players.length || !Number.isFinite(atSec)) {
      this.reset()
      return { players, purchases: [] }
    }
    const added: Purchases = []
    const stable = players.map((player) => {
      const id = player.heroId
      const items = [...player.itemIds].sort()
      const key = items.join(',')
      const old = this.inventories.get(id)
      if (old && old.key === key) {
        old.pending = undefined
        return player
      }
      if (old && old.pending !== key) {
        old.pending = key
        return { ...player, itemIds: old.items }
      }
      if (old) {
        const previous = [...old.items]
        for (const itemId of items) {
          const index = previous.indexOf(itemId)
          if (index >= 0) previous.splice(index, 1)
          else added.push({ heroId: id, itemId, atSec })
        }
      }
      this.inventories.set(id, { key, items })
      return player
    })
    for (const id of this.inventories.keys()) if (!seen.has(id)) this.inventories.delete(id)
    this.recent = [...added, ...this.recent]
      .filter(
        (row) =>
          atSec - row.atSec <= 180 && this.inventories.get(row.heroId)?.items.includes(row.itemId)
      )
      .slice(0, 12)
    return { players: stable, purchases: this.recent }
  }
}
