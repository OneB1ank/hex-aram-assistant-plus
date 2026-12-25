import type { HeroDetailGuide, SeedBundle } from '@shared/types'

function coreBand(source: string | undefined, id: string): 'all' | 'high' | undefined {
  if (!source) return
  try {
    const meta = JSON.parse(source)
    if (meta?.default_band === 'high' && Array.isArray(meta.all_fallback_heroes)) {
      return meta.all_fallback_heroes.includes(id) ? 'all' : 'high'
    }
  } catch {
    // Older snapshots only provide a text description of the cohort.
  }
}

/** Keep the raw cohort separate from overlay estimates and from the cached tactical guide. */
export function withGuideSamples(
  guide: HeroDetailGuide | null,
  base: SeedBundle,
  observations?: SeedBundle['mayhem']
): HeroDetailGuide | null {
  if (!guide) return null
  const id = guide.hero.id
  const rows = base.guideSamples?.[id]
  const excluded = new Set(base.excludedAugmentIds)
  let mayhem: HeroDetailGuide['mayhem']
  if (
    observations?.heroId === id &&
    observations.source.patch === base.meta.patch &&
    observations.source.mode === base.meta.mode
  ) {
    const { builds, ...summary } = observations
    const byAugment = Object.fromEntries(
      // A card may have an overall equipment table but no positional or route rows.
      Object.entries(builds).map(([key, view]) => [key, view.routes.slice(0, 3)])
    )
    mayhem = { ...summary, byAugment }
  }
  return {
    ...guide,
    mayhem,
    samples: {
      patch: base.meta.patch,
      coreBand: coreBand(base.componentSources?.core, id),
      modeLabel: base.meta.modeLabel,
      snapshotAt: base.meta.snapshotAt,
      items: rows?.items ?? base.heroItems[id] ?? [],
      spells: rows?.spells ?? base.heroSpells[id] ?? [],
      augments: [...(base.heroAugments[id] ?? []), ...(rows?.sparseAugments ?? [])]
        .filter(([key]) => !excluded.has(key))
        .map(([key, games, wins]) => [key, games, wins]),
      highAugments: [
        ...(base.heroAugmentsHigh?.[id] ?? []),
        ...(rows?.sparseHighAugments ?? [])
      ].filter(([key]) => !excluded.has(key)),
      partial: !rows
    }
  }
}
