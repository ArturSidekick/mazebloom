import { describe, expect, it } from 'vitest'
import { LEVELS, wave } from '../data/levels.ts'
import { createWorld, step } from '../sim/index.ts'
import type { World } from '../sim/types.ts'
import { fitCamera } from './camera.ts'
import { createEntities } from './entities.ts'
import { fakeCanvas } from './recording.ts'

const area = { x: 0, y: 0, width: 800, height: 600 }

/** First Furrow with one Lancegrass by the trail and a wave of the given insects. */
function fight(group: string): World {
  const world = createWorld({ ...LEVELS[0]!, waves: [wave(group)] })
  step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
  step(world, [{ type: 'call' }])
  world.events.length = 0
  return world
}

describe('insects', () => {
  it('are tracked while they live and forgotten when they are gone', () => {
    const world = fight('3A@0.5')
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    const entities = createEntities(() => null)
    let most = 0
    for (let i = 0; i < 3000 && world.phase === 'wave'; i++) {
      step(world)
      entities.onEvents(world.events)
      world.events.length = 0
      entities.drawInsects(fake.rec.ctx, world, cam, i / 60, 1 / 60)
      expect(entities.tracked()).toBe(world.insects.length)
      most = Math.max(most, entities.tracked())
    }
    expect(most).toBe(3)
    expect(world.insects).toHaveLength(0)
    expect(entities.tracked()).toBe(0)
    expect(fake.rec.problems).toEqual([])
    expect(fake.rec.depth).toBe(0)
  })

  it('show a health bar once hurt, in ink, dark and bright: three strokes for all of them', () => {
    const world = fight('1S')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const strokesWith = (colour: string): number => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 0)
      const calls = fake.rec.calls
      return calls.filter((c, i) => c.name === 'stroke' && lastStroke(calls, i) === colour).length
    }
    expect(world.insects[0]!.hp).toBe(world.insects[0]!.maxHp)
    expect(strokesWith('#B5D94C')).toBe(0)
    for (let i = 0; i < 600 && world.insects[0]!.hp === world.insects[0]!.maxHp; i++) step(world)
    expect(world.insects[0]!.hp).toBeLessThan(world.insects[0]!.maxHp)
    expect(strokesWith('#B5D94C')).toBe(1)
    expect(strokesWith('#4A3F4F')).toBe(1)
  })

  it('never show a bar over an aphid', () => {
    const world = fight('6P@0.3')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    for (let i = 0; i < 3000 && world.phase === 'wave'; i++) {
      step(world)
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      expect(fake.rec.colours.has('#B5D94C')).toBe(false)
    }
  })

  it('face the way they walk at first sight, then turn smoothly rather than snap', () => {
    const world = createWorld(LEVELS[2]!)
    // Rockery's first burrow opens south; a wall two cells down turns the trail east.
    step(world, [{ type: 'place', plant: 'bramblet', x: 0, y: 3 }])
    step(world, [{ type: 'call' }])
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const angle = (): number => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      return fake.rec.calls.find((c) => c.name === 'rotate')!.args[0] as number
    }
    expect(angle()).toBeCloseTo(Math.PI / 2)
    const first = world.insects[0]!
    while (first.heading === 2) {
      step(world)
      if (first.heading === 2) angle()
    }
    // The heading has just changed to east (0 rad): the drawn angle is on its way, not there yet.
    const turning = angle()
    expect(turning).toBeLessThan(Math.PI / 2)
    expect(turning).toBeGreaterThan(0.5)
    for (let i = 0; i < 20; i++) angle()
    expect(angle()).toBeCloseTo(0, 1)
  })
})

describe('plants', () => {
  it('draw settled walls from the frame strip and everything else live', () => {
    const world = createWorld(LEVELS[1]!)
    step(world, [
      { type: 'place', plant: 'bramblet', x: 3, y: 1 },
      { type: 'place', plant: 'bramblet', x: 3, y: 2 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 3 },
    ])
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    const entities = createEntities(() => fake.canvas.ownerDocument.createElement('canvas'))
    // Just planted: still popping, so drawn live.
    entities.drawPlants(fake.rec.ctx, world, cam, 0, 2)
    expect(fake.rec.count('drawImage')).toBe(0)
    for (let i = 0; i < 12; i++) step(world)
    fake.rec.clear()
    entities.drawPlants(fake.rec.ctx, world, cam, 0, 2)
    expect(fake.rec.count('drawImage')).toBe(2)
    expect(fake.rec.problems).toEqual([])
    expect(fake.rec.depth).toBe(0)
  })
})

/** The strokeStyle in force at call `index`. */
function lastStroke(calls: { name: string; args: unknown[] }[], index: number): string {
  for (let i = index; i >= 0; i--) {
    if (calls[i]!.name === 'set strokeStyle') return String(calls[i]!.args[0])
  }
  return ''
}
