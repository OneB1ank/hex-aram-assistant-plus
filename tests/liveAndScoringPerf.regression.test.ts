import { describe, expect, it } from 'vitest'
import { createPeerLookup, scoringBaseline } from '../src/main/ai/scoringBaseline'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { readLiveSignals } from '../src/main/game/liveApiData'
import { eventNameMatcher, findLocalPlayer } from '../src/main/game/liveIdentity'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

describe('live event matching', () => {
  it('preserves strong IDs and legacy name fallback without matching a different tag', () => {
    for (const player of [
      { riotId: 'One#CN1', summonerName: 'One' },
      { riotId: 'One#CN1', riotIdGameName: 'One' },
      { summonerName: 'One#CN1' },
      {}
    ]) {
      const matches = eventNameMatcher(player)
      for (const name of [' one ', 'ONE#CN1', 'one#CN2', '', 'x'.repeat(129), undefined]) {
        expect(matches(name)).toBe(findLocalPlayer({ summonerName: name }, [player]) === player)
      }
    }
  })

  it('retains the latest valid kill or assist even with unordered events and duplicate timestamps', () => {
    const me = { riotId: 'One#CN1', summonerName: 'One' }
    const data = {
      events: {
        Events: [
          { EventName: 'ChampionKill', EventTime: 12, Assisters: ['other', 'ONE#CN1'] },
          { EventName: 'ChampionKill', EventTime: 12, KillerName: 'other' },
          { EventName: 'ChampionKill', EventTime: 4, KillerName: 'one' },
          { EventName: 'ChampionKill', EventTime: 18, KillerName: 'One#CN2' },
          { EventName: 'ChampionKill', EventTime: NaN, KillerName: 'one' }
        ]
      }
    }
    expect(readLiveSignals(data, me).lastCombatEventAt).toBe(12)
    expect(readLiveSignals(data, undefined).lastCombatEventAt).toBeNull()
  })
})

it('groups by rarity and preserves guide rank, median, exclusions and score for each card', () => {
  const bundle = readSeedBundle()
  const guide = buildHeroDetailGuide(bundle, '22')!
  const state = makeGameState()
  const first = guide.augments[0]
  const rarity = bundle.augments[first.augmentId].rarity
  const before = createPeerLookup(bundle, guide)
  expect(before(rarity).ranks.get(first.augmentId)).toBe(1)
  bundle.excludedAugmentIds = [first.augmentId]
  const lookup = createPeerLookup(bundle, guide)
  expect(lookup(rarity)).toBe(lookup(rarity))
  expect(lookup(rarity).ranks.has(first.augmentId)).toBe(false)
  for (const card of guide.augments) {
    const id = card.augmentId
    const tier = bundle.augments[id].rarity
    const peers = guide.augments.filter(
      (p) => p !== first && bundle.augments[p.augmentId].rarity === tier
    )
    const samples = peers.map((p) => p.games).sort((a, b) => a - b)
    const mid = Math.floor(samples.length / 2)
    const median = samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2
    expect(lookup(tier).median).toBe(median)
    const result = scoringBaseline(bundle, state, '22', id, guide, card, lookup)
    expect(result.rarityRank?.rank).toBe(card === first ? undefined : peers.indexOf(card) + 1)
    expect(result).toEqual(scoringBaseline(bundle, state, '22', id, guide, card))
  }
})
