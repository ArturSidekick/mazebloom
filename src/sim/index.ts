/**
 * Public surface of the simulation. Everything outside src/sim imports from here (and from types.ts,
 * constants.ts, grid.ts, rng.ts), never from the sim's internal files.
 *
 * THE RULES (this comment is the specification; the tests pin it down)
 *
 * step(world, commands) does exactly this, in this order:
 *  1. If the phase is 'won' or 'lost': every command is rejected with reason 'over' and nothing else
 *     happens (the tick does not advance).
 *  2. Commands are applied in array order. Each is validated by the matching check* function; a refused
 *     command changes nothing and emits a 'rejected' event carrying the reason.
 *  3. If the phase is 'wave', one tick of battle is simulated:
 *     a. Spawn every pending insect whose tick has come (pending order). It appears at the centre of
 *        its entrance cell with the entrance heading, from = to-be-left entrance cell, and takes its
 *        first step by the step rule. Emits 'spawned'.
 *     b. Slows: each insect's `slow` = the smallest factor among rooted slow plants whose aura holds its
 *        centre (1 if none).
 *     c. Move: progress += speed * slow * TICK_DT. On reaching the centre of `to` the remainder carries
 *        over into the next step. Arriving at the apple cell: the apple loses the insect's bites (not
 *        below 0), 'bite' is emitted, the insect is removed (no bounty, counts as a leak). If bites
 *        reach 0 the phase becomes 'lost' at once, 'lost' is emitted and the tick ends.
 *        Otherwise the next step is chosen by the step rule (grid.nextHeading).
 *     d. Zones: every insect inside an active cloud takes dps * TICK_DT; every insect whose cell is
 *        burning takes dps * TICK_DT and its `ablaze` timer is refilled; an insect not in a burning cell
 *        with ablaze > 0 takes ablazeDps * TICK_DT and the timer runs down. Several clouds (or fires)
 *        over one insect do not stack: the strongest applies. Then every zone's ttl drops by one and
 *        expired zones are removed.
 *     e. Plants, in id order: rooting and cooldown run down by one. A rooted, ready attacker with at
 *        least one target attacks at once (so a fast insect is never skipped) and its cooldown is set to
 *        its interval. Each hit deals max(1, damage - armour). Emits one 'attack' and one 'hit' per
 *        target. Hits land immediately; a later plant in the same tick sees the reduced hp.
 *     f. Deaths, in insect id order: every insect at hp <= 0 is removed, its bounty is paid and 'died' is
 *        emitted with the source of the killing blow.
 *     g. Waves: each started wave whose waveRemaining just reached 0 is cleared: pay
 *        WAVE_CLEAR_BASE + WAVE_CLEAR_PER_WAVE * (index + 1), add JAR_PER_WAVE to the jar (capped at
 *        JAR_FULL), emit 'waveCleared'. While the jar is full and some offered bonus is below its cap,
 *        the jar empties into one charge of the bonus with the lowest charges / cap (ties: tray order)
 *        and 'chargeGained' is emitted.
 *        When no insect is alive and none is pending: if that was the last wave the phase becomes 'won'
 *        ('won' is emitted, wave = waves.length); otherwise the phase becomes 'calm', wave advances to
 *        the next index, zones are removed and every plant's cooldown, rooting and the bonus cooldown
 *        are reset to 0.
 *  4. tick += 1.
 *
 * In 'calm' only steps 2 and 4 happen: nothing moves, nothing spawns.
 *
 * Placement (checkPlace), reasons tested in this order: over, tray, bounds, terrain (not buildable, an
 * entrance, or the apple), occupied, insect (some insect has from === cell or to === cell), blocks (in
 * the flow field with the cell blocked, some entrance or some insect's `to` cell cannot reach the apple),
 * reroutes (for some live insect, newFlow[to] - flow[to] > MID_WAVE_DETOUR_CAP), dew.
 * A placed plant blocks at once. Placed in calm it is ready at once and its cost is recorded in
 * spentNow; placed during a wave it roots for ROOTING_SECONDS and its cost goes to spentBefore.
 *
 * Growing a wall into an attacker costs the price difference, never changes the route, and is always
 * allowed when affordable; during a wave the grown plant roots for ROOTING_SECONDS. The plant keeps its
 * id and cell.
 *
 * Selling is possible only in calm and returns spentNow + floor(spentBefore * SELL_REFUND).
 *
 * Calling: in calm it starts wave `world.wave`: every plant's spentNow is folded into spentBefore, all
 * the wave's spawns are scheduled (group delay + i * spacing after the current tick, the first insect
 * of an undelayed group on the very next battle tick) and the phase becomes 'wave'. During a wave it is
 * a rush, allowed only when level.allowRush, spawningDone and another wave remains: the next wave is
 * scheduled on top of the current one and RUSH_BONUS dew is paid at once. Emits 'waveStarted'.
 *
 * Bonuses can be dropped only during a wave, when a charge is left and the shared cooldown is over.
 * The drop cell is the cell (x, y); a burn dropped on a non-walkable cell starts from the nearest
 * walkable cell instead (smallest squared distance between cell centres, ties by lowest cell index).
 *
 * Determinism: only + - * / Math.sqrt, Math.floor, Math.min/max and the Rng. No Math.random, no
 * Math.sin/cos/pow, no Date, no iteration over object key order that could vary.
 */
import type { Heading } from './grid.ts'
import type {
  BonusCheck,
  BonusId,
  CallCheck,
  Command,
  GrowCheck,
  LevelDef,
  PlaceCheck,
  Plant,
  PlantId,
  SellCheck,
  SpawnGroup,
  World,
} from './types.ts'

function todo(): never {
  throw new Error('sim not implemented yet')
}

/**
 * Heading for an entrance that does not name one: east on the left edge, west on the right edge, south
 * on the top edge, north on the bottom edge (tested in that order), east for an interior cell.
 */
export function defaultEntranceHeading(_cols: number, _rows: number, _x: number, _y: number): Heading {
  return todo()
}

/** Problems with a level definition, as human-readable strings. Empty when the level is sound. */
export function validateLevel(_level: LevelDef): string[] {
  return todo()
}

/** A fresh world in the 'calm' phase before wave 0. Throws if validateLevel finds problems. */
export function createWorld(_level: LevelDef, _seed = 1): World {
  return todo()
}

/** Applies `commands`, then advances the world by one tick. See THE RULES above. */
export function step(_world: World, _commands?: readonly Command[]): void {
  todo()
}

/** Would `{ type: 'place', plant, x, y }` succeed right now, and what would the routes become? Pure. */
export function checkPlace(_world: World, _plant: PlantId, _x: number, _y: number): PlaceCheck {
  return todo()
}

/** Would `{ type: 'grow', x, y, into }` succeed right now, and what would it cost? Pure. */
export function checkGrow(_world: World, _x: number, _y: number, _into: PlantId): GrowCheck {
  return todo()
}

/** Would `{ type: 'sell', x, y }` succeed right now, and what would it return? Pure. */
export function checkSell(_world: World, _x: number, _y: number): SellCheck {
  return todo()
}

/** Would `{ type: 'bonus', bonus, x, y }` succeed right now, and what would it affect? Pure. */
export function checkBonus(_world: World, _bonus: BonusId, _x: number, _y: number): BonusCheck {
  return todo()
}

/** Would `{ type: 'call' }` succeed right now, and would it be a rush? Pure. */
export function checkCall(_world: World): CallCheck {
  return todo()
}

/**
 * The cells a `plant` standing on (x, y) could strike or slow, given the grid as it is now:
 * line: every cell of its four arms; ring: its in-bounds neighbours (8 at most); slow: every other cell
 * whose centre is within the radius; wall: none. Cells are returned whether or not they are walkable.
 * Works for an existing plant's cell and for an empty cell (a preview). Pure.
 */
export function plantCoverage(_world: World, _plant: PlantId, _x: number, _y: number): number[] {
  return todo()
}

/** The plant on cell (x, y), or null. */
export function plantAtCell(_world: World, _x: number, _y: number): Plant | null {
  return todo()
}

/** The plant with this id, or null. */
export function plantById(_world: World, _id: number): Plant | null {
  return todo()
}

/** The spawn groups of the wave the next call would start, or null when no wave is left to call. */
export function nextWavePreview(_world: World): SpawnGroup[] | null {
  return todo()
}
