import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { checkPlace, createWorld, plantCoverage, step } from '../sim/index.ts'
import type { LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import { gridToScreen } from './camera.ts'
import { recorder } from './recording.ts'
import { arcHeight, createShots, flown } from './shots.ts'

// First Furrow of the frozen fixtures (src/sim/fixtures.ts), offering every plant: a retune moves
// nothing here.
const ALL = Object.keys(TEST_DEFS.plants) as PlantId[]
function armed(level: LevelDef): LevelDef {
  const { maxTier: _cap, ...open } = level
  return { ...open, plants: ALL, startDew: 100000 }
}

/** A world with a Scatterpod by the trail, a wave called and a pod in the air; with every event seen. */
function podInAir(): { world: World; events: SimEvent[] } {
  const world = createWorld(armed(TEST_LEVELS[0]!), 1, TEST_DEFS)
  const trail = new Set(world.routes.flat())
  let spot: [number, number] | null = null
  for (let c = 0; c < world.cols * world.rows && !spot; c++) {
    const [x, y] = [c % world.cols, Math.floor(c / world.cols)]
    if (!checkPlace(world, 'scatterpod', x, y).ok) continue
    if (plantCoverage(world, 'scatterpod', x, y, 1).filter((cell) => trail.has(cell)).length >= 3)
      spot = [x, y]
  }
  expect(spot).not.toBeNull()
  step(world, [{ type: 'place', plant: 'scatterpod', x: spot![0], y: spot![1] }])
  step(world, [{ type: 'call' }])
  const events: SimEvent[] = []
  for (let i = 0; i < 60 * 60 && world.shots.length === 0; i++) {
    step(world)
    events.push(...world.events)
  }
  expect(world.shots.length).toBeGreaterThan(0)
  return { world, events }
}

const camera = (world: World, transposed = false): Camera => ({
  cell: 40,
  originX: 10,
  originY: 10,
  cols: world.cols,
  rows: world.rows,
  transposed,
})

describe('a shot in the air', () => {
  it('has flown nothing at launch, all of it on the tick it lands, and never more', () => {
    const { world } = podInAir()
    const shot = world.shots[0]!
    expect(flown(shot, shot.launchTick)).toBe(0)
    expect(flown(shot, shot.landTick)).toBe(1)
    expect(flown(shot, shot.landTick + 50)).toBe(1)
    expect(flown(shot, shot.launchTick - 5)).toBe(0)
    expect(flown({ ...shot, landTick: shot.launchTick }, shot.launchTick)).toBe(1)
  })

  it('flies higher the further it goes', () => {
    expect(arcHeight(4)).toBeGreaterThan(arcHeight(1))
    expect(arcHeight(0)).toBeGreaterThan(0)
  })

  it('draws a landing ring on the ground and the pod over it, higher on the screen than its shadow', () => {
    for (const transposed of [false, true]) {
      const { world } = podInAir()
      const cam = camera(world, transposed)
      const layer = createShots()
      // Halfway through its flight, so it is well up.
      const id = world.shots[0]!.id
      while (world.shots.some((s) => s.id === id && flown(s, world.tick) < 0.5)) step(world)
      expect(world.shots.map((s) => s.id)).toContain(id)
      const ground = recorder()
      layer.drawGround(ground.ctx, world, cam, 1 / 60, { dud: () => expect.unreachable('no dud') })
      expect(ground.problems).toEqual([])
      expect(ground.count('arc')).toBeGreaterThan(0)
      expect(layer.inAir()).toBe(1)
      const air = recorder()
      layer.drawAir(air.ctx, cam)
      expect(air.problems).toEqual([])
      expect(air.depth).toBe(0)
      // The pod is lifted straight up the screen, whichever way the board is turned.
      const lifts = air.calls.filter((c) => c.name === 'translate' && c.args[0] === 0)
      expect(lifts.length).toBe(1)
      expect(lifts[0]!.args[1] as number).toBeLessThan(0)
    }
  })

  it('a pod that burst leaves the air without a dud', () => {
    const { world } = podInAir()
    const layer = createShots()
    const cam = camera(world)
    const duds: { x: number; y: number }[] = []
    const sink = { dud: (x: number, y: number) => duds.push({ x, y }) }
    layer.drawGround(recorder().ctx, world, cam, 1 / 60, sink)
    const id = world.shots[0]!.id
    let burst = false
    for (let i = 0; i < 600 && world.shots.some((s) => s.id === id); i++) {
      step(world)
      layer.onEvents(world.events)
      burst ||= world.events.some((e) => e.type === 'burst' && e.shot === id)
      layer.drawGround(recorder().ctx, world, cam, 1 / 60, sink)
    }
    expect(burst).toBe(true)
    expect(layer.inAir()).toBe(world.shots.length)
    expect(duds).toEqual([])
  })

  it('a pod that vanished without a burst finishes its arc by the clock and lands as a dud', () => {
    const { world } = podInAir()
    const layer = createShots()
    const cam = camera(world)
    const duds: { x: number; y: number }[] = []
    const sink = { dud: (x: number, y: number) => duds.push({ x, y }) }
    layer.drawGround(recorder().ctx, world, cam, 1 / 60, sink)
    const shot = world.shots[0]!
    // The field goes calm under it: the shot is gone and no burst says so.
    const calm = { ...world, shots: [] } as World
    layer.drawGround(recorder().ctx, calm, cam, 0, sink)
    expect(layer.inAir()).toBe(1)
    expect(duds).toEqual([])
    // Paused, it hangs where it is; with time it comes down where it was going.
    layer.drawGround(recorder().ctx, calm, cam, 60, sink)
    expect(duds).toEqual([{ x: shot.x, y: shot.y }])
    expect(layer.inAir()).toBe(0)
  })

  it('a pod still listed when the level is won or lost lands as a dud: the sim stops and clears nothing', () => {
    for (const phase of ['won', 'lost'] as const) {
      const { world } = podInAir()
      const layer = createShots()
      const cam = camera(world)
      const duds: { x: number; y: number }[] = []
      const sink = { dud: (x: number, y: number) => duds.push({ x, y }) }
      layer.drawGround(recorder().ctx, world, cam, 1 / 60, sink)
      const shot = world.shots[0]!
      // The level ends with the pod up: the world stops stepping and keeps the shot listed for good.
      const over = { ...world, phase } as World
      const left = (shot.landTick - world.tick) / 60
      let frames = 0
      while (layer.inAir() > 0 && frames < 600) {
        layer.drawGround(recorder().ctx, over, cam, 1 / 60, sink)
        frames++
      }
      expect(layer.inAir(), phase).toBe(0)
      expect(duds, phase).toEqual([{ x: shot.x, y: shot.y }])
      // It came down in about the time it had left, not at once and not late.
      expect(frames / 60, phase).toBeLessThanOrEqual(left + 2 / 60)
      // Once down it stays down, though the finished world lists it for good: no second launch.
      for (let i = 0; i < 120; i++) layer.drawGround(recorder().ctx, over, cam, 1 / 60, sink)
      expect(layer.inAir(), phase).toBe(0)
      expect(duds, phase).toHaveLength(1)
      // Paused, a finished level's pod hangs where it is, as everything else does.
      const held = createShots()
      held.drawGround(recorder().ctx, over, cam, 0, sink)
      held.drawGround(recorder().ctx, over, cam, 0, sink)
      expect(held.inAir(), phase).toBe(1)
    }
  })

  it('a pod first seen on a finished level still lands, from where its numbers put it', () => {
    const { world } = podInAir()
    const layer = createShots()
    const cam = camera(world)
    const duds: number[] = []
    const over = { ...world, phase: 'won' } as World
    layer.drawGround(recorder().ctx, over, cam, 0, { dud: () => duds.push(1) })
    expect(layer.inAir()).toBe(1)
    layer.drawGround(recorder().ctx, over, cam, 60, { dud: () => duds.push(1) })
    expect(layer.inAir()).toBe(0)
    expect(duds).toHaveLength(1)
  })

  it('pairs a burst with its pod by id, not by the order of events', () => {
    const { world } = podInAir()
    const layer = createShots()
    const cam = camera(world)
    const duds: number[] = []
    layer.drawGround(recorder().ctx, world, cam, 1 / 60, { dud: () => duds.push(1) })
    const shot = world.shots[0]!
    // A burst of some other shot does not spare this one.
    const other: SimEvent = {
      type: 'burst',
      plant: shot.plant,
      kind: shot.kind,
      shot: shot.id + 1000,
      x: 0,
      y: 0,
      radius: 1,
      targets: [],
    }
    layer.onEvents([other])
    layer.drawGround(recorder().ctx, { ...world, shots: [] } as World, cam, 60, { dud: () => duds.push(1) })
    expect(duds).toHaveLength(1)
  })

  it('forgets everything on reset', () => {
    const { world } = podInAir()
    const layer = createShots()
    layer.drawGround(recorder().ctx, world, camera(world), 1 / 60, { dud: () => {} })
    expect(layer.inAir()).toBe(1)
    layer.reset()
    expect(layer.inAir()).toBe(0)
    const air = recorder()
    layer.drawAir(air.ctx, camera(world))
    expect(air.calls).toHaveLength(0)
  })

  it('lands the ring on the impact point', () => {
    const { world } = podInAir()
    const cam = camera(world)
    const layer = createShots()
    const rec = recorder()
    layer.drawGround(rec.ctx, world, cam, 1 / 60, { dud: () => {} })
    const shot = world.shots[0]!
    const at = gridToScreen(cam, shot.x, shot.y)
    const moved = rec.calls.find((c) => c.name === 'translate')!
    expect(moved.args).toEqual([at.x, at.y])
  })
})
