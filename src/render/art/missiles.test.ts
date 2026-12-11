import { describe, expect, it } from 'vitest'
import { PALETTE } from '../palette.ts'
import { recorder } from '../recording.ts'
import type { Recording } from '../recording.ts'
import {
  BURR_HOOKS,
  MARK_FLOOR_PX,
  burrHooksLeft,
  burrRadius,
  drawBurr,
  drawLandingMark,
  drawPod,
  drawShadow,
  landingPipRadius,
} from './index.ts'

const RED = new Set<string>([PALETTE.apple, PALETTE.appleLight, PALETTE.appleDark, PALETTE.danger])
/** Cell sizes in CSS pixels, from the smallest phone board to a large desktop one. */
const CELLS = [16, 20, 24, 32, 48, 96]

function drawn(draw: (ctx: CanvasRenderingContext2D) => void): Recording {
  const rec = recorder()
  draw(rec.ctx)
  expect(rec.problems).toEqual([])
  expect(rec.depth).toBe(0)
  for (const colour of rec.colours) expect(RED.has(colour), colour).toBe(false)
  return rec
}

describe('a burr', () => {
  it('counts its wear in hooks: all when whole, one when nearly spent, none only as a husk', () => {
    expect(burrHooksLeft(1)).toBe(BURR_HOOKS)
    expect(burrHooksLeft(0.001)).toBe(1)
    expect(burrHooksLeft(0)).toBe(0)
    expect(burrHooksLeft(-1)).toBe(0)
    expect(burrHooksLeft(0.5)).toBe(BURR_HOOKS / 2)
    // One lost at a time, never one back.
    let last = BURR_HOOKS
    for (let left = 1; left > 0; left -= 0.01) {
      const hooks = burrHooksLeft(left)
      expect(hooks).toBeLessThanOrEqual(last)
      expect(last - hooks).toBeLessThanOrEqual(1)
      last = hooks
    }
  })

  it('draws as many hooks as it has left, and a husk in another shade', () => {
    for (const left of [1, 0.6, 0.2, 0]) {
      const rec = drawn((ctx) => drawBurr(ctx, 1 / 48, left))
      // Two strokes a hook, and one for the seam across the ball.
      expect(rec.count('lineTo')).toBe(2 * burrHooksLeft(left) + 1)
      expect(rec.colours.has(left > 0 ? PALETTE.burr : PALETTE.strawDark)).toBe(true)
    }
  })

  it('is never under the floor of a mark, however small the cell', () => {
    for (const cell of CELLS) {
      expect(2 * burrRadius(1 / cell) * cell).toBeGreaterThanOrEqual(MARK_FLOOR_PX - 1e-9)
      expect(2 * landingPipRadius(1 / cell) * cell).toBeGreaterThanOrEqual(MARK_FLOOR_PX - 1e-9)
    }
  })
})

describe('the landing ring', () => {
  it('wears a seed pip for every bug the burst can catch, and none when it has no cap', () => {
    for (const pips of [0, 4, 6]) {
      const rec = drawn((ctx) => drawLandingMark(ctx, 1 / 40, 1.2, 0.5, pips))
      expect(rec.count('ellipse')).toBe(pips)
    }
  })

  it('closes as the pod comes down: the arcs are longer at landing than at launch', () => {
    const span = (close: number): number => {
      const arc = drawn((ctx) => drawLandingMark(ctx, 1 / 40, 1, close, 0)).calls.find(
        (c) => c.name === 'arc',
      )!
      return (arc.args[4] as number) - (arc.args[3] as number)
    }
    expect(span(1)).toBeGreaterThan(span(0) * 2)
    expect(span(2)).toBe(span(1))
  })

  it('draws the ring as wide as the splash, but never smaller than a few pixels', () => {
    const radius = (splash: number, cell: number): number =>
      drawn((ctx) => drawLandingMark(ctx, 1 / cell, splash, 1, 0)).calls.find((c) => c.name === 'arc')!
        .args[2] as number
    expect(radius(1.5, 40)).toBe(1.5)
    expect(radius(0, 16) * 16).toBeGreaterThanOrEqual(4)
  })
})

describe('the pod and its shadow', () => {
  it('draw without upsetting the canvas, at any spin and size', () => {
    for (const cell of CELLS) {
      for (const spin of [0, 1, 4]) drawn((ctx) => drawPod(ctx, 1 / cell, spin))
      drawn((ctx) => drawShadow(ctx, 1 / cell, 0.3))
    }
  })
})
