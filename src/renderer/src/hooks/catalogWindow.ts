import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

const extra = 6

/** All rows have the same CSS height, which changes with the UI font size. */
export function catalogWindow(
  count: number,
  height: number,
  step: number,
  scroll: number,
  reveal = -1
) {
  let top = Math.min(Math.max(0, count * step - height), Math.max(0, scroll))
  if (reveal >= 0 && reveal < count) {
    top = Math.min(reveal * step, Math.max(top, (reveal + 1) * step - height))
  }
  return {
    top,
    start: Math.max(0, Math.floor(top / step) - extra),
    end: Math.min(count, Math.ceil((top + height) / step) + extra)
  }
}

/** Keep the scroll extent intact without mounting offscreen portraits and controls. */
export function useCatalogWindow(count: number, active: number, filter: string, focusSeq = 0) {
  const ref = useRef<HTMLDivElement>(null)
  const focus = useRef<number | null>(null)
  const [range, setRange] = useState(() => {
    const start = Math.max(0, active - 12)
    return { start, end: start + 24 }
  })
  const start = Math.min(range.start, Math.max(0, count - 1))
  const end = Math.min(count, range.end)
  const style: CSSProperties & Record<'--hb-skip' | '--hb-remain', number> = {
    '--hb-skip': start,
    '--hb-remain': count - end
  }

  useEffect(() => {
    const area = ref.current
    const gauge = area?.querySelector<HTMLElement>('.hb-row-size')
    if (!area || !gauge || !count) return
    let step = gauge.getBoundingClientRect().height
    let height = area.clientHeight
    let offset = area.scrollTop
    let follow = active >= 0
    const sync = (requested: number, reveal = -1) => {
      if (!step || !height) return
      const next = catalogWindow(count, height, step, requested, reveal)
      if (Math.abs(area.scrollTop - next.top) > 0.5) area.scrollTop = next.top
      offset = area.scrollTop
      follow = active >= 0 && (active + 1) * step > offset && active * step < offset + height
      setRange((prev) =>
        prev.start === next.start && prev.end === next.end
          ? prev
          : { start: next.start, end: next.end }
      )
    }
    sync(active < 0 ? 0 : offset, active)
    const scroll = () => sync(area.scrollTop)
    const observer = new ResizeObserver(() => {
      // A manual scroll away from the selected row should survive a font or window resize.
      const row = step ? offset / step : 0
      height = area.clientHeight
      step = gauge.getBoundingClientRect().height
      sync(row * step, follow ? active : -1)
    })
    const move = (event: KeyboardEvent) => {
      if (
        !(event.target instanceof HTMLElement) ||
        !event.target.hasAttribute('data-hb-index') ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !step
      )
        return
      const at = Number(event.target.dataset.hbIndex)
      const page = Math.max(1, Math.floor(height / step))
      const jumps: Record<string, number> = {
        Home: 0,
        End: count - 1,
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        PageDown: at + page,
        PageUp: at - page
      }
      if (!Object.hasOwn(jumps, event.key)) return
      event.preventDefault()
      const index = Math.max(0, Math.min(count - 1, jumps[event.key]))
      const existing = area.querySelector<HTMLElement>(`[data-hb-index="${index}"]`)
      if (existing) existing.focus({ preventScroll: true })
      else focus.current = index
      sync(area.scrollTop, index)
    }
    area.addEventListener('scroll', scroll, { passive: true })
    area.addEventListener('keydown', move)
    observer.observe(area)
    observer.observe(gauge)
    return () => {
      focus.current = null
      area.removeEventListener('scroll', scroll)
      area.removeEventListener('keydown', move)
      observer.disconnect()
    }
  }, [count, active, filter, focusSeq])

  useEffect(() => {
    if (focus.current !== null) {
      ref.current
        ?.querySelector<HTMLElement>(`[data-hb-index="${focus.current}"]`)
        ?.focus({ preventScroll: true })
      focus.current = null
    }
  }, [start, end])

  return { ref, style, start, end }
}
