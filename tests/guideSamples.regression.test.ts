import { describe, expect, it } from 'vitest'
import { buildGuideSamples } from '../src/shared/guideSamples'
import { parseSeedBundle } from '../src/shared/seedBundleSchema'
import { withGuideSamples } from '../src/main/data/guideSamples'
import { restoreBoundItemEvidence } from '../src/main/data/boundItemMigration'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { readSeedBundle } from './helpers/regressionFixtures'

describe('browsable samples are separate from tactical rankings', () => {
  it('keeps sparse and long-tail observations but rejects impossible results', () => {
    const raw = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [String(i + 1), { games: i + 1, wins: i }])
    )
    const sample = buildGuideSamples(
      {
        '22': {
          ...raw,
          bad: { games: 9, wins: 8 },
          '58': { games: 0, wins: 0 },
          '59': { games: 4, wins: 5 }
        }
      },
      { '22': { '4+6': { games: 1, wins: 1 }, '4+6+7': { games: 1, wins: 1 } } }
    )
    expect(sample['22'].items).toHaveLength(40)
    expect(sample['22'].items[0]).toEqual(['40', 40, 39])
    expect(sample['22'].spells).toEqual([['4+6', 1, 1]])
  })
  it('shows sparse counts alongside ranked entries without altering the scoring cutoffs', () => {
    const bundle = readSeedBundle()
    const rows = { '22': { '111': { games: 14, wins: 3 }, '112': { games: 15, wins: 10 } } }
    const high = { '22': { '113': { games: 99, wins: 50 }, '114': { games: 100, wins: 42 } } }
    const sparse = buildGuideSamples({}, {}, rows, high)
    expect(sparse['22'].sparseAugments).toEqual([['111', 14, 3]])
    expect(sparse['22'].sparseHighAugments).toEqual([['113', 99, 50]])
    const guide = buildHeroDetailGuide(bundle, '22')!
    const samples = withGuideSamples(guide, {
      ...bundle,
      guideSamples: sparse,
      componentSources: {
        core: JSON.stringify({ default_band: 'high', all_fallback_heroes: ['22'] })
      },
      excludedAugmentIds: ['113']
    })!.samples!
    expect(samples.augments).toContainEqual(['111', 14, 3])
    expect(samples.highAugments).not.toContainEqual(['113', 99, 50])
    expect(samples.coreBand).toBe('all')
    sparse['22'].sparseHighAugments = [['113', 1, 2]]
    expect(parseSeedBundle({ ...bundle, guideSamples: sparse })).toBeNull()
  })
  it('only returns one hero and never changes the cached guide or item pool', () => {
    const bundle = readSeedBundle()
    const guide = buildHeroDetailGuide(bundle, '22')!
    const expanded = withGuideSamples(guide, bundle)!
    expect(expanded.samples!.items.length).toBeGreaterThan(bundle.heroItems['22'].length)
    expect(expanded.samples!.spells.length).toBeGreaterThan(bundle.heroSpells['22'].length)
    expect(expanded.samples!.highAugments).toEqual([
      ...(bundle.heroAugmentsHigh?.['22'] ?? []),
      ...(bundle.guideSamples?.['22'].sparseHighAugments ?? [])
    ])
    expect(expanded.samples!.items).toBe(bundle.guideSamples!['22'].items)
    expect(buildHeroDetailGuide(bundle, '22')?.samples).toBeUndefined()
    expect(withGuideSamples(null, bundle)).toBeNull()
  })
  it('restores a matching old cache without mixing patches, modes, or snapshots', () => {
    const bundled = readSeedBundle()
    const cached = { ...bundled, guideSamples: undefined }
    expect(parseSeedBundle(cached)).not.toBeNull()
    expect(restoreBoundItemEvidence(cached, bundled).guideSamples).toBe(bundled.guideSamples)
    for (const changes of [
      { seq: -1 },
      { mode: 'unknown' },
      { patch: 'other' },
      { snapshotAt: 'earlier' }
    ]) {
      const different = { ...cached, meta: { ...cached.meta, ...changes } }
      expect(restoreBoundItemEvidence(different, bundled).guideSamples).toBeUndefined()
    }
    const fallback = withGuideSamples(buildHeroDetailGuide(cached, '22'), cached)
    expect(fallback?.samples?.partial).toBe(true)
    expect(fallback?.samples?.items).toEqual(cached.heroItems['22'])
    expect(
      parseSeedBundle({ ...cached, guideSamples: { '22': { items: [['3', 3, 4]], spells: [] } } })
    ).toBeNull()
  })
})
