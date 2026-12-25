import { describe, it, expect } from 'vitest'
import { buildAugmentReverseDetail } from '../src/main/data/synergyEngine'
import { readSeedBundle } from './helpers/regressionFixtures'
import { findHeroFits } from '../src/renderer/src/components/guideRows'

describe('full national hero-by-augment evidence', () => {
  const seed = readSeedBundle()
  it('keeps every eligible hero once, including records outside the two summary lists', () => {
    const result = buildAugmentReverseDetail(seed, '2087')!
    const fits = result.allHeroes!
    const eligible = Object.keys(seed.heroes).filter((id) =>
      seed.heroAugments[id]?.some(([key, n]) => key === '2087' && n >= 80)
    )
    expect(fits.map((r) => r.heroId).sort()).toEqual(eligible.sort())
    expect(fits.length).toBeGreaterThan(result.bestHeroes.length + result.trapHeroes.length)
    expect(fits.find((r) => r.heroId === '22')?.games).toBe(
      seed.heroAugments['22'].find(([id]) => id === '2087')?.[1]
    )
    for (const r of [...result.bestHeroes, ...result.trapHeroes]) expect(fits).toContainEqual(r)
    expect(buildAugmentReverseDetail(seed, 'missing')).toBeNull()
  })

  it('keeps small counts out of the hero table and unknown or invalid records out of the totals', () => {
    const result = buildAugmentReverseDetail(
      {
        ...seed,
        heroAugments: {
          '22': [['2087', 79, 40, 1]],
          '99': [['2087', 80, 42, 1]],
          '13': [['2087', 150, 151, 1]],
          missing: [['2087', 500, 350, 1]]
        }
      },
      '2087'
    )!
    expect(result.totalPickGames).toBe(159)
    expect(result.allHeroes?.map((r) => r.heroId)).toEqual(['99'])
  })

  it('looks up aliases, title and pinyin and sorts without changing shared rows', () => {
    const fits = buildAugmentReverseDetail(seed, '1373')!.allHeroes!
    const prior = [...fits]
    for (const q of ['艾希', '寒冰射手', 'Ashe', 'aixi']) {
      expect(findHeroFits(fits, seed.heroes, q, 'games').some((r) => r.heroId === '22')).toBe(true)
    }
    for (const metric of ['games', 'deltaWinRate', 'smoothedWinRate'] as const) {
      const sorted = findHeroFits(fits, seed.heroes, '', metric)
      expect(sorted.every((v, i) => i === 0 || sorted[i - 1][metric] >= v[metric])).toBe(true)
    }
    expect(fits).toEqual(prior)
    expect(findHeroFits(fits, seed.heroes, 'nohero999', 'games')).toHaveLength(0)
  })
})
