import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { createWorld, plantBand, plantCoverage, sightLost, step } from '../sim/index.ts'
import type { PlantId } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import { BUBBLE_LIFT, blockedCells, bubbleCentre, drawBlinds, drawBlockedBand } from './ghost.ts'
import { PALETTE } from './palette.ts'
import { recorder } from './recording.ts'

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

describe('the band a plant cannot see', () => {
  it('is its band less what it covers, and nothing else', () => {
    expect(blockedCells([9, 9], [1, 2, 3, 4, 5], [2, 4, 7])).toEqual([1, 3, 5])
    expect(blockedCells([], [1, 2], [1, 2])).toEqual([])
    expect(blockedCells([], [], [3])).toEqual([])
  })

  it('is hatched in ink, stroke by stroke, with no fill and no red', () => {
    const world = createWorld(TEST_LEVELS[0]!, 1, TEST_DEFS)
    const cam: Camera = {
      cell: 40,
      originX: 0,
      originY: 0,
      cols: world.cols,
      rows: world.rows,
      transposed: false,
    }
    const rec = recorder()
    drawBlockedBand(rec.ctx, cam, world, [0, 1, world.cols + 2])
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect(rec.count('fill')).toBe(0)
    expect(rec.count('stroke')).toBeGreaterThan(0)
    expect([...rec.colours]).toEqual([PALETTE.inkSoft])
    const none = recorder()
    drawBlockedBand(none.ctx, cam, world, [])
    expect(none.calls).toHaveLength(0)
  })
})

describe('the blinds of a placement', () => {
  it('cross out each cell a sighted plant would lose and ring that plant, in ink and cream', () => {
    // A sighted plant of the fixtures, and the wall in front of it that would cost it cells.
    const sighted = (Object.keys(TEST_DEFS.plants) as PlantId[]).filter((id) => {
      const attack = TEST_DEFS.plants[id].tiers[0]?.attack
      return attack?.kind === 'shot' && attack.wallsBlock
    })
    expect(sighted.length).toBeGreaterThan(0)
    const { maxTier: _cap, ...open } = TEST_LEVELS[0]!
    const world = createWorld(
      { ...open, plants: Object.keys(TEST_DEFS.plants) as PlantId[], startDew: 100000 },
      1,
      TEST_DEFS,
    )
    const kind = sighted[0]!
    let found: { x: number; y: number } | null = null
    for (let c = 0; c < world.cols * world.rows && !found; c++) {
      const [x, y] = [c % world.cols, Math.floor(c / world.cols)]
      if (plantCoverage(world, kind, x, y, 1).length === 0) continue
      step(world, [{ type: 'place', plant: kind, x, y }])
      if (world.plants.length === 0) continue
      for (const cell of plantBand(world, kind, x, y, 1)) {
        const lost = sightLost(world, cell % world.cols, Math.floor(cell / world.cols))
        if (lost.length > 0 && lost[0]!.cells.length > 0) {
          found = { x: cell % world.cols, y: Math.floor(cell / world.cols) }
          break
        }
      }
      if (!found) step(world, [{ type: 'sell', x, y }])
    }
    expect(found).not.toBeNull()
    const blinds = sightLost(world, found!.x, found!.y)
    const cam: Camera = {
      cell: 40,
      originX: 0,
      originY: 0,
      cols: world.cols,
      rows: world.rows,
      transposed: false,
    }
    const rec = recorder()
    drawBlinds(rec.ctx, cam, world, blinds)
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect(rec.colours.has(PALETTE.cream)).toBe(true)
    expect(rec.colours.has(PALETTE.ink)).toBe(true)
    for (const red of [PALETTE.danger, PALETTE.apple]) expect(rec.colours.has(red)).toBe(false)
    // A ring round each plant that loses sight.
    expect(rec.count('arc')).toBe(blinds.filter((b) => b.cells.length > 0).length)
    const none = recorder()
    drawBlinds(none.ctx, cam, world, [])
    expect(none.calls).toHaveLength(0)
  })
})
