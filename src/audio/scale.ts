/**
 * One major pentatonic scale shared by every tuned sound, so anything that overlaps stays consonant.
 * Steps count scale degrees from the root: step 5 is the root an octave up, step -5 an octave down.
 */
const DEGREES = [0, 2, 4, 7, 9] as const

/** C5. Bright enough for small plucks; low knocks reach down a couple of octaves. */
export const ROOT_HZ = 523.25

/** Semitones above the root for a scale step (negative steps go below it). */
export function stepSemitones(step: number): number {
  const s = Math.round(step)
  const octave = Math.floor(s / 5)
  const degree = DEGREES[s - octave * 5] ?? 0
  return octave * 12 + degree
}

/** Frequency ratio of a scale step against the root; usable as a pitch multiplier. */
export function stepRatio(step: number): number {
  return 2 ** (stepSemitones(step) / 12)
}

/** Frequency in Hz of a scale step. */
export function note(step: number): number {
  return ROOT_HZ * stepRatio(step)
}
