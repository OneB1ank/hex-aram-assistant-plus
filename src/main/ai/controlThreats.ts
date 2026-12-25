import type { EffectiveBuildStyle, GameLiveState } from '@shared/types'
import type { PlayerCombatProfile } from './teamCompAnalyzer'

// Conservative list of champions with stuns, roots, fears, taunts, charms or sleep.
// Do not infer tenacity value from engage, slows or airborne effects alone.
const REDUCIBLE = new Set([
  '1',
  '3',
  '4',
  '7',
  '9',
  '13',
  '16',
  '19',
  '20',
  '22',
  '24',
  '25',
  '26',
  '28',
  '32',
  '33',
  '34',
  '35',
  '37',
  '39',
  '43',
  '44',
  '45',
  '50',
  '51',
  '56',
  '57',
  '58',
  '60',
  '63',
  '67',
  '69',
  '74',
  '77',
  '78',
  '80',
  '85',
  '89',
  '92',
  '98',
  '99',
  '101',
  '103',
  '106',
  '107',
  '110',
  '111',
  '112',
  '113',
  '117',
  '120',
  '127',
  '134',
  '142',
  '143',
  '147',
  '150',
  '164',
  '201',
  '202',
  '222',
  '233',
  '234',
  '235',
  '245',
  '246',
  '427',
  '497',
  '498',
  '518',
  '523',
  '526',
  '555',
  '711',
  '800',
  '875',
  '876',
  '910'
])
// Warwick also has a fear. Only QSS can cleanse his suppression among the options below.
const SUPPRESSION = new Set(['19', '72', '90'])
export function analyzeControl(enemies: PlayerCombatProfile[]) {
  return {
    reducible: enemies.filter((p) => REDUCIBLE.has(p.heroId)).map((p) => p.name),
    suppression: enemies.filter((p) => SUPPRESSION.has(p.heroId)).map((p) => p.name)
  }
}

export interface ControlCounter {
  itemId: string
  summary: string
  reason: string
  points: number
}

export function controlCounter(
  control: ReturnType<typeof analyzeControl>,
  style: EffectiveBuildStyle,
  state: GameLiveState,
  allyHasCleanse: boolean
): ControlCounter | undefined {
  const { reducible, suppression } = control
  const names = reducible.slice(0, 2).join('/')
  const owned = state.currentItemIds
  if (style === 'SUPPORT') {
    if (reducible.length < 3 || allyHasCleanse || owned.includes('3222')) return
    return {
      itemId: '3222',
      summary: '用米凯尔帮队友解控',
      reason: '针对 ' + names + ' 等人的控制，米凯尔可救队友，不能解除压制或浮空',
      points: 14
    }
  }
  if (style === 'TANK' || owned.some((id) => ['3102', '3139', '3140', '3814'].includes(id))) return
  if (suppression.length && style.startsWith('AD_')) {
    return {
      itemId: '3139',
      summary: '用水银主动解除压制',
      reason:
        '针对 ' +
        suppression.join('/') +
        ' 的压制，先做水银饰带，受控后主动解除，水银鞋无法缩短压制',
      points: 24
    }
  }
  if (reducible.length < 3 && !suppression.length) return
  if (style === 'AP' || style === 'AD_CASTER') {
    const threat = suppression.length ? suppression.join('/') : names
    return {
      itemId: style === 'AP' ? '3102' : '3814',
      summary: '用法术护盾挡先手',
      reason: '防 ' + threat + ' 先手，法术护盾只能挡一次技能，注意先被消耗破盾',
      points: 12
    }
  }
  return {
    itemId: '3139',
    summary: '用水银主动解除控制',
    reason: '针对 ' + names + ' 等人的控制，水银可主动解除，浮空除外',
    points: 14
  }
}
