import { describe, expect, it } from 'vitest'
import { TICK_RATE } from './constants.ts'
import { TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { checkGrow, checkPlace, checkSell, plantAtCell, plantCoverage, step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, LevelDef, PlantId, World } from './types.ts'

const firstFurrow = TEST_LEVELS[0]!
const ROOTING = TEST_RULES.rootingSeconds * TICK_RATE

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const steps = (world: World) => world.routes.map((r) => r.length - 1)

/** A straight walk along the middle row with room to build on both sides. */
const lane = (over: Partial<LevelDef> = {}) => drawLevel(['.......', 'E.....A', '.......'], over)

/** Calls the wave and steps until the first insect is walking out of column `x`. */
function walkTo(world: World, x: number, y = 1): void {
  step(world, [{ type: 'call' }])
  runUntil(world, (w) => w.insects[0]!.from === y * w.cols + x)
  world.events.length = 0
}

describe('the maze rule on First Furrow', () => {
  it('lengthens the route gap by gap and refuses to close the last one', () => {
    const world = createWorld(firstFurrow)
    expect(steps(world)).toEqual([8])
    step(world, [place('bramblet', 4, 4)])
    expect(steps(world)).toEqual([14])
    step(world, [place('bramblet', 4, 1)])
    expect(steps(world)).toEqual([16])

    const check = checkPlace(world, 'bramblet', 4, 8)
    expect(check).toEqual({ ok: false, reason: 'blocks', routes: [null] })
    world.events.length = 0
    step(world, [place('bramblet', 4, 8)])
    expect(world.events).toEqual([{ type: 'rejected', command: 'place', reason: 'blocks', x: 4, y: 8 }])
    expect(steps(world)).toEqual([16])
    expect(world.plants).toHaveLength(2)
    expect(world.dew).toBe(110 - 20)
  })

  it('previews exactly the routes the world has after the placement', () => {
    const world = createWorld(firstFurrow)
    expect(checkPlace(world, 'bramblet', 4, 4).routes).not.toEqual(world.routes)
    for (const [x, y] of [
      [4, 4],
      [4, 1],
      [2, 7],
      [3, 7],
    ] as const) {
      const check = checkPlace(world, 'bramblet', x, y)
      expect(check.ok).toBe(true)
      expect(check.reason).toBeNull()
      step(world, [place('bramblet', x, y)])
      expect(world.routes).toEqual(check.routes)
    }
  })

  it('is pure: a check changes nothing', () => {
    const world = createWorld(firstFurrow)
    const before = JSON.stringify(world)
    checkPlace(world, 'bramblet', 4, 4)
    checkPlace(world, 'lancegrass', 4, 8)
    checkGrow(world, 4, 4, 'lancegrass')
    checkSell(world, 4, 4)
    plantCoverage(world, 'lancegrass', 4, 4, 1)
    expect(JSON.stringify(world)).toBe(before)
  })

  it('a placed plant blocks at once: grid, flow, routes and version all follow', () => {
    const world = createWorld(firstFurrow)
    const version = world.gridVersion
    step(world, [place('bramblet', 4, 4)])
    const cell = 4 * 9 + 4
    expect(world.walkable[cell]).toBe(0)
    expect(world.plantAt[cell]).toBe(0)
    expect(world.flow[world.entranceCells[0]!]).toBe(14)
    expect(world.gridVersion).toBe(version + 1)
    expect(plantAtCell(world, 4, 4)).toMatchObject({ id: 0, kind: 'bramblet', cell, x: 4, y: 4, bornTick: 0 })
    step(world, [{ type: 'sell', x: 4, y: 4 }])
    expect(world.walkable[cell]).toBe(1)
    expect(world.plantAt[cell]).toBe(-1)
    expect(steps(world)).toEqual([8])
    expect(world.gridVersion).toBe(version + 2)
  })

  it('with two entrances, previews null only for the one that is cut', () => {
    const world = createWorld(drawLevel(['E.#..', '....A', 'E....']))
    step(world, [place('bramblet', 1, 1)])
    expect(checkPlace(world, 'bramblet', 3, 1).ok).toBe(true)
    const cut = checkPlace(world, 'bramblet', 0, 1)
    expect(cut.reason).toBe('blocks')
    expect(cut.routes![0]).toBeNull()
    expect(cut.routes![1]).toEqual([10, 11, 12, 13, 14, 9])
  })
})

describe('checkPlace reasons, most fundamental first', () => {
  const reasonOf = (world: World, plant: PlantId, x: number, y: number) =>
    checkPlace(world, plant, x, y).reason

  it('over: the level has ended (beats tray)', () => {
    const world = createWorld(firstFurrow)
    world.phase = 'lost'
    expect(checkPlace(world, 'gumweed', -1, -1)).toEqual({ ok: false, reason: 'over', routes: null })
    world.phase = 'won'
    expect(reasonOf(world, 'bramblet', 1, 1)).toBe('over')
  })

  it('tray: the level does not offer the plant (beats bounds)', () => {
    const world = createWorld(firstFurrow)
    expect(checkPlace(world, 'gumweed', 1, 1)).toEqual({ ok: false, reason: 'tray', routes: null })
    expect(reasonOf(world, 'coilvine', -1, 0)).toBe('tray')
    expect(reasonOf(world, 'rose' as PlantId, 1, 1)).toBe('tray')
  })

  it('bounds: outside the field, or not a cell at all', () => {
    const world = createWorld(firstFurrow)
    for (const [x, y] of [
      [-1, 0],
      [0, -1],
      [9, 0],
      [0, 9],
      [1.5, 1],
      [1, NaN],
    ] as const) {
      expect(checkPlace(world, 'bramblet', x, y)).toEqual({ ok: false, reason: 'bounds', routes: null })
    }
  })

  it('terrain: rock, water, an entrance or the apple (beats dew)', () => {
    const world = createWorld(TEST_LEVELS[1]!)
    world.dew = 0
    for (const [x, y] of [
      [10, 0],
      [5, 3],
      [0, 1],
      [0, 7],
      [10, 4],
    ] as const) {
      expect(checkPlace(world, 'bramblet', x, y)).toEqual({ ok: false, reason: 'terrain', routes: null })
    }
  })

  it('occupied: there is already a plant (beats dew)', () => {
    const world = createWorld(firstFurrow)
    step(world, [place('bramblet', 2, 2)])
    world.dew = 0
    expect(checkPlace(world, 'bramblet', 2, 2)).toEqual({ ok: false, reason: 'occupied', routes: null })
  })

  it('insect: one is leaving the cell or stepping into it (beats blocks and dew)', () => {
    // One row: any plant on the walk would also cut it, so this pins insect ahead of blocks.
    const world = createWorld(drawLevel(['E.....A']))
    walkTo(world, 2, 0)
    world.dew = 0
    expect(world.insects[0]).toMatchObject({ from: 2, to: 3 })
    expect(checkPlace(world, 'bramblet', 2, 0)).toEqual({ ok: false, reason: 'insect', routes: null })
    expect(checkPlace(world, 'bramblet', 3, 0)).toEqual({ ok: false, reason: 'insect', routes: null })
    expect(reasonOf(world, 'bramblet', 4, 0)).toBe('blocks')
    expect(reasonOf(world, 'bramblet', 1, 0)).toBe('blocks')
  })

  it('blocks: it would cut every way to the apple (beats dew); routes are still previewed', () => {
    const world = createWorld(firstFurrow)
    run(world, 1, [place('bramblet', 4, 4), place('bramblet', 4, 1)])
    world.dew = 0
    expect(checkPlace(world, 'bramblet', 4, 8)).toEqual({ ok: false, reason: 'blocks', routes: [null] })
  })

  it('reroutes: mid-wave it would lengthen the way of a walking insect (beats dew)', () => {
    const world = createWorld(lane())
    walkTo(world, 2)
    world.dew = 0
    const check = checkPlace(world, 'bramblet', 5, 1)
    expect(check.ok).toBe(false)
    expect(check.reason).toBe('reroutes')
    expect(check.routes!.map((r) => r!.length - 1)).toEqual([8])
  })

  it('dew: everything else is fine but it costs too much; routes are still previewed', () => {
    const world = createWorld(firstFurrow)
    world.dew = 59
    const check = checkPlace(world, 'lancegrass', 4, 4)
    expect(check.ok).toBe(false)
    expect(check.reason).toBe('dew')
    expect(check.routes!.map((r) => r!.length - 1)).toEqual([14])
    world.dew = 60
    expect(checkPlace(world, 'lancegrass', 4, 4).ok).toBe(true)
  })

  it('a refused placement changes nothing but the event list', () => {
    const world = createWorld(firstFurrow)
    world.dew = 5
    const before = JSON.stringify({ ...world, events: [], tick: 0 })
    step(world, [
      place('bramblet', 1, 1),
      place('bramblet', 4, 0),
      place('gumweed', 1, 1),
      place('bramblet', 99, 0),
    ])
    expect(only(world.events, 'rejected').map((e) => e.reason)).toEqual(['dew', 'terrain', 'tray', 'bounds'])
    expect(JSON.stringify({ ...world, events: [], tick: 0 })).toBe(before)
  })
})

describe('roots hold: building during a wave', () => {
  it('refuses a plant on the cell an insect is leaving or entering', () => {
    const world = createWorld(lane())
    walkTo(world, 2)
    step(world, [place('bramblet', 2, 1), place('bramblet', 3, 1)])
    expect(only(world.events, 'rejected').map((e) => e.reason)).toEqual(['insect', 'insect'])
    expect(world.plants).toHaveLength(0)
  })

  it('refuses a plant that lengthens the way of an insect already walking', () => {
    const world = createWorld(lane())
    walkTo(world, 2)
    step(world, [place('bramblet', 4, 1)])
    expect(world.events).toEqual([{ type: 'rejected', command: 'place', reason: 'reroutes', x: 4, y: 1 }])
    expect(steps(world)).toEqual([6])
  })

  it('refuses a plant that lengthens the way of insects still to spawn, until the last one is out', () => {
    const world = createWorld(lane({ waves: [wave('2A@4')] }))
    walkTo(world, 3)
    expect(world.pending).toHaveLength(1)
    // Behind the walker: its own way is untouched, but the second ant would have to bend around.
    const early = checkPlace(world, 'bramblet', 1, 1)
    expect(early.reason).toBe('reroutes')
    expect(early.routes!.map((r) => r!.length - 1)).toEqual([8])
    step(world, [place('bramblet', 1, 1)])
    expect(world.events).toEqual([{ type: 'rejected', command: 'place', reason: 'reroutes', x: 1, y: 1 }])
    expect(steps(world)).toEqual([6])

    // Once the second ant has spawned and walked past, nobody is left to delay: the same plant is fine.
    runUntil(world, (w) => w.pending.length === 0 && w.insects.every((i) => i.from % w.cols >= 2))
    world.events.length = 0
    expect(checkPlace(world, 'bramblet', 1, 1).ok).toBe(true)
    step(world, [place('bramblet', 1, 1)])
    expect(only(world.events, 'placed')).toEqual([
      { type: 'placed', plant: 0, kind: 'bramblet', cell: 8, midWave: true },
    ])
    expect(steps(world)).toEqual([8])
  })

  it('accepts a plant off the trail, which blocks at once but has to root first', () => {
    const world = createWorld(lane())
    walkTo(world, 1)
    const version = world.gridVersion
    step(world, [place('lancegrass', 3, 0)])
    const plant = plantAtCell(world, 3, 0)!
    expect(world.walkable[3]).toBe(0)
    expect(world.gridVersion).toBe(version + 1)
    expect(plant.rootingTotal).toBe(ROOTING)
    expect(plant.rooting).toBe(ROOTING - 1)
    expect(plant.bornTick).toBe(world.tick - 1)
  })

  it('refuses to sell anything while the wave lasts', () => {
    const world = createWorld(lane())
    run(world, 1, [place('bramblet', 3, 0)])
    walkTo(world, 1)
    step(world, [{ type: 'sell', x: 3, y: 0 }])
    expect(world.events).toEqual([{ type: 'rejected', command: 'sell', reason: 'wave', x: 3, y: 0 }])
    expect(world.plants).toHaveLength(1)
  })
})

describe('checkGrow reasons, in order', () => {
  const walled = () => {
    const world = createWorld(firstFurrow)
    run(world, 1, [place('bramblet', 2, 2), place('lancegrass', 6, 6)])
    return world
  }

  it('over (beats bounds)', () => {
    const world = walled()
    world.phase = 'won'
    expect(checkGrow(world, -1, 0, 'lancegrass')).toEqual({ ok: false, reason: 'over', cost: 0 })
  })

  it('bounds (beats empty)', () => {
    const world = walled()
    expect(checkGrow(world, 9, 0, 'lancegrass')).toEqual({ ok: false, reason: 'bounds', cost: 0 })
    expect(checkGrow(world, 0.5, 0, 'lancegrass').reason).toBe('bounds')
  })

  it('empty: no plant on the cell (beats notAttacker)', () => {
    const world = walled()
    expect(checkGrow(world, 1, 1, 'bramblet')).toEqual({ ok: false, reason: 'empty', cost: 0 })
  })

  it('notWall: the plant there is not a wall (beats notAttacker)', () => {
    const world = walled()
    expect(checkGrow(world, 6, 6, 'bramblet')).toEqual({ ok: false, reason: 'notWall', cost: 0 })
    expect(checkGrow(world, 6, 6, 'lancegrass').reason).toBe('notWall')
  })

  it('notAttacker: growing into a wall, or into a plant the level does not offer (beats dew)', () => {
    const world = walled()
    world.dew = 0
    expect(checkGrow(world, 2, 2, 'bramblet')).toEqual({ ok: false, reason: 'notAttacker', cost: 0 })
    expect(checkGrow(world, 2, 2, 'coilvine')).toEqual({ ok: false, reason: 'notAttacker', cost: 0 })
  })

  it('dew: reports the price difference it cannot pay', () => {
    const world = walled()
    world.dew = 49
    expect(checkGrow(world, 2, 2, 'lancegrass')).toEqual({ ok: false, reason: 'dew', cost: 50 })
    world.dew = 50
    expect(checkGrow(world, 2, 2, 'lancegrass')).toEqual({ ok: true, reason: null, cost: 50 })
  })

  it('a refused grow emits rejected and changes nothing', () => {
    const world = walled()
    world.events.length = 0
    step(world, [{ type: 'grow', x: 6, y: 6, into: 'lancegrass' }])
    expect(world.events).toEqual([{ type: 'rejected', command: 'grow', reason: 'notWall', x: 6, y: 6 }])
    expect(world.dew).toBe(110 - 70)
  })
})

describe('growing', () => {
  it('keeps id and cell, never changes the route, and is ready at once in calm', () => {
    const world = createWorld(firstFurrow)
    run(world, 3, [place('bramblet', 4, 4)])
    const routes = world.routes
    const version = world.gridVersion
    step(world, [{ type: 'grow', x: 4, y: 4, into: 'lancegrass' }])
    expect(world.plants).toHaveLength(1)
    expect(world.plants[0]).toMatchObject({
      id: 0,
      kind: 'lancegrass',
      cell: 40,
      rooting: 0,
      rootingTotal: 0,
      bornTick: 3,
    })
    expect(world.routes).toBe(routes)
    expect(world.gridVersion).toBe(version)
    expect(world.dew).toBe(110 - 10 - 50)
  })

  it('is allowed mid-wave even on the trail side of an insect, and then roots', () => {
    const world = createWorld(lane())
    run(world, 1, [place('bramblet', 3, 0)])
    walkTo(world, 2)
    step(world, [{ type: 'grow', x: 3, y: 0, into: 'coilvine' }])
    expect(only(world.events, 'grown')).toEqual([
      { type: 'grown', plant: 0, from: 'bramblet', into: 'coilvine', cell: 3, midWave: true },
    ])
    expect(world.plants[0]).toMatchObject({ kind: 'coilvine', rooting: ROOTING - 1, rootingTotal: ROOTING })
  })
})

describe('checkSell reasons, in order', () => {
  it('over (beats bounds), bounds (beats empty), empty', () => {
    const world = createWorld(firstFurrow)
    expect(checkSell(world, -1, 0)).toEqual({
      ok: false,
      reason: 'bounds',
      refund: 0,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, 3, 3.5)).toEqual({
      ok: false,
      reason: 'bounds',
      refund: 0,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, 3, 3)).toEqual({
      ok: false,
      reason: 'empty',
      refund: 0,
      undo: false,
      becomes: null,
    })
    world.phase = 'lost'
    expect(checkSell(world, -1, 0)).toEqual({
      ok: false,
      reason: 'over',
      refund: 0,
      undo: false,
      becomes: null,
    })
  })

  it('wave: nothing may be sold while a wave lasts, but the refund is still shown', () => {
    const world = createWorld(firstFurrow)
    run(world, 1, [place('lancegrass', 2, 2)])
    expect(checkSell(world, 2, 2)).toEqual({ ok: true, reason: null, refund: 60, undo: false, becomes: null })
    run(world, 1, [{ type: 'call' }])
    expect(checkSell(world, 2, 2)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, 3, 3).reason).toBe('empty')
  })
})

describe('plantCoverage', () => {
  // (4,3) is the plant under test. Rock above at (4,0), water to the west at (1,3), a wall below at (4,5).
  const garden = () => {
    const world = createWorld(
      drawLevel(['....#....', '.........', '.........', '.~.......', '.........', '.........', 'E.......A']),
    )
    run(world, 1, [place('bramblet', 4, 5)])
    return world
  }
  const cells = (...xy: [number, number][]) => xy.map(([x, y]) => y * 9 + x)

  it('line: four arms N, E, S, W, stopping before rocks and plants, passing over water', () => {
    const world = garden()
    expect(plantCoverage(world, 'lancegrass', 4, 3, 1)).toEqual(
      cells([4, 2], [4, 1], [5, 3], [6, 3], [7, 3], [8, 3], [4, 4], [3, 3], [2, 3], [1, 3], [0, 3]),
    )
  })

  it('line: arms stop at the edge of the field and at the range', () => {
    const world = garden()
    expect(plantCoverage(world, 'lancegrass', 0, 0, 1)).toEqual(
      cells([1, 0], [2, 0], [3, 0], [0, 1], [0, 2], [0, 3], [0, 4]),
    )
  })

  it('is the same for a preview on an empty cell and for the plant once it stands there', () => {
    const world = garden()
    const preview = plantCoverage(world, 'lancegrass', 4, 3, 1)
    run(world, 1, [place('lancegrass', 4, 3)])
    expect(plantCoverage(world, 'lancegrass', 4, 3, 1)).toEqual(preview)
  })

  it('ring: the in-bounds neighbours, walkable or not', () => {
    const world = garden()
    expect(plantCoverage(world, 'coilvine', 4, 4, 1)).toEqual(
      cells([3, 3], [4, 3], [5, 3], [3, 4], [5, 4], [3, 5], [4, 5], [5, 5]),
    )
    expect(plantCoverage(world, 'coilvine', 0, 0, 1)).toEqual(cells([1, 0], [0, 1], [1, 1]))
    expect(plantCoverage(world, 'coilvine', 8, 6, 1)).toEqual(cells([7, 5], [8, 5], [7, 6]))
  })

  it('slow: every other cell whose centre is within the radius', () => {
    const world = garden()
    // Radius 1.5 reaches the diagonals (1.41) but not two cells straight out (2).
    expect(plantCoverage(world, 'gumweed', 4, 3, 1)).toEqual(
      cells([3, 2], [4, 2], [5, 2], [3, 3], [5, 3], [3, 4], [4, 4], [5, 4]),
    )
  })

  it('wall: none; off the field: none', () => {
    const world = garden()
    expect(plantCoverage(world, 'bramblet', 4, 3, 1)).toEqual([])
    expect(plantCoverage(world, 'lancegrass', -1, 3, 1)).toEqual([])
  })
})
