import type { MayhemObservations } from '../../src/shared/mayhem'
import type { SeedBundle } from '../../src/shared/types'
import { readSeedBundle } from './regressionFixtures'

export function mayhemFixture(
  base: SeedBundle = readSeedBundle()
): SeedBundle & { mayhem: MayhemObservations } {
  const mayhem: MayhemObservations = {
    heroId: '22',
    source: {
      patch: base.meta.patch,
      mode: base.meta.mode,
      seq: base.meta.seq,
      kitDate: '2026-12-20',
      kitMatches: 49582740,
      trioDate: '2026-12-24',
      trioVersion: '16.24.5'
    },
    combat: [7253645, 12679, 13218, 1270, 114, 0, 61.2],
    overall: [
      ['2087', 384962, 0.5571],
      ['1373', 713807, 0.44]
    ],
    stages: { 1: [['2087', 98654, 0.564]], 2: [['2087', 15000, 0.516]], 3: [], 4: [] },
    pairs: [[['1373', '2087'], 53036, 0.6425]],
    trios: [[['1373', '2018', '2087'], 223, 0.8744]],
    trioSingles: [
      ['1373', 50132, 0.4458],
      ['2018', 9321, 0.52],
      ['2087', 16041, 0.565]
    ],
    bands: [['2087', 40000, 50000, 0.031, -0.02]],
    skills: [],
    builds: {
      1373: {
        routes: [
          ['ap', ['4005', '3118', '4628'], 119416, 0.4147],
          ['crit', ['3032', '3085', '3031'], 6300, 0.4847]
        ],
        slots: [
          [
            ['4005', 292100, 0.4265],
            ['3118', 134010, 0.418]
          ],
          [['3118', 38000, 0.45]],
          [],
          [],
          [],
          []
        ]
      }
    },
    general: { routes: [], slots: [[], [], [], [], [], []] }
  }
  return { ...base, mayhem }
}
