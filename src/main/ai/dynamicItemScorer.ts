import type {
  DynamicBuildStep,
  EffectiveBuildStyle,
  GameLiveState,
  SeedBundle
} from '@shared/types'
import type { GlobalMatchContext } from './matchContext'
import {
  AUGMENT_MECHANICS,
  deriveAugmentMechanics,
  type AugmentMechanic,
  type AugmentMechanicsIndex
} from './augmentMechanicsIndex'
import {
  buildItemFeatureIndex,
  ITEM_FEATURES,
  type ItemFeature,
  type ItemFeatureVector
} from './itemFeatureIndex'
import { itemFitsStyle } from '../data/boundItemSelection'
import {
  createItemEligibility,
  completedItemIds,
  ownsItemOrEvolution,
  type ItemEligibility
} from './itemConstraints'
import { hasConfidentHeroItem, heroItemScore } from './heroItemPool'
import { augmentEffect } from './augmentItemRules'
import type { ControlCounter } from './controlThreats'
import { ANTI_HEAL, CLOSE_COMBAT_RANGED_IDS } from './teamCompAnalyzer'
import { cnRate } from '../data/cnPriorCalibration'

export interface UtilityWeights {
  hero: number
  augment: number
  matchup: number
  ally: number
  slot: number
}
export interface ScoredItem {
  itemId: string
  score: number
  weights: UtilityWeights
  sourceTag: DynamicBuildStep['sourceTag']
  reason: string
  topAugmentId?: string
}
export interface DynamicScorerInput {
  bundle: SeedBundle
  state: GameLiveState
  context: GlobalMatchContext
  style: EffectiveBuildStyle
  candidateIds: readonly string[]
  requiredIds?: readonly string[]
  preferredIds?: readonly string[]
  preferredAugmentItems?: readonly { itemId: string; augmentId: string }[]
  contextualIds?: readonly string[]
  priorityIds?: readonly string[]
  control?: ControlCounter
  baselineIds?: readonly string[]
  purchase?: import('@shared/mayhem').PurchaseChoice
  take?: number
  eligible?: ItemEligibility
}

type FeatureLinks = Partial<Record<AugmentMechanic, Partial<Record<ItemFeature, number>>>>
const LINKS: FeatureLinks = {
  itemHaste: { activeOrProcCd: 1, haste: 0.2 },
  spellCrit: { crit: 0.8, ap: 0.25, magicPenPct: 0.2 },
  critAttack: { crit: 0.8, attackSpeed: 0.25, ad: 0.2 },
  onHitAttackSpeed: { onHit: 0.7, attackSpeed: 0.7, ad: 0.2 },
  burnDot: { burn: 1, maxHpDamage: 0.3, ap: 0.2 },
  manaScale: { mana: 0.8, ap: 0.25, ad: 0.2 },
  healthScale: { health: 0.8, maxHpDamage: 0.3, armor: 0.2 },
  healShield: { healShieldPower: 0.7, spellvamp: 0.45, lifesteal: 0.35 },
  abilityHaste: { haste: 0.8, mana: 0.15 },
  sheenWeave: { sheen: 1, ad: 0.3, ap: 0.25 },
  resistScale: { armor: 0.55, mr: 0.55, health: 0.25 },
  lethalityBurst: { lethality: 0.7, armorPenPct: 0.55, magicPenPct: 0.2, ad: 0.2 },
  vampSustain: { lifesteal: 0.7, spellvamp: 0.7 },
  statConversion: { ad: 0.45, ap: 0.45, crit: 0.2 },
  apScale: { ap: 0.6, magicPenPct: 0.25 },
  adScale: { ad: 0.6, armorPenPct: 0.2 }
}
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

function prepareHeroWeight(
  bundle: SeedBundle,
  heroId: string,
  id: string,
  coreIds: readonly string[],
  confident: boolean,
  fitsActiveStyle: boolean
) {
  const heroGames = bundle.heroes[heroId]?.games ?? 0
  const sample = (bundle.heroItems[heroId] ?? []).find((row) => row[0] === id)
  const itemGames = sample?.[1] ?? 0
  const inCore = coreIds.includes(id)
  const itemShare = itemGames / Math.max(1, heroGames)
  const coreBonus = inCore ? 10 : 0
  const adoptionBonus =
    confident && fitsActiveStyle ? Math.min(5, Math.sqrt(Math.min(1, itemShare)) * 8) : 0
  const observedBonus = confident ? 3 : 0
  const observedScore = heroItemScore(bundle, heroId, id) * 30
  return (baselineId: string | undefined, explicitOverride: boolean): number => {
    const firstItemBonus = baselineId ? Math.min(6, itemShare * 8) : 0
    const baselineBonus = id === baselineId ? 14 : 0
    const offPoolPenalty = heroGames >= 5000 && !confident && !inCore && !explicitOverride ? -10 : 0
    return clamp(
      observedScore +
        coreBonus +
        baselineBonus +
        observedBonus +
        adoptionBonus +
        firstItemBonus +
        offPoolPenalty,
      0,
      baselineId ? 48 : 32
    )
  }
}

/** Mild role preferences never override a hero's measured core pool. */
function casterRoleWeight(input: DynamicScorerInput, id: string, f: ItemFeatureVector): number {
  const hero = input.context.myHero
  if (input.style !== 'AD_CASTER' || !hero) return 0
  const common = hasConfidentHeroItem(input.bundle, hero.id, id)
  if (hero.roles.includes('assassin') && !hero.roles.includes('fighter')) {
    return f.lethality * 2 - (!common && f.health > 0 && f.lethality === 0 ? 2 : 0)
  }
  return hero.roles.includes('fighter') && !common && f.lethality > 0 && f.health === 0 ? -4 : 0
}

// Keep the original mechanic order for reproducible ties. Equipment and
// observed samples are unchanged while picking the five slots, saturation isn't.
const featureLinks = AUGMENT_MECHANICS.map((mechanic) => ({
  mechanic,
  links: Object.entries(LINKS[mechanic] ?? {}) as [ItemFeature, number][]
})).filter((row) => row.links.length)

function prepareAugmentWeight(
  input: DynamicScorerInput,
  id: string,
  features: ItemFeatureVector,
  mechanics: AugmentMechanicsIndex
) {
  const heroId = input.context.myHero?.id ?? input.state.myHeroId ?? ''
  const preferredIds = new Set(
    input.preferredAugmentItems?.filter((row) => row.itemId === id).map((row) => row.augmentId)
  )
  const fallbackBonus = !preferredIds.size && input.preferredIds?.includes(id) ? 12 : 0
  const active = new Set([...input.state.pickedAugmentIds, ...preferredIds])
  const sources = Array.from(active, (augmentId) => {
    const vector = mechanics[augmentId]
    const terms: { feature: ItemFeature; product: number }[] = []
    if (vector)
      for (const { mechanic, links } of featureLinks) {
        if (!vector[mechanic]) continue
        for (const [feature, coefficient] of links) {
          const product = vector[mechanic] * (features[feature] ?? 0) * coefficient
          if (product) terms.push({ feature, product })
        }
      }
    const effect = augmentEffect(input.bundle, augmentId)
    const required = [...(effect.requiredItems ?? []), ...(effect.anyOfItems ?? [])].includes(id)
    const heroPrior = input.bundle.heroes[heroId]?.smoothedWinRate ?? 0.5
    let empirical = (input.bundle.heroAugmentItems[heroId]?.[augmentId] ?? [])
      .filter((row) => row[0] === id && row[2] >= 20)
      .reduce(
        (best, row) =>
          Math.max(
            best,
            ((14 * row[2]) / (row[2] + 80)) *
              clamp(
                (cnRate(
                  input.bundle,
                  `augment-item:${heroId}:${augmentId}:${id}`,
                  row[3] / row[2]
                ) -
                  heroPrior) *
                  7,
                0,
                1
              )
          ),
        0
      )
    // Fall back to CN crowdsourced style-level augment-item observations when hero-level sample is still sparse.
    if (empirical === 0) {
      const styleRow = input.bundle.styleAugmentItems?.[input.style]?.[augmentId]?.find(
        (row) => row[0] === id && row[1] >= 20
      )
      if (styleRow) {
        const [, styleGames, styleWins] = styleRow
        const styleWr = styleWins / styleGames
        empirical =
          ((10 * styleGames) / (styleGames + 140)) * clamp((styleWr - heroPrior) * 6, 0, 1)
      }
    }

    return { augmentId, terms, required, empirical, preferred: preferredIds.has(augmentId) }
  })
  return (saturation: ItemFeatureVector): { score: number; topAugmentId?: string } => {
    const contributions = sources.map((row) => {
      let raw = 0
      for (const term of row.terms)
        raw += term.product * Math.max(0.3, 1 - saturation[term.feature] * 0.55)
      return {
        augmentId: row.augmentId,
        preferred: row.preferred,
        score: raw * 7 + (row.required ? 14 : 0) + row.empirical + (row.preferred ? 12 : 0)
      }
    })
    if (contributions.length > 1) contributions.sort((a, b) => b.score - a.score)
    const attributed = contributions.find((row) =>
      preferredIds.size ? row.preferred : row.score > 0
    )
    return {
      score: clamp(
        contributions.reduce((sum, row) => sum + row.score, fallbackBonus),
        0,
        38
      ),
      topAugmentId: attributed?.augmentId
    }
  }
}

function augmentSaturation(
  input: DynamicScorerInput,
  mechanics: AugmentMechanicsIndex
): Partial<ItemFeatureVector> {
  const signals: Partial<ItemFeatureVector> = {}
  for (const id of input.state.pickedAugmentIds) {
    const meta = input.bundle.augments[id]
    const text = `${meta?.name} ${meta?.desc}`
    for (const [feature, pattern] of [
      ['crit', /暴击几率/],
      ['haste', /技能急速/],
      ['health', /最大生命值/]
    ] as const) {
      if (pattern.test(text) && mechanics[id])
        signals[feature] = Math.min(0.6, (signals[feature] ?? 0) + 0.2)
    }
  }
  return signals
}

function matchupWeight(
  input: DynamicScorerInput,
  f: ItemFeatureVector,
  id: string,
  slot: number
): number {
  const { threatRadar: radar, team } = input.context
  let score = input.control?.itemId === id && slot > 0 ? input.control.points : 0
  if (
    input.context.penetrationFrontlines.length >= 2 ||
    (radar.enemyHeartsteelCount ?? 0) >= 2 ||
    (radar.enemyHealthStackers ?? 0) >= 2 ||
    input.context.relevantResistance
  ) {
    const penScore =
      input.style === 'AP'
        ? f.magicPenPct * 8
        : styleIsAd(input.style)
          ? f.armorPenPct * 8 +
            (input.context.myHero?.damageType === 'MIXED' ? f.magicPenPct * 3 : 0)
          : Math.max(f.armorPenPct, f.magicPenPct) * 5
    score += f.maxHpDamage * 9 + penScore + f.onHit * 2
    // Resistance bought by a carry matters even without a second tank.
    if (slot > 0 && input.context.relevantResistance) {
      if (input.style === 'AP') score += f.magicPenPct * 8
      if (styleIsAd(input.style)) score += f.armorPenPct * 8
    }
  } else if (radar.enemyTankCount === 0) score += f.lethality * 8 + f.crit * 4 - f.maxHpDamage * 5
  if (f.antiHeal && team.allyAntiHealNames.length === 0) {
    if (radar.enemyHealThreat >= 2) score += f.antiHeal * (radar.enemyHealThreat >= 3 ? 22 : 14)
    else if (slot > 0 && team.highPriorityHealer) score += f.antiHeal * 10
  }
  if (
    styleIsAd(input.style) &&
    input.context.enemyShieldThreat >= 2 &&
    team.allyAntiShieldNames.length === 0
  ) {
    score += f.antiShield * 18
  }
  const heroIdForRange = input.context.myHero?.id ?? input.state.myHeroId ?? ''
  const heroRange =
    input.state.liveStats?.stats.attackRange ??
    input.bundle.heroCombatProfiles?.[heroIdForRange]?.attackRange ??
    (input.style === 'TANK' ? 175 : 500)
  const isFrontlineDefenseProfile =
    input.style === 'TANK' ||
    heroRange < 350 ||
    (input.style === 'AD_CASTER' &&
      input.context.myHero?.roles.includes('fighter') === true &&
      !input.context.myHero.roles.includes('assassin'))
  const resistWeight = isFrontlineDefenseProfile ? 20 : slot < 2 ? 3 : 8
  const offResistPenalty = isFrontlineDefenseProfile ? 2 : 0.5
  const resistHealthBonus = isFrontlineDefenseProfile ? 3 : 0.5
  if (radar.enemyApRatio >= 0.62)
    score += f.mr * resistWeight + f.health * resistHealthBonus - f.armor * offResistPenalty
  if (radar.enemyApRatio <= 0.38)
    score += f.armor * resistWeight + f.health * resistHealthBonus - f.mr * offResistPenalty
  if (input.context.fedBoss) {
    const bossDamageType = input.context.fedBossHero?.damageType
    score +=
      bossDamageType === 'AP'
        ? f.mr * 5
        : bossDamageType === 'AD'
          ? f.armor * 5
          : f.armor * 2.5 + f.mr * 2.5
  }
  const heroId = input.context.myHero?.id ?? input.state.myHeroId ?? ''
  if (
    input.context.meleeBrawlLobby &&
    input.context.selfHpStackEligible &&
    ['3084', '3748', '2501', '2502'].includes(id) &&
    (input.style === 'TANK' ||
      input.context.myHero?.roles.some((role) => role === 'tank' || role === 'fighter') ||
      CLOSE_COMBAT_RANGED_IDS.has(heroId) ||
      hasConfidentHeroItem(input.bundle, heroId, '3084'))
  )
    score += id === '3084' ? 8 : 6
  if (input.context.heavyPokeLobby && (input.style === 'TANK' || input.context.selfShortRange)) {
    if (id === '3084') score -= 6
    if (id === '3083') score += 7
  }
  return clamp(score, -6, 26)
}

function styleIsAd(style: EffectiveBuildStyle): boolean {
  return style.startsWith('AD_')
}

function allyWeight(input: DynamicScorerInput, f: ItemFeatureVector): number {
  const { team, effectiveStyle } = input.context
  let score = 0
  if (team.allyAntiHealNames.length && f.antiHeal) score -= 8
  if (team.allyAntiShieldNames.length && f.antiShield) score -= 6
  if ((effectiveStyle === 'SUPPORT' || effectiveStyle === 'TANK') && team.allyFedCarry) {
    score += f.healShieldPower * 6 + f.activeOrProcCd * 4
  }
  if (input.context.allyApCount >= 4 && effectiveStyle === 'AP') score += f.magicPenPct * 4
  if (input.context.allyAdCount >= 4 && effectiveStyle.startsWith('AD_')) score += f.armorPenPct * 4
  return clamp(score, -8, 10)
}

function slotWeight(slot: number, f: ItemFeatureVector): number {
  if (slot === 0)
    return clamp(
      f.standaloneStarter * 12 +
        f.attackSpeed * 3 +
        f.haste * 2 +
        f.lifesteal * 2 -
        f.multiplierCap * 18,
      -18,
      12
    )
  if (slot === 1)
    return clamp(
      f.antiHeal * 5 +
        f.antiShield * 5 +
        f.maxHpDamage * 3 +
        Math.max(f.armorPenPct, f.magicPenPct) * 3,
      -4,
      10
    )
  if (slot === 2 || slot === 3)
    return clamp(f.multiplierCap * 10 + Math.max(f.armorPenPct, f.magicPenPct) * 3, -3, 12)
  return clamp(f.armor * 2 + f.mr * 2 + f.health * 2 + f.activeOrProcCd * 2, -4, 10)
}

function explanation(
  row: UtilityWeights,
  input: DynamicScorerInput,
  id: string,
  topAugmentId?: string
): Pick<ScoredItem, 'sourceTag' | 'reason'> {
  const { threatRadar: radar } = input.context
  if (
    id === '6695' &&
    input.contextualIds?.includes(id) &&
    input.context.enemyShieldThreat >= 2 &&
    input.context.team.allyAntiShieldNames.length === 0
  ) {
    return { sourceTag: '打坦穿透', reason: '敌方护盾较多，优先破盾' }
  }
  if (id === '3143' && input.contextualIds?.includes(id) && input.context.enemyCritThreats >= 2) {
    return { sourceTag: '防秒抗性', reason: '敌方暴击威胁高，优先减伤' }
  }
  if (input.requiredIds?.includes(id)) {
    const name = input.bundle.augments[topAugmentId ?? '']?.name ?? '已选海克斯'
    return { sourceTag: '海克斯变阵', reason: `【${name.slice(0, 8)}】任务装备优先` }
  }
  if (input.preferredIds?.includes(id)) {
    const name = input.bundle.augments[topAugmentId ?? '']?.name ?? '已选海克斯'
    return { sourceTag: '海克斯变阵', reason: `【${name.slice(0, 8)}】机制协同` }
  }
  if (row.augment >= Math.max(row.matchup, row.ally, row.hero, row.slot) && row.augment > 0) {
    const name = input.bundle.augments[topAugmentId ?? '']?.name ?? '已选海克斯'
    return { sourceTag: '海克斯变阵', reason: `【${name.slice(0, 8)}】机制适配` }
  }
  if (row.matchup >= Math.max(row.hero, row.augment, row.ally, row.slot) && row.matchup > 0) {
    if (
      radar.enemyHealThreat >= 2 &&
      input.context.team.allyAntiHealNames.length === 0 &&
      input.bundle.itemConstraints?.[id]?.hasAntiHeal
    ) {
      return { sourceTag: '重伤克制', reason: `敌方强回复，补重伤` }
    }
    if (
      styleIsAd(input.style) &&
      input.context.enemyShieldThreat >= 2 &&
      /护盾.{0,8}(?:降低|削减|摧毁|穿透)|(?:降低|削减|摧毁|穿透).{0,8}护盾/.test(
        input.bundle.items[id]?.fullDesc ?? ''
      )
    ) {
      return { sourceTag: '打坦穿透', reason: '敌方护盾较多，优先破盾' }
    }
    if (radar.enemyTankCount >= 2) return { sourceTag: '打坦穿透', reason: '敌方前排较多，补穿透' }
    return {
      sourceTag: '防秒抗性',
      reason: radar.enemyApRatio > 0.5 ? '敌方法伤偏高，补魔抗' : '敌方物伤偏高，补护甲'
    }
  }
  if (row.ally > Math.max(row.hero, row.augment, row.matchup, row.slot))
    return { sourceTag: '团队补位', reason: '补强团队保护与协同' }
  return {
    sourceTag: '常规核心',
    reason: input.bundle.items[id]?.brief.slice(0, 24) || '英雄合法核心参考'
  }
}

export function scoreDynamicItemPool(input: DynamicScorerInput): ScoredItem[] {
  const { bundle, state, context, style } = input
  const heroId = context.myHero?.id ?? state.myHeroId ?? ''
  const features = buildItemFeatureIndex(bundle)
  // Only picked and explicitly mapped augments can affect this plan.
  const activeIds = new Set(state.pickedAugmentIds)
  for (const row of input.preferredAugmentItems ?? []) activeIds.add(row.augmentId)
  const mechanics: Record<string, ReturnType<typeof deriveAugmentMechanics>> = {}
  for (const id of activeIds) {
    const meta = bundle.augments[id]
    if (meta) mechanics[id] = deriveAugmentMechanics(meta)
  }
  const eligible = input.eligible ?? createItemEligibility(bundle, state)
  const candidates = [...new Set(input.candidateIds)]
  const routeIds = [...new Set([...context.route.itemIds, ...(input.baselineIds ?? [])])]
  const granted = augmentSaturation(input, mechanics)
  const required = input.requiredIds ?? []
  const owned = completedItemIds(bundle, state.currentItemIds)
  const purchase = input.purchase
  const pending = purchase?.order?.slice(owned.length) ?? []
  const used = [...state.currentItemIds]
  const results: ScoredItem[] = []
  const limit = Math.min(candidates.length, Math.max(0, input.take ?? 5))
  if (limit === 0) return []
  const pool = candidates.flatMap((id) => {
    if (!bundle.items[id] || ownsItemOrEvolution(bundle, used, id) || !eligible(id)) return []
    const vector = features[id]
    const fits = itemFitsStyle(bundle, id, style, true)
    const confident = hasConfidentHeroItem(bundle, heroId, id)
    const mandatory = required.includes(id)
    const preferred = input.preferredIds?.includes(id) === true
    const priority = input.priorityIds?.includes(id) === true
    const explicit =
      mandatory || preferred || priority || input.contextualIds?.includes(id) === true
    const compatible = explicit || fits || confident || context.route.itemIds.includes(id)
    if (!compatible && !pending.includes(id)) return []
    const late =
      vector.multiplierCap >= 0.85 || vector.armorPenPct >= 0.85 || vector.magicPenPct >= 0.85
    const firstAllowed = !late || mandatory || preferred || input.baselineIds?.[0] === id
    return [
      {
        id,
        vector,
        fits,
        explicit,
        compatible,
        firstAllowed,
        priority,
        checkAntiHeal: !mandatory && ANTI_HEAL.has(id),
        hero: prepareHeroWeight(bundle, heroId, id, routeIds, confident, fits),
        role: casterRoleWeight(input, id, vector),
        ally: allyWeight(input, vector),
        augment: prepareAugmentWeight(input, id, vector, mechanics)
      }
    ]
  })
  const planned: string[] = []
  for (let index = 0; index < limit; index++) {
    const slot = Math.min(4, owned.length + index)
    const predicted = planned.every((id, j) => id === pending[j]) ? pending[index] : undefined
    const legal = pool.filter((candidate) => {
      const { id } = candidate
      if (slot === 0 && !candidate.firstAllowed) return false
      if (!candidate.compatible && predicted !== id) return false
      if (
        candidate.checkAntiHeal &&
        used.some(
          (other) => ANTI_HEAL.has(other) && !bundle.itemRecipes?.[id]?.from.includes(other)
        )
      )
        return false
      return !ownsItemOrEvolution(bundle, planned, id) && eligible(id, planned)
    })
    if (!legal.length) break
    const requiredId = required.find((id) => legal.some((candidate) => candidate.id === id))
    // All candidates in a slot see the same owned items. Recompute only
    // after the chosen item is appended to used.
    const saturation = {} as ItemFeatureVector
    for (const key of ITEM_FEATURES) {
      let peak = 0
      for (const old of used) peak = Math.max(peak, features[old]?.[key] ?? 0)
      saturation[key] = Math.min(1.6, (granted[key] ?? 0) + peak)
    }
    // Keep only the best item. Earlier unmet quest requirements take priority.
    let chosen:
      | { id: string; score: number; weights: UtilityWeights; topAugmentId?: string }
      | undefined
    for (const candidate of legal) {
      const { id, vector } = candidate
      if (requiredId && id !== requiredId) continue
      const augment = candidate.augment(saturation)
      const explicit = candidate.explicit || predicted === id
      const weights: UtilityWeights = {
        hero:
          candidate.hero(slot === 0 ? input.baselineIds?.[0] : undefined, explicit) -
          (candidate.fits ? 0 : explicit ? 4 : 8) +
          candidate.role,
        augment: augment.score,
        matchup: matchupWeight(input, vector, id, slot) + (candidate.priority ? 6 : 0),
        ally: candidate.ally,
        slot:
          slotWeight(slot, vector) +
          (id === predicted && purchase
            ? ((purchase.augmentId ? 13 : 6) * purchase.games) / (purchase.games + 1200)
            : 0)
      }
      const score = weights.hero + weights.augment + weights.matchup + weights.ally + weights.slot
      if (
        !chosen ||
        score > chosen.score ||
        (score === chosen.score && id.localeCompare(chosen.id) < 0)
      ) {
        chosen = { id, weights, score, topAugmentId: augment.topAugmentId }
      }
    }
    if (!chosen) break
    planned.push(chosen.id)
    used.push(chosen.id)
    const reason = explanation(chosen.weights, input, chosen.id, chosen.topAugmentId)
    results.push({
      itemId: chosen.id,
      score: Math.round(chosen.score * 100) / 100,
      weights: chosen.weights,
      topAugmentId: chosen.topAugmentId,
      ...reason
    })
  }
  return results
}
