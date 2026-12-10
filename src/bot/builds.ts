/**
 * Hand-authored build scripts per level: the bots the balance gates are judged on.
 */
import { PLANTS } from '../data/plants.ts'
import { createWorld, step } from '../sim/index.ts'
import type { BonusId, LevelDef, PlantId, World } from '../sim/types.ts'
import {
  checkPurchase,
  describePurchase,
  totalDew,
  type BuildScript,
  type Drop,
  type Purchase,
  type Tactics,
} from './play.ts'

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

const BONUS_CODES: Record<string, BonusId> = { S: 'spray', F: 'fire' }

/**
 * Hand-timed bonus drops in compact notation, separated by spaces:
 *
 *   'F2@430:12,2'    fire, 430 ticks after wave 2 was called, on cell (12, 2)      (S spray, F fire)
 *
 * Waves are numbered from 1 here, as everywhere a person reads them.
 */
export function drops(text: string): Drop[] {
  return text
    .split(' ')
    .filter((word) => word !== '')
    .map((word) => {
      const m = /^([SF])(\d+)@(\d+):(\d+),(\d+)$/.exec(word)
      if (!m) throw new Error(`bad drop "${word}"`)
      return {
        wave: Number(m[2]) - 1,
        t: Number(m[3]),
        bonus: BONUS_CODES[m[1]!]!,
        x: Number(m[4]),
        y: Number(m[5]),
      }
    })
}

/** Drops back in the notation of drops(). */
export function dropNotation(list: Drop[]): string {
  return list.map((d) => `${d.bonus === 'fire' ? 'F' : 'S'}${d.wave + 1}@${d.t}:${d.x},${d.y}`).join(' ')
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
  'none' | 'wallsOnly' | 'noMaze' | 'reasonable' | 'lanceOnly' | 'alternative' | 'tutorial' | 'frugal'

export interface Build {
  kind: BuildKind
  script: BuildScript
  /** Steps from each entrance to the apple once everything stands; checkBuild holds the script to it. */
  routes: number[]
  /**
   * How an experienced player plays it (play.ts): buying during fights, a tail rush, hand-timed drops.
   * A build with tactics is one flat list in calms[0], bought in order as the dew comes in.
   */
  tactics?: Tactics
  /**
   * What the sample did with its own drops, on the data its drops were timed on: a won game, every
   * drop made. Hand-timed drops go stale with any data change, and a stale sample quietly proves
   * nothing, so gates.test.ts replays every sample that carries a record and holds it to it. Whoever
   * re-times the drops records the new game here, in the same edit.
   */
  found?: { bitesLeft: number; hash: number }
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
  /**
   * Named no-maze samples that once broke gate G1, each with the tactics it was found with (the two
   * exploit hunts of December 2026 and what the searches found between them). G1 judges every one, for
   * good: by policy like any no-maze build, and as found, with its own drops, against the sensible band.
   */
  exploits?: Build[]
  /** The strongest Bramblet-only maze the search found; G4 judges it next to wallsOnly. */
  wallsFound?: Build
  /** Named Bramblet-only mazes that once outlived wave 3 (the exploit hunt); G4 judges every one. */
  wallExploits?: Build[]
  /**
   * The cheapest maze found that keeps nearly every bite without bonuses: what a flawless game costs.
   * Played and printed as a note of the gate table, never judged (gates.ts, G2).
   */
  frugal?: Build
  /** Named cheap mazes from exploit hunts: played and noted next to frugal, for good. */
  cheapSamples?: Build[]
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
    // The strongest of 6 joint searches (list, mid-wave buying, hand-timed sprays; 40,000 games each, from
    // the hunt's list and from nothing): all six end within one bite of each other.
    noMazeFound: {
      kind: 'noMaze',
      routes: [8],
      script: script('noMaze (search)', ['L3,0 L2,7 L2,2 L1,2 L7,0 L5,7 L6,6']),
      tactics: { midWave: true, drops: drops('S2@657:4,3 S3@266:2,4 S4@285:4,5') },
    },
    exploits: [
      {
        kind: 'noMaze',
        routes: [8],
        script: script('noMaze (hunt 409)', ['L1,2 L3,0 L6,0 L5,7 L5,3 L6,7 L2,8 L7,6']),
        tactics: { midWave: true, drops: drops('S2@529:1,4 S3@290:5,4 S4@325:5,5') },
      },
      {
        kind: 'noMaze',
        routes: [8],
        script: script('noMaze (search, calm only)', ['L7,7 L3,6 L3,3 L1,6 L2,0']),
        tactics: { drops: drops('S2@431:2,4 S3@327:4,4 S4@331:5,3') },
      },
    ],
    wallsFound: {
      kind: 'wallsOnly',
      routes: [16],
      script: script('wallsOnly (search)', [
        'B1,6 B5,8 B5,1 B0,5 B6,5 B3,0 B7,6 B0,7 B0,1 B6,3 B3,5 B0,6 B6,7 B7,8 B3,7 B6,1 B8,5 B4,8 B2,3 B2,5 B2,8 B2,1 B6,4 B2,4',
      ]),
      tactics: { drops: drops('S2@820:4,3 S3@261:2,3') },
    },
    wallExploits: [
      {
        kind: 'wallsOnly',
        routes: [14],
        script: script('wallsOnly (hunt 291)', [
          'B5,8 B1,0 B8,7 B8,0 B6,3 B1,3 B1,2 B8,5 B1,4 B7,1 B0,5 B4,8 B8,1 B5,6 B6,2 B5,2 B3,1 B1,8 B3,2',
        ]),
        tactics: { drops: drops('S2@685:1,1 S3@321:1,2') },
      },
    ],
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
    // The strongest of 10 joint searches (list, mid-wave buying, tail rush, hand-timed drops; from the
    // hunt's lists and from nothing): seven end on this score, and a round from it found nothing better.
    noMazeFound: {
      kind: 'noMaze',
      routes: [13, 13],
      script: script('noMaze (search)', ['L7,5 C9,2 C9,6 C2,0 L8,4 L7,3 C7,8 L3,2 C2,8 L1,4 C8,8 L2,2 L0,3']),
      tactics: { midWave: true, rushBelow: 3, drops: drops('F2@269:4,8 F4@510:4,7 S5@700:8,7 S7@312:3,7') },
    },
    exploits: [
      {
        kind: 'noMaze',
        routes: [13, 13],
        script: script('noMaze (hunt 301)', [
          'L7,4 C9,2 C9,6 L7,5 C2,2 C4,0 C1,8 L1,2 C9,8 L5,0 L2,0 C6,2 L8,5',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 1,
          drops: drops('F2@547:9,6 F4@811:10,4 S5@151:2,8 S7@428:4,7'),
        },
      },
      {
        kind: 'noMaze',
        routes: [13, 13],
        script: script('noMaze (hunt 805)', ['L7,4 C9,2 C9,6 L8,3 C2,2 L7,5 C5,8 L4,8 C1,0']),
        tactics: { drops: drops('F2@359:5,7 F4@835:10,5 S5@701:9,6 S7@511:5,1') },
      },
      {
        kind: 'noMaze',
        routes: [13, 13],
        script: script('noMaze (search, calm only)', ['C9,2 L7,4 C9,6 C1,0 L7,5 C8,8 L4,2 C1,8 L3,0']),
        tactics: { drops: drops('S3@482:4,7 F4@608:6,7 S5@763:9,6 S7@519:7,7') },
      },
      // The second hunt, on the data of round 2 (its drops are timed on this data, so it stands as it
      // was found): the list that broke the old line of 6, with what it did then. Left to a bonus
      // policy it lost by wave 4.
      {
        kind: 'noMaze',
        routes: [13, 13],
        script: script('noMaze (hunt2 20277)', [
          'L8,3 L7,4 L6,6 L7,5 C3,2 C8,8 C9,2 C7,8 L7,2 L4,3 C1,6 L5,0 C2,8',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 2,
          drops: drops('F3@709:5,1 F4@827:10,4 S5@313:3,1 S7@498:7,2'),
        },
        found: { bitesLeft: 7, hash: 2559151973 },
      },
    ],
    wallsFound: {
      kind: 'wallsOnly',
      routes: [19, 17],
      script: script('wallsOnly (search)', [
        'B3,2 B8,1 B8,5 B7,1 B7,4 B5,0 B8,8 B0,0 B10,2 B2,3 B6,7 B6,1 B2,1 B3,5 B0,6 B1,8 B9,5 B8,3 B3,0 B1,4 B8,7 B5,1 B6,8 B4,1 B2,7 B0,8 B10,6 B7,0',
      ]),
      tactics: { drops: drops('S3@482:5,3 F3@1007:5,2') },
    },
    wallExploits: [
      {
        kind: 'wallsOnly',
        routes: [19, 17],
        script: script('wallsOnly (hunt 276)', [
          'B9,7 B5,0 B8,1 B10,6 B3,3 B10,1 B5,1 B1,6 B4,2 B1,2 B3,6 B9,4 B3,5 B2,8 B2,2 B8,3 B3,7 B1,1 B3,0 B1,4 B8,8 B1,3',
        ]),
        tactics: { drops: drops('S3@422:3,5 F3@953:5,5') },
      },
    ],
    // The cheapest maze found that keeps 19 bites without bonuses (5 searches from reasonable and
    // alternative). It is cheaper than the reasonable build: see the "not for free" note.
    frugal: {
      kind: 'frugal',
      routes: [19, 23],
      script: script('frugal', [
        'B5,6 B5,0 B5,7 L9,2 L4,1 B5,8',
        '',
        '',
        'C7,3 L8,5',
        'C3,3',
        'L10,3 C7,1 B9,4',
      ]),
    },
    // "Bring the trails together": a hedge from the pond to the bottom edge sends the south trail round
    // the pond's head, onto the north trail's row. A Lancegrass looks down each of the two rows they
    // share, and Coilvines stand inside both turns of the last corner, where the Shield Bugs of wave 4
    // onwards have to pass them twice.
    reasonable: {
      kind: 'reasonable',
      routes: [13, 17],
      script: script('reasonable', [
        'B5,6 B5,7 B5,8 L4,1 L9,2',
        '',
        'C7,3',
        'L8,5',
        'C3,3',
        'C9,3',
        'L10,3 C7,1',
      ]),
    },
    // The strongest Lancegrass + Bramblet build found: six searches from the four best of the round
    // before all end on 11 bites. A long maze made of Lancegrass; the two Shield Bugs of wave 4 and one
    // of wave 5 walk through it.
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [25, 31],
      script: script('lanceOnly', [
        'B6,6 L6,7 B5,8 L8,1',
        '',
        'L7,2',
        'L8,5',
        'L9,4 L10,3 B8,6',
        'L7,8',
        'L9,5 L5,0',
      ]),
    },
    // The mirror idea with a longer pocket: the hedge runs from the top edge to the pond, the north
    // trail walks round the pond's foot, a Lancegrass on the south trail lifts it onto the same row, and
    // both walk into a pocket east of the pond.
    alternative: {
      kind: 'alternative',
      routes: [19, 15],
      script: script('alternative', [
        'B5,0 L5,1 B5,2 L4,7 B8,6',
        '',
        'C8,5',
        '8,6>L B8,7 B8,8',
        'C8,4',
        'L7,2',
        'C3,5',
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
    // The strongest of 10 joint searches (from the hunt's lists, from the round-1 build and from
    // nothing; 30,000 to 40,000 games each). One round: the best is 15 bites short of the limit.
    noMazeFound: {
      kind: 'noMaze',
      routes: [15, 15],
      script: script('noMaze (search)', [
        'L4,5 L2,7 C11,8 L9,7 C9,8 G1,6 L10,5 L10,2 L4,4 C1,8 C4,8 G11,3 C8,8 L11,4 C3,8 G11,0',
      ]),
      tactics: {
        midWave: true,
        rushBelow: 3,
        drops: drops('F2@493:12,6 F4@748:12,9 S5@1104:11,2 S7@507:0,5'),
      },
    },
    exploits: [
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt 402)', [
          'L3,7 L4,5 L9,5 C11,8 G1,6 L10,7 C1,8 G11,6 L11,3 C8,8 L2,2 C3,8 G10,5 L10,8 L2,5 G8,5 L11,5 L3,1 G11,1',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 3,
          drops: drops('F2@783:9,9 S4@718:11,8 F5@530:0,5 S7@603:1,6'),
        },
      },
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt 404)', [
          'L2,5 L8,5 L3,6 G11,6 L10,7 C1,8 C11,8 C9,8 L1,3 L4,2 C3,8 L11,4 L10,0 G1,7 C11,2 L3,0 C2,8',
        ]),
        tactics: { midWave: true, drops: drops('F4@545:12,7 F5@499:0,3 S6@1658:1,8 S8@940:12,6') },
      },
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (search, calm only)', [
          'L4,5 L8,8 L3,7 L9,5 L11,7 C1,8 G1,6 L1,4 C3,8 C4,8 L10,5 G11,6 C11,5',
        ]),
        tactics: { drops: drops('F2@832:8,9 F5@421:0,5 F7@1172:12,5 S8@426:12,4') },
      },
      // The second hunt, on the data of round 2 (drops timed on this data, each as it was found): the
      // four lists that broke the old line of 8, each with what it did then. Left to a bonus policy
      // they lost by wave 5.
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt2 7984731)', [
          'C11,8 L9,5 L3,5 L4,7 G1,6 C1,8 C8,8 L10,7 L10,6 L2,1 C4,8 L10,1 L10,4 C2,8 G11,1 L9,6 G10,8',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 1,
          drops: drops('F1@309:0,6 F4@707:12,9 S5@485:0,6 S7@321:0,2'),
        },
        found: { bitesLeft: 10, hash: 1419375211 },
      },
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt2 66)', [
          'C11,8 L9,5 L3,5 L4,7 G1,6 C1,8 C8,8 L10,7 L9,6 L2,4 C2,8 L11,3 C10,8 G11,6 C3,8',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 1,
          drops: drops('F1@137:0,3 F4@653:12,9 S5@503:0,6 S7@255:1,1'),
        },
        found: { bitesLeft: 10, hash: 3765200085 },
      },
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt2 7984736)', [
          'L9,5 L4,7 C11,8 L3,5 G1,6 C1,8 C8,8 L10,7 L8,4 L1,4 C11,2 C4,8 L9,6 C1,3 L9,7 L9,2 G1,7 G1,0',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 2,
          drops: drops('F1@269:0,6 F4@673:12,9 S5@448:0,5 S7@1325:4,9'),
        },
        found: { bitesLeft: 9, hash: 640919427 },
      },
      {
        kind: 'noMaze',
        routes: [15, 15],
        script: script('noMaze (hunt2 67)', [
          'L3,5 L9,5 C11,8 L4,7 G1,6 C1,8 C8,8 L10,7 L10,4 L2,4 C11,3 C2,8 L8,1 C4,8',
        ]),
        tactics: {
          midWave: true,
          rushBelow: 2,
          drops: drops('F1@413:0,8 F4@643:12,8 S5@466:1,5 S7@403:1,5'),
        },
        found: { bitesLeft: 9, hash: 4248829847 },
      },
    ],
    wallsFound: {
      kind: 'wallsOnly',
      routes: [25, 15],
      script: script('wallsOnly (search)', [
        'B1,1 B4,8 B7,4 B1,6 B10,4 B12,7 B9,6 B1,4 B1,3 B2,9 B9,2 B7,0 B11,8 B2,6 B7,2 B2,4 B5,3 B12,6 B5,7 B6,0 B4,5 B12,2 B0,2 B7,7 B6,3 B12,5 B5,9 B10,5 B1,9 B4,2 B5,2 B8,8 B11,7 B6,5 B2,5',
      ]),
      tactics: { drops: drops('S3@217:4,0 F3@1233:11,6') },
    },
    wallExploits: [
      {
        kind: 'wallsOnly',
        routes: [35, 17],
        script: script('wallsOnly (hunt 75)', [
          'B12,1 B8,1 B3,0 B9,9 B6,4 B11,8 B7,7 B5,6 B10,0 B1,1 B11,5 B6,6 B10,4 B5,0 B1,8 B2,7 B4,4 B7,5 B5,1 B5,7 B1,5 B3,9 B4,8 B9,5 B3,8 B4,6 B0,4 B8,7 B9,4 B11,9 B9,6 B9,0 B10,2 B6,3 B6,0 B6,7 B7,4 B5,9 B4,2 B0,8 B12,7 B7,0',
        ]),
        tactics: { drops: drops('S3@981:11,4 F3@1167:9,3') },
      },
    ],
    // The cheapest maze found that keeps 19 bites without bonuses (5 searches). It is cheaper than the
    // reasonable build, and the "not for free" note of the gate table says by how much.
    frugal: {
      kind: 'frugal',
      routes: [21, 19],
      script: script('frugal', [
        'C8,8 B0,3 B12,3 B11,3 L6,2 B5,9',
        '',
        'L10,7',
        'L9,5',
        'L4,7 C10,8',
        'C6,6',
      ]),
    },
    // The hunt's 480-dew maze that kept 20 of 20 on the data before it.
    cheapSamples: [
      {
        kind: 'frugal',
        routes: [21, 19],
        script: script('cheap (hunt)', [
          'B11,3 B12,4 B5,9 L6,2 C8,8 L10,7',
          '',
          'G8,6',
          'L9,5',
          'L4,7',
          'C10,8 B3,7',
        ]),
      },
    ],
    // The strongest Lancegrass + Bramblet build found (6 searches, four end here). Lancegrass scratches
    // a Shield Bug for 3 a thrust, so those of waves 4 and 5 walk in.
    lanceOnly: {
      kind: 'lanceOnly',
      routes: [29, 27],
      script: script('lanceOnly', [
        'L7,9 L1,3 L2,7',
        'B0,9 B4,8',
        '',
        'L3,8 L0,4',
        'L1,9 B12,5',
        'L5,5 B8,9 L6,4',
        'L3,6 L12,4 B12,6',
        'L5,7 B10,5 L7,2 B10,6 B5,4 B6,2 B10,2',
      ]),
    },
    // "Funnel both trails into one fold": four Bramblets close the outer gaps of the upper bars, so both
    // trails come in through the middle, and one more beside the apple sends them all round the lower
    // bar's west end. A Coilvine stands inside that last U-turn, a Lancegrass looks down each straight,
    // a second Coilvine stands between the two lanes with a Gumweed beside it, and the last dew buys
    // Coilvines for the Shield Bug clusters of waves 7 and 8.
    reasonable: {
      kind: 'reasonable',
      routes: [19, 21],
      script: script('reasonable', [
        'B0,3 B1,3 B11,3 B12,3 B7,9 L6,2 C4,8',
        '',
        'L2,7',
        'C6,6',
        'G4,6',
        'L8,7 C6,4',
        'C2,8',
      ]),
    },
    // The same funnel folded the other way: the Bramblet stands west of the apple, so the lane runs
    // round the lower bar's east end. The waves are not mirrored, so this is a different fight.
    alternative: {
      kind: 'alternative',
      routes: [21, 19],
      script: script('alternative', [
        'B0,3 B1,3 B11,3 B12,3 B5,9 L6,2 C8,8',
        '',
        'L10,7',
        'C6,6',
        'G8,6',
        'L4,7 C6,4',
        'C10,8',
      ]),
    },
  },
}

/** The searched and hunted samples of a level, by name: what run.ts --start can also climb from. */
export function samplesOf(builds: LevelBuilds): Build[] {
  const samples = [...(builds.exploits ?? [])]
  if (builds.wallsFound) samples.push(builds.wallsFound)
  samples.push(...(builds.wallExploits ?? []))
  if (builds.frugal) samples.push(builds.frugal)
  samples.push(...(builds.cheapSamples ?? []))
  return samples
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
