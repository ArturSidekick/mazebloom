/**
 * Fixtures for the MECHANIC specs: the frozen levels and definitions of src/sim/fixtures.ts (through the
 * shell's testkit) and levels built for one situation. Start them with practice() from helpers.ts.
 * Their numbers never change; never edit one to follow a balance change.
 */
import { TEST_DEFS, wave } from '../src/game/testkit.ts'
import type { GameDefs, LevelDef } from '../src/sim/types.ts'

export {
  BURRS,
  CAPPED,
  CHARGE,
  CROWD,
  DARE_DEW,
  DARE_PLANTS,
  DROPS,
  FIRST,
  FOUR_SPECIES,
  LONE_ANTS,
  NURSED,
  ONE_ANT,
  PAVED,
  ROCKERY,
  SCALED,
  SHOTS,
  SNIPS,
  STENCH,
  TEST_DEFS,
  TEST_RULES,
  TIERS,
  TWIN,
  wave,
} from '../src/game/testkit.ts'

/**
 * A practice level that wears the campaign's first id but none of its numbers, on definitions unlike
 * the shipping ones: whatever a test sees of it can only have come from the practice start, never from
 * the shipping First Furrow or DEFS.
 */
export const ODD_FIRST: LevelDef = {
  id: 'first-furrow',
  name: 'Odd Furrow',
  blurb: '',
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
  startDew: 333,
  appleBites: 7,
  plants: ['bramblet', 'lancegrass'],
  bonuses: [{ id: 'spray', charges: 5 }],
  allowRush: false,
  waves: [wave('1A')],
  // An odd Crisp that its 7-bite apple can reach, so a browser test can earn it.
  crispBites: 6,
}

/** TEST_DEFS with a Bramblet at 7 dew. */
export const ODD_DEFS: GameDefs = {
  ...TEST_DEFS,
  plants: {
    ...TEST_DEFS.plants,
    bramblet: { ...TEST_DEFS.plants.bramblet, tiers: [{ ...TEST_DEFS.plants.bramblet.tiers[0]!, cost: 7 }] },
  },
}

/**
 * TEST_DEFS with a Bramblet that is no wall but strikes along a line of two cells: a hedge unlike the
 * fixtures' and the shipping one, to see that the field is drawn by the definitions a level plays by.
 */
export const STRIKING_HEDGE_DEFS: GameDefs = {
  ...TEST_DEFS,
  plants: {
    ...TEST_DEFS.plants,
    bramblet: {
      ...TEST_DEFS.plants.bramblet,
      wall: false,
      tiers: [
        { cost: 10, attack: { kind: 'line', damage: 5, range: 2, interval: 1, maxTargets: 1 }, note: '' },
      ],
    },
  },
}
