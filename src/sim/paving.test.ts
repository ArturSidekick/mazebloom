/**
 * Paving ('=' in LevelDef.terrain): ground insects walk on and nobody may plant on. Lines pass over it
 * and fire burns on it. Rows 62, 63, 65 and 68 of the interaction table, as far as slice 0 goes.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { checkBonus, checkGrow, checkPlace, plantCoverage, step } from './index.ts'
import { createRng } from './rng.ts'
import { createWorld, drawLevel, only, randomCommands, runUntil, validateLevel } from './testkit.ts'
import { TERRAIN_BUILD, TERRAIN_OPEN, TERRAIN_WALK, type Command, type PlantId, type World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const flags = (world: World, x: number, y: number) => world.terrain[y * world.cols + x]

/** One row with three flagstones in the middle of the only way to the apple. */
const causeway = () => drawLevel(['E.===.A'])
/** The trail runs along row 0; a flagstone on it at (3,0) and one below it at (3,1), then open soil. */
const crossing = (below = '=') => drawLevel(['E..=..A', `...${below}...`, '.......'])

describe('Paving: validateLevel accepts it', () => {
  it('a level with = cells is sound, and createWorld builds it', () => {
    expect(validateLevel(causeway())).toEqual([])
    expect(validateLevel(crossing())).toEqual([])
    expect(() => createWorld(causeway())).not.toThrow()
  })

  it('any other unknown terrain character is still refused', () => {
    expect(validateLevel(drawLevel(['E.=+.A'])).join('\n')).toMatch(/unknown cell "\+"/)
  })

  it('a flagstone is walked on and seen over, never built on', () => {
    const world = createWorld(crossing())
    expect(flags(world, 3, 0)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    expect(flags(world, 3, 1)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    // Soil beside it is as it always was.
    expect(flags(world, 2, 1)).toBe(TERRAIN_WALK | TERRAIN_BUILD | TERRAIN_OPEN)
    expect(world.walkable[3]).toBe(1)
    expect(world.walkable[world.cols + 3]).toBe(1)
  })
})

describe('Paving: walkable', () => {
  it('the trail crosses it: an insect walks over the flagstones to the apple', () => {
    const world = createWorld(causeway())
    expect(world.routes).toEqual([[0, 1, 2, 3, 4, 5, 6]])
    step(world, [CALL])
    const stoodOn = new Set<number>()
    runUntil(world, (w) => {
      for (const insect of w.insects) stoodOn.add(insect.cell)
      return w.phase !== 'wave'
    })
    // Every cell of the way, the three flagstones among them (its centre is in the apple's cell before it bites).
    expect([...stoodOn]).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(world.stats.leaks).toBe(1)
    expect(world.bites).toBe(19)
  })

  it('it is a way like any other: a wall on the soil row sends the trail over the flagstone', () => {
    // Row 0 is the short way. Blocked at (2,0), the trail drops to row 1 and crosses the paving at (3,1).
    const world = createWorld(crossing())
    step(world, [place('bramblet', 2, 0)])
    expect(world.routes[0]).toContain(world.cols + 3)
    // And where paving is the only way left, the maze rule counts it: this wall would cut nothing.
    expect(checkPlace(world, 'bramblet', 2, 2)).toMatchObject({ ok: true })
  })
})

describe('Paving: not buildable', () => {
  it('a placement on it is refused as terrain, before anything else about the cell is asked (row 68)', () => {
    const world = createWorld(causeway())
    // On the causeway a plant would also cut the only way: terrain is named first, and no route is drawn.
    for (const x of [2, 3, 4]) {
      expect(checkPlace(world, 'bramblet', x, 0)).toEqual({ ok: false, reason: 'terrain', routes: null })
    }
    world.dew = 0
    expect(checkPlace(world, 'lancegrass', 3, 0).reason).toBe('terrain')
    // Soil in the same row is a different matter.
    expect(checkPlace(world, 'bramblet', 1, 0).reason).toBe('blocks')
  })

  it('no plant of the tray may stand on it, in calm or during a wave', () => {
    const world = createWorld(crossing())
    for (const kind of world.level.plants) {
      expect(checkPlace(world, kind, 3, 1).reason).toBe('terrain')
    }
    world.events.length = 0
    step(world, [place('gumweed', 3, 1), CALL])
    step(world, [place('bramblet', 3, 1)])
    expect(only(world.events, 'rejected')).toEqual([
      { type: 'rejected', command: 'place', reason: 'terrain', x: 3, y: 1 },
      { type: 'rejected', command: 'place', reason: 'terrain', x: 3, y: 1 },
    ])
    expect(world.plants).toEqual([])
    expect(world.dew).toBe(1000)
    // Nothing ever stands there, so there is nothing to grow either.
    expect(checkGrow(world, 3, 1, 'lancegrass').reason).toBe('empty')
  })

  it('careless play never plants on a flagstone, while insects keep walking over them', () => {
    const level = drawLevel(['E..=....', '.==.=.=.', '...=...A'], {
      waves: [wave('6A@0.5'), wave('8A@0.4'), wave('10P@0.2', '4R@0.5')],
      appleBites: 1000,
    })
    const paved = new Set<number>()
    level.terrain.forEach((line, y) => {
      for (let x = 0; x < line.length; x++) if (line[x] === '=') paved.add(y * level.cols + x)
    })
    const world = createWorld(level)
    const script = createRng(77)
    let walkedOn = 0
    for (let t = 0; t < 6000 && world.phase !== 'won'; t++) {
      step(world, randomCommands(script, world))
      world.events.length = 0
      for (const plant of world.plants) expect(paved.has(plant.cell)).toBe(false)
      for (const insect of world.insects) if (paved.has(insect.cell)) walkedOn += 1
    }
    expect(world.stats.plantsPlaced).toBeGreaterThan(3)
    expect(walkedOn).toBeGreaterThan(0)
  })
})

describe('Paving: a line passes over it (row 63)', () => {
  it('an arm runs across a flagstone, and stops before a rock', () => {
    // A Lancegrass on (3,2) looks north: (3,1), then the trail cell (3,0).
    const paved = createWorld(crossing('='))
    expect(plantCoverage(paved, 'lancegrass', 3, 2, 1)).toContain(3)
    expect(plantCoverage(paved, 'lancegrass', 3, 2, 1)).toContain(paved.cols + 3)
    const soil = createWorld(crossing('.'))
    expect(plantCoverage(paved, 'lancegrass', 3, 2, 1)).toEqual(plantCoverage(soil, 'lancegrass', 3, 2, 1))
    const rock = createWorld(crossing('#'))
    expect(plantCoverage(rock, 'lancegrass', 3, 2, 1)).not.toContain(3)
    expect(plantCoverage(rock, 'lancegrass', 3, 2, 1)).not.toContain(rock.cols + 3)
  })

  it('a Lancegrass strikes an insect standing on paving, through the flagstone between them', () => {
    const world = createWorld(crossing('='))
    step(world, [place('lancegrass', 3, 2), CALL])
    runUntil(world, (w) => w.plants[0]!.lastAttackTick >= 0, 400)
    const attack = only(world.events, 'attack')[0]!
    // North arm, two cells: over (3,1) to the ant on (3,0).
    expect(attack).toMatchObject({ arm: 0, reach: 2, targets: [0] })
    expect(world.insects[0]).toMatchObject({ cell: 3, hp: 27 - 10 })
  })

  it('with a rock in between the same plant never strikes', () => {
    const world = createWorld(crossing('#'))
    step(world, [place('lancegrass', 3, 2), CALL])
    runUntil(world, (w) => w.phase !== 'wave')
    expect(world.plants[0]!.lastAttackTick).toBe(-1)
    expect(world.stats.leaks).toBe(1)
  })
})

describe('Paving: fire burns on it (rows 62 and 68)', () => {
  it('a fire dropped on a flagstone starts there and spreads over paving like soil', () => {
    const world = createWorld(causeway())
    step(world, [CALL])
    // Breadth first from the drop cell, east before west: every cell of the row, paved or not.
    expect(checkBonus(world, 'fire', 3, 0)).toMatchObject({ ok: true, cells: [3, 4, 2, 5, 1, 6, 0] })
    // The same fire on a bed of plain soil.
    const soil = createWorld(drawLevel(['E.....A']))
    step(soil, [CALL])
    expect(checkBonus(soil, 'fire', 3, 0).cells).toEqual([3, 4, 2, 5, 1, 6, 0])
  })

  it('an insect on a burning flagstone burns', () => {
    const world = createWorld(causeway())
    step(world, [CALL])
    runUntil(world, (w) => w.insects[0]!.cell === 3)
    step(world, [{ type: 'bonus', bonus: 'fire', x: 3, y: 0 }])
    const ant = world.insects[0]!
    const burn = TEST_DEFS.bonuses.fire.effect
    expect(burn.kind === 'burn' && burn.dps).toBe(30)
    // The zone acts on the tick it is dropped: 30 a second is half a point a tick.
    expect(ant).toMatchObject({ cell: 3, inFire: true, hp: 27 - 0.5 })
    step(world)
    expect(ant).toMatchObject({ inFire: true, hp: 27 - 1 })
  })

  it('nothing can be placed on it while it burns either (row 68)', () => {
    const world = createWorld(crossing())
    step(world, [CALL])
    step(world, [{ type: 'bonus', bonus: 'fire', x: 3, y: 1 }])
    expect(world.zones[0]!.cells).toContain(world.cols + 3)
    expect(checkPlace(world, 'bramblet', 3, 1).reason).toBe('terrain')
  })
})

describe('Paving: an entrance and the apple may stand on it', () => {
  // drawLevel puts E and A on soil; the terrain is restated to pave under them.
  const paved = () => drawLevel(['E...A', '.....'], { terrain: ['=...=', '.....'] })

  it('the level is sound and the world is built', () => {
    expect(validateLevel(paved())).toEqual([])
    const world = createWorld(paved())
    expect(flags(world, 0, 0)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    expect(flags(world, 4, 0)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    expect(world.routes).toEqual([[0, 1, 2, 3, 4]])
  })

  it('an insect appears on the paved burrow and bites the apple on its flagstone', () => {
    const world = createWorld(paved())
    step(world, [CALL])
    expect(only(world.events, 'spawned')).toEqual([{ type: 'spawned', insect: 0, kind: 'ant', entrance: 0 }])
    // It has made its first move from the centre of the burrow's flagstone.
    expect(world.insects[0]).toMatchObject({ cell: 0, from: 0, to: 1, y: 0.5 })
    runUntil(world, (w) => w.phase !== 'wave')
    expect(world.stats.leaks).toBe(1)
    expect(world.bites).toBe(19)
  })

  it('neither may stand on rock or water, as before', () => {
    expect(validateLevel(drawLevel(['E...A'], { terrain: ['#....'] })).join('\n')).toMatch(
      /entrance 1.*not on/,
    )
    expect(validateLevel(drawLevel(['E...A'], { terrain: ['....~'] })).join('\n')).toMatch(/apple.*not on/)
  })

  it('a burrow cut off by rock is refused whether the ground is soil or paving', () => {
    const cut = drawLevel(['E.#.A'], { terrain: ['==#=='] })
    expect(validateLevel(cut).join('\n')).toMatch(/cannot reach/)
  })
})
