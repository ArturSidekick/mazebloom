import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../sim/constants.ts'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { World, Zone } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import { recorder } from './recording.ts'
import { FIRE_SPREAD_SECONDS, drawZones, flameStrength, sprayStrength } from './zones.ts'

const camera: Camera = { cell: 40, originX: 10, originY: 10, cols: 11, rows: 9, transposed: false }

function spray(ageSeconds: number): Zone {
  const duration = 6 * TICK_RATE
  return {
    id: 0,
    bonus: 'spray',
    x: 3.5,
    y: 3.5,
    radius: 1.75,
    cells: [],
    ttl: duration - ageSeconds * TICK_RATE,
    duration,
  }
}

function fire(ageSeconds: number): Zone {
  const duration = 4 * TICK_RATE
  return {
    id: 1,
    bonus: 'fire',
    x: 3.5,
    y: 5.5,
    radius: 0,
    cells: [58, 47, 59, 69, 57, 36, 48, 60, 70],
    ttl: duration - ageSeconds * TICK_RATE,
    duration,
  }
}

describe('sprayStrength', () => {
  it('blooms quickly, holds, and fades out over the last second', () => {
    expect(sprayStrength(spray(0))).toBeGreaterThan(0)
    expect(sprayStrength(spray(0))).toBeLessThan(1)
    expect(sprayStrength(spray(0.5))).toBe(1)
    expect(sprayStrength(spray(4.9))).toBe(1)
    expect(sprayStrength(spray(5.5))).toBeCloseTo(0.5)
    expect(sprayStrength(spray(6))).toBe(0)
  })
})

describe('flameStrength', () => {
  it('lights the cells in spreading order over the first 0.3 s', () => {
    const early = fire(FIRE_SPREAD_SECONDS / 2)
    const lit = early.cells.map((_, i) => flameStrength(early, i) > 0)
    expect(lit[0]).toBe(true)
    expect(lit[8]).toBe(false)
    // Once a cell is dark, every later one is too: the fire runs along the list.
    expect(lit.join()).toBe([...lit].sort((a, b) => Number(b) - Number(a)).join())
    const justLit = fire(0)
    expect(flameStrength(justLit, 0)).toBeGreaterThan(0)
    expect(flameStrength(justLit, 1)).toBe(0)
  })

  it('has every cell burning fully soon after, and dying at the very end', () => {
    const full = fire(1)
    for (let i = 0; i < full.cells.length; i++) expect(flameStrength(full, i)).toBe(1)
    const dying = fire(3.75)
    expect(flameStrength(dying, 0)).toBeCloseTo(0.5)
    expect(flameStrength(fire(4), 0)).toBe(0)
  })

  it('copes with a fire of one cell', () => {
    const one = { ...fire(1), cells: [5] }
    expect(flameStrength(one, 0)).toBe(1)
  })
})

describe('drawZones', () => {
  const world = (zones: Zone[]): World => ({ zones, defs: TEST_DEFS }) as unknown as World

  it('draws spray in pale teal and fire in cream and yellow, never red', () => {
    for (const still of [false, true]) {
      for (const cam of [camera, { ...camera, transposed: true }]) {
        for (const age of [0, 0.15, 1, 3.8]) {
          const rec = recorder()
          drawZones(rec.ctx, world([spray(age), fire(age)]), cam, 1.7, still)
          expect(rec.problems).toEqual([])
          expect(rec.depth).toBe(0)
          expect(rec.colours.has('#D9382E')).toBe(false)
          expect(rec.colours.has('#BFE8DF')).toBe(true)
          expect(rec.colours.has('#FFD35A')).toBe(true)
        }
      }
    }
  })

  it('draws nothing for a zone that has run out', () => {
    const rec = recorder()
    drawZones(rec.ctx, world([spray(6), fire(4)]), camera, 0, false)
    expect(rec.count('fill')).toBe(0)
  })

  it('holds still with reduced motion', () => {
    const at = (time: number): string => {
      const rec = recorder()
      drawZones(rec.ctx, world([spray(1), fire(1)]), camera, time, true)
      return JSON.stringify(rec.calls)
    }
    expect(at(0.3)).toBe(at(2.9))
  })
})
