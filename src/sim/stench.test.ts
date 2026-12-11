/**
 * Stench (step h; interaction rows 59, 76 to 78), and a burr that outlives what happens to the plant
 * that threw it (row 79). The Stink Bug of TEST_DEFS wilts every attacker whose cell centre is within
 * 1.5 cells of its centre for 4 s (240 ticks) when it is killed.
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { abilityOf, coverageOf, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, Insect, LevelDef, PlantId, SimEvent, World } from './types.ts'

const STENCH = abilityOf(TEST_DEFS.insects.stink, 'stench')!
const WILT = secondsToTicks(STENCH.duration)
const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const whistle = (x: number, y: number): Command => ({ type: 'bonus', bonus: 'whistle', x, y })

/** A 10 x 5 bed, the trail along row 2 from (0,2) to the apple (9,2). */
const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(['..........', '..........', 'E........A', '..........', '..........'], {
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'hitchburr'],
    bonuses: [
      { id: 'whistle', charges: 3 },
      { id: 'spray', charges: 3 },
      { id: 'fire', charges: 3 },
      { id: 'tea', charges: 3 },
    ],
    waves: [wave('1K', '1A+30'), wave('1A')],
    appleBites: 99,
    ...over,
  })

/** Stands the i-th insect still on (x, y) of its cell's grid, its centre at (cx, cy). */
function park(world: World, i: number, x: number, y: number, cx = x + 0.5, cy = y + 0.5): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = insect.to = insect.cell = cell
  insect.progress = 0
  insect.x = cx
  insect.y = cy
  return insect
}

function tick(world: World, commands: Command[] = []): SimEvent[] {
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

describe('stench: on a kill, every attacker within the radius (rows 76, 77)', () => {
  it('wilts the attackers whose cell centre is within 1.5 of the dead bug, the rim included; walls never', () => {
    const world = createWorld(bed())
    // Around (4,2), the bug's centre put on (4.5, 2.0), the top edge of its cell.
    step(world, [
      place('lancegrass', 4, 1), // 0: 0.5 above
      place('coilvine', 3, 1), // 1: (1, 0.5) away
      place('bramblet', 5, 1), // 2: a wall, as near
      place('gumweed', 4, 3), // 3: 1.5 below, on the rim
      place('lancegrass', 6, 1), // 4: 2 to the side
      place('coilvine', 4, 0), // 5: 1.5 above, on the rim
      place('lancegrass', 2, 3), // 6: (2, 1.5) away
    ])
    step(world, [CALL])
    park(world, 0, 4, 2, 4.5, 2.0)
    const events = tick(world, [whistle(4, 2)])
    expect(events.filter((e) => e.type !== 'spawned').map((e) => e.type)).toEqual([
      'bonusUsed',
      'strike',
      'died',
      'stench',
      'wilted',
      'wilted',
      'wilted',
      'wilted',
    ])
    expect(only(events, 'stench')).toEqual([
      { type: 'stench', insect: 0, x: 4.5, y: 2.0, radius: STENCH.radius, plants: [0, 1, 3, 5] },
    ])
    expect(only(events, 'wilted')).toEqual(
      [0, 1, 3, 5].map((plant) => ({
        type: 'wilted',
        plant,
        cell: world.plants.find((p) => p.id === plant)!.cell,
        ticks: WILT,
        cause: 'stench',
        insect: 0,
      })),
    )
    // Step h comes after the plants' timers of step g: the wilt is whole at the end of the tick.
    expect(world.plants.map((p) => p.wilt)).toEqual([WILT, WILT, 0, WILT, 0, WILT, 0])
    expect(world.plants.map((p) => p.wiltTotal)).toEqual([WILT, WILT, 0, WILT, 0, WILT, 0])
  })

  it('a rooting plant is wilted like any attacker; both timers run (row 77)', () => {
    const world = createWorld(bed())
    step(world, [CALL])
    step(world, [place('lancegrass', 1, 1)])
    const plant = world.plants[0]!
    expect(plant.rooting).toBeGreaterThan(0)
    park(world, 0, 1, 2)
    tick(world, [whistle(1, 2)])
    expect(plant.wilt).toBe(WILT)
    const rooting = plant.rooting
    tick(world)
    expect([plant.rooting, plant.wilt]).toEqual([rooting - 1, WILT - 1])
  })

  it('nobody in reach: still one stench, wilting nobody', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 8, 0)])
    step(world, [CALL])
    park(world, 0, 1, 2)
    const events = tick(world, [whistle(1, 2)])
    expect(only(events, 'stench')).toEqual([
      { type: 'stench', insect: 0, x: 1.5, y: 2.5, radius: STENCH.radius, plants: [] },
    ])
    expect(only(events, 'wilted')).toEqual([])
  })

  it('a plant wilted for longer keeps its wilt and is not listed; nothing adds up', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 1, 1), place('lancegrass', 2, 1)])
    world.plants[0]!.wilt = WILT * 2
    step(world, [CALL])
    park(world, 0, 1, 2, 2.0, 2.5)
    const events = tick(world, [whistle(1, 2)])
    expect(only(events, 'stench')[0]!.plants).toEqual([1])
    expect(world.plants.map((p) => p.wilt)).toEqual([WILT * 2 - 2, WILT])
  })

  it('a burred Stink Bug: its stench and its wilts come before its burr hops (step h)', () => {
    const world = createWorld(bed({ waves: [wave('1K', '1A')] }))
    step(world, [place('lancegrass', 4, 1)])
    step(world, [CALL])
    const stink = park(world, 0, 4, 2)
    park(world, 1, 5, 2)
    Object.assign(stink, { burr: 1, burrHops: 1, burrLeft: -1, burrTotal: -1, burrKind: 'hitchburr' })
    const events = tick(world, [whistle(4, 2)])
    expect(events.map((e) => e.type)).toEqual([
      'bonusUsed',
      'strike',
      'died',
      'stench',
      'wilted',
      'burrHopped',
    ])
    expect(only(events, 'stench')[0]!.plants).toEqual([0])
    expect(world.insects[0]!.burr).toBe(1)
  })

  it('two stenches on one tick act in id order: the second cannot raise what the first just set', () => {
    const world = createWorld(bed({ waves: [wave('2K@0', '1A+30')] }))
    step(world, [place('lancegrass', 3, 1), place('lancegrass', 5, 1)])
    step(world, [CALL])
    park(world, 0, 4, 2)
    park(world, 1, 4, 2)
    // The spray's whole cloud at once is not to be had: kill both by hand, in one tick, with one blow.
    world.insects[1]!.hp = 1e-9
    world.insects[0]!.hp = 1e-9
    const events = tick(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 2 }])
    expect(only(events, 'stench').map((e) => [e.insect, e.plants])).toEqual([
      [0, [0, 1]],
      [1, []],
    ])
    expect(only(events, 'wilted').map((e) => e.insect)).toEqual([0, 0])
  })
})

describe('stench: any kill sets it off, a bite never (rows 59, 78)', () => {
  /** A Stink Bug with almost no hp, walking past a Lancegrass at (3,1). */
  const frail = (killer: Command[] = [], plants: Command[] = []) => {
    const world = createWorld(bed({ waves: [{ ...wave('1K', '1A+30'), hpScale: 0.02 }, wave('1A')] }))
    step(world, [place('lancegrass', 3, 1), ...plants])
    const events: SimEvent[] = tick(world, [CALL, ...killer])
    for (let t = 0; t < 2000 && world.phase === 'wave' && only(events, 'died').length === 0; t++) {
      events.push(...tick(world))
    }
    return events
  }

  it.each([
    ['a plant', 'plant', [], [place('coilvine', 1, 1)]],
    ['spray', 'spray', [{ type: 'bonus', bonus: 'spray', x: 0, y: 2 }], []],
    ['fire', 'fire', [{ type: 'bonus', bonus: 'fire', x: 0, y: 2 }], []],
    ['a burr', 'burr', [], [place('hitchburr', 1, 1)]],
  ] as const)('killed by %s', (_name, source, killer, plants) => {
    const events = frail([...killer], [...plants])
    const died = only(events, 'died')
    expect(died.map((e) => e.source)).toEqual([source])
    expect(only(events, 'stench')).toHaveLength(1)
    expect(events.findIndex((e) => e.type === 'stench')).toBe(events.findIndex((e) => e.type === 'died') + 1)
  })

  it('killed by a strike', () => {
    const world = createWorld(bed())
    step(world, [CALL])
    expect(only(tick(world, [whistle(0, 2)]), 'stench')).toHaveLength(1)
  })

  it('a Stink Bug that bites the apple lets off nothing (row 59)', () => {
    const world = createWorld(bed({ waves: [wave('1K')] }))
    // Attackers within 1.5 of where it bites; too few to kill it first.
    step(world, [place('lancegrass', 8, 1), place('lancegrass', 9, 3)])
    step(world, [CALL])
    const events: SimEvent[] = []
    for (let t = 0; t < 3000 && world.phase === 'wave'; t++) events.push(...tick(world))
    expect(only(events, 'bite')).toHaveLength(1)
    expect(only(events, 'stench')).toEqual([])
    expect(world.plants.map((p) => p.wilt)).toEqual([0, 0])
  })
})

describe('a burr outlives what happens to the plant that threw it (row 79)', () => {
  it('wilted, then rooting after an upgrade: the burr it stuck keeps its numbers and its credit', () => {
    const world = createWorld(
      bed({ waves: [{ ...wave('1A', '1K+0.2', '1A+3'), hpScale: 20 }], maxTier: 3, startDew: 5000 }),
    )
    step(world, [place('hitchburr', 1, 1)])
    step(world, [CALL])
    const ant = world.insects[0]!
    while (ant.burr === 0 || !world.insects.some((i) => i.kind === 'stink')) tick(world)
    const burr = { burr: ant.burr, burrHops: ant.burrHops, burrKind: ant.burrKind, burrTotal: ant.burrTotal }
    const tray = world.level.plants.indexOf('hitchburr')
    // The Stink Bug dies beside the Hitchburr: wilted.
    const stink = world.insects.findIndex((i) => i.kind === 'stink')
    park(world, stink, 1, 2).hp = 1
    expect(only(tick(world, [whistle(1, 2)]), 'died').map((e) => e.kind)).toEqual(['stink'])
    const hitchburr = world.plants[0]!
    expect(hitchburr.wilt).toBe(WILT)
    expect(ant).toMatchObject(burr)
    const dealt = world.stats.damageByPlant[tray]!
    for (let t = 0; t < 30; t++) tick(world)
    expect(ant).toMatchObject(burr)
    expect(world.stats.damageByPlant[tray]!).toBeGreaterThan(dealt)
    // Upgraded mid-wave: it roots; the burr out there is the same burr.
    tick(world, [{ type: 'upgrade', x: 1, y: 1 }])
    expect(hitchburr.tier).toBe(2)
    expect(hitchburr.rooting).toBeGreaterThan(0)
    expect(ant).toMatchObject(burr)
  })

  it('a wilted or rooting Hitchburr sticks no new burr on a bug walking through its band', () => {
    // The Stink Bug dies at the burrow beside the Hitchburr on (1,1) and wilts it for 4 s; an ant walks
    // through the band a second later. At 6 s the Hitchburr is upgraded and roots for 2 s; a second ant
    // walks through the band at 7 s.
    const world = createWorld(
      bed({ waves: [{ ...wave('1K', '1A+1', '1A+7'), hpScale: 20 }], maxTier: 3, startDew: 5000 }),
    )
    step(world, [place('hitchburr', 1, 1)])
    step(world, [CALL])
    world.insects[0]!.hp = 1
    expect(only(tick(world, [whistle(0, 2)]), 'died').map((e) => e.kind)).toEqual(['stink'])
    const hitchburr = world.plants[0]!
    expect(hitchburr.wilt).toBe(WILT)
    const band = new Set(coverageOf(world, hitchburr))
    const checked = { wilted: 0, rooting: 0 }
    for (let t = 0; t < 900 && world.phase === 'wave'; t++) {
      const commands: Command[] = world.tick === 6 * 60 ? [{ type: 'upgrade', x: 1, y: 1 }] : []
      tick(world, commands)
      if (hitchburr.wilt === 0 && hitchburr.rooting === 0) continue
      for (const insect of world.insects) {
        if (!band.has(insect.cell)) continue
        expect(insect.burr).toBe(0)
        checked[hitchburr.wilt > 0 ? 'wilted' : 'rooting'] += 1
      }
    }
    expect(hitchburr.tier).toBe(2)
    // Both ants were in the band while it could not act: once wilted, once rooting.
    expect(checked.wilted).toBeGreaterThan(30)
    expect(checked.rooting).toBeGreaterThan(30)
    // Once rooted it burrs the second ant, still in its band: it was only waiting.
    expect(world.stats.damageBySource.burr).toBeGreaterThan(0)
  })
})
