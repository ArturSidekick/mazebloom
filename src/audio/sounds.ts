/**
 * The sound recipes: a soft, organic "garden toy" palette built from three primitives (an enveloped
 * oscillator, a filtered noise burst, a two-operator FM voice). Recipes only need a BaseAudioContext and
 * an output node, so the same code plays live and renders into an OfflineAudioContext for tests.
 *
 * Pitch scales frequencies only, never times, so a recipe's stated duration holds at any pitch.
 */
import { note } from './scale.ts'
import type { SoundId } from './types.ts'

/** Everything a recipe needs to schedule one sound. */
export interface Voice {
  ctx: BaseAudioContext
  out: AudioNode
  /** Start time on the context clock. */
  t: number
  /** Frequency multiplier. */
  pitch: number
  noise: AudioBuffer
  /** Every source started for this voice, so the engine can cut it when stealing. */
  sources: AudioScheduledSourceNode[]
}

export interface Recipe {
  /** Seconds after the start by which the sound is below -60 dBFS (checked by e2e/audio.spec.ts). */
  duration: number
  /** Battle sounds must stay short (under about 400 ms). */
  battle: boolean
  build(v: Voice): void
}

/** Exponential ramps cannot reach 0; decay to this, then a short linear tail to 0. */
const EPS = 0.0001
const TAIL = 0.008

interface Env {
  /** Seconds after the voice start. */
  at?: number
  attack?: number
  decay: number
  peak: number
}

function envelope(param: AudioParam, start: number, env: Env): number {
  const attack = env.attack ?? 0.003
  param.setValueAtTime(0, start)
  param.linearRampToValueAtTime(env.peak, start + attack)
  param.exponentialRampToValueAtTime(EPS, start + attack + env.decay)
  param.linearRampToValueAtTime(0, start + attack + env.decay + TAIL)
  return start + attack + env.decay + TAIL
}

function nyquistSafe(ctx: BaseAudioContext, hz: number): number {
  return Math.min(Math.max(hz, 20), ctx.sampleRate * 0.45)
}

interface ToneOpts extends Env {
  type?: OscillatorType
  freq: number
  /** Glide target and time; the glide is exponential. */
  to?: number
  glide?: number
  /** Optional lowpass to dull the timbre. */
  lowpass?: number
}

/** An oscillator with a pitch glide and an attack / exponential-decay gain envelope. */
function tone(v: Voice, o: ToneOpts): void {
  const { ctx } = v
  const start = v.t + (o.at ?? 0)
  const osc = ctx.createOscillator()
  osc.type = o.type ?? 'triangle'
  osc.frequency.setValueAtTime(nyquistSafe(ctx, o.freq * v.pitch), start)
  if (o.to !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(nyquistSafe(ctx, o.to * v.pitch), start + (o.glide ?? 0.05))
  }
  const amp = ctx.createGain()
  const end = envelope(amp.gain, start, o)
  if (o.lowpass !== undefined) {
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = nyquistSafe(ctx, o.lowpass * v.pitch)
    lp.Q.value = 0.5
    osc.connect(lp).connect(amp)
  } else {
    osc.connect(amp)
  }
  amp.connect(v.out)
  osc.start(start)
  osc.stop(end + 0.01)
  v.sources.push(osc)
}

interface NoiseOpts extends Env {
  filter: BiquadFilterType
  freq: number
  /** Exponential sweep of the filter frequency over the attack + decay. */
  to?: number
  q?: number
  /** Where to read the shared noise buffer (0..1 of its length) so layered bursts do not correlate. */
  offset?: number
}

/** A burst from the shared noise buffer through one biquad filter. */
function noise(v: Voice, o: NoiseOpts): void {
  const { ctx } = v
  const start = v.t + (o.at ?? 0)
  const src = ctx.createBufferSource()
  src.buffer = v.noise
  src.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = o.filter
  filter.Q.value = o.q ?? 0.8
  filter.frequency.setValueAtTime(nyquistSafe(ctx, o.freq * v.pitch), start)
  if (o.to !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      nyquistSafe(ctx, o.to * v.pitch),
      start + (o.attack ?? 0.003) + o.decay,
    )
  }
  const amp = ctx.createGain()
  const end = envelope(amp.gain, start, o)
  src.connect(filter).connect(amp).connect(v.out)
  src.start(start, (o.offset ?? 0) * v.noise.duration)
  src.stop(end + 0.01)
  v.sources.push(src)
}

interface FmOpts extends Env {
  freq: number
  /** Modulator frequency = carrier * ratio. */
  ratio: number
  /** Modulation index at the start; it decays with the note, so the tone mellows as it fades. */
  index: number
}

/** Two-operator FM: bells, tinks and soft horns. */
function fm(v: Voice, o: FmOpts): void {
  const { ctx } = v
  const start = v.t + (o.at ?? 0)
  const carrierHz = nyquistSafe(ctx, o.freq * v.pitch)
  const carrier = ctx.createOscillator()
  carrier.type = 'sine'
  carrier.frequency.value = carrierHz
  const mod = ctx.createOscillator()
  mod.type = 'sine'
  mod.frequency.value = carrierHz * o.ratio
  const depth = ctx.createGain()
  envelope(depth.gain, start, { attack: o.attack, decay: o.decay, peak: o.index * carrierHz * o.ratio })
  mod.connect(depth).connect(carrier.frequency)
  const amp = ctx.createGain()
  const end = envelope(amp.gain, start, o)
  carrier.connect(amp).connect(v.out)
  carrier.start(start)
  mod.start(start)
  carrier.stop(end + 0.01)
  mod.stop(end + 0.01)
  v.sources.push(carrier, mod)
}

/** One second of white noise from a fixed seed, so renders (and their measured peaks) are reproducible. */
export function makeNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 0x9e3779b9
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = (seed / 0x100000000) * 2 - 1
  }
  return buffer
}

/** Crackle times for fire, fixed so the sound (and its test) is deterministic. */
const CRACKLES = [0.06, 0.11, 0.19, 0.24, 0.31, 0.37, 0.44]

export const RECIPES: Record<SoundId, Recipe> = {
  tap: {
    duration: 0.07,
    battle: false,
    build(v) {
      tone(v, { freq: note(5), to: note(5) * 0.97, glide: 0.06, decay: 0.07, peak: 0.22 })
      noise(v, { filter: 'bandpass', freq: 2600, q: 2, decay: 0.02, peak: 0.08 })
    },
  },
  arm: {
    duration: 0.1,
    battle: false,
    build(v) {
      tone(v, { freq: note(7), to: note(7) * 0.98, glide: 0.08, decay: 0.09, peak: 0.18 })
      tone(v, { type: 'sine', freq: note(2), decay: 0.1, peak: 0.16 })
      noise(v, { filter: 'bandpass', freq: 3200, q: 2, decay: 0.015, peak: 0.07, offset: 0.3 })
    },
  },
  place: {
    duration: 0.24,
    battle: false,
    build(v) {
      // soft thud of soil, a leafy rustle, then a small rising pluck as the plant takes
      tone(v, { type: 'sine', freq: 150, to: 60, glide: 0.1, decay: 0.12, peak: 0.45 })
      noise(v, { filter: 'bandpass', freq: 3200, to: 1800, q: 0.7, attack: 0.012, decay: 0.12, peak: 0.12 })
      tone(v, { at: 0.06, freq: note(0), to: note(2), glide: 0.04, decay: 0.2, peak: 0.16 })
    },
  },
  placeWall: {
    duration: 0.13,
    battle: false,
    build(v) {
      tone(v, { type: 'sine', freq: 130, to: 55, glide: 0.08, decay: 0.09, peak: 0.42 })
      noise(v, { filter: 'lowpass', freq: 1200, q: 0.5, attack: 0.006, decay: 0.07, peak: 0.12, offset: 0.5 })
      tone(v, { at: 0.03, freq: note(-3), decay: 0.1, peak: 0.14, lowpass: 900 })
    },
  },
  grow: {
    duration: 0.3,
    battle: false,
    build(v) {
      tone(v, { freq: note(0), to: note(5), glide: 0.17, attack: 0.01, decay: 0.26, peak: 0.18 })
      tone(v, { type: 'sine', at: 0.16, freq: note(10), decay: 0.12, peak: 0.06 })
      noise(v, { filter: 'bandpass', freq: 2500, to: 5000, q: 0.8, attack: 0.04, decay: 0.12, peak: 0.05 })
    },
  },
  sell: {
    duration: 0.2,
    battle: false,
    build(v) {
      tone(v, { freq: note(4), to: note(0), glide: 0.12, decay: 0.18, peak: 0.2 })
      fm(v, { at: 0.07, freq: note(12), ratio: 1.41, index: 1.5, decay: 0.14, peak: 0.08 })
    },
  },
  error: {
    duration: 0.22,
    battle: false,
    build(v) {
      // two low muted knocks: dull, never harsh
      for (const [at, step] of [
        [0, -8],
        [0.12, -10],
      ] as const) {
        tone(v, {
          type: 'sine',
          at,
          freq: note(step) * 1.4,
          to: note(step),
          glide: 0.03,
          decay: 0.09,
          peak: 0.36,
        })
        noise(v, { filter: 'lowpass', at, freq: 700, decay: 0.03, peak: 0.1, offset: at })
      }
    },
  },
  lance: {
    duration: 0.15,
    battle: true,
    build(v) {
      noise(v, { filter: 'bandpass', freq: 1400, to: 5200, q: 1.2, attack: 0.035, decay: 0.09, peak: 0.3 })
      tone(v, { at: 0.1, freq: note(10), decay: 0.035, peak: 0.08 })
    },
  },
  coil: {
    duration: 0.12,
    battle: true,
    build(v) {
      noise(v, { filter: 'bandpass', freq: 600, to: 2600, q: 1, attack: 0.05, decay: 0.025, peak: 0.1 })
      noise(v, {
        filter: 'highpass',
        at: 0.06,
        freq: 2200,
        q: 0.7,
        attack: 0.001,
        decay: 0.05,
        peak: 0.32,
        offset: 0.4,
      })
      tone(v, { type: 'sine', at: 0.06, freq: 1900, to: 450, glide: 0.03, decay: 0.04, peak: 0.12 })
    },
  },
  hit: {
    duration: 0.05,
    battle: true,
    build(v) {
      noise(v, { filter: 'bandpass', freq: 1300, q: 1, attack: 0.001, decay: 0.035, peak: 0.22, offset: 0.2 })
      tone(v, { type: 'sine', freq: 240, to: 110, glide: 0.04, attack: 0.001, decay: 0.045, peak: 0.2 })
    },
  },
  hitArmour: {
    duration: 0.1,
    battle: true,
    build(v) {
      fm(v, { freq: note(3) * 2, ratio: 2.76, index: 1.2, attack: 0.001, decay: 0.11, peak: 0.1 })
      tone(v, { type: 'sine', freq: 170, to: 120, glide: 0.03, attack: 0.001, decay: 0.035, peak: 0.16 })
    },
  },
  pop: {
    duration: 0.07,
    battle: true,
    build(v) {
      tone(v, {
        type: 'sine',
        freq: note(-2),
        to: note(5),
        glide: 0.04,
        attack: 0.002,
        decay: 0.07,
        peak: 0.28,
      })
      noise(v, { filter: 'highpass', freq: 3000, attack: 0.001, decay: 0.008, peak: 0.08, offset: 0.7 })
    },
  },
  bite: {
    duration: 0.21,
    battle: true,
    build(v) {
      tone(v, { type: 'sine', freq: 120, to: 45, glide: 0.18, attack: 0.002, decay: 0.24, peak: 0.5 })
      for (const [i, at] of [0, 0.045, 0.09].entries()) {
        noise(v, {
          filter: 'bandpass',
          at,
          freq: 2000 - i * 400,
          q: 0.7,
          attack: 0.002,
          decay: 0.06,
          peak: 0.22 - i * 0.05,
          offset: 0.1 + i * 0.27,
        })
      }
    },
  },
  spray: {
    duration: 0.8,
    battle: false,
    build(v) {
      noise(v, { filter: 'highpass', freq: 3500, to: 5500, q: 0.5, attack: 0.06, decay: 0.92, peak: 0.12 })
      noise(v, { filter: 'bandpass', freq: 7000, q: 0.6, attack: 0.03, decay: 0.3, peak: 0.06, offset: 0.55 })
    },
  },
  fire: {
    duration: 0.5,
    battle: false,
    build(v) {
      noise(v, { filter: 'lowpass', freq: 300, to: 1600, q: 0.9, attack: 0.15, decay: 0.42, peak: 0.3 })
      for (const [i, at] of CRACKLES.entries()) {
        noise(v, {
          filter: 'highpass',
          at,
          freq: 2500 + (i % 3) * 900,
          attack: 0.001,
          decay: 0.012,
          peak: 0.14 - i * 0.012,
          offset: i * 0.13,
        })
      }
    },
  },
  waveStart: {
    duration: 0.6,
    battle: false,
    build(v) {
      // a three-note rising call on a soft horn
      for (const [i, step] of [0, 2, 3].entries()) {
        const last = i === 2
        fm(v, {
          at: i * 0.12,
          freq: note(step - 5),
          ratio: 1,
          index: 0.9,
          attack: 0.015,
          decay: last ? 0.42 : 0.2,
          peak: 0.15,
        })
      }
    },
  },
  waveClear: {
    duration: 1.15,
    battle: false,
    build(v) {
      // a quartal chord resolving to a warm major triad
      for (const step of [-1, 1, 3]) {
        tone(v, { type: 'sine', freq: note(step - 5), attack: 0.02, decay: 0.4, peak: 0.1 })
        tone(v, { freq: note(step), attack: 0.01, decay: 0.25, peak: 0.04 })
      }
      for (const step of [0, 2, 3, 5]) {
        tone(v, { type: 'sine', at: 0.28, freq: note(step - 5), attack: 0.02, decay: 0.95, peak: 0.09 })
        tone(v, { at: 0.28, freq: note(step), attack: 0.01, decay: 0.5, peak: 0.035 })
      }
    },
  },
  charge: {
    duration: 0.3,
    battle: false,
    build(v) {
      for (const [i, step] of [10, 12, 14].entries()) {
        fm(v, {
          at: i * 0.05,
          freq: note(step),
          ratio: 3.5,
          index: 1.2,
          attack: 0.002,
          decay: 0.24,
          peak: 0.09,
        })
      }
    },
  },
  dew: {
    duration: 0.07,
    battle: true,
    build(v) {
      tone(v, {
        type: 'sine',
        freq: note(4),
        to: note(9),
        glide: 0.03,
        attack: 0.002,
        decay: 0.07,
        peak: 0.16,
      })
    },
  },
  win: {
    duration: 0.95,
    battle: false,
    build(v) {
      const steps = [0, 2, 3, 5]
      for (const [i, step] of steps.entries()) {
        const last = i === steps.length - 1
        const decay = last ? 0.7 : 0.16
        tone(v, { at: i * 0.1, freq: note(step), attack: 0.005, decay, peak: 0.16 })
        tone(v, { type: 'sine', at: i * 0.1, freq: note(step - 5), attack: 0.005, decay, peak: 0.12 })
      }
      tone(v, { type: 'sine', at: 0.3, freq: note(-2) / 2, attack: 0.02, decay: 0.7, peak: 0.12 })
    },
  },
  lose: {
    duration: 1.55,
    battle: false,
    build(v) {
      const steps = [3, 2, 0, -2]
      for (const [i, step] of steps.entries()) {
        const last = i === steps.length - 1
        tone(v, {
          at: i * 0.26,
          freq: note(step - 5),
          attack: 0.02,
          decay: last ? 0.95 : 0.4,
          peak: 0.2,
          lowpass: 900,
        })
      }
    },
  },
  upgrade: {
    duration: 0.29,
    battle: false,
    build(v) {
      // A plant puts on a tier: three woody plucks climbing like rungs, the last one held, over a leafy
      // rustle. Grow is one long glide an octave up with a high sparkle; this is three onsets, a fifth
      // lower, and no sparkle, so the two are told apart by their shape and not only by their pitch.
      noise(v, { filter: 'bandpass', freq: 1500, to: 3500, q: 0.8, attack: 0.04, decay: 0.12, peak: 0.05 })
      for (const [i, step] of [-2, 0, 2].entries()) {
        const last = i === 2
        tone(v, {
          at: i * 0.06,
          freq: note(step),
          to: note(step) * 1.01,
          glide: 0.03,
          decay: last ? 0.16 : 0.07,
          peak: 0.12,
          lowpass: 2400,
        })
      }
    },
  },
  undo: {
    duration: 0.27,
    battle: false,
    build(v) {
      // The sell sound run backwards in spirit: low, dull, and swelling in to a soft stop, the way a
      // reversed pluck does, while it rises back to where the plant was. The only sound of the set that
      // swells instead of striking.
      tone(v, {
        freq: note(-3),
        to: note(0),
        glide: 0.2,
        attack: 0.17,
        decay: 0.08,
        peak: 0.1,
        lowpass: 1600,
      })
      fm(v, { at: 0.02, freq: note(7), ratio: 1.41, index: 1, attack: 0.13, decay: 0.05, peak: 0.04 })
      noise(v, { filter: 'bandpass', freq: 3000, to: 1500, q: 0.9, attack: 0.14, decay: 0.05, peak: 0.03 })
    },
  },
  star: {
    duration: 0.36,
    battle: false,
    build(v) {
      // One bright chime on one pitch: three in a row (the shell raises each a step) stay three strikes,
      // not a tune, because nothing inside one moves.
      fm(v, { freq: note(5), ratio: 2, index: 1.6, attack: 0.002, decay: 0.42, peak: 0.12 })
      tone(v, { type: 'sine', freq: note(10), attack: 0.002, decay: 0.2, peak: 0.03 })
      tone(v, { freq: note(0), attack: 0.004, decay: 0.3, peak: 0.05 })
    },
  },
  arrival: {
    duration: 0.29,
    battle: false,
    build(v) {
      // A card turned over: the papery swish of the lift, the soft flap as it lands, a small soft bell.
      // The bell is a sine FM voice on step 4 over its octave below, never a triangle pluck on step 2:
      // that is the last rung of the upgrade, landing at the same moment, and the two must not share it.
      noise(v, { filter: 'bandpass', freq: 700, to: 3200, q: 1.4, attack: 0.06, decay: 0.06, peak: 0.1 })
      noise(v, {
        filter: 'lowpass',
        at: 0.11,
        freq: 900,
        q: 0.5,
        attack: 0.002,
        decay: 0.04,
        peak: 0.08,
        offset: 0.6,
      })
      fm(v, { at: 0.11, freq: note(4), ratio: 2, index: 0.6, attack: 0.006, decay: 0.15, peak: 0.08 })
      tone(v, { type: 'sine', at: 0.11, freq: note(-1), decay: 0.12, peak: 0.07 })
    },
  },
  areaOpen: {
    duration: 1.55,
    battle: false,
    build(v) {
      // The one big moment: a low swell like a gate swinging open, a breeze through it, then bells
      // climbing past it onto an open, ringing fifth.
      tone(v, { type: 'sine', freq: note(-5), attack: 0.3, decay: 1.1, peak: 0.1 })
      tone(v, { type: 'sine', freq: note(-2), attack: 0.3, decay: 1.05, peak: 0.08 })
      noise(v, { filter: 'lowpass', freq: 400, to: 3000, q: 0.6, attack: 0.35, decay: 0.5, peak: 0.05 })
      for (const [i, step] of [3, 5, 7, 8, 10].entries()) {
        fm(v, {
          at: 0.22 + i * 0.08,
          freq: note(step),
          ratio: 2,
          index: 1,
          decay: 0.25 + i * 0.08,
          peak: 0.06,
        })
      }
      tone(v, { at: 0.62, freq: note(5), attack: 0.01, decay: 0.9, peak: 0.07 })
      tone(v, { at: 0.62, freq: note(7), attack: 0.01, decay: 0.85, peak: 0.05 })
    },
  },
  // The four plants of slice 1. Each is told from the MVP blows by its shape, not by being louder: a
  // lance is a long swish ending in a tink, a coil a whip-crack; these are a hollow fling, a
  // husky puff that cracks open, a short whistle into a woody thunk, a tiny flick, a velcro catch and a springy hop.
  pod: {
    duration: 0.11,
    battle: true,
    build(v) {
      // Scatterpod flings: a hollow cork-like "thoonk" that rises as the pod leaves, and a little air.
      tone(v, { type: 'sine', freq: 170, to: 360, glide: 0.05, attack: 0.004, decay: 0.11, peak: 0.19 })
      tone(v, { freq: note(-3), decay: 0.06, peak: 0.04, lowpass: 1200 })
      noise(v, { filter: 'bandpass', freq: 600, to: 1800, q: 0.9, attack: 0.03, decay: 0.07, peak: 0.06 })
    },
  },
  podBurst: {
    duration: 0.12,
    battle: true,
    build(v) {
      // The pod lands and splits: a dry crack of husk, a breathy puff that falls and darkens, then a
      // patter of seed. No tone at all: a low sine thud is the planting sound, and a burst mid-wave must
      // not be taken for a wall going in. Dull on purpose: four bugs may be hit under it, and the hits
      // carry the brightness.
      noise(v, {
        filter: 'bandpass',
        freq: 1200,
        q: 0.7,
        attack: 0.001,
        decay: 0.012,
        peak: 0.4,
        offset: 0.12,
      })
      noise(v, {
        filter: 'lowpass',
        at: 0.004,
        freq: 1400,
        to: 250,
        q: 3,
        attack: 0.01,
        decay: 0.1,
        peak: 0.34,
        offset: 0.6,
      })
      for (const [i, at] of [0.035, 0.06, 0.09].entries()) {
        noise(v, {
          filter: 'bandpass',
          at,
          freq: 2000 + i * 300,
          q: 1.5,
          attack: 0.001,
          decay: 0.012,
          peak: 0.045 - i * 0.01,
          offset: 0.33 + i * 0.17,
        })
      }
    },
  },
  dart: {
    duration: 0.1,
    battle: true,
    build(v) {
      // Arrowleaf: a short, taut whistle of air and a woody thunk as the dart strikes home. Shorter and
      // quieter than the lance's swish, and it ends low where the lance ends on a high tink.
      noise(v, { filter: 'bandpass', freq: 1800, to: 4200, q: 1.6, attack: 0.008, decay: 0.04, peak: 0.15 })
      tone(v, {
        type: 'sine',
        at: 0.045,
        freq: 320,
        to: 150,
        glide: 0.03,
        attack: 0.001,
        decay: 0.05,
        peak: 0.22,
      })
      tone(v, { at: 0.045, freq: note(5), decay: 0.03, peak: 0.05, lowpass: 2000 })
    },
  },
  sting: {
    duration: 0.03,
    battle: true,
    build(v) {
      // Duskbloom: a tiny flick, the lightest blow of the set. It sits under the hit it brings, so a
      // fast rhythm of stings is a ticking and the hits (raised a third on the limping) are the news.
      noise(v, {
        filter: 'bandpass',
        freq: 3800,
        q: 2.5,
        attack: 0.001,
        decay: 0.015,
        peak: 0.08,
        offset: 0.85,
      })
      tone(v, { freq: note(8), to: note(10), glide: 0.015, attack: 0.001, decay: 0.035, peak: 0.07 })
    },
  },
  burr: {
    duration: 0.06,
    battle: true,
    build(v) {
      // A burr catches: four quick velcro scratches over a soft knock, the hooks taking hold one by one.
      tone(v, { type: 'sine', freq: 260, to: 190, glide: 0.04, attack: 0.002, decay: 0.05, peak: 0.12 })
      for (const [i, at] of [0, 0.014, 0.028, 0.042].entries()) {
        noise(v, {
          filter: 'bandpass',
          at,
          freq: 1600 + i * 250,
          q: 2,
          attack: 0.001,
          decay: 0.012,
          peak: 0.11 - i * 0.015,
          offset: 0.05 + i * 0.21,
        })
      }
    },
  },
  burrHop: {
    duration: 0.13,
    battle: true,
    build(v) {
      // The burr springs to the next bug: a rising boing, then the same velcro catch, smaller, as it lands.
      tone(v, {
        freq: note(0),
        to: note(7),
        glide: 0.06,
        attack: 0.004,
        decay: 0.08,
        peak: 0.1,
        lowpass: 2500,
      })
      for (const [i, at] of [0.085, 0.1].entries()) {
        noise(v, {
          filter: 'bandpass',
          at,
          freq: 1800 + i * 300,
          q: 2,
          attack: 0.001,
          decay: 0.012,
          peak: 0.08 - i * 0.02,
          offset: 0.6 + i * 0.2,
        })
      }
    },
  },
  // The sounds of slice 2: four insects and three bonuses. Like the plants of slice 1, each is told
  // from the MVP set by its shape and none is louder, peakier or brighter than the MVP's blows; the
  // boss sounds and the bonuses are long and soft rather than loud.
  snip: {
    duration: 0.13,
    battle: true,
    build(v) {
      // A Leafcutter cuts: two dry blade-on-blade snicks, close together, and the papery tear of the
      // leaf coming away under them, falling. No tone that rings: it is a cut, not a blow.
      for (const [i, at] of [0, 0.05].entries()) {
        noise(v, {
          filter: 'bandpass',
          at,
          freq: 2300 - i * 300,
          q: 3,
          attack: 0.001,
          decay: 0.014,
          peak: 0.7 - i * 0.14,
          offset: 0.21 + i * 0.3,
        })
        tone(v, { type: 'sine', at, freq: note(3), to: note(1), glide: 0.01, decay: 0.012, peak: 0.08 })
      }
      noise(v, {
        filter: 'bandpass',
        at: 0.055,
        freq: 1500,
        to: 700,
        q: 1.2,
        attack: 0.01,
        decay: 0.06,
        peak: 0.2,
        offset: 0.77,
      })
    },
  },
  stench: {
    duration: 0.3,
    battle: true,
    build(v) {
      // A Stink Bug's cloud: a slow, low, breathy puff that wells up and sours, sagging in pitch, with a
      // wobble in it. The only battle sound that swells instead of striking, so it is not a blow.
      noise(v, {
        filter: 'bandpass',
        freq: 700,
        to: 260,
        q: 1.4,
        attack: 0.09,
        decay: 0.26,
        peak: 0.3,
        offset: 0.44,
      })
      tone(v, {
        freq: note(-7),
        to: note(-8),
        glide: 0.3,
        attack: 0.08,
        decay: 0.26,
        peak: 0.1,
        lowpass: 700,
      })
      tone(v, {
        type: 'sine',
        freq: note(-7) * 1.03,
        to: note(-8) * 1.03,
        glide: 0.3,
        attack: 0.08,
        decay: 0.24,
        peak: 0.07,
      })
    },
  },
  dash: {
    duration: 0.2,
    battle: true,
    build(v) {
      // A charge begins: a dusty scrape kicked up behind, and a low growl that climbs as the beetle
      // gathers speed. The rumble (rumble.ts) swells in under it and runs until the dash ends. The growl
      // is a filtered sawtooth, never a sine thud, so a charge is not taken for a plant going in.
      noise(v, { filter: 'lowpass', freq: 500, to: 1800, q: 0.8, attack: 0.02, decay: 0.12, peak: 0.16 })
      tone(v, {
        type: 'sawtooth',
        freq: note(-15),
        to: note(-12),
        glide: 0.18,
        attack: 0.03,
        decay: 0.2,
        peak: 0.12,
        lowpass: 420,
      })
    },
  },
  dashEnd: {
    duration: 0.22,
    battle: true,
    build(v) {
      // A charge skids to a stop: a scraping slide that falls and dulls, then a small settling knock.
      noise(v, {
        filter: 'bandpass',
        freq: 1700,
        to: 450,
        q: 1.6,
        attack: 0.01,
        decay: 0.15,
        peak: 0.22,
        offset: 0.36,
      })
      tone(v, { type: 'triangle', at: 0.13, freq: note(-8), decay: 0.06, peak: 0.1, lowpass: 600 })
    },
  },
  bossArrive: {
    duration: 0.95,
    battle: false,
    build(v) {
      // A boss walks on: a low horn call of two long notes, the second a step lower, over a dull drum.
      // Slow attacks and a low register keep it under a blow's loudness: it is grave, not loud.
      tone(v, { type: 'sine', freq: 70, to: 52, glide: 0.2, attack: 0.004, decay: 0.3, peak: 0.12 })
      for (const [i, step] of [-7, -8].entries()) {
        fm(v, {
          at: i * 0.3,
          freq: note(step),
          ratio: 1,
          index: 1.6,
          attack: 0.05,
          decay: i === 1 ? 0.55 : 0.28,
          peak: 0.08,
        })
        tone(v, { type: 'sine', at: i * 0.3, freq: note(step - 5), attack: 0.05, decay: 0.5, peak: 0.05 })
      }
    },
  },
  bossFall: {
    duration: 0.8,
    battle: false,
    build(v) {
      // A boss falls: its shell cracks, a heavy body drops, and three bells tumble down and settle on
      // the root: the fight's one big release, told from the small pop of every other bug.
      noise(v, {
        filter: 'bandpass',
        freq: 1100,
        q: 0.8,
        attack: 0.001,
        decay: 0.03,
        peak: 0.2,
        offset: 0.08,
      })
      noise(v, {
        filter: 'lowpass',
        at: 0.01,
        freq: 900,
        to: 200,
        q: 0.6,
        attack: 0.01,
        decay: 0.2,
        peak: 0.12,
        offset: 0.52,
      })
      tone(v, {
        type: 'triangle',
        freq: note(-5),
        to: note(-10),
        glide: 0.25,
        decay: 0.3,
        peak: 0.1,
        lowpass: 900,
      })
      for (const [i, step] of [7, 5, 3].entries()) {
        fm(v, {
          at: 0.14 + i * 0.1,
          freq: note(step),
          ratio: 2,
          index: 0.8,
          attack: 0.003,
          decay: i === 2 ? 0.5 : 0.2,
          peak: 0.05,
        })
      }
      tone(v, { type: 'sine', at: 0.34, freq: note(-5), attack: 0.01, decay: 0.42, peak: 0.06 })
    },
  },
  can: {
    duration: 0.62,
    battle: false,
    build(v) {
      // The Watering Can: a soft shower of water falling, with a few quick bubbling bloops as the soil
      // drinks it, then a low wet settle as the patch turns to mud.
      noise(v, { filter: 'bandpass', freq: 2200, to: 1300, q: 0.9, attack: 0.05, decay: 0.5, peak: 0.14 })
      for (const [i, at] of [0.06, 0.14, 0.2, 0.29, 0.37].entries()) {
        const step = [3, 5, 2, 4, 1][i] ?? 3
        tone(v, {
          type: 'sine',
          at,
          freq: note(step) * 0.5,
          to: note(step),
          glide: 0.03,
          attack: 0.003,
          decay: 0.05,
          peak: 0.1 - i * 0.01,
        })
      }
      noise(v, {
        filter: 'lowpass',
        at: 0.32,
        freq: 600,
        to: 200,
        q: 0.7,
        attack: 0.05,
        decay: 0.3,
        peak: 0.12,
        offset: 0.4,
      })
    },
  },
  tea: {
    duration: 0.42,
    battle: false,
    build(v) {
      // Compost Tea: a thick pour, slower and lower than the can: three glugs climbing as the plants
      // fill, over a dark brown wash.
      noise(v, { filter: 'lowpass', freq: 900, to: 500, q: 0.8, attack: 0.05, decay: 0.42, peak: 0.08 })
      for (const [i, step] of [-3, -2, 0].entries()) {
        tone(v, {
          type: 'sine',
          at: i * 0.13,
          freq: note(step) * 0.7,
          to: note(step),
          glide: 0.05,
          attack: 0.008,
          decay: 0.1,
          peak: 0.1,
          lowpass: 1500,
        })
      }
    },
  },
  perkUp: {
    duration: 0.3,
    battle: true,
    build(v) {
      // Compost Tea ended a wilt: the plant springs upright. Two quick bright plucks leaping up a
      // fourth and a soft leafy flick. Grow is one long glide and upgrade three rungs; this is a hop.
      noise(v, {
        filter: 'bandpass',
        freq: 1800,
        to: 3000,
        q: 1,
        attack: 0.02,
        decay: 0.05,
        peak: 0.04,
        offset: 0.9,
      })
      fm(v, { at: 0.02, freq: note(4), ratio: 2, index: 0.7, attack: 0.003, decay: 0.08, peak: 0.08 })
      fm(v, { at: 0.09, freq: note(7), ratio: 2, index: 0.7, attack: 0.003, decay: 0.2, peak: 0.09 })
    },
  },
  whistle: {
    duration: 0.42,
    battle: false,
    build(v) {
      // The Bird Whistle: a blackbird's call, two quick rising chirps and a falling note, sung on a
      // pure tone with a flutter. Kept to the middle of the range, so it is a call and not a shriek.
      for (const [i, [at, from, to]] of (
        [
          [0, 5, 8],
          [0.07, 6, 9],
          [0.15, 9, 6],
        ] as const
      ).entries()) {
        const last = i === 2
        tone(v, {
          type: 'sine',
          at,
          freq: note(from),
          to: note(to),
          glide: last ? 0.2 : 0.05,
          attack: 0.006,
          decay: last ? 0.24 : 0.05,
          peak: 0.09,
        })
      }
    },
  },
  peck: {
    duration: 0.11,
    battle: true,
    build(v) {
      // The blackbird's peck: one hard woody knock of a beak, a dull thump of the blow going home, and a
      // flurry of feathers after it. Heavier than a hit, which a peck of its weight should be.
      noise(v, {
        filter: 'bandpass',
        freq: 1400,
        q: 2,
        attack: 0.001,
        decay: 0.012,
        peak: 0.25,
        offset: 0.66,
      })
      tone(v, { freq: note(2), to: note(-1), glide: 0.02, attack: 0.001, decay: 0.03, peak: 0.12 })
      tone(v, { type: 'sine', freq: 200, to: 90, glide: 0.05, attack: 0.002, decay: 0.07, peak: 0.2 })
      noise(v, {
        filter: 'bandpass',
        at: 0.03,
        freq: 2600,
        to: 1600,
        q: 0.8,
        attack: 0.015,
        decay: 0.08,
        peak: 0.04,
        offset: 0.18,
      })
    },
  },
}

export const SOUND_IDS = Object.keys(RECIPES) as SoundId[]

/**
 * Schedules one sound into `out` (any BaseAudioContext). Returns the sources it started and the time
 * by which it is silent.
 */
export function renderSound(
  ctx: BaseAudioContext,
  out: AudioNode,
  noiseBuffer: AudioBuffer,
  id: SoundId,
  t: number,
  pitch = 1,
): { sources: AudioScheduledSourceNode[]; end: number } {
  const recipe = RECIPES[id]
  const v: Voice = { ctx, out, t, pitch, noise: noiseBuffer, sources: [] }
  recipe.build(v)
  return { sources: v.sources, end: t + recipe.duration }
}
