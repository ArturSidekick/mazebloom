/**
 * Mud (the mud row of the bonus command in index.ts; step b; interaction rows 1, 61, 103). The Watering
 * Can of TEST_DEFS makes a 3 x 3 patch of mud for 8 s at factor 0.3; a test that needs another patch
 * spreads its own defs (the sim never asks which bonus it is).
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import { checkBonus, step } from './index.ts'
import { createWorld, drawLevel, only, runUntil } from './testkit.ts'
import type {
  BonusDef,
  BonusId,
  Command,
  GameDefs,
  Insect,
  LevelDef,
  PlantId,
  SimEvent,
  World,
} from './types.ts'

const CAN = TEST_DEFS.bonuses.can
const MUD = CAN.effect as Extract<BonusDef['effect'], { kind: 'mud' }>

const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(
    [
      '............',
      '............',
      '............',
      'E..........A',
      '............',
      '............',
      '............',
    ],
    {
      bonuses: [
        { id: 'can', charges: 3 },
        { id: 'spray', charges: 3 },
      ],
      startDew: 5000,
      ...over,
    },
  )

/** TEST_DEFS with the Watering Can's effect (and, if given, the spray slot's) replaced; no real cooldown. */
function defsWith(can: Partial<typeof MUD>, spray?: BonusDef['effect']): GameDefs {
  return {
    ...TEST_DEFS,
    bonuses: {
      ...TEST_DEFS.bonuses,
      can: { ...CAN, effect: { ...MUD, ...can } },
      ...(spray ? { spray: { ...TEST_DEFS.bonuses.spray, effect: spray } } : {}),
    },
    rules: { ...TEST_RULES, bonusCooldownSeconds: 0 },
  }
}

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const drop = (bonus: BonusId, x: number, y: number): Command => ({ type: 'bonus', bonus, x, y })
const cells = (world: World, ...xy: [number, number][]) => xy.map(([x, y]) => y * world.cols + x)

function arena(plants: [PlantId, number, number][], groups: string[], defs: GameDefs = TEST_DEFS): World {
  const world = createWorld(bed({ waves: [wave(...groups), wave('1A')] }), 1, defs)
  step(world, [...plants.map(([kind, x, y]) => place(kind, x, y)), { type: 'call' }])
  expect(only(world.events, 'rejected')).toEqual([])
  world.events.length = 0
  return world
}

function park(world: World, i: number, x: number, y: number): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = insect.to = insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  return insect
}

function tick(world: World, commands: Command[] = []): SimEvent[] {
  for (const insect of world.insects) if (insect.from === insect.to) insect.progress = 0
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

describe('checkBonus for mud: the walkable cells of the square, row by row', () => {
  it('the 3 x 3 square centred on the drop cell; no radius, no plants, no insect', () => {
    const world = arena([], ['1A@0'])
    expect(checkBonus(world, 'can', 5, 3)).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 3.5,
      radius: 0,
      cells: cells(world, [4, 2], [5, 2], [6, 2], [4, 3], [5, 3], [6, 3], [4, 4], [5, 4], [6, 4]),
      plants: [],
      cured: [],
      insect: -1,
    })
  })

  it('only cells on the field and walkable right now: not off the edge, not a plant, not a rock or water', () => {
    const world = createWorld(
      drawLevel(['.#..', 'E~.A', '....'], { bonuses: [{ id: 'can', charges: 1 }], waves: [wave('1A')] }),
    )
    step(world, [place('bramblet', 2, 0), { type: 'call' }])
    expect(checkBonus(world, 'can', 1, 0).cells).toEqual(cells(world, [0, 0], [0, 1], [2, 1]))
    expect(checkBonus(world, 'can', 0, 0).cells).toEqual(cells(world, [0, 0], [0, 1]))
  })

  it('a larger square is centred the same way', () => {
    const world = arena([], ['1A@0'], defsWith({ size: 5 }))
    const check = checkBonus(world, 'can', 2, 3)
    expect(check.cells).toHaveLength(25)
    expect(check.cells[0]).toBe(cells(world, [0, 1])[0])
    expect(check.cells[24]).toBe(cells(world, [4, 5])[0])
  })

  it('target: not one walkable cell in the square', () => {
    const world = createWorld(
      drawLevel(['###...', '###...', '###E.A'], {
        bonuses: [{ id: 'can', charges: 1 }],
        waves: [wave('1A')],
      }),
    )
    step(world, [{ type: 'call' }])
    expect(checkBonus(world, 'can', 1, 1)).toMatchObject({ ok: false, reason: 'target', cells: [] })
    expect(checkBonus(world, 'can', 2, 1)).toMatchObject({
      ok: true,
      cells: cells(world, [3, 0], [3, 1], [3, 2]),
    })
  })

  it('the shape is previewed in calm', () => {
    const world = createWorld(bed())
    expect(checkBonus(world, 'can', 0, 0)).toMatchObject({
      reason: 'calm',
      cells: cells(world, [0, 0], [1, 0], [0, 1], [1, 1]),
    })
  })
})

describe('mud applied', () => {
  it('a zone of its cells for its duration; the drop is booked like any other', () => {
    const world = arena([], ['1A@0'])
    const check = checkBonus(world, 'can', 5, 3)
    const events = tick(world, [drop('can', 5, 3)])
    expect(only(events, 'bonusUsed')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'can',
        zone: 0,
        x: 5.5,
        y: 3.5,
        radius: 0,
        cells: check.cells,
        plants: [],
        cured: [],
      },
    ])
    const ticks = secondsToTicks(MUD.duration)
    expect(world.zones).toEqual([
      { id: 0, bonus: 'can', x: 5.5, y: 3.5, radius: 0, cells: check.cells, ttl: ticks - 1, duration: ticks },
    ])
    expect(world.charges.can).toBe(2)
    expect(world.stats.bonusesUsed).toBe(1)
    expect(world.stats.bonusUses).toEqual([1, 0])
  })

  it('walkers whose cell is mud move at its factor, from the tick of the drop and for exactly its duration', () => {
    const world = arena([], ['2A@0'], defsWith({ duration: 0.1 }))
    const inside = park(world, 0, 6, 4)
    const outside = park(world, 1, 7, 3)
    tick(world, [drop('can', 5, 3)])
    expect([inside.slow, outside.slow]).toEqual([MUD.factor, 1])
    const ticks = secondsToTicks(0.1)
    for (let t = 2; t <= ticks; t++) {
      tick(world)
      expect(inside.slow).toBe(MUD.factor)
    }
    expect(world.zones).toEqual([])
    tick(world)
    expect(inside.slow).toBe(1)
  })

  it('it is the insect cell that counts (a cell shape, not a circle)', () => {
    const world = arena([], ['1A@0'])
    const ant = park(world, 0, 7, 3)
    // Its centre is past the patch's edge only in its own cell: (7, 3) is not mud.
    ant.x = 7.01
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(1)
  })

  it('mud does no damage', () => {
    const world = arena([], ['1S@0'])
    const bug = park(world, 0, 5, 3)
    const hp = bug.hp
    tick(world, [drop('can', 5, 3)])
    for (let t = 0; t < 30; t++) tick(world)
    expect(bug.hp).toBe(hp)
  })

  it('mud cells are fixed at the drop: a plant placed on one makes it unwalkable, the zone is unchanged (row 61)', () => {
    const world = arena([], ['1A@0'])
    park(world, 0, 0, 3)
    tick(world, [drop('can', 5, 2)])
    const zone = world.zones[0]!.cells.slice()
    expect(zone).toContain(cells(world, [5, 1])[0])
    expect(only(tick(world, [place('lancegrass', 5, 1)]), 'rejected')).toEqual([])
    expect(world.zones[0]!.cells).toEqual(zone)
    expect(world.walkable[cells(world, [5, 1])[0]!]).toBe(0)
  })

  it('paving is walkable ground: mud lies on it and slows there (row 62)', () => {
    const world = createWorld(
      drawLevel(['......', 'E.==.A', '......'], {
        bonuses: [{ id: 'can', charges: 1 }],
        waves: [wave('1A@0')],
      }),
    )
    step(world, [{ type: 'call' }])
    const check = checkBonus(world, 'can', 2, 1)
    expect(check.cells).toEqual(
      cells(world, [1, 0], [2, 0], [3, 0], [1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]),
    )
    const ant = park(world, 0, 3, 1)
    tick(world, [drop('can', 2, 1)])
    expect(ant.slow).toBe(MUD.factor)
  })

  it('a calm clears the mud', () => {
    const world = arena([], ['1R@0'])
    tick(world, [drop('can', 5, 3)])
    runUntil(world, (w) => w.phase === 'calm')
    expect(world.zones).toEqual([])
  })
})

describe('nothing stacks: one slow, the smallest factor (rows 1, 103)', () => {
  it('mud stronger than sap: the mud factor, never the product', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'])
    const ant = park(world, 0, 5, 3)
    tick(world)
    expect(ant.slow).toBe(0.5)
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(MUD.factor)
  })

  it('mud weaker than sap: the sap factor', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'], defsWith({ factor: 0.8 }))
    const ant = park(world, 0, 5, 3)
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(0.5)
    const outOfSap = park(world, 0, 5, 4)
    outOfSap.x = 5.5
    outOfSap.y = 4.5
    // (5, 4) is 2 from the Gumweed's centre, beyond its 1.5: only the mud holds it.
    tick(world)
    expect(outOfSap.slow).toBe(0.8)
  })

  it('mud on mud: the smaller factor, whichever zone came first', () => {
    const world = arena(
      [],
      ['1A@0'],
      defsWith({ factor: 0.6 }, { kind: 'mud', size: 1, duration: 8, factor: 0.25 }),
    )
    const ant = park(world, 0, 5, 3)
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(0.6)
    tick(world, [drop('spray', 5, 3)])
    expect(ant.slow).toBe(0.25)
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(0.25)
  })

  it('a wilted Gumweed adds nothing to the mud', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'], defsWith({ factor: 0.8 }))
    const ant = park(world, 0, 5, 3)
    world.plants[0]!.wilt = 100
    tick(world, [drop('can', 5, 3)])
    expect(ant.slow).toBe(0.8)
  })
})

describe('a coordinate of -0 names cell 0 (index.ts, "Decisions")', () => {
  it('mud and a haste dropped on (-0, -0) list the cell 0, not -0', () => {
    const bonuses = [
      { id: 'can' as const, charges: 1 },
      { id: 'tea' as const, charges: 1 },
    ]
    const world = createWorld(bed({ bonuses, waves: [wave('1A@0')] }), 1, defsWith({ size: 1 }))
    const mud = checkBonus(world, 'can', -0, -0)
    expect(mud.cells).toHaveLength(1)
    expect(Object.is(mud.cells[0], 0)).toBe(true)
    step(world, [place('lancegrass', 0, 0), { type: 'call' }])
    const tea = checkBonus(world, 'tea', -0, -0)
    expect(tea.plants).toEqual([world.plants[0]!.id])
    expect(Object.is(tea.cells[0], 0)).toBe(true)
  })
})
