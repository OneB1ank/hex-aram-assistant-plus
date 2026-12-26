import { describe, it, expect } from 'vitest'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { evaluateSituationalAugments } from '../src/main/ai/augmentScoring'
import { analyzeMatchContext } from '../src/main/ai/matchContext'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import { mayhemFixture } from './helpers/mayhemFixture'
import type { SeedBundle } from '../src/shared/types'

const seed = readSeedBundle()
const evaluate = (bundle: SeedBundle, picked: string[] = [], hero = '22', level = 3) => {
  const state = makeGameState({
    myHeroId: hero,
    pickedAugmentIds: picked,
    candidateAugmentIds: ['2087', '1030'],
    currentLevel: level
  })
  return computeLocalTacticalAdvice(bundle, state, hero).situationalCandidates[0]
}

describe('per-round and combination observations', () => {
  it('adjusts an all-round prior with the same source round shift and never overwrites raw stats', () => {
    const base = evaluate(seed)
    const sample = mayhemFixture(seed)
    const early = evaluate(sample)
    const late = evaluate(sample, [], '22', 7)
    expect(early.statistics).toEqual(base.statistics)
    expect(early.roundSample).toMatchObject({ stage: '1', games: 98654, winRate: 0.564 })
    expect(early.baselineScore!).toBeGreaterThan(base.baselineScore!)
    expect(late.baselineScore!).toBeLessThan(base.baselineScore!)
    expect(late.baselineScore!).toBeGreaterThanOrEqual(base.baselineScore! - 2.5)
    expect(early.bandSample?.highLift).toBeCloseTo(0.031)
    expect(early.comboSample).toBeUndefined()
    expect(evaluate(sample, [], '157').roundSample).toBeUndefined()
    expect(evaluate(sample, [], '22', 15).baselineScore).toEqual(
      evaluate(seed, [], '22', 15).baselineScore
    )
  })
  it('changes the evidence when a partner is actually chosen, without adding pairs into triples', () => {
    const bundle = mayhemFixture(seed)
    const pair = evaluate(bundle, ['1373'])
    expect(pair.comboSample).toMatchObject({ games: 53036, winRate: 0.6425, source: 'ARAMKit' })
    expect(pair.situationReasons.join(' ')).toContain('53036')
    expect(pair.adjustmentBuckets?.combo).toBeGreaterThan(0)
    const trio = evaluate(bundle, ['2018', '1373'])
    expect(trio.comboSample).toMatchObject({ games: 53036, partial: true, source: 'ARAMKit' })
    expect(trio.secondaryCombo).toMatchObject({ games: 223, winRate: 0.8744, source: 'ARAMGG' })
    expect(trio.comboPartnerName).toBe('缩小引擎')
    expect(trio.comboName).toBe(pair.comboName)
    expect(trio.adjustmentBuckets?.combo).toBe(pair.adjustmentBuckets?.combo)
    expect(trio.comparison).toMatch(/分|样本/)
    bundle.mayhem.pairs = []
    const alone = evaluate(bundle, ['1373', '2018'])
    expect(alone.comboSample?.games).toBe(223)
    expect(alone.comboName).toBeUndefined()
    expect(alone.adjustmentBuckets!.combo).toBeLessThan(trio.adjustmentBuckets!.combo)
    expect(evaluate(bundle, ['1373']).comboSample).toBeUndefined()
  })
  it('chooses one well-supported subset regardless of row order and marks partial matches', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.pairs.unshift([['1030', '2087'], 16366, 0.7323])
    const partial = evaluate(bundle, ['1030', '1373'])
    expect(partial.comboSample).toMatchObject({ games: 53036, partial: true })
    expect(partial.comboPartnerName).toBe('缩小引擎')
    bundle.mayhem.pairs.reverse()
    expect(evaluate(bundle, ['1373', '1030']).comboSample).toEqual(partial.comboSample)
    expect(evaluate(bundle, ['1373']).comboSample?.partial).toBeFalsy()
    expect(evaluate(bundle, ['1373', '2018', '1030']).secondaryCombo).toMatchObject({
      games: 223,
      partial: true
    })
    bundle.mayhem.pairs[0][2] = 0.31
    const negative = evaluate(bundle, ['1373'])
    expect(negative.comboPartnerName).toBe('缩小引擎')
    expect(negative.comboName).toBeUndefined()
  })
  it('compares same-source baselines and does not lock when reliable observations disagree', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.trios[0] = [['1373', '2018', '2087'], 1200, 0.33]
    const opposed = evaluate(bundle, ['1373', '2018'])
    expect(opposed.comboName).toBeUndefined()
    expect(opposed.comboSample?.games).toBe(53036)
    bundle.mayhem.overall = []
    const calibrated = evaluate(bundle, ['1373', '2018'])
    expect(calibrated.comboSample?.games).toBe(1200)
    expect(calibrated.adjustmentBuckets!.combo).toBeLessThan(0)
  })
  it('uses the ResG cohort only with its own singles and preserves stronger records', () => {
    const b = mayhemFixture(seed)
    b.mayhem.resg = {
      date: '2026-12-22',
      singles: [
        ['1373', 242873, 0.4505],
        ['2087', 3000, 0.78]
      ],
      pairs: [[['1373', '2087'], 2199, 0.7331]],
      equipment: {}
    }
    expect(evaluate(b, ['1373']).comboSample?.source).toBe('ARAMKit')
    b.mayhem.pairs = []
    const row = evaluate(b, ['1373'])
    expect(row.comboSample?.source).toBe('ResG')
    expect(row.actionDirective).not.toMatch(/^ResG|\s$/)
    b.mayhem.resg.pairs = [[['1030', '1373'], 2297, 0.4532]]
    const other = computeLocalTacticalAdvice(
      b,
      makeGameState({
        myHeroId: '22',
        pickedAugmentIds: ['1373'],
        candidateAugmentIds: ['2087', '1030']
      }),
      '22'
    ).situationalCandidates[1]
    expect(other.comboSample?.source).toBe('ResG')
    expect(other.actionDirective).not.toMatch(/^ResG|\s$/)
    expect(row.adjustmentBuckets!.combo).toBeLessThan(0)
  })
  it('distinguishes a rule match from the candidate’s round sample', () => {
    const result = evaluate(mayhemFixture(seed), ['1045'])
    expect(result.comboBasis).toBe('mechanism')
    expect(result.comboPartnerName).toBe('炼狱导管')
    expect(result.comboSample).toBeUndefined()
    expect(result.roundSample?.stage).toBe('2')
  })
  it('leaves absent samples neutral, preserves original stage data, and does not protect negative pairs', () => {
    const bundle = mayhemFixture(seed)
    bundle.mayhem.pairs[0][2] = 0.31
    const pair = evaluate(bundle, ['1373'])
    expect(pair.adjustmentBuckets?.combo).toBeLessThan(0)
    expect(pair.comboName).toBeUndefined()
    bundle.mayhem.overall = []
    expect(evaluate(bundle).baselineScore).toBe(evaluate(seed).baselineScore)
    const own = {
      ...bundle,
      heroAugmentStages: { 22: { 1: [['2087', 2000, 1120] as [string, number, number]] } }
    }
    expect(evaluate(own).baselineScore).toBe(evaluate({ ...own, mayhem: undefined }).baselineScore)
  })
  it('makes equivalent reference scores without composing HUD details', () => {
    const bundle = mayhemFixture(seed)
    const state = makeGameState({ myHeroId: '22', pickedAugmentIds: ['1373'] })
    const ctx = analyzeMatchContext(bundle, state, '22')
    const candidates = ['2087', '1030', '1068']
    const args = [bundle, state, '22', ctx.threatRadar, candidates, undefined, ctx] as const
    const full = evaluateSituationalAugments(...args)
    const refs = evaluateSituationalAugments(...args, { referenceOnly: true })
    expect(refs.map((c) => c.rankingScore)).toEqual(full.map((c) => c.rankingScore))
    expect(refs.every((c) => !c.routePreview && !c.actionDirective)).toBe(true)
    expect(full.some((c) => c.routePreview && c.actionDirective)).toBe(true)
  })
})
