import type { GameLiveState, HeroMeta, SeedBundle, TeamSwapCallout } from '@shared/types'
import {
  analyzeAllyTeamGaps,
  heroMatchesTeamGap,
  heroTeamCapability,
  type AllyTeamGapReport,
  type AllyTeamGapKind
} from './allyTeamGapAnalyzer'

import { compareLineups, UPGRADE_GAP } from './lineup'

type Roster = Pick<GameLiveState, 'allyHeroIds' | 'benchHeroIds'> &
  Partial<Pick<GameLiveState, 'allyPlayers' | 'waitingBenchHeroIds'>>
const MIN_GAMES = 500
const qualified = (hero: HeroMeta): boolean =>
  Number.isSafeInteger(hero.games) &&
  hero.games >= MIN_GAMES &&
  Number.isFinite(hero.smoothedWinRate) &&
  hero.smoothedWinRate >= 0 &&
  hero.smoothedWinRate <= 1
const strongestFirst = (a: HeroMeta, b: HeroMeta): number =>
  b.smoothedWinRate - a.smoothedWinRate ||
  b.games - a.games ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function availableBench(bundle: SeedBundle, state: Roster) {
  const excluded = new Set([...state.allyHeroIds, ...(state.waitingBenchHeroIds ?? [])])
  return [...new Set(state.benchHeroIds)]
    .filter((id) => !excluded.has(id))
    .map((id) => bundle.heroes[id])
    .filter((hero): hero is HeroMeta => Boolean(hero) && qualified(hero))
    .sort(strongestFirst)
}

export function fullRoster(bundle: SeedBundle, state: Roster): boolean {
  return (
    state.allyHeroIds.length === 5 &&
    new Set(state.allyHeroIds).size === 5 &&
    state.allyHeroIds.every((id) => !!bundle.heroes[id] && qualified(bundle.heroes[id]))
  )
}

/** Team composition and catalog statistics only; this does not predict the result of a swap. */
export function adviseTeamSwap(
  bundle: SeedBundle,
  state: Roster,
  report: AllyTeamGapReport = analyzeAllyTeamGaps(bundle, state.allyHeroIds, {
    allyPlayers: state.allyPlayers
  }),
  bench = availableBench(bundle, state),
  lineup = fullRoster(bundle, state) ? compareLineups(bundle, report, bench) : undefined
): TeamSwapCallout | undefined {
  if (state.allyHeroIds.length < 2) return undefined
  const allies = state.allyHeroIds
    .map((id) => bundle.heroes[id])
    .filter((hero): hero is HeroMeta => Boolean(hero))
  if (allies.length < 2) return undefined
  const call = (
    kind: TeamSwapCallout['kind'],
    candidates: HeroMeta[],
    headline: (names: string) => string,
    fallback: string,
    gapKind?: AllyTeamGapKind
  ): TeamSwapCallout => {
    // A general role match must not undo the complete team's no-swap decision.
    if (lineup && !lineup.plan && kind !== 'power-upgrade' && candidates.length) {
      const missing =
        kind === 'frontline'
          ? report.needFrontline
            ? '前排'
            : '开团'
          : kind === 'damage-balance'
            ? report.needAd
              ? '物理伤害'
              : '法术伤害'
            : '远程清线'
      return {
        kind,
        headline: `缺${missing}，暂无兼顾分工和英雄强度的换法`,
        candidateHeroIds: [],
        ...(gapKind === 'waveclear-range' ? { gapKind } : {})
      }
    }
    const picks = candidates.slice(0, 2)
    return {
      kind,
      headline: picks.length ? headline(picks.map((hero) => hero.name).join(' / ')) : fallback,
      candidateHeroIds: picks.map((hero) => hero.id),
      ...(gapKind === 'waveclear-range' ? { gapKind } : {})
    }
  }

  if (report.primaryGap === 'frontline' || report.primaryGap === 'engage') {
    const gap = report.primaryGap
    return call(
      'frontline',
      bench.filter((hero) => heroMatchesTeamGap(bundle, hero, gap)),
      (names) => '缺前排开团：替补席【' + names + '】优先换',
      gap === 'frontline'
        ? '我方偏脆无前排，替补席暂无样本达标前排，开局慎用脆皮海克斯'
        : '我方缺前排开团，替补席暂无样本达标补位，注意保留先手机会',
      gap
    )
  }

  if (report.primaryGap === 'ad' || report.primaryGap === 'ap') {
    const gap = report.primaryGap
    const bias = gap === 'ap' ? '物理' : '法伤'
    const missing = gap === 'ap' ? '法伤' : '物理'
    return call(
      'damage-balance',
      bench.filter((hero) => heroMatchesTeamGap(bundle, hero, gap)),
      (names) => '全队偏' + bias + '：替补席【' + names + '】补' + missing,
      '全队偏' + bias + '：替补席暂无样本达标' + missing + '英雄，后续优先补' + missing
    )
  }

  if (report.primaryGap === 'waveclear-range') {
    return call(
      'waveclear-range',
      bench.filter((hero) => heroMatchesTeamGap(bundle, hero, 'waveclear-range')),
      (names) => '缺手长清线：替补席【' + names + '】优先换',
      '全队偏短手缺清线，替补席暂无样本达标长手，注意果断开团',
      'waveclear-range'
    )
  }

  const adCount = report.capabilities.filter((profile) => profile.isAd).length
  const apCount = report.capabilities.filter((profile) => profile.isAp).length
  if (
    allies.length === state.allyHeroIds.length &&
    allies.every(qualified) &&
    adCount > 0 &&
    apCount > 0
  ) {
    // Check the lineup *after* each possible swap. Reuse the same capability
    // definitions as the gap report, including the last ranged wave clearer.
    const profiles = report.capabilities
    const tanks = profiles.filter((p) => p.isTank).length
    const engage = profiles.filter((p) => p.isEngageFrontline).length
    const range = profiles.filter((p) => p.isWaveclearOrRange).length
    const protect = profiles.filter((p) => p.canProtect).length
    const sustained = profiles.filter((p) => p.isSustained).length
    const rangedCarry = profiles.filter((p) => p.isWaveclearOrRange && p.isSustained).length
    const upgrades = bench.filter((hero) => {
      const next = heroTeamCapability(bundle, hero)
      return allies.some((old, index) => {
        if (hero.smoothedWinRate - old.smoothedWinRate < UPGRADE_GAP - 1e-10) return false
        const prev = profiles[index]
        return (
          (next.isTank || tanks > Number(prev.isTank)) &&
          (next.isEngageFrontline || engage > Number(prev.isEngageFrontline)) &&
          (next.isAd || adCount > Number(prev.isAd)) &&
          (!(prev.isWaveclearOrRange && prev.isSustained) ||
            rangedCarry > 1 ||
            (next.isWaveclearOrRange && next.isSustained)) &&
          (!prev.canProtect || next.canProtect || protect > 1) &&
          (!prev.isSustained || next.isSustained || sustained > 1) &&
          (next.isAp || apCount > Number(prev.isAp)) &&
          (profiles.length < 4 ||
            next.isWaveclearOrRange ||
            range > Number(prev.isWaveclearOrRange))
        )
      })
    })
    if (upgrades.length)
      return call(
        'power-upgrade',
        upgrades,
        (names) => '阵容均衡：替补席【' + names + '】强度突出可换，保留前排和物法搭配',
        ''
      )
  }
  return {
    kind: 'balanced',
    headline:
      adCount > 0 && apCount > 0
        ? '阵容均衡（AD/AP/坦齐全），当前组合可直接开打'
        : '当前未见明显偏科，按已锁定阵容配合开打',
    candidateHeroIds: []
  }
}
