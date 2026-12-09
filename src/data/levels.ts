import type { InsectId, LevelDef, SpawnGroup, WaveDef } from '../sim/types.ts'

const CODES: Record<string, InsectId> = { A: 'ant', R: 'rove', S: 'shield', P: 'aphid' }

/**
 * Compact wave notation, one string per spawn group:
 *
 *   count Type [@spacing] [+delay] [/Eentrance]
 *
 *   '6A@1.2'        six Garden Ants, 1.2 s apart, from entrance 1, starting at once
 *   '5R@0.6+6'      five Rove Beetles, 0.6 s apart, starting 6 s into the wave
 *   '16P@0.2/E2'    a pack of sixteen Aphids from entrance 2
 *
 * Types: A Garden Ant, R Rove Beetle, S Shield Bug, P Aphid. Entrances are numbered from 1.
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
 * The campaign, in play order. Terrain legend: '.' soil, '#' rock, '~' water (see LevelDef.terrain).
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
      wave('10A@1.0', '5R@0.6+4', '8A@0.8+9'),
      wave('12A@0.7', '6R@0.5+5', '1S+8', '6A@0.7+10'),
      wave('8R@0.5', '16A@0.8+3', '6R@0.5+10', '10A@0.8+15'),
      wave('14A@0.8', '1S+4', '8R@0.5+8', '14A@0.8+11', '8R@0.5+20'),
    ],
  },
  {
    id: 'twin-burrows',
    name: 'Twin Burrows',
    blurb: 'Two trails and a pond between them. Merge them, or fight on two fronts.',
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
    startDew: 180,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine'],
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [
      wave('8A@1.0/E1'),
      wave('8A@1.0/E2', '4R@0.8+10/E1'),
      wave('12P@0.2/E1', '10A@1.0+2/E2'),
      wave('2S@4/E1', '12A@0.8/E2', '6R@0.5+6/E1'),
      wave('16P@0.2/E2', '12A@0.7/E1', '3S@4+4/E2'),
      wave('8R@0.5/E1', '8R@0.5/E2', '14A@0.7+4/E1', '16P@0.2+8/E2', '8A@0.7+10/E2', '4S@4+6/E1'),
      wave(
        '3S@4/E1',
        '3S@4+2/E2',
        '14A@0.7/E2',
        '20P@0.2+6/E1',
        '8R@0.5+10/E2',
        '10A@0.7+12/E1',
        '3S@4+14/E2',
      ),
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
      '.....###.....',
      '.............',
      '.............',
      '.............',
    ],
    entrances: [
      { x: 0, y: 0, heading: 2 },
      { x: 12, y: 0, heading: 2 },
    ],
    apple: { x: 6, y: 9 },
    startDew: 225,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [
      wave('6A@0.9/E1'),
      wave('10A@0.9/E2', '4R@0.8/E1'),
      wave('16P@0.2/E1', '6R@0.5+2/E2', '12A@0.8+6/E1'),
      wave('2S@4/E1', '2S@4+2/E2', '14A@0.8+2/E2', '6R@0.5+6/E1'),
      wave('10R@0.4/E1', '10R@0.4/E2', '12A@0.7+3/E1', '12A@0.7+3/E2', '2S@4+4/E1', '2S@4+6/E2'),
      wave('2S@4/E2', '20P@0.2+2/E1', '14A@0.7+4/E1', '2S@4+6/E1', '8R@0.5+10/E2', '12A@0.7+8/E2'),
      wave(
        '20A@0.7/E1',
        '20A@0.7/E2',
        '4S@4+2/E1',
        '24P@0.2+8/E2',
        '4S@4+4/E2',
        '10R@0.4+12/E1',
        '16P@0.2+14/E1',
      ),
      wave(
        '4S@4/E1',
        '4S@4/E2',
        '18A@0.7+2/E1',
        '12R@0.4+6/E2',
        '24P@0.2+8/E1',
        '18A@0.7+8/E2',
        '3S@4+12/E2',
        '3S@4+12/E1',
        '20P@0.2+16/E2',
      ),
    ],
  },
]

export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id)
}
