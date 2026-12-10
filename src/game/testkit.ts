/**
 * Fixtures for the shell's MECHANIC tests (unit and end-to-end): the frozen definitions and levels of
 * src/sim/fixtures.ts, a createWorld that plays by them, and a few small levels built for one situation.
 * Their numbers never change, so the literals a test pins are the fixture's, not the shipping balance.
 *
 * Tests only: no shipped file may import this (isolation.test.ts checks). Never edit a number here to
 * follow a balance change.
 */
import { TEST_DEFS, TEST_LEVELS, TEST_RULES, wave } from '../sim/fixtures.ts'
import { createWorld as createWorldWith } from '../sim/index.ts'
import type { GameDefs, LevelDef, World } from '../sim/types.ts'

export { TEST_DEFS, TEST_LEVELS, TEST_RULES, wave }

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
