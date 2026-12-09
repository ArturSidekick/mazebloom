/** Simulation ticks per second. Every duration in the sim is a whole number of ticks. */
export const TICK_RATE = 60

/** Seconds per simulation tick. */
export const TICK_DT = 1 / TICK_RATE

/** Converts seconds (as written in data files) to whole ticks, never less than one. */
export function secondsToTicks(seconds: number): number {
  return Math.max(1, Math.round(seconds * TICK_RATE))
}

// --- Economy and rules shared by every level -------------------------------------------------------

/** Share of earlier spending returned when a plant is sold (rounded down). Spending in the current calm is returned in full. */
export const SELL_REFUND = 0.75

/** Dew for clearing wave n (1-based): WAVE_CLEAR_BASE + WAVE_CLEAR_PER_WAVE * n. */
export const WAVE_CLEAR_BASE = 10
export const WAVE_CLEAR_PER_WAVE = 2

/** Dew paid at once for calling the next wave while the current one is still being fought. */
export const RUSH_BONUS = 15

/**
 * Seconds a plant placed or grown during a wave needs before it attacks or slows. It blocks at once.
 * (Rooting runs down before the attack check, so the first attack can land one tick early; see DECISIONS.)
 */
export const ROOTING_SECONDS = 2

/**
 * The "roots hold" rule. While insects are on the field nothing can be sold, and a new plant may not
 * lengthen the way of any insect already walking, or still due from its burrow, by more than this many
 * steps. 0 = no re-routing at all
 * mid-wave; the player shapes the maze in calm and reinforces it during the fight.
 */
export const MID_WAVE_DETOUR_CAP = 0

/** The jar: each cleared wave adds JAR_PER_WAVE; at JAR_FULL it becomes one bonus charge. */
export const JAR_FULL = 100
export const JAR_PER_WAVE = 40

/** Seconds after dropping a bonus before another may be dropped. */
export const BONUS_COOLDOWN_SECONDS = 2
