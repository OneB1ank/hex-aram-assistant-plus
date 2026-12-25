import { describe, expect, it } from 'vitest'
import { catalogWindow } from '../src/renderer/src/hooks/catalogWindow'

describe('windowed champion and augment directories', () => {
  it('covers both ends and bounds the overscan without dropping fractional rows', () => {
    for (const count of [0, 1, 5, 173, 260]) {
      for (const height of [261, 589, 1008]) {
        for (const size of [40, 45.953125, 60, 66.25]) {
          for (const top of [0, 165.8, 557, 1812, 42000]) {
            const view = catalogWindow(count, height, size, top)
            expect(view.start).toBeGreaterThanOrEqual(0)
            expect(view.end).toBeLessThanOrEqual(count)
            expect(view.end - view.start).toBeLessThanOrEqual(Math.ceil(height / size) + 15)
            expect(view.start * size).toBeLessThanOrEqual(view.top)
            expect(view.end * size).toBeGreaterThanOrEqual(
              Math.min(count * size, view.top + height) - 0.01
            )
          }
        }
      }
    }
  })

  it('reveals offscreen choices and leaves a visible selection or a manual scroll in place', () => {
    expect(catalogWindow(173, 400, 40, 0, 172).top).toBe(6520)
    expect(catalogWindow(173, 400, 40, 6210, 0).top).toBe(0)
    expect(catalogWindow(173, 400, 40, 412, 15).top).toBe(412)
    expect(catalogWindow(173, 400, 40, 412).top).toBe(412)
    expect(catalogWindow(2, 400, 40, 410).top).toBe(0)
    const result = catalogWindow(260, 355, 57, 0, 254)
    expect(result.start).toBeLessThanOrEqual(254)
    expect(result.end).toBeGreaterThan(254)
    expect(result.top + 355).toBeGreaterThanOrEqual(255 * 57)
  })
})
