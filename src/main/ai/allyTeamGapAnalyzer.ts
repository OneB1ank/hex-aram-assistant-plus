import type { AllyTeamGapKind, HeroMeta, SeedBundle } from '@shared/types'
import type { AllyPlayerLiveInfo, LiveTeamPlayer } from '@shared/teamTypes'
import { playerCombatProfile } from './teamCompAnalyzer'

export type { AllyTeamGapKind } from '@shared/types'

export interface HeroTeamCapability {
  heroId: string
  style: ReturnType<typeof playerCombatProfile>['style']
  isTank: boolean
  isFrontline: boolean
  isEngageFrontline: boolean
  isAd: boolean
  isAp: boolean
  isWaveclearOrRange: boolean
  isSustained: boolean
  canProtect: boolean
}

export interface AllyTeamGapReport {
  allyCount: number
  capabilities: HeroTeamCapability[]
  needFrontline: boolean
  needEngage: boolean
  needAd: boolean
  needAp: boolean
  needWaveclearOrRange: boolean
  priority: AllyTeamGapKind[]
  primaryGap?: AllyTeamGapKind
}

export interface BenchHeroGapEvaluation {
  matchedGap?: AllyTeamGapKind
  breaksSoleFrontline: boolean
  compBonus: number
  reasons: string[]
}

// Role hints cover continuous damage and direct ally protection, never personal sustain.
const REPEAT_DAMAGE = new Set([
  '11',
  '13',
  '23',
  '24',
  '30',
  '34',
  '48',
  '69',
  '90',
  '157',
  '200',
  '268',
  '777',
  '887'
])
const ALLY_PROTECTION = new Set([
  '26',
  '43',
  '61',
  '78',
  '89',
  '98',
  '117',
  '147',
  '201',
  '223',
  '235',
  '412',
  '497'
])
const GAP_PRIORITY: AllyTeamGapKind[] = ['frontline', 'engage', 'ad', 'ap', 'waveclear-range']

function playerForHero(
  players: readonly LiveTeamPlayer[],
  heroId: string,
  used: Set<number>
): LiveTeamPlayer | undefined {
  const index = players.findIndex(
    (player, candidateIndex) => !used.has(candidateIndex) && player.heroId === heroId
  )
  if (index < 0) return undefined
  used.add(index)
  return players[index]
}

export function heroTeamCapability(
  bundle: SeedBundle,
  hero: HeroMeta,
  player?: LiveTeamPlayer
): HeroTeamCapability {
  const profile = playerCombatProfile(bundle, hero, player)
  const combat = bundle.heroCombatProfiles?.[hero.id]
  const hasHardCc = combat?.hasHardCc === true
  const observation = combat?.observedCombat
  const isTank = profile.style === 'TANK'
  const isFrontline = isTank || (hero.roles.includes('fighter') && (profile.hasEngage || hasHardCc))
  return {
    heroId: hero.id,
    style: profile.style,
    isTank,
    isFrontline,
    isEngageFrontline: isFrontline && (profile.hasEngage || hasHardCc),
    isAd: profile.style === 'AD',
    isAp: profile.style === 'AP',
    isSustained:
      !isTank &&
      profile.style !== 'SUPPORT' &&
      (hero.roles.includes('marksman') || REPEAT_DAMAGE.has(hero.id)),
    canProtect:
      profile.style === 'SUPPORT' ||
      ALLY_PROTECTION.has(hero.id) ||
      !!(observation && observation[0] >= 500 && observation[4] + observation[5] >= 3000),
    isWaveclearOrRange:
      profile.attackRange >= 500 &&
      (profile.isPoke ||
        hero.roles.includes('marksman') ||
        (hero.roles.includes('mage') && profile.style !== 'SUPPORT'))
  }
}

export function analyzeAllyTeamGaps(
  bundle: SeedBundle,
  allyHeroIds: readonly string[],
  options: { excludeHeroId?: string | null; allyPlayers?: readonly AllyPlayerLiveInfo[] } = {}
): AllyTeamGapReport {
  let skippedSelf = false
  const ids = allyHeroIds.filter((heroId) => {
    if (!skippedSelf && options.excludeHeroId && heroId === options.excludeHeroId) {
      skippedSelf = true
      return false
    }
    return true
  })
  const used = new Set<number>()
  const capabilities = ids.flatMap((heroId) => {
    const hero = bundle.heroes[heroId]
    if (!hero) return []
    const player = options.allyPlayers
      ? playerForHero(options.allyPlayers, heroId, used)
      : undefined
    return [heroTeamCapability(bundle, hero, player)]
  })
  const allyCount = capabilities.length
  const tankCount = capabilities.filter((capability) => capability.isTank).length
  const engageCount = capabilities.filter((capability) => capability.isEngageFrontline).length
  const adCount = capabilities.filter((capability) => capability.isAd).length
  const apCount = capabilities.filter((capability) => capability.isAp).length
  const waveclearOrRangeCount = capabilities.filter(
    (capability) => capability.isWaveclearOrRange
  ).length
  const needFrontline = allyCount >= 2 && tankCount === 0
  const needEngage = allyCount >= 2 && tankCount > 0 && engageCount === 0
  const needAd = allyCount >= 2 && (apCount >= 4 || (apCount >= 3 && adCount === 0))
  const needAp = allyCount >= 2 && (adCount >= 4 || (adCount >= 3 && apCount === 0))
  const needWaveclearOrRange = allyCount >= 4 && waveclearOrRangeCount === 0
  const priority = GAP_PRIORITY.filter((gap) =>
    gap === 'frontline'
      ? needFrontline
      : gap === 'engage'
        ? needEngage
        : gap === 'ad'
          ? needAd
          : gap === 'ap'
            ? needAp
            : needWaveclearOrRange
  )
  return {
    allyCount,
    capabilities,
    needFrontline,
    needEngage,
    needAd,
    needAp,
    needWaveclearOrRange,
    priority,
    primaryGap: priority[0]
  }
}

export function heroMatchesTeamGap(
  bundle: SeedBundle,
  hero: HeroMeta,
  gap: AllyTeamGapKind,
  player?: LiveTeamPlayer
): boolean {
  return matchesCapability(heroTeamCapability(bundle, hero, player), gap)
}

function matchesCapability(capability: HeroTeamCapability, gap: AllyTeamGapKind): boolean {
  if (gap === 'frontline') return capability.isFrontline
  if (gap === 'engage') return capability.isEngageFrontline
  if (gap === 'ad') return capability.isAd
  if (gap === 'ap') return capability.isAp
  return capability.isWaveclearOrRange
}

export function evaluateBenchHeroGapFit(
  bundle: SeedBundle,
  hero: HeroMeta,
  report: AllyTeamGapReport,
  otherAllies: readonly HeroMeta[],
  myHero?: HeroMeta | null,
  otherHasTank = otherAllies.some((ally) => heroTeamCapability(bundle, ally).isTank),
  selfIsTank = myHero && heroTeamCapability(bundle, myHero).isTank
): BenchHeroGapEvaluation {
  const reasons: string[] = []
  let compBonus = 0
  const candidate = heroTeamCapability(bundle, hero)
  const matchedGap = report.priority.find((gap) => matchesCapability(candidate, gap))
  const breaksSoleFrontline = Boolean(
    selfIsTank && !otherHasTank && otherAllies.length >= 3 && !candidate.isTank
  )
  if (matchedGap) {
    const reason =
      matchedGap === 'frontline'
        ? '换后补前排'
        : matchedGap === 'engage'
          ? '换后补开团'
          : matchedGap === 'ad'
            ? '缺AD补物理'
            : matchedGap === 'ap'
              ? '菜刀补法伤'
              : '补手长清线'
    reasons.push(reason)
    compBonus +=
      matchedGap === 'frontline' || matchedGap === 'engage'
        ? 0.022
        : matchedGap === 'waveclear-range'
          ? 0.012
          : 0.02
  }
  if (breaksSoleFrontline) {
    reasons.push('换后无前排')
    compBonus -= 0.014
  } else if (!matchedGap && !otherHasTank && candidate.isTank && otherAllies.length >= 3) {
    reasons.push('换后补前排')
    compBonus += 0.022
  }
  return { matchedGap, breaksSoleFrontline, compBonus, reasons }
}
