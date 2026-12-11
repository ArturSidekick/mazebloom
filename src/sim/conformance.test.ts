/**
 * Spec conformance. Written as an adversarial review and kept as the regression suite.
 *
 * Every expectation here is worked out by hand from THE RULES (header of index.ts), the doc comments in
 * types.ts and the numbers in fixtures.ts (a frozen copy of the shipping data, so retuning src/data does
 * not move these expectations). Nothing is taken from the implementer's tests or testkit.
 * Where a test can only be derived from the implementer's own DECISIONS block (the rules are silent), the
 * test name says "(decision)".
 *
 * Numbers used throughout (TEST_DEFS in fixtures.ts):
 *   ant 27 hp, 1.2 cells/s (0.02 cells per tick), bounty 2, 1 bite
 *   rove 18 hp, 2.6 cells/s, bounty 2          aphid 8 hp, 1.5 cells/s (0.025 per tick), bounty 1
 *   shield 120 hp, 0.8 cells/s (1/75 per tick), bounty 8, 3 bites, armour 6
 *   bramblet 10, lancegrass 60 (10 dmg, range 4, every 60 ticks, 3 targets), coilvine 75 (28 dmg, every
 *   84 ticks, 1 target), gumweed 50 (radius 1.5, factor 0.5)
 *   spray: radius 1.75, 360 ticks, 15 dps = 0.25 per tick       fire: 9 cells, 240 ticks, 30 dps = 0.5 per
 *   tick, ablaze 120 ticks at 10 dps = 1/6 per tick
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT } from './constants.ts'
import { TEST_DEFS, TEST_LEVELS } from './fixtures.ts'
import {
  checkBonus,
  checkCall,
  checkGrow,
  checkPlace,
  checkSell,
  createWorld as publicCreateWorld,
  nextWavePreview,
  plantCoverage,
  step,
} from './index.ts'
import type { Command, InsectId, LevelDef, PlantId, SimEvent, SpawnGroup, World } from './types.ts'

// --- fixtures (my own; deliberately not the implementer's testkit) -------------------------------------

/** The public createWorld, always on the frozen test definitions (fixtures.ts), never the shipping ones. */
const createWorld = (level: LevelDef, seed?: number): World => publicCreateWorld(level, seed, TEST_DEFS)

const ALL_PLANTS: PlantId[] = ['bramblet', 'lancegrass', 'coilvine', 'gumweed']

function grp(insect: InsectId, count = 1, spacing = 1, delay = 0, entrance = 0): SpawnGroup {
  return { insect, count, spacing, delay, entrance }
}

function lab(terrain: string[], over: Partial<LevelDef>): LevelDef {
  return {
    id: 'lab',
    name: 'Lab',
    blurb: 'review fixture',
    area: 1,
    cols: terrain[0]!.length,
    rows: terrain.length,
    terrain,
    entrances: [{ x: 0, y: 0 }],
    apple: { x: terrain[0]!.length - 1, y: terrain.length - 1 },
    startDew: 1000,
    appleBites: 1000,
    plants: ALL_PLANTS,
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [{ groups: [grp('ant')] }, { groups: [grp('ant')] }],
    crispBites: 17,
    ...over,
  }
}

/** A 10 x 3 open bed. Entrance (0,1) heading east, apple (9,1): the route is row 1, 9 steps. */
const ROW10 = ['..........', '..........', '..........']
function corridor(over: Partial<LevelDef> = {}): LevelDef {
  return lab(ROW10, { entrances: [{ x: 0, y: 1 }], apple: { x: 9, y: 1 }, ...over })
}

/**
 * An 8 x 4 open bed. Entrance (3,0) heading east, apple (6,3). Insects keep their heading while it brings
 * them closer, so the route is (3,0) (4,0) (5,0) (6,0) then south (6,1) (6,2) (6,3): 6 steps.
 */
const OPEN8X4 = ['........', '........', '........', '........']
function ell(over: Partial<LevelDef> = {}): LevelDef {
  return lab(OPEN8X4, { entrances: [{ x: 3, y: 0, heading: 1 }], apple: { x: 6, y: 3 }, ...over })
}

/** A 7 x 3 open bed with two mirrored entrances, (0,2) heading east and (6,2) heading west. */
const OPEN7X3 = ['.......', '.......', '.......']
function duo(appleX: number, over: Partial<LevelDef> = {}): LevelDef {
  return lab(OPEN7X3, {
    entrances: [
      { x: 0, y: 2 },
      { x: 6, y: 2 },
    ],
    apple: { x: appleX, y: 0 },
    ...over,
  })
}

/** First Furrow's bed (fence in column 4 with gaps in rows 1, 4 and 8) with waves of one ant. */
function fence(over: Partial<LevelDef> = {}): LevelDef {
  const first = TEST_LEVELS[0]!
  return lab(first.terrain, { entrances: [{ x: 0, y: 4 }], apple: { x: 8, y: 4 }, ...over })
}

interface Logged {
  tick: number
  event: SimEvent
}
type Ev<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>

/** One step. Returns the events of that step and logs them with the tick the step started on. */
function tick(world: World, commands: Command[] = [], log?: Logged[]): SimEvent[] {
  world.events.length = 0
  const before = world.tick
  step(world, commands)
  const events = world.events.slice()
  if (log) for (const event of events) log.push({ tick: before, event })
  return events
}

/** Steps without commands until world.tick === target (so the step of tick target - 1 has run). */
function runTo(world: World, target: number, log?: Logged[]): void {
  while (world.tick < target && world.phase !== 'won' && world.phase !== 'lost') tick(world, [], log)
}

/** Steps until world.tick === until, sending script[tick] on the step that starts on that tick. */
function play(world: World, script: Record<number, Command[]>, until: number, log?: Logged[]): void {
  while (world.tick < until && world.phase !== 'won' && world.phase !== 'lost') {
    tick(world, script[world.tick] ?? [], log)
  }
}

function logged<T extends SimEvent['type']>(log: Logged[], type: T): { tick: number; event: Ev<T> }[] {
  return log.filter((l) => l.event.type === type) as { tick: number; event: Ev<T> }[]
}

function ofType<T extends SimEvent['type']>(events: SimEvent[], type: T): Ev<T>[] {
  return events.filter((e) => e.type === type) as Ev<T>[]
}

function types(events: SimEvent[]): string[] {
  return events.map((e) => e.type)
}

function insect(world: World, id: number) {
  const found = world.insects.find((i) => i.id === id)
  if (!found) throw new Error(`no insect ${id} on tick ${world.tick}`)
  return found
}

const CALL: Command = { type: 'call' }
function place(plant: PlantId, x: number, y: number): Command {
  return { type: 'place', plant, x, y }
}

/**
 * Rule 3c by itself: how many moves an unslowed insect needs to arrive at the far end of `cells` steps
 * (progress += speed * slow * TICK_DT, the remainder carries over).
 */
function movesToArrive(speed: number, cells: number): number {
  let progress = 0
  let reached = 0
  let moves = 0
  for (;;) {
    progress += speed * 1 * TICK_DT
    moves += 1
    while (progress >= 1) {
      reached += 1
      if (reached === cells) return moves
      progress -= 1
    }
  }
}

// --- step(): the frame -----------------------------------------------------------------------------------

describe('conformance: step frame and calm', () => {
  it('a fresh First Furrow world starts calm with the level numbers and the straight 8-step route', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    expect(world.level.id).toBe('first-furrow')
    expect(world.phase).toBe('calm')
    expect(world.tick).toBe(0)
    expect(world.wave).toBe(0)
    expect(world.dew).toBe(110)
    expect(world.bites).toBe(20)
    expect(world.jar).toBe(0)
    expect(world.charges).toEqual({ spray: 2 })
    // Entrance (0,4) = cell 36, apple (8,4) = cell 44, row 4 is all soil.
    expect(world.routes).toEqual([[36, 37, 38, 39, 40, 41, 42, 43, 44]])
    expect(world.waveRemaining).toEqual([0, 0, 0, 0, 0, 0])
    expect(nextWavePreview(world)?.groups).toEqual([grp('ant', 6, 1.2, 0, 0)])
  })

  it('in calm only commands and tick += 1 happen: nothing moves, nothing spawns', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    for (let i = 0; i < 5; i++) expect(tick(world)).toEqual([])
    expect(world.tick).toBe(5)
    expect(world.phase).toBe('calm')
    expect(world.insects).toEqual([])
    expect(world.pending).toEqual([])
    expect(world.dew).toBe(110)
  })
})

describe('conformance: commands are applied in array order (2)', () => {
  it('place then sell undoes itself; sell then place rejects the sale and keeps the plant', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    const undo = tick(world, [place('lancegrass', 1, 1), { type: 'sell', x: 1, y: 1 }])
    expect(undo).toEqual([
      { type: 'placed', plant: 0, kind: 'lancegrass', cell: 10, midWave: false },
      { type: 'sold', kind: 'lancegrass', cell: 10, refund: 60 },
    ])
    expect(world.dew).toBe(110)
    expect(world.plants).toEqual([])
    expect(world.gridVersion).toBe(2)
    const keep = tick(world, [{ type: 'sell', x: 1, y: 1 }, place('lancegrass', 1, 1)])
    expect(keep).toEqual([
      { type: 'rejected', command: 'sell', reason: 'empty', x: 1, y: 1 },
      { type: 'placed', plant: 1, kind: 'lancegrass', cell: 10, midWave: false },
    ])
    expect(world.dew).toBe(50)
    expect(world.tick).toBe(2)
  })

  it('the real beds: Twin Burrows routes are 13 and 13 steps, Rockery 15 and 15, heading kept while it helps', () => {
    const twin = createWorld(TEST_LEVELS[1]!)
    expect(twin.entranceHeadings).toEqual([1, 1])
    // (0,1) east along row 1 to (10,1), then south; (0,7) east along row 7 to (10,7), then north.
    expect(twin.routes).toEqual([
      [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 32, 43, 54],
      [77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 76, 65, 54],
    ])
    expect(twin.dew).toBe(180)
    expect(twin.charges).toEqual({ spray: 2, fire: 1 })
    const rockery = createWorld(TEST_LEVELS[2]!)
    expect(rockery.entranceHeadings).toEqual([2, 2])
    // (0,0) south down column 0 to (0,9), then east; (12,0) south down column 12, then west. Apple (6,9) = 123.
    expect(rockery.routes).toEqual([
      [0, 13, 26, 39, 52, 65, 78, 91, 104, 117, 118, 119, 120, 121, 122, 123],
      [12, 25, 38, 51, 64, 77, 90, 103, 116, 129, 128, 127, 126, 125, 124, 123],
    ])
    expect(rockery.dew).toBe(225)
  })
})

// --- 3a spawn timing ---------------------------------------------------------------------------------

describe('conformance: spawn timing (3a, Calling)', () => {
  it('schedules group delay + i * spacing after the call tick, the first undelayed insect in the same step', () => {
    // 3 ants 1.2 s apart (72 ticks) at once, 2 roves 0.5 s apart (30 ticks) 2 s (120 ticks) into the wave.
    const world = createWorld(
      corridor({
        waves: [{ groups: [grp('ant', 3, 1.2, 0), grp('rove', 2, 0.5, 2)] }, { groups: [grp('ant')] }],
      }),
    )
    const log: Logged[] = []
    runTo(world, 5, log)
    const events = tick(world, [CALL], log)
    expect(world.tick).toBe(6)
    expect(world.phase).toBe('wave')
    expect(events).toEqual([
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
      { type: 'spawned', insect: 0, kind: 'ant', entrance: 0 },
    ])
    // Called on tick 5: ants on 5, 77, 149; roves on 125, 155.
    expect(world.pending.map((p) => [p.tick, p.insect])).toEqual([
      [77, 'ant'],
      [125, 'rove'],
      [149, 'ant'],
      [155, 'rove'],
    ])
    expect(world.waveRemaining[0]).toBe(5)
    expect(world.spawningDone).toBe(false)

    runTo(world, 155, log)
    expect(world.spawningDone).toBe(false)
    tick(world, [], log)
    expect(world.spawningDone).toBe(true)
    expect(logged(log, 'spawned').map((l) => [l.tick, l.event.insect, l.event.kind])).toEqual([
      [5, 0, 'ant'],
      [77, 1, 'ant'],
      [125, 2, 'rove'],
      [149, 3, 'ant'],
      [155, 4, 'rove'],
    ])
    expect(world.pending).toEqual([])
  })

  it('a spawned insect sits on the entrance with from = entrance, has taken its first step choice and moved once', () => {
    const world = createWorld(corridor())
    tick(world, [CALL])
    const ant = insect(world, 0)
    expect(ant.kind).toBe('ant')
    expect(ant.hp).toBe(27)
    expect(ant.maxHp).toBe(27)
    expect(ant.from).toBe(10) // (0,1)
    expect(ant.to).toBe(11) // (1,1)
    expect(ant.heading).toBe(1)
    expect(ant.cell).toBe(10)
    expect(ant.wave).toBe(0)
    expect(ant.entrance).toBe(0)
    // a then c in the same tick: one move of 1.2 / 60 = 0.02.
    expect(ant.progress).toBeCloseTo(0.02, 12)
    expect(ant.x).toBeCloseTo(0.52, 12)
    expect(ant.y).toBe(1.5)
    expect(ant.slow).toBe(1)
    expect(ant.lane).toBeGreaterThanOrEqual(-1)
    expect(ant.lane).toBeLessThanOrEqual(1)
  })

  it("the cell holding an insect's centre is `from` below half a step and `to` after it", () => {
    const world = createWorld(corridor())
    tick(world, [CALL])
    runTo(world, 20) // 20 moves: progress 0.40
    expect(insect(world, 0).cell).toBe(10)
    expect(insect(world, 0).x).toBeCloseTo(0.9, 9)
    runTo(world, 30) // 30 moves: progress 0.60
    expect(insect(world, 0).cell).toBe(11)
    expect(insect(world, 0).from).toBe(10)
    runTo(world, 60) // 60 moves: 1.2 cells, on the second step
    expect(insect(world, 0).from).toBe(11)
    expect(insect(world, 0).to).toBe(12)
    expect(insect(world, 0).progress).toBeCloseTo(0.2, 9)
    expect(insect(world, 0).walked).toBeCloseTo(1.2, 9)
  })

  it('First Furrow wave 1 for real: six ants 72 ticks apart, each bites after 8 steps, then calm and 12 dew', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    const log: Logged[] = []
    tick(world, [CALL], log)
    for (let i = 0; i < 2000 && world.phase === 'wave'; i++) tick(world, [], log)

    expect(logged(log, 'spawned').map((l) => l.tick)).toEqual([0, 72, 144, 216, 288, 360])
    // 8 steps at 0.02 per tick is 400 moves (one more if rounding falls short); the first move is on the spawn tick.
    const moves = movesToArrive(1.2, 8)
    expect(moves).toBeGreaterThanOrEqual(400)
    expect(moves).toBeLessThanOrEqual(401)
    const bites = logged(log, 'bite')
    expect(bites.map((l) => l.tick)).toEqual([0, 72, 144, 216, 288, 360].map((t) => t + moves - 1))
    expect(bites.map((l) => l.event.bitesLeft)).toEqual([19, 18, 17, 16, 15, 14])
    expect(bites.map((l) => l.event.bites)).toEqual([1, 1, 1, 1, 1, 1])
    expect(bites.map((l) => l.event.insect)).toEqual([0, 1, 2, 3, 4, 5])
    // Wave index 0 cleared (by leaks): 10 + 2 * 1 = 12 dew, 40 into the jar.
    expect(logged(log, 'waveCleared')).toEqual([
      { tick: 360 + moves - 1, event: { type: 'waveCleared', wave: 0, bonus: 12, jar: 40 } },
    ])
    expect(logged(log, 'died')).toEqual([])
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(1)
    expect(world.tick).toBe(360 + moves)
    expect(world.dew).toBe(122)
    expect(world.bites).toBe(14)
    expect(world.jar).toBe(40)
    expect(world.stats.leaks).toBe(6)
    expect(world.stats.kills).toBe(0)
    expect(world.waveRemaining[0]).toBe(0)
  })

  // Was a finding: spacing went through secondsToTicks, which never gives less than one tick, so the
  // three came on consecutive ticks.
  it('a group with spacing 0 spawns together (delay + i * 0 after the call tick)', () => {
    // validateLevel accepts spacing 0, and "group delay + i * spacing" puts all three on the call tick.
    const world = createWorld(
      corridor({ waves: [{ groups: [grp('ant', 3, 0, 0)] }, { groups: [grp('ant')] }] }),
    )
    const events = tick(world, [CALL])
    expect(ofType(events, 'spawned').map((e) => e.insect)).toEqual([0, 1, 2])
    expect(world.insects.length).toBe(3)
    expect(world.pending).toEqual([])
    expect(world.spawningDone).toBe(true)
  })
})

// --- 3b, 3c slows and movement -------------------------------------------------------------------------

describe('conformance: slows before movement (3b, 3c)', () => {
  it('an insect spawning inside a rooted aura makes its very first move at half speed', () => {
    // Gumweed (0,0): centre (0.5, 0.5). The entrance centre (0.5, 1.5) is 1 cell away, inside 1.5.
    const world = createWorld(corridor())
    tick(world, [place('gumweed', 0, 0), CALL])
    expect(insect(world, 0).slow).toBe(0.5)
    expect(insect(world, 0).progress).toBeCloseTo(0.01, 12)
  })

  it('slow is decided from the position before the move, and ends on the first tick outside the aura', () => {
    // On row 1 (dy = 1) the aura of gumweed (0,0) reaches x <= 0.5 + sqrt(1.25) = 1.618.
    // Position before move n is 0.5 + 0.01 * (n - 1) while slowed: moves 1..112 are slowed (1.61 before
    // move 112), move 113 starts from 1.62 and is at full speed.
    const world = createWorld(corridor())
    tick(world, [place('gumweed', 0, 0), CALL])
    runTo(world, 112)
    expect(insect(world, 0).slow).toBe(0.5)
    expect(insect(world, 0).x).toBeCloseTo(1.62, 9)
    tick(world)
    expect(insect(world, 0).slow).toBe(1)
    expect(insect(world, 0).x).toBeCloseTo(1.64, 9)
  })

  it('walking into an aura: the move that enters is still at full speed', () => {
    // Gumweed (5,0): on row 1 the aura is 4.382 <= x <= 6.618. Before move 195 the ant is at 4.38 (outside),
    // before move 196 at 4.40 (inside).
    const world = createWorld(corridor())
    tick(world, [place('gumweed', 5, 0), CALL])
    runTo(world, 195)
    expect(insect(world, 0).slow).toBe(1)
    expect(insect(world, 0).x).toBeCloseTo(4.4, 9)
    tick(world)
    expect(insect(world, 0).slow).toBe(0.5)
    expect(insect(world, 0).x).toBeCloseTo(4.41, 9)
  })

  it('slows never stack: two auras over one insect still give factor 0.5', () => {
    const world = createWorld(corridor())
    tick(world, [place('gumweed', 5, 0), place('gumweed', 5, 2), CALL])
    runTo(world, 196)
    expect(insect(world, 0).slow).toBe(0.5)
    expect(insect(world, 0).x).toBeCloseTo(4.41, 9)
    tick(world)
    expect(insect(world, 0).x).toBeCloseTo(4.42, 9)
  })

  it('a gumweed planted mid-wave blocks at once but does not slow while it roots (120 ticks)', () => {
    // Gumweed (2,0): aura 1.382 <= x <= 3.618 on row 1. Planted on tick 0 after the call, it roots through
    // ticks 0..119. The ant is at 2.88 before move 120 (tick 119) and 2.90 before move 121 (tick 120).
    const world = createWorld(corridor())
    const events = tick(world, [CALL, place('gumweed', 2, 0)])
    expect(ofType(events, 'placed')).toEqual([
      { type: 'placed', plant: 0, kind: 'gumweed', cell: 2, midWave: true },
    ])
    expect(world.plants[0]!.rootingTotal).toBe(120)
    expect(world.walkable[2]).toBe(0)
    runTo(world, 120)
    expect(insect(world, 0).slow).toBe(1)
    expect(insect(world, 0).x).toBeCloseTo(2.9, 9)
    expect(world.plants[0]!.rooting).toBe(0)
    tick(world)
    expect(insect(world, 0).slow).toBe(0.5)
    expect(insect(world, 0).x).toBeCloseTo(2.91, 9)
  })
})

// --- 3e zones ----------------------------------------------------------------------------------------

describe('conformance: zones (3e)', () => {
  it('spray: damage starts on the tick the centre is inside after moving, 0.25 per tick, kills an ant in 108 ticks', () => {
    // Spray on (4,1): centre (4.5, 1.5), radius 1.75, so 2.75 <= x <= 6.25 on row 1.
    // Ant x after n moves = 0.5 + 0.02 n: 2.74 after 112 (outside), 2.76 after 113 (inside).
    // 27 hp / 0.25 = 108 ticks in the cloud: moves 113..220, so it dies in the step of tick 219.
    const world = createWorld(corridor())
    const log: Logged[] = []
    const first = tick(world, [CALL, { type: 'bonus', bonus: 'spray', x: 4, y: 1 }], log)
    expect(ofType(first, 'bonusUsed')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'spray',
        zone: 0,
        x: 4.5,
        y: 1.5,
        radius: 1.75,
        cells: [],
        plants: [],
        cured: [],
      },
    ])
    expect(world.charges.spray).toBe(1)
    expect(world.zones.length).toBe(1)
    expect(world.zones[0]!.duration).toBe(360)
    expect(world.zones[0]!.radius).toBe(1.75)
    expect(world.stats.bonusesUsed).toBe(1)

    runTo(world, 112, log)
    expect(insect(world, 0).hp).toBe(27)
    expect(insect(world, 0).inSpray).toBe(false)
    tick(world, [], log)
    expect(insect(world, 0).hp).toBe(26.75)
    expect(insect(world, 0).inSpray).toBe(true)
    runTo(world, 219, log)
    expect(insect(world, 0).hp).toBe(0.25)
    const last = tick(world, [], log)
    expect(ofType(last, 'died')).toHaveLength(1)
    const died = ofType(last, 'died')[0]!
    expect(died.insect).toBe(0)
    expect(died.source).toBe('spray')
    expect(died.bounty).toBe(2)
    expect(died.x).toBeCloseTo(4.9, 9)
    expect(logged(log, 'hit')).toEqual([])
    // Bounty 2 and wave 1 clear bonus 12; back in calm the cloud (140 ticks left) is removed.
    expect(world.dew).toBe(1014)
    expect(world.phase).toBe('calm')
    expect(world.zones).toEqual([])
    expect(world.stats.kills).toBe(1)
  })

  it('spray lasts exactly 360 ticks, the drop tick included, and ignores armour', () => {
    // Eight shields 60 ticks apart; shield k spawns on tick 60k and is at x = 0.5 + (t + 1 - 60k) / 75 after
    // the step of tick t. Spray on (4,1) dropped on tick 240 is active on ticks 240..599.
    const world = createWorld(
      corridor({ waves: [{ groups: [grp('shield', 8, 1, 0)] }, { groups: [grp('ant')] }] }),
    )
    play(world, { 0: [CALL] }, 240)
    for (let t = 240; t <= 599; t++) {
      tick(world, t === 240 ? [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }] : [])
      expect(world.insects.some((i) => i.inSpray)).toBe(true)
      expect(world.zones.length).toBe(t === 599 ? 0 : 1)
    }
    // Shield 1 (spawned on 60): inside from the drop (x = 2.913 on tick 240) until its 431st move on tick
    // 490 (x = 6.247): 251 ticks * 0.25 = 62.75.
    expect(insect(world, 1).hp).toBe(57.25)
    // Shield 4 (spawned on 240): inside from its 169th move (tick 408, x = 2.753) to the end on tick 599:
    // 192 ticks * 0.25 = 48.
    expect(insect(world, 4).hp).toBe(72)
    const before = world.insects.map((i) => i.hp)
    tick(world)
    expect(world.insects.some((i) => i.inSpray)).toBe(false)
    expect(world.insects.map((i) => i.hp)).toEqual(before)
  })

  it('the shared bonus cooldown is 120 ticks; clouds do not stack; cloud and fire do', () => {
    const level = corridor({ waves: [{ groups: [grp('shield', 8, 1, 0)] }, { groups: [grp('ant')] }] })
    // Two sprays over the same cell.
    const a = createWorld(level)
    play(a, { 0: [CALL], 240: [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }] }, 359)
    expect(checkBonus(a, 'spray', 4, 1).reason).toBe('cooldown')
    expect(tick(a, [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }])).toContainEqual({
      type: 'rejected',
      command: 'bonus',
      reason: 'cooldown',
      x: 4,
      y: 1,
    })
    expect(a.charges.spray).toBe(1)
    // Tick 360 = 240 + 120: allowed again.
    expect(checkBonus(a, 'spray', 4, 1).ok).toBe(true)
    tick(a, [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }])
    expect(a.charges.spray).toBe(0)
    expect(a.zones.length).toBe(2)
    runTo(a, 400)
    // Shield 1 is at x = 5.05 on tick 400, under both clouds: still 0.25 per tick.
    const hpA = insect(a, 1).hp
    tick(a)
    expect(hpA - insect(a, 1).hp).toBe(0.25)

    // Spray, then fire on (4,1). Fire cells, breadth first N E S W from cell 14:
    // 14, then 4 15 24 13, then (from 4) 5 3, then (from 15) 16 25.
    const b = createWorld(level)
    play(b, { 0: [CALL], 240: [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }] }, 360)
    const events = tick(b, [{ type: 'bonus', bonus: 'fire', x: 4, y: 1 }])
    expect(ofType(events, 'bonusUsed')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'fire',
        zone: 1,
        x: 4.5,
        y: 1.5,
        radius: 0,
        cells: [14, 4, 15, 24, 13, 5, 3, 16, 25],
        plants: [],
        cured: [],
      },
    ])
    runTo(b, 400)
    // Shield 1 at x = 5.05: cell (5,1) burns (0.5) and the cloud covers it (0.25).
    const hpB = insect(b, 1).hp
    tick(b)
    expect(hpB - insect(b, 1).hp).toBe(0.75)
    expect(insect(b, 1).inSpray).toBe(true)
    expect(insect(b, 1).inFire).toBe(true)
  })

  it('fire: 0.5 per tick in a burning cell, then ablaze for exactly 120 ticks at 1/6 per tick', () => {
    // One shield, x = 0.5 + n / 75 after n moves. Fire on (3,1) on tick 380 burns, in row 1, cells (2,1)..(5,1).
    // The shield's centre is in (5,1) on tick 380 (x = 5.58) and leaves it on its 413th move (tick 412).
    const world = createWorld(corridor({ waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }] }))
    play(world, { 0: [CALL] }, 380)
    const events = tick(world, [{ type: 'bonus', bonus: 'fire', x: 3, y: 1 }])
    // Breadth first from 13: N 3, E 14, S 23, W 12; from 3: E 4, W 2; from 14: E 15, S 24.
    expect(ofType(events, 'bonusUsed')[0]!.cells).toEqual([13, 3, 14, 23, 12, 4, 2, 15, 24])
    expect(world.zones[0]!.cells).toEqual([13, 3, 14, 23, 12, 4, 2, 15, 24])
    expect(world.zones[0]!.duration).toBe(240)
    expect(world.zones[0]!.radius).toBe(0)
    expect(world.charges.fire).toBe(0)
    expect(insect(world, 0).hp).toBe(119.5)
    expect(insect(world, 0).inFire).toBe(true)
    expect(insect(world, 0).ablaze).toBe(120)
    // Burning on ticks 380..411: 32 ticks * 0.5 = 16.
    runTo(world, 412)
    expect(insect(world, 0).hp).toBe(104)
    expect(insect(world, 0).ablaze).toBe(120)
    expect(insect(world, 0).cell).toBe(15)
    tick(world) // tick 412: centre now in (6,1), not burning
    expect(insect(world, 0).cell).toBe(16)
    expect(insect(world, 0).hp).toBeCloseTo(104 - 1 / 6, 9)
    expect(insect(world, 0).ablaze).toBe(119)
    // Ablaze ticks 412..531: 120 ticks * 1/6 = 20.
    runTo(world, 532)
    expect(insect(world, 0).ablaze).toBe(0)
    expect(insect(world, 0).hp).toBeCloseTo(84, 6)
    const hp = insect(world, 0).hp
    tick(world)
    expect(insect(world, 0).hp).toBe(hp)
    expect(insect(world, 0).inFire).toBe(false)
  })

  it('two fires over one cell do not stack', () => {
    const level = corridor({
      bonuses: [{ id: 'fire', charges: 2 }],
      waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }],
    })
    const world = createWorld(level)
    const fire: Command = { type: 'bonus', bonus: 'fire', x: 3, y: 1 }
    // Fires on ticks 150 and 270 burn the same cells until 389 and 509. On tick 300 the shield (301 moves,
    // x = 4.51) stands in (4,1) under both.
    play(world, { 0: [CALL], 150: [fire], 270: [fire] }, 300)
    expect(world.zones.length).toBe(2)
    expect(world.charges.fire).toBe(0)
    const hp = insect(world, 0).hp
    tick(world)
    expect(hp - insect(world, 0).hp).toBe(0.5)
  })

  it('a death in the flames, and a death while ablaze after leaving them, both have source "fire"', () => {
    // Fire on the entrance (0,1) = 10 from the call tick. Breadth first: 10; 0 11 20; 1 (from 0); 12 21
    // (from 11); 2 (from 1); 13 (from 12).
    const inFlames = createWorld(corridor({ waves: [{ groups: [grp('aphid')] }, { groups: [grp('ant')] }] }))
    const logA: Logged[] = []
    const first = tick(inFlames, [CALL, { type: 'bonus', bonus: 'fire', x: 0, y: 1 }], logA)
    expect(ofType(first, 'bonusUsed')[0]!.cells).toEqual([10, 0, 11, 20, 1, 12, 21, 2, 13])
    runTo(inFlames, 30, logA)
    // Aphid: 8 hp / 0.5 = 16 ticks, ticks 0..15.
    expect(logged(logA, 'died').map((l) => [l.tick, l.event.source, l.event.bounty])).toEqual([
      [15, 'fire', 1],
    ])

    // A rove (18 hp, 2.6 / 60 cells per tick). Row 1 burns up to x < 4. Fire dropped on tick 60 (61 moves,
    // x = 3.14); the rove's centre leaves (3,1) on its 81st move (x = 4.01), tick 80: 20 burning ticks
    // leave 8 hp. Ablaze at 1/6 per tick that is 48 more ticks (49 if rounding falls short): tick 127 or 128.
    const ablaze = createWorld(corridor({ waves: [{ groups: [grp('rove')] }, { groups: [grp('ant')] }] }))
    const logB: Logged[] = []
    play(ablaze, { 0: [CALL], 60: [{ type: 'bonus', bonus: 'fire', x: 0, y: 1 }] }, 80, logB)
    expect(insect(ablaze, 0).hp).toBe(8)
    expect(insect(ablaze, 0).cell).toBe(13)
    tick(ablaze, [], logB)
    expect(insect(ablaze, 0).cell).toBe(14)
    expect(insect(ablaze, 0).hp).toBeCloseTo(8 - 1 / 6, 9)
    runTo(ablaze, 140, logB)
    const died = logged(logB, 'died')
    expect(died).toHaveLength(1)
    expect(died[0]!.event.source).toBe('fire')
    expect(died[0]!.tick).toBeGreaterThanOrEqual(127)
    expect(died[0]!.tick).toBeLessThanOrEqual(128)
  })

  it('fire lasts exactly 240 ticks, the drop tick included', () => {
    // Shields 60 ticks apart, fire on (3,1) on tick 380: active on ticks 380..619.
    // Shield 5 (spawned on 300) enters cell (2,1) on its 113th move (tick 412) and is in (4,1) on tick 619.
    const world = createWorld(
      corridor({ waves: [{ groups: [grp('shield', 8, 1, 0)] }, { groups: [grp('ant')] }] }),
    )
    play(world, { 0: [CALL], 380: [{ type: 'bonus', bonus: 'fire', x: 3, y: 1 }] }, 619)
    expect(world.zones.length).toBe(1)
    expect(world.zones[0]!.ttl).toBe(1)
    let hp = insect(world, 5).hp
    tick(world) // tick 619, the 240th
    expect(hp - insect(world, 5).hp).toBe(0.5)
    expect(world.zones).toEqual([])
    hp = insect(world, 5).hp
    tick(world) // tick 620: no fire left, only ablaze
    expect(hp - insect(world, 5).hp).toBeCloseTo(1 / 6, 9)
  })
})

// --- 3g plants -----------------------------------------------------------------------------------------

describe('conformance: plant attacks (3g)', () => {
  it('a lancegrass planted in calm is ready at once and kills an ant (27 hp) in exactly 3 hits, 60 ticks apart', () => {
    // Lancegrass (7,0): west arm (6,0) (5,0) (4,0) (3,0). The ant spawns on (3,0), 4 cells away.
    // After 61 moves it is at x = 4.72, cell (4,0); after 121 moves at x = 5.92, cell (5,0).
    const world = createWorld(ell())
    const log: Logged[] = []
    tick(world, [place('lancegrass', 7, 0), CALL], log)
    runTo(world, 125, log)
    expect(logged(log, 'attack')).toEqual([
      {
        tick: 0,
        event: {
          type: 'attack',
          plant: 0,
          kind: 'lancegrass',
          tier: 1,
          cell: 7,
          arm: 3,
          reach: 4,
          targets: [0],
          // A line strikes from the plant's centre and fires no shot.
          x: 7.5,
          y: 0.5,
          shot: -1,
          travel: 0,
        },
      },
      {
        tick: 60,
        event: {
          type: 'attack',
          plant: 0,
          kind: 'lancegrass',
          tier: 1,
          cell: 7,
          arm: 3,
          reach: 3,
          targets: [0],
          x: 7.5,
          y: 0.5,
          shot: -1,
          travel: 0,
        },
      },
      {
        tick: 120,
        event: {
          type: 'attack',
          plant: 0,
          kind: 'lancegrass',
          tier: 1,
          cell: 7,
          arm: 3,
          reach: 2,
          targets: [0],
          x: 7.5,
          y: 0.5,
          shot: -1,
          travel: 0,
        },
      },
    ])
    const hits = logged(log, 'hit')
    expect(hits.map((l) => [l.tick, l.event.insect, l.event.damage, l.event.blocked])).toEqual([
      [0, 0, 10, 0],
      [60, 0, 10, 0],
      [120, 0, 10, 0],
    ])
    expect(hits[1]!.event.x).toBeCloseTo(4.72, 9)
    expect(hits[1]!.event.y).toBe(0.5)
    const died = logged(log, 'died')
    expect(died).toHaveLength(1)
    expect(died[0]!.tick).toBe(120)
    expect(died[0]!.event.source).toBe('plant')
    expect(died[0]!.event.bounty).toBe(2)
    // 1000 - 60 + 2 (bounty) + 12 (wave 1 cleared).
    expect(world.dew).toBe(954)
    expect(world.phase).toBe('calm')
    expect(world.plants[0]!.lastAttackTick).toBe(120)
    expect(world.plants[0]!.lastArm).toBe(3)
    expect(world.plants[0]!.cooldown).toBe(0)
  })

  it('a shield bug takes max(1, 10 - 6) = 4 per lancegrass hit, 6 blocked', () => {
    // The shield stays in the west arm for 3.5 cells = 262 moves: hits on ticks 0, 60, 120, 180, 240.
    // On tick 240 (241 moves, 3.213 cells) its centre is still in (6,0); on tick 300 it is in (6,1).
    const world = createWorld(ell({ waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }] }))
    const log: Logged[] = []
    tick(world, [place('lancegrass', 7, 0), CALL], log)
    runTo(world, 330, log)
    expect(logged(log, 'hit').map((l) => [l.tick, l.event.damage, l.event.blocked])).toEqual([
      [0, 4, 6],
      [60, 4, 6],
      [120, 4, 6],
      [180, 4, 6],
      [240, 4, 6],
    ])
    // Cells holding its centre on those ticks: (3,0) (4,0) (5,0) (5,0) (6,0).
    expect(logged(log, 'attack').map((l) => l.event.reach)).toEqual([4, 3, 2, 2, 1])
    // 120 - 5 * 4.
    expect(insect(world, 0).hp).toBe(100)
  })

  it('a coilvine deals max(1, 28 - 6) = 22 to a shield bug every 84 ticks: five lashes leave it on 10 hp', () => {
    // Coilvine (5,1): its ring holds (4,0) (5,0) (6,0) (6,1) (6,2) of the route.
    // The shield's centre enters (4,0) on its 38th move (x = 4.0067), tick 37. Then 121, 205, 289, 373.
    // On tick 373 (374 moves, 4.987 cells) it is in (6,2), still in the ring: 120 - 5 * 22 = 10. The
    // sixth lash would be due on tick 457, but by then the shield has left the ring and reached the
    // apple (6 cells = 450 moves): one Coilvine alone does not stop a Shield Bug.
    const world = createWorld(ell({ waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }] }))
    const log: Logged[] = []
    tick(world, [place('coilvine', 5, 1), CALL], log)
    runTo(world, 380, log)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.arm, l.event.reach, l.event.targets])).toEqual([
      [37, -1, 0, [0]],
      [121, -1, 0, [0]],
      [205, -1, 0, [0]],
      [289, -1, 0, [0]],
      [373, -1, 0, [0]],
    ])
    expect(logged(log, 'hit').map((l) => [l.event.damage, l.event.blocked])).toEqual([
      [22, 6],
      [22, 6],
      [22, 6],
      [22, 6],
      [22, 6],
    ])
    expect(logged(log, 'died')).toEqual([])
    expect(insect(world, 0).hp).toBe(10)
    // 1000 - 75, and nothing earned.
    expect(world.dew).toBe(925)
  })

  it('the cooldown runs down whether or not there is a target: 60 ticks after a thrust the plant is ready', () => {
    // Aphids 30 ticks apart: the first dies on tick 0. The second spawns on tick 30 inside the arm but the
    // lancegrass may only thrust again on tick 60 (31 moves, 0.775 cells: centre in (4,0), 3 cells away).
    const near = createWorld(
      ell({ waves: [{ groups: [grp('aphid', 2, 0.5, 0)] }, { groups: [grp('ant')] }] }),
    )
    const logA: Logged[] = []
    tick(near, [place('lancegrass', 7, 0), CALL], logA)
    runTo(near, 70, logA)
    expect(logged(logA, 'attack').map((l) => [l.tick, l.event.targets, l.event.reach])).toEqual([
      [0, [0], 4],
      [60, [1], 3],
    ])
    // Aphids 100 ticks apart: the cooldown ran out on an empty field, so the second dies as it spawns.
    const far = createWorld(
      ell({ waves: [{ groups: [grp('aphid', 2, 100 / 60, 0)] }, { groups: [grp('ant')] }] }),
    )
    const logB: Logged[] = []
    tick(far, [place('lancegrass', 7, 0), CALL], logB)
    runTo(far, 110, logB)
    expect(logged(logB, 'attack').map((l) => [l.tick, l.event.targets])).toEqual([
      [0, [0]],
      [100, [1]],
    ])
    expect(logged(logB, 'died').map((l) => l.tick)).toEqual([0, 100])
  })

  it('zones are applied before plants: the killing blow of an ant at 10.25 hp is the plant, not the spray', () => {
    // Lancegrass hit on tick 0 (27 -> 17). Spray on (4,0) from tick 33: 27 ticks (33..59) leave 10.25.
    // Tick 60: spray first (10.00), then the lancegrass is ready again and deals 10: dead, by the plant.
    // (Plant first would leave 0.25 and the spray would get the kill.)
    const world = createWorld(ell())
    const log: Logged[] = []
    play(
      world,
      { 0: [place('lancegrass', 7, 0), CALL], 33: [{ type: 'bonus', bonus: 'spray', x: 4, y: 0 }] },
      60,
      log,
    )
    expect(insect(world, 0).hp).toBe(10.25)
    const events = tick(world, [], log)
    expect(types(events)).toEqual(['attack', 'hit', 'died', 'waveCleared'])
    expect(ofType(events, 'died')[0]!.source).toBe('plant')
    expect(logged(log, 'attack').map((l) => l.tick)).toEqual([0, 60])
  })

  it('an insect the spray killed earlier in the same tick is not a target: the plant keeps its thrust (decision)', () => {
    // B = lancegrass (3,1), id 0, north arm (3,0); A = lancegrass (7,0), id 1, west arm. Tick 0: both hit
    // the ant on (3,0): 27 -> 7. Spray on (4,0) from tick 33: ticks 33..59 are 27 ticks, 0.25 hp left.
    // Tick 60: the spray takes the last 0.25 in step e. A is ready again and the ant (x = 4.72) is in its
    // arm, but it is already dead: no attack, the kill is the spray's, A stays ready.
    const world = createWorld(ell())
    const log: Logged[] = []
    play(
      world,
      {
        0: [place('lancegrass', 3, 1), place('lancegrass', 7, 0), CALL],
        33: [{ type: 'bonus', bonus: 'spray', x: 4, y: 0 }],
      },
      60,
      log,
    )
    expect(insect(world, 0).hp).toBe(0.25)
    expect(world.plants[1]!.cooldown).toBe(1)
    const events = tick(world, [], log)
    expect(types(events)).toEqual(['died', 'waveCleared'])
    expect(ofType(events, 'died')[0]!.source).toBe('spray')
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.plant])).toEqual([
      [0, 0],
      [0, 1],
    ])
    expect(world.plants[1]!.lastAttackTick).toBe(0)
  })

  it('spray alone kills an aphid (8 hp) on its 32nd tick in the cloud, with source "spray"', () => {
    // Aphid (8 hp) in spray from its spawn tick: dead on the 32nd tick (tick 31) by the spray.
    // A lancegrass planted on tick 0 mid-wave is still rooting then, so the spray gets there first.
    const world = createWorld(ell({ waves: [{ groups: [grp('aphid')] }, { groups: [grp('ant')] }] }))
    const log: Logged[] = []
    play(
      world,
      { 0: [CALL, { type: 'bonus', bonus: 'spray', x: 4, y: 0 }, place('lancegrass', 7, 0)] },
      40,
      log,
    )
    expect(logged(log, 'died').map((l) => [l.tick, l.event.source, l.event.bounty])).toEqual([
      [31, 'spray', 1],
    ])
    expect(logged(log, 'attack')).toEqual([])
    expect(world.plants[0]!.lastAttackTick).toBe(-1)
  })

  it('plants act in id order (not cell order) and a later plant sees the reduced hp', () => {
    // B = lancegrass (3,1) = cell 11 is planted first: id 0, north arm (3,0). A = lancegrass (7,0) = cell 7:
    // id 1, west arm holds the entrance (3,0). Tick 0: B hits (17), then A hits (7).
    // Tick 60: the ant is in (4,0), only A reaches: dead.
    const world = createWorld(ell())
    const log: Logged[] = []
    tick(world, [place('lancegrass', 3, 1), place('lancegrass', 7, 0), CALL], log)
    expect(world.plants.map((p) => [p.id, p.cell])).toEqual([
      [0, 11],
      [1, 7],
    ])
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.plant, l.event.arm, l.event.reach])).toEqual([
      [0, 0, 0, 1],
      [0, 1, 3, 4],
    ])
    expect(types(log.map((l) => l.event)).filter((t) => t === 'attack' || t === 'hit')).toEqual([
      'attack',
      'hit',
      'attack',
      'hit',
    ])
    expect(insect(world, 0).hp).toBe(7)
    runTo(world, 70, log)
    expect(logged(log, 'died').map((l) => l.tick)).toEqual([60])
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.plant])).toEqual([
      [0, 0],
      [0, 1],
      [60, 1],
    ])
  })

  it('a plant with no live target left does not attack and stays ready (decision)', () => {
    // Same two plants, an aphid (8 hp): A kills it on tick 0, so B has nothing to hit.
    const world = createWorld(
      ell({ waves: [{ groups: [grp('aphid')] }, { groups: [grp('aphid', 1, 1, 0)] }] }),
    )
    const events = tick(world, [place('lancegrass', 7, 0), place('lancegrass', 3, 1), CALL])
    expect(ofType(events, 'attack').map((e) => e.plant)).toEqual([0])
    expect(ofType(events, 'hit')).toHaveLength(1)
    expect(ofType(events, 'died').map((e) => [e.insect, e.bounty])).toEqual([[0, 1]])
    expect(world.plants[1]!.lastAttackTick).toBe(-1)
    expect(world.plants[1]!.cooldown).toBe(0)
  })

  it('line attack: the arm with the most insects wins, ties go N, E, S, W, targets nearest the plant first', () => {
    // Lancegrass (3,2) between two mirrored entrances. West arm (2,2) (1,2) (0,2), east arm (4,2) (5,2) (6,2).
    // Tick 0: ant 0 on (0,2) and ant 1 on (6,2): one each, so east (1) beats west (3) and ant 1 is hit,
    // although ant 0 has the lower id. Tick 12: ant 2 spawns on (0,2).
    // Tick 60: west holds ant 0 (x = 1.72) and ant 2 (x = 1.48), east holds ant 1: west wins, nearest first.
    const world = createWorld(
      duo(3, {
        waves: [{ groups: [grp('ant', 2, 0.2, 0, 0), grp('ant', 1, 1, 0, 1)] }, { groups: [grp('ant')] }],
      }),
    )
    const log: Logged[] = []
    tick(world, [place('lancegrass', 3, 2), CALL], log)
    expect(logged(log, 'spawned').map((l) => [l.event.insect, l.event.entrance])).toEqual([
      [0, 0],
      [1, 1],
    ])
    runTo(world, 61, log)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.arm, l.event.reach, l.event.targets])).toEqual([
      [0, 1, 3, [1]],
      [60, 3, 2, [0, 2]],
    ])
    expect(insect(world, 0).hp).toBe(17)
    expect(insect(world, 1).hp).toBe(17)
    expect(insect(world, 2).hp).toBe(17)
  })

  it('line attack: at most maxTargets = 3, the three nearest the plant; a rooting plant waits', () => {
    // Five aphids 12 ticks apart, lancegrass (7,0) planted mid-wave on tick 0: rooting runs down on ticks
    // 0..119, so its first thrust is on tick 119 (step g: run down, then attack).
    // Aphid k has moved 0.025 * (120 - 12k) cells by then: 3.0, 2.7, 2.4, 2.1, 1.8, all in the west arm.
    // Nearest the plant: ids 0, 1, 2; the furthest of those is in (5,0), 2 cells away.
    const world = createWorld(
      ell({ waves: [{ groups: [grp('aphid', 5, 0.2, 0)] }, { groups: [grp('ant')] }] }),
    )
    const log: Logged[] = []
    tick(world, [CALL, place('lancegrass', 7, 0)], log)
    expect(world.plants[0]!.rootingTotal).toBe(120)
    expect(world.plants[0]!.rooting).toBe(119)
    runTo(world, 119, log)
    expect(logged(log, 'attack')).toEqual([])
    const events = tick(world, [], log)
    expect(ofType(events, 'attack')).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'lancegrass',
        tier: 1,
        cell: 7,
        arm: 3,
        reach: 2,
        targets: [0, 1, 2],
        x: 7.5,
        y: 0.5,
        shot: -1,
        travel: 0,
      },
    ])
    expect(ofType(events, 'hit').map((e) => [e.insect, e.damage, e.blocked])).toEqual([
      [0, 10, 0],
      [1, 10, 0],
      [2, 10, 0],
    ])
    // Deaths in insect id order, 1 dew each.
    expect(ofType(events, 'died').map((e) => [e.insect, e.bounty])).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ])
    expect(world.dew).toBe(1000 - 60 + 3)
    expect(world.insects.map((i) => i.id)).toEqual([3, 4])
    // Next thrust 60 ticks later: aphid 3 (3.6 cells) has turned into (6,1), aphid 4 (3.3 cells) is in (6,0).
    runTo(world, 180, log)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.targets, l.event.reach])).toEqual([
      [119, [0, 1, 2], 2],
      [179, [4], 1],
    ])
  })

  it('ring attack: the toughest species first, even when a weaker one is nearer the apple and has the lower id', () => {
    // Ant (id 0) and shield (id 1) spawn together; coilvine (5,1) planted mid-wave is ready on tick 119.
    // Then the ant has walked 2.4 cells (cell (5,0)), the shield 1.6 (cell (5,0)): both in the ring.
    const world = createWorld(
      ell({ waves: [{ groups: [grp('ant'), grp('shield')] }, { groups: [grp('ant')] }] }),
    )
    const log: Logged[] = []
    play(world, { 0: [CALL, place('coilvine', 5, 1)] }, 120, log)
    expect(logged(log, 'spawned').map((l) => [l.event.insect, l.event.kind])).toEqual([
      [0, 'ant'],
      [1, 'shield'],
    ])
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.arm, l.event.reach, l.event.targets])).toEqual([
      [119, -1, 0, [1]],
    ])
    expect(insect(world, 1).hp).toBe(98)
    expect(insect(world, 0).hp).toBe(27)
  })

  it('ring attack: among one species the insect nearest the apple, not the lower id', () => {
    // Apple (4,0), coilvine (3,2) ready on tick 119. Shield 0 is in (2,2) with 4.4 cells to walk, shield 1 in
    // (4,2) with 2.4.
    const world = createWorld(
      duo(4, {
        waves: [{ groups: [grp('shield', 1, 1, 0, 0), grp('shield', 1, 1, 0, 1)] }, { groups: [grp('ant')] }],
      }),
    )
    const log: Logged[] = []
    play(world, { 0: [CALL, place('coilvine', 3, 2)] }, 120, log)
    expect(insect(world, 0).cell).toBe(16)
    expect(insect(world, 1).cell).toBe(18)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.targets])).toEqual([[119, [1]]])
    expect(insect(world, 1).hp).toBe(98)
  })

  it('ring attack: a perfect tie goes to the lower insect id (decision)', () => {
    // Apple (3,0): both shields are mirror images, 3.4 cells from the apple.
    const world = createWorld(
      duo(3, {
        waves: [{ groups: [grp('shield', 1, 1, 0, 0), grp('shield', 1, 1, 0, 1)] }, { groups: [grp('ant')] }],
      }),
    )
    const log: Logged[] = []
    play(world, { 0: [CALL, place('coilvine', 3, 2)] }, 120, log)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.targets])).toEqual([[119, [0]]])
  })

  it('a line arm passes over water but stops before a rock or a plant', () => {
    const waves = [{ groups: [grp('ant')] }, { groups: [grp('ant')] }]
    const base = { entrances: [{ x: 4, y: 0 }], apple: { x: 5, y: 1 }, waves }
    // Water on (1,0) (2,0): the east arm of lancegrass (0,0) still reaches the entrance (4,0), 4 cells away.
    const wet = createWorld(lab(['.~~...', '......'], base))
    expect(wet.entranceHeadings).toEqual([2])
    expect(wet.routes).toEqual([[4, 10, 11]])
    expect(plantCoverage(wet, 'lancegrass', 0, 0, 1)).toEqual([1, 2, 3, 4, 6])
    const wetEvents = tick(wet, [place('lancegrass', 0, 0), CALL])
    expect(ofType(wetEvents, 'attack')).toEqual([
      {
        type: 'attack',
        plant: 0,
        kind: 'lancegrass',
        tier: 1,
        cell: 0,
        arm: 1,
        reach: 4,
        targets: [0],
        x: 0.5,
        y: 0.5,
        shot: -1,
        travel: 0,
      },
    ])
    // A rock on (1,0): the arm has no cells.
    const dry = createWorld(lab(['.#~...', '......'], base))
    expect(plantCoverage(dry, 'lancegrass', 0, 0, 1)).toEqual([6])
    const dryLog: Logged[] = []
    tick(dry, [place('lancegrass', 0, 0), CALL], dryLog)
    runTo(dry, 60, dryLog)
    expect(logged(dryLog, 'attack')).toEqual([])
    // A plant on (2,0): the arm is (1,0) only.
    const hedge = createWorld(lab(['......', '......'], base))
    const hedgeLog: Logged[] = []
    tick(hedge, [place('lancegrass', 0, 0), place('bramblet', 2, 0), CALL], hedgeLog)
    expect(plantCoverage(hedge, 'lancegrass', 0, 0, 1)).toEqual([1, 6])
    runTo(hedge, 60, hedgeLog)
    expect(logged(hedgeLog, 'attack')).toEqual([])
  })

  it('plantCoverage on the real beds: arms of 4, water passes, rock and plants stop, ring of 8, aura by radius', () => {
    const twin = createWorld(TEST_LEVELS[1]!)
    expect(twin.level.id).toBe('twin-burrows')
    // Lancegrass (4,4) on an 11-wide bed: N (4,3)..(4,0), E over the pond (5,4) (6,4) to (8,4), S, W.
    expect(plantCoverage(twin, 'lancegrass', 4, 4, 1)).toEqual([
      37, 26, 15, 4, 49, 50, 51, 52, 59, 70, 81, 92, 47, 46, 45, 44,
    ])
    expect(plantCoverage(twin, 'coilvine', 4, 4, 1)).toEqual([36, 37, 38, 47, 49, 58, 59, 60])
    expect(plantCoverage(twin, 'coilvine', 0, 0, 1)).toEqual([1, 11, 12])
    expect(plantCoverage(twin, 'bramblet', 4, 4, 1)).toEqual([])

    const furrow = createWorld(TEST_LEVELS[0]!)
    // Lancegrass (2,3): N (2,2) (2,1) (2,0); E (3,3) then the rock (4,3); S (2,4)..(2,7); W (1,3) (0,3).
    expect(plantCoverage(furrow, 'lancegrass', 2, 3, 1)).toEqual([20, 11, 2, 30, 38, 47, 56, 65, 28, 27])
    tick(furrow, [place('bramblet', 2, 5)])
    expect(plantCoverage(furrow, 'lancegrass', 2, 3, 1)).toEqual([20, 11, 2, 30, 38, 28, 27])

    const rockery = createWorld(TEST_LEVELS[2]!)
    // Gumweed radius 1.5 from (5,5): the 8 neighbours (distance 1 or 1.414); distance 2 is out.
    expect(plantCoverage(rockery, 'gumweed', 5, 5, 1)).toEqual([56, 57, 58, 69, 71, 82, 83, 84])
  })
})

// --- 3h, 3i deaths, waves, jar -------------------------------------------------------------------------

/** Corridor with a lancegrass on (0,0) whose south arm holds the entrance: an aphid dies on its spawn tick. */
function quick(waves: number, over: Partial<LevelDef> = {}): LevelDef {
  return corridor({ waves: Array.from({ length: waves }, () => ({ groups: [grp('aphid')] })), ...over })
}
const KILLER = place('lancegrass', 0, 0)

describe('conformance: deaths, wave clears and the jar (3h, 3i)', () => {
  it('a whole one-aphid wave resolves in the call step, in rule order, and pays 10 + 2 * (index + 1)', () => {
    const world = createWorld(quick(6))
    const first = tick(world, [KILLER, CALL])
    expect(first).toEqual([
      { type: 'placed', plant: 0, kind: 'lancegrass', cell: 0, midWave: false },
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
      { type: 'spawned', insect: 0, kind: 'aphid', entrance: 0 },
      {
        type: 'attack',
        plant: 0,
        kind: 'lancegrass',
        tier: 1,
        cell: 0,
        arm: 2,
        reach: 1,
        targets: [0],
        x: 0.5,
        y: 0.5,
        shot: -1,
        travel: 0,
      },
      { type: 'hit', insect: 0, plant: 0, x: 0.525, y: 1.5, damage: 10, blocked: 0, limp: false },
      { type: 'died', insect: 0, kind: 'aphid', x: 0.525, y: 1.5, bounty: 1, source: 'plant' },
      { type: 'waveCleared', wave: 0, bonus: 12, jar: 40 },
    ])
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(1)
    expect(world.tick).toBe(1)
    expect(world.dew).toBe(1000 - 60 + 1 + 12)
    expect(world.jar).toBe(40)
    expect(world.insects).toEqual([])
    expect(world.waveRemaining).toEqual([0, 0, 0, 0, 0, 0])

    // Back in calm every cooldown is 0, so the next aphid dies on the very next tick.
    const second = tick(world, [CALL])
    expect(ofType(second, 'waveCleared')).toEqual([{ type: 'waveCleared', wave: 1, bonus: 14, jar: 40 }])
    expect(ofType(second, 'spawned')).toEqual([{ type: 'spawned', insect: 1, kind: 'aphid', entrance: 0 }])
    expect(world.dew).toBe(953 + 1 + 14)
    expect(world.jar).toBe(80)

    // Third clear: 10 + 2 * 3 = 16. The jar is capped at 100, and with every bonus at its cap it stays full.
    const third = tick(world, [CALL])
    expect(ofType(third, 'waveCleared')).toEqual([{ type: 'waveCleared', wave: 2, bonus: 16, jar: 20 }])
    expect(ofType(third, 'chargeGained')).toEqual([])
    expect(world.dew).toBe(968 + 1 + 16)
    expect(world.jar).toBe(100)
    const fourth = tick(world, [CALL])
    expect(ofType(fourth, 'waveCleared')).toEqual([{ type: 'waveCleared', wave: 3, bonus: 18, jar: 0 }])
    expect(world.jar).toBe(100)
    expect(world.charges).toEqual({ spray: 2, fire: 1 })
    expect(world.dew).toBe(1004)
    expect(world.stats.kills).toBe(4)
    expect(world.stats.leaks).toBe(0)
    expect(world.stats.dewEarned).toBe(13 + 15 + 17 + 19)
    expect(world.stats.dewSpent).toBe(60)
    expect(world.dew).toBe(world.level.startDew + world.stats.dewEarned - world.stats.dewSpent)
    expect(world.wave).toBe(4)
    expect(world.tick).toBe(4)
  })

  it('a full jar becomes one charge of a bonus below its cap, then starts again from 0', () => {
    const world = createWorld(quick(12, { bonuses: [{ id: 'spray', charges: 2 }] }))
    const spray: Command = { type: 'bonus', bonus: 'spray', x: 5, y: 1 }
    tick(world, [KILLER, CALL, spray])
    expect(world.charges.spray).toBe(1)
    expect(world.jar).toBe(40)
    // The calm that followed reset the shared cooldown and removed the cloud.
    expect(world.bonusCooldown).toBe(0)
    expect(world.zones).toEqual([])
    tick(world, [CALL])
    expect(world.jar).toBe(80)
    const third = tick(world, [CALL])
    expect(third.slice(-2)).toEqual([
      { type: 'waveCleared', wave: 2, bonus: 16, jar: 20 },
      { type: 'chargeGained', bonus: 'spray' },
    ])
    expect(world.charges.spray).toBe(2)
    expect(world.jar).toBe(0)
    // 40, 80, 100: full again but no room.
    tick(world, [CALL])
    tick(world, [CALL])
    tick(world, [CALL])
    expect(world.jar).toBe(100)
    expect(world.charges.spray).toBe(2)
    // Using a charge makes room: the jar pours.
    const seventh = tick(world, [CALL, spray])
    expect(ofType(seventh, 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'spray' }])
    expect(world.charges.spray).toBe(2)
    expect(world.jar).toBe(0)
  })

  it('"a full jar becomes one charge as soon as a slot has room": it pours on the tick a bonus is used', () => {
    // Three quick waves fill the jar (40, 80, 100) with every bonus at its cap; wave 4 is a shield that
    // survives, so no wave clears on the tick the spray is used.
    const waves = [
      { groups: [grp('aphid')] },
      { groups: [grp('aphid')] },
      { groups: [grp('aphid')] },
      { groups: [grp('shield')] },
      { groups: [grp('aphid')] },
    ]
    const world = createWorld(corridor({ waves }))
    tick(world, [KILLER, CALL])
    tick(world, [CALL])
    tick(world, [CALL])
    expect(world.jar).toBe(100)
    tick(world, [CALL])
    expect(world.phase).toBe('wave')
    // The Lancegrass has hit it once on the tick it spawned: 120 - (10 - 6).
    expect(insect(world, 3).hp).toBe(116)
    const events = tick(world, [{ type: 'bonus', bonus: 'spray', x: 5, y: 1 }])
    expect(types(events)).toEqual(['bonusUsed', 'chargeGained'])
    expect(world.charges.spray).toBe(2)
    expect(world.jar).toBe(0)
    expect(world.phase).toBe('wave')
  })

  it('the jar pours into the bonus with the lowest charges / cap', () => {
    // spray cap 2, fire cap 1. Use one spray (1/2) and the fire (0/1): fire is filled first, then spray.
    const world = createWorld(quick(12))
    tick(world, [KILLER, CALL, { type: 'bonus', bonus: 'spray', x: 5, y: 1 }])
    tick(world, [CALL, { type: 'bonus', bonus: 'fire', x: 5, y: 1 }])
    expect(world.charges).toEqual({ spray: 1, fire: 0 })
    expect(world.jar).toBe(80)
    const third = tick(world, [CALL])
    expect(ofType(third, 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'fire' }])
    expect(world.charges).toEqual({ spray: 1, fire: 1 })
    expect(world.jar).toBe(0)
    tick(world, [CALL])
    tick(world, [CALL])
    const sixth = tick(world, [CALL])
    expect(ofType(sixth, 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'spray' }])
    expect(world.charges).toEqual({ spray: 2, fire: 1 })
  })

  it('jar ties go to tray order, whichever bonus that is', () => {
    const spray: Command = { type: 'bonus', bonus: 'spray', x: 5, y: 1 }
    const fire: Command = { type: 'bonus', bonus: 'fire', x: 5, y: 1 }
    // Tray spray, fire; both emptied: 0/2 against 0/1.
    const a = createWorld(quick(12))
    tick(a, [KILLER, CALL, spray])
    tick(a, [CALL, spray])
    expect(a.charges.spray).toBe(0)
    const third = tick(a, [CALL, fire])
    expect(ofType(third, 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'spray' }])
    expect(a.charges).toEqual({ spray: 1, fire: 0 })
    // Next full jar: 1/2 against 0/1: fire.
    tick(a, [CALL])
    tick(a, [CALL])
    expect(ofType(tick(a, [CALL]), 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'fire' }])

    // Tray fire, spray: the same tie goes to fire.
    const b = createWorld(
      quick(12, {
        bonuses: [
          { id: 'fire', charges: 1 },
          { id: 'spray', charges: 2 },
        ],
      }),
    )
    tick(b, [KILLER, CALL, spray])
    tick(b, [CALL, spray])
    const thirdB = tick(b, [CALL, fire])
    expect(ofType(thirdB, 'chargeGained')).toEqual([{ type: 'chargeGained', bonus: 'fire' }])
    expect(b.charges).toEqual({ fire: 1, spray: 0 })
  })

  it('clearing the last wave wins: wave = waves.length, "won" after "waveCleared", then everything is "over"', () => {
    const world = createWorld(quick(2, { appleBites: 7 }))
    tick(world, [KILLER, CALL])
    const events = tick(world, [CALL])
    expect(events.slice(-2)).toEqual([
      { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 },
      { type: 'won', bitesLeft: 7 },
    ])
    expect(world.phase).toBe('won')
    expect(world.wave).toBe(2)
    expect(world.tick).toBe(2)
    expect(nextWavePreview(world)).toBeNull()
    // Step 1 of the rules: every command rejected with 'over', the tick does not advance.
    const after = tick(world, [CALL, place('bramblet', 5, 0), { type: 'sell', x: 0, y: 0 }])
    expect(after.map((e) => (e.type === 'rejected' ? [e.command, e.reason] : e.type))).toEqual([
      ['call', 'over'],
      ['place', 'over'],
      ['sell', 'over'],
    ])
    expect(world.tick).toBe(2)
    expect(world.plants.length).toBe(1)
    expect(checkPlace(world, 'bramblet', 5, 0)).toEqual({ ok: false, reason: 'over', routes: null })
    expect(checkGrow(world, 0, 0, 'coilvine').reason).toBe('over')
    expect(checkSell(world, 0, 0).reason).toBe('over')
    expect(checkBonus(world, 'spray', 5, 1).reason).toBe('over')
    expect(checkCall(world)).toEqual({ ok: false, reason: 'over', rush: false, bonus: 0 })
  })

  it('back in calm a rooting plant is ready: rooting is reset to 0', () => {
    // No killer at first: the aphid walks 9 steps (360 moves) and leaks on tick 359. A lancegrass planted
    // on tick 300 would root until tick 419.
    const world = createWorld(quick(3))
    const log: Logged[] = []
    play(world, { 0: [CALL], 300: [KILLER] }, 359, log)
    expect(world.plants[0]!.rooting).toBe(61)
    const moves = movesToArrive(1.5, 9)
    runTo(world, moves, log)
    expect(logged(log, 'bite').map((l) => l.tick)).toEqual([moves - 1])
    expect(logged(log, 'waveCleared').map((l) => [l.tick, l.event.wave, l.event.bonus])).toEqual([
      [moves - 1, 0, 12],
    ])
    expect(world.phase).toBe('calm')
    expect(world.plants[0]!.rooting).toBe(0)
    expect(world.plants[0]!.cooldown).toBe(0)
    expect(world.bites).toBe(999)
    const events = tick(world, [CALL])
    expect(ofType(events, 'died')).toHaveLength(1)
  })
})

// --- placement -----------------------------------------------------------------------------------------

describe('conformance: placement reasons and their order', () => {
  it('tray, bounds, terrain, occupied and dew, each beating the ones after it', () => {
    const world = createWorld(TEST_LEVELS[0]!) // plants: bramblet, lancegrass; dew 110
    const refused = (reason: string) => ({ ok: false, reason, routes: null })
    // tray beats bounds.
    expect(checkPlace(world, 'coilvine', 1, 1)).toEqual(refused('tray'))
    expect(checkPlace(world, 'gumweed', -1, 40)).toEqual(refused('tray'))
    // bounds.
    expect(checkPlace(world, 'bramblet', -1, 0)).toEqual(refused('bounds'))
    expect(checkPlace(world, 'bramblet', 9, 0)).toEqual(refused('bounds'))
    expect(checkPlace(world, 'bramblet', 0, 9)).toEqual(refused('bounds'))
    // terrain: rock, the entrance, the apple.
    expect(checkPlace(world, 'bramblet', 4, 0)).toEqual(refused('terrain'))
    expect(checkPlace(world, 'bramblet', 0, 4)).toEqual(refused('terrain'))
    expect(checkPlace(world, 'bramblet', 8, 4)).toEqual(refused('terrain'))

    // Spend 60 of 110: 50 left, a second lancegrass is unaffordable.
    const placed = tick(world, [place('lancegrass', 1, 1)])
    expect(placed).toEqual([{ type: 'placed', plant: 0, kind: 'lancegrass', cell: 10, midWave: false }])
    expect(world.dew).toBe(50)
    // terrain and occupied beat dew.
    expect(checkPlace(world, 'lancegrass', 4, 0)).toEqual(refused('terrain'))
    expect(checkPlace(world, 'lancegrass', 1, 1)).toEqual(refused('occupied'))
    // dew is last, and the routes are still previewed.
    const poor = checkPlace(world, 'lancegrass', 2, 2)
    expect(poor.ok).toBe(false)
    expect(poor.reason).toBe('dew')
    expect(poor.routes).toEqual([[36, 37, 38, 39, 40, 41, 42, 43, 44]])
    // Exactly enough is enough.
    tick(world, [
      place('bramblet', 2, 2),
      place('bramblet', 3, 2),
      place('bramblet', 5, 2),
      place('bramblet', 6, 2),
    ])
    expect(world.dew).toBe(10)
    expect(checkPlace(world, 'bramblet', 7, 2).ok).toBe(true)
    tick(world, [place('bramblet', 7, 2)])
    expect(world.dew).toBe(0)
    expect(checkPlace(world, 'bramblet', 7, 7).reason).toBe('dew')
  })

  it('a refused placement changes nothing and emits "rejected" with the reason', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    const events = tick(world, [place('bramblet', 4, 0), place('coilvine', 1, 1), place('bramblet', 20, 1)])
    expect(events).toEqual([
      { type: 'rejected', command: 'place', reason: 'terrain', x: 4, y: 0 },
      { type: 'rejected', command: 'place', reason: 'tray', x: 1, y: 1 },
      { type: 'rejected', command: 'place', reason: 'bounds', x: 20, y: 1 },
    ])
    expect(world.dew).toBe(110)
    expect(world.plants).toEqual([])
    expect(world.gridVersion).toBe(0)
    expect(world.stats.plantsPlaced).toBe(0)
    expect(world.stats.dewSpent).toBe(0)
    expect(world.tick).toBe(1)
  })

  it('a plant placed in calm blocks at once, is ready, records spentNow and re-routes: 8, 14, 16, then blocks', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    // Closing the middle gap (4,4): up to the gap in row 1, 7 + 7 = 14 steps.
    const preview = checkPlace(world, 'bramblet', 4, 4)
    expect(preview.ok).toBe(true)
    expect(preview.routes![0]!.length - 1).toBe(14)
    // The check is pure.
    expect(world.routes[0]!.length - 1).toBe(8)
    expect(world.walkable[40]).toBe(1)

    tick(world, [place('bramblet', 4, 4)])
    const plant = world.plants[0]!
    expect(plant).toMatchObject({ id: 0, kind: 'bramblet', cell: 40, x: 4, y: 4, cooldown: 0, rooting: 0 })
    expect(plant).toMatchObject({
      rootingTotal: 0,
      spentNow: 10,
      spentBefore: 0,
      lastAttackTick: -1,
      bornTick: 0,
    })
    expect(world.walkable[40]).toBe(0)
    expect(world.plantAt[40]).toBe(0)
    expect(world.gridVersion).toBe(1)
    expect(world.routes[0]!.length - 1).toBe(14)
    expect(world.routes[0]![0]).toBe(36)
    expect(world.routes[0]![14]).toBe(44)
    expect(world.routes[0]).toEqual(preview.routes![0])
    expect(world.dew).toBe(100)

    // Closing the gap in row 1 too: down to row 8, 8 + 8 = 16 steps.
    expect(checkPlace(world, 'bramblet', 4, 1).routes![0]!.length - 1).toBe(16)
    tick(world, [place('bramblet', 4, 1)])
    expect(world.routes[0]!.length - 1).toBe(16)
    // The last gap may not be closed, even by a plant that is also too dear (blocks beats dew).
    expect(checkPlace(world, 'bramblet', 4, 8)).toEqual({ ok: false, reason: 'blocks', routes: [null] })
    tick(world, [place('lancegrass', 7, 7)])
    expect(world.dew).toBe(30)
    expect(checkPlace(world, 'lancegrass', 4, 8)).toEqual({ ok: false, reason: 'blocks', routes: [null] })
    const events = tick(world, [place('bramblet', 4, 8)])
    expect(events).toEqual([{ type: 'rejected', command: 'place', reason: 'blocks', x: 4, y: 8 }])
    expect(world.plants.length).toBe(3)
    expect(world.gridVersion).toBe(3)
  })
})

describe('conformance: PlaceCheck.routes with several entrances', () => {
  it('a cut entrance is null, the others keep their route; nothing is placed', () => {
    // 7 x 3, entrances (0,2) = 14 and (6,2) = 20, apple (3,0) = 3. Entrance 1 has two neighbours: (0,1), (1,2).
    const world = createWorld(duo(3))
    // (0,2) east to (3,2), then north; (6,2) west to (3,2), then north.
    expect(world.routes).toEqual([
      [14, 15, 16, 17, 10, 3],
      [20, 19, 18, 17, 10, 3],
    ])
    tick(world, [place('bramblet', 0, 1)])
    expect(checkPlace(world, 'bramblet', 1, 2)).toEqual({
      ok: false,
      reason: 'blocks',
      routes: [null, [20, 19, 18, 17, 10, 3]],
    })
    expect(tick(world, [place('bramblet', 1, 2)])).toEqual([
      { type: 'rejected', command: 'place', reason: 'blocks', x: 1, y: 2 },
    ])
    expect(world.plants.length).toBe(1)
    expect(world.dew).toBe(990)
  })
})

describe('conformance: placing during a wave (insect, blocks, reroutes)', () => {
  it('insect: the cell an insect is leaving or entering; reroutes: any cell that lengthens its way', () => {
    const world = createWorld(fence())
    tick(world, [CALL])
    runTo(world, 110) // 110 moves = 2.2 cells: from (2,4) = 38 to (3,4) = 39
    const ant = insect(world, 0)
    expect([ant.from, ant.to]).toEqual([38, 39])
    expect(checkPlace(world, 'bramblet', 2, 4)).toEqual({ ok: false, reason: 'insect', routes: null })
    expect(checkPlace(world, 'bramblet', 3, 4)).toEqual({ ok: false, reason: 'insect', routes: null })
    // The entrance is terrain first, insect or not.
    expect(checkPlace(world, 'bramblet', 0, 4).reason).toBe('terrain')

    // Closing the gap ahead: from (3,4) the way grows from 5 to 4 + 7 = 11 steps.
    const gap = checkPlace(world, 'bramblet', 4, 4)
    expect(gap.ok).toBe(false)
    expect(gap.reason).toBe('reroutes')
    expect(gap.routes![0]!.length - 1).toBe(14)
    // A cell beyond the gap on its way: (6,4) forces two extra steps.
    expect(checkPlace(world, 'bramblet', 6, 4).reason).toBe('reroutes')

    // Behind it: the entrance route grows from 8 to 10 steps, but no walking insect is affected.
    const behind = checkPlace(world, 'bramblet', 1, 4)
    expect(behind.ok).toBe(true)
    expect(behind.routes![0]!.length - 1).toBe(10)
    // Off the route: fine.
    expect(checkPlace(world, 'bramblet', 5, 5)).toEqual({
      ok: true,
      reason: null,
      routes: [[36, 37, 38, 39, 40, 41, 42, 43, 44]],
    })

    const refused = tick(world, [place('bramblet', 4, 4)])
    expect(refused).toEqual([{ type: 'rejected', command: 'place', reason: 'reroutes', x: 4, y: 4 }])
    expect(world.dew).toBe(1000)
    expect(world.plants).toEqual([])
    expect(world.gridVersion).toBe(0)
    expect(world.walkable[40]).toBe(1)

    const done = tick(world, [place('bramblet', 5, 5)])
    expect(done).toEqual([{ type: 'placed', plant: 0, kind: 'bramblet', cell: 50, midWave: true }])
    // Mid-wave: it roots (120 ticks, one already run down) and the cost goes to spentBefore.
    expect(world.plants[0]).toMatchObject({ rooting: 119, rootingTotal: 120, spentNow: 0, spentBefore: 10 })
    expect(world.walkable[50]).toBe(0)
    expect(world.dew).toBe(990)
  })

  it('once the insect is past the gap, closing it no longer lengthens its way and is allowed', () => {
    const world = createWorld(fence())
    tick(world, [CALL])
    runTo(world, 230) // 4.6 cells: from (4,4) to (5,4), still leaving the gap cell
    expect([insect(world, 0).from, insect(world, 0).to]).toEqual([40, 41])
    expect(checkPlace(world, 'bramblet', 4, 4).reason).toBe('insect')
    runTo(world, 260) // 5.2 cells: from (5,4) to (6,4)
    expect([insect(world, 0).from, insect(world, 0).to]).toEqual([41, 42])
    expect(checkPlace(world, 'bramblet', 4, 4).ok).toBe(true)
    const events = tick(world, [place('bramblet', 4, 4)])
    expect(types(events)).toEqual(['placed'])
    expect(world.routes[0]!.length - 1).toBe(14)
    // The ant carries on: 8 steps in all, as if nothing had happened.
    const moves = movesToArrive(1.2, 8)
    const log: Logged[] = []
    runTo(world, moves, log)
    expect(logged(log, 'bite').map((l) => l.tick)).toEqual([moves - 1])
  })

  it('insect beats blocks, blocks beats reroutes', () => {
    const world = createWorld(fence())
    tick(world, [place('bramblet', 4, 1), place('bramblet', 4, 8), CALL])
    expect(world.routes[0]!.length - 1).toBe(8)
    runTo(world, 110) // from (2,4) to (3,4)
    // (4,4) is now the only gap: closing it cuts the entrance and the ant (and would also lengthen).
    expect(checkPlace(world, 'bramblet', 4, 4)).toEqual({ ok: false, reason: 'blocks', routes: [null] })
    // (3,4) holds the ant's `to` and would also cut everything: insect comes first.
    expect(checkPlace(world, 'bramblet', 3, 4)).toEqual({ ok: false, reason: 'insect', routes: null })
    runTo(world, 160) // 3.2 cells: from (3,4) to (4,4)
    expect([insect(world, 0).from, insect(world, 0).to]).toEqual([39, 40])
    expect(checkPlace(world, 'bramblet', 4, 4)).toEqual({ ok: false, reason: 'insect', routes: null })
  })

  it('blocks also covers an insect that would be cut off while every entrance stays connected', () => {
    // A ring around a rock bar: entrance (0,1) = 5, apple (4,1) = 9, 6 steps over the top or the bottom.
    //   . . . . .
    //   E # # # A
    //   . . . . .
    // East is rock, so the ant goes north (first of N, E, S, W) and along the top.
    const world = createWorld(
      lab(['.....', '.###.', '.....'], { entrances: [{ x: 0, y: 1 }], apple: { x: 4, y: 1 } }),
    )
    expect(world.routes).toEqual([[5, 0, 1, 2, 3, 4, 9]])
    tick(world, [CALL])
    runTo(world, 110) // 2.2 cells: from (1,0) to (2,0)
    expect([insect(world, 0).from, insect(world, 0).to]).toEqual([1, 2])

    // Ahead of it, (3,0): the entrance keeps its 6 steps (bottom), the ant would have to turn back:
    // 3 steps become 2 + 1 + 6 = 9.
    expect(checkPlace(world, 'bramblet', 3, 0)).toEqual({
      ok: false,
      reason: 'reroutes',
      routes: [[5, 10, 11, 12, 13, 14, 9]],
    })
    // Behind it, (0,0): nobody's way grows (the entrance has the bottom, also 6 steps).
    expect(checkPlace(world, 'bramblet', 0, 0)).toEqual({
      ok: true,
      reason: null,
      routes: [[5, 10, 11, 12, 13, 14, 9]],
    })
    tick(world, [place('bramblet', 0, 0)])
    expect(world.routes).toEqual([[5, 10, 11, 12, 13, 14, 9]])
    // Now (3,0) would seal the ant between two plants. The entrance is fine, so its route is still shown.
    expect(checkPlace(world, 'bramblet', 3, 0)).toEqual({
      ok: false,
      reason: 'blocks',
      routes: [[5, 10, 11, 12, 13, 14, 9]],
    })
    const events = tick(world, [place('bramblet', 3, 0)])
    expect(events).toEqual([{ type: 'rejected', command: 'place', reason: 'blocks', x: 3, y: 0 }])
    expect(world.plants.length).toBe(1)
  })

  it('reroutes beats dew; dew is still last during a wave', () => {
    const world = createWorld(TEST_LEVELS[0]!) // dew 110
    tick(world, [place('lancegrass', 1, 1), CALL]) // 50 left
    runTo(world, 110)
    expect(world.dew).toBe(50)
    expect(checkPlace(world, 'lancegrass', 4, 4).reason).toBe('reroutes')
    const poor = checkPlace(world, 'lancegrass', 5, 5)
    expect(poor.reason).toBe('dew')
    expect(poor.routes).toEqual([[36, 37, 38, 39, 40, 41, 42, 43, 44]])
    expect(checkPlace(world, 'bramblet', 5, 5).ok).toBe(true)
  })

  it('a mid-wave plant on the route is allowed when an equally short way exists, and the insect takes it', () => {
    // Open 5 x 5, entrance (0,0) heading east, apple (4,4): 8 steps whichever way.
    const open = ['.....', '.....', '.....', '.....', '.....']
    const world = createWorld(lab(open, { entrances: [{ x: 0, y: 0 }], apple: { x: 4, y: 4 } }))
    // East along row 0 while that brings it closer, then south down column 4.
    expect(world.routes).toEqual([[0, 1, 2, 3, 4, 9, 14, 19, 24]])
    const log: Logged[] = []
    tick(world, [CALL], log)
    runTo(world, 10, log) // from (0,0) to (1,0)
    const check = checkPlace(world, 'bramblet', 3, 0)
    expect(check.ok).toBe(true)
    // Entrance route with (3,0) blocked: east to (2,0), then south (keeps south) to (2,4), then east.
    expect(check.routes).toEqual([[0, 1, 2, 7, 12, 17, 22, 23, 24]])
    tick(world, [place('bramblet', 3, 0)], log)
    expect(world.routes).toEqual([[0, 1, 2, 7, 12, 17, 22, 23, 24]])
    const seen: number[] = []
    const moves = movesToArrive(1.2, 8)
    while (world.tick < moves) {
      tick(world, [], log)
      const ant = world.insects[0]
      if (ant && seen[seen.length - 1] !== ant.to) seen.push(ant.to)
    }
    expect(seen).toEqual([1, 2, 7, 12, 17, 22, 23, 24])
    expect(logged(log, 'bite').map((l) => l.tick)).toEqual([moves - 1])
  })

  it('placing right after the call in the same step is a mid-wave placement (no insect walks yet)', () => {
    const world = createWorld(fence())
    // Closing the gap would lengthen the way of the ant that is due: roots hold for it already.
    const events = tick(world, [CALL, place('bramblet', 4, 4), place('bramblet', 5, 5)])
    expect(ofType(events, 'rejected')).toEqual([
      { type: 'rejected', command: 'place', reason: 'reroutes', x: 4, y: 4 },
    ])
    // Off the route it is planted, as a mid-wave plant.
    expect(ofType(events, 'placed')).toEqual([
      { type: 'placed', plant: 0, kind: 'bramblet', cell: 50, midWave: true },
    ])
    expect(world.plants[0]).toMatchObject({ spentNow: 0, spentBefore: 10, rootingTotal: 120 })
    expect(world.routes[0]!.length - 1).toBe(8)
    expect(insect(world, 0).to).toBe(37)
  })
})

// --- grow and sell -------------------------------------------------------------------------------------

describe('conformance: growing', () => {
  it('costs the price difference, keeps id and cell, never touches the route', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    tick(world, [place('bramblet', 1, 1)])
    expect(world.dew).toBe(100)
    expect(checkGrow(world, 1, 1, 'lancegrass')).toEqual({ ok: true, reason: null, cost: 50 })
    const events = tick(world, [{ type: 'grow', x: 1, y: 1, into: 'lancegrass' }])
    expect(events).toEqual([
      { type: 'grown', plant: 0, from: 'bramblet', into: 'lancegrass', cell: 10, midWave: false },
    ])
    expect(world.dew).toBe(50)
    expect(world.plants.length).toBe(1)
    expect(world.plants[0]).toMatchObject({ id: 0, kind: 'lancegrass', cell: 10, x: 1, y: 1, rooting: 0 })
    expect(world.gridVersion).toBe(1)
    expect(world.routes[0]!.length - 1).toBe(8)
    expect(world.stats.plantsPlaced).toBe(1)
    expect(world.stats.dewSpent).toBe(60)
    // Both payments were made in this calm: sold now, all 60 comes back.
    expect(checkSell(world, 1, 1)).toEqual({ ok: true, reason: null, refund: 60, undo: false, becomes: null })
  })

  it('reasons: bounds, empty, notWall, notAttacker, dew', () => {
    const world = createWorld(TEST_LEVELS[0]!) // tray: bramblet, lancegrass; dew 110
    tick(world, [place('bramblet', 1, 1), place('lancegrass', 2, 1)]) // 40 left
    expect(world.dew).toBe(40)
    expect(checkGrow(world, 9, 9, 'lancegrass').reason).toBe('bounds')
    expect(checkGrow(world, 3, 3, 'lancegrass').reason).toBe('empty')
    expect(checkGrow(world, 2, 1, 'lancegrass').reason).toBe('notWall')
    // notWall is named before notAttacker.
    expect(checkGrow(world, 2, 1, 'bramblet').reason).toBe('notWall')
    expect(checkGrow(world, 1, 1, 'bramblet').reason).toBe('notAttacker')
    expect(checkGrow(world, 1, 1, 'coilvine').reason).toBe('notAttacker')
    expect(checkGrow(world, 1, 1, 'lancegrass')).toEqual({ ok: false, reason: 'dew', cost: 50 })
    const events = tick(world, [{ type: 'grow', x: 1, y: 1, into: 'lancegrass' }])
    expect(events).toEqual([{ type: 'rejected', command: 'grow', reason: 'dew', x: 1, y: 1 }])
    expect(world.plants[0]!.kind).toBe('bramblet')
    expect(world.dew).toBe(40)
  })

  it('during a wave a grow is always allowed when affordable, and the grown plant roots for 120 ticks', () => {
    // Bramblet (7,0) on the ell bed, grown into lancegrass on tick 10 while the ant walks its west arm.
    // Rooting runs down on ticks 10..129, so the first thrust is on tick 129: the ant has made 130 moves
    // (2.6 cells) and its centre is in (6,0), 1 cell away.
    const world = createWorld(ell())
    const log: Logged[] = []
    play(world, { 0: [place('bramblet', 7, 0), CALL] }, 10, log)
    expect(checkGrow(world, 7, 0, 'lancegrass')).toEqual({ ok: true, reason: null, cost: 50 })
    const events = tick(world, [{ type: 'grow', x: 7, y: 0, into: 'lancegrass' }], log)
    expect(ofType(events, 'grown')).toEqual([
      { type: 'grown', plant: 0, from: 'bramblet', into: 'lancegrass', cell: 7, midWave: true },
    ])
    expect(world.plants[0]).toMatchObject({ id: 0, kind: 'lancegrass', rooting: 119, rootingTotal: 120 })
    // 10 folded in by the call, 50 paid mid-wave.
    expect(world.plants[0]).toMatchObject({ spentNow: 0, spentBefore: 60, bornTick: 10 })
    expect(world.dew).toBe(940)
    expect(world.gridVersion).toBe(1)
    runTo(world, 131, log)
    expect(logged(log, 'attack').map((l) => [l.tick, l.event.arm, l.event.reach])).toEqual([[129, 3, 1]])
    expect(checkSell(world, 7, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
  })
})

describe('conformance: selling and refunds across calms', () => {
  it('100% in the calm it was bought, floor(75%) of everything spent earlier, summed before rounding', () => {
    const world = createWorld(quick(8))
    tick(world, [KILLER, place('bramblet', 5, 0), place('bramblet', 6, 0)])
    expect(world.dew).toBe(920)
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 10, undo: false, becomes: null })
    // Calm is untimed: still a full refund many ticks later.
    runTo(world, 500)
    const sold = tick(world, [{ type: 'sell', x: 6, y: 0 }])
    expect(sold).toEqual([{ type: 'sold', kind: 'bramblet', cell: 6, refund: 10 }])
    expect(world.dew).toBe(930)
    expect(world.plantAt[6]).toBe(-1)
    expect(world.walkable[6]).toBe(1)
    expect(world.plants.map((p) => p.id)).toEqual([0, 1])
    expect(world.stats.plantsSold).toBe(1)

    // Wave 1 comes and goes in one step: +1 bounty, +12.
    tick(world, [CALL])
    expect(world.phase).toBe('calm')
    expect(world.dew).toBe(943)
    // Bought in an earlier calm: floor(10 * 0.75) = 7 and floor(60 * 0.75) = 45.
    expect(checkSell(world, 5, 0).refund).toBe(7)
    expect(checkSell(world, 0, 0).refund).toBe(45)

    // Grow the old wall now: the 50 of this calm can be undone, and the wall would stay.
    tick(world, [{ type: 'grow', x: 5, y: 0, into: 'lancegrass' }])
    expect(world.dew).toBe(893)
    expect(world.plants[1]).toMatchObject({ spentNow: 50, spentBefore: 10 })
    expect(checkSell(world, 5, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 50,
      undo: true,
      becomes: { kind: 'bramblet', tier: 1 },
    })
    // The first sell is that undo: 50 back, the plant a wall again, nothing sold and the grid untouched.
    const gridAtUndo = world.gridVersion
    const undone = tick(world, [{ type: 'sell', x: 5, y: 0 }])
    expect(undone).toEqual([
      {
        type: 'reverted',
        plant: 1,
        cell: 5,
        from: 'lancegrass',
        fromTier: 1,
        kind: 'bramblet',
        tier: 1,
        refund: 50,
      },
    ])
    expect(world.dew).toBe(943)
    expect(world.plants[1]).toMatchObject({ kind: 'bramblet', spentNow: 0, spentBefore: 10 })
    expect(world.gridVersion).toBe(gridAtUndo)
    expect(world.stats.plantsSold).toBe(1)
    // A second sell would be the sale of the wall for floor(10 * 0.75) = 7. Grow it again instead.
    expect(checkSell(world, 5, 0)).toEqual({ ok: true, reason: null, refund: 7, undo: false, becomes: null })
    tick(world, [{ type: 'grow', x: 5, y: 0, into: 'lancegrass' }])
    expect(world.dew).toBe(893)

    // After the next call all 60 is "earlier": floor(60 * 0.75) = 45 (not 7 + 37).
    tick(world, [CALL])
    expect(world.dew).toBe(893 + 1 + 14)
    expect(world.plants[1]).toMatchObject({ spentNow: 0, spentBefore: 60 })
    expect(checkSell(world, 5, 0).refund).toBe(45)
    const gridBefore = world.gridVersion
    tick(world, [{ type: 'sell', x: 5, y: 0 }])
    expect(world.dew).toBe(953)
    expect(world.gridVersion).toBe(gridBefore + 1)
    expect(world.stats.plantsSold).toBe(2)
    expect(world.dew).toBe(world.level.startDew + world.stats.dewEarned - world.stats.dewSpent)

    // Ids are never reused: plants 0, 1, 2 existed, the next one is 3.
    tick(world, [place('bramblet', 5, 0)])
    expect(world.plants.map((p) => p.id)).toEqual([0, 3])
  })

  it('a plant placed during a wave is "earlier spending" in the calm that follows', () => {
    const world = createWorld(quick(8))
    tick(world, [KILLER])
    // Same step: call, then plant mid-wave. The wave ends in that step.
    tick(world, [CALL, place('coilvine', 5, 0), place('gumweed', 6, 0)])
    expect(world.phase).toBe('calm')
    expect(world.plants[1]).toMatchObject({ kind: 'coilvine', spentNow: 0, spentBefore: 75, rooting: 0 })
    // floor(75 * 0.75) = 56, floor(50 * 0.75) = 37.
    expect(checkSell(world, 5, 0)).toEqual({ ok: true, reason: null, refund: 56, undo: false, becomes: null })
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 37, undo: false, becomes: null })
    const dew = world.dew
    const events = tick(world, [
      { type: 'sell', x: 5, y: 0 },
      { type: 'sell', x: 6, y: 0 },
    ])
    expect(ofType(events, 'sold').map((e) => [e.kind, e.cell, e.refund])).toEqual([
      ['coilvine', 5, 56],
      ['gumweed', 6, 37],
    ])
    expect(world.dew).toBe(dew + 93)
  })

  it('placing and calling in one step ends the free-undo window at once', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    tick(world, [place('bramblet', 1, 1), CALL])
    expect(world.plants[0]).toMatchObject({ spentNow: 0, spentBefore: 10, rooting: 0, rootingTotal: 0 })
  })

  it('nothing can be sold during a wave, but the refund is still reported; reasons bounds and empty', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    expect(checkSell(world, 1, 1)).toEqual({
      ok: false,
      reason: 'empty',
      refund: 0,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, -1, 1)).toEqual({
      ok: false,
      reason: 'bounds',
      refund: 0,
      undo: false,
      becomes: null,
    })
    tick(world, [place('lancegrass', 1, 1), CALL])
    expect(checkSell(world, 1, 1)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, 2, 2).reason).toBe('empty')
    const events = tick(world, [{ type: 'sell', x: 1, y: 1 }])
    expect(events).toEqual([{ type: 'rejected', command: 'sell', reason: 'wave', x: 1, y: 1 }])
    expect(world.plants.length).toBe(1)
    expect(world.dew).toBe(50)
    expect(world.stats.plantsSold).toBe(0)
  })
})

// --- calling and rushing -------------------------------------------------------------------------------

describe('conformance: calling and rushing', () => {
  it('Twin Burrows for real: no rush while wave 1 is still spawning, 15 dew at once after its last spawn', () => {
    const world = createWorld(TEST_LEVELS[1]!) // wave 1: 8 ants 60 ticks apart from entrance 1; dew 180
    expect(world.level.id).toBe('twin-burrows')
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: false, bonus: 0 })
    const log: Logged[] = []
    tick(world, [CALL], log)
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
    runTo(world, 420, log)
    // The last ant (tick 420) has not spawned yet.
    expect(world.spawningDone).toBe(false)
    const early = tick(world, [CALL], log)
    expect(early).toContainEqual({ type: 'rejected', command: 'call', reason: 'fighting', x: -1, y: -1 })
    expect(world.spawningDone).toBe(true)
    expect(world.wave).toBe(0)
    expect(world.dew).toBe(180)
    expect(logged(log, 'spawned').map((l) => l.tick)).toEqual([0, 60, 120, 180, 240, 300, 360, 420])

    // Tick 421: the rush. Wave 2 is 8 ants from entrance 2 at once and 4 roves 48 ticks apart from
    // entrance 1 after 10 s (600 ticks).
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: 15 })
    expect(nextWavePreview(world)?.groups).toEqual([grp('ant', 8, 1, 0, 1), grp('rove', 4, 0.8, 10, 0)])
    const rush = tick(world, [CALL], log)
    expect(rush.slice(0, 2)).toEqual([
      { type: 'waveStarted', wave: 1, rush: true, bonus: 15 },
      { type: 'spawned', insect: 8, kind: 'ant', entrance: 1 },
    ])
    expect(world.wave).toBe(1)
    expect(world.phase).toBe('wave')
    expect(world.dew).toBe(195)
    expect(world.stats.dewEarned).toBe(15)
    expect(world.spawningDone).toBe(false)
    expect(world.waveRemaining[1]).toBe(12)
    expect(world.pending.filter((p) => p.insect === 'rove').map((p) => [p.tick, p.entrance, p.wave])).toEqual(
      [
        [1021, 0, 1],
        [1069, 0, 1],
        [1117, 0, 1],
        [1165, 0, 1],
      ],
    )
    expect(world.pending.filter((p) => p.insect === 'ant').map((p) => p.tick)).toEqual([
      481, 541, 601, 661, 721, 781, 841,
    ])
    expect(checkCall(world).reason).toBe('fighting')
  })

  it('First Furrow does not allow a rush at any point of a wave', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    tick(world, [CALL])
    runTo(world, 365) // every ant of wave 1 has spawned (last on tick 360)
    expect(world.spawningDone).toBe(true)
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
    const events = tick(world, [CALL])
    expect(events.filter((e) => e.type === 'rejected')).toEqual([
      { type: 'rejected', command: 'call', reason: 'fighting', x: -1, y: -1 },
    ])
    expect(world.wave).toBe(0)
    expect(world.dew).toBe(110)
  })

  it('rushed waves stack; each is cleared and paid on its own; calm returns with the next index', () => {
    // Four waves of one ant, no plants: every ant leaks after 9 steps.
    const waves = [0, 1, 2, 3].map(() => ({ groups: [grp('ant')] }))
    const world = createWorld(corridor({ waves }))
    const log: Logged[] = []
    tick(world, [CALL], log) // tick 0: wave 1
    expect(world.spawningDone).toBe(true)
    tick(world, [CALL], log) // tick 1: rush wave 2
    tick(world, [CALL], log) // tick 2: rush wave 3
    expect(world.wave).toBe(2)
    expect(world.dew).toBe(1030)
    expect(world.insects.map((i) => [i.id, i.wave])).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ])
    expect(
      logged(log, 'waveStarted').map((l) => [l.tick, l.event.wave, l.event.rush, l.event.bonus]),
    ).toEqual([
      [0, 0, false, 0],
      [1, 1, true, 15],
      [2, 2, true, 15],
    ])
    const moves = movesToArrive(1.2, 9)
    expect(moves).toBeGreaterThanOrEqual(450)
    expect(moves).toBeLessThanOrEqual(451)
    runTo(world, moves + 1, log)
    expect(world.phase).toBe('wave')
    tick(world, [], log)
    expect(logged(log, 'waveCleared').map((l) => [l.tick, l.event.wave, l.event.bonus, l.event.jar])).toEqual(
      [
        [moves - 1, 0, 12, 40],
        [moves, 1, 14, 40],
        [moves + 1, 2, 16, 20],
      ],
    )
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(3)
    expect(world.dew).toBe(1000 + 15 + 15 + 12 + 14 + 16)
    expect(world.jar).toBe(100)
    expect(world.bites).toBe(997)
    expect(world.stats.leaks).toBe(3)
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: false, bonus: 0 })
  })

  it('a rushed wave may be cleared before the one it was stacked on; calm waits for both', () => {
    // Wave 1 is a shield (9 steps at 1/75 per tick), wave 2 an ant rushed on tick 1 (9 steps at 0.02).
    const waves = [{ groups: [grp('shield')] }, { groups: [grp('ant')] }, { groups: [grp('ant')] }]
    const world = createWorld(corridor({ waves }))
    const log: Logged[] = []
    tick(world, [CALL], log)
    tick(world, [CALL], log)
    const antMoves = movesToArrive(1.2, 9)
    const shieldMoves = movesToArrive(0.8, 9)
    runTo(world, 1 + antMoves, log)
    expect(logged(log, 'waveCleared')).toEqual([
      { tick: antMoves, event: { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 } },
    ])
    expect(world.phase).toBe('wave')
    expect(world.wave).toBe(1)
    expect(world.waveRemaining).toEqual([1, 0, 0])
    // The shield is still out there, so selling is off, but the third wave may be rushed.
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: 15 })
    runTo(world, shieldMoves, log)
    expect(logged(log, 'waveCleared').map((l) => [l.tick, l.event.wave, l.event.bonus])).toEqual([
      [antMoves, 1, 14],
      [shieldMoves - 1, 0, 12],
    ])
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(2)
    expect(world.dew).toBe(1000 + 15 + 14 + 12)
    expect(world.bites).toBe(996)
  })

  it('no rush when no wave remains, and none while the latest wave is still spawning', () => {
    const waves = [{ groups: [grp('ant', 2, 1, 0)] }, { groups: [grp('ant')] }]
    const world = createWorld(corridor({ waves }))
    tick(world, [CALL])
    // Second ant of wave 1 is due on tick 60.
    runTo(world, 60)
    expect(checkCall(world).reason).toBe('fighting')
    tick(world)
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: 15 })
    tick(world, [CALL]) // rush the last wave
    expect(world.wave).toBe(1)
    expect(world.spawningDone).toBe(true)
    // Rush allowed, spawning done, but nothing is left to call.
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
    expect(nextWavePreview(world)).toBeNull()
  })
})

// --- bonuses -----------------------------------------------------------------------------------------

describe('conformance: bonuses', () => {
  it('reasons: tray, bounds, calm, charges, cooldown, in that order', () => {
    const world = createWorld(TEST_LEVELS[0]!) // offers spray x2 only
    // Calm: tray and bounds still come first.
    expect(checkBonus(world, 'fire', 4, 4).reason).toBe('tray')
    expect(checkBonus(world, 'fire', -3, 4).reason).toBe('tray')
    expect(checkBonus(world, 'spray', 9, 4).reason).toBe('bounds')
    expect(checkBonus(world, 'spray', 4, 4)).toMatchObject({
      ok: false,
      reason: 'calm',
      x: 4.5,
      y: 4.5,
      radius: 1.75,
    })
    expect(tick(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 4 }])).toEqual([
      { type: 'rejected', command: 'bonus', reason: 'calm', x: 4, y: 4 },
    ])
    expect(world.charges.spray).toBe(2)

    tick(world, [CALL]) // tick 1
    expect(checkBonus(world, 'spray', 4, 4)).toEqual({
      ok: true,
      reason: null,
      x: 4.5,
      y: 4.5,
      radius: 1.75,
      cells: [],
      plants: [],
      cured: [],
      insect: -1,
    })
    // A cloud may sit on a rock: it ignores walls.
    expect(checkBonus(world, 'spray', 4, 3).ok).toBe(true)
    tick(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 4 }]) // tick 2
    expect(world.charges.spray).toBe(1)
    expect(checkBonus(world, 'spray', 4, 4).reason).toBe('cooldown')
    expect(checkBonus(world, 'fire', 4, 4).reason).toBe('tray')
    expect(checkBonus(world, 'spray', 4, 40).reason).toBe('bounds')
    // Dropped on tick 2: refused through tick 121, allowed on tick 122.
    runTo(world, 121)
    expect(checkBonus(world, 'spray', 4, 4).reason).toBe('cooldown')
    tick(world)
    expect(world.tick).toBe(122)
    expect(checkBonus(world, 'spray', 4, 4).ok).toBe(true)
    tick(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 4 }])
    expect(world.charges.spray).toBe(0)
    // No charge and a running cooldown: charges is named first.
    expect(checkBonus(world, 'spray', 4, 4).reason).toBe('charges')
    expect(tick(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 4 }])).toContainEqual({
      type: 'rejected',
      command: 'bonus',
      reason: 'charges',
      x: 4,
      y: 4,
    })
    expect(world.zones.length).toBe(2)
    expect(world.stats.bonusesUsed).toBe(2)
  })

  it('First Furrow: fire spreads breadth first, N E S W, the drop cell first, 9 walkable cells', () => {
    // Offer fire on First Furrow's bed.
    const world = createWorld(fence())
    tick(world, [CALL])
    // From the entrance (0,4) = 36: N 27, E 37, S 45; from 27: N 18, E 28; from 37: E 38, S 46; from 45: S 54.
    expect(checkBonus(world, 'fire', 0, 4)).toEqual({
      ok: true,
      reason: null,
      x: 0.5,
      y: 4.5,
      radius: 0,
      cells: [36, 27, 37, 45, 18, 28, 38, 46, 54],
      plants: [],
      cured: [],
      insect: -1,
    })
    // On the rock (4,3) = 31: the nearest walkable cells are (3,3) = 30, (5,3) = 32 and (4,4) = 40, all at
    // distance 1; the lowest index wins. From 30: N 21, S 39, W 29 (E is the rock); from 21: N 12, W 20;
    // from 39: E 40, S 48, W 38.
    const onRock = checkBonus(world, 'fire', 4, 3)
    expect(onRock).toEqual({
      ok: true,
      reason: null,
      x: 4.5,
      y: 3.5,
      radius: 0,
      cells: [30, 21, 39, 29, 12, 20, 40, 48, 38],
      plants: [],
      cured: [],
      insect: -1,
    })
    const events = tick(world, [{ type: 'bonus', bonus: 'fire', x: 4, y: 3 }])
    expect(ofType(events, 'bonusUsed')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'fire',
        zone: 0,
        x: 4.5,
        y: 3.5,
        radius: 0,
        cells: [30, 21, 39, 29, 12, 20, 40, 48, 38],
        plants: [],
        cured: [],
      },
    ])
    expect(world.zones[0]).toMatchObject({
      id: 0,
      bonus: 'fire',
      x: 4.5,
      y: 3.5,
      radius: 0,
      ttl: 239,
      duration: 240,
    })
    expect(world.zones[0]!.cells).toEqual([30, 21, 39, 29, 12, 20, 40, 48, 38])
  })

  it('fire does not cross plants, and dropped on a plant it starts from the nearest walkable cell', () => {
    const world = createWorld(fence())
    // Bramblet (1,4) = 37 next to the entrance.
    tick(world, [place('bramblet', 1, 4), CALL])
    // From 36: N 27, S 45 (E is the plant); from 27: N 18, E 28; from 45: E 46, S 54; from 18: N 9, E 19.
    expect(checkBonus(world, 'fire', 0, 4).cells).toEqual([36, 27, 45, 18, 28, 46, 54, 9, 19])
    // On the plant: (1,3) = 28, (0,4) = 36, (2,4) = 38, (1,5) = 46 are all 1 away; 28 is the lowest index.
    // From 28: N 19, E 29, W 27 (S is the plant); from 19: N 10, E 20, W 18; from 29: E 30, S 38.
    const onPlant = checkBonus(world, 'fire', 1, 4)
    expect(onPlant.x).toBe(1.5)
    expect(onPlant.y).toBe(4.5)
    expect(onPlant.cells).toEqual([28, 19, 29, 27, 10, 20, 18, 30, 38])
  })

  it('Twin Burrows: fire dropped on the pond or a rock snaps to the nearest walkable cell', () => {
    const world = createWorld(TEST_LEVELS[1]!)
    tick(world, [CALL])
    // Pond cell (5,4) = 49: only (4,4) = 48 is 1 away and walkable.
    // From 48: N 37, S 59, W 47; from 37: N 26, W 36; from 59: S 70, W 58; from 47: W 46.
    expect(checkBonus(world, 'fire', 5, 4)).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 4.5,
      radius: 0,
      cells: [48, 37, 59, 47, 26, 36, 70, 58, 46],
      plants: [],
      cured: [],
      insect: -1,
    })
    // Pond cell (6,4) = 50: (7,4) = 51.
    expect(checkBonus(world, 'fire', 6, 4).cells[0]).toBe(51)
    // Pond cell (5,3) = 38: (5,2) = 27 and (4,3) = 37 are both 1 away; 27 is lower.
    expect(checkBonus(world, 'fire', 5, 3).cells[0]).toBe(27)
    // Rock (10,0) = 10: (9,0) = 9 and (10,1) = 21; 9 is lower. From 9: S 20, W 8; from 20: E 21, S 31, W 19;
    // from 8: W 7 (S 19 is taken); from 21: S 32; and the ninth is 31's south, 42.
    expect(checkBonus(world, 'fire', 10, 0).cells).toEqual([9, 20, 8, 21, 31, 19, 7, 32, 42])
    expect(checkBonus(world, 'spray', 5, 4)).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 4.5,
      radius: 1.75,
      cells: [],
      plants: [],
      cured: [],
      insect: -1,
    })
  })
})

// --- losing ------------------------------------------------------------------------------------------

describe('conformance: bites and losing (3c)', () => {
  it('a bite costs the insect its life but pays nothing; a shield takes 3 bites', () => {
    const world = createWorld(
      corridor({ appleBites: 20, waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }] }),
    )
    const log: Logged[] = []
    tick(world, [CALL], log)
    const moves = movesToArrive(0.8, 9)
    expect(moves).toBeGreaterThanOrEqual(675)
    expect(moves).toBeLessThanOrEqual(676)
    runTo(world, moves, log)
    expect(logged(log, 'bite')).toEqual([
      { tick: moves - 1, event: { type: 'bite', insect: 0, kind: 'shield', bites: 3, bitesLeft: 17 } },
    ])
    expect(world.bites).toBe(17)
    expect(world.stats.leaks).toBe(1)
    expect(world.stats.kills).toBe(0)
    // Only the wave bonus: 12.
    expect(world.dew).toBe(1012)
    expect(world.phase).toBe('calm')
  })

  it('bites never go below 0', () => {
    const world = createWorld(
      corridor({ appleBites: 2, waves: [{ groups: [grp('shield')] }, { groups: [grp('ant')] }] }),
    )
    const log: Logged[] = []
    tick(world, [CALL], log)
    runTo(world, 700, log)
    expect(logged(log, 'bite').map((l) => [l.event.bites, l.event.bitesLeft])).toEqual([[3, 0]])
    expect(world.bites).toBe(0)
    expect(world.phase).toBe('lost')
    expect(logged(log, 'lost').map((l) => l.event.wave)).toEqual([0])
    expect(logged(log, 'waveCleared')).toEqual([])
  })

  it('the last bite loses at once: nothing else happens in that tick, then every command is "over"', () => {
    // One bite to lose. Two ants 12 ticks apart; spray on (8,1) from tick 440 covers both (6.75..10.25).
    // Ant 0 arrives after 9 steps; on that tick the spray must not tick any more.
    const world = createWorld(
      corridor({ appleBites: 1, waves: [{ groups: [grp('ant', 2, 0.2, 0)] }, { groups: [grp('ant')] }] }),
    )
    const log: Logged[] = []
    const moves = movesToArrive(1.2, 9)
    const lostTick = moves - 1
    play(world, { 0: [CALL], 440: [{ type: 'bonus', bonus: 'spray', x: 8, y: 1 }] }, lostTick, log)
    // Spray ticks 440 .. lostTick - 1.
    const sprayed = lostTick - 440
    expect(insect(world, 1).hp).toBe(27 - 0.25 * sprayed)
    const xBefore = insect(world, 1).x
    const ttlBefore = world.zones[0]!.ttl
    const events = tick(world, [], log)
    expect(events).toEqual([
      { type: 'bite', insect: 0, kind: 'ant', bites: 1, bitesLeft: 0 },
      { type: 'lost', wave: 0 },
    ])
    expect(world.phase).toBe('lost')
    expect(world.bites).toBe(0)
    expect(world.insects.map((i) => i.id)).toEqual([1])
    expect(insect(world, 1).hp).toBe(27 - 0.25 * sprayed)
    expect(world.zones[0]!.ttl).toBe(ttlBefore)
    // (decision) insects later in the list do not move on the losing tick, and the tick still counts.
    expect(insect(world, 1).x).toBe(xBefore)
    expect(world.tick).toBe(lostTick + 1)

    const after = tick(world, [
      CALL,
      place('bramblet', 5, 0),
      { type: 'grow', x: 5, y: 0, into: 'coilvine' },
      { type: 'sell', x: 5, y: 0 },
      { type: 'bonus', bonus: 'spray', x: 5, y: 1 },
    ])
    expect(after).toEqual([
      { type: 'rejected', command: 'call', reason: 'over', x: -1, y: -1 },
      { type: 'rejected', command: 'place', reason: 'over', x: 5, y: 0 },
      { type: 'rejected', command: 'grow', reason: 'over', x: 5, y: 0 },
      { type: 'rejected', command: 'sell', reason: 'over', x: 5, y: 0 },
      { type: 'rejected', command: 'bonus', reason: 'over', x: 5, y: 1 },
    ])
    expect(world.tick).toBe(lostTick + 1)
    expect(world.insects.length).toBe(1)
    expect(world.plants).toEqual([])
  })
})

// --- formulas exactly as written (section 9): one value per formula of slice 1 -----------------------

describe('conformance: the burr and the limp hit, evaluated as written', () => {
  const TRAY: PlantId[] = [...ALL_PLANTS, 'hitchburr', 'duskbloom']

  it('burr damage is burr * d: a tier 2 Hitchburr (1.4 a cell) on a Shield Bug (1/75 cell a tick)', () => {
    // The Hitchburr at (1,0) reaches the entrance (0,1): dx = -1, dy = 1, 2 <= 1.5 * 1.5.
    const world = createWorld(corridor({ plants: TRAY, waves: [{ groups: [grp('shield')] }] }))
    const events = tick(world, [place('hitchburr', 1, 0), { type: 'upgrade', x: 1, y: 0 }, CALL])
    expect(ofType(events, 'burred')).toEqual([
      { type: 'burred', insect: 0, plant: 0, perCell: 1.4, hops: 0, cells: 16 },
    ])
    tick(world)
    // 1.4 * (0.8 * 1 * TICK_DT). (1.4 * 0.8) * TICK_DT would be 0.018666666666666665.
    expect(world.stats.damageBySource.burr).toBe(0.018666666666666668)
    expect(insect(world, 0).hp).toBe(119.98133333333334)
    expect(insect(world, 0).burrLeft).toBe(16 - 0.013333333333333334)
  })

  it('the limp hit multiplies first and subtracts armour after: 17 * 3 - 6 = 45 on a limping Shield Bug', () => {
    // A tier 3 Duskbloom at (2,0) sees the entrance (0,1): dx = -2, dy = 1, 5 <= 2.5 * 2.5.
    const world = createWorld(corridor({ plants: TRAY, waves: [{ groups: [grp('shield')] }] }))
    const upgrade: Command = { type: 'upgrade', x: 2, y: 0 }
    const first = tick(world, [place('duskbloom', 2, 0), upgrade, upgrade, CALL])
    // At full hp it is no limp hit: 17 - 6.
    expect(ofType(first, 'hit')).toEqual([
      { type: 'hit', insect: 0, plant: 0, x: 1 / 75 + 0.5, y: 1.5, damage: 11, blocked: 6, limp: false },
    ])
    // Under half its 120 hp it limps. (17 - 6) * 3 would be 33.
    insect(world, 0).hp = 50
    const log: Logged[] = []
    runTo(world, 49, log)
    expect(logged(log, 'hit').map((l) => [l.tick, l.event.damage, l.event.blocked, l.event.limp])).toEqual([
      [48, 45, 6, true],
    ])
    expect(insect(world, 0).hp).toBe(5)
  })
})

// --- formulas exactly as written (section 9): one value per formula of slice 2 -----------------------

// The other two formulas of slice 2 need defs of their own (a haste at rate 1.5, a dasher that can be
// slowed), and this file plays on TEST_DEFS only (isolation.test.ts): they are pinned to the bit in
// haste.test.ts ('a rate of 1.5') and dash.test.ts ('a dash in mud, evaluated as written').
describe('conformance: the heal, evaluated as written', () => {
  it('heal is hp + perSecond * TICK_DT: a Nurse (8 a second) on an ant at 1.6028 hp', () => {
    const world = createWorld(corridor({ waves: [{ groups: [grp('nurse'), grp('ant')] }] }))
    tick(world, [CALL])
    const ant = world.insects.find((i) => i.kind === 'ant')!
    ant.hp = 1.6028
    tick(world)
    // (hp * 60 + 8) / 60 would be 1.7361333333333335.
    expect(ant.hp).toBe(1.7361333333333333)
    expect(ant.healedBy).toBe(world.insects.find((i) => i.kind === 'nurse')!.id)
  })
})
