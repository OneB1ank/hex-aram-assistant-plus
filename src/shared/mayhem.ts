/** Independent public samples. Rates are published as-is, never converted back to win counts. */
export type Observation = [id: string, games: number, rate: number]
export type ComboObservation = [ids: string[], games: number, rate: number]
export type RouteObservation = [style: string, order: string[], games: number, rate: number]
export type Round = '1' | '2' | '3' | '4'
export type CombatObservation = [
  games: number,
  physical: number,
  magic: number,
  trueDamage: number,
  allyHealing: number,
  allyShielding: number,
  crowdControlTime: number
]

export interface PurchaseObservations {
  /** Ordered triples of finished core items. */
  routes: RouteObservation[]
  /** Six independent position tables. They can include boots. */
  slots: Observation[][]
}

export interface ResgObservations {
  date: string
  pairs: ComboObservation[]
  singles: Observation[]
  /** Three items observed with these two augments. Not a third augment or a causal order. */
  equipment: Record<string, ComboObservation[]>
}

interface CommonObservations {
  resg?: ResgObservations
  heroId: string
  overall: Observation[]
  stages: Record<Round, Observation[]>
  pairs: ComboObservation[]
  trios: ComboObservation[]
  trioSingles: Observation[]
  skills: [order: string, games: number, rate: number, pickRate: number][]
  bands: [
    id: string,
    highGames: number,
    casualGames: number,
    highLift: number,
    casualLift: number
  ][]
  general: PurchaseObservations
  /** Known footwear in each ordered route, keyed by its three item IDs in order. */
  routeBoots?: Record<string, Observation>
}

export interface MayhemPackageStatus {
  active: 'bundled' | 'local' | 'none'
  available: boolean
  canRestore: boolean
  version?: MayhemSource
  heroes: number
  latest?: string
  message: string
}

export interface MayhemSource {
  resgDate?: string
  patch: string
  mode: string
  seq: number
  kitDate: string
  kitMatches: number
  trioDate: string
  trioVersion: string
}

export interface MayhemChunk extends CommonObservations {
  builds: Record<string, PurchaseObservations>
}

export interface MayhemObservations extends MayhemChunk {
  source: MayhemSource
  combat: CombatObservation
}

/** Lightweight guide response. Do not transfer the per-card position tables to the renderer. */
export interface MayhemGuide extends CommonObservations {
  source: MayhemSource
  combat: CombatObservation
  byAugment: Record<string, RouteObservation[]>
}

export interface PurchaseChoice {
  pairIds?: string[]
  itemId: string
  augmentId?: string
  games: number
  winRate: number
  /** Present only for a joint ordered three-item route. */
  order?: string[]
  /** Present only for a single purchase position (may include footwear). */
  position?: number
}

/** ARAMKit publishes only a subset of orders. Allow for rounding in four-decimal shares. */
export function mostPlayedSkill(rows: MayhemGuide['skills']) {
  const leader = rows[0]
  const covered = rows.reduce((sum, row) => sum + row[3], 0)
  if (!leader || leader[1] < 300 || covered > 1.001 || leader[3] <= 1 - covered + 0.001) return
  return leader
}

/** Detail pages are fetched for one hero and at most one augment per query. */
export interface RouteBreakdown {
  starters: ComboObservation[]
  boots: Observation[]
  later: Observation[]
}
export type DetailedRoute = [...RouteObservation, breakdown: RouteBreakdown]
export interface PurchaseRows {
  all: Observation[]
  slots: Observation[][]
  routes: DetailedRoute[]
}

export interface PurchaseCatalog extends PurchaseRows {
  heroId: string
  augmentId: string | null
  /** Same patch and hero with augment-linked equipment included, only for general queries. */
  unfiltered?: PurchaseRows
}
