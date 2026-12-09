/**
 * What the game says when the simulation refuses a command. The sim answers with a reason code
 * (PlaceReason, GrowReason, ...); this turns it into a few friendly words for the toast.
 */
import type { Command } from '../sim/types.ts'

const NOT_ENOUGH_DEW = 'Not enough dew'

const PLACE: Record<string, string> = {
  tray: "Can't plant there",
  bounds: "Can't plant there",
  terrain: "Can't plant there",
  occupied: 'Already planted',
  insect: 'A bug is in the way',
  blocks: 'Bugs need a way through',
  reroutes: 'No re-routing mid-wave',
  dew: NOT_ENOUGH_DEW,
}

const GROW: Record<string, string> = {
  bounds: 'Nothing to grow there',
  empty: 'Nothing to grow there',
  notWall: 'Only a Bramblet can grow',
  notAttacker: "Can't grow into that",
  dew: NOT_ENOUGH_DEW,
}

const SELL: Record<string, string> = {
  bounds: 'Nothing to sell there',
  empty: 'Nothing to sell there',
  wave: 'Roots hold while bugs are about',
}

const BONUS: Record<string, string> = {
  tray: "Can't use that here",
  bounds: "Can't drop it there",
  target: "Can't drop it there",
  calm: 'Save it for the bugs',
  charges: 'No charges left',
  cooldown: 'Still cooling down',
}

const CALL: Record<string, string> = {
  fighting: 'Bugs are still coming',
}

const TABLES: Record<Command['type'], Record<string, string>> = {
  place: PLACE,
  grow: GROW,
  sell: SELL,
  bonus: BONUS,
  call: CALL,
}

/**
 * The toast for a refused command, or null when nothing should be said: the level is over (the result
 * screen is already saying it) or the reason is one this build does not know.
 */
export function reasonText(command: Command['type'], reason: string): string | null {
  if (reason === 'over') return null
  const table = TABLES[command]
  if (!table || !Object.hasOwn(table, reason)) return null
  return table[reason] ?? null
}

/** Every reason the sim can give, per command, for the test that no refusal goes unexplained. */
export const KNOWN_REASONS: Record<Command['type'], string[]> = {
  place: Object.keys(PLACE),
  grow: Object.keys(GROW),
  sell: Object.keys(SELL),
  bonus: Object.keys(BONUS),
  call: Object.keys(CALL),
}
