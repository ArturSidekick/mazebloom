/**
 * Frozen definitions for the sim's own tests: the plants, insects, bonuses, rule numbers and the three
 * levels exactly as src/data shipped them at commit eb5604c. The rule tests pin these numbers, so the
 * shipping data can be retuned without touching a test.
 *
 * Added by hand when tiers, stars and areas came in (never derived from src/data, so a retune cannot
 * move them): tiers 2 and 3 of the attackers, the levels' area and Crisp threshold, TEST_AREAS and
 * TEST_CAMPAIGN.
 *
 * Added when the shot and burr attacks came in (slice 1): Scatterpod, Hitchburr, Arrowleaf and Duskbloom
 * as the frozen contract first numbered them (data/plants.new.ts), and the rule numbers limpShare and
 * burrHopRadius. From then on these copies are frozen too; the shipping entries are free to move.
 *
 * Added when abilities, bosses and three new bonus effects came in (slice 2): `abilities: []` and
 * `boss: false` on the four MVP insects (a shape change, no number moved); Leafcutter Ant, Nurse Ant,
 * Stink Bug and Rhinoceros Beetle as the frozen contract first numbered them (data/insects.new.ts);
 * Watering Can, Compost Tea and Bird Whistle likewise (data/bonuses.new.ts); the wave letters L, N, K
 * and H. Frozen from then on, like the rest.
 *
 * Tests only: index.ts does not export this file and no non-test code may import it. Never edit a number
 * here to follow a balance change; change one only to write a new rule test, and then expect to update
 * the expectations that hang on it.
 */
import type {
  AreaDef,
  BonusDef,
  BonusId,
  GameDefs,
  InsectDef,
  InsectId,
  LevelDef,
  PlantDef,
  PlantId,
  RulesDef,
  SpawnGroup,
  WaveDef,
} from './types.ts'

/** Freezes `value` and everything reachable from it, so a test cannot change a fixture for the next. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}

const PLANTS: Record<PlantId, PlantDef> = {
  bramblet: {
    id: 'bramblet',
    name: 'Bramblet',
    role: 'Wall',
    blurb: 'A cheap hedge. Bends the trail, and can grow into any attacker later.',
    wall: true,
    tiers: [{ cost: 10, attack: { kind: 'none' }, note: '' }],
  },
  lancegrass: {
    id: 'lancegrass',
    name: 'Lancegrass',
    role: 'Piercer',
    blurb: 'Thrusts a blade down its row or column and skewers the first three bugs in line.',
    wall: false,
    tiers: [
      { cost: 60, attack: { kind: 'line', damage: 10, range: 4, interval: 1.0, maxTargets: 3 }, note: '' },
      {
        cost: 40,
        attack: { kind: 'line', damage: 14, range: 4, interval: 1.0, maxTargets: 3 },
        note: 'Sharper blade',
      },
      {
        cost: 60,
        attack: { kind: 'line', damage: 14, range: 6, interval: 1.0, maxTargets: 3 },
        note: 'Longer blade',
      },
    ],
  },
  coilvine: {
    id: 'coilvine',
    name: 'Coilvine',
    role: 'Bruiser',
    blurb: 'One heavy lash at the toughest bug in the eight cells around it. Loves a U-turn.',
    wall: false,
    tiers: [
      { cost: 75, attack: { kind: 'ring', damage: 28, interval: 1.4, targets: 1 }, note: '' },
      { cost: 45, attack: { kind: 'ring', damage: 40, interval: 1.4, targets: 1 }, note: 'Heavier lash' },
      { cost: 115, attack: { kind: 'ring', damage: 40, interval: 1.4, targets: 2 }, note: 'Lashes two bugs' },
    ],
  },
  gumweed: {
    id: 'gumweed',
    name: 'Gumweed',
    role: 'Slower',
    blurb: 'Sticky sap halves the speed of every bug near it. Deals no damage.',
    wall: false,
    tiers: [
      { cost: 50, attack: { kind: 'slow', radius: 1.5, factor: 0.5 }, note: '' },
      { cost: 30, attack: { kind: 'slow', radius: 1.5, factor: 0.4 }, note: 'Stickier sap' },
      { cost: 50, attack: { kind: 'slow', radius: 2, factor: 0.4 }, note: 'Sap spreads wider' },
    ],
  },
  scatterpod: {
    id: 'scatterpod',
    name: 'Scatterpod',
    role: 'Mortar',
    blurb:
      'Lobs a seed pod over walls onto the fullest cell far away. A burst catches four bugs. Blind up close.',
    wall: false,
    tiers: [
      {
        cost: 100,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 22,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1,
          maxTargets: 4,
          travel: 0.6,
        },
        note: '',
      },
      {
        cost: 60,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 31,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1,
          maxTargets: 4,
          travel: 0.6,
        },
        note: 'Heavier pods',
      },
      {
        cost: 100,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 31,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1.5,
          maxTargets: 6,
          travel: 0.6,
        },
        note: 'Wider burst, six bugs',
      },
    ],
  },
  hitchburr: {
    id: 'hitchburr',
    name: 'Hitchburr',
    role: 'Burr',
    blurb:
      'Sticks a burr on a passing bug. Each cell it walks costs it, armour or not, until the burr wears off.',
    wall: false,
    tiers: [
      {
        cost: 70,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1,
          targets: 1,
          target: 'toughest',
          hops: 0,
          cells: 16,
        },
        note: '',
      },
      {
        cost: 42,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1.4,
          targets: 1,
          target: 'toughest',
          hops: 0,
          cells: 16,
        },
        note: 'Sharper burrs',
      },
      {
        cost: 70,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1.4,
          targets: 1,
          target: 'toughest',
          hops: 2,
          cells: 16,
        },
        note: 'Burrs hop on',
      },
    ],
  },
  arrowleaf: {
    id: 'arrowleaf',
    name: 'Arrowleaf',
    role: 'Sniper',
    blurb: 'One heavy dart at the toughest bug it can see, far away. Walls and rocks block its view.',
    wall: false,
    tiers: [
      {
        cost: 130,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 5.5,
          damage: 60,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: '',
      },
      {
        cost: 78,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 5.5,
          damage: 84,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: 'Heavier dart',
      },
      {
        cost: 140,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 7,
          damage: 84,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: 'Sees 7 cells',
      },
    ],
  },
  duskbloom: {
    id: 'duskbloom',
    name: 'Duskbloom',
    role: 'Finisher',
    blurb: 'Quick stings at the weakest bug it can see nearby. Limping bugs, under half health, take double.',
    wall: false,
    tiers: [
      {
        cost: 110,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 12,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 2,
        },
        note: '',
      },
      {
        cost: 66,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 17,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 2,
        },
        note: 'Sharper stings',
      },
      {
        cost: 110,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 17,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 3,
        },
        note: 'Triple to the limping',
      },
    ],
  },
}

const INSECTS: Record<InsectId, InsectDef> = {
  ant: {
    id: 'ant',
    name: 'Garden Ant',
    blurb: 'Steady and numerous. Tests whether your lines cover the trail.',
    hp: 27,
    speed: 1.2,
    bounty: 2,
    bites: 1,
    armour: 0,
    size: 0.5,
    abilities: [],
    boss: false,
  },
  rove: {
    id: 'rove',
    name: 'Rove Beetle',
    blurb: 'Fast and frail. Slips past short lines and slow plants.',
    hp: 18,
    speed: 2.6,
    bounty: 2,
    bites: 1,
    armour: 0,
    size: 0.55,
    abilities: [],
    boss: false,
  },
  shield: {
    id: 'shield',
    name: 'Shield Bug',
    blurb: 'Slow and armoured: shrugs 6 off every hit. Needs heavy blows, spray or fire.',
    hp: 120,
    speed: 0.8,
    bounty: 8,
    bites: 3,
    armour: 6,
    size: 0.7,
    abilities: [],
    boss: false,
  },
  aphid: {
    id: 'aphid',
    name: 'Aphid',
    blurb: 'Tiny, and never alone. A pack swamps anything that hits one bug at a time.',
    hp: 8,
    speed: 1.5,
    bounty: 1,
    bites: 1,
    armour: 0,
    size: 0.3,
    abilities: [],
    boss: false,
  },
  leafcutter: {
    id: 'leafcutter',
    name: 'Leafcutter Ant',
    blurb:
      'Snips the marked attacker beside its trail: that plant wilts and stops fighting. Walls never wilt.',
    hp: 60,
    speed: 1.0,
    bounty: 4,
    bites: 2,
    armour: 0,
    size: 0.6,
    abilities: [{ kind: 'snip', duration: 6, every: 9 }],
    boss: false,
  },
  nurse: {
    id: 'nurse',
    name: 'Nurse Ant',
    blurb: 'Mends the three most hurt bugs around her. Hit harder than she heals, or take her out first.',
    hp: 50,
    speed: 1.2,
    bounty: 4,
    bites: 1,
    armour: 0,
    size: 0.5,
    abilities: [{ kind: 'heal', radius: 1.5, perSecond: 8, maxTargets: 3 }],
    boss: false,
  },
  stink: {
    id: 'stink',
    name: 'Stink Bug',
    blurb: 'Dies with a stench that wilts every attacker inside its dotted ring. Walls never wilt.',
    hp: 70,
    speed: 0.9,
    bounty: 5,
    bites: 2,
    armour: 0,
    size: 0.6,
    abilities: [{ kind: 'stench', radius: 1.5, duration: 4 }],
    boss: false,
  },
  rhino: {
    id: 'rhino',
    name: 'Rhinoceros Beetle',
    blurb: 'Armoured, never slowed, and it charges down any straight of four cells or more.',
    hp: 1500,
    speed: 0.5,
    bounty: 60,
    bites: 10,
    armour: 6,
    size: 1.1,
    abilities: [{ kind: 'unslowable' }, { kind: 'dash', minCells: 4, speed: 3 }],
    boss: true,
  },
}

const BONUSES: Record<BonusId, BonusDef> = {
  spray: {
    id: 'spray',
    name: 'Bug Spray',
    blurb: 'A lingering cloud that drifts over walls. Best dropped across the folds of a maze.',
    effect: { kind: 'cloud', radius: 1.75, duration: 6, dps: 15 },
  },
  fire: {
    id: 'fire',
    name: 'Fire',
    blurb: 'A struck match. Flames race along the trail and bugs that flee stay alight.',
    effect: { kind: 'burn', cells: 9, duration: 4, dps: 30, ablazeDuration: 2, ablazeDps: 10 },
  },
  can: {
    id: 'can',
    name: 'Watering Can',
    blurb: 'Turns a three-by-three patch to mud. Walkers wade through it at a third of their speed.',
    effect: { kind: 'mud', size: 3, duration: 8, factor: 0.3 },
  },
  tea: {
    id: 'tea',
    name: 'Compost Tea',
    blurb:
      'Pour it on a plant: it and the plants around it attack twice as fast for a while. Wilted plants perk up at once.',
    effect: { kind: 'haste', duration: 8, rate: 2 },
  },
  whistle: {
    id: 'whistle',
    name: 'Bird Whistle',
    blurb: 'Calls a blackbird down on the bug nearest the spot you pick. One heavy peck, armour or not.',
    effect: { kind: 'strike', radius: 1.5, damage: 250, target: 'nearest' },
  },
}

const RULES: RulesDef = {
  sellRefund: 0.75,
  waveClearBase: 10,
  waveClearPerWave: 2,
  rushBonus: 15,
  rootingSeconds: 2,
  midWaveDetourCap: 0,
  jarFull: 100,
  jarPerWave: 40,
  bonusCooldownSeconds: 2,
  limpShare: 0.5,
  burrHopRadius: 1.5,
}

/** Plants, insects, bonuses and rules for tests. The testkit's createWorld uses it by default. */
export const TEST_DEFS: GameDefs = deepFreeze({
  plants: PLANTS,
  insects: INSECTS,
  bonuses: BONUSES,
  rules: RULES,
})

/** Shorthand for the rule numbers of TEST_DEFS. */
export const TEST_RULES: RulesDef = TEST_DEFS.rules

const CODES: Record<string, InsectId> = { A: 'ant', R: 'rove', S: 'shield', P: 'aphid' }
// Slice 2's letters (levels.md, NEW_CODES), set on lines of their own so the MVP line stays as it was.
CODES.L = 'leafcutter'
CODES.N = 'nurse'
CODES.K = 'stink'
CODES.H = 'rhino'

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
 * Since slice 2 also L Leafcutter Ant, N Nurse Ant, K Stink Bug, H Rhinoceros Beetle.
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

const LEVELS: LevelDef[] = [
  {
    id: 'first-furrow',
    name: 'First Furrow',
    blurb: 'One burrow, one fence, three gaps. Learn to bend the trail.',
    area: 1,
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
    crispBites: 17,
  },
  {
    id: 'twin-burrows',
    name: 'Twin Burrows',
    blurb: 'Two trails and a pond between them. Merge them, or fight on two fronts.',
    area: 1,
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
    crispBites: 17,
  },
  {
    id: 'rockery',
    name: 'Rockery',
    blurb: 'Two corners, three rock bars. Funnel both trails into one fold, if you dare.',
    area: 1,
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
    crispBites: 17,
  },
]

/** First Furrow, Twin Burrows and Rockery as they shipped. Frozen: spread a copy to vary one. */
export const TEST_LEVELS: readonly LevelDef[] = deepFreeze(LEVELS)

/** Two areas for the unlock, label and save tests: the second opens at 5 stars and 3 wins in the first. */
export const TEST_AREAS: readonly AreaDef[] = deepFreeze([
  { number: 1, name: 'One', blurb: '', starsToOpen: 0, winsToOpen: 0 },
  { number: 2, name: 'Two', blurb: '', starsToOpen: 5, winsToOpen: 3 },
])

/**
 * One level of TEST_CAMPAIGN: a five-cell strip and one ant. Written out here rather than with drawLevel,
 * which lives in testkit.ts and imports this file.
 */
function campaignLevel(id: string, area: number): LevelDef {
  return {
    id,
    name: id,
    blurb: '',
    area,
    cols: 5,
    rows: 1,
    terrain: ['.....'],
    entrances: [{ x: 0, y: 0 }],
    apple: { x: 4, y: 0 },
    startDew: 1000,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 1 },
    ],
    maxTier: 1,
    allowRush: true,
    waves: [wave('1A')],
    crispBites: 17,
    dare: { kind: 'maxPlants', count: 3 },
  }
}

/**
 * Ten one-wave levels in TEST_AREAS' two areas: a1 to a5, then b1 to b5. For the unlock, label and save
 * tests. Not a sound campaign (no level lists its arrivals): validateCampaign is never run on it.
 */
export const TEST_CAMPAIGN: readonly LevelDef[] = deepFreeze([
  ...['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => campaignLevel(id, 1)),
  ...['b1', 'b2', 'b3', 'b4', 'b5'].map((id) => campaignLevel(id, 2)),
])
