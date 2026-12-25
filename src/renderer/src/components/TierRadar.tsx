import React, { useMemo, useState } from 'react'
import { Search, Star } from 'lucide-react'
import { CatalogIcon } from './GuideElements'
import { useCatalogWindow } from '../hooks/catalogWindow'
import { matchesSearchQuery } from '@shared/pinyin'
import type { HeroMeta, HeroRole, TierGrade } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

interface TierRadarProps {
  heroes: Record<string, HeroMeta>
  selectedHeroId: string | null
  favoriteHeroIds: string[]
  onSelectHero: (heroId: string) => void
  onToggleFavorite: (heroId: string) => void
}

const COMPACT_FILTERS: Array<{ key: 'all' | 'fav' | HeroRole; label: string }> = [
  { key: 'all', label: '全' },
  { key: 'fav', label: '★' },
  { key: 'mage', label: '法' },
  { key: 'marksman', label: '射' },
  { key: 'tank', label: '坦' },
  { key: 'fighter', label: '战' },
  { key: 'assassin', label: '刺' },
  { key: 'support', label: '辅' }
]

export const TIER_STYLE: Record<TierGrade, string> = {
  T0: 'bg-[#0AC8B9]/20 text-[#5CF2E5] border-[#0AC8B9]/50',
  T1: 'bg-[#C8AA6E]/20 text-[#F0D9A8] border-[#C8AA6E]/50',
  T2: 'bg-slate-700/40 text-slate-200 border-slate-500/40',
  T3: 'bg-slate-800/60 text-slate-400 border-slate-600/30',
  T4: 'bg-rose-950/40 text-rose-300/80 border-rose-800/40'
}

export const TierRadar: React.FC<TierRadarProps> = ({
  heroes,
  selectedHeroId,
  favoriteHeroIds,
  onSelectHero,
  onToggleFavorite
}) => {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<'all' | 'fav' | HeroRole>('all')

  const favSet = useMemo(() => new Set(favoriteHeroIds), [favoriteHeroIds])

  const filteredHeroes = useMemo(() => {
    return Object.values(heroes)
      .filter((h) => {
        if (role === 'fav' && !favSet.has(h.id)) return false
        if (role !== 'all' && role !== 'fav' && !h.roles.includes(role)) return false
        return matchesSearchQuery(query, {
          name: `${h.name} ${h.title} ${h.alias}`,
          pinyinFull: h.pinyinFull,
          pinyinInitials: h.pinyinInitials
        })
      })
      .sort((a, b) => b.smoothedWinRate - a.smoothedWinRate)
  }, [heroes, query, role, favSet])
  const list = useCatalogWindow(
    filteredHeroes.length,
    query ? -1 : filteredHeroes.findIndex((hero) => hero.id === selectedHeroId),
    role + ':' + query
  )

  return (
    <aside
      aria-label="英雄榜"
      className="hb-directory w-56 lg:w-64 xl:w-68 shrink-0 border-r border-primary/18 bg-[#080e1a] flex flex-col min-h-0 h-full"
    >
      <div className="p-3 flex flex-col gap-2.5 border-b border-white/[0.06] bg-[#0a111f]">
        <div className="hb-directory-title">
          <h2>英雄榜</h2>
          <span>{filteredHeroes.length} 位英雄</span>
        </div>
        <div className="relative">
          <Search className="size-3.5 text-primary/75 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            type="search"
            aria-label="搜索英雄、外号或拼音"
            placeholder="英雄 / 外号 / 拼音"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && filteredHeroes.length && !event.nativeEvent.isComposing)
                onSelectHero(filteredHeroes[0].id)
            }}
            className="h-7.5 pl-8 pr-2.5 bg-[#0f192b] border-primary/20 placeholder:text-[#7f93ad]"
          />
        </div>

        <ToggleGroup
          value={[role]}
          onValueChange={(vals) => {
            const next = vals[0] as 'all' | 'fav' | HeroRole | undefined
            if (next) setRole(next)
          }}
          className="grid grid-cols-8 w-full gap-0.5 bg-[#060b14] p-0.5 border-white/[0.06]"
        >
          {COMPACT_FILTERS.map((rf) => (
            <ToggleGroupItem
              key={rf.key}
              value={rf.key}
              title={
                (
                  {
                    all: '全部',
                    fav: '本命英雄',
                    mage: '法师',
                    marksman: '射手',
                    tank: '坦克',
                    fighter: '战士',
                    assassin: '刺客',
                    support: '辅助'
                  } as Record<string, string>
                )[rf.key]
              }
              className="px-0 py-1 text-2xs justify-center"
            >
              {rf.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="px-3.5 py-1.5 border-b border-white/[0.05] bg-[#070c16] flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>排名　英雄</span>
        <span>
          胜率<span className="hb-tier-header">　梯队</span>
        </span>
      </div>

      <div
        ref={list.ref}
        style={list.style}
        className="hb-list hb-window-list flex-1 min-h-0 overflow-y-auto overscroll-contain"
      >
        <span aria-hidden className="hb-row-size" />
        {!filteredHeroes.length ? (
          <div className="hb-blank">
            {role === 'fav' && !query ? '点击英雄旁的星标，即可收藏。' : '没有找到匹配的英雄。'}
          </div>
        ) : (
          filteredHeroes.slice(list.start, list.end).map((hero, offset) => {
            const index = list.start + offset
            const isSelected = hero.id === selectedHeroId
            const isFav = favSet.has(hero.id)
            return (
              <div
                key={hero.id}
                data-hb-index={index}
                data-top={index < 3}
                title={hero.name + ' · ' + hero.title + ' · ' + hero.tier}
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                onKeyDown={(event) => {
                  if (
                    event.target === event.currentTarget &&
                    (event.key === 'Enter' || event.key === ' ')
                  ) {
                    event.preventDefault()
                    onSelectHero(hero.id)
                  }
                }}
                onClick={() => onSelectHero(hero.id)}
                className={`h-10 px-3 flex items-center justify-between gap-2 cursor-pointer transition group ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#172742] via-[#132037] to-[#0d1729] border-l-2 border-l-primary shadow-[inset_0_1px_0_rgba(200,170,110,0.14)]'
                    : 'hover:bg-[#101a2d]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-4 text-[10px] font-mono tabular-nums text-right shrink-0 ${
                      index < 3 ? 'text-primary font-semibold' : 'text-muted-foreground/65'
                    }`}
                  >
                    {index + 1}
                  </span>
                  <CatalogIcon src={hero.avatarUrl} label={hero.name} kind="hero" />
                  <span
                    className={`hb-directory-name text-xs truncate ${
                      isSelected ? 'font-semibold text-foreground' : 'font-medium text-[#dde6f2]'
                    }`}
                  >
                    {hero.name}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={isFav ? `取消收藏${hero.name}` : `收藏${hero.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onToggleFavorite(hero.id)
                    }}
                    className={`size-5 p-0.5 hover:bg-transparent ${
                      isFav ? 'text-amber-300' : 'text-transparent group-hover:text-slate-400'
                    }`}
                  >
                    <Star className={`size-3.5 ${isFav ? 'fill-amber-300' : ''}`} />
                  </Button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                  <span
                    className={`text-xs font-semibold ${
                      hero.smoothedWinRate >= 0.525
                        ? 'text-accent'
                        : hero.smoothedWinRate <= 0.48
                          ? 'text-rose-400'
                          : 'text-[#d4dce8]'
                    }`}
                  >
                    {(hero.smoothedWinRate * 100).toFixed(1)}%
                  </span>
                  <span
                    className={`text-[10px] w-6.5 text-center py-0.2 rounded border font-semibold ${
                      TIER_STYLE[hero.tier]
                    }`}
                  >
                    {hero.tier}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
