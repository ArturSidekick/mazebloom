import { describe, expect, it } from 'vitest'
import type { Camera } from './camera.ts'
import { BUBBLE_LIFT, bubbleCentre } from './ghost.ts'

const camera: Camera = { cell: 40, originX: 15, originY: 100, cols: 9, rows: 11, transposed: true }

describe('bubbleCentre', () => {
  it('floats 1.6 cells above the finger', () => {
    const c = bubbleCentre(camera, { x: 200, y: 400 }, { x: 0, y: 0 }, 390, 844)
    expect(c).toEqual({ x: 200, y: 400 - BUBBLE_LIFT * 40 })
  })

  it('falls back to the target cell when the pointer is unknown', () => {
    const c = bubbleCentre(camera, null, { x: 120, y: 300 }, 390, 844)
    expect(c).toEqual({ x: 120, y: 300 - BUBBLE_LIFT * 40 })
  })

  it('stays inside the canvas at the top and at the sides', () => {
    const top = bubbleCentre(camera, { x: 200, y: 20 }, { x: 0, y: 0 }, 390, 844)
    expect(top.y).toBeGreaterThanOrEqual(26)
    const left = bubbleCentre(camera, { x: 2, y: 400 }, { x: 0, y: 0 }, 390, 844)
    expect(left.x).toBeGreaterThanOrEqual(26)
    const right = bubbleCentre(camera, { x: 388, y: 400 }, { x: 0, y: 0 }, 390, 844)
    expect(right.x).toBeLessThanOrEqual(390 - 26)
  })
})
