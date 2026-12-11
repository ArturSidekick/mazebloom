/**
 * Fixtures for the shell's MECHANIC tests (unit and end-to-end): the frozen definitions and levels of
 * src/sim/fixtures.ts, a createWorld that plays by them, and a few small levels built for one situation.
 * Their numbers never change, so the literals a test pins are the fixture's, not the shipping balance.
 *
 * Tests only: no shipped file may import this (isolation.test.ts checks). Never edit a number here to
 * follow a balance change.
 */
import { TEST_AREAS, TEST_CAMPAIGN, TEST_DEFS, TEST_LEVELS, TEST_RULES, wave } from '../sim/fixtures.ts'
import { createWorld as createWorldWith } from '../sim/index.ts'
import type { GameDefs, LevelDef, World } from '../sim/types.ts'

export { TEST_AREAS, TEST_CAMPAIGN, TEST_DEFS, TEST_LEVELS, TEST_RULES, wave }

/** First Furrow, Twin Burrows and Rockery as they shipped at commit eb5604c (frozen). */
export const FIRST: LevelDef = TEST_LEVELS[0]!
export const TWIN: LevelDef = TEST_LEVELS[1]!
export const ROCKERY: LevelDef = TEST_LEVELS[2]!

/** createWorld, playing by TEST_DEFS unless told otherwise. */
export function createWorld(level: LevelDef, seed = 1, defs: GameDefs = TEST_DEFS): World {
  return createWorldWith(level, seed, defs)
}

/**
 * First Furrow's bed with one lone ant a wave, four waves. With no plants each ant takes one bite and
 * the wave is still cleared: the jar fills by a clear, and the level can be won without a build.
 */
export const LONE_ANTS: LevelDef = {
  ...FIRST,
  id: 'lone-ants',
  name: 'Lone Ants',
  waves: [wave('1A'), wave('1A'), wave('1A'), wave('1A')],
}

/** One wave of one ant: an unplanted bed wins it with a bite to spare. */
export const ONE_ANT: LevelDef = { ...LONE_ANTS, id: 'one-ant', name: 'One Ant', waves: [wave('1A')] }

/** Lone Ants with dew to spare and every tier open: for buying upgrades. */
export const TIERS: LevelDef = { ...LONE_ANTS, id: 'tiers', name: 'Tiers', startDew: 1000, maxTier: 3 }

/** Tiers capped at tier 2: the third tier exists but is refused ('cap'). */
export const CAPPED: LevelDef = { ...TIERS, id: 'capped', name: 'Capped', maxTier: 2 }

/** A 7 x 3 bed whose straight trail crosses three flagstones; One Ant's tray, dew and wave. */
export const PAVED: LevelDef = {
  ...ONE_ANT,
  id: 'paved',
  name: 'Paved',
  cols: 7,
  rows: 3,
  terrain: ['.......', '..===..', '.......'],
  entrances: [{ x: 0, y: 1 }],
  apple: { x: 6, y: 1 },
}

/** Lone Ants with a Dare of at most two plants. */
export const DARE_PLANTS: LevelDef = {
  ...LONE_ANTS,
  id: 'dare-plants',
  name: 'Dare',
  dare: { kind: 'maxPlants', count: 2 },
}

/** Lone Ants with a Dare of at most 100 dew committed. */
export const DARE_DEW: LevelDef = {
  ...LONE_ANTS,
  id: 'dare-dew',
  name: 'Dare',
  dare: { kind: 'maxDew', amount: 100 },
}

/** One Ant whose ant has twice its hp. */
export const SCALED: LevelDef = {
  ...ONE_ANT,
  id: 'scaled',
  name: 'Scaled',
  waves: [{ ...ONE_ANT.waves[0]!, hpScale: 2 }],
}

/**
 * Twin Burrows with one wave that sends all four species from each burrow: eight groups, so each of the
 * Call slab's two chips names four species (the fullest a chip gets on these definitions).
 */
export const FOUR_SPECIES: LevelDef = {
  ...TWIN,
  id: 'four-species',
  name: 'Four Species',
  waves: [wave('1A/E1', '1R/E1', '1S/E1', '1P/E1', '1A/E2', '1R/E2', '1S/E2', '1P/E2')],
}

/**
 * An 11 x 5 bed for the shot plants: the burrow and the apple at the two ends of the middle row, one rock
 * in its centre, the tray of all eight plants, every tier open and dew for twenty sighted plants. The
 * rock bends the trail and stands between a sighted plant and the cells behind it; a Scatterpod lobs
 * over it. Twelve ants close behind one another (more than one burst can take) and two shield bugs; at
 * most 18 bites against 20, so an unplanted bed still wins.
 *
 *   ...........
 *   ...........
 *   E....#....A
 *   ...........
 *   ...........
 */
export const SHOTS: LevelDef = {
  id: 'shots',
  name: 'Shots',
  blurb: '',
  area: 1,
  cols: 11,
  rows: 5,
  terrain: ['...........', '...........', '.....#.....', '...........', '...........'],
  entrances: [{ x: 0, y: 2 }],
  apple: { x: 10, y: 2 },
  startDew: 3000,
  appleBites: 20,
  plants: [
    'bramblet',
    'lancegrass',
    'coilvine',
    'gumweed',
    'scatterpod',
    'hitchburr',
    'arrowleaf',
    'duskbloom',
  ],
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'fire', charges: 1 },
  ],
  maxTier: 3,
  allowRush: true,
  waves: [wave('12A@0.3', '2S@3+2')],
  crispBites: 17,
}

/**
 * A bed whose trail is a U of 24 cells (23 steps), forced by two rows of rock: east along row 1, down
 * the last column, west along row 4. The rows outside the U are soil, so a Hitchburr can stand by the
 * first cells and another by the cells a first burr has worn off on (16 cells on). Bramblet and
 * Hitchburr, every tier open, three shield bugs: 9 bites against 20, so the burrs can be watched to the
 * end.
 *
 *   ...........
 *   E..........
 *   ##########.
 *   ##########.
 *   A..........
 *   ...........
 */
export const BURRS: LevelDef = {
  id: 'burrs',
  name: 'Burrs',
  blurb: '',
  area: 1,
  cols: 11,
  rows: 6,
  terrain: ['...........', '...........', '##########.', '##########.', '...........', '...........'],
  entrances: [{ x: 0, y: 1 }],
  apple: { x: 0, y: 4 },
  startDew: 1000,
  appleBites: 20,
  plants: ['bramblet', 'hitchburr'],
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'fire', charges: 1 },
  ],
  maxTier: 3,
  allowRush: true,
  waves: [wave('3S@3')],
  crispBites: 17,
}

/**
 * Shots with forty ants inside eight seconds, at eight times their hp so that they outlive the first
 * volleys: the crowd of the frame budget test.
 */
export const CROWD: LevelDef = {
  ...SHOTS,
  id: 'crowd',
  name: 'Crowd',
  waves: [{ ...wave('40A@0.2'), hpScale: 8 }],
}

/**
 * A 12 x 5 bed whose trail is the straight middle row, burrow to apple, with soil above and below it for
 * attackers that stand beside the trail without bending it. The ground of the slice-2 levels below.
 *
 *   ............
 *   ............
 *   E..........A
 *   ............
 *   ............
 */
const LANE: LevelDef = {
  id: 'lane',
  name: 'Lane',
  blurb: '',
  area: 1,
  cols: 12,
  rows: 5,
  terrain: ['............', '............', '............', '............', '............'],
  entrances: [{ x: 0, y: 2 }],
  apple: { x: 11, y: 2 },
  startDew: 1000,
  appleBites: 20,
  plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'fire', charges: 1 },
  ],
  allowRush: true,
  waves: [wave('1A'), wave('1A')],
  crispBites: 17,
}

/**
 * The Leafcutter's lane: one Leafcutter Ant (1 cell a second, 11 s to the apple), then a wave of one ant,
 * so the level is never won while a cut plays out. The snipper is ready from its first cell: the first
 * attacker beside its way is cut as it steps level with it, and the next one only 9 cells further on.
 * So with Lancegrass on (1,1), (5,1) and (10,3), the first and the last wear the scissors and the middle
 * one does not; the first is cut about half a second in (as the ant crosses into (1,2)) and stands up
 * again some 4 s before the Leafcutter bites, and the Leafcutter (60 hp) outlives the middle one's
 * thrusts. A Bramblet beside the trail is never marked; a Gumweed is (it is an attacker).
 * Compost Tea is offered, to cure a plant the Leafcutter has cut.
 */
export const SNIPS: LevelDef = {
  ...LANE,
  id: 'snips',
  name: 'Snips',
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'tea', charges: 3 },
  ],
  waves: [wave('1L'), wave('1A')],
}

/**
 * A Nurse Ant in the middle of eight Garden Ants, all at 1.2 cells a second and 0.48 cells apart, so six
 * ants (three ahead, three behind) stay within her 1.5 cells from the moment the last ant is out (2.8 s)
 * until the leaders reach the apple (some 9.5 s in): more than the three she can mend. The wave is at four times the hp so that a Bug Spray hurts the whole pack and kills nobody
 * (an ant crossing the cloud loses at most some 45 of its 108), and the threads can be counted. A wave
 * of one ant follows.
 */
export const NURSED: LevelDef = {
  ...LANE,
  id: 'nursed',
  name: 'Nursed',
  waves: [{ ...wave('8A@0.4', '1N+1.8'), hpScale: 4 }, wave('1A')],
}

/**
 * One Stink Bug alone on the lane (0.9 cells a second: on the centre of (4,2) about 4.5 s in), then four
 * ants from 4 s on that keep the wave going past its 4 s stench, and a wave of one ant. Plant three
 * Lancegrass on (3,1), (4,1) and (4,3) and one more out of reach on (8,1). The stench reaches all three
 * only from a death between x = 3.4 and 4.6 (the bug's centre; cell (4,2) spans 4 to 5), so kill it
 * there: blow the Bird Whistle on (4,2) while its centre is in that stretch (250 against its 70 hp, at
 * once; it dies where it stands). The clump wilts and the far plant does not, and the ants keep the wave
 * going at least 3 s past the wilt. Coilvines would not do: their lashes kill it near x = 3, in reach of
 * (3,1) alone. Compost Tea is offered too, to cure what the stench wilted.
 */
export const STENCH: LevelDef = {
  ...LANE,
  id: 'stench',
  name: 'Stench',
  bonuses: [
    { id: 'spray', charges: 2 },
    { id: 'tea', charges: 3 },
    { id: 'whistle', charges: 3 },
  ],
  waves: [wave('1K', '4A@1+4'), wave('1A')],
}

/**
 * A 6 x 5 bed whose trail walks two cells south from the burrow, turns east at a rock along a straight of
 * six cells (row 2, the whole width), and turns south again for the last two cells to the apple. One
 * Rhinoceros Beetle (a boss: 10 bites of 20, so an unplanted bed survives it), then a wave of one ant, so
 * a rush is on offer while the beetle is fought. The first and the last legs are three cells, too short
 * for its dash of 4: it walks there (0.5 cells a second, some 4 s each) and charges only the middle
 * straight, from (0,2) to (5,2) (3 cells a second, under 2 s), where its rails lie. (1,1) to (5,1) and
 * (1,3) to (4,3) stand beside the straight and leave the trail as it is, for plants that see the charge
 * go by; a plant on (0,1) or (5,3) moves the trail.
 *
 *   E.....
 *   ......
 *   ......
 *   #.....
 *   .....A
 */
export const CHARGE: LevelDef = {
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
}

/**
 * Lone Ants with all five bonuses, three charges each: a lone ant a wave to strike or to mud, and the dew
 * for a Lancegrass to pour Compost Tea on. The Watering Can makes nine cells of mud only where all nine
 * are walkable: on (1,4), (2,4), (6,4) or (7,4) of the trail, not beside the fence.
 */
export const DROPS: LevelDef = {
  ...LONE_ANTS,
  id: 'drops',
  name: 'Drops',
  bonuses: [
    { id: 'spray', charges: 3 },
    { id: 'fire', charges: 3 },
    { id: 'can', charges: 3 },
    { id: 'tea', charges: 3 },
    { id: 'whistle', charges: 3 },
  ],
}
