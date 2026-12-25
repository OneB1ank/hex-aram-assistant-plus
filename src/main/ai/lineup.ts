import type { LineupAdvice, LineupRole } from '@shared/tacticalTypes'
import type { HeroMeta, SeedBundle } from '@shared/types'
import {
  heroTeamCapability,
  type AllyTeamGapReport,
  type HeroTeamCapability
} from './allyTeamGapAnalyzer'

// Coverage counts describe roles, not independent players. A tank can also initiate.
// The relative ordering is a draft heuristic, never a probability or a simulated win rate.
// The existing power-upgrade threshold also bounds the loss we accept
// for coverage. Hero priors are a guardrail, not an estimate of team win rate.
export const UPGRADE_GAP = 0.035
const weights: Record<LineupRole, number> = {
  frontline: 8,
  engage: 5,
  physical: 5,
  magic: 5,
  range: 4,
  sustained: 3,
  protection: 2
}
const roles = Object.keys(weights) as LineupRole[]
const roleKey: Record<
  LineupRole,
  keyof Omit<HeroTeamCapability, 'style' | 'heroId' | 'isFrontline'>
> = {
  frontline: 'isTank',
  engage: 'isEngageFrontline',
  physical: 'isAd',
  magic: 'isAp',
  range: 'isWaveclearOrRange',
  sustained: 'isSustained',
  protection: 'canProtect'
}
interface Member {
  hero: HeroMeta
  can: HeroTeamCapability
}
type Plan = NonNullable<LineupAdvice['plan']>
interface Option {
  plan: Plan
  coverage: number
  strength: number
  support: number
}

function better(next: Option, previous?: Option) {
  if (!previous) return true
  if (next.coverage !== previous.coverage) return next.coverage > previous.coverage
  if (next.strength !== previous.strength) return next.strength > previous.strength
  return next.support > previous.support
}

/** All candidates must cover every existing responsibility, including the last source of each damage type. */
export function compareLineups(
  bundle: SeedBundle,
  report: AllyTeamGapReport,
  bench: HeroMeta[]
): LineupAdvice {
  const initial = report.capabilities
  const counts: LineupAdvice['counts'] = {
    frontline: 0,
    engage: 0,
    physical: 0,
    magic: 0,
    range: 0,
    sustained: 0,
    protection: 0
  }
  for (const p of initial) for (const role of roles) if (p[roleKey[role]]) counts[role]++
  if (!bench.length) return { counts }
  const rangedCarry = (p: HeroTeamCapability) => p.isWaveclearOrRange && p.isSustained
  const carries = initial.filter(rangedCarry).length
  const current = initial
    .map((can) => ({ hero: bundle.heroes[can.heroId], can }))
    .sort((a, b) => Number(a.hero.id) - Number(b.hero.id))
  const choices = bench.map((hero) => ({ hero, can: heroTeamCapability(bundle, hero) }))
  function evaluate(out: Member[], incoming: Member[]): Option | undefined {
    const gains: LineupRole[] = []
    let coverage = 0
    for (const role of roles) {
      const key = roleKey[role]
      const n = counts[role]
      let after = n
      for (let i = 0; i < incoming.length; i++)
        after += Number(incoming[i].can[key]) - Number(out[i].can[key])
      if (n > 0 && !after) return
      if (
        (!n && after > 0) ||
        (after > n &&
          ((role === 'magic' && report.needAp) || (role === 'physical' && report.needAd)))
      ) {
        coverage += weights[role]
        gains.push(role)
      }
    }
    if (!coverage) return
    // A melee fighter plus an artillery mage cannot replace the last ranged carry.
    if (
      carries &&
      out.filter((p) => rangedCarry(p.can)).length === carries &&
      !incoming.some((p) => rangedCarry(p.can))
    )
      return
    let strength = 0
    let support = 0
    for (let i = 0; i < incoming.length; i++) {
      strength += incoming[i].hero.smoothedWinRate - out[i].hero.smoothedWinRate
      support += incoming[i].hero.games
    }
    if (strength < -UPGRADE_GAP * incoming.length - 1e-10) return
    return {
      plan: { outIds: out.map((p) => p.hero.id), inIds: incoming.map((p) => p.hero.id), gains },
      coverage,
      strength,
      support
    }
  }
  let best: Option | undefined
  for (const a of current)
    for (const b of choices) {
      const next = evaluate([a], [b])
      if (next && better(next, best)) best = next
    }
  // Two people have to cooperate. Require a further material gap to close.
  const minimum = (best?.coverage ?? 0) + 4
  const possible = roles.reduce(
    (total, r) =>
      total +
      (!counts[r] || (r === 'magic' && report.needAp) || (r === 'physical' && report.needAd)
        ? weights[r]
        : 0),
    0
  )
  if (choices.length >= 2 && possible >= minimum) {
    for (let i = 0; i < current.length; i++)
      for (let j = i + 1; j < current.length; j++) {
        const out = [current[i], current[j]]
        for (let a = 0; a < choices.length; a++)
          for (let b = a + 1; b < choices.length; b++) {
            const next = evaluate(out, [choices[a], choices[b]])
            if (
              next &&
              next.plan.gains.length >= 2 &&
              next.coverage >= minimum &&
              better(next, best)
            )
              best = next
          }
      }
  }
  return { counts, ...(best ? { plan: best.plan } : {}) }
}
