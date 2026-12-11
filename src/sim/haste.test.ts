/**
 * Haste and its cure (the haste row of the bonus command in index.ts; step g's timers; interaction rows
 * 10, 15 to 18, 70, 71, 104 to 110). Compost Tea of TEST_DEFS hastes at rate 2 for 8 s; a test that
 * needs another rate or a second haste spreads its own defs (the sim never asks which bonus it is).
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import { checkBonus, cloneWorld, hashWorld, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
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

const TRAY: PlantId[] = ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'scatterpod', 'hitchburr']
const TEA = TEST_DEFS.bonuses.tea
const TEA_TICKS = secondsToTicks(8)
const ROOTING = secondsToTicks(TEST_RULES.rootingSeconds)
const LANCE_INTERVAL = secondsToTicks(1)

/** A 12 x 7 bed: the burrow on the left of row 3, the apple on its right; the trail is row 3. */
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
      plants: TRAY,
      bonuses: [
        { id: 'tea', charges: 3 },
        { id: 'spray', charges: 3 },
      ],
      startDew: 5000,
      ...over,
    },
  )

/** TEST_DEFS with Compost Tea (and, if given, the spray slot) replaced. No bonus cooldown worth the name. */
function defsWith(tea: BonusDef['effect'], spray?: BonusDef['effect']): GameDefs {
  return {
    ...TEST_DEFS,
    bonuses: {
      ...TEST_DEFS.bonuses,
      tea: { ...TEA, effect: tea },
      ...(spray ? { spray: { ...TEST_DEFS.bonuses.spray, effect: spray } } : {}),
    },
    rules: { ...TEST_RULES, bonusCooldownSeconds: 0 },
  }
}

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const drop = (bonus: BonusId, x: number, y: number): Command => ({ type: 'bonus', bonus, x, y })

function arena(plants: [PlantId, number, number][], groups: string[], defs: GameDefs = TEST_DEFS): World {
  const world = createWorld(bed({ waves: [wave(...groups)] }), 1, defs)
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

/** One step; returns its events. Parked insects are held where they are. */
function tick(world: World, commands: Command[] = []): SimEvent[] {
  for (const insect of world.insects) if (insect.from === insect.to) insect.progress = 0
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

const at = (world: World, x: number, y: number) => world.plants.find((p) => p.x === x && p.y === y)!
const cellOf = (world: World, x: number, y: number) => y * world.cols + x

describe('checkBonus for a haste: the plants it would help, those it would cure', () => {
  // Round (5, 1): a wall, a healthy and a wilted Gumweed, a Coilvine, a Hitchburr, a wilted Lancegrass.
  const ring = (): World => {
    const world = arena(
      [
        ['lancegrass', 5, 1],
        ['bramblet', 4, 0],
        ['gumweed', 6, 0],
        ['coilvine', 4, 1],
        ['gumweed', 6, 1],
        ['hitchburr', 5, 2],
        ['lancegrass', 6, 2],
      ],
      ['1A@0'],
    )
    at(world, 6, 1).wilt = 50
    at(world, 6, 2).wilt = 70
    return world
  }

  it('the drop plant first, then its ring row by row; walls and unwilted slow plants are left out', () => {
    const world = ring()
    const id = (x: number, y: number) => at(world, x, y).id
    const check = checkBonus(world, 'tea', 5, 1)
    expect(check).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 1.5,
      radius: 0,
      cells: [
        [5, 1],
        [4, 1],
        [6, 1],
        [5, 2],
        [6, 2],
      ].map(([x, y]) => cellOf(world, x!, y!)),
      plants: [id(5, 1), id(4, 1), id(6, 1), id(5, 2), id(6, 2)],
      cured: [id(6, 1), id(6, 2)],
      insect: -1,
    })
  })

  it('a rooting attacker is listed: it gains the haste while it roots', () => {
    const world = arena([['lancegrass', 5, 1]], ['1A@0'])
    tick(world, [place('coilvine', 6, 1)])
    expect(at(world, 6, 1).rooting).toBeGreaterThan(0)
    expect(checkBonus(world, 'tea', 5, 1).plants).toEqual([at(world, 5, 1).id, at(world, 6, 1).id])
  })

  it('a drop on a wall is legal when a plant in its ring gains; the wall cell is not listed (row 16)', () => {
    const world = arena(
      [
        ['bramblet', 5, 1],
        ['lancegrass', 6, 1],
      ],
      ['1A@0'],
    )
    const check = checkBonus(world, 'tea', 5, 1)
    expect(check.ok).toBe(true)
    expect(check.cells).toEqual([cellOf(world, 6, 1)])
    expect(check.plants).toEqual([at(world, 6, 1).id])
    expect([check.x, check.y]).toEqual([5.5, 1.5])
  })

  it('target: walls and unwilted slow plants are all there is (row 109)', () => {
    const world = arena(
      [
        ['bramblet', 5, 1],
        ['gumweed', 6, 1],
        ['bramblet', 4, 1],
      ],
      ['1A@0'],
    )
    expect(checkBonus(world, 'tea', 5, 1)).toMatchObject({
      ok: false,
      reason: 'target',
      cells: [],
      plants: [],
    })
    expect(checkBonus(world, 'tea', 6, 1)).toMatchObject({ ok: false, reason: 'target', plants: [] })
  })

  it('target: no plant on the drop cell, even with plants around it that would gain; they are still listed', () => {
    const world = arena([['lancegrass', 6, 1]], ['1A@0'])
    expect(checkBonus(world, 'tea', 5, 1)).toMatchObject({
      ok: false,
      reason: 'target',
      cells: [cellOf(world, 6, 1)],
      plants: [at(world, 6, 1).id],
    })
  })

  it('the shape is worked out for calm, charges and cooldown too', () => {
    const world = createWorld(bed({ waves: [wave('1A')] }))
    step(world, [place('lancegrass', 5, 1)])
    expect(checkBonus(world, 'tea', 5, 1)).toMatchObject({ reason: 'calm', plants: [world.plants[0]!.id] })
    step(world, [{ type: 'call' }])
    world.charges.tea = 0
    expect(checkBonus(world, 'tea', 5, 1)).toMatchObject({ reason: 'charges', plants: [world.plants[0]!.id] })
  })
})

describe('a haste applied', () => {
  it('hastes and cures what checkBonus listed, leaves no zone, and books the drop', () => {
    const world = arena(
      [
        ['lancegrass', 5, 1],
        ['gumweed', 6, 1],
        ['bramblet', 4, 1],
      ],
      ['1A@0'],
    )
    const gum = at(world, 6, 1)
    gum.wilt = gum.wiltTotal = 200
    const lance = at(world, 5, 1)
    const check = checkBonus(world, 'tea', 5, 1)
    const events = tick(world, [drop('tea', 5, 1)])
    expect(only(events, 'bonusUsed')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'tea',
        zone: -1,
        x: 5.5,
        y: 1.5,
        radius: 0,
        cells: check.cells,
        plants: [lance.id, gum.id],
        cured: [gum.id],
      },
    ])
    expect(world.zones).toEqual([])
    expect(world.charges.tea).toBe(2)
    expect(world.stats.bonusesUsed).toBe(1)
    expect(world.stats.bonusUses).toEqual([1, 0])
    expect(world.bonusCooldown).toBe(secondsToTicks(TEST_RULES.bonusCooldownSeconds) - 1)
    // One battle tick has run since the drop.
    expect([lance.haste, lance.hasteTotal, lance.hasteRate]).toEqual([
      TEA_TICKS - 1,
      TEA_TICKS,
      TEA.effect.kind === 'haste' ? TEA.effect.rate : 0,
    ])
    // A slow plant is cured, not hasted (row 104); its wilt total stays for the drawing.
    expect([gum.wilt, gum.wiltTotal, gum.haste, gum.hasteRate]).toEqual([0, 200, 0, 1])
    // A wall gains nothing, ever (row 16).
    expect([at(world, 4, 1).haste, at(world, 4, 1).hasteRate]).toEqual([0, 1])
  })

  it('the cooldown runs down by the rate: a hasted Lancegrass attacks twice as often', () => {
    const world = arena([['lancegrass', 5, 2]], ['1S@0'])
    park(world, 0, 5, 4)
    const lance = at(world, 5, 2)
    expect(only(tick(world), 'attack')).toHaveLength(1)
    expect(lance.cooldown).toBe(LANCE_INTERVAL)
    tick(world, [drop('tea', 5, 2)])
    expect(lance.cooldown).toBe(LANCE_INTERVAL - 2)
    let gap = 1
    while (only(tick(world), 'attack').length === 0) gap += 1
    expect(gap).toBe(LANCE_INTERVAL / 2 - 1)
    gap = 0
    while (only(tick(world), 'attack').length === 0) gap += 1
    expect(gap + 1).toBe(LANCE_INTERVAL / 2)
  })

  it('a haste of H ticks gives exactly H fast rundowns, then 1 a tick (rows 110, 17)', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'], defsWith({ kind: 'haste', duration: 0.1, rate: 3 }))
    const lance = at(world, 5, 0)
    lance.cooldown = 100
    tick(world, [drop('tea', 5, 0)])
    expect(lance.cooldown).toBe(97)
    for (let t = 2; t <= 6; t++) tick(world)
    expect(lance.cooldown).toBe(100 - 6 * 3)
    expect([lance.haste, lance.hasteRate]).toEqual([0, 1])
    tick(world)
    expect(lance.cooldown).toBe(100 - 6 * 3 - 1)
  })

  it('a rate of 1.5: the cooldown holds a fraction, is ready at 0 and never below (row 110)', () => {
    const world = arena(
      [['lancegrass', 5, 0]],
      ['1A@0'],
      defsWith({ kind: 'haste', duration: 0.05, rate: 1.5 }),
    )
    const lance = at(world, 5, 0)
    lance.cooldown = 10
    tick(world, [drop('tea', 5, 0)])
    expect(lance.cooldown).toBe(8.5)
    tick(world)
    tick(world)
    // Three fast rundowns: 10 - 4.5; then the fraction runs down by 1 a tick.
    expect([lance.cooldown, lance.haste, lance.hasteRate]).toEqual([5.5, 0, 1])
    const seen: number[] = []
    for (let t = 0; t < 7; t++) {
      tick(world)
      seen.push(lance.cooldown)
    }
    expect(seen).toEqual([4.5, 3.5, 2.5, 1.5, 0.5, 0, 0])
  })

  it('a rate of 1.5 that clamps a fraction to 0', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'], defsWith({ kind: 'haste', duration: 8, rate: 1.5 }))
    const lance = at(world, 5, 0)
    lance.cooldown = 4
    tick(world, [drop('tea', 5, 0)])
    tick(world)
    expect(lance.cooldown).toBe(1)
    tick(world)
    expect(lance.cooldown).toBe(0)
  })

  it('a rate of 1.5 on a real fight: a cooldown of 60 is spent in 40 ticks', () => {
    const world = arena([['lancegrass', 5, 2]], ['1S@0'], defsWith({ kind: 'haste', duration: 8, rate: 1.5 }))
    park(world, 0, 5, 4)
    tick(world, [drop('tea', 5, 2)])
    let gap = 0
    while (only(tick(world), 'attack').length === 0) gap += 1
    expect(gap + 1).toBe(LANCE_INTERVAL / 1.5)
  })

  it('a hasted burr plant sticks its burrs rate times as often (row 71)', () => {
    const world = arena([['hitchburr', 5, 2]], ['1A@0'])
    const burr = at(world, 5, 2)
    burr.cooldown = 40
    tick(world, [drop('tea', 5, 2)])
    expect(burr.cooldown).toBe(38)
  })
})

describe('haste and wilt: the tea ends a wilt (rows 10, 104 to 107)', () => {
  it('a wilted attacker is cured and hasted; with its cooldown run out it attacks in that same tick (106)', () => {
    const world = arena([['lancegrass', 5, 2]], ['1S@0'])
    park(world, 0, 5, 4)
    const lance = at(world, 5, 2)
    lance.wilt = lance.wiltTotal = 300
    expect(only(tick(world), 'attack')).toEqual([])
    const events = tick(world, [drop('tea', 5, 2)])
    expect(only(events, 'bonusUsed')[0]!.cured).toEqual([lance.id])
    expect(only(events, 'attack')).toHaveLength(1)
    expect([lance.wilt, lance.wiltTotal]).toEqual([0, 300])
    expect(lance.haste).toBe(TEA_TICKS - 1)
  })

  it('a cured Gumweed slows in step b of the tick the tea lands on (106)', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'])
    const ant = park(world, 0, 5, 3)
    at(world, 5, 2).wilt = 300
    tick(world)
    expect(ant.slow).toBe(1)
    tick(world, [drop('tea', 5, 2)])
    expect(ant.slow).toBe(0.5)
  })

  it('rooting is not wilt: a plant both rooting and wilted loses the wilt and roots on, at 1 a tick (105, 17)', () => {
    const world = arena([['lancegrass', 5, 1]], ['1A@0'])
    tick(world, [place('coilvine', 6, 1)])
    const coil = at(world, 6, 1)
    coil.wilt = 300
    expect(coil.rooting).toBe(ROOTING - 1)
    tick(world, [drop('tea', 6, 1)])
    expect([coil.wilt, coil.rooting, coil.haste]).toEqual([0, ROOTING - 2, TEA_TICKS - 1])
  })

  it('haste is no shield: a hasted plant that wilts later keeps its haste running underneath (10, 107)', () => {
    const world = arena([['lancegrass', 5, 2]], ['1S@0'])
    park(world, 0, 5, 4)
    const lance = at(world, 5, 2)
    tick(world)
    tick(world, [drop('tea', 5, 2)])
    lance.wilt = 20
    const cooldown = lance.cooldown
    for (let t = 1; t <= 10; t++) expect(only(tick(world), 'attack')).toEqual([])
    expect(lance.haste).toBe(TEA_TICKS - 11)
    expect(lance.cooldown).toBe(Math.max(0, cooldown - 20))
  })
})

describe('two hastes never add up (row 15)', () => {
  const defs = defsWith({ kind: 'haste', duration: 8, rate: 2 }, { kind: 'haste', duration: 2, rate: 3 })
  const shortTea = defsWith({ kind: 'haste', duration: 1, rate: 2 })

  it('the higher rate wins, also when it is shorter; a lower rate changes nothing', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'], defs)
    const lance = at(world, 5, 0)
    tick(world, [drop('tea', 5, 0)])
    expect([lance.haste, lance.hasteRate]).toEqual([479, 2])
    tick(world, [drop('spray', 5, 0)])
    expect([lance.haste, lance.hasteTotal, lance.hasteRate]).toEqual([119, 120, 3])
    tick(world, [drop('tea', 5, 0)])
    expect([lance.haste, lance.hasteTotal, lance.hasteRate]).toEqual([118, 120, 3])
  })

  it('at an equal rate the longer time remains; never the sum', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'], defsWith({ kind: 'haste', duration: 8, rate: 2 }))
    const lance = at(world, 5, 0)
    tick(world, [drop('tea', 5, 0)])
    for (let t = 0; t < 9; t++) tick(world)
    expect(lance.haste).toBe(470)
    tick(world, [drop('tea', 5, 0)])
    expect([lance.haste, lance.hasteTotal]).toEqual([479, 480])

    const short = arena([['lancegrass', 5, 0]], ['1A@0'], shortTea)
    const plant = at(short, 5, 0)
    plant.haste = plant.hasteTotal = 470
    plant.hasteRate = 2
    tick(short, [drop('tea', 5, 0)])
    expect([plant.haste, plant.hasteTotal]).toEqual([469, 470])
  })
})

describe('haste + later changes (rows 18, 70)', () => {
  it('shots in the air are not sped up: a pod keeps the land tick it was fired with (row 69)', () => {
    const world = arena([['scatterpod', 8, 0]], ['3A@0'])
    for (let i = 0; i < 3; i++) park(world, i, 8, 3)
    const fired = only(tick(world), 'attack')[0]!
    const landTick = world.shots.find((s) => s.id === fired.shot)!.landTick
    tick(world, [drop('tea', 8, 0)])
    expect(at(world, 8, 0).haste).toBe(TEA_TICKS - 1)
    expect(world.shots.find((s) => s.id === fired.shot)!.landTick).toBe(landTick)
    let landedOn = -1
    while (landedOn < 0) {
      const now = world.tick
      if (only(tick(world), 'burst').some((b) => b.shot === fired.shot)) landedOn = now
    }
    expect(landedOn).toBe(landTick)
  })

  it('a plant placed later in the ring is not hasted: the list is fixed at the drop', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'])
    tick(world, [drop('tea', 5, 0)])
    tick(world, [place('coilvine', 6, 0)])
    expect(at(world, 6, 0).haste).toBe(0)
    expect(at(world, 5, 0).haste).toBe(TEA_TICKS - 2)
  })

  it('an upgrade mid-wave leaves the haste alone and roots the plant', () => {
    const world = arena([['lancegrass', 5, 0]], ['1A@0'])
    tick(world, [drop('tea', 5, 0)])
    tick(world, [{ type: 'upgrade', x: 5, y: 0 }])
    const lance = at(world, 5, 0)
    expect([lance.tier, lance.haste, lance.hasteRate, lance.rooting]).toEqual([
      2,
      TEA_TICKS - 2,
      2,
      ROOTING - 1,
    ])
  })
})

describe('a hasted cooldown is reproducible (slice-2.md, section 7, item 3)', () => {
  it('a world cloned mid-haste at rate 1.5 plays tick for tick as its original', () => {
    const defs = defsWith({ kind: 'haste', duration: 8, rate: 1.5 })
    const world = createWorld(bed({ waves: [wave('12A@0.4', '3S@1.5')] }), 7, defs)
    step(world, [
      place('lancegrass', 5, 2),
      place('coilvine', 6, 2),
      place('lancegrass', 7, 2),
      { type: 'call' },
    ])
    for (let t = 0; t < 70; t++) step(world)
    step(world, [drop('tea', 6, 2)])
    for (let t = 0; t < 7; t++) step(world)
    expect(world.plants.filter((p) => p.hasteRate === 1.5)).toHaveLength(3)
    const copy = cloneWorld(world)
    let fractions = 0
    for (let t = 0; t < 1500 && world.phase === 'wave'; t++) {
      world.events.length = 0
      copy.events.length = 0
      step(world)
      step(copy)
      expect(copy.plants).toEqual(world.plants)
      expect(copy.insects).toEqual(world.insects)
      expect(copy.events).toEqual(world.events)
      expect(hashWorld(copy)).toBe(hashWorld(world))
      for (const p of world.plants) if (p.cooldown !== Math.floor(p.cooldown)) fractions += 1
    }
    expect(fractions).toBeGreaterThan(0)
    expect(copy.phase).toBe(world.phase)
  })
})
