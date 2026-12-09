/**
 * Fixed-step clock. The simulation always advances in whole ticks of TICK_DT seconds, whatever the
 * display refresh rate or game speed, so a level plays out identically on every device.
 */
import { TICK_DT } from '../sim/constants.ts'

/** Real time fed in per frame is clamped, so a background tab does not fast-forward the game. */
const MAX_FRAME_SECONDS = 0.1
/** Upper bound on ticks per frame at 1x speed; scaled by the speed multiplier. */
const MAX_TICKS_PER_FRAME_AT_1X = 6

export interface Clock {
  /** Game speed multiplier (1 = normal). */
  speed: number
  paused: boolean
  /** Unspent simulated time, in seconds. Always in [0, TICK_DT). */
  accumulator: number
}

export function createClock(): Clock {
  return { speed: 1, paused: false, accumulator: 0 }
}

/**
 * Feed real elapsed seconds; returns how many simulation ticks to run this frame.
 * Never returns more than a bounded number of ticks, so a slow device degrades to slow motion
 * instead of freezing.
 */
export function advanceClock(clock: Clock, realSeconds: number): number {
  if (clock.paused || clock.speed <= 0 || !(realSeconds > 0)) return 0
  const dt = Math.min(realSeconds, MAX_FRAME_SECONDS)
  clock.accumulator += dt * clock.speed
  let ticks = Math.floor(clock.accumulator / TICK_DT + 1e-9)
  const cap = Math.ceil(MAX_TICKS_PER_FRAME_AT_1X * clock.speed)
  if (ticks > cap) {
    ticks = cap
    clock.accumulator = 0
  } else {
    clock.accumulator = Math.max(0, clock.accumulator - ticks * TICK_DT)
  }
  return ticks
}
