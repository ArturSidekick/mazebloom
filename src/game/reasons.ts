/**
 * What the game says when the simulation refuses a command. The sim answers with a reason code
 * (PlaceReason, GrowReason, ...); this turns it into a few friendly words for the toast, and into the
 * notes of the selection panel. Every player-facing refusal is worded here and nowhere else (the HUD
 * review page imports these too).
 */
import type {
  BonusReason,
  CallReason,
  Command,
  GrowReason,
  PlaceReason,
  PlantId,
  SellReason,
  UpgradeReason,
} from '../sim/types.ts'

/** The reason union of each command's check. A command added to the sim fails to compile here. */
type ReasonOf = {
  place: PlaceReason
  grow: GrowReason
  upgrade: UpgradeReason
  sell: SellReason
  bonus: BonusReason
  call: CallReason
}

/** A reason the player is told about: every one but 'over' (the result screen already speaks). */
export type SpokenReason<C extends Command['type']> = Exclude<ReasonOf[C], 'over'>

const NOT_ENOUGH_DEW = 'Not enough dew'

/** Why nothing can be sold during a wave: the toast for a refused sale and the note under Sell. */
export const SELL_NOTE_WAVE = 'Roots hold while bugs are about'
/** The note under Sell while a plant set this calm still returns everything. */
export const SELL_NOTE_FULL = 'Full refund until you call the wave'
/**
 * The padlock's words (SelectionInfo.finalNote) while a wave is under way: a grow or a tier bought now
 * cannot be taken back.
 */
export const FINAL_NOTE = 'Final until the wave ends'
/**
 * An upgrade this level's tier cap holds back: the note on the switched-off button and the toast for
 * a refused upgrade ('cap'), one string so the two never disagree.
 */
export const UPGRADE_NOTE_CAP = 'Not on this level'
/** The hint on an Upgrade that is on in calm (UpgradeInfo.note): what is bought now can be taken back. */
export const UPGRADE_NOTE_UNDO = 'Undo until you call the wave'

const PLACE: Record<SpokenReason<'place'>, string> = {
  tray: "Can't plant there",
  bounds: "Can't plant there",
  terrain: "Can't plant there",
  occupied: 'Already planted',
  insect: 'A bug is in the way',
  blocks: 'Bugs need a way through',
  reroutes: 'No re-routing mid-wave',
  dew: NOT_ENOUGH_DEW,
}

const GROW: Record<SpokenReason<'grow'>, string> = {
  bounds: 'Nothing to grow there',
  empty: 'Nothing to grow there',
  notWall: 'Only a Bramblet can grow',
  notAttacker: "Can't grow into that",
  dew: NOT_ENOUGH_DEW,
}

const UPGRADE: Record<SpokenReason<'upgrade'>, string> = {
  bounds: 'Nothing to upgrade there',
  empty: 'Nothing to upgrade there',
  top: 'Already at its top tier',
  cap: UPGRADE_NOTE_CAP,
  dew: NOT_ENOUGH_DEW,
}

const SELL: Record<SpokenReason<'sell'>, string> = {
  bounds: 'Nothing to sell there',
  empty: 'Nothing to sell there',
  wave: SELL_NOTE_WAVE,
}

// 'target' is one sentence for every bonus while burn is the only effect that can miss; the haste
// and strike bonuses of a later slice bring their own words ("Drop it on a plant", "No bug in reach").
const BONUS: Record<SpokenReason<'bonus'>, string> = {
  tray: "Can't use that here",
  bounds: "Can't drop it there",
  target: "Can't drop it there",
  calm: 'Save it for the bugs',
  charges: 'No charges left',
  cooldown: 'Still cooling down',
}

const CALL: Record<SpokenReason<'call'>, string> = {
  fighting: 'Bugs are still coming',
}

const TABLES: { [C in Command['type']]: Record<SpokenReason<C>, string> } = {
  place: PLACE,
  grow: GROW,
  upgrade: UPGRADE,
  sell: SELL,
  bonus: BONUS,
  call: CALL,
}

/**
 * The toast for a refused command, or null when nothing should be said: the level is over (the result
 * screen is already saying it) or the reason is one this build does not know. `reason` is a plain
 * string because a `rejected` event carries it as one.
 */
export function reasonText(command: Command['type'], reason: string): string | null {
  if (reason === 'over') return null
  if (!Object.hasOwn(TABLES, command)) return null
  const table: Record<string, string> = TABLES[command]
  if (!Object.hasOwn(table, reason)) return null
  return table[reason] ?? null
}

/**
 * The note on a switched-off Grow option: how much dew is missing when that is the reason (`short`),
 * otherwise the toast's words. Empty when the option is allowed, or when the level is over.
 */
export function growNote(reason: GrowReason | null, short: number): string {
  if (reason === null) return ''
  if (reason === 'dew') return dewNote(short)
  return reasonText('grow', reason) ?? ''
}

/**
 * UpgradeInfo.note. Switched off: how much dew is missing (`short`), or the toast's words ("Not on
 * this level" for the cap). Switched on: in calm the reminder that it can be undone until the call;
 * during a wave nothing, because the padlock's words are SelectionInfo.finalNote (FINAL_NOTE). Empty
 * when the level is over.
 *
 * `older` is whether the plant stood through a call (`spentBefore > 0`). Only such a plant gets an
 * Undo (row 131). One placed in this calm is sold back whole instead (row 133): its sell button reads
 * "Sell" and already says "Full refund until you call the wave", so no Undo is promised and the panel
 * does not print the same words twice.
 */
export function upgradeNote(
  reason: UpgradeReason | null,
  short: number,
  wave: boolean,
  older = true,
): string {
  if (reason === null) return wave || !older ? '' : UPGRADE_NOTE_UNDO
  if (reason === 'dew') return dewNote(short)
  return reasonText('upgrade', reason) ?? ''
}

/**
 * The note under the sell button when it reads "Undo" (SellCheck.undo): what the plant goes back to,
 * from SellCheck.becomes. `kind` is the plant as it stands and `name` the display name of
 * `becomes.kind` (this file imports types only, so the caller looks it up in world.defs). A kind that
 * changes back is named ("Back to Bramblet"); a kind that stays says its tier ("Back to tier 1").
 * Empty when the press is not an undo.
 */
export function undoNote(
  kind: PlantId,
  becomes: { kind: PlantId; tier: number } | null,
  name: string,
): string {
  if (becomes === null) return ''
  return becomes.kind === kind ? `Back to tier ${becomes.tier}` : `Back to ${name}`
}

function dewNote(short: number): string {
  return `Need ${short} more dew`
}

/** Every reason the sim can give but 'over', per command, for the test that no refusal goes unexplained. */
export const KNOWN_REASONS: { [C in Command['type']]: SpokenReason<C>[] } = {
  place: keysOf(PLACE),
  grow: keysOf(GROW),
  upgrade: keysOf(UPGRADE),
  sell: keysOf(SELL),
  bonus: keysOf(BONUS),
  call: keysOf(CALL),
}

function keysOf<K extends string>(table: Record<K, string>): K[] {
  return Object.keys(table) as K[]
}
