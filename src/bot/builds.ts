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
   * Attackers only, never on the default trail, never changing a route length. Hand-authored; on
   * Rockery it is the reasonable build's own attackers, bought in the same calms.
   */
  noMaze: Build
  /**
   * The strongest no-maze build the search found (a Coilvine cluster where the trails end, tuned to
   * the greedy bonuses). Played and shown next to noMaze, not gated: see the notes of gates.ts.
   */
  noMazeFound?: Build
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
    noMaze: {
      kind: 'noMaze',
      routes: [13, 13],
      script: script('noMaze', ['C2,0 C2,6', '', 'L7,3', 'C9,4', 'L4,4', 'C3,2', 'L2,8 L8,6']),
    },
    noMazeFound: {
      kind: 'noMaze',
      routes: [13, 13],
      script: script('noMaze (search)', ['C2,0 C2,6', '', 'L8,3', 'C9,5', 'L4,4', 'C3,2', 'L7,4 L7,6']),
    },
    reasonable: {
      kind: 'reasonable',
      routes: [21, 15],
      script: script('reasonable', [
        'B5,0 B5,1 B5,2 L7,6 C7,7 B9,8',
        '',
        '9,8>L',
        'L8,3',
        'C9,5',
        'L4,7',
        'C9,7',
      ]),
    },
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [27, 31],
      script: script('lanceOnly', [
        'L8,6 B10,3 L9,4',
        'L4,7 B7,7',
        'B3,8',
        'L4,6 B7,2',
        'L8,5',
        'B3,1 L8,0',
        'L6,0 L0,4',
      ]),
    },
    alternative: {
      kind: 'alternative',
      routes: [13, 13],
      script: script('alternative', ['L10,7 L10,1', 'C8,2', '', 'C8,4', 'C8,6', 'L9,2', 'L9,8 L7,1']),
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
        '.............',
        'BBBBB###BBBB.',
        '.............',
        '.BBBBBBBBBBBB',
        '.............',
      ]),
    },
    // The reasonable build's attackers (3 Coilvine, 6 Lancegrass, 2 Gumweed) in the calms it buys them,
    // beside the default trails: Coilvines where both trails end, Lancegrass across the trails (off the
    // trail a Lancegrass can never look down a straight), Gumweed under the Coilvines. The 50 dew of
    // walls stay in the bank.
    noMaze: {
      kind: 'noMaze',
      routes: [15, 15],
      script: script('noMaze', [
        'C6,8 L3,7',
        'L9,7',
        '',
        'G5,8 L2,5',
        'C7,8',
        'L10,5 C4,8',
        'G8,8 L9,6',
        'L1,5',
      ]),
    },
    noMazeFound: {
      kind: 'noMaze',
      routes: [15, 15],
      script: script('noMaze (search)', [
        'C6,8 C5,8 C7,8',
        '',
        'L3,7',
        '',
        'C4,8 C11,3',
        'L10,7 L1,5',
        'L9,6 L4,4',
        'G2,8 L10,5',
      ]),
    },
    reasonable: {
      kind: 'reasonable',
      routes: [19, 23],
      script: script('reasonable', [
        'B0,3 B1,3 B11,3 B12,3 B7,3 C6,4 L5,1',
        'L4,5',
        '',
        'G6,3 L8,4',
        'C7,8',
        'L8,8 C9,6',
        'G9,7 L5,7',
        'L6,2',
      ]),
    },
    // Found by search from Lancegrass and Bramblets only: one long shared fold on the west side.
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [17, 27],
      script: script('lanceOnly', [
        'L7,9 L3,5 L0,7 B5,7 B3,4 B6,8',
        '',
        'L4,6',
        'L2,9',
        'L1,8',
        'L0,1 L1,3',
        'L4,0',
      ]),
    },
    // Two flanks: a Lancegrass on each edge column turns its trail inward along row 4, round a Coilvine
    // hook at (1,3) and (11,3); the centre gap is walled so neither trail can be pulled through it.
    alternative: {
      kind: 'alternative',
      routes: [15, 15],
      script: script('alternative', [
        'L0,5 L12,5 C1,3',
        '',
        'L5,4',
        'C7,8 B5,3 B6,3',
        'B7,3 C5,8',
        'L8,4 C11,3',
        'L6,7 L4,2',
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
