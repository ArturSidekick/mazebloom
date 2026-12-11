/**
 * The aimed plant of the renderer review page (scenes.ts), built as the shell builds it (src/game/input.ts,
 * ghostFor). A module of its own so that a unit test can hold it to the shell's rules: scenes.ts runs the
 * page as it is imported. A development tool, not part of the game.
 */
import { checkPlace, plantCoverage, sightLost, wouldBreakDare } from '../sim/index.ts'
import type { PlaceReason, PlantId, World } from '../sim/types.ts'
import type { Ghost } from './types.ts'

/**
 * The refusals that mean no plant can stand on the cell at all (src/game/input.ts, NOWHERE_TO_STAND): a
 * ghost there takes nobody's line, so it crosses out nothing, as in the game.
 */
const NOWHERE_TO_STAND: ReadonlySet<PlaceReason | null> = new Set([
  'over',
  'tray',
  'bounds',
  'terrain',
  'occupied',
])

/** The aimed plant as the shell builds it: a ghost is always tier 1, and wears the star as the sim says. */
export function plantGhost(world: World, kind: PlantId, x: number, y: number): Ghost {
  const check = checkPlace(world, kind, x, y)
  return {
    kind: 'plant',
    plant: kind,
    x,
    y,
    check,
    coverage: plantCoverage(world, kind, x, y, 1),
    grow: false,
    growOk: false,
    blinds: NOWHERE_TO_STAND.has(check.reason) ? [] : sightLost(world, x, y),
    breaksDare: check.ok && wouldBreakDare(world, { type: 'place', plant: kind, x, y }),
  }
}
