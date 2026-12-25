import type { BenchSuggestion, HeroMeta, SeedBundle, UserPreferences } from '@shared/types'
import { defaultBuildStyle, ROUTE_LABELS } from '../ai/buildProfiles'
import { analyzeAllyTeamGaps, evaluateBenchHeroGapFit } from '../ai/allyTeamGapAnalyzer'

export function computeBenchSuggestions(
  bundle: SeedBundle,
  myHeroId: string | null,
  allyHeroIds: string[],
  benchHeroIds: string[],
  prefs?: UserPreferences
): BenchSuggestion[] {
  if (benchHeroIds.length === 0) return []
  const myHero = myHeroId ? bundle.heroes[myHeroId] : null
  const myWr = myHero ? myHero.smoothedWinRate : 0.5
  const favSet = new Set(prefs?.favoriteHeroIds || [])

  // Exclude the player's current champion so comp balance evaluates the ACTUAL post-swap 5-man team!
  let removedSelf = false
  const otherAllies = allyHeroIds
    .filter((id) => {
      if (!removedSelf && myHeroId && id === myHeroId) {
        removedSelf = true
        return false
      }
      return true
    })
    .map((id) => bundle.heroes[id])
    .filter((h): h is HeroMeta => Boolean(h))

  const teamReport = analyzeAllyTeamGaps(bundle, allyHeroIds)
  const selfIsTank = teamReport.capabilities.some((p) => p.heroId === myHeroId && p.isTank)
  const otherHasTank = teamReport.capabilities.filter((p) => p.isTank).length > Number(selfIsTank)
  // Before a champion is locked the same scorer also ranks the player's own offer.
  const seen = new Set(myHeroId ? allyHeroIds : [])

  return benchHeroIds
    .map((id, benchIndex) => {
      const h = bundle.heroes[id]
      if (!h || id === myHeroId || seen.has(id)) return null
      seen.add(id)
      const delta = h.smoothedWinRate - myWr
      const isFavorite = favSet.has(id)
      const isMayhemBonusHero = h.games >= 3000 && h.tier === 'T0' && h.smoothedWinRate >= 0.545

      const reasons: string[] = []
      let shortTag = `${h.tier}`
      if (isFavorite) {
        reasons.push('★ 本命收藏')
        shortTag = '★ 本命'
      }
      if (isMayhemBonusHero) {
        reasons.push('本版本 T0')
        if (!isFavorite) shortTag = 'T0 强势'
      } else if (h.tier === 'T0' || h.tier === 'T1') {
        reasons.push(`版本 ${h.tier}`)
        if (!isFavorite) shortTag = `${h.tier} 强势`
      }

      const gapFit = evaluateBenchHeroGapFit(
        bundle,
        h,
        teamReport,
        otherAllies,
        myHero,
        otherHasTank,
        selfIsTank
      )
      reasons.push(...gapFit.reasons)
      const compBonus = gapFit.compBonus
      if (!isFavorite && gapFit.matchedGap) {
        shortTag =
          gapFit.matchedGap === 'frontline'
            ? '补前排'
            : gapFit.matchedGap === 'engage'
              ? '补开团'
              : gapFit.matchedGap === 'ad'
                ? '补关键AD'
                : gapFit.matchedGap === 'ap'
                  ? '补关键AP'
                  : '补手长清线'
      }

      if (reasons.length === 0) {
        reasons.push(`胜率 ${(h.smoothedWinRate * 100).toFixed(1)}%`)
      }

      const score = h.smoothedWinRate + (isFavorite ? 0.045 : 0) + compBonus
      const primaryStyle = defaultBuildStyle(h, bundle)

      return {
        heroId: id,
        benchIndex,
        tier: h.tier,
        winRate: h.smoothedWinRate,
        deltaVsCurrent: Number(delta.toFixed(4)),
        isFavorite,
        isMayhemBonusHero,
        score: Number(score.toFixed(4)),
        shortTag,
        reason: reasons.join(' · '),
        ...(gapFit.matchedGap ? { matchedGap: gapFit.matchedGap } : {}),
        primaryStyleLabel: ROUTE_LABELS[primaryStyle]
      }
    })
    .filter((x): x is Exclude<typeof x, null> => x !== null)
}
