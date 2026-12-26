import React, { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { AugmentMeta, AugmentRarity } from '@shared/types'
import type { MayhemGuide } from '@shared/mayhem'
import { hardAugmentConflict } from '@shared/augmentCompatibility'
import { RARITY_LABEL } from './heroGuideStyles'
import { CatalogIcon, SampleLabel } from './GuideElements'
import { nextAugments } from './nextAugments'

interface Props {
  data: MayhemGuide
  augments: Record<string, AugmentMeta>
  selected: string[]
  onPick: (id: string) => void
}

export function NextAugmentPanel({ data, augments, selected, onPick }: Props) {
  const [rarity, setRarity] = useState<AugmentRarity>()
  const rows = useMemo(
    () => nextAugments(data, augments, selected, rarity),
    [data, augments, selected, rarity]
  )
  const third = selected.length === 2
  const conflict =
    third && hardAugmentConflict([augments[selected[0]]], augments[selected[1]], data.source)
  const first = rows[0]
  const mixed = rows.some((v) => v.kind !== first.kind || v.resg !== first.resg)
  const pairSource = first?.resg ? 'ResG' : 'ARAMKit'
  const small = first && first.games < 500
  const basis =
    first?.kind === 'round'
      ? 'ARAMKit · 第 ' + (third ? 3 : 2) + ' 轮单卡'
      : first?.kind === 'partial'
        ? pairSource + ' · 仅有双卡'
        : third
          ? 'ARAMGG · 全球三卡'
          : pairSource + ' · 双卡'
  return (
    <section className="hb-section hb-next-panel" aria-label="下一张强化建议">
      <div className="hb-section-heading">
        <h2>{third ? '第三张建议' : '第二张建议'}</h2>
        <div className="hb-rounds" role="group" aria-label="下一张品阶">
          {([undefined, 'prismatic', 'gold', 'silver'] as const).map((tier) => (
            <button
              key={tier ?? 'all'}
              type="button"
              aria-pressed={rarity === tier}
              onClick={() => setRarity(tier)}
            >
              {tier ? RARITY_LABEL[tier] : '全部'}
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {!first ? (
          <p className="hb-blank">
            {conflict === 'ultimate'
              ? '回归基本功会禁用终极技能，和另一张强化冲突。请移除其中一张。'
              : conflict === 'conversion'
                ? '这两张强化的属性转换方向相反。请移除其中一张。'
                : '暂无符合条件的建议。可换个品阶或调整已选强化。'}
          </p>
        ) : (
          <>
            <div className="hb-next-source">
              <small>
                {mixed ? '按来源分列' : basis}
                {first.kind === 'round' ? '胜率' : ' · 组合胜率'}
              </small>
              <small>
                {small
                  ? '均为小样本，按场次排序'
                  : mixed
                    ? '优先可靠三卡，再看场次'
                    : '排序兼顾胜率和场次'}
              </small>
            </div>
            {rows.map((row, index) => {
              const card = augments[row.id]
              const reason = row.partner
                ? '搭配' + augments[row.partner].name
                : row.focus
                  ? '共同侧重' + row.focus
                  : row.kind === 'round'
                    ? '单卡参考'
                    : third
                      ? '匹配两张已选'
                      : '匹配已选'
              return (
                <div key={card.id} className={'hb-row hb-next-row hb-' + card.rarity}>
                  <span className="hb-next-order">
                    {index
                      ? '备选'
                      : small
                        ? '样本最多'
                        : row.kind === 'round' || row.kind === 'partial'
                          ? '参考'
                          : '优先看'}
                  </span>
                  <div className="hb-next-card" title={card.name + ' · ' + card.desc}>
                    <CatalogIcon src={card.iconUrl} label={card.name} />
                    <div>
                      <b>{card.name}</b>
                      <small>
                        <span>{RARITY_LABEL[card.rarity]}</span> · {reason}
                        {mixed &&
                          (row.kind === 'trio'
                            ? ' · ARAMGG 三卡'
                            : row.resg
                              ? ' · ResG 双卡'
                              : ' · ARAMKit 双卡')}
                        {row.trioContext && <> · 另有三卡 {row.trioContext.games} 场，仅参考</>}
                      </small>
                    </div>
                  </div>
                  <SampleLabel games={row.games} rate={row.rate} />
                  {!third && (
                    <button
                      type="button"
                      className="hb-link"
                      onClick={() => onPick(row.id)}
                      aria-label={'选入' + card.name + '，看第三张'}
                    >
                      看第三张 <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              )
            })}
            <p className="hb-hint">
              {first.kind === 'round'
                ? '缺少匹配组合。仅看该英雄本轮至少 500 场的单卡，表现接近时优先保留同类备选。'
                : mixed || rows.some((v) => v.trioContext)
                  ? '双卡只匹配标出的搭档，三卡同时匹配两张。来源不同，场次与胜率分开看。'
                  : first.kind === 'partial'
                    ? '暂无匹配的三卡记录，每项只与标出的那张强化配对。'
                    : '统计同场持有的组合，不区分拿取顺序。'}
              {small && '不足 500 场，胜率波动较大。'}
            </p>
          </>
        )}
      </div>
    </section>
  )
}
