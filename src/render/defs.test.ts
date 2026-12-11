/**
 * A world is drawn by its own definitions (world.defs), never by the shipping ones: a practice level on
 * other numbers, or a plant grown to another tier, must look the way it plays. Each test below plays on
 * definitions that differ from both the fixtures and the shipping game in the one number it is about.
 */
import { describe, expect, it } from 'vitest'
import { PALETTE } from './palette.ts'
import { TEST_DEFS, TEST_LEVELS, wave } from '../sim/fixtures.ts'
import { createWorld, plantCoverage, step } from '../sim/index.ts'
import type { Call } from './recording.ts'
import type { GameDefs, LevelDef, World } from '../sim/types.ts'
import { fitCamera, gridToScreen } from './camera.ts'
import { createEntities, type Entities } from './entities.ts'
import { laneOf, laneSpread } from './pose.ts'
import { fakeCanvas } from './recording.ts'
import { createRenderer } from './renderer.ts'
import type { ViewState } from './types.ts'
import { drawZones } from './zones.ts'

const [FIRST, TWIN] = TEST_LEVELS as [LevelDef, LevelDef]
const area = { x: 0, y: 0, width: 800, height: 600 }

/** The fixtures with `change` applied to a copy. */
function variant(change: (defs: GameDefs) => void): GameDefs {
  const defs = structuredClone(TEST_DEFS) as GameDefs
  change(defs)
  return defs
}

function view(world: World, over: Partial<ViewState> = {}): ViewState {
  return {
    camera: fitCamera(world.cols, world.rows, area),
    time: 1,
    paused: false,
    reducedMotion: true,
    ghost: null,
    touch: false,
    pointer: null,
    selectedPlant: -1,
    upgradePreview: null,
    markedInsect: -1,
    hintCells: [],
    showTrail: false,
    dewAnchor: null,
    ...over,
  }
}

/** One frame of the whole renderer. */
function frame(world: World, over: Partial<ViewState> = {}): Call[] {
  const fake = fakeCanvas()
  const renderer = createRenderer(fake.canvas)
  renderer.resize(area.width, area.height, 1)
  renderer.reset(world)
  renderer.draw(world, view(world, over), 0)
  expect(fake.rec.problems).toEqual([])
  return fake.rec.calls
}

/** Species scales in drawing order: each insect sprite scales the context to its body size once. */
function insectScales(calls: readonly Call[], sizes: readonly number[]): number[] {
  return calls
    .filter((c) => c.name === 'scale' && c.args[0] === c.args[1] && sizes.includes(c.args[0] as number))
    .map((c) => c.args[0] as number)
}

/** Walkable cells tinted as coverage: the rounded cells of the bright teal fill. */
function tintedCells(calls: readonly Call[]): number {
  let cells = 0
  for (let i = 0; i < calls.length; i++) {
    if (calls[i]!.name !== 'set fillStyle' || calls[i]!.args[0] !== PALETTE.tealLight) continue
    for (let k = i - 1; k >= 0 && calls[k]!.name !== 'beginPath'; k--)
      if (calls[k]!.name === 'moveTo') cells++
  }
  return cells
}

describe('insects are drawn by the size their world gives them', () => {
  it('at that size, and broad before small by those sizes', () => {
    // An aphid as long as a cell and a shield bug a sliver: the opposite of every roster so far.
    const defs = variant((d) => {
      d.insects.aphid.size = 0.95
      d.insects.shield.size = 0.2
      d.insects.ant.size = 0.65
    })
    const world = createWorld({ ...FIRST, waves: [wave('1S', '1A+0.3', '1P+0.6')] }, 1, defs)
    step(world, [{ type: 'call' }])
    for (let i = 0; i < 90; i++) step(world)
    expect(world.insects).toHaveLength(3)
    const drawn = insectScales(frame(world), [0.95, 0.65, 0.2])
    expect(drawn).toEqual([0.95, 0.65, 0.2])
  })
})

describe('what the entities work out from the definitions follows the world drawn', () => {
  // entities.ts keeps the drawing order, the lane widths and the weakest blow per set of definitions.
  const SIZES = [0.95, 0.65, 0.2]
  const odd = (d: GameDefs): void => {
    d.insects.aphid.size = 0.95
    d.insects.ant.size = 0.65
    d.insects.shield.size = 0.2
  }
  /** A shield bug, an ant and an aphid out on First Furrow. */
  function threeOut(defs: GameDefs): World {
    const world = createWorld({ ...FIRST, waves: [wave('1S', '1A+0.3', '1P+0.6')] }, 1, defs)
    step(world, [{ type: 'call' }])
    for (let i = 0; i < 90; i++) step(world)
    expect(world.insects).toHaveLength(3)
    return world
  }
  function drawnScales(entities: Entities, world: World, sizes: readonly number[]): number[] {
    const fake = fakeCanvas()
    entities.drawInsects(fake.rec.ctx, world, fitCamera(world.cols, world.rows, area), 0, 1 / 60)
    expect(fake.rec.problems).toEqual([])
    return insectScales(fake.rec.calls, sizes)
  }
  const fixtureOrder = (['shield', 'ant', 'aphid'] as const)
    .map((kind) => TEST_DEFS.insects[kind].size)
    .sort((a, b) => b - a)

  it('a second world on other definitions is drawn by its own, with no reset between', () => {
    const entities = createEntities(() => null)
    expect(drawnScales(entities, threeOut(TEST_DEFS), fixtureOrder)).toEqual(fixtureOrder)
    // the same entities, another world: broad before small by ITS sizes, which turn the order round
    expect(drawnScales(entities, threeOut(variant(odd)), SIZES)).toEqual(SIZES)
    // and back again
    expect(drawnScales(entities, threeOut(TEST_DEFS), fixtureOrder)).toEqual(fixtureOrder)
  })

  it('definitions retuned in place are read again after reset()', () => {
    // What a balance harness does: one definitions object, changed between two games.
    const defs = variant(() => {})
    const entities = createEntities(() => null)
    expect(drawnScales(entities, threeOut(defs), fixtureOrder)).toEqual(fixtureOrder)
    odd(defs)
    entities.reset()
    expect(drawnScales(entities, threeOut(defs), SIZES)).toEqual(SIZES)
  })

  it('a broad body keeps nearer the middle of the trail than a small one', () => {
    // The same ant on the same step of the same level; only its body size differs.
    function offCentre(size: number): { cells: number; id: number } {
      const defs = variant((d) => {
        d.insects.ant.size = size
      })
      const world = createWorld({ ...FIRST, waves: [wave('1A')] }, 1, defs)
      step(world, [{ type: 'call' }])
      for (let i = 0; i < 150; i++) step(world)
      const ant = world.insects[0]!
      // well past the burrow, where it has fanned out to its lane, and well short of the apple
      expect(ant.walked).toBeGreaterThan(1)
      expect(ant.walked).toBeLessThan(5)
      const cam = fitCamera(world.cols, world.rows, area)
      const fake = fakeCanvas()
      createEntities(() => null).drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      // an insect is put in place by a translate, a rotate and a scale, in that order
      const calls = fake.rec.calls
      const at = calls.findIndex(
        (c, i) => c.name === 'translate' && calls[i + 1]?.name === 'rotate' && calls[i + 2]?.name === 'scale',
      )
      expect(at).toBeGreaterThanOrEqual(0)
      const [x, y] = calls[at]!.args as [number, number]
      const centre = gridToScreen(cam, ant.x, ant.y)
      return { cells: Math.hypot(x - centre.x, y - centre.y) / cam.cell, id: ant.id }
    }
    const broad = offCentre(0.95)
    const small = offCentre(0.3)
    expect(broad.id).toBe(small.id)
    expect(broad.cells).toBeGreaterThan(0)
    expect(broad.cells).toBeLessThan(small.cells)
    // each is its lane's share of what a body of that size leaves free of the trail
    const lane = Math.abs(laneOf(small.id))
    expect(broad.cells).toBeCloseTo(lane * laneSpread('ant', 0.95), 6)
    expect(small.cells).toBeCloseTo(lane * laneSpread('ant', 0.3), 6)
  })
})

describe('bonus zones are drawn by the effect their world gives them', () => {
  // Fire made a cloud, spray made a burn: a zone shows its effect, whatever its name.
  const defs = variant((d) => {
    d.bonuses.fire.effect = { kind: 'cloud', radius: 2.25, duration: 4, dps: 5 }
    d.bonuses.spray.effect = { kind: 'burn', cells: 5, duration: 4, dps: 5, ablazeDuration: 1, ablazeDps: 1 }
  })

  function dropped(bonus: 'spray' | 'fire'): World {
    const world = createWorld({ ...TWIN, waves: [wave('4A@1/E1')] }, 1, defs)
    step(world, [{ type: 'call' }])
    step(world, [{ type: 'bonus', bonus, x: 1, y: 1 }])
    expect(world.events.some((e) => e.type === 'rejected')).toBe(false)
    for (let i = 0; i < 30; i++) step(world)
    expect(world.zones).toHaveLength(1)
    return world
  }

  function zoneColours(world: World): Set<string> {
    const fake = fakeCanvas()
    drawZones(fake.rec.ctx, world, fitCamera(world.cols, world.rows, area), 1, true)
    expect(fake.rec.problems).toEqual([])
    return fake.rec.colours
  }

  it('a fire that is a cloud is a cloud of its radius, with no flame', () => {
    const world = dropped('fire')
    expect(world.zones[0]!.radius).toBe(2.25)
    const colours = zoneColours(world)
    expect(colours.has(PALETTE.spray)).toBe(true)
    expect(colours.has(PALETTE.flame)).toBe(false)
  })

  it('a spray that burns is flames along the trail, with no cloud', () => {
    const world = dropped('spray')
    expect(world.zones[0]!.cells).toHaveLength(5)
    const colours = zoneColours(world)
    expect(colours.has(PALETTE.flame)).toBe(true)
    expect(colours.has(PALETTE.spray)).toBe(false)
  })
})

describe('a selected plant shows the reach its world gives it', () => {
  function selected(defs: GameDefs, plant: 'bramblet' | 'lancegrass'): { world: World; calls: Call[] } {
    const world = createWorld({ ...FIRST, startDew: 500 }, 1, defs)
    step(world, [{ type: 'place', plant, x: 2, y: 3 }])
    expect(world.plants).toHaveLength(1)
    return { world, calls: frame(world, { selectedPlant: world.plants[0]!.id }) }
  }
  const walkable = (world: World, cells: number[]): number =>
    cells.filter((c) => world.walkable[c] === 1).length

  it('a hedge that is no wall there shows the line it strikes', () => {
    const defs = variant((d) => {
      d.plants.bramblet.wall = false
      d.plants.bramblet.tiers[0]!.attack = { kind: 'line', damage: 5, range: 2, interval: 1, maxTargets: 1 }
    })
    const { world, calls } = selected(defs, 'bramblet')
    const reach = walkable(world, plantCoverage(world, 'bramblet', 2, 3, 1))
    expect(reach).toBeGreaterThan(0)
    expect(tintedCells(calls)).toBe(reach)
  })

  it('a plant that is a wall there shows none', () => {
    const defs = variant((d) => {
      d.plants.lancegrass.wall = true
    })
    expect(tintedCells(selected(defs, 'lancegrass').calls)).toBe(0)
    // and on the fixtures, where it is no wall, the same plant shows its line
    expect(tintedCells(selected(TEST_DEFS, 'lancegrass').calls)).toBeGreaterThan(0)
  })

  it('a line as long as its range there', () => {
    for (const range of [1, 3]) {
      const defs = variant((d) => {
        d.plants.lancegrass.tiers[0]!.attack = { kind: 'line', damage: 10, range, interval: 1, maxTargets: 3 }
      })
      const { world, calls } = selected(defs, 'lancegrass')
      expect(tintedCells(calls)).toBe(walkable(world, plantCoverage(world, 'lancegrass', 2, 3, 1)))
    }
    const short = selected(
      variant((d) => {
        d.plants.lancegrass.tiers[0]!.attack = {
          kind: 'line',
          damage: 10,
          range: 1,
          interval: 1,
          maxTargets: 3,
        }
      }),
      'lancegrass',
    )
    // First Furrow's (2, 3) has open ground on every side: a range of one tints at most four cells.
    expect(tintedCells(short.calls)).toBeLessThanOrEqual(4)
  })
})

describe('health bars follow the blows of their world', () => {
  it('a bug that survives the weakest blow there shows its bar, even an aphid', () => {
    // Blows of one: an aphid of eight health lives through one, so its bar is worth showing.
    const defs = variant((d) => {
      // Every tier: the weakest blow is taken over all of them (weakestHit).
      for (const tier of d.plants.lancegrass.tiers) {
        tier.attack = { kind: 'line', damage: 1, range: 4, interval: 1, maxTargets: 3 }
      }
      for (const tier of d.plants.coilvine.tiers) {
        tier.attack = { kind: 'ring', damage: 1, interval: 1, targets: 1 }
      }
    })
    const world = createWorld({ ...FIRST, waves: [wave('1P')] }, 1, defs)
    step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(world, [{ type: 'call' }])
    world.events.length = 0
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const bars = (): boolean => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      return fake.rec.colours.has(PALETTE.sprout)
    }
    let hit = false
    for (let i = 0; i < 900 && !hit; i++) {
      expect(bars()).toBe(false)
      step(world)
      hit = world.events.some((e) => e.type === 'hit') && world.insects.length > 0
      entities.onEvents(world.events)
      world.events.length = 0
    }
    expect(hit).toBe(true)
    expect(world.insects[0]!.hp).toBe(world.insects[0]!.maxHp - 1)
    expect(bars()).toBe(true)
  })
})
