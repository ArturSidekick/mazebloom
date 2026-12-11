import { describe, expect, it } from 'vitest'
import { TICK_RATE } from './constants.ts'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, GameDefs, PlantDef, PlantId, SimEvent, World } from './types.ts'

const CALL: Command = { type: 'call' }
const ROOTING = TEST_RULES.rootingSeconds * TICK_RATE
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/**
 * Two burrows walking towards each other along the top row; a plant on (4,0) has one in its west arm
 * and one in its east arm, four cells each. Insects turn down to the apple just before the plant.
 */
const duel = (...groups: string[]) => drawLevel(['E.......E', '....A....'], { waves: [wave(...groups)] })

/** A straight walk along row 1, with row 0 (and row 2 if asked) to build on. */
const lane = (groups: string[], rows = 2) =>
  drawLevel(['.........', 'E.......A', '.........'].slice(0, rows), { waves: [wave(...groups)] })

/** Steps to the end of the wave (or `limit` ticks), returning each event with the tick it happened on. */
function record(world: World, commands: Command[], limit = 3000): { tick: number; event: SimEvent }[] {
  const log: { tick: number; event: SimEvent }[] = []
  for (let i = 0; i < limit; i++) {
    const tick = world.tick
    step(world, i === 0 ? commands : undefined)
    for (const event of world.events) log.push({ tick, event })
    world.events.length = 0
    if (world.phase !== 'wave') break
  }
  return log
}

const attacks = (log: { tick: number; event: SimEvent }[]) =>
  log.flatMap((l) => (l.event.type === 'attack' ? [{ tick: l.tick, ...l.event }] : []))

describe('Lancegrass', () => {
  it('attacks on the first tick a target is in its shape, and breaks a tie between arms N, E, S, W', () => {
    const world = createWorld(duel('1A/E1', '1A/E2'))
    step(world, [place('lancegrass', 4, 0), CALL])
    // One ant in the west arm, one in the east arm: east comes before west.
    expect(world.events.slice(-2)).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'lancegrass',
        tier: 1,
        cell: 4,
        arm: 1,
        reach: 4,
        targets: [1],
        // A line strikes from the plant's centre and fires no shot.
        x: 4.5,
        y: 0.5,
        shot: -1,
        travel: 0,
      },
      { type: 'hit', insect: 1, plant: 0, x: 8.5 - 1.2 / 60, y: 0.5, damage: 10, blocked: 0, limp: false },
    ])
    expect(world.insects.map((i) => i.hp)).toEqual([27, 17])
    expect(world.plants[0]).toMatchObject({ cooldown: 60, lastAttackTick: 0, lastArm: 1 })
  })

  it('thrusts down the busiest arm, and respects its interval', () => {
    const world = createWorld(duel('2A@0.5/E1', '1A/E2'))
    const log = attacks(record(world, [place('lancegrass', 4, 0), CALL], 130))
    expect(log.map((a) => a.tick)).toEqual([0, 60, 120])
    // Tick 0 is the tie above. By tick 60 the west arm holds two ants against one.
    expect(log[1]).toMatchObject({ arm: 3, targets: [0, 2] })
    expect(log[2]).toMatchObject({ arm: 3, targets: [0, 2] })
    expect(world.plants[0]!.lastArm).toBe(3)
  })

  it('hits only the maxTargets insects nearest the plant, nearest first', () => {
    const world = createWorld(duel('5A@0.2/E1'))
    const log = attacks(record(world, [place('lancegrass', 4, 0), CALL], 61))
    expect(log.map((a) => a.tick)).toEqual([0, 60])
    expect(log[0]).toMatchObject({ arm: 3, reach: 4, targets: [0] })
    // All five are in the arm now; the three that spawned first have walked furthest towards the plant.
    expect(world.insects).toHaveLength(5)
    expect(log[1]).toMatchObject({ arm: 3, reach: 3, targets: [0, 1, 2] })
    expect(world.insects.map((i) => i.hp)).toEqual([7, 17, 17, 27, 27])
  })

  it('counts an insect by the cell holding its centre', () => {
    const world = createWorld(lane(['1A']))
    const log = attacks(record(world, [place('lancegrass', 4, 0), CALL]))
    // The south arm is the single cell (4,1): the ant enters it when its centre crosses x = 4.
    expect(log[0]!.tick).toBe(Math.ceil((3.5 * 60) / 1.2) - 1)
    expect(log[0]).toMatchObject({ arm: 2, reach: 1, targets: [0] })
  })

  it('never skips a fast insect crossing a one-cell arm', () => {
    const world = createWorld(lane(['3R@0.5']))
    const log = attacks(record(world, [place('lancegrass', 4, 0), CALL]))
    // Roves cross a cell in 23 ticks and come 30 ticks apart, so only every other one can be caught.
    expect(log.map((a) => a.targets)).toEqual([[0], [2]])
  })

  it('arms pass over water but stop at rocks and at plants', () => {
    const rows = ['.........', 'E.......A', '.........', '.~.#.....', '.........']
    const build = [place('lancegrass', 1, 4), place('lancegrass', 3, 4), place('lancegrass', 5, 4)]

    const open = createWorld(drawLevel(rows))
    const openLog = attacks(record(open, [...build, CALL]))
    // Plant 0 strikes north across the pond; plant 1 is behind a rock; plant 2 has a clear arm.
    expect(openLog.map((a) => [a.plant, a.arm, a.reach])).toEqual([
      [0, 0, 3],
      [2, 0, 3],
    ])

    const walled = createWorld(drawLevel(rows))
    const walledLog = attacks(record(walled, [...build, place('bramblet', 5, 2), CALL]))
    expect(walledLog.map((a) => [a.plant, a.arm, a.reach])).toEqual([[0, 0, 3]])
  })

  it('armour takes 6 off each hit: a Shield Bug takes 4', () => {
    const world = createWorld(lane(['1S']))
    const log = record(world, [place('lancegrass', 4, 0), CALL], 400)
    const hits = only(
      log.map((l) => l.event),
      'hit',
    )
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) expect(hit).toMatchObject({ insect: 0, damage: 4, blocked: 6 })
    expect(world.insects[0]!.hp).toBe(120 - 4 * hits.length)
  })

  it('a hit always deals at least 1', () => {
    const lancegrass: PlantDef = {
      ...TEST_DEFS.plants.lancegrass,
      tiers: [
        { cost: 60, attack: { kind: 'line', damage: 2, range: 4, interval: 1, maxTargets: 3 }, note: '' },
      ],
    }
    const defs: GameDefs = { ...TEST_DEFS, plants: { ...TEST_DEFS.plants, lancegrass } }
    const world = createWorld(lane(['1S']), 1, defs)
    const log = record(world, [place('lancegrass', 4, 0), CALL], 400)
    expect(
      only(
        log.map((l) => l.event),
        'hit',
      )[0],
    ).toMatchObject({ damage: 1, blocked: 1 })
  })
})

describe('Coilvine', () => {
  /** As lane, with a second burrow at (3,1): right inside the ring of a plant on (4,0). */
  const ringside = (...groups: string[]) =>
    drawLevel(['.........', 'E..E....A'], { waves: [wave(...groups)] })

  it('covers the ring only: it waits for an insect to enter one of the eight cells around it', () => {
    const world = createWorld(lane(['1A']))
    step(world, [place('coilvine', 4, 0), CALL])
    let before = world.insects[0]!.x
    runUntil(world, (w, events) => {
      if (events.some((e) => e.type === 'attack')) return true
      before = w.insects[0]!.x
      return false
    })
    // (3,1) is diagonal to the plant; the ant's centre enters it at x = 3.
    expect(before).toBeLessThan(3)
    expect(only(world.events, 'hit')[0]!.x).toBeGreaterThanOrEqual(3)
    expect(only(world.events, 'attack')).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'coilvine',
        tier: 1,
        cell: 4,
        arm: -1,
        reach: 0,
        targets: [0],
        x: 4.5,
        y: 0.5,
        shot: -1,
        travel: 0,
      },
    ])
    expect(only(world.events, 'hit')[0]).toMatchObject({ insect: 0, damage: 28, blocked: 0 })
    expect(world.plants[0]).toMatchObject({ cooldown: 84, lastArm: -1 })
  })

  it('stops reaching an insect that has left the ring', () => {
    const world = createWorld(lane(['1S']))
    const log = record(world, [place('coilvine', 4, 0), CALL])
    // The bug is in the ring while 3 <= x < 6: 3.75 s, enough for three lashes 1.4 s apart, not four.
    expect(attacks(log)).toHaveLength(3)
    expect(
      only(
        log.map((l) => l.event),
        'bite',
      ),
    ).toHaveLength(1)
  })

  it('picks the toughest species first, even when another is nearer the apple', () => {
    const world = createWorld(ringside('1A/E2', '1S/E2'))
    step(world, [place('coilvine', 4, 0), CALL])
    const [ant, bug] = world.insects
    expect(ant!.x).toBeGreaterThan(bug!.x)
    expect(only(world.events, 'attack')[0]!.targets).toEqual([1])
    expect(only(world.events, 'hit')).toEqual([
      { type: 'hit', insect: 1, plant: 0, x: bug!.x, y: 1.5, damage: 22, blocked: 6, limp: false },
    ])
  })

  it('among equals picks the one nearest the apple, not the lowest id or the weakest', () => {
    const world = createWorld(ringside('1S/E1', '1S+3.2/E2'))
    const log = attacks(record(world, [place('coilvine', 4, 0), CALL], 300))
    // Bug 0 walks into the ring and is lashed alone. Bug 1 then appears ahead of it, at full health.
    expect(log.map((a) => a.targets)).toEqual([[0], [1]])
    expect(log[1]!.tick - log[0]!.tick).toBe(84)
    const [first, second] = world.insects
    expect(second!.x).toBeGreaterThan(first!.x)
    // One lash each: 120 - (28 - 6).
    expect([first!.hp, second!.hp]).toEqual([98, 98])
  })

  it('breaks a dead heat by the lower id, and hits one target only', () => {
    const world = createWorld(ringside('1S/E2', '1S/E2'))
    step(world, [place('coilvine', 4, 0), CALL])
    expect(only(world.events, 'attack')[0]!.targets).toEqual([0])
    expect(only(world.events, 'hit')).toHaveLength(1)
    expect(world.insects.map((i) => i.hp)).toEqual([98, 120])
  })
})

describe('attack order within a tick', () => {
  const crossfire = [place('lancegrass', 4, 0), place('lancegrass', 4, 2), CALL]

  it('hits land at once: a later plant sees the reduced hp', () => {
    const world = createWorld(lane(['1A'], 3))
    const log = record(world, crossfire, 200)
    const first = attacks(log).slice(0, 2)
    expect(first.map((a) => a.plant)).toEqual([0, 1])
    expect(first[0]!.tick).toBe(first[1]!.tick)
    expect(world.insects[0]!.hp).toBe(7)
  })

  it('a later plant does not waste its blow on an insect that is already dead', () => {
    const world = createWorld(lane(['1P'], 3))
    const log = record(world, crossfire)
    expect(attacks(log).map((a) => a.plant)).toEqual([0])
    expect(
      only(
        log.map((l) => l.event),
        'died',
      ),
    ).toHaveLength(1)
    expect(world.plants[1]!.lastAttackTick).toBe(-1)
  })

  it('deaths are settled after all plants, in insect id order, with bounty and source', () => {
    const world = createWorld(duel('1P/E1', '1P/E2'))
    const dew = world.dew - 120
    // Plant 0 breaks its tie eastwards and kills aphid 1; plant 1 then kills aphid 0 on the burrow.
    step(world, [place('lancegrass', 4, 0), place('lancegrass', 0, 1), CALL])
    const battle = world.events.slice(world.events.findIndex((e) => e.type === 'attack'))
    expect(battle.map((e) => e.type)).toEqual([
      'attack',
      'hit',
      'attack',
      'hit',
      'died',
      'died',
      'waveCleared',
      'won',
    ])
    expect(only(battle, 'attack').map((e) => [e.plant, e.targets])).toEqual([
      [0, [1]],
      [1, [0]],
    ])
    expect(only(battle, 'died')).toEqual([
      { type: 'died', insect: 0, kind: 'aphid', x: 0.5 + 1.5 / 60, y: 0.5, bounty: 1, source: 'plant' },
      { type: 'died', insect: 1, kind: 'aphid', x: 8.5 - 1.5 / 60, y: 0.5, bounty: 1, source: 'plant' },
    ])
    expect(world.insects).toEqual([])
    expect(world.stats.kills).toBe(2)
    expect(world.dew).toBe(dew + 2 + 12)
  })
})

describe('a crowd', () => {
  it('is handled like a few: 200 aphids a tick apart, far more than any buffer starts with', () => {
    // The walk runs along row 0 past a Coilvine on (5,1), whose ring holds (4,0), (5,0) and (6,0).
    const level = drawLevel(['E........A', '..........'], { waves: [wave('200P@0.01')], appleBites: 1000 })
    const world = createWorld(level)
    step(world, [place('coilvine', 5, 1), CALL])
    expect(world.pending).toHaveLength(199)
    world.events.length = 0

    const inRing = (cell: number) => cell >= 4 && cell <= 6
    let lashes = 0
    let biggestRing = 0
    let biggestField = 0
    let latestVictim = 0
    while (world.phase === 'wave') {
      const before = world.insects.slice()
      step(world)
      biggestField = Math.max(biggestField, world.insects.length)
      for (const hit of only(world.events, 'hit')) {
        lashes += 1
        const others = world.insects.filter((i) => inRing(i.cell))
        biggestRing = Math.max(biggestRing, others.length)
        latestVictim = Math.max(
          latestVictim,
          before.findIndex((i) => i.id === hit.insect),
        )
        // Same species all, so the lash goes to the one nearest the apple: nobody left in the ring is ahead.
        for (const other of others) expect(other.x).toBeLessThan(hit.x)
      }
      for (const died of only(world.events, 'died')) expect(died.source).toBe('plant')
      world.events.length = 0
    }
    // The ring really was crowded, and the victim sat deep in the insect list (past the bugs ahead of it).
    expect(biggestField).toBeGreaterThan(64)
    expect(biggestRing).toBeGreaterThan(64)
    expect(latestVictim).toBeGreaterThan(64)
    expect(lashes).toBeGreaterThan(3)
    expect(world.stats.kills).toBe(lashes)
    expect(world.stats.kills + world.stats.leaks).toBe(200)
    expect(world.dew).toBe(1000 - 75 + lashes + 12)
  })
})

describe('rooting', () => {
  it('a plant placed in calm is ready at once', () => {
    const world = createWorld(duel('1S/E1'))
    step(world, [place('lancegrass', 4, 0), CALL])
    expect(world.plants[0]).toMatchObject({ rooting: 0, rootingTotal: 0, lastAttackTick: 0 })
  })

  it.each(['placed', 'grown'])(
    'a plant %s mid-wave blocks at once but does not attack for rules.rootingSeconds',
    (how) => {
      const world = createWorld(duel('1S/E1'))
      const build = how === 'placed' ? [] : [place('bramblet', 4, 0)]
      step(world, [...build, CALL])
      world.events.length = 0
      const planted = world.tick
      step(world, [
        how === 'placed' ? place('lancegrass', 4, 0) : { type: 'grow', x: 4, y: 0, into: 'lancegrass' },
      ])

      const plant = world.plants[0]!
      expect(world.walkable[4]).toBe(0)
      expect(world.routes[0]).toEqual([0, 1, 2, 3, 12, 13])
      expect(plant.rootingTotal).toBe(ROOTING)
      expect(plant.bornTick).toBe(planted)

      // The bug sits in the west arm the whole time, yet nothing happens until the roots are down.
      for (let t = 1; t < ROOTING; t++) {
        expect(plant.rooting, `after ${t} ticks`).toBe(ROOTING - t)
        expect(only(world.events, 'attack'), `after ${t} ticks`).toEqual([])
        step(world)
      }
      expect(plant.rooting).toBe(0)
      expect(only(world.events, 'attack')).toHaveLength(1)
      expect(plant.lastAttackTick).toBe(planted + ROOTING - 1)

      world.events.length = 0
      run(world, 59)
      expect(plant.lastAttackTick).toBe(planted + ROOTING - 1)
      step(world)
      expect(plant.lastAttackTick).toBe(planted + ROOTING + 59)
    },
  )

  it('cooldown and rooting are forgotten when calm returns', () => {
    const level = duel('1P/E1')
    level.waves.push(wave('1R/E2'), wave('1A/E1'))
    const world = createWorld(level)
    run(world, 2, [place('lancegrass', 4, 0), CALL])
    expect(world.phase).toBe('calm')
    expect(world.plants[0]).toMatchObject({ cooldown: 0, rooting: 0, lastAttackTick: 0 })

    // Mid-wave this time: the rove dies to the second thrust, a second in, with the new roots half down.
    step(world, [CALL])
    step(world, [place('lancegrass', 2, 1)])
    expect(world.plants[1]!.rooting).toBe(ROOTING - 1)
    run(world, 58)
    expect(world.phase).toBe('wave')
    expect(world.plants[1]!.rooting).toBe(ROOTING - 59)
    step(world)
    expect(world.phase).toBe('calm')
    expect(world.plants.map((p) => [p.cooldown, p.rooting])).toEqual([
      [0, 0],
      [0, 0],
    ])
    expect(world.plants[1]!.rootingTotal).toBe(ROOTING)
  })
})
