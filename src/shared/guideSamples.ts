/** Counts for browsing only. The live engine keeps its existing shortlist and thresholds. */
export type GuideCount = [id: string, games: number, wins: number]
export interface GuideSamples {
  items: GuideCount[]
  spells: GuideCount[]
  sparseAugments?: GuideCount[]
  sparseHighAugments?: GuideCount[]
}
type RawCounts = Record<string, Record<string, { games: number; wins: number }>>

export function validGuideCount(row: unknown): row is GuideCount {
  return (
    Array.isArray(row) &&
    row.length === 3 &&
    typeof row[0] === 'string' &&
    Number.isSafeInteger(row[1]) &&
    row[1] > 0 &&
    Number.isSafeInteger(row[2]) &&
    row[2] >= 0 &&
    row[2] <= row[1]
  )
}

function rows(table: RawCounts[string] | undefined, key: RegExp, below = Infinity): GuideCount[] {
  const result: GuideCount[] = []
  for (const [id, stat] of Object.entries(table ?? {})) {
    if (!key.test(id) || !stat || stat.games >= below) continue
    const row: GuideCount = [id, stat.games, stat.wins]
    if (validGuideCount(row)) result.push(row)
  }
  return result.sort((a, b) => b[1] - a[1])
}

export function buildGuideSamples(
  items: RawCounts,
  spells: RawCounts,
  augments: RawCounts = {},
  highAugments: RawCounts = {}
): Record<string, GuideSamples> {
  const samples: Record<string, GuideSamples> = {}
  for (const heroId of new Set([
    ...Object.keys(items),
    ...Object.keys(spells),
    ...Object.keys(augments),
    ...Object.keys(highAugments)
  ])) {
    if (!/^\d+$/.test(heroId)) continue
    samples[heroId] = {
      items: rows(items[heroId], /^\d+$/),
      spells: rows(spells[heroId], /^\d+[+_]\d+$/),
      // Keep only the rows below the cutoffs in catalogSelfHeal and remoteDataset.
      sparseAugments: rows(augments[heroId], /^\d+$/, 15),
      sparseHighAugments: rows(highAugments[heroId], /^\d+$/, 100)
    }
  }
  return samples
}
