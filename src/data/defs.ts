import type { GameDefs } from '../sim/types.ts'
import { BONUSES } from './bonuses.ts'
import { INSECTS } from './insects.ts'
import { PLANTS } from './plants.ts'
import { RULES } from './rules.ts'

/**
 * The shipping definitions, the default of createWorld. It holds the very objects exported above, not
 * copies, so a balance harness that scales INSECTS in place between games is seen by the next world.
 */
export const DEFS: GameDefs = { plants: PLANTS, insects: INSECTS, bonuses: BONUSES, rules: RULES }
