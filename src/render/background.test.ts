import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { createWorld as createWorldWith } from '../sim/index.ts'
import type { LevelDef, World } from '../sim/types.ts'
import { createBackground, paintBackground, terrainCells } from './background.ts'
import { fitCamera } from './camera.ts'
import { fakeCanvas, recorder } from './recording.ts'

const area = { x: 0, y: 0, width: 800, height: 600 }

// The frozen fixture beds (src/sim/fixtures.ts) for the rocks, the pond and its ripples, so that moving a
// shipping rock or resizing a shipping pond breaks nothing here. Every shipping level is painted below.
const [FIRST, TWIN] = TEST_LEVELS as [LevelDef, LevelDef]
const createWorld = (level: LevelDef): World => createWorldWith(level, 1, TEST_DEFS)

describe('terrainCells', () => {
  it('sorts rocks from water', () => {
    const twin = createWorld(TWIN)
    const { rocks, water } = terrainCells(twin)
    expect(rocks).toEqual([10, 8 * 11 + 10])
    expect(water).toHaveLength(6)
    expect(terrainCells(createWorld(FIRST)).water).toEqual([])
  })
})

describe('paintBackground', () => {
  it('paints every level, upright and transposed, with palette colours only', () => {
    for (const level of LEVELS) {
      for (const transpose of [false, true]) {
        const world = createWorldWith(level)
        const rec = recorder()
        paintBackground(rec.ctx, world, fitCamera(world.cols, world.rows, area, { transpose }), 800, 600)
        expect(rec.problems).toEqual([])
        expect(rec.depth).toBe(0)
        expect(rec.colours.has('#2F4D36')).toBe(true)
        expect(rec.colours.has('#DCC08E')).toBe(true)
      }
    }
  })

  it('draws a pond as one rounded shape, not a square per water cell', () => {
    const world = createWorld(TWIN)
    const rec = recorder()
    paintBackground(rec.ctx, world, fitCamera(world.cols, world.rows, area), 800, 600)
    const waterFills = rec.calls.filter((c, i) => c.name === 'fill' && lastFill(rec.calls, i) === '#6FB7C9')
    expect(waterFills).toHaveLength(1)
    expect(rec.count('arcTo')).toBeGreaterThan(8)
  })
})

/** The fillStyle in force at call `index`; the recorder only logs methods, so replay the assignments. */
function lastFill(calls: { name: string; args: unknown[] }[], index: number): string {
  for (let i = index; i >= 0; i--) {
    if (calls[i]!.name === 'set fillStyle') return String(calls[i]!.args[0])
  }
  return ''
}

describe('the background cache', () => {
  it('paints once and then only blits', () => {
    const world = createWorld(TWIN)
    const fake = fakeCanvas()
    const bg = createBackground(() => fake.canvas.ownerDocument.createElement('canvas'))
    const cam = fitCamera(world.cols, world.rows, area)
    for (let i = 0; i < 5; i++) bg.draw(fake.rec.ctx, world, cam, 800, 600, 2)
    expect(bg.paints()).toBe(1)
    expect(fake.rec.count('drawImage')).toBe(5)
    // Nothing but the blit reaches the visible canvas.
    expect(fake.rec.calls.every((c) => c.name === 'drawImage')).toBe(true)
    expect(fake.offscreen).toHaveLength(1)
  })

  it('repaints when the camera, the size, the pixel ratio or the level changes, and not for an equal camera', () => {
    const world = createWorld(TWIN)
    const fake = fakeCanvas()
    const bg = createBackground(() => fake.canvas.ownerDocument.createElement('canvas'))
    const cam = fitCamera(world.cols, world.rows, area)
    bg.draw(fake.rec.ctx, world, cam, 800, 600, 1)
    bg.draw(fake.rec.ctx, world, { ...cam }, 800, 600, 1)
    expect(bg.paints()).toBe(1)
    bg.draw(fake.rec.ctx, world, { ...cam, originX: cam.originX + 4 }, 800, 600, 1)
    expect(bg.paints()).toBe(2)
    bg.draw(fake.rec.ctx, world, { ...cam, originX: cam.originX + 4 }, 820, 600, 1)
    expect(bg.paints()).toBe(3)
    bg.draw(fake.rec.ctx, world, { ...cam, originX: cam.originX + 4 }, 820, 600, 2)
    expect(bg.paints()).toBe(4)
    bg.draw(fake.rec.ctx, world, fitCamera(world.cols, world.rows, area, { transpose: true }), 820, 600, 2)
    expect(bg.paints()).toBe(5)
    const other = createWorld(TWIN)
    bg.draw(fake.rec.ctx, other, fitCamera(world.cols, world.rows, area, { transpose: true }), 820, 600, 2)
    expect(bg.paints()).toBe(5)
    bg.invalidate()
    bg.draw(fake.rec.ctx, other, fitCamera(world.cols, world.rows, area, { transpose: true }), 820, 600, 2)
    expect(bg.paints()).toBe(6)
  })

  it('sizes the cache in whole device pixels', () => {
    const world = createWorld(FIRST)
    const fake = fakeCanvas()
    let made: HTMLCanvasElement | null = null
    const bg = createBackground(() => (made = fake.canvas.ownerDocument.createElement('canvas')))
    bg.draw(fake.rec.ctx, world, fitCamera(world.cols, world.rows, area), 390.5, 700, 3)
    expect(made!.width).toBe(1172)
    expect(made!.height).toBe(2100)
  })

  it('paints straight onto the canvas when no offscreen canvas can be made', () => {
    const world = createWorld(FIRST)
    const rec = recorder()
    const bg = createBackground(() => null)
    bg.draw(rec.ctx, world, fitCamera(world.cols, world.rows, area), 800, 600, 1)
    expect(rec.count('drawImage')).toBe(0)
    expect(rec.count('fillRect')).toBeGreaterThan(10)
    expect(rec.problems).toEqual([])
  })

  it('ripples only where there is water, and holds still for a constant time', () => {
    const dry = createWorld(FIRST)
    const wet = createWorld(TWIN)
    const bg = createBackground(() => null)
    const none = recorder()
    bg.drawLive(none.ctx, dry, fitCamera(dry.cols, dry.rows, area), 1)
    expect(none.calls).toHaveLength(0)
    const cam = fitCamera(wet.cols, wet.rows, area)
    const a = recorder()
    const b = recorder()
    const c = recorder()
    bg.drawLive(a.ctx, wet, cam, 1)
    bg.drawLive(b.ctx, wet, cam, 1)
    bg.drawLive(c.ctx, wet, cam, 2)
    expect(a.count('stroke')).toBe(12)
    expect(a.problems).toEqual([])
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls))
    expect(JSON.stringify(a.calls)).not.toBe(JSON.stringify(c.calls))
  })
})
