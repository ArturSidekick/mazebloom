/**
 * The dash (the dash test of steps a and c; interaction rows 56 to 58, 95, 96) and dashRuns. The
 * Rhinoceros Beetle of TEST_DEFS walks 0.5 cells a second and charges at 3 down any straight of 4 cells
 * or more; it is also unslowable, so a test of the dash under a slow gives the dash to a plain insect.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { abilityOf, dashRuns, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, GameDefs, LevelDef, PlantId, SimEvent, World } from './types.ts'

const DASH = abilityOf(TEST_DEFS.insects.rhino, 'dash')!
const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/** A Shield Bug that dashes at 2 down any straight of 3, and is slowed like anyone. */
const DASHING_SHIELD: GameDefs = {
  ...TEST_DEFS,
  insects: {
    ...TEST_DEFS.insects,
    shield: { ...TEST_DEFS.insects.shield, hp: 1e6, abilities: [{ kind: 'dash', minCells: 3, speed: 2 }] },
  },
}

/** CHARGE's bed: two cells south, six east along row 2, two south to the apple. */
const charge = (over: Partial<LevelDef> = {}): LevelDef => ({
  ...drawLevel(['E.....', '......', '......', '......', '.....A'], {
    terrain: ['......', '......', '......', '#.....', '......'],
    waves: [wave('1H'), wave('1A')],
  }),
  entrances: [{ x: 0, y: 0, heading: 2 }],
  ...over,
})

function play(world: World, ticks = 20000): SimEvent[] {
  const events: SimEvent[] = []
  for (let t = 0; t < ticks && world.phase === 'wave'; t++) {
    world.events.length = 0
    step(world)
    events.push(...world.events)
  }
  return events
}

describe('dashRuns: the straights of a route at least minCells long', () => {
  // A 6-wide grid: east +1, south +6.
  it('a straight route is one straight, burrow to apple', () => {
    expect(dashRuns([0, 1, 2, 3, 4], 6, 4)).toEqual([{ from: 0, to: 4 }])
    expect(dashRuns([0, 1, 2, 3, 4], 6, 5)).toEqual([{ from: 0, to: 4 }])
    expect(dashRuns([0, 1, 2, 3, 4], 6, 6)).toEqual([])
  })

  it('two straights share their corner: it ends one and begins the next', () => {
    // East 0..3, then south 3, 9, 15, 21.
    expect(dashRuns([0, 1, 2, 3, 9, 15, 21], 6, 4)).toEqual([
      { from: 0, to: 3 },
      { from: 3, to: 6 },
    ])
    expect(dashRuns([0, 1, 2, 3, 9, 15, 21], 6, 2)).toEqual([
      { from: 0, to: 3 },
      { from: 3, to: 6 },
    ])
  })

  it('a staircase has no straight longer than two cells', () => {
    const stairs = [0, 1, 7, 8, 14, 15, 21]
    expect(dashRuns(stairs, 6, 3)).toEqual([])
    expect(dashRuns(stairs, 6, 2)).toHaveLength(6)
  })

  it('every heading counts: west and north as well', () => {
    // From (5,5) west to (2,5), north to (2,2): cells 35..32, then 26, 20, 14.
    expect(dashRuns([35, 34, 33, 32, 26, 20, 14], 6, 4)).toEqual([
      { from: 0, to: 3 },
      { from: 3, to: 6 },
    ])
  })

  it('nothing for a route of one cell or none, and cells that are no neighbours end a straight', () => {
    expect(dashRuns([], 6, 2)).toEqual([])
    expect(dashRuns([7], 6, 2)).toEqual([])
    // 5 to 6 is a step of +1 that wraps to the next row: no neighbour.
    expect(dashRuns([3, 4, 5, 6, 7, 8], 6, 3)).toEqual([
      { from: 0, to: 2 },
      { from: 3, to: 5 },
    ])
    // A bed one cell wide: +1 is a step south.
    expect(dashRuns([0, 1, 2, 3], 1, 4)).toEqual([{ from: 0, to: 3 }])
  })
})

describe('the dash test (rows 56, 95)', () => {
  it('CHARGE: the legs of three cells are walked, the straight of six is charged', () => {
    const world = createWorld(charge())
    expect(world.routes[0]).toEqual([0, 6, 12, 13, 14, 15, 16, 17, 23, 29])
    step(world, [CALL])
    const events = play(world)
    expect(only(events, 'dashStarted')).toEqual([
      { type: 'dashStarted', insect: 0, x: 0.5, y: 2.5, heading: 1, cells: 6 },
    ])
    expect(only(events, 'dashEnded')).toEqual([{ type: 'dashEnded', insect: 0, x: 5.5, y: 2.5 }])
    // Arriving is no end of a dash: it bit without one (row 96).
    expect(events.filter((e) => e.type === 'bite' || e.type === 'dashEnded').map((e) => e.type)).toEqual([
      'dashEnded',
      'bite',
    ])
  })

  it('exactly minCells cells dead ahead, the one it stands on counted, is a straight; one fewer is not', () => {
    const short = createWorld(
      drawLevel(['E..A'], { waves: [wave('1H')] }), // four cells: three steps ahead
    )
    step(short, [CALL])
    expect(only(short.events, 'dashStarted')).toEqual([
      { type: 'dashStarted', insect: 0, x: 0.5, y: 0.5, heading: 1, cells: 4 },
    ])
    const shorter = createWorld(drawLevel(['E.A'], { waves: [wave('1H')] }))
    step(shorter, [CALL])
    expect(only(shorter.events, 'dashStarted')).toEqual([])
    expect(DASH.minCells).toBe(4)
  })

  it('the test runs once at the burrow as it appears: spawned, then dashStarted (row 95)', () => {
    const world = createWorld(drawLevel(['E......A'], { waves: [wave('1H')] }))
    step(world, [CALL])
    expect(world.events.map((e) => e.type)).toEqual(['waveStarted', 'spawned', 'dashStarted'])
    expect(world.insects[0]!.dashing).toBe(true)
  })

  it('a dash ends at the first turn, and a new one may start at that same centre', () => {
    // East along row 0 to (5,0), then south down column 5: two straights of six sharing (5,0).
    const world = createWorld(
      drawLevel(['E.....', '######', '######', '######', '######', '.....A'], {
        terrain: ['......', '#####.', '#####.', '#####.', '#####.', '......'],
        waves: [wave('1H')],
      }),
    )
    step(world, [CALL])
    const events = [...world.events, ...play(world)]
    const dash = events.filter((e) => e.type === 'dashStarted' || e.type === 'dashEnded')
    expect(dash).toEqual([
      { type: 'dashStarted', insect: 0, x: 0.5, y: 0.5, heading: 1, cells: 6 },
      { type: 'dashEnded', insect: 0, x: 5.5, y: 0.5 },
      { type: 'dashStarted', insect: 0, x: 5.5, y: 0.5, heading: 2, cells: 6 },
    ])
  })

  it('the speed it chose counts from the next tick: the tick that crosses the centre is walked as begun', () => {
    const world = createWorld(charge())
    step(world, [CALL])
    const rhino = world.insects[0]!
    let walked = rhino.walked
    let dashing = rhino.dashing
    for (let t = 0; t < 2000 && world.insects.length > 0; t++) {
      step(world)
      const speed = dashing ? DASH.speed : TEST_DEFS.insects.rhino.speed
      expect(rhino.walked - walked).toBeCloseTo(speed * 1 * TICK_DT, 12)
      walked = rhino.walked
      dashing = rhino.dashing
    }
  })
})

describe('the dash and the rest (rows 6, 57, 58, 96)', () => {
  it('the dash replaces the base speed only: a slowed dasher charges at dash.speed * slow * TICK_DT', () => {
    const world = createWorld(
      drawLevel(['E.........A', '...........'], { waves: [wave('1S')] }),
      1,
      DASHING_SHIELD,
    )
    step(world, [place('gumweed', 4, 1)])
    step(world, [CALL])
    const shield = world.insects[0]!
    expect(shield.dashing).toBe(true)
    let slowed = 0
    for (let t = 0; t < 600 && world.insects.length > 0; t++) {
      const before = shield.progress + (shield.from % world.cols)
      const was = shield.dashing
      step(world)
      const moved = shield.progress + (shield.from % world.cols) - before
      expect(was).toBe(true)
      expect(moved).toBeCloseTo(2 * shield.slow * TICK_DT, 12)
      if (shield.slow < 1) slowed += 1
    }
    expect(slowed).toBeGreaterThan(10)
  })

  it('a dash in mud, evaluated as written: dash.speed * slow * TICK_DT, multiplied in that order', () => {
    // An ant that charges at 3 and can be slowed, in the Watering Can's mud (0.3) on its burrow.
    const defs: GameDefs = {
      ...TEST_DEFS,
      insects: {
        ...TEST_DEFS.insects,
        ant: { ...TEST_DEFS.insects.ant, abilities: [{ kind: 'dash', minCells: 4, speed: 3 }] },
      },
    }
    const level = drawLevel(['E.........A', '...........'], {
      waves: [wave('1A')],
      bonuses: [{ id: 'can', charges: 1 }],
    })
    const world = createWorld(level, 1, defs)
    step(world, [CALL])
    const ant = world.insects[0]!
    expect(ant.dashing).toBe(true)
    ant.walked = 0
    step(world, [{ type: 'bonus', bonus: 'can', x: 0, y: 0 }])
    expect(ant.slow).toBe(0.3)
    // 3 * TICK_DT * 0.3 would be 0.015.
    expect(ant.walked).toBe(0.014999999999999998)
  })

  it('the unslowable beetle charges at its full dash in sap', () => {
    const world = createWorld(drawLevel(['E.........A', '...........'], { waves: [wave('1H')] }))
    step(world, [place('gumweed', 4, 1)])
    step(world, [CALL])
    const rhino = world.insects[0]!
    for (let t = 0; t < 150; t++) {
      const walked = rhino.walked
      step(world)
      expect(rhino.slow).toBe(1)
      expect(rhino.walked - walked).toBeCloseTo(DASH.speed * TICK_DT, 12)
    }
  })

  it('a dasher killed mid-charge sends died and no dashEnded (row 96)', () => {
    const world = createWorld(drawLevel(['E.........A', '...........'], { waves: [wave('1S')] }), 1, {
      ...DASHING_SHIELD,
      insects: { ...DASHING_SHIELD.insects, shield: { ...DASHING_SHIELD.insects.shield, hp: 1 } },
    })
    step(world, [place('lancegrass', 3, 1)])
    step(world, [CALL])
    const events = play(world)
    expect(only(events, 'died')).toHaveLength(1)
    expect(only(events, 'dashEnded')).toEqual([])
  })

  it('bites and bounty are its own: a dasher is only faster (row 58)', () => {
    const world = createWorld(drawLevel(['E......A'], { waves: [wave('1H')] }))
    step(world, [CALL])
    const events = play(world)
    expect(only(events, 'bite')).toMatchObject([{ bites: TEST_DEFS.insects.rhino.bites }])
  })

  it('a plant swaps in a way of equal length: it follows the step rule and its dash ends where it turns (row 57)', () => {
    // An open bed: the beetle charges east along row 0; a wall ahead turns it south a cell early.
    const world = createWorld(
      drawLevel(['E.......', '........', '........', '.......A'], { waves: [wave('1H')], appleBites: 99 }),
    )
    step(world, [CALL])
    const rhino = world.insects[0]!
    expect(rhino.dashing).toBe(true)
    // Let it reach (2,0), then wall (5,0) off: east to (4,0) and down, no longer than before.
    while (rhino.from !== 2) step(world)
    world.events.length = 0
    step(world, [place('bramblet', 5, 0)])
    expect(only(world.events, 'placed')).toHaveLength(1)
    const events = play(world)
    const firstEnd = only(events, 'dashEnded')[0]!
    expect([firstEnd.x, firstEnd.y]).toEqual([4.5, 0.5])
  })
})
