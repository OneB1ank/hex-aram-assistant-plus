import { describe, expect, it } from 'vitest'
import { computeLocalTacticalAdvice } from '../src/main/ai/tacticalEngine'
import { isUltDependentAugment } from '../src/main/ai/augmentCombos'
import { mayhemNote, withMayhemDescriptions } from '../src/shared/mayhemPatch'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const seed = readSeedBundle()
const current = { ...seed.meta, patch: '16.24', mode: 'normal' }
const card = {
  ...seed.augments['2134'],
  desc: '在施放终极技能时，在你周围生成一个地带。'
}
const bundle: typeof seed = { ...seed, meta: current, augments: { ...seed.augments, '2134': card } }

describe('Mayhem 26.24 live rules and catalog', () => {
  it.each([
    ['1004', '2134', '16.24', 'normal', false],
    ['2134', '1004', '16.24', 'normal', false],
    ['1004', '3118', '16.24', 'normal', true],
    ['3118', '1004', '16.24', 'normal', true],
    ['1004', '2134', '16.23', 'normal', true],
    ['2134', '1004', '16.24', 'first-prismatic', true]
  ] as const)('checks %s then %s on %s / %s', (picked, candidate, patch, mode, conflict) => {
    const advice = computeLocalTacticalAdvice(
      { ...bundle, meta: { ...current, patch, mode } },
      makeGameState({
        connectionMode: 'live-in-game',
        myHeroId: '22',
        pickedAugmentIds: [picked],
        candidateAugmentIds: [candidate, '1048', '1019'],
        currentItemIds: [],
        isDead: true
      }),
      '22'
    )
    const ev = advice.situationalCandidates.find((c) => c.augmentId === candidate)
    expect(ev?.hasConflict).toBe(conflict)
    if (conflict) expect(ev?.isRecommendedPick).toBe(false)
  })

  it('keeps raw data and unmodified cards intact, reuses the corrected view and follows new snapshots', () => {
    const view = withMayhemDescriptions(bundle)
    expect(view.augments['2134'].desc).toContain('召唤师技能')
    expect(view.augments['2134'].desc).toContain('60 秒')
    expect(view.augments['2143'].desc).toContain('15%')
    expect(isUltDependentAugment(view.augments['2134'])).toBe(false)
    expect(bundle.augments['2134'].desc).toContain('终极技能')
    expect(view.augments['2140'].desc).toContain('20%')
    expect(view.augments['3118'].desc).toContain('终极技能')
    expect(view.augments['2087'].desc).toContain('30%')
    expect(view.augments['1088']).toBe(bundle.augments['1088'])
    for (const card of Object.values(view.augments)) {
      expect(card.desc).not.toMatch(/@spell|\{\{|【】/)
    }
    expect(view.heroAugments).toBe(seed.heroAugments)
    expect(withMayhemDescriptions(bundle)).toBe(view)
    expect(withMayhemDescriptions(view)).toBe(view)
    const next = { ...bundle, meta: { ...current, seq: current.seq + 1 } }
    expect(withMayhemDescriptions(next).meta).toBe(next.meta)
    const old = { ...bundle, meta: { ...current, patch: '16.23' } }
    expect(withMayhemDescriptions(old)).toBe(old)
    expect(mayhemNote(old.meta, card)).toBeUndefined()
    expect(mayhemNote({ ...current, mode: 'first-prismatic' }, card)).toBeUndefined()
  })

  it('only annotates matched local identities and keeps patch notes separate from score evidence', () => {
    expect(mayhemNote(current, { ...card, name: '其他强化' })).toBeUndefined()
    expect(mayhemNote(current, { ...card, iconUrl: 'another.png' })).toBeUndefined()
    expect(mayhemNote(current, { ...card, id: '1234' })).toBeUndefined()
    const annotated = Object.values(seed.augments).filter((a) => mayhemNote(current, a))
    expect(annotated).toHaveLength(22)
    expect(mayhemNote(current, seed.augments['3118'])).toContain('锐雯')
    expect(mayhemNote(current, seed.augments['3048'])).toContain('伊泽瑞尔')
    expect(mayhemNote(current, seed.augments['2141'])).toContain('潘朵拉的盒子')
  })
})
