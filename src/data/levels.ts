import type { InsectId, LevelDef, SpawnGroup, WaveDef } from '../sim/types.ts'
import type { AreaDef } from '../sim/types.ts'

const CODES: Record<string, InsectId> = {
  A: 'ant',
  R: 'rove',
  S: 'shield',
  P: 'aphid',
  L: 'leafcutter',
  N: 'nurse',
  K: 'stink',
  H: 'rhino',
}

/**
 * Compact wave notation, one string per spawn group:
 *
 *   count Type [@spacing] [+delay] [/Eentrance]
 *
 *   '6A@1.2'        six Garden Ants, 1.2 s apart, from entrance 1, starting at once
 *   '5R@0.6+6'      five Rove Beetles, 0.6 s apart, starting 6 s into the wave
 *   '16P@0.2/E2'    a pack of sixteen Aphids from entrance 2
 *
 * Types: A Garden Ant, R Rove Beetle, S Shield Bug, P Aphid, L Leafcutter Ant, N Nurse Ant, K Stink Bug,
 * H Rhinoceros Beetle (a boss). Entrances are numbered from 1.
 */
export function wave(...groups: string[]): WaveDef {
  return { groups: groups.map(parseGroup) }
}

function parseGroup(text: string): SpawnGroup {
  const m = /^(\d+)([A-Z])(?:@(\d*\.?\d+))?(?:\+(\d*\.?\d+))?(?:\/E(\d+))?$/.exec(text.trim())
  if (!m) throw new Error(`bad wave group "${text}"`)
  const insect = CODES[m[2]!]
  if (!insect) throw new Error(`unknown insect code "${m[2]}" in "${text}"`)
  return {
    insect,
    count: Number(m[1]),
    spacing: m[3] === undefined ? 1 : Number(m[3]),
    delay: m[4] === undefined ? 0 : Number(m[4]),
    entrance: m[5] === undefined ? 0 : Number(m[5]) - 1,
  }
}

/**
 * The campaign, in play order. Terrain legend: '.' soil, '#' rock, '~' water, '=' paving (walkable, not
 * buildable; see LevelDef.terrain).
 * Every level must keep passing the balance gates in src/bot before its numbers change.
 */
export const LEVELS: LevelDef[] = [
  {
    id: 'first-furrow',
    name: 'First Furrow',
    blurb: 'One burrow, one fence, three gaps. Learn to bend the trail.',
    cols: 9,
    rows: 9,
    terrain: [
      '....#....',
      '.........',
      '....#....',
      '....#....',
      '.........',
      '....#....',
      '....#....',
      '....#....',
      '.........',
    ],
    entrances: [{ x: 0, y: 4 }],
    apple: { x: 8, y: 4 },
    startDew: 110,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass'],
    bonuses: [{ id: 'spray', charges: 2 }],
    allowRush: false,
    waves: [
      wave('6A@1.2'),
      wave('10A@1.0', '6A@0.8+8'),
      wave('10A@1.0', '5R@0.6+4', '8A@0.8+9', '6A@1.0+16'),
      wave('12A@0.7', '6R@0.5+5', '1S+8', '6A@0.7+10'),
      wave('8R@0.5', '16A@0.8+3', '6R@0.5+10', '10A@0.8+15'),
      wave('14A@0.8', '1S+4', '8R@0.5+8', '14A@0.8+11', '8R@0.5+20'),
    ],
    area: 1,
    maxTier: 1,
    crispBites: 17,
    dare: { kind: 'maxPlants', count: 2, attackersOnly: true },
    arrivals: [
      { kind: 'plant', id: 'bramblet' },
      { kind: 'plant', id: 'lancegrass' },
      { kind: 'bonus', id: 'spray' },
      { kind: 'insect', id: 'ant' },
      { kind: 'insect', id: 'rove' },
      { kind: 'insect', id: 'shield' },
    ],
  },
  {
    id: 'twin-burrows',
    name: 'Twin Burrows',
    blurb: 'Two trails and a pond between them. Both burrows wake at once: bring the trails together.',
    cols: 11,
    rows: 9,
    terrain: [
      '..........#',
      '...........',
      '...........',
      '.....~~....',
      '.....~~....',
      '.....~~....',
      '...........',
      '...........',
      '..........#',
    ],
    entrances: [
      { x: 0, y: 1 },
      { x: 0, y: 7 },
    ],
    apple: { x: 10, y: 4 },
    startDew: 160,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine'],
    bonuses: [
      { id: 'spray', charges: 1 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [
      wave('6A@1.0/E1'),
      wave('9A@1.0/E2', '9A@1.0+1/E1'),
      wave('10P@0.2/E1', '14A@0.9+2/E2', '14A@0.9+3/E1'),
      wave('1S/E1', '1S+6/E2', '9A@0.8+2/E2', '9A@0.8+3/E1', '6R@0.5+10/E1', '4R@0.5+11/E2'),
      wave(
        '10A@0.7/E1',
        '10A@0.7/E2',
        '1S+2/E2',
        '1S+3/E1',
        '10P@0.2+8/E2',
        '6R@0.5+10/E1',
        '6R@0.5+10/E2',
        '1S+13/E1',
      ),
      wave(
        '8R@0.5/E1',
        '8R@0.5/E2',
        '12A@0.7+3/E1',
        '12A@0.7+3/E2',
        '1S+4/E1',
        '1S+5/E2',
        '10P@0.2+10/E1',
        '1S+14/E1',
        '1S+15/E2',
        '6R@0.5+16/E1',
        '6R@0.5+16/E2',
      ),
      wave(
        '2S@5/E2',
        '2S@5+1/E1',
        '14A@0.7/E1',
        '14A@0.7/E2',
        '10R@0.5+6/E2',
        '10R@0.5+6/E1',
        '12P@0.2+12/E2',
        '14A@0.7+14/E1',
        '14A@0.7+14/E2',
        '1S+16/E1',
        '1S+17/E2',
        '10R@0.5+26/E1',
        '10R@0.5+26/E2',
      ),
    ],
    area: 1,
    maxTier: 1,
    crispBites: 17,
    dare: { kind: 'maxPlants', count: 5, attackersOnly: true },
    arrivals: [
      { kind: 'plant', id: 'coilvine' },
      { kind: 'bonus', id: 'fire' },
      { kind: 'insect', id: 'aphid' },
      { kind: 'feature', id: 'rush' },
    ],
  },
  {
    id: 'rockery',
    name: 'Rockery',
    blurb: 'Two corners, three rock bars. Funnel both trails into one fold, if you dare.',
    cols: 13,
    rows: 10,
    terrain: [
      '.............',
      '.............',
      '.............',
      '..###...###..',
      '.............',
      '.............',
      '.............',
      '.............',
      '.....###.....',
      '.............',
    ],
    entrances: [
      { x: 0, y: 0, heading: 2 },
      { x: 12, y: 0, heading: 2 },
    ],
    apple: { x: 6, y: 9 },
    startDew: 185,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 1 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [
      wave('6A@1.0/E1'),
      wave('10A@1.0/E2', '4R@0.6+11/E2'),
      wave('10P@0.2/E1', '14A@0.9+3/E1', '12A@0.9+12/E2'),
      wave('2S@5/E2', '12A@0.7+1/E2', '8R@0.6+9/E2', '1S+12/E1', '10A@0.7+13/E1', '4R@0.6+19/E1'),
      wave(
        '3S@5/E1',
        '14A@0.7/E1',
        '10R@0.5+10/E1',
        '10P@0.2+14/E2',
        '2S@6+14/E2',
        '12A@0.7+16/E2',
        '4R@0.5+22/E2',
      ),
      wave(
        '3S@5/E2',
        '16A@0.7/E2',
        '10R@0.6+10/E2',
        '12P@0.2+14/E2',
        '2S@6+16/E1',
        '14A@0.7+18/E1',
        '8R@0.5+24/E1',
      ),
      wave(
        '4S@3/E1',
        '14A@0.7/E1',
        '12R@0.5+8/E1',
        '12P@0.2+11/E1',
        '4S@3+12/E2',
        '12A@0.7+13/E2',
        '12R@0.5+19/E2',
      ),
      wave(
        '6S@2.5/E2',
        '14A@0.7/E2',
        '14R@0.5+8/E2',
        '12P@0.2+11/E2',
        '6S@2.5+11/E1',
        '12A@0.7+12/E1',
        '14R@0.5+19/E1',
      ),
    ],
    area: 1,
    maxTier: 1,
    crispBites: 17,
    dare: { kind: 'maxDew', amount: 450 },
    arrivals: [{ kind: 'plant', id: 'gumweed' }],
  },
]

export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id)
}

/**
 * The areas and what opens them: a star total AND wins in the area before. An area is listed from the
 * slice that gives it its first level. The shell gets these from game/app.ts, never by an import.
 */
export const AREAS: AreaDef[] = [
  {
    number: 1,
    name: 'Kitchen Garden',
    blurb: 'One bed, one apple. Learn to bend the trail.',
    starsToOpen: 0,
    winsToOpen: 0,
  },
]

/**
 * Level id -> the arrival keys its tutorial teaches. A level with an entry here is a level with a
 * tutorial, and the id is the tutorial's id in the save. Three readers, one list: validateCampaign
 * (those keys are not counted at a stop), the shell (no card for them while the tutorial runs; marked
 * seen when it ends) and the save (a known tutorial id; what a finished v1 tutorial taught). game/app.ts
 * hands it to the shell; the shell's files do not import it.
 */
export const TAUGHT: Readonly<Record<string, readonly string[]>> = {
  'first-furrow': ['plant:bramblet', 'plant:lancegrass', 'bonus:spray', 'insect:ant'],
}
