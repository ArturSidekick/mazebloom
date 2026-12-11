/**
 * The one looping sound: the low rumble of a charging beetle. Every other sound is a recipe with a
 * length of its own (sounds.ts); a charge lasts as long as the sim says, so this one is started and
 * stopped by the engine, from 'dashStarted' to the end of the dash (events.ts, trackDashers).
 *
 * It lives apart from sounds.ts so the engine's tests can stand in for the recipes and still see every
 * rumble started and stopped. Like a recipe it needs only a BaseAudioContext and an output node, so the
 * sound board renders it offline to measure it.
 */

/** Seconds the rumble takes to swell in, so it starts under the 'dash' kick and never with a click. */
export const RUMBLE_FADE_IN = 0.08
/** Seconds it takes to die away once stopped: the 'dashEnd' skid covers it. */
export const RUMBLE_FADE_OUT = 0.09
/**
 * Footfalls a second: the body of the rumble is beaten at this rate, so it reads as a heavy thing
 * running rather than as wind or a fan.
 */
const STRIDE_HZ = 9

/** A running loop. stop() and cut() are safe to call more than once, in any order, and never throw. */
export interface Loop {
  /**
   * Fades out from `at` (context time) and stops every source it started. Returns the context time by
   * which it is silent; a second call changes nothing and returns the same time.
   */
  stop(at: number): number
  /**
   * Silent at once, also in the middle of a fade: lets go of the output and stops every source now. Only
   * for a context whose clock stands still (suspended): there a fade is not heard until the clock runs
   * again, over whatever the player has gone on to, and a cut cannot click. On a playing context, stop().
   */
  cut(): void
}

/**
 * Starts the rumble at `t` into `out`. Two copies of the shared noise run at different rates through
 * different filters, so the one-second buffer does not repeat audibly: a deep floor under 160 Hz, felt
 * more than heard, and a body round 260 Hz that a phone speaker can still play.
 */
export function startRumble(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, t: number): Loop {
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(1, t + RUMBLE_FADE_IN)
  amp.connect(out)

  const sources: AudioScheduledSourceNode[] = []
  const band = (
    type: BiquadFilterType,
    hz: number,
    q: number,
    level: number,
    rate: number,
    offset: number,
  ) => {
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    src.playbackRate.value = rate
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = hz
    filter.Q.value = q
    const gain = ctx.createGain()
    gain.gain.value = level
    src.connect(filter).connect(gain)
    src.start(t, offset * noise.duration)
    sources.push(src)
    return gain
  }
  const floor = band('lowpass', 160, 0.7, 0.12, 1, 0.15)
  const body = band('bandpass', 260, 1.1, 0.26, 0.77, 0.62)

  // The stride: the body swells and sinks STRIDE_HZ times a second, between 0.35 and 1 of its level.
  const stride = ctx.createGain()
  stride.gain.value = 0.675
  const lfo = ctx.createOscillator()
  lfo.type = 'sine'
  lfo.frequency.value = STRIDE_HZ
  const depth = ctx.createGain()
  depth.gain.value = 0.325
  lfo.connect(depth).connect(stride.gain)
  lfo.start(t)
  sources.push(lfo)

  floor.connect(amp)
  body.connect(stride).connect(amp)

  let end: number | null = null
  let cut = false
  return {
    stop(at) {
      if (end !== null) return end
      const from = Math.max(at, t)
      end = from + RUMBLE_FADE_OUT + 0.01
      if (cut) return end
      const g = amp.gain
      try {
        g.cancelScheduledValues(from)
        // Hold what it is at (also mid-swell), then fade: a jump to 0 would click.
        g.setValueAtTime(from >= t + RUMBLE_FADE_IN ? 1 : (from - t) / RUMBLE_FADE_IN, from)
        g.linearRampToValueAtTime(0, from + RUMBLE_FADE_OUT)
      } catch {
        // a context already closed: the sources are stopped below all the same
      }
      for (const s of sources) {
        try {
          s.stop(end)
        } catch {
          // already stopped
        }
      }
      let live = sources.length
      for (const s of sources) {
        s.onended = () => {
          live -= 1
          if (live === 0) amp.disconnect()
        }
      }
      return end
    },
    cut() {
      if (cut) return
      cut = true
      try {
        amp.disconnect()
      } catch {
        // already let go
      }
      for (const s of sources) {
        try {
          // no time: now. A later stop() call replaces an earlier one, so this also ends a fade early.
          s.stop()
        } catch {
          // already stopped
        }
      }
    },
  }
}
