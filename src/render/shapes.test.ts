import { describe, expect, it } from 'vitest'
import { MARK_STRIDE, insetLoop, marchAlong, polylineLength, regionLoops, routePolyline } from './shapes.ts'

/** Twice the signed area of a loop: positive when the inside is on the right with y pointing down. */
function area2(loop: readonly number[]): number {
  let sum = 0
  const n = loop.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    sum += loop[i * 2]! * loop[j * 2 + 1]! - loop[j * 2]! * loop[i * 2 + 1]!
  }
  return sum
}

describe('regionLoops', () => {
  it('gives one cell its four corners', () => {
    const loops = regionLoops([4], 3, 3)
    expect(loops).toHaveLength(1)
    expect(loops[0]).toHaveLength(8)
    expect(area2(loops[0]!)).toBe(2)
  })

  it('merges a block of cells into one rectangle with corners only', () => {
    // Twin Burrows' pond: columns 5 and 6, rows 3 to 5, on an 11 x 9 field.
    const cells = [3, 4, 5].flatMap((y) => [y * 11 + 5, y * 11 + 6])
    const loops = regionLoops(cells, 11, 9)
    expect(loops).toHaveLength(1)
    expect(loops[0]).toHaveLength(8)
    const xs = loops[0]!.filter((_, i) => i % 2 === 0)
    const ys = loops[0]!.filter((_, i) => i % 2 === 1)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([5, 7, 3, 6])
    expect(area2(loops[0]!)).toBe(2 * 6)
  })

  it('traces an L with six corners', () => {
    const loops = regionLoops([0, 3, 4], 3, 3)
    expect(loops).toHaveLength(1)
    expect(loops[0]).toHaveLength(12)
    expect(area2(loops[0]!)).toBe(2 * 3)
  })

  it('keeps cells that touch only at a corner apart', () => {
    const loops = regionLoops([0, 4], 3, 3)
    expect(loops).toHaveLength(2)
    for (const loop of loops) expect(area2(loop)).toBe(2)
  })

  it('gives a hole its own loop, running the other way', () => {
    const ring = [0, 1, 2, 3, 5, 6, 7, 8]
    const loops = regionLoops(ring, 3, 3)
    expect(loops).toHaveLength(2)
    const areas = loops.map(area2).sort((a, b) => a - b)
    expect(areas).toEqual([-2, 18])
  })

  it('ignores cells outside the field and returns nothing for nothing', () => {
    expect(regionLoops([], 3, 3)).toEqual([])
    expect(regionLoops([-1, 99], 3, 3)).toEqual([])
  })
})

describe('insetLoop', () => {
  it('shrinks a rectangle on every side', () => {
    const loop = regionLoops([0, 1], 2, 1)[0]!
    const inner = insetLoop(loop, 0.1)
    const xs = inner.filter((_, i) => i % 2 === 0)
    const ys = inner.filter((_, i) => i % 2 === 1)
    expect(Math.min(...xs)).toBeCloseTo(0.1)
    expect(Math.max(...xs)).toBeCloseTo(1.9)
    expect(Math.min(...ys)).toBeCloseTo(0.1)
    expect(Math.max(...ys)).toBeCloseTo(0.9)
  })

  it('moves the inner corner of an L outward from the notch, keeping the arm width', () => {
    const loop = regionLoops([0, 3, 4], 3, 3)[0]!
    const inner = insetLoop(loop, 0.1)
    expect(area2(inner) / 2).toBeCloseTo(0.8 * 1.8 + 1 * 0.8)
  })
})

describe('routePolyline and polylineLength', () => {
  it('runs through the cell centres', () => {
    const out: number[] = []
    // (0,0) -> (1,0) -> (1,1) on a field 3 wide.
    expect(routePolyline([0, 1, 4], 3, out)).toBe(3)
    expect(out).toEqual([0.5, 0.5, 1.5, 0.5, 1.5, 1.5])
    expect(polylineLength(out, 3)).toBe(2)
  })

  it('reuses the output array', () => {
    const out = [9, 9, 9, 9, 9, 9, 9, 9]
    routePolyline([0], 3, out)
    expect(out).toEqual([0.5, 0.5])
  })
})

describe('marchAlong', () => {
  const straight = [0.5, 0.5, 1.5, 0.5, 2.5, 0.5, 3.5, 0.5]
  const bend = [0.5, 0.5, 1.5, 0.5, 1.5, 1.5, 1.5, 2.5]

  it('spaces marks evenly along a straight path and reports the direction', () => {
    const out: number[] = []
    const n = marchAlong(straight, 4, 0.5, 0, 0, 3, 0, out)
    expect(n).toBe(7)
    expect(out).toHaveLength(7 * MARK_STRIDE)
    for (let k = 0; k < n; k++) {
      expect(out[k * MARK_STRIDE]).toBeCloseTo(0.5 + 0.5 * k)
      expect(out[k * MARK_STRIDE + 1]).toBe(0.5)
      expect(out[k * MARK_STRIDE + 2]).toBe(1)
      expect(out[k * MARK_STRIDE + 3]).toBe(0)
    }
  })

  it('trims both ends', () => {
    const out: number[] = []
    const n = marchAlong(straight, 4, 0.5, 0, 0.5, 2.5, 0, out)
    expect(n).toBe(5)
    expect(out[0]).toBeCloseTo(1)
    expect(out[(n - 1) * MARK_STRIDE]).toBeCloseTo(3)
  })

  it('marches: a phase moves every mark forward by the same amount', () => {
    const a: number[] = []
    const b: number[] = []
    marchAlong(straight, 4, 0.5, 0.1, 0, 3, 0, a)
    marchAlong(straight, 4, 0.5, 0.3, 0, 3, 0, b)
    expect(b[0]! - a[0]!).toBeCloseTo(0.2)
    expect(b[MARK_STRIDE]! - a[MARK_STRIDE]!).toBeCloseTo(0.2)
  })

  it('names the segment each mark is on', () => {
    const out: number[] = []
    const n = marchAlong(straight, 4, 1, 0.5, 0, 3, 0, out)
    expect(n).toBe(3)
    expect([out[4], out[4 + MARK_STRIDE], out[4 + 2 * MARK_STRIDE]]).toEqual([0, 1, 2])
  })

  it('turns square at a corner when rounding is off', () => {
    const out: number[] = []
    const n = marchAlong(bend, 4, 0.25, 0, 0, 3, 0, out)
    for (let k = 0; k < n; k++) {
      const dx = out[k * MARK_STRIDE + 2]!
      const dy = out[k * MARK_STRIDE + 3]!
      expect(Math.abs(dx) + Math.abs(dy)).toBe(1)
    }
  })

  it('swings round a corner when rounding is on: inside the square corner, direction turning steadily', () => {
    const out: number[] = []
    const n = marchAlong(bend, 4, 0.1, 0, 0.7, 1.31, 0.3, out)
    expect(n).toBeGreaterThan(4)
    let previous = -1
    for (let k = 0; k < n; k++) {
      const x = out[k * MARK_STRIDE]!
      const y = out[k * MARK_STRIDE + 1]!
      const dx = out[k * MARK_STRIDE + 2]!
      const dy = out[k * MARK_STRIDE + 3]!
      // On the quarter circle of radius 0.3 centred on (1.2, 0.8).
      expect(Math.hypot(x - 1.2, y - 0.8)).toBeCloseTo(0.3)
      expect(Math.hypot(dx, dy)).toBeCloseTo(1)
      const angle = Math.atan2(dy, dx)
      expect(angle).toBeGreaterThanOrEqual(previous)
      previous = angle
    }
    // Starts heading east, ends heading south.
    expect(out[2]).toBeCloseTo(1)
    expect(out[(n - 1) * MARK_STRIDE + 3]).toBeCloseTo(1)
  })

  it('leaves marks far from a corner alone when rounding is on', () => {
    const square: number[] = []
    const round: number[] = []
    marchAlong(bend, 4, 1, 0.5, 0, 3, 0.3, round)
    marchAlong(bend, 4, 1, 0.5, 0, 3, 0, square)
    expect(round).toEqual(square)
  })

  it('returns nothing for a path of one point or a spacing of zero', () => {
    const out = [1, 2, 3]
    expect(marchAlong([0.5, 0.5], 1, 0.5, 0, 0, 3, 0, out)).toBe(0)
    expect(out).toEqual([])
    expect(marchAlong(straight, 4, 0, 0, 0, 3, 0, out)).toBe(0)
  })
})
