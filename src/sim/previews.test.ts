/**
 * The previews are the law (slice 2's likeliest failure). The scissors promise which plants a snipper
 * will cut and the rails which straights a dasher will charge; they hold only if the battle does exactly
 * what snipTargets, walkerWay and dashRuns say, on the grid as it stands. Every test here takes the
 * promise first, the way the field draws it, and then plays it out:
 *
 *  - due: for a snipper or dasher still in its burrow, snipTargets / dashRuns on world.routes[entrance]
 *    with a fresh count (under a ghost: on checkPlace(...).routes, as the renderer does);
 *  - walking: snipTargets(world, walkerWay(world, insect), every, -1, insect.snipWait), and for a dasher
 *    the straight it is on while it dashes plus dashRuns of its way from `to` onward (under a ghost:
 *    walkerWay(world, insect, ghostCell)).
 *
 * What happened is read only from the world and its events: 'wilted' (cause snip) and a snipWait that
 * jumps to `every`, and the `dashing` flag of each stretch walked. The observing side never calls a
 * preview. The beds of SNIPS and CHARGE (src/game/testkit.ts, which a sim test may not import) are drawn
 * again here; their facts are pinned by hand.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { abilityOf, checkPlace, dashRuns, snipTargets, step, walkerWay } from './index.ts'
import { nextInt, createRng, type Rng } from './rng.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type {
  Command,
  GameDefs,
  Insect,
  InsectDef,
  InsectId,
  LevelDef,
  PlantId,
  SimEvent,
  World,
} from './types.ts'

// --- what was promised -------------------------------------------------------------------------------

interface Promise {
  /** The way the promise was taken on: the cells the insect will be in, the first one where it stands. */
  way: number[]
  /** The cuts promised, as indices into `way` and the plant (the ghost's plant once it is placed). */
  cuts: { at: number; plant: number }[]
  /** For a dasher: per index j of `way`, whether the stretch from way[j] to way[j + 1] is charged. */
  dashed: boolean[] | null
}

interface Watch {
  promise: Promise
  /** The cuts seen: where (an index into the way) and which plant (null for a snip spent unseen). */
  cuts: { at: number; plant: number | null }[]
  /** The stretches seen: the index of the cell each began at, and whether it was charged. */
  stretches: { at: number; dashed: boolean }[]
  /** The furthest index of the way the insect has stood in. */
  reached: number
  /** Where it stood when the promise was taken (a walking insect's stretch under way is not in `way`). */
  from: number
}

const snipOf = (def: InsectDef) => abilityOf(def, 'snip')
const dashOf = (def: InsectDef) => abilityOf(def, 'dash')

/** Whether each stretch of `way` is charged by a dasher that starts it fresh, by dashRuns. */
function dashedDue(way: readonly number[], cols: number, minCells: number): boolean[] {
  const dashed = way.map(() => false)
  for (const run of dashRuns(way, cols, minCells)) for (let j = run.from; j < run.to; j++) dashed[j] = true
  return dashed
}

/**
 * The rails of a walking dasher (presentation.md, "which trails show dash rails"): while it dashes, the
 * straight it is on, up to the cell where its way first turns; and dashRuns of its way from `to` on.
 * Returned per stretch of the way from `to` onward.
 */
function dashedWalking(world: World, insect: Insect, way: readonly number[], minCells: number): boolean[] {
  const ahead = way[0] === insect.to ? way : way.slice(1)
  const dashed = dashedDue(ahead, world.cols, minCells)
  if (insect.dashing) {
    const step = insect.to - insect.from
    for (let j = 0; j + 1 < ahead.length && ahead[j + 1]! - ahead[j]! === step; j++) dashed[j] = true
  }
  return dashed
}

/** The promises of one moment: the walking insects by id, and per burrow those of an insect still due. */
interface Promises {
  watches: Map<number, Watch>
  /** Per entrance, per kind with snip or dash: the promise for one that leaves that burrow. */
  due: Map<InsectId, Promise>[]
}

/**
 * Takes every promise the field would draw now. With a `ghost` (a cell about to hold `ghostPlant`) the
 * promises are those drawn under the ghost: the due ones on the routes checkPlace previews, the walking
 * ones on walkerWay with that cell blocked, and an attacker ghost passed to snipTargets. A due promise is
 * the burrow's route with a fresh count, whatever wave the insect comes in.
 */
function promises(world: World, ghost = -1, ghostPlant: PlantId | null = null): Promises {
  const watches = new Map<number, Watch>()
  const defs = world.defs.insects
  let routes: (number[] | null)[] = world.routes
  let ghostCell = -1
  if (ghost >= 0) {
    const check = checkPlace(world, ghostPlant!, ghost % world.cols, Math.floor(ghost / world.cols))
    expect(check.ok).toBe(true)
    routes = check.routes!
    const attacker = world.defs.plants[ghostPlant!].tiers[0]!.attack.kind !== 'none'
    if (attacker) ghostCell = ghost
  }
  // The ghost's plant takes the next plant id when it is placed.
  const named = (plant: number) => (plant === -1 ? world.stats.plantsPlaced : plant)
  const promise = (def: InsectDef, way: number[], walking: Insect | null): Promise | null => {
    const snip = snipOf(def)
    const dash = dashOf(def)
    if (!snip && !dash) return null
    const cuts = snip
      ? snipTargets(world, way, snip.every, ghostCell, walking ? walking.snipWait : 0).map((c) => ({
          at: c.at,
          plant: named(c.plant),
        }))
      : []
    let dashed: boolean[] | null = null
    if (dash) {
      if (!walking) dashed = dashedDue(way, world.cols, dash.minCells)
      else {
        // Indexed on the way from `to` on; shift it onto `way` when the way starts at `from`.
        const ahead = dashedWalking(world, walking, way, dash.minCells)
        dashed = way[0] === walking.to ? ahead : [false, ...ahead]
      }
    }
    return { way, cuts, dashed }
  }
  for (const insect of world.insects) {
    if (insect.hp <= 0) continue
    const way = ghost >= 0 ? walkerWay(world, insect, ghost) : walkerWay(world, insect)
    expect(way.length).toBeGreaterThan(0)
    const taken = promise(defs[insect.kind], way, insect)
    if (taken) watches.set(insect.id, watchOf(taken, insect.from))
  }
  const due = routes.map((route) => {
    const byKind = new Map<InsectId, Promise>()
    for (const kind of Object.keys(defs) as InsectId[]) {
      const taken = route ? promise(defs[kind], route.slice(), null) : null
      if (taken) byKind.set(kind, taken)
    }
    return byKind
  })
  return { watches, due }
}

function watchOf(promise: Promise, from: number): Watch {
  return { promise, cuts: [], stretches: [], reached: 0, from }
}

// --- what happened -------------------------------------------------------------------------------------

/** Steps once and books what every watched insect did, from the world and the events alone. */
function stepAndWatch(world: World, promised: Promises, commands: Command[] = []): SimEvent[] {
  const watches = promised.watches
  const before = new Map(
    world.insects.map((i) => [i.id, { cell: i.cell, from: i.from, snipWait: i.snipWait }]),
  )
  world.events.length = 0
  step(world, commands)
  const events = world.events.slice()
  const wilted = only(events, 'wilted').filter((e) => e.cause === 'snip')
  for (const insect of world.insects) {
    if (!before.has(insect.id)) {
      // Out of its burrow this tick: it takes the promise that was drawn for its burrow.
      const due = promised.due[insect.entrance]!.get(insect.kind)
      if (due) watches.set(insect.id, watchOf(due, -1))
    }
    const watch = watches.get(insect.id)
    if (!watch) continue
    const was = before.get(insect.id)
    const def = world.defs.insects[insect.kind]
    const at = watch.promise.way.indexOf(insect.cell)
    // The cells it walks are the way it was promised, in order.
    expect(at, `insect ${insect.id} left its way`).toBeGreaterThanOrEqual(watch.reached)
    watch.reached = at
    const snip = snipOf(def)
    if (snip) {
      // A snip happened when snipWait was set to `every` this tick (it cannot have been waiting at
      // `every` in the same cell and still be ready).
      const cut =
        insect.snipWait === snip.every && !(was && was.snipWait === snip.every && was.cell === insect.cell)
      const seen = wilted.filter((e) => e.insect === insect.id)
      expect(seen.length).toBeLessThanOrEqual(cut ? 1 : 0)
      if (cut) watch.cuts.push({ at, plant: seen[0]?.plant ?? null })
    }
    if (dashOf(def) && (!was || insect.from !== was.from) && insect.from !== watch.from) {
      // A stretch begun: the one from `from`, walked as it began, dashing or not.
      watch.stretches.push({ at: watch.promise.way.indexOf(insect.from), dashed: insect.dashing })
    }
  }
  return events
}

/** The cuts and charges seen so far are exactly the promised ones up to where the insect has got. */
function keptPromises(promised: Promises): number {
  let kept = 0
  for (const [id, watch] of promised.watches) {
    const promised = watch.promise.cuts.filter((c) => c.at <= watch.reached)
    expect(
      watch.cuts.map((c) => c.at),
      `the cells insect ${id} cut at`,
    ).toEqual(promised.map((c) => c.at))
    watch.cuts.forEach((c, k) => {
      if (c.plant !== null) expect(c.plant, `insect ${id}'s cut ${k}`).toBe(promised[k]!.plant)
    })
    for (const stretch of watch.stretches) {
      expect(stretch.at, `insect ${id} began a stretch off its way`).toBeGreaterThanOrEqual(0)
      expect(stretch.dashed, `insect ${id}, the stretch from index ${stretch.at}`).toBe(
        watch.promise.dashed![stretch.at]!,
      )
    }
    kept += watch.cuts.length + watch.stretches.length
  }
  return kept
}

/** Plays to the end of the wave (or `ticks`), keeping the promises taken now. */
function playOut(world: World, watches: Promises, ticks = 20000): SimEvent[] {
  const events: SimEvent[] = []
  for (let t = 0; t < ticks && world.phase === 'wave'; t++) events.push(...stepAndWatch(world, watches))
  keptPromises(watches)
  return events
}

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

// --- SNIPS: the Leafcutter's lane ----------------------------------------------------------------------

/** The bed of SNIPS: a 12 x 5 lane, burrow (0,2) to apple (11,2), one Leafcutter, then one ant. */
const snips = (over: Partial<LevelDef> = {}) =>
  drawLevel(['............', '............', 'E..........A', '............', '............'], {
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'tea', charges: 3 },
    ],
    waves: [wave('1L'), wave('1A')],
    ...over,
  })

describe('the scissors are the law: a snipper cuts exactly the plants snipTargets names', () => {
  it('SNIPS: with Lancegrass on (1,1), (5,1) and (10,3) the first and the last are cut, not the middle one', () => {
    const world = createWorld(snips())
    step(world, [place('lancegrass', 1, 1), place('lancegrass', 5, 1), place('lancegrass', 10, 3)])
    const every = abilityOf(TEST_DEFS.insects.leafcutter, 'snip')!.every
    expect(every).toBe(9)
    const due = snipTargets(world, world.routes[0]!, every)
    // (1,1) as it crosses into (1,2); then nine cells on, (10,3) from (10,2).
    expect(due).toEqual([
      { plant: 0, cell: 13, at: 1 },
      { plant: 2, cell: 46, at: 10 },
    ])
    const watches = promises(world)
    stepAndWatch(world, watches, [CALL])
    const events = playOut(world, watches)
    expect(only(events, 'wilted').map((e) => [e.plant, e.cause])).toEqual([
      [0, 'snip'],
      [2, 'snip'],
    ])
    expect(keptPromises(watches)).toBe(2)
  })

  it('walls placed in calm bend the way; the promise taken at the call is what is cut', () => {
    // Tough enough to walk past every attacker to the apple.
    const world = createWorld(snips({ waves: [{ ...wave('2L@3'), hpScale: 20 }, wave('1A')] }))
    // A fence that sends the trail up and over, with attackers along the detour.
    step(world, [
      place('bramblet', 3, 2),
      place('bramblet', 3, 3),
      place('bramblet', 3, 4),
      place('bramblet', 7, 0),
      place('bramblet', 7, 1),
      place('bramblet', 7, 2),
      place('lancegrass', 2, 0),
      place('coilvine', 4, 0),
      place('gumweed', 5, 2),
      place('lancegrass', 10, 4),
    ])
    const watches = promises(world)
    // Up and over the first fence, down and under the second: (2,0) is cut from (2,1); ready again nine
    // cells on, it cuts (10,4) from the next cell beside it. The Coilvine on (4,0) and the Gumweed on
    // (5,2) are passed while it waits.
    expect(watches.due[0]!.get('leafcutter')!.cuts).toEqual([
      { at: 3, plant: 6 },
      { at: 13, plant: 9 },
    ])
    const promised = 2
    stepAndWatch(world, watches, [CALL])
    playOut(world, watches)
    expect(keptPromises(watches)).toBe(2 * promised)
  })

  it('a wall placed mid-wave swaps the way: the promises under its ghost are what is cut from then on', () => {
    // An open bed whose shortest ways are many: a wall ahead of the snippers moves them onto another of
    // the same length (a longer one is refused: the detour cap is 0).
    const world = createWorld(
      drawLevel(['E.......', '........', '........', '........', '........', '.......A'], {
        waves: [wave('3L@2'), wave('1A')],
        appleBites: 99,
      }),
    )
    step(world, [place('lancegrass', 1, 1), place('coilvine', 5, 4), place('lancegrass', 6, 2)])
    let watches = promises(world)
    stepAndWatch(world, watches, [CALL])
    let walls = 0
    for (let t = 0; t < 4000 && world.phase === 'wave'; t++) {
      if (t % 45 === 30) {
        // Ahead of the first walker still listed: a cell of its way two or three cells on.
        const lead = world.insects.find((i) => i.hp > 0)
        const way = lead ? walkerWay(world, lead) : []
        const cell = way[2 + (t % 2)]
        if (cell !== undefined && checkPlace(world, 'bramblet', cell % 8, Math.floor(cell / 8)).ok) {
          keptPromises(watches)
          watches = promises(world, cell, 'bramblet')
          stepAndWatch(world, watches, [place('bramblet', cell % 8, Math.floor(cell / 8))])
          walls += 1
          continue
        }
      }
      stepAndWatch(world, watches)
    }
    keptPromises(watches)
    expect(walls).toBeGreaterThanOrEqual(2)
  })

  it('an attacker grown mid-wave ahead of a walking Leafcutter takes the mark at once, and is cut', () => {
    const world = createWorld(snips())
    step(world, [place('lancegrass', 1, 1), place('bramblet', 6, 1)])
    step(world, [CALL])
    // Past (1,1), waiting nine cells: the next ready cell is (10,2).
    while (world.insects[0]!.cell !== 2 * 12 + 3) step(world)
    const snipper = world.insects[0]!
    expect(snipper.snipWait).toBe(7)
    const before = snipTargets(world, walkerWay(world, snipper), 9, -1, snipper.snipWait)
    expect(before).toEqual([])
    // A Lancegrass placed beside (10,2), ahead of it: marked at once, on the walker's own count.
    const ghost = 3 * 12 + 10
    const promised = promises(world, ghost, 'lancegrass')
    expect(promised.watches.get(snipper.id)!.promise.cuts).toEqual([{ at: 7, plant: 2 }])
    stepAndWatch(world, promised, [place('lancegrass', 10, 3)])
    playOut(world, promised)
    expect(keptPromises(promised)).toBe(1)
  })
})

// --- CHARGE: the Rhinoceros Beetle's straight ----------------------------------------------------------

/**
 * The bed of CHARGE: burrow (0,0) heading south, a rock at (0,3), the apple at (5,4). Two cells south,
 * east along the whole of row 2, then south: the six-cell middle straight is the only one of four.
 */
const charge = (over: Partial<LevelDef> = {}): LevelDef => ({
  id: 'charge',
  name: 'Charge',
  blurb: '',
  area: 1,
  cols: 6,
  rows: 5,
  terrain: ['......', '......', '......', '#.....', '......'],
  entrances: [{ x: 0, y: 0, heading: 2 }],
  apple: { x: 5, y: 4 },
  startDew: 1000,
  appleBites: 20,
  plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'fire', charges: 1 },
  ],
  allowRush: true,
  waves: [wave('1H'), wave('1A')],
  crispBites: 17,
  ...over,
})

describe('the rails are the law: a dasher charges exactly the straights dashRuns names', () => {
  it('CHARGE: only the six-cell middle straight, (0,2) to (5,2), is charged', () => {
    const world = createWorld(charge())
    expect(world.routes[0]).toEqual([0, 6, 12, 13, 14, 15, 16, 17, 23, 29])
    expect(dashRuns(world.routes[0]!, world.cols, 4)).toEqual([{ from: 2, to: 7 }])
    const watches = promises(world)
    stepAndWatch(world, watches, [CALL])
    const events = playOut(world, watches)
    expect(only(events, 'dashStarted')).toEqual([
      { type: 'dashStarted', insect: 0, x: 0.5, y: 2.5, heading: 1, cells: 6 },
    ])
    expect(only(events, 'dashEnded')).toEqual([{ type: 'dashEnded', insect: 0, x: 5.5, y: 2.5 }])
    // Nine stretches walked, each as promised.
    expect(keptPromises(watches)).toBe(9)
  })

  it('walls placed in calm make new straights; the rails taken at the call are what is charged', () => {
    const world = createWorld(
      drawLevel(['E.........', '..........', '..........', '..........', '.........A'], {
        waves: [wave('2H@4'), wave('1A')],
      }),
    )
    step(world, [
      place('bramblet', 1, 0),
      place('bramblet', 1, 1),
      place('bramblet', 1, 2),
      place('bramblet', 1, 3),
      place('bramblet', 6, 4),
      place('bramblet', 6, 3),
      place('bramblet', 6, 2),
    ])
    const watches = promises(world)
    const runs = dashRuns(world.routes[0]!, world.cols, 4)
    expect(runs.length).toBeGreaterThanOrEqual(2)
    stepAndWatch(world, watches, [CALL])
    playOut(world, watches)
    expect(keptPromises(watches)).toBeGreaterThanOrEqual(2 * 12)
  })

  it('a wall placed mid-wave breaks up a straight: the rails under its ghost are what is charged', () => {
    const world = createWorld(
      drawLevel(['E.........', '..........', '..........', '..........', '.........A'], {
        waves: [wave('3H@3'), wave('1A')],
        appleBites: 99,
      }),
    )
    let watches = promises(world)
    stepAndWatch(world, watches, [CALL])
    let walls = 0
    for (let t = 0; t < 8000 && world.phase === 'wave'; t++) {
      if (t % 70 === 50) {
        const lead = world.insects.find((i) => i.hp > 0)
        const way = lead ? walkerWay(world, lead) : []
        const cell = way[3]
        if (cell !== undefined && checkPlace(world, 'bramblet', cell % 10, Math.floor(cell / 10)).ok) {
          keptPromises(watches)
          watches = promises(world, cell, 'bramblet')
          stepAndWatch(world, watches, [place('bramblet', cell % 10, Math.floor(cell / 10))])
          walls += 1
          continue
        }
      }
      stepAndWatch(world, watches)
    }
    keptPromises(watches)
    expect(walls).toBeGreaterThanOrEqual(2)
  })
})

// --- random beds ---------------------------------------------------------------------------------------

/**
 * Snippers and dashers that never die and cut and charge often: the Leafcutter ready every 3 cells, an
 * ant that snips every cell, the beetle dashing any straight of 3, a Rove Beetle dashing any straight of
 * 2. Hp so high that nothing dies, so every promise runs to the apple.
 */
const BUSY: GameDefs = {
  ...TEST_DEFS,
  insects: {
    ...TEST_DEFS.insects,
    leafcutter: {
      ...TEST_DEFS.insects.leafcutter,
      hp: 1e9,
      abilities: [{ kind: 'snip', duration: 3, every: 3 }],
    },
    ant: { ...TEST_DEFS.insects.ant, hp: 1e9, abilities: [{ kind: 'snip', duration: 1, every: 1 }] },
    rhino: {
      ...TEST_DEFS.insects.rhino,
      hp: 1e9,
      abilities: [{ kind: 'unslowable' }, { kind: 'dash', minCells: 3, speed: 3 }],
    },
    rove: { ...TEST_DEFS.insects.rove, hp: 1e9, abilities: [{ kind: 'dash', minCells: 2, speed: 4 }] },
  },
}

const ATTACKERS: readonly PlantId[] = ['lancegrass', 'coilvine', 'gumweed', 'bramblet', 'bramblet']

function randomBed(rng: Rng): World {
  const cols = 9 + nextInt(rng, 4)
  const rows = 6 + nextInt(rng, 3)
  const lines = Array.from({ length: rows }, () => '.'.repeat(cols).split(''))
  lines[nextInt(rng, rows)]![0] = 'E'
  lines[nextInt(rng, rows)]![cols - 1] = 'A'
  if (nextInt(rng, 2) === 0) lines[0]![1 + nextInt(rng, cols - 2)] = 'E'
  const world = createWorld(
    drawLevel(
      lines.map((l) => l.join('')),
      {
        startDew: 100000,
        appleBites: 999,
        waves: [wave('3L@1.7', '2H@2.3+1', '2A@2+2', '2R@3+0.5'), wave('1P')],
      },
    ),
    1,
    BUSY,
  )
  // A maze in calm: walls and attackers wherever the maze rule lets them stand.
  for (let k = 0; k < 40; k++) {
    const plant = ATTACKERS[nextInt(rng, ATTACKERS.length)]!
    const x = nextInt(rng, cols)
    const y = nextInt(rng, rows)
    if (checkPlace(world, plant, x, y).ok) step(world, [place(plant, x, y)])
  }
  return world
}

describe('the previews hold on random beds, with walls placed in calm and during the wave', () => {
  let walls = 0
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))('bed %i', (seed) => {
    const rng = createRng(seed * 7919)
    const world = randomBed(rng)
    let watches = promises(world)
    stepAndWatch(world, watches, [CALL])
    let kept = 0
    for (let t = 0; t < 30000 && world.phase === 'wave'; t++) {
      // Now and then a wall where the maze rule allows it mid-wave: on some walker's way, or anywhere.
      if (nextInt(rng, 40) === 0) {
        const walking = world.insects.filter((i) => i.hp > 0)
        const lead = walking[nextInt(rng, walking.length + 1)]
        const way = lead ? walkerWay(world, lead) : []
        const cell =
          way.length > 2 ? way[1 + nextInt(rng, way.length - 2)]! : nextInt(rng, world.cols * world.rows)
        const x = cell % world.cols
        const y = Math.floor(cell / world.cols)
        if (checkPlace(world, 'bramblet', x, y).ok) {
          kept += keptPromises(watches)
          watches = promises(world, cell, 'bramblet')
          stepAndWatch(world, watches, [place('bramblet', x, y)])
          walls += 1
          continue
        }
      }
      stepAndWatch(world, watches)
    }
    kept += keptPromises(watches)
    expect(world.phase).not.toBe('wave')
    expect(kept).toBeGreaterThan(10)
  })

  it('and those beds saw walls placed mid-wave', () => {
    expect(walls).toBeGreaterThan(24)
  })
})
