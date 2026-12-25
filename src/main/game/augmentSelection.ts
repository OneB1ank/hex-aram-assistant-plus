import { augmentMilestone, getAugmentSelection } from '@shared/augmentSelection'
import type {
  AugmentSelectionState,
  CardSlotAnchor,
  GameLiveState,
  SeedBundle
} from '@shared/types'

let offerSequence = 0
export function unobservedSelection(
  level: number,
  now?: number,
  sequence?: number
): AugmentSelectionState {
  return {
    phase: 'unobserved',
    milestone: augmentMilestone(level),
    offerId: `offer-${now ?? Date.now()}-${sequence ?? ++offerSequence}`,
    candidateIds: []
  }
}

export function observeAugmentOffer(
  state: GameLiveState,
  candidateIds: string[],
  cardSlots: CardSlotAnchor[],
  timing?: { now: number; sequence: number },
  replacedSlots: readonly number[] = []
): GameLiveState {
  const previous = getAugmentSelection(state)
  const sameOffer =
    previous.phase !== 'confirmed' &&
    previous.milestone === augmentMilestone(state.currentLevel) &&
    previous.candidateIds.join(',') === candidateIds.join(',')
  const selection = sameOffer
    ? previous
    : unobservedSelection(state.currentLevel, timing?.now, timing?.sequence)
  const sameRound = previous.phase !== 'confirmed' && previous.milestone === selection.milestone
  const carried = sameRound ? previous.rerolls : undefined
  const spent = new Set(sameRound ? previous.spentSlots : [])
  const seen = new Set(state.seenAugmentIds)
  let changed = 0
  if (sameRound && previous.phase === 'offered') {
    for (const index of replacedSlots) {
      if (!Number.isInteger(index) || index < 0 || index > 3 || spent.has(index)) continue
      const before = state.cardSlots.find((slot) => slot.slotIndex === index)
      const after = cardSlots.find((slot) => slot.slotIndex === index)
      if (
        !before ||
        !after ||
        before.augmentId === after.augmentId ||
        !previous.candidateIds.includes(before.augmentId) ||
        previous.candidateIds.includes(after.augmentId) ||
        !candidateIds.includes(after.augmentId)
      )
        continue
      spent.add(index)
      seen.add(before.augmentId)
      changed++
    }
  }
  const rerolls = changed
    ? {
        observed: (carried?.observed ?? 0) + changed,
        remaining:
          carried?.remaining === undefined || changed > carried.remaining
            ? undefined
            : carried.remaining - changed
      }
    : carried
  return {
    ...state,
    candidateAugmentIds: candidateIds,
    cardSlots,
    pendingAugmentConfirmation: sameOffer ? state.pendingAugmentConfirmation : undefined,
    seenAugmentIds: changed ? [...seen] : state.seenAugmentIds,
    augmentSelection: {
      ...selection,
      rerolls,
      spentSlots: spent.size ? [...spent] : undefined,
      phase: 'offered',
      candidateIds: [...candidateIds]
    }
  }
}

export function setRerollBudget(
  state: GameLiveState,
  offerId: unknown,
  remaining: unknown,
  upgradeFirst?: unknown
): GameLiveState {
  const selection = getAugmentSelection(state)
  if (
    selection.phase !== 'offered' ||
    (upgradeFirst !== undefined && typeof upgradeFirst !== 'boolean') ||
    offerId !== selection.offerId ||
    (remaining !== null &&
      (typeof remaining !== 'number' ||
        !Number.isInteger(remaining) ||
        remaining < 0 ||
        remaining > 9))
  )
    return state
  return {
    ...state,
    upgradeFirstReroll: typeof upgradeFirst === 'boolean' ? upgradeFirst : state.upgradeFirstReroll,
    augmentSelection: {
      ...selection,
      rerolls: {
        observed: selection.rerolls?.observed ?? 0,
        remaining: remaining ?? undefined
      }
    }
  }
}

export function dismissAugmentOffer(state: GameLiveState): GameLiveState {
  const selection = getAugmentSelection(state)
  return {
    ...state,
    candidateAugmentIds: [],
    cardSlots: [],
    augmentSelection: { ...selection, phase: 'dismissed', candidateIds: [] }
  }
}

/** Explicit human/simulator confirmation only. OCR disappearance and hover are not evidence. */
export function confirmAugmentChoice(
  state: GameLiveState,
  bundle: SeedBundle,
  augmentId: string,
  offerId: string
): GameLiveState {
  const selection = getAugmentSelection(state)
  if (offerId !== selection.offerId) throw new Error('候选已刷新，请重新确认当前选择')
  if (selection.phase === 'confirmed') throw new Error('本轮已确认，请使用已选列表校正记录')
  if (!Object.hasOwn(bundle.augments, augmentId)) throw new Error('海克斯不存在，请重新搜索')
  if (state.pickedAugmentIds.includes(augmentId)) throw new Error('该海克斯已在记录中')
  if (state.pickedAugmentIds.length >= 6) throw new Error('已选记录已满，请先校正记录')
  return {
    ...state,
    seenAugmentIds: [
      ...new Set([
        ...(state.seenAugmentIds ?? []),
        ...(selection.candidateIds.includes(augmentId) ? selection.candidateIds : [])
      ])
    ],
    pickedAugmentIds: [...state.pickedAugmentIds, augmentId],
    pickedAugments: [
      ...(state.pickedAugments ?? []),
      {
        augmentId,
        milestone: selection.milestone,
        source: state.connectionMode === 'simulator' ? 'simulator' : 'user-confirmed',
        confidence: 1,
        evidence: '玩家点选确认',
        pickedAt: Date.now()
      }
    ],
    candidateAugmentIds: [],
    cardSlots: [],
    augmentSelection:
      selection.milestone < augmentMilestone(state.currentLevel)
        ? unobservedSelection(state.currentLevel)
        : { ...selection, phase: 'confirmed' }
  }
}

/** Prevent an in-flight OCR result from reopening an offer after confirmation or a new match. */
export function selectionToken(state: GameLiveState): string {
  const s = getAugmentSelection(state)
  return [
    state.connectionMode,
    state.modeSupport?.status,
    state.modeSupport?.gameId,
    state.myHeroId,
    s.offerId,
    s.phase
  ].join('|')
}
