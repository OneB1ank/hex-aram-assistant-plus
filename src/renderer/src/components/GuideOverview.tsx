import React, { useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, Diamond, Gem, Star } from 'lucide-react'
import { mostPlayedSkill } from '@shared/mayhem'
import { resolveHeroGuideShoe } from '@shared/heroGuideUtils'
import type { HeroAugmentStat, AugmentMeta, HeroDetailGuide, ItemMeta } from '@shared/types'
import { RARITY_LABEL } from './heroGuideStyles'
import { CatalogIcon, ComboNames, ItemLine, SampleLabel } from './GuideElements'
import {
  type ExplorerStart,
  liftLabel,
  matchingCombos,
  numberLabel,
  overviewGroups,
  rateLabel,
  shortCount,
  styleLabel
} from './guideRows'

interface CatalogProps {
  guide: HeroDetailGuide
  augments: Record<string, AugmentMeta>
  items: Record<string, ItemMeta>
}

export function HeroBanner({
  guide,
  isFavorite,
  onToggleFavorite
}: {
  guide: HeroDetailGuide
  isFavorite: boolean
  onToggleFavorite: () => void
}) {
  const { hero, mayhem: data } = guide
  const combat = data?.combat
  const total = combat ? combat[1] + combat[2] + combat[3] : 0
  return (
    <div className="hb-banner">
      <div className="hb-identity">
        <CatalogIcon src={hero.avatarUrl} label={hero.name} kind="hero" />
        <div>
          <div className="hb-identity-name">
            <h1>{hero.name}</h1>
            <span className="hb-tier">{hero.tier}</span>
            <button
              type="button"
              aria-pressed={isFavorite}
              title={isFavorite ? '取消本命英雄' : '收藏为本命英雄'}
              aria-label={(isFavorite ? '取消收藏' : '收藏') + hero.name}
              onClick={onToggleFavorite}
            >
              <Star size={17} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="hb-subtitle">
            {hero.title}
            <i />
            {hero.alias}
          </div>
        </div>
      </div>
      <div className="hb-facts">
        <div title="国服统计的英雄平滑胜率">
          <small>英雄胜率</small>
          <b>{rateLabel(hero.smoothedWinRate, 2)}</b>
        </div>
        <div>
          <small>胜率排名</small>
          <b>{hero.rank > 0 ? '#' + hero.rank : '—'}</b>
        </div>
        <div title={numberLabel(hero.games) + ' 场'}>
          <small>对局样本</small>
          <b>{shortCount(hero.games)}</b>
        </div>
        {combat && total > 0 && (
          <div
            className="hb-damage"
            title={`ARAMKit · ${numberLabel(combat[0])} 场均值 · 物理 ${combat[1]} / 魔法 ${combat[2]} / 真实 ${combat[3]}`}
          >
            <small>对英雄伤害</small>
            <div className="hb-damage-bar">
              {combat.slice(1, 4).map((n, i) => (
                <i key={i} style={{ width: rateLabel(n / total, 3) }} />
              ))}
            </div>
            <div className="hb-damage-key">
              {['物', '魔', '真'].map((key, i) => (
                <span key={key}>
                  <i />
                  {key} {rateLabel(combat[i + 1] / total, 0)}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

interface OverviewProps extends CatalogProps {
  onOpen: (id: string) => void
  onRank: () => void
  onExplore: (start?: ExplorerStart) => void
  onItem: (item: ItemMeta | null) => void
  onCard: (card: HeroAugmentStat | null) => void
}

function BuildOverview({
  guide,
  items,
  onItem,
  onExplore
}: Pick<OverviewProps, 'guide' | 'items' | 'onItem' | 'onExplore'>) {
  const [style, setStyle] = useState('')
  const routes = guide.mayhem?.general.routes ?? []
  const choices = [...new Set(routes.map((r) => r[0]))]
  const active = routes.find((r) => r[0] === style) ?? routes[0]
  const core = guide.coreBuilds[0]
  const order = active?.[1] ?? core?.items ?? []
  const ordered = !!active || !!core?.ordered
  const footwear = active && guide.mayhem?.routeBoots?.[order.join('-')]
  const shoe =
    footwear && items[footwear[0]]
      ? { item: items[footwear[0]], observed: true }
      : resolveHeroGuideShoe(guide, items)
  const skill = mostPlayedSkill(guide.mayhem?.skills ?? [])
  const spells = guide.bestSpells[0]
  return (
    <section className="hb-section hb-build">
      <div className="hb-section-heading">
        <div>
          <h2>{ordered ? '核心出装顺序' : '核心三件套'}</h2>
          {active && choices.length > 1 ? (
            <label className="hb-select">
              <span>{styleLabel(active[0])}路线</span>
              <ChevronDown size={14} />
              <select
                aria-label="切换出装路线"
                value={active[0]}
                onChange={(e) => setStyle(e.currentTarget.value)}
              >
                {choices.map((k) => (
                  <option key={k} value={k}>
                    {styleLabel(k)}路线
                  </option>
                ))}
              </select>
            </label>
          ) : active ? (
            <small>{styleLabel(active[0])}路线</small>
          ) : null}
        </div>
        {order.length > 0 && (
          <div
            className="hb-route-caption"
            title={
              active
                ? '排除与强化高度绑定的装备，按完成这三件的场次排序。可在完整出装切换口径。'
                : '国服核心组合观测数据'
            }
          >
            <small>
              {active ? 'ARAMKit' : '国服'} · {numberLabel(active?.[2] ?? core.games)} 场
            </small>
            <b>{rateLabel(active?.[3] ?? core.winRate, 2)}</b>
          </div>
        )}
      </div>
      {order.length ? (
        <div className="hb-build-body">
          <ItemLine ids={order} ordered={ordered} items={items} onItem={onItem} />
          {shoe && (
            <div
              className="hb-shoes"
              title={
                footwear
                  ? `ARAMKit · 在这条三件套中搭配此鞋的样本 ${numberLabel(footwear[1])} 场 · ${rateLabel(footwear[2], 2)}${footwear[1] < 500 ? ' · 小样本' : ''}`
                  : active
                    ? '来自英雄整体数据，缺少这条路线的鞋子样本'
                    : undefined
              }
            >
              <small>{footwear ? '路线常用鞋' : shoe.observed ? '英雄常用鞋' : '参考鞋履'}</small>
              <ItemLine
                ids={[shoe.item.id]}
                items={items}
                ordered={false}
                onItem={onItem}
                compact
              />
            </div>
          )}
        </div>
      ) : (
        <p className="hb-blank">当前数据集暂未收录核心装备。</p>
      )}
      <div className="hb-prep">
        {spells && (
          <div title={`国服 · ${numberLabel(spells.games)} 场 · ${rateLabel(spells.winRate)}`}>
            <small>召唤师技能</small>
            <b>{spells.label}</b>
          </div>
        )}
        {skill && (
          <div
            title={`ARAMKit 收录顺序中样本最多 · ${numberLabel(skill[1])} 场 · 选择率 ${rateLabel(skill[3])}`}
          >
            <small>加点参考</small>
            <b>{skill[0].split('>').join('  ›  ')}</b>
            <small>占 {rateLabel(skill[3])}</small>
          </div>
        )}
        <small className="hb-sample-tip">
          {ordered ? '仅统计完成三件的对局' : '组合无先后顺序'}
        </small>
        {guide.mayhem && (
          <button
            type="button"
            className="hb-link hb-open-items"
            onClick={() => onExplore({ initialPurchases: true, initialStyle: style || undefined })}
          >
            完整出装 <ArrowRight size={15} />
          </button>
        )}
      </div>
    </section>
  )
}

export function GuideOverview({
  guide,
  augments,
  items,
  onOpen,
  onExplore,
  onRank,
  onCard,
  onItem
}: OverviewProps) {
  const groups = useMemo(() => overviewGroups(guide, augments), [guide, augments])
  const data = guide.mayhem
  const combos = data ? matchingCombos(data, []) : []
  const featured = ([2, 3] as const).map((n) => combos.find((c) => c.ids.length === n))
  return (
    <div className="hb-content hb-overview" data-view="overview">
      <BuildOverview guide={guide} items={items} onItem={onItem} onExplore={onExplore} />
      <section className="hb-section hb-picks">
        <div className="hb-section-heading">
          <div>
            <h2>强化优选</h2>
            <small>国服 · 单卡平滑胜率</small>
          </div>
          <button type="button" className="hb-link" onClick={onRank}>
            全部 {guide.augments.length} 个 <ArrowRight size={15} />
          </button>
        </div>
        <div className="hb-pick-grid">
          {groups.map(({ rarity, rows }) => (
            <div className={'hb-pick-group hb-' + rarity} key={rarity}>
              <h3>
                {rarity === 'prismatic' ? (
                  <Gem size={15} />
                ) : (
                  <Diamond size={14} fill="currentColor" />
                )}
                {RARITY_LABEL[rarity]}
              </h3>
              {rows.map((row) => {
                const meta = augments[row.augmentId]
                return (
                  <button
                    type="button"
                    key={meta.id}
                    className="hb-pick"
                    aria-label={meta.name + '，查看强化百科'}
                    onClick={() => {
                      onCard(null)
                      onOpen(meta.id)
                    }}
                    onMouseEnter={() => onCard(row)}
                    onMouseLeave={() => onCard(null)}
                    onFocus={() => onCard(row)}
                    onBlur={() => onCard(null)}
                  >
                    <CatalogIcon src={meta.iconUrl} label={meta.name} />
                    <span>{meta.name}</span>
                    <strong title={`相对英雄基准 ${liftLabel(row.deltaWinRate)} 个百分点`}>
                      {rateLabel(row.smoothedWinRate)}
                    </strong>
                  </button>
                )
              })}
              {!rows.length && <p className="hb-blank">暂无 3,000 场以上的优选记录</p>}
            </div>
          ))}
        </div>
      </section>
      {data && (
        <section className="hb-section hb-featured">
          <div className="hb-section-heading">
            <div>
              <h2>常见联动</h2>
              <small>按已收录组合场次排列</small>
            </div>
            <button type="button" onClick={() => onExplore()} className="hb-link">
              下一张选什么 <ArrowRight size={15} />
            </button>
          </div>
          <div className="hb-featured-grid">
            {featured.map(
              (c) =>
                c && (
                  <button
                    type="button"
                    key={c.source}
                    onClick={() => onExplore({ initialCards: c.ids })}
                  >
                    <small>
                      {c.source} · {c.ids.length === 2 ? '双卡' : '全球三卡'}
                    </small>
                    <ComboNames ids={c.ids} augments={augments} />
                    <SampleLabel games={c.games} rate={c.rate} />
                  </button>
                )
            )}
            {!combos.length && (
              <p className="hb-blank">本英雄暂未收录组合，仍可查询各轮次与装备样本。</p>
            )}
          </div>
        </section>
      )}
      <div className="hb-notes">
        <span>
          {guide.samples?.patch ?? data?.source.patch} · {guide.samples?.modeLabel ?? '常规'}
          海克斯大乱斗
        </span>
        {data && (
          <span>
            ARAMKit {data.source.kitDate}　/　ARAMGG · PEARLJAM {data.source.trioDate}
          </span>
        )}
        <span>各来源独立统计，胜率受阵容和成装进度影响</span>
      </div>
    </div>
  )
}
