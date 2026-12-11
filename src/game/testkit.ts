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
