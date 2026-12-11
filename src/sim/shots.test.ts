/**
 * The 'shot' attack (index.ts, "Plants", the shot row; "Shots land"; interaction rows 48 to 52, 92, 93,
 * 128, 130): whom a shot aims at, the instant shot, the shot in the air, the burst and its cap.
 *
 * Most tests park insects by hand: an insect whose `from` and `to` are one cell stays on that cell's
 * centre while its progress runs up (a parked ant needs 50 ticks to move on), so a test can say exactly
 * where everyone stands when a plant looks.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { coverageOf, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, GameDefs, Insect, PlantAttack, PlantId, SimEvent, World } from './types.ts'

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

/** An open 15 x 9 bed: the burrow in the top left corner, the apple in the bottom right one. */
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

/**
 * A world on its first battle tick: `plants` placed in calm (ready at once), then the wave `groups`
 * called (spacing 0 puts a group on the field at once, at the burrow). Plants are kept out of reach of
 * the burrow, so nothing has fired yet.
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

const idsOf = (world: World, ...indices: number[]) => indices.map((i) => world.insects[i]!.id)

describe('Shot targets', () => {
  it('toughest: the highest maximum hp it can reach, not the most hp left', () => {
    const world = arena([['arrowleaf', 7, 4]], ['2A@0', '1S@0'])
    park(world, 0, 10, 4)
    park(world, 1, 7, 7)
    // A Shield Bug worn down to 10 hp is still the toughest: the order reads maxHp.
    const shield = park(world, 2, 4, 4, 10)
    const attack = only(tick(world), 'attack')
    expect(attack).toHaveLength(1)
    expect(attack[0]!.targets).toEqual([shield.id])
  })

  it('toughest: ties go to the smallest distance left, then to the lower id', () => {
    // Two Shield Bugs: (10, 4) is 8 steps from the apple, (4, 4) is 14.
    let world = arena([['arrowleaf', 7, 4]], ['2S@0'])
    park(world, 0, 4, 4)
    park(world, 1, 10, 4)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual(idsOf(world, 1))
    // (10, 4) and (7, 7) are both 8 steps away: the lower id.
    world = arena([['arrowleaf', 7, 4]], ['2S@0'])
    park(world, 0, 7, 7)
    park(world, 1, 10, 4)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual(idsOf(world, 0))
  })

  it('weakest: the least hp left, then the smallest distance left, then the lower id', () => {
    let world = arena([['duskbloom', 7, 4]], ['1A@0', '1S@0'])
    park(world, 0, 8, 4)
    park(world, 1, 6, 4, 20)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual(idsOf(world, 1))
    // Equal hp: (8, 5) is 9 steps from the apple, (6, 4) is 12.
    world = arena([['duskbloom', 7, 4]], ['2A@0'])
    park(world, 0, 6, 4)
    park(world, 1, 8, 5)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual(idsOf(world, 1))
    // Equal hp and equal way: (8, 4) and (7, 5) are both 10 steps away.
    world = arena([['duskbloom', 7, 4]], ['2A@0'])
    park(world, 0, 8, 4)
    park(world, 1, 7, 5)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual(idsOf(world, 0))
  })

  it('fullest: the covered cell with the most live insects; the pod is aimed at its centre', () => {
    const world = arena([['scatterpod', 7, 4]], ['3A@0'])
    park(world, 0, 10, 4)
    park(world, 1, 4, 4)
    park(world, 2, 4, 4)
    const attack = only(tick(world), 'attack')
    expect(attack[0]).toMatchObject({ x: 4.5, y: 4.5, targets: [] })
    expect(world.shots[0]).toMatchObject({ x: 4.5, y: 4.5, x0: 7.5, y0: 4.5 })
  })

  it('fullest: ties go to the cell holding the insect with the smallest distance left, then the lower cell', () => {
    // One ant each: (10, 4) is 8 steps from the apple, (4, 4) is 14.
    let world = arena([['scatterpod', 7, 4]], ['2A@0'])
    park(world, 0, 4, 4)
    park(world, 1, 10, 4)
    expect(only(tick(world), 'attack')[0]).toMatchObject({ x: 10.5, y: 4.5 })
    // (10, 4) and (7, 7) are both 8 steps away: (10, 4) has the lower cell index.
    world = arena([['scatterpod', 7, 4]], ['2A@0'])
    park(world, 0, 7, 7)
    park(world, 1, 10, 4)
    expect(only(tick(world), 'attack')[0]).toMatchObject({ x: 10.5, y: 4.5 })
    // A dead insect does not fill a cell.
    world = arena([['scatterpod', 7, 4]], ['3A@0'])
    park(world, 0, 4, 4)
    park(world, 1, 10, 4)
    park(world, 2, 4, 4, 0)
    expect(only(tick(world), 'attack')[0]).toMatchObject({ x: 10.5, y: 4.5 })
  })

  it('aims only at what it covers: a toughest Arrowleaf takes the best insect it can see', () => {
    const world = arena(
      [
        ['arrowleaf', 7, 4],
        ['bramblet', 8, 4],
      ],
      ['1A@0', '1S@0'],
    )
    // The Shield Bug at (11, 4) is hidden behind the wall; the ant at (7, 7) is in plain view.
    const ant = park(world, 0, 7, 7)
    park(world, 1, 11, 4)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual([ant.id])
  })

  it('with nobody in reach it stays ready and fires on the first tick someone is', () => {
    const world = arena([['arrowleaf', 7, 4]], ['1A@0'])
    park(world, 0, 7, 5)
    expect(only(tick(world), 'attack')).toEqual([])
    expect(world.plants[0]!.cooldown).toBe(0)
    park(world, 0, 7, 8)
    const attack = only(tick(world), 'attack')
    expect(attack).toHaveLength(1)
    expect(world.plants[0]).toMatchObject({ lastAttackTick: world.tick - 1, lastArm: -1, cooldown: 150 })
  })
})

describe('The instant shot', () => {
  it('without a splash hits the aimed insect alone, through its armour, from the impact point', () => {
    const world = arena([['arrowleaf', 7, 4]], ['1A@0', '1S@0'])
    park(world, 0, 10, 5)
    const shield = park(world, 1, 10, 4)
    const events = tick(world)
    expect(events.filter((e) => e.type === 'attack' || e.type === 'hit' || e.type === 'burst')).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'arrowleaf',
        tier: 1,
        cell: 4 * 15 + 7,
        arm: -1,
        reach: 0,
        targets: [shield.id],
        x: 10.5,
        y: 4.5,
        shot: -1,
        travel: 0,
      },
      { type: 'hit', insect: shield.id, plant: 0, x: 10.5, y: 4.5, damage: 54, blocked: 6, limp: false },
    ])
    expect(shield.hp).toBe(120 - 54)
    expect(world.shots).toEqual([])
    expect(world.stats.shotsFired).toBe(0)
    // Credited to the Arrowleaf's place in the tray.
    expect(world.stats.damageByPlant[TRAY.indexOf('arrowleaf')]).toBe(54)
  })

  it('with a splash bursts on the spot: attack, burst, then one hit each', () => {
    const defs = withAttack('arrowleaf', {
      kind: 'shot',
      minRange: 0,
      maxRange: 5.5,
      damage: 5,
      interval: 1,
      target: 'toughest',
      wallsBlock: false,
      splash: 1.5,
    })
    const world = arena([['arrowleaf', 7, 4]], ['3A@0', '1S@0'], defs)
    park(world, 0, 5, 3)
    park(world, 1, 4, 4)
    park(world, 2, 6, 4)
    const shield = park(world, 3, 5, 4)
    const events = tick(world).filter((e) => e.type === 'attack' || e.type === 'burst' || e.type === 'hit')
    // The aimed Shield Bug first; then (5, 3), (4, 4) and (6, 4), one cell away each, by id.
    const order = [shield.id, ...idsOf(world, 0, 1, 2)]
    expect(events.map((e) => e.type)).toEqual(['attack', 'burst', 'hit', 'hit', 'hit', 'hit'])
    expect(events[0]).toMatchObject({ targets: order, x: 5.5, y: 4.5, shot: -1, travel: 0 })
    expect(events[1]).toEqual({
      type: 'burst',
      plant: 0,
      kind: 'arrowleaf',
      shot: -1,
      x: 5.5,
      y: 4.5,
      radius: 1.5,
      targets: order,
    })
    expect(only(events, 'hit').map((h) => h.insect)).toEqual(order)
  })
})

describe('A shot in the air', () => {
  it('copies its numbers at launch and lands on its tick, on the cell it was aimed at', () => {
    const world = arena([['scatterpod', 7, 4]], ['2A@0'])
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    const fired = world.tick
    const attack = only(tick(world), 'attack')
    // 0.6 s of travel is 36 ticks.
    expect(attack).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'scatterpod',
        tier: 1,
        cell: 4 * 15 + 7,
        arm: -1,
        reach: 0,
        targets: [],
        x: 4.5,
        y: 4.5,
        shot: 0,
        travel: 36,
      },
    ])
    expect(world.shots).toEqual([
      {
        id: 0,
        plant: 0,
        kind: 'scatterpod',
        tier: 1,
        x0: 7.5,
        y0: 4.5,
        x: 4.5,
        y: 4.5,
        launchTick: fired,
        landTick: fired + 36,
        damage: 22,
        splash: 1,
        maxTargets: 4,
        limp: 1,
      },
    ])
    expect(world.stats.shotsFired).toBe(1)
    expect(only(tick(world), 'hit')).toEqual([])
    while (world.tick < fired + 36) expect(only(tick(world), 'burst')).toEqual([])
    const events = tick(world)
    expect(only(events, 'burst')).toEqual([
      {
        type: 'burst',
        plant: 0,
        kind: 'scatterpod',
        shot: 0,
        x: 4.5,
        y: 4.5,
        radius: 1,
        targets: idsOf(world, 0, 1),
      },
    ])
    expect(only(events, 'hit').map((h) => [h.insect, h.damage])).toEqual([
      [world.insects[0]!.id, 22],
      [world.insects[1]!.id, 22],
    ])
    expect(world.shots).toEqual([])
  })

  it('shots land in the order they were fired, each on the hp the one before left', () => {
    const world = arena(
      [
        ['scatterpod', 7, 4],
        ['scatterpod', 7, 6],
      ],
      ['2A@0'],
    )
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    tick(world)
    expect(world.shots.map((s) => [s.id, s.plant, s.x, s.y])).toEqual([
      [0, 0, 4.5, 4.5],
      [1, 1, 4.5, 4.5],
    ])
    let events: SimEvent[] = []
    while (only(events, 'burst').length === 0) events = tick(world)
    expect(only(events, 'burst').map((b) => b.shot)).toEqual([0, 1])
    // 22 each from the first pod leaves 5; the second deals 22 again, of which only the 5 is counted.
    expect(only(events, 'hit').map((h) => [h.plant, h.damage])).toEqual([
      [0, 22],
      [0, 22],
      [1, 22],
      [1, 22],
    ])
    expect(world.stats.damageBySource.plant).toBe(54)
    expect(only(events, 'died')).toHaveLength(2)
  })

  it('a shot whose tick has not come stays in the air, untouched, while an earlier one lands', () => {
    const world = arena(
      [
        ['scatterpod', 7, 4],
        ['scatterpod', 7, 6],
      ],
      ['2A@0'],
    )
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    world.plants[1]!.cooldown = 10
    tick(world)
    expect(world.shots).toHaveLength(1)
    while (world.shots.length < 2) tick(world)
    const later = { ...world.shots[1]! }
    // A cooldown of 10 runs down first thing in step g, so the second pod went 9 ticks after the first.
    expect(later.landTick - world.shots[0]!.landTick).toBe(9)
    let events: SimEvent[] = []
    while (only(events, 'burst').length === 0) events = tick(world)
    expect(only(events, 'burst').map((b) => b.shot)).toEqual([0])
    expect(world.shots).toEqual([later])
  })

  it('an upgrade while it flies changes nothing: not its damage, not its cap (row 130)', () => {
    const world = arena([['scatterpod', 7, 4]], ['6A@0'])
    for (let i = 0; i < 3; i++) park(world, i, 4, 4)
    park(world, 3, 4, 3)
    park(world, 4, 3, 4)
    park(world, 5, 4, 5)
    tick(world)
    expect(world.shots).toHaveLength(1)
    // To tier 3 in the air: 31 damage, six bugs. The pod keeps 22 and four.
    tick(world, [
      { type: 'upgrade', x: 7, y: 4 },
      { type: 'upgrade', x: 7, y: 4 },
    ])
    expect(world.plants[0]!.tier).toBe(3)
    let burst: SimEvent[] = []
    while (burst.length === 0) burst = tick(world).filter((e) => e.type === 'burst' || e.type === 'hit')
    expect(burst[0]).toMatchObject({ type: 'burst', targets: idsOf(world, 0, 1, 2, 3) })
    expect(only(burst, 'hit').map((h) => h.damage)).toEqual([22, 22, 22, 22])
  })

  it('a plant gone from the field changes nothing either: the pod lands, credited to its kind', () => {
    const world = arena([['scatterpod', 7, 4]], ['1A@0'])
    park(world, 0, 4, 4)
    tick(world)
    // A sale cannot happen during a wave (roots hold), so the plant is taken away by hand: the landing
    // reads nothing of it.
    world.plants.length = 0
    world.plantAt[4 * 15 + 7] = -1
    let hits: SimEvent[] = []
    while (hits.length === 0) hits = only(tick(world), 'hit')
    expect(hits).toEqual([
      expect.objectContaining({ insect: world.insects[0]!.id, plant: 0, damage: 22, blocked: 0 }),
    ])
    expect(world.stats.damageByPlant[TRAY.indexOf('scatterpod')]).toBe(22)
  })

  it('misses insects that left the splash and hits those that walked in; who is nearest is judged at landing (row 51)', () => {
    const world = arena([['scatterpod', 7, 4]], ['6A@0'])
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    for (let i = 2; i < 6; i++) park(world, i, 12, 1)
    tick(world)
    // Before it lands: the two ants it was aimed at leave, four others gather, one on the impact cell.
    park(world, 0, 11, 7)
    park(world, 1, 11, 7)
    park(world, 2, 4, 3)
    park(world, 3, 5, 4)
    park(world, 4, 3, 4)
    park(world, 5, 4, 4)
    let burst: ReturnType<typeof only<'burst'>> = []
    while (burst.length === 0) burst = only(tick(world), 'burst')
    expect(burst[0]!.targets).toEqual(idsOf(world, 5, 2, 3, 4))
  })

  describe('step f before step g: a pod lands before any plant of the same tick acts', () => {
    /**
     * A Scatterpod on (7, 4) lobs a pod at a Shield Bug on (4, 4); an Arrowleaf on (4, 8), held back by a
     * cooldown, sees that bug and, when `ant` is set, an ant on (1, 8) that the pod's band does not reach.
     * Steps to the tick the pod lands with the bug at 10 hp (the pod's 22 - 6 kills it) and the Arrowleaf
     * ready, and returns that tick's events.
     */
    function landingTick(ant: boolean): {
      world: World
      shield: Insect
      dart: Insect | null
      events: SimEvent[]
    } {
      const world = arena(
        [
          ['scatterpod', 7, 4],
          ['arrowleaf', 4, 8],
        ],
        ant ? ['1S@0', '1A@0'] : ['1S@0'],
      )
      const shield = park(world, 0, 4, 4)
      const dart = ant ? park(world, 1, 1, 8) : null
      const arrowleaf = world.plants[1]!
      arrowleaf.cooldown = 1000
      expect(only(tick(world), 'attack').map((a) => a.kind)).toEqual(['scatterpod'])
      const landTick = world.shots[0]!.landTick
      for (let t = 0; t < 100 && world.tick < landTick; t++) {
        expect(only(tick(world), 'burst')).toEqual([])
      }
      expect(world.tick).toBe(landTick)
      // Freshly parked, so nobody has walked off; then the pod's blow is lethal and the Arrowleaf ready.
      park(world, 0, 4, 4, 10)
      if (dart !== null) park(world, 1, 1, 8)
      arrowleaf.cooldown = 0
      return { world, shield, dart, events: tick(world) }
    }

    it('the burst and its hits come before any attack of step g, which never aims at the insect just killed', () => {
      const { shield, dart, events } = landingTick(true)
      const fight = events.filter((e) => e.type === 'burst' || e.type === 'hit' || e.type === 'attack')
      expect(fight.map((e) => e.type)).toEqual(['burst', 'hit', 'attack', 'hit'])
      expect(fight[0]).toMatchObject({ type: 'burst', kind: 'scatterpod', targets: [shield.id] })
      expect(fight[1]).toMatchObject({ type: 'hit', insect: shield.id, plant: 0 })
      // The Shield Bug is the toughest it can see, but the pod killed it in step f: the dart takes the ant.
      expect(fight[2]).toMatchObject({ type: 'attack', kind: 'arrowleaf', targets: [dart!.id] })
      expect(only(events, 'died').map((d) => d.insect)).toEqual([shield.id, dart!.id])
    })

    it('a plant whose only target the pod killed sends no attack and stays ready', () => {
      const { world, shield, events } = landingTick(false)
      expect(only(events, 'burst')[0]!.targets).toEqual([shield.id])
      expect(only(events, 'attack')).toEqual([])
      expect(only(events, 'hit').map((h) => h.plant)).toEqual([0])
      expect(world.plants[1]!.cooldown).toBe(0)
    })
  })

  it('a burst with nobody in it is a wasted shot', () => {
    const world = arena([['scatterpod', 7, 4]], ['1A@0'])
    park(world, 0, 4, 4)
    tick(world)
    park(world, 0, 11, 7)
    let events: SimEvent[] = []
    while (only(events, 'burst').length === 0) events = tick(world)
    expect(only(events, 'burst')[0]!.targets).toEqual([])
    expect(only(events, 'hit')).toEqual([])
    expect(world.stats).toMatchObject({ shotsFired: 1, shotsWasted: 1 })
  })

  it('shots in the air vanish when the field goes calm, without an event, each a wasted shot (row 93)', () => {
    const world = createWorld({ ...OPEN, waves: [wave('1A@0'), wave('1A@0')] })
    step(world, [place('scatterpod', 7, 4), { type: 'call' }])
    park(world, 0, 4, 4)
    tick(world)
    expect(world.shots).toHaveLength(1)
    world.insects[0]!.hp = 0
    const events = tick(world)
    expect(world.phase).toBe('calm')
    expect(world.shots).toEqual([])
    expect(only(events, 'burst')).toEqual([])
    expect(world.stats).toMatchObject({ shotsFired: 1, shotsWasted: 1 })
  })

  it('a win clears nothing: a shot still in the air stays there', () => {
    const world = arena([['scatterpod', 7, 4]], ['1A@0'])
    park(world, 0, 4, 4)
    tick(world)
    world.insects[0]!.hp = 0
    tick(world)
    expect(world.phase).toBe('won')
    expect(world.shots).toHaveLength(1)
    expect(world.stats.shotsWasted).toBe(0)
  })
})

describe('Burst', () => {
  /** An instant splash with no travel, aimed by `target`, for the order of the burst. */
  const splashing = (target: 'weakest' | 'fullest', over: Partial<PlantAttack> = {}): GameDefs =>
    withAttack('arrowleaf', {
      kind: 'shot',
      minRange: 0,
      maxRange: 5.5,
      damage: 5,
      interval: 1,
      target,
      wallsBlock: false,
      splash: 1.5,
      ...over,
    } as PlantAttack)

  it('one order for every burst: the aimed insect first, even at a cap of 1 on a shared spot (row 92)', () => {
    const world = arena([['arrowleaf', 7, 4]], ['2A@0'], splashing('weakest', { maxTargets: 1 }))
    park(world, 0, 5, 4)
    // The higher id, hurt, stands on the very same point: it is the aimed insect and the one hit.
    const aimed = park(world, 1, 5, 4, 10)
    const events = tick(world)
    expect(only(events, 'attack')[0]!.targets).toEqual([aimed.id])
    expect(only(events, 'burst')[0]!.targets).toEqual([aimed.id])
    expect(only(events, 'hit').map((h) => h.insect)).toEqual([aimed.id])
  })

  it('a burst aimed at a cell has no aimed insect: nearest the impact point, then the lower id', () => {
    const world = arena([['arrowleaf', 7, 4]], ['4A@0'], splashing('fullest'))
    park(world, 0, 6, 5)
    park(world, 1, 5, 3)
    park(world, 2, 5, 4)
    park(world, 3, 5, 4)
    const events = tick(world)
    // (5, 4) holds two; then (5, 3) at distance 1 before (6, 5) at distance 1.41.
    expect(only(events, 'burst')[0]).toMatchObject({ shot: -1, x: 5.5, y: 4.5 })
    expect(only(events, 'burst')[0]!.targets).toEqual(idsOf(world, 2, 3, 1, 0))
  })

  it('the cap: a burst hits only that many, the nearest, and leaves the rest of the crowd alone (row 128)', () => {
    const world = arena([['scatterpod', 7, 4]], ['6A@0'])
    park(world, 0, 4, 3)
    park(world, 1, 4, 4)
    park(world, 2, 5, 4)
    park(world, 3, 4, 4)
    park(world, 4, 3, 4)
    park(world, 5, 4, 4)
    tick(world)
    let events: SimEvent[] = []
    while (only(events, 'burst').length === 0) events = tick(world)
    // Three on the impact cell, then the lowest id of the three one cell away.
    expect(only(events, 'burst')[0]!.targets).toEqual(idsOf(world, 1, 3, 5, 0))
    expect(world.insects.map((i) => i.hp)).toEqual([5, 5, 27, 5, 27, 5])
    // Without the field everyone inside is hit.
    const all = arena([['arrowleaf', 7, 4]], ['6A@0'], splashing('fullest', { splash: 1 }))
    for (let i = 0; i < 6; i++) park(all, i, [4, 4, 5, 4, 3, 4][i]!, [3, 4, 4, 4, 4, 4][i]!)
    expect(only(tick(all), 'burst')[0]!.targets).toHaveLength(6)
  })

  it('each insect is hit separately through its own armour, full damage anywhere inside (row 48)', () => {
    const world = arena([['scatterpod', 7, 4]], ['1A@0', '1S@0'])
    park(world, 0, 4, 4)
    park(world, 1, 4, 3)
    tick(world)
    let hits: ReturnType<typeof only<'hit'>> = []
    while (hits.length === 0) hits = only(tick(world), 'hit')
    expect(hits.map((h) => [h.damage, h.blocked])).toEqual([
      [22, 0],
      [16, 6],
    ])
  })

  it('limp is judged per insect, each on its own hp (row 49)', () => {
    const world = arena([['arrowleaf', 7, 4]], ['2A@0'], splashing('fullest', { limp: 2 }))
    // 13.5 is half an ant: 13 limps, 14 does not.
    park(world, 0, 5, 4, 14)
    park(world, 1, 5, 4, 13)
    const hits = only(tick(world), 'hit')
    expect(hits.map((h) => [h.damage, h.limp])).toEqual([
      [5, false],
      [10, true],
    ])
  })

  it('splash is never blocked, and never harms plants (rows 50, 52)', () => {
    const defs = splashing('fullest', { splash: 2.5, damage: 1 })
    const world = arena(
      [
        ['arrowleaf', 7, 4],
        ['bramblet', 4, 3],
      ],
      ['3A@0'],
      defs,
    )
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    // Behind the wall, seen from the impact point.
    park(world, 2, 4, 2)
    const events = tick(world)
    expect(only(events, 'burst')[0]!.targets).toEqual(idsOf(world, 0, 1, 2))
    expect(world.plants.map((p) => [p.kind, p.x, p.y])).toEqual([
      ['arrowleaf', 7, 4],
      ['bramblet', 4, 3],
    ])
  })

  it('every hit of a shot is credited to the plant and to its kind (damageByPlant)', () => {
    const world = arena([['scatterpod', 7, 4]], ['2A@0'])
    park(world, 0, 4, 4)
    park(world, 1, 4, 4)
    tick(world)
    while (only(tick(world), 'burst').length === 0);
    expect(world.stats.damageBySource.plant).toBe(44)
    expect(world.stats.damageByPlant).toEqual(TRAY.map((k) => (k === 'scatterpod' ? 44 : 0)))
  })
})

describe('Shot + walls (row 52)', () => {
  it('a wall placed mid-wave blinds a wallsBlock plant at once; a lobbing plant is not blinded', () => {
    const world = arena(
      [
        ['arrowleaf', 7, 4],
        ['scatterpod', 7, 6],
      ],
      ['1A@0'],
    )
    // (11, 4) is in both bands. A wall at (9, 4) hides it from the Arrowleaf only.
    park(world, 0, 11, 4)
    expect(coverageOf(world, world.plants[0]!)).toContain(4 * 15 + 11)
    tick(world, [place('bramblet', 9, 4)])
    expect(only(world.events, 'rejected')).toEqual([])
    expect(coverageOf(world, world.plants[0]!)).not.toContain(4 * 15 + 11)
    // The Arrowleaf was ready and stayed so; the Scatterpod fired.
    expect(only(world.events, 'attack').map((a) => a.kind)).toEqual(['scatterpod'])
    expect(world.plants[0]!.cooldown).toBe(0)
  })

  it('a wall taken away opens the view again', () => {
    const world = createWorld({ ...OPEN, waves: [wave('1A@0')] })
    step(world, [place('arrowleaf', 7, 4), place('bramblet', 9, 4)])
    const hidden = 4 * 15 + 11
    expect(coverageOf(world, world.plants[0]!)).not.toContain(hidden)
    step(world, [{ type: 'sell', x: 9, y: 4 }, { type: 'call' }])
    const ant = park(world, 0, 11, 4)
    expect(only(tick(world), 'attack')[0]!.targets).toEqual([ant.id])
  })
})

describe('Counters', () => {
  it('shotsFired, shotsWasted and damageBySource.burr count each shot and each burr', () => {
    // A Scatterpod (a pod in the air) and an Arrowleaf (an instant shot) on one Shield Bug, healed every
    // tick so that it lives on. It stands where both plants reach it for 50 ticks, then 50 ticks far from
    // both: a pod that was aimed at it just before it left bursts on nobody.
    const world = arena(
      [
        ['scatterpod', 7, 4],
        ['arrowleaf', 7, 6],
      ],
      ['1S@0'],
    )
    let pods = 0
    let darts = 0
    let empty = 0
    for (let t = 0; t < 1200; t++) {
      const near = Math.floor(t / 50) % 2 === 0
      const shield = near ? park(world, 0, 4, 4) : park(world, 0, 13, 8)
      shield.hp = shield.maxHp
      const events = tick(world)
      for (const attack of only(events, 'attack')) {
        if (attack.travel > 0) pods += 1
        else darts += 1
      }
      empty += only(events, 'burst').filter((b) => b.targets.length === 0).length
    }
    // Every pod is counted at launch; an instant shot is no shot in the air.
    expect(pods).toBeGreaterThan(1)
    expect(darts).toBeGreaterThan(0)
    expect(world.stats.shotsFired).toBe(pods)
    // Every burst on nobody, and nothing else.
    expect(empty).toBeGreaterThan(0)
    expect(empty).toBeLessThan(pods)
    expect(world.stats.shotsWasted).toBe(empty)
    expect(world.stats.damageBySource.burr).toBe(0)

    // A burr is no shot: what it takes is booked under 'burr', and under the kind that stuck it.
    const burred = arena([['hitchburr', 5, 4]], ['1A@0'])
    const host = park(burred, 0, 4, 4)
    for (let t = 0; t < 30; t++) tick(burred)
    const lost = TEST_DEFS.insects.ant.hp - host.hp
    expect(host.burr).toBeGreaterThan(0)
    expect(lost).toBeGreaterThan(0)
    expect(burred.stats.damageBySource.burr).toBeCloseTo(lost, 12)
    expect(burred.stats.damageBySource.plant).toBe(0)
    expect(burred.stats.damageByPlant[TRAY.indexOf('hitchburr')]).toBe(burred.stats.damageBySource.burr)
    expect(burred.stats).toMatchObject({ shotsFired: 0, shotsWasted: 0 })
  })
})
