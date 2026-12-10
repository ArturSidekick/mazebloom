import { RULES } from '../data/rules.ts'

/** Simulation ticks per second. Every duration in the sim is a whole number of ticks. */
export const TICK_RATE = 60

/** Seconds per simulation tick. */
export const TICK_DT = 1 / TICK_RATE

/** Converts seconds (as written in data files) to whole ticks, never less than one. */
export function secondsToTicks(seconds: number): number {
  return Math.max(1, Math.round(seconds * TICK_RATE))
}

// --- The shipping rule numbers, by their old names ------------------------------------------------
//
// These are aliases of RULES (src/data/rules.ts), kept so presentation code that names them still
// compiles. The sim itself never reads them: it reads world.defs.rules, which a test or harness may
// replace. Code that has a world at hand should prefer world.defs.rules too. See RulesDef for meanings.

export const SELL_REFUND = RULES.sellRefund
export const WAVE_CLEAR_BASE = RULES.waveClearBase
export const WAVE_CLEAR_PER_WAVE = RULES.waveClearPerWave
export const RUSH_BONUS = RULES.rushBonus
export const ROOTING_SECONDS = RULES.rootingSeconds
export const MID_WAVE_DETOUR_CAP = RULES.midWaveDetourCap
export const JAR_FULL = RULES.jarFull
export const JAR_PER_WAVE = RULES.jarPerWave
export const BONUS_COOLDOWN_SECONDS = RULES.bonusCooldownSeconds
