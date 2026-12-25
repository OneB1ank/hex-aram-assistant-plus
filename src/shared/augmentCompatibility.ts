import type { AugmentMeta, DatasetMetadata } from './types'
import { mayhemDescription } from './mayhemPatch'

type Version = Pick<DatasetMetadata, 'patch' | 'mode'>

const NON_ULT_EXCLUSION_RE = /回归基本功|终极九头蛇|舞会女王/
const ULT_DEPENDENT_AUGMENT_IDS = new Set([
  '1011',
  '1088',
  '1112',
  '1194',
  '1211',
  '1344',
  '1349',
  '1413',
  '3055',
  '3118'
])
const ULT_DEPENDENT_AUGMENT_RE =
  /(?<!非)终极技能|施放终极|大招|终极刷新|终极唤醒|终极循环|终极不可阻挡|奥术公理|你摸不到|精怪魔法|杀戮时间到了|最终形态|和我一起困在这里/

export function isUltDependentAugment(meta: AugmentMeta, dataset?: Version): boolean {
  if (NON_ULT_EXCLUSION_RE.test(meta.name)) return false
  if (ULT_DEPENDENT_AUGMENT_IDS.has(meta.id)) return true
  // Raw offline bundles may still describe the old ultimate trigger.
  const desc = mayhemDescription(dataset, meta)
  if (meta.id === '2134' && !desc) return true
  return ULT_DEPENDENT_AUGMENT_RE.test(`${meta.name} ${desc}`)
}

function disablesUltimate(card: AugmentMeta) {
  return card.id === '1004' || card.name.includes('回归基本功')
}

function convertsToMagic(card: AugmentMeta) {
  return card.id === '1205' || card.name.includes('物理转魔法')
}

function convertsToPhysical(card: AugmentMeta) {
  return card.id === '1206' || card.name.includes('魔法转物理')
}

/** Keep the guide and the in-match adviser on the same version-aware exclusions. */
export function hardAugmentConflict(
  picked: readonly AugmentMeta[],
  candidate: AugmentMeta,
  dataset?: Version
): 'ultimate' | 'conversion' | undefined {
  if (
    (picked.some(disablesUltimate) && isUltDependentAugment(candidate, dataset)) ||
    (disablesUltimate(candidate) && picked.some((card) => isUltDependentAugment(card, dataset)))
  )
    return 'ultimate'
  if (
    (picked.some(convertsToMagic) && convertsToPhysical(candidate)) ||
    (picked.some(convertsToPhysical) && convertsToMagic(candidate))
  )
    return 'conversion'
}
