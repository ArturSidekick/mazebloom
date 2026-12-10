/**
 * Hand-authored build scripts per level: the bots the balance gates are judged on.
 */
import { PLANTS } from '../data/plants.ts'
import { createWorld, step } from '../sim/index.ts'
import type { LevelDef, PlantId, World } from '../sim/types.ts'
import { checkPurchase, describePurchase, totalDew, type BuildScript, type Purchase } from './play.ts'

const KINDS: Record<string, PlantId> = { B: 'bramblet', L: 'lancegrass', C: 'coilvine', G: 'gumweed' }

/**
 * Compact purchase notation, in the spirit of the wave notation:
 *
 *   'L3,5'    plant a Lancegrass on cell (3, 5)      (B Bramblet, L Lancegrass, C Coilvine, G Gumweed)
 *   '4,4>L'   grow the Bramblet on (4, 4) into a Lancegrass
 *   '-4,4'    sell the plant on (4, 4)
 */
export function purchase(text: string): Purchase {
  const m = /^([BLCG]|-)?(\d+),(\d+)(?:>([LCG]))?$/.exec(text)
  if (!m) throw new Error(`bad purchase "${text}"`)
  const x = Number(m[2])
  const y = Number(m[3])
  if (m[4] !== undefined && m[1] === undefined) return { type: 'grow', x, y, into: KINDS[m[4]]! }
  if (m[1] === '-' && m[4] === undefined) return { type: 'sell', x, y }
  if (m[1] !== undefined && m[1] !== '-' && m[4] === undefined) {
    return { type: 'place', plant: KINDS[m[1]]!, x, y }
  }
  throw new Error(`bad purchase "${text}"`)
}

const CODES: Record<PlantId, string> = { bramblet: 'B', lancegrass: 'L', coilvine: 'C', gumweed: 'G' }

/** A script back in the notation of script(): one string per calm. */
export function notation(build: BuildScript): string[] {
  return build.calms.map((calm) =>
    calm
      .map((p) =>
        p.type === 'place'
          ? `${CODES[p.plant]}${p.x},${p.y}`
          : p.type === 'grow'
            ? `${p.x},${p.y}>${CODES[p.into]}`
            : `-${p.x},${p.y}`,
      )
      .join(' '),
  )
}

/** A script from one string per calm, purchases separated by spaces ('' buys nothing). */
export function script(name: string, calms: string[]): BuildScript {
  return {
    name,
    calms: calms.map((line) =>
      line
        .split(' ')
        .filter((word) => word !== '')
        .map(purchase),
    ),
  }
}

/** Bramblets on every 'B' of a map drawn like the level's terrain, bought row by row in the first calm. */
export function walls(name: string, map: string[]): BuildScript {
  const first: Purchase[] = []
  map.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === 'B') first.push({ type: 'place', plant: 'bramblet', x, y })
    }
  })
  return { name, calms: [first] }
}

/** The first third of a script's purchases (rounded down, at least one), in their calms; then nothing. */
export function lazyOf(build: BuildScript): BuildScript {
  let left = Math.max(1, Math.floor(build.calms.reduce((n, calm) => n + calm.length, 0) / 3))
  const calms: Purchase[][] = []
  for (const calm of build.calms) {
    const kept = calm.slice(0, left)
    left -= kept.length
    calms.push(kept)
  }
  return { name: 'lazy', calms }
}

/**
 * The same script with every purchase one calm later: nothing stands in wave 1. What was meant for the
 * calm before the last wave has no later calm to move to and is never bought.
 */
export function lateOf(build: BuildScript, waves: number): BuildScript {
  return { name: 'late', calms: [[], ...build.calms].slice(0, waves) }
}

// --- the registry ----------------------------------------------------------------------------------------

export type BuildKind =
  'none' | 'wallsOnly' | 'noMaze' | 'reasonable' | 'lanceOnly' | 'alternative' | 'tutorial'

export interface Build {
  kind: BuildKind
  script: BuildScript
  /** Steps from each entrance to the apple once everything stands; checkBuild holds the script to it. */
  routes: number[]
}

export interface LevelBuilds {
  /** No plants at all. */
  none: Build
  /** The longest Bramblet maze I could draw; played with 150 % of the level's total dew up front. */
  wallsOnly: Build
  /**
   * Attackers only, never on the default trail, never changing a route length. Hand-authored: what a
   * player who refuses to build a maze would plant.
   */
  noMaze: Build
  /**
   * The strongest no-maze build the search found. Gate G1 judges it next to noMaze, and it has to be
   * searched again after every data change: the command is in the header of gates.ts.
   */
  noMazeFound: Build
  /** A sensible mixed build a thoughtful first-time player could find from the level blurb. */
  reasonable: Build
  /** The best Lancegrass + Bramblet build found (levels with a Coilvine only). */
  lanceOnly?: Build
  /** A second, differently shaped winning layout. */
  alternative?: Build
  /** What the tutorial walks a new player through (First Furrow only). */
  tutorial?: Build[]
}

const NONE: Build = { kind: 'none', script: script('none', []), routes: [] }

export const BUILDS: Record<string, LevelBuilds> = {
  'first-furrow': {
    none: { ...NONE, routes: [8] },
    wallsOnly: {
      kind: 'wallsOnly',
      routes: [32],
      script: walls('wallsOnly', [
        '...B#....',
        '.B.B..B..',
        '.B.B#.B..',
        '.B.B#.B..',
        '.B.B..B..',
        '.B.B#.B..',
        '.B.B#.B..',
        '.B.B#.B..',
        '.B....B..',
      ]),
    },
    noMaze: { kind: 'noMaze', routes: [8], script: script('noMaze', ['L1,3 L2,5', 'L3,3', 'L5,5']) },
    // Every one of 20 searches ends within four bites of this one: there is nothing to find here.
    noMazeFound: {
      kind: 'noMaze',
      routes: [8],
      script: script('noMaze (search)', ['L3,6', 'L3,2', '', 'L1,8', 'L7,7', 'L7,3']),
    },
    reasonable: {
      kind: 'reasonable',
      routes: [14],
      script: script('reasonable', ['B4,4 L3,5', '4,4>L', 'L8,5', 'L2,1', 'L8,0', 'L3,0']),
    },
    tutorial: [
      { kind: 'tutorial', routes: [14], script: script('tutorial', ['B4,4 L3,5', '4,4>L', 'L8,5']) },
      { kind: 'tutorial', routes: [14], script: script('tutorial+', ['B4,4 L3,5', '4,4>L', 'L8,5', 'L2,1']) },
    ],
  },
  'twin-burrows': {
    none: { ...NONE, routes: [13, 13] },
    wallsOnly: {
      kind: 'wallsOnly',
      routes: [45, 39],
      script: walls('wallsOnly', [
        '.B....B...#',
        '.B.B..B.B..',
        '.B.B..B.B..',
        '.B.B.~~.B..',
        '.B.B.~~.B..',
        '.B.B.~~.B..',
        '.B.B..B.B..',
        '.B.B..B.B..',
        '...B....B.#',
      ]),
    },
    // Lancegrass in the middle rows, where one plant reaches both trails, and Coilvines inside the two
    // corners by the apple. The purse opens with two Lancegrass, not three.
    noMaze: {
      kind: 'noMaze',
      routes: [13, 13],
      script: script('noMaze', ['L2,4 L8,4', 'L4,4', 'C9,2', 'C9,6', 'L7,4', 'C9,3', 'L3,4 C9,5']),
    },
    // The plateau of 20 searches and two more rounds from the best (the second found nothing):
    // Lancegrass on the pond rows, where one plant reaches both trails, then Coilvines late.
    noMazeFound: {
      kind: 'noMaze',
      routes: [13, 13],
      script: script('noMaze (search)', ['L7,4 L9,5', 'L8,6', '', 'L7,3', 'L3,4 L5,0', 'C9,2', 'C1,6 C1,2']),
    },
    // "Bring the trails together": a hedge from the top edge to the pond sends the north trail round
    // the pond's foot, a Lancegrass on the south trail lifts it onto the same row, and both walk into a
    // pocket east of the pond: a Lancegrass looking down every straight, Coilvines inside the last turn.
    reasonable: {
      kind: 'reasonable',
      routes: [19, 15],
      script: script('reasonable', [
        'B5,0 L5,1 B5,2 L4,7 B8,6',
        '',
        'C8,5',
        '8,6>L B8,7 B8,8',
        'C8,4',
        'L7,2',
        'C3,5',
      ]),
    },
    // The strongest Lancegrass + Bramblet build found (the search is in the header of gates.ts; two
    // rounds from the best, the second found nothing): a long maze made of Lancegrass. It spends every
    // drop the moment it has it, and still cannot stop the Shield Bugs of waves 4 and 5.
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [27, 31],
      script: script('lanceOnly', [
        'B8,8 L8,1 L10,3',
        '',
        'L7,7 B2,4 B8,5',
        'L9,4',
        'L7,2 B6,6 B9,6',
        'L3,0 L4,5',
        'L1,1 L6,0',
      ]),
    },
    // The mirror idea with a shorter pocket: the hedge runs from the pond to the bottom edge, the south
    // trail climbs round the pond's head, and Coilvines stand inside both turns of the last corner.
    alternative: {
      kind: 'alternative',
      routes: [13, 17],
      script: script('alternative', [
        'B5,6 B5,7 B5,8 L4,1 L9,2',
        '',
        'C7,3',
        'L8,5',
        'C9,3',
        'C3,3',
        'L10,3 C7,1',
      ]),
    },
  },
  rockery: {
    none: { ...NONE, routes: [15, 15] },
    wallsOnly: {
      kind: 'wallsOnly',
      routes: [63, 51],
      script: walls('wallsOnly', [
        '.............',
        'BBBBBBBBBBBB.',
        '.............',
        '.B###BBB###BB',
        '.............',
        'BBBBBBBBBBBB.',
        '.............',
        '.BBBBBBBBBBBB',
        '.....###.....',
        '.............',
      ]),
    },
    // Coilvines inside the two bottom corners, Lancegrass where an arm crosses a trail twice (down the
    // edge column and along the bottom row), Gumweed under the Coilvines.
    noMaze: {
      kind: 'noMaze',
      routes: [15, 15],
      script: script('noMaze', [
        'C1,8 C11,8 L3,6',
        '',
        'L9,6',
        'C1,5',
        'C11,5',
        'L4,7',
        'L8,7',
        'G2,8 G10,8',
      ]),
    },
    // The plateau of 20 searches and two more rounds from the best (the second found nothing): a
    // Coilvine in each bottom corner, Lancegrass across the upper lanes, one Gumweed.
    noMazeFound: {
      kind: 'noMaze',
      routes: [15, 15],
      script: script('noMaze (search)', [
        'L2,5 C11,8 L4,7',
        '',
        'L8,6',
        'L9,7',
        'C11,0 L3,4',
        'G3,8 L10,5',
        'C1,8 L10,4',
        'C1,0 C4,8',
      ]),
    },
    // The strongest Lancegrass + Bramblet build found (two rounds from the best, the second found
    // nothing). Lancegrass scratches a Shield Bug for 3 a thrust, so those of waves 4 and 5 walk in.
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [23, 25],
      script: script('lanceOnly', [
        'L1,3 L5,5 B1,2 L7,9 B12,1 B0,2 B7,5',
        '',
        'L1,9',
        'L2,7',
        'B4,8 B0,6 L3,8',
        'L6,1 L0,4 B6,3',
        'L1,0 L4,2',
        'L12,9 L5,6 B9,9 L9,6',
      ]),
    },
    // The same funnel folded the other way: the Bramblet stands east of the apple, so the lane runs
    // round the lower bar's west end. The waves are not mirrored, so this is a different fight.
    alternative: {
      kind: 'alternative',
      routes: [19, 21],
      script: script('alternative', [
        'B0,3 B1,3 B11,3 B12,3 B7,9 L6,2 C4,8',
        'L2,7',
        '',
        'G4,6',
        'C6,4',
        'L8,7 C6,6',
        'L3,6 C2,8',
        'L2,9',
      ]),
    },
    // "Funnel both trails into one fold": four Bramblets close the outer gaps of the upper bars, so both
    // trails come in through the middle, and one more beside the apple sends them all round the lower
    // bar's east end. A Coilvine stands inside that last U-turn with a Gumweed over it, a Lancegrass
    // looks down each straight, and more Coilvines stand between the two lanes.
    reasonable: {
      kind: 'reasonable',
      routes: [21, 19],
      script: script('reasonable', [
        'B0,3 B1,3 B11,3 B12,3 B5,9 L6,2 C8,8',
        'L10,7',
        '',
        'G8,6',
        'C6,4',
        'L4,7 C6,6',
        'L9,6 C10,8',
        'L10,9',
      ]),
    },
  },
}

/** Dew the walls-only bot may spend: one and a half times everything the level can ever pay out. */
export function wallBudget(level: LevelDef): number {
  return Math.floor(totalDew(level) * 1.5)
}

function routeSteps(world: World): number[] {
  return world.routes.map((route) => route.length - 1)
}

/**
 * Holds a script to what it claims to be: every purchase legal in order (dew aside), the routes it
 * intends, and the limits of its kind. Returns the problems found, empty when it is sound.
 */
export function checkBuild(level: LevelDef, build: Build): string[] {
  const problems: string[] = []
  const world = createWorld({ ...level, startDew: 1_000_000 })
  const plain = routeSteps(world)
  const trail = new Set<number>()
  for (const route of world.routes) for (const cell of route) trail.add(cell)
  const { kind } = build
  let cost = 0

  for (const [calm, purchases] of build.script.calms.entries()) {
    for (const p of purchases) {
      const what = `${describePurchase(p)} before wave ${calm + 1}`
      const verdict = checkPurchase(world, p)
      if (verdict !== 'ok') {
        problems.push(`cannot ${what}: ${verdict}`)
        return problems
      }
      const plant = p.type === 'place' ? p.plant : p.type === 'grow' ? p.into : null
      if (kind === 'none') problems.push(`buys something: ${what}`)
      if (kind === 'wallsOnly' && plant !== 'bramblet') problems.push(`not a Bramblet: ${what}`)
      if (kind === 'lanceOnly' && plant !== null && plant !== 'bramblet' && plant !== 'lancegrass') {
        problems.push(`neither Lancegrass nor Bramblet: ${what}`)
      }
      if (kind === 'noMaze') {
        if (p.type !== 'place' || PLANTS[p.plant].wall) problems.push(`not a planted attacker: ${what}`)
        if (trail.has(p.y * level.cols + p.x)) problems.push(`on the default trail: ${what}`)
      }
      const before = world.dew
      step(world, [p])
      world.events.length = 0
      cost += before - world.dew
      if (kind === 'noMaze' && routeSteps(world).join() !== plain.join()) {
        problems.push(`changes the route to ${routeSteps(world).join(' / ')}: ${what}`)
      }
    }
  }
  if (build.script.calms.length > level.waves.length) problems.push('has more calms than the level has waves')
  if (routeSteps(world).join() !== build.routes.join()) {
    problems.push(`routes are ${routeSteps(world).join(' / ')} steps, meant ${build.routes.join(' / ')}`)
  }
  if (kind === 'wallsOnly' && cost > wallBudget(level)) {
    problems.push(`costs ${cost}, over the budget of ${wallBudget(level)}`)
  }
  return problems
}
