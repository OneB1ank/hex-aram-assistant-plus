import { describe, expect, it } from 'vitest'
import { analyzeMatchContext } from '../src/main/ai/matchContext'
import { buildChampSelectBrief } from '../src/main/ai/champSelectBrief'
import { computeBenchSuggestions } from '../src/main/data/benchScoring'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import { mayhemFixture } from './helpers/mayhemFixture'
import type { GameLiveState } from '../src/shared/types'

const seed = readSeedBundle()
const physical = ['22', '51', '67', '202', '222']
const options = ['32', '101']
function select(
  allyHeroIds: string[] = physical,
  benchHeroIds: string[] = options,
  overrides: Partial<GameLiveState> = {},
  bundle = seed
) {
  const state = makeGameState({
    connectionMode: 'lcu-champ-select',
    myHeroId: allyHeroIds[0],
    allyHeroIds,
    benchHeroIds,
    ...overrides
  })
  return buildChampSelectBrief(
    bundle,
    null,
    analyzeMatchContext(bundle, state, state.myHeroId!),
    state
  )!
}
describe('Mayhem selection guidance', () => {
  it('covers the team including self and compares full lineups without claiming a team win rate', () => {
    const brief = select()
    expect(brief.lineup?.counts).toMatchObject({
      frontline: 0,
      engage: 0,
      physical: 5,
      magic: 0,
      range: 5,
      sustained: 5,
      protection: 0
    })
    const plan = brief.lineup?.plan
    expect(plan?.inIds.slice().sort()).toEqual(options.slice().sort())
    expect(plan?.outIds).toHaveLength(2)
    expect(new Set(plan?.outIds).size).toBe(2)
    expect(plan?.gains).toEqual(expect.arrayContaining(['frontline', 'engage', 'magic']))
    expect(plan).not.toHaveProperty('winRate')
    expect(
      select([...physical].reverse(), [...[...options].reverse(), '32', 'missing', '67']).lineup
    ).toEqual(brief.lineup)
  })
  it('never loses the last tank, initiation, physical carry, range, or protection and prefers one meaningful change', () => {
    const team = ['12', '16', '22', '51', '67']
    const brief = select(team, ['101', '45'])
    expect(brief.lineup?.plan?.inIds).toHaveLength(1)
    expect(brief.lineup?.plan?.gains).toContain('magic')
    expect(brief.lineup?.plan?.outIds).not.toContain('12')
    expect(brief.lineup?.plan?.outIds).not.toContain('16')
    const fragile = select(['32', '16', '22', '238', '157'], ['101'])
    expect(fragile.lineup?.plan?.outIds).not.toContain('22')
    expect(fragile.lineup?.counts.protection).toBe(1)
    expect(fragile.compSummary.tankCount).toBe(1)
  })
  it('does not propose selected, cooling down, unknown or thinly sampled heroes, and does not plan for incomplete teams', () => {
    const changed = {
      ...seed,
      heroes: { ...seed.heroes, '32': { ...seed.heroes['32'], games: 499 } }
    }
    const brief = select(
      physical,
      ['32', '101', '67', '404040'],
      { waitingBenchHeroIds: ['101'] },
      changed
    )
    expect(brief.lineup?.plan).toBeUndefined()
    expect(brief.teamCallout?.candidateHeroIds).toEqual([])
    for (const group of [
      physical.slice(1),
      [...physical.slice(1), '67'],
      [...physical.slice(1), '404040']
    ]) {
      expect(select(group).lineup).toBeUndefined()
    }
    expect(select(physical, options, { connectionMode: 'live-in-game' }).lineup).toBeUndefined()
    expect(
      select(physical, options, { connectionMode: 'simulator', simulatorScene: 'champ-select' })
        .lineup?.plan?.inIds
    ).toHaveLength(2)
  })
  it('withholds a top skill when the unreported share could hide a more common order', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.skills = [
      ['Q>W>E', 1082778, 0.4623, 0.1577],
      ['W>E>Q', 566292, 0.4647, 0.0825]
    ]
    const selection = select(physical, [], {}, bundle)
    expect(selection.skillOrder).toBeUndefined()
    expect(selection.skillOrderNotice).toContain('未完整')
  })
  it('shows the source and pick share of the most played recorded skill order for this champion only', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.skills = [
      ['Q>W>E', 8000, 0.4623, 0.58],
      ['W>E>Q', 4200, 0.512, 0.3]
    ]
    const pick = select(physical, [], {}, bundle)
    expect(pick.skillOrder).toBe('Q > W > E')
    expect(pick.skillOrderNotice).toContain('ARAMKit')
    expect(pick.skillOrderNotice).toContain('58.0%')
    expect(select(['32', ...physical.slice(1)], [], {}, bundle).skillOrderNotice).not.toContain(
      'ARAMKit'
    )
    expect(select(physical, []).skillOrderNotice).toBe('通用模式兜底')
  })
  it('withholds an unsupported replacement instead of reintroducing it through the general bench callout', () => {
    const noGain = select(['246', '34', '104', '904', '4'], ['799', '143', '11'])
    expect(noGain.lineup?.plan).toBeUndefined()
    expect(noGain.teamCallout?.candidateHeroIds).toEqual([])
    expect(noGain.teamCallout?.headline).not.toContain('优先换')
    const team = ['888', '895', '2', '74', '103']
    const high = Object.fromEntries(
      team.map((id) => [id, { ...seed.heroes[id], smoothedWinRate: 0.52 }])
    )
    const changed = {
      ...seed,
      heroes: { ...seed.heroes, ...high, '22': { ...seed.heroes['22'], smoothedWinRate: 0.4399 } }
    }
    expect(select(team, ['22'], {}, changed).lineup?.plan).toBeUndefined()
    expect(
      select(physical, ['32'], { waitingBenchHeroIds: ['32'] }).teamCallout?.candidateHeroIds
    ).toEqual([])
  })
  it('keeps real bench indices when the client repeats ids or includes the selection', () => {
    const rows = computeBenchSuggestions(seed, '22', physical, [
      '22',
      '32',
      '67',
      '32',
      '101',
      'missing'
    ])
    expect(rows.map((row) => [row.heroId, row.benchIndex])).toEqual([
      ['32', 1],
      ['101', 4]
    ])
  })
})
