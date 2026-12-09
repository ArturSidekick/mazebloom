/**
 * Small, fast, seedable PRNG (mulberry32). The simulation never calls Math.random():
 * every random choice goes through an Rng so a (level, seed, command list) replays exactly.
 */
export interface Rng {
  /** Current internal state; store it to snapshot/restore the generator. */
  state: number
}

export function createRng(seed: number): Rng {
  return { state: seed >>> 0 }
}

/** Uniform float in [0, 1). */
export function nextFloat(rng: Rng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0
  let t = rng.state
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Uniform integer in [0, n). */
export function nextInt(rng: Rng, n: number): number {
  return Math.floor(nextFloat(rng) * n)
}

/** Uniform float in [min, max). */
export function nextRange(rng: Rng, min: number, max: number): number {
  return min + nextFloat(rng) * (max - min)
}
