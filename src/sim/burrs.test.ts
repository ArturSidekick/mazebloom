/**
 * The 'burr' attack (index.ts, the burr clauses of step c, the burr row of "Plants", the burr hop of
 * step h; interaction rows 43 to 47, 87, 88, 97, 123 to 127): sticking, the cost per cell, wearing off,
 * the drop, the hop, and who gets the credit.
 *
 * The order inside one tick comes first (rows 124 to 127): a burr that drops, a burr that hops and a plant
 * that burrs again can all meet on one tick. Most tests park insects by hand (an insect whose `from` and
 * `to` are one cell stays on that cell's centre while its progress runs up) and stick burrs by hand, so a
 * test can say exactly what is left of a burr when the tick it is about begins.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT, secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, GameDefs, Insect, InsectId, PlantAttack, PlantId, SimEvent, World } from './types.ts'

const TRAY: PlantId[] = [
  'bramblet',
  'lancegrass',
  'coilvine',
  'gumweed',
  'scatterpod',
  'hitchburr',
  'arrowleaf',
  'duskbloom',
]
/** Where a Hitchburr's damage is booked: its place in TRAY. */
const HITCHBURR = TRAY.indexOf('hitchburr')

/**
 * An open 15 x 9 bed: the burrow in the top left corner, the apple in the bottom right one. A walker goes
 * east along the top row, then south down the last column: 22 steps.
 */
const OPEN = drawLevel(
  [
    'E..............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '..............A',
  ],
  { plants: TRAY, startDew: 5000 },
)

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/** How far an insect of that kind walks in one tick at full speed: the formula of step c. */
const stride = (kind: InsectId) => TEST_DEFS.insects[kind].speed * 1 * TICK_DT

/**
 * A world on its first battle tick: `plants` placed in calm (ready at once), then the wave `groups` called
 * (spacing 0 puts a group on the field at once, at the burrow). Plants are kept out of reach of the
 * burrow, so nothing has attacked yet.
 */
function arena(plants: [PlantId, number, number][], groups: string[], defs: GameDefs = TEST_DEFS): World {
  const world = createWorld({ ...OPEN, waves: [wave(...groups)] }, 1, defs)
  step(world, [...plants.map(([kind, x, y]) => place(kind, x, y)), { type: 'call' }])
  expect(only(world.events, 'rejected')).toEqual([])
  expect(only(world.events, 'attack')).toEqual([])
  world.events.length = 0
  return world
}

/** Parks insect `i` (index into world.insects) on the centre of (x, y), optionally with `hp` left. */
function park(world: World, i: number, x: number, y: number, hp?: number): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = cell
  insect.to = cell
  insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  if (hp !== undefined) insect.hp = hp
  return insect
}

/** Sticks a burr on `insect` by hand, as a Hitchburr would have: `left` cells to go (-1 = for ever). */
function stick(insect: Insect, perCell: number, hops: number, left: number, total = left): Insect {
  insect.burr = perCell
  insect.burrHops = hops
  insect.burrLeft = left
  insect.burrTotal = total
  insect.burrKind = 'hitchburr'
  return insect
}

/** One step; returns its events. */
function tick(world: World, commands: Command[] = []): SimEvent[] {
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

/** TEST_DEFS with every tier of `plant` fighting with `attack`. */
function withAttack(plant: PlantId, attack: PlantAttack): GameDefs {
  const def = TEST_DEFS.plants[plant]
  return {
    ...TEST_DEFS,
    plants: { ...TEST_DEFS.plants, [plant]: { ...def, tiers: def.tiers.map((t) => ({ ...t, attack })) } },
  }
}

/** The event types of `events` that are about burrs, deaths and attacks, in order. */
const story = (events: SimEvent[]) =>
  events
    .filter((e) => ['attack', 'burred', 'burrDropped', 'burrHopped', 'died', 'bite', 'lost'].includes(e.type))
    .map((e) => e.type)

const unburred = { burr: 0, burrHops: 0, burrLeft: 0, burrTotal: 0, burrKind: null }

describe('Burr: the order inside one tick (rows 124 to 127)', () => {
  it('a burr that wears off on the tick its host dies drops in step c, and nothing hops (row 124)', () => {
    const world = arena([], ['2A@0'])
    // Less of the burr is left than one stride, and less hp than that last stretch takes.
    const host = stick(park(world, 0, 5, 4, 0.01), 2, 2, 0.01, 16)
    const neighbour = park(world, 1, 6, 4)
    const events = tick(world)
    expect(story(events)).toEqual(['burrDropped', 'died'])
    expect(only(events, 'burrDropped')).toEqual([{ type: 'burrDropped', insect: host.id, x: 5.5, y: 4.5 }])
    expect(only(events, 'died')[0]).toMatchObject({ insect: host.id, source: 'burr' })
    // Two hops were left and a live, unburred insect stands one cell away: a worn-off burr has nothing
    // to pass on.
    expect(neighbour).toMatchObject(unburred)
    // The last stretch dealt 2 * 0.01; only the 0.01 hp that was there is counted.
    expect(world.stats.damageBySource.burr).toBe(0.01)
    expect(world.stats.damageByPlant[HITCHBURR]).toBe(0.01)
  })

  it('a host its burr killed in step c is out of the crowd of step d and takes no cloud in step e', () => {
    const world = arena([], ['2A@0'])
    const host = stick(park(world, 0, 5, 4, 0.01), 2, 0, -1)
    const neighbour = park(world, 1, 6, 4)
    // The crowd of the tick before held both; forget it, so this tick's count is what is read.
    world.stats.peakInsects = 0
    const hpBefore = neighbour.hp
    const events = tick(world, [{ type: 'bonus', bonus: 'spray', x: 5, y: 4 }])
    expect(only(events, 'rejected')).toEqual([])
    expect(only(events, 'died')).toEqual([expect.objectContaining({ insect: host.id, source: 'burr' })])
    expect(world.stats.peakInsects).toBe(1)
    // The cloud covers both cells; only the live neighbour paid for it.
    expect(world.stats.damageBySource.spray).toBe(hpBefore - neighbour.hp)
    expect(world.stats.damageBySource.spray).toBeGreaterThan(0)
  })

  it('a burr that kills its host with wear and hops left does hop, with what it had left', () => {
    const world = arena([], ['2A@0'])
    const host = stick(park(world, 0, 5, 4, 0.01), 2, 2, 5, 16)
    const neighbour = park(world, 1, 6, 4)
    const events = tick(world)
    expect(story(events)).toEqual(['died', 'burrHopped'])
    expect(only(events, 'burrHopped')).toEqual([
      {
        type: 'burrHopped',
        from: host.id,
        to: neighbour.id,
        x0: 5.5,
        y0: 4.5,
        x1: 6.5,
        y1: 4.5,
        perCell: 2,
        hops: 1,
      },
    ])
    // The same per-cell number and kind, one hop less, and the wear the host had left after its own
    // last stride: a hop never renews a burr.
    expect(neighbour).toMatchObject({
      burr: 2,
      burrHops: 1,
      burrLeft: 5 - stride('ant'),
      burrTotal: 16,
      burrKind: 'hitchburr',
    })
  })

  it('a burr that wears off can be replaced in step g of the same tick, by the plant that stuck it (row 125)', () => {
    const world = arena([['hitchburr', 5, 4]], ['1A@0'])
    expect(world.plants[0]!.cooldown).toBe(0)
    const ant = stick(park(world, 0, 6, 4), 1, 0, 0.01, 16)
    const events = tick(world)
    expect(story(events)).toEqual(['burrDropped', 'attack', 'burred'])
    expect(only(events, 'attack')).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'hitchburr',
        tier: 1,
        cell: 4 * 15 + 5,
        arm: -1,
        reach: 0,
        targets: [ant.id],
        x: 6.5,
        y: 4.5,
        shot: -1,
        travel: 0,
      },
    ])
    expect(only(events, 'burred')).toEqual([
      { type: 'burred', insect: ant.id, plant: 0, perCell: 1, hops: 0, cells: 16 },
    ])
    // The new burr is whole.
    expect(ant).toMatchObject({ burr: 1, burrHops: 0, burrLeft: 16, burrTotal: 16, burrKind: 'hitchburr' })
  })

  it('an insect that received a hop is burred: no burr plant targets it until that burr wears off (row 126)', () => {
    const world = arena([['hitchburr', 5, 4]], ['2A@0'])
    // The plant is not ready on the hop tick, so the hop comes first.
    world.plants[0]!.cooldown = 3
    const host = stick(park(world, 0, 6, 4, 0.001), 2, 1, 0.1, 16)
    const heir = park(world, 1, 6, 5)
    let events = tick(world)
    expect(story(events)).toEqual(['died', 'burrHopped'])
    expect(only(events, 'burrHopped')[0]).toMatchObject({ from: host.id, to: heir.id, hops: 0 })
    expect(heir.burrLeft).toBeGreaterThan(0)
    expect(heir.burrLeft).toBeLessThan(0.1)

    // The plant is soon ready again, and the heir stands in its band, but carries a burr.
    let readyAndQuiet = 0
    for (events = tick(world); only(events, 'burrDropped').length === 0; events = tick(world)) {
      expect(only(events, 'attack')).toEqual([])
      if (world.plants[0]!.cooldown === 0) readyAndQuiet += 1
    }
    expect(readyAndQuiet).toBeGreaterThan(0)
    // The little it had left wore off; in step g of that very tick the heir is burred anew, whole.
    expect(story(events)).toEqual(['burrDropped', 'attack', 'burred'])
    expect(only(events, 'burred')[0]).toMatchObject({ insect: heir.id, plant: 0, cells: 16 })
    expect(heir).toMatchObject({ burrLeft: 16, burrHops: 0 })
  })

  it('burr damage is credited to the kind that stuck it: after the plant was upgraded and after a hop (row 127)', () => {
    const world = arena([['hitchburr', 5, 4]], ['1S@0', '2A@0'])
    const shield = park(world, 0, 6, 4)
    park(world, 1, 10, 7)
    park(world, 2, 10, 8)
    // Tier 1 sticks a burr of 1 a cell on the toughest it reaches.
    expect(only(tick(world), 'burred')).toEqual([
      { type: 'burred', insect: shield.id, plant: 0, perCell: 1, hops: 0, cells: 16 },
    ])
    // Upgraded during the wave to 1.4 a cell: the burr already out keeps its own number.
    expect(only(tick(world, [{ type: 'upgrade', x: 5, y: 4 }]), 'upgraded')).toHaveLength(1)
    expect(world.plants[0]!.tier).toBe(2)
    for (let t = 0; t < 5; t++) {
      const before = shield.hp
      tick(world)
      expect(before - shield.hp).toBeCloseTo(1 * stride('shield'), 12)
    }
    expect(shield.burr).toBe(1)

    // A hop to an ant two cells from any Hitchburr: what that burr deals is still the Hitchburr's.
    const host = stick(park(world, 1, 10, 7, 0.001), 1.4, 1, 3, 16)
    const heir = park(world, 2, 10, 8)
    expect(only(tick(world), 'burrHopped')[0]).toMatchObject({ from: host.id, to: heir.id })
    for (let t = 0; t < 5; t++) tick(world)
    expect(heir.hp).toBeLessThan(TEST_DEFS.insects.ant.hp)

    const stats = world.stats
    expect(stats.damageBySource.burr).toBeGreaterThan(0)
    expect(stats.damageBySource.plant).toBe(0)
    // Every hp the burrs took is under the Hitchburr, and nowhere else.
    expect(stats.damageByPlant[HITCHBURR]).toBe(stats.damageBySource.burr)
    expect(stats.damageByPlant.filter((_, i) => i !== HITCHBURR).every((n) => n === 0)).toBe(true)
  })
})

describe('The dead in step c: an insect at hp <= 0 does not move, bite or wear its burr', () => {
  // No command of this slice kills before step c, so the insects are killed by hand, as a strike in the
  // command step will leave them.
  it('a dead burred host stays where it is, its burr unworn, and hops with all the burr had left', () => {
    const world = arena([], ['2A@0'])
    const host = stick(park(world, 0, 5, 4, -1), 2, 2, 5, 16)
    host.deathBy = 'plant'
    const walked = host.walked
    const heir = park(world, 1, 6, 4)
    const events = tick(world)
    expect(host).toMatchObject({ x: 5.5, y: 4.5, progress: 0, walked })
    expect(story(events)).toEqual(['died', 'burrHopped'])
    expect(only(events, 'died')[0]).toMatchObject({ insect: host.id, source: 'plant' })
    expect(heir).toMatchObject({ burr: 2, burrHops: 1, burrLeft: 5, burrTotal: 16, burrKind: 'hitchburr' })
    expect(world.stats.damageBySource.burr).toBe(0)
  })

  it('a dead insect one stride from the apple does not bite, at exactly 0 hp too', () => {
    const world = arena([], ['2A@0'])
    const dead = park(world, 0, 13, 8, 0)
    dead.deathBy = 'plant'
    dead.to = 8 * 15 + 14
    dead.progress = 0.999
    const bites = world.bites
    const events = tick(world)
    expect(only(events, 'bite')).toEqual([])
    expect(world.bites).toBe(bites)
    expect(only(events, 'died').map((e) => e.insect)).toEqual([dead.id])
  })
})

describe('Burr: sticking (rows 43, 87)', () => {
  it('sticks to the first unburred insect in its band, in the order of its attack; no damage now', () => {
    const world = arena([['hitchburr', 5, 4]], ['2A@0', '1S@0'])
    park(world, 0, 4, 3)
    park(world, 1, 6, 5)
    const shield = park(world, 2, 7, 4)
    // (7, 4) is two cells away, outside the band of 1.5: the toughest it reaches is an ant.
    let events = tick(world)
    expect(only(events, 'burred').map((e) => e.insect)).toEqual([world.insects[1]!.id])
    expect(only(events, 'hit')).toEqual([])
    expect(world.insects[1]!.hp).toBe(TEST_DEFS.insects.ant.hp)
    expect(world.plants[0]).toMatchObject({
      cooldown: secondsToTicks(0.8),
      lastAttackTick: world.tick - 1,
      lastArm: -1,
    })
    // Ready again: the burred ant is no target, the other ant is. (6, 5) was 11 steps from the apple and
    // (4, 3) is 15, so the first went to the one nearer the apple.
    world.plants[0]!.cooldown = 0
    park(world, 1, 6, 5)
    events = tick(world)
    expect(only(events, 'burred').map((e) => e.insect)).toEqual([world.insects[0]!.id])
    // Now the Shield Bug steps into the band: toughest first.
    world.plants[0]!.cooldown = 0
    park(world, 2, 6, 3)
    expect(only(tick(world), 'burred').map((e) => e.insect)).toEqual([shield.id])
  })

  it('weakest, several targets: the first `targets` of the order; the attack points at the first', () => {
    const defs = withAttack('hitchburr', {
      kind: 'burr',
      range: 1.5,
      interval: 1,
      perCell: 2,
      targets: 2,
      target: 'weakest',
      hops: 0,
    })
    const world = arena([['hitchburr', 5, 4]], ['3A@0'], defs)
    park(world, 0, 4, 4, 20)
    park(world, 1, 6, 4, 10)
    park(world, 2, 5, 5, 15)
    const events = tick(world)
    const [, weakest, next] = world.insects
    expect(only(events, 'attack')[0]).toMatchObject({ targets: [weakest!.id, next!.id], x: 6.5, y: 4.5 })
    // Without `cells` a burr never wears off: -1.
    expect(only(events, 'burred')).toEqual([
      { type: 'burred', insect: weakest!.id, plant: 0, perCell: 2, hops: 0, cells: -1 },
      { type: 'burred', insect: next!.id, plant: 0, perCell: 2, hops: 0, cells: -1 },
    ])
    expect(weakest).toMatchObject({ burr: 2, burrLeft: -1, burrTotal: -1, burrKind: 'hitchburr' })
    expect(world.insects[0]).toMatchObject(unburred)
  })

  it('ties go to the smallest distance left, then to the lower id', () => {
    // Two ants at full hp: (6, 5) is 11 steps from the apple, (4, 3) is 15.
    let world = arena([['hitchburr', 5, 4]], ['2A@0'])
    park(world, 0, 4, 3)
    park(world, 1, 6, 5)
    expect(only(tick(world), 'burred')[0]!.insect).toBe(world.insects[1]!.id)
    // (6, 4) and (5, 5) are both 12 steps away: the lower id.
    world = arena([['hitchburr', 5, 4]], ['2A@0'])
    park(world, 0, 6, 4)
    park(world, 1, 5, 5)
    expect(only(tick(world), 'burred')[0]!.insect).toBe(world.insects[0]!.id)
  })

  it('with nobody to burr it stays ready, and sticks on the first tick someone is in reach', () => {
    const world = arena([['hitchburr', 5, 4]], ['1A@0'])
    stick(park(world, 0, 6, 4), 1, 0, 10)
    expect(only(tick(world), 'attack')).toEqual([])
    expect(world.plants[0]!.cooldown).toBe(0)
    Object.assign(park(world, 0, 7, 4), unburred)
    expect(only(tick(world), 'attack')).toEqual([])
    park(world, 0, 6, 5)
    expect(only(tick(world), 'burred')).toHaveLength(1)
  })

  it('one burr per insect: a burred insect is no target for any burr plant, whatever the tiers (row 43)', () => {
    const world = arena(
      [
        ['hitchburr', 5, 4],
        ['hitchburr', 7, 4],
      ],
      ['1A@0'],
    )
    // The second plant is the stronger one; the first in id order still sticks first.
    expect(
      only(
        tick(world, [
          { type: 'upgrade', x: 7, y: 4 },
          { type: 'upgrade', x: 7, y: 4 },
        ]),
        'upgraded',
      ),
    ).toHaveLength(2)
    for (const plant of world.plants) plant.rooting = 0
    const ant = park(world, 0, 6, 4)
    const events = tick(world)
    expect(only(events, 'attack').map((e) => e.plant)).toEqual([0])
    expect(ant).toMatchObject({ burr: 1, burrHops: 0 })
    expect(world.plants[1]!.cooldown).toBe(0)
    // As long as the burr holds, neither plant looks at the ant again.
    for (let t = 0; t < 40; t++) expect(only(tick(world), 'attack')).toEqual([])
  })

  it('two burr plants and two insects in one tick: the second plant picks the next insect (row 87)', () => {
    const world = arena(
      [
        ['hitchburr', 5, 4],
        ['hitchburr', 7, 4],
      ],
      ['1S@0', '1A@0'],
    )
    const shield = park(world, 0, 6, 4)
    const ant = park(world, 1, 6, 3)
    const events = tick(world)
    expect(only(events, 'burred').map((e) => [e.plant, e.insect])).toEqual([
      [0, shield.id],
      [1, ant.id],
    ])
  })

  it('its numbers are copied when it sticks: an upgrade does not change a burr already out', () => {
    const world = arena([['hitchburr', 5, 4]], ['1S@0', '1A@0'])
    const shield = park(world, 0, 6, 4)
    const tier1 = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    const tier3 = TEST_DEFS.plants.hitchburr.tiers[2]!.attack
    if (tier1.kind !== 'burr' || tier3.kind !== 'burr') throw new Error('Hitchburr burrs')
    // The fixture's tier 3 differs from tier 1 in every number a burr carries but its length.
    expect([tier3.perCell, tier3.hops]).not.toEqual([tier1.perCell, tier1.hops])
    expect(only(tick(world), 'burred')[0]).toMatchObject({ insect: shield.id, perCell: tier1.perCell })
    const out = { burr: tier1.perCell, burrHops: tier1.hops, burrTotal: tier1.cells, burrKind: 'hitchburr' }
    expect(shield).toMatchObject(out)

    // Two tiers up while the burr is out: the Shield Bug's burr keeps the numbers it was stuck with, and
    // still costs the tier-1 amount for each stride.
    const upgrade: Command = { type: 'upgrade', x: 5, y: 4 }
    expect(only(tick(world, [upgrade, upgrade]), 'upgraded')).toHaveLength(2)
    expect(world.plants[0]!.tier).toBe(3)
    const before = shield.hp
    tick(world)
    expect(before - shield.hp).toBeCloseTo(tier1.perCell * stride('shield'), 12)
    expect(shield).toMatchObject(out)

    // The next burr it sticks is a tier-3 burr, copied from the plant as it is now.
    world.plants[0]!.rooting = 0
    world.plants[0]!.cooldown = 0
    const ant = park(world, 1, 5, 5)
    expect(only(tick(world), 'burred')[0]).toMatchObject({
      insect: ant.id,
      perCell: tier3.perCell,
      hops: tier3.hops,
    })
    expect(ant).toMatchObject({ burr: tier3.perCell, burrHops: tier3.hops, burrTotal: tier3.cells })
    expect(shield).toMatchObject(out)
  })

  it('a rooting plant does not burr', () => {
    const world = arena([], ['1A@0'])
    tick(world, [place('hitchburr', 5, 4)])
    // Placed on tick T, it first attacks on tick T + R - 1: R - 2 more ticks of waiting.
    const rooting = world.plants[0]!.rooting
    expect(rooting).toBe(secondsToTicks(TEST_DEFS.rules.rootingSeconds) - 1)
    for (let t = 1; t < rooting; t++) {
      park(world, 0, 6, 4)
      expect(only(tick(world), 'burred')).toEqual([])
    }
    const ant = park(world, 0, 6, 4)
    expect(only(tick(world), 'burred')[0]!.insect).toBe(ant.id)
  })
})

describe('Burr: the cost per cell (rows 44, 45, 88)', () => {
  /** Lets one Hitchburr burr one walker on its way and follows it until the burr drops. */
  function walkBurred(plants: [PlantId, number, number][], kind = 'A', defs = TEST_DEFS) {
    const world = arena(plants, [`1${kind}@0`], defs)
    const insect = world.insects[0]!
    let stuckAt = -1
    let hpAtStick = 0
    let walkedAtStick = 0
    let dropped: SimEvent[] = []
    let ticks = 0
    for (let t = 0; t < 3000 && world.phase === 'wave' && dropped.length === 0; t++) {
      const events = tick(world)
      expect(only(events, 'hit')).toEqual([])
      if (only(events, 'burred').length > 0) {
        stuckAt = world.tick
        hpAtStick = insect.hp
        walkedAtStick = insect.walked
      }
      if (stuckAt >= 0) ticks += 1
      dropped = only(events, 'burrDropped')
    }
    expect(stuckAt).toBeGreaterThan(0)
    expect(dropped).toEqual([{ type: 'burrDropped', insect: insect.id, x: insect.x, y: insect.y }])
    return { world, insect, lost: hpAtStick - insect.hp, walked: insect.walked - walkedAtStick, ticks }
  }

  it('wears off after exactly `cells` cells of travel, the last move cut short, then drops (row 88)', () => {
    const { insect, lost, walked } = walkBurred([['hitchburr', 2, 1]])
    // 1 a cell for 16 cells: 16 hp, whatever the strides were.
    expect(lost).toBeCloseTo(16, 9)
    // It walked a little past the 16th cell on the tick the burr dropped: that part was not charged.
    expect(walked).toBeGreaterThanOrEqual(16 - 1e-9)
    expect(walked).toBeLessThan(16 + stride('ant'))
    expect(insect).toMatchObject(unburred)
  })

  it('a slow does not change what a burr deals over a stretch of trail, only how long it takes (row 45)', () => {
    const plain = walkBurred([['hitchburr', 2, 1]])
    const sapped = walkBurred([
      ['hitchburr', 2, 1],
      ['gumweed', 6, 1],
    ])
    expect(sapped.lost).toBeCloseTo(plain.lost, 9)
    expect(sapped.ticks).toBeGreaterThan(plain.ticks)
  })

  it('armour is ignored: a Shield Bug loses perCell for every cell, and no hit is sent (row 44)', () => {
    const { lost } = walkBurred([['hitchburr', 2, 1]], 'S')
    expect(lost).toBeCloseTo(16, 9)
  })

  it('every tick the host loses burr * d, d its stride, and burrLeft goes down by the same d', () => {
    const world = arena([], ['1S@0'])
    const shield = stick(park(world, 0, 5, 4), 1.4, 0, 16)
    const hp = shield.hp
    tick(world)
    expect(shield.hp).toBe(hp - 1.4 * stride('shield'))
    expect(shield.burrLeft).toBe(16 - stride('shield'))
    expect(world.stats.damageBySource.burr).toBe(1.4 * stride('shield'))
  })

  it('without `cells` a burr lasts until its host dies', () => {
    const defs = withAttack('hitchburr', {
      kind: 'burr',
      range: 1.5,
      interval: 0.8,
      perCell: 3,
      targets: 1,
      target: 'toughest',
      hops: 0,
    })
    const world = arena([['hitchburr', 2, 1]], ['1A@0'], defs)
    const events: SimEvent[] = []
    for (let t = 0; t < 3000 && world.phase === 'wave'; t++) events.push(...tick(world))
    expect(story(events)).toEqual(['attack', 'burred', 'died'])
    expect(only(events, 'died')[0]).toMatchObject({ source: 'burr' })
    // 27 hp at 3 a cell: about nine cells of walking, well short of the apple.
    expect(world.stats).toMatchObject({ kills: 1, leaks: 0 })
    expect(world.stats.damageBySource.burr).toBeCloseTo(TEST_DEFS.insects.ant.hp, 9)
  })
})

describe('Burr + arrival (rows 46, 47, 97, 123)', () => {
  /** Puts insect `i` one hundredth of a cell short of the apple, walking into it. */
  function atTheApple(world: World, i: number): Insect {
    const insect = world.insects[i]!
    insect.from = 8 * 15 + 13
    insect.to = 8 * 15 + 14
    insect.heading = 1
    insect.cell = insect.to
    insect.progress = 0.99
    insect.x = 13.5 + 0.99
    insect.y = 8.5
    return insect
  }

  it('an insect that arrives bites, even if this tick`s burr would have killed it; no hop (rows 46, 47, 123)', () => {
    const world = arena([], ['2A@0'])
    const biter = stick(atTheApple(world, 0), 1000, 2, -1)
    biter.hp = 3
    const neighbour = park(world, 1, 13, 8)
    const events = tick(world)
    expect(story(events)).toEqual(['bite'])
    // What it had when it bit; the burr took nothing on the arrival tick.
    expect(world.stats).toMatchObject({ leaks: 1, hpLeaked: 3, kills: 0 })
    expect(world.stats.damageBySource.burr).toBe(0)
    expect(neighbour).toMatchObject(unburred)
  })

  it('a burr kill and the losing bite: the burred insect stays listed, uncounted (row 97)', () => {
    const world = arena([], ['2A@0'])
    world.bites = 1
    // Id 0 dies of its burr earlier in step c; id 1 then bites the last bite.
    const burred = stick(park(world, 0, 5, 4, 0.001), 5, 1, -1)
    atTheApple(world, 1)
    const events = tick(world)
    expect(story(events)).toEqual(['bite', 'lost'])
    expect(world.phase).toBe('lost')
    expect(world.insects).toEqual([burred])
    expect(burred.hp).toBeLessThanOrEqual(0)
    expect(burred.deathBy).toBe('burr')
    expect(world.stats).toMatchObject({ kills: 0, leaks: 1 })
    expect(world.stats.damageBySource.burr).toBe(0.001)
  })
})

describe('Burr hop (row 46)', () => {
  it('goes to the nearest live, unburred insect within burrHopRadius, rim included; ties to the lower id', () => {
    // A radius of 1, so that cell centres one cell apart stand exactly on the rim.
    const defs: GameDefs = { ...TEST_DEFS, rules: { ...TEST_DEFS.rules, burrHopRadius: 1 } }
    const world = arena([], ['6A@0'], defs)
    const host = stick(park(world, 0, 5, 4, 0.001), 1, 1, -1)
    // One cell away each. A burred one and one its own burr kills on this tick are passed over.
    stick(park(world, 1, 6, 4), 1, 0, -1)
    stick(park(world, 2, 4, 4, 0.001), 1, 0, -1)
    const above = park(world, 3, 5, 3)
    const below = park(world, 4, 5, 5)
    // A diagonal neighbour is beyond the rim.
    const diagonal = park(world, 5, 6, 5)
    const events = tick(world)
    expect(only(events, 'burrHopped')).toEqual([
      {
        type: 'burrHopped',
        from: host.id,
        to: above.id,
        x0: 5.5,
        y0: 4.5,
        x1: 5.5,
        y1: 3.5,
        perCell: 1,
        hops: 0,
      },
    ])
    expect(below).toMatchObject(unburred)
    expect(diagonal).toMatchObject(unburred)
  })

  it('beyond the radius, or with no hops left, the burr is lost without an event', () => {
    let world = arena([], ['2A@0'])
    stick(park(world, 0, 5, 4, 0.001), 1, 1, -1)
    // Two cells away, beyond 1.5.
    park(world, 1, 7, 4)
    expect(story(tick(world))).toEqual(['died'])
    expect(world.insects[0]).toMatchObject(unburred)
    world = arena([], ['2A@0'])
    stick(park(world, 0, 5, 4, 0.001), 1, 0, -1)
    park(world, 1, 6, 4)
    expect(story(tick(world))).toEqual(['died'])
    expect(world.insects[0]).toMatchObject(unburred)
  })

  it('a host killed by anything passes its burr on: here a Lancegrass', () => {
    const world = arena([['lancegrass', 5, 2]], ['2A@0'])
    const host = stick(park(world, 0, 5, 4, 5), 1, 2, -1)
    const heir = park(world, 1, 6, 4)
    const events = tick(world)
    expect(story(events)).toEqual(['attack', 'died', 'burrHopped'])
    expect(only(events, 'died')[0]).toMatchObject({ insect: host.id, source: 'plant' })
    expect(heir).toMatchObject({ burr: 1, burrHops: 1, burrLeft: -1, burrKind: 'hitchburr' })
  })

  it('two hosts dying on one tick hop in id order: the second cannot pick the insect the first just burred', () => {
    const world = arena([], ['3A@0'])
    const first = stick(park(world, 0, 5, 4, 0.001), 1, 1, -1)
    const second = stick(park(world, 1, 7, 4, 0.001), 2, 1, -1)
    const between = park(world, 2, 6, 4)
    const events = tick(world)
    expect(story(events)).toEqual(['died', 'burrHopped', 'died'])
    expect(only(events, 'burrHopped')[0]).toMatchObject({ from: first.id, to: between.id, perCell: 1 })
    expect(only(events, 'died').map((e) => e.insect)).toEqual([first.id, second.id])
    expect(between.burr).toBe(1)
  })
})
