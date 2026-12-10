/** step(): commands first, then one tick of battle. See THE RULES in index.ts. */
import { battleTick } from './battle.ts'
import { applyBonus } from './bonuses.ts'
import { applyGrow, applyPlace, applySell, applyUpgrade } from './placement.ts'
import type { Command, World } from './types.ts'
import { applyCall } from './waves.ts'
import { isOver, reject } from './world.ts'

const NO_COMMANDS: readonly Command[] = []

// A list, not a lookup table: a table would also "know" names like toString that every object carries.
const KNOWN_TYPES: readonly string[] = ['place', 'grow', 'upgrade', 'sell', 'bonus', 'call']

/** Applies `commands`, then advances the world by one tick. See THE RULES in index.ts. */
export function step(world: World, commands: readonly Command[] = NO_COMMANDS): void {
  if (isOver(world)) {
    for (const command of commands) {
      // A type the sim does not know is ignored in every phase, so it is not rejected here either.
      if (!KNOWN_TYPES.includes(command.type)) continue
      if (command.type === 'call') reject(world, 'call', 'over', -1, -1)
      else reject(world, command.type, 'over', command.x, command.y)
    }
    return
  }
  for (const command of commands) {
    if (command.type === 'place') applyPlace(world, command)
    else if (command.type === 'grow') applyGrow(world, command)
    else if (command.type === 'upgrade') applyUpgrade(world, command)
    else if (command.type === 'sell') applySell(world, command)
    else if (command.type === 'bonus') applyBonus(world, command)
    else if (command.type === 'call') applyCall(world)
  }
  if (world.phase === 'wave') battleTick(world)
  world.tick += 1
}
