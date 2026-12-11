/**
 * dev/sounds.html: audition every sound, play a fake battle, and (for e2e) measure offline renders.
 * Imports only from src/audio and the shipping definitions, so it keeps working while the rest of the
 * game is in flux.
 *
 * Nobody on the team can listen, so every sound is also described by numbers: its level, its length,
 * its edges (a click is a sample far from zero where the sound starts or stops) and its pitch contour.
 */
import { DEFS } from '../data/defs.ts'
import type { PlantId, SimEvent } from '../sim/types.ts'
import { createAudio, createMasterChain, outputLevel, VOICE_CAP } from './engine.ts'
import { LIMP_PITCH, rateLimitOf, STREAK_MAX } from './events.ts'
import { stepRatio } from './scale.ts'
import { makeNoiseBuffer, RECIPES, renderSound, SOUND_IDS } from './sounds.ts'
import type { SoundId } from './types.ts'

const SAMPLE_RATE = 44100
/** How far apart the stars land when the board plays a result sheet's three. */
const STAR_GAP_MS = 350
/** -60 dBFS: "near silence". */
const SILENCE = 0.001
const MARGIN = 0.3

export interface SoundStats {
  id: SoundId
  pitch: number
  duration: number
  battle: boolean
  peak: number
  rms: number
  allFinite: boolean
  /** Time of the last sample above SILENCE. */
  audibleUntil: number
  /** Largest sample after the stated duration. */
  tailPeak: number
  /** The very first sample: zero, or the sound starts with a click. */
  firstSample: number
  /**
   * Largest sample in the first millisecond: how hard the attack is. A pluck or a knock reaches a good
   * part of its peak here by design; this is not a click while the first sample is zero.
   */
  startPeak: number
  /** Largest sample in the last millisecond before it falls below SILENCE: near it, or it ends in a click. */
  endPeak: number
}

const EDGE = Math.round(SAMPLE_RATE / 1000)

function measure(data: Float32Array, duration: number) {
  let peak = 0
  let sum = 0
  let allFinite = true
  let last = -1
  let tailPeak = 0
  const tailStart = Math.floor(duration * SAMPLE_RATE)
  for (let i = 0; i < data.length; i++) {
    const x = data[i] ?? NaN
    if (!Number.isFinite(x)) {
      allFinite = false
      continue
    }
    const a = Math.abs(x)
    if (a > peak) peak = a
    sum += x * x
    if (a > SILENCE) last = i
    if (i >= tailStart && a > tailPeak) tailPeak = a
  }
  const active = Math.max(1, Math.min(data.length, tailStart))
  return {
    peak,
    rms: Math.sqrt(sum / active),
    allFinite,
    audibleUntil: (last + 1) / SAMPLE_RATE,
    tailPeak,
    firstSample: Math.abs(data[0] ?? 0),
    startPeak: peakOf(data, 0, EDGE),
    endPeak: peakOf(data, last + 1 - EDGE, last + 1),
  }
}

function peakOf(data: Float32Array, from: number, to: number): number {
  let peak = 0
  for (let i = Math.max(0, from); i < Math.min(data.length, to); i++)
    peak = Math.max(peak, Math.abs(data[i] ?? 0))
  return peak
}

/** One sound to render: which, when (seconds) and at what pitch. */
interface Note {
  id: SoundId
  at: number
  pitch: number
}

/**
 * Silence ahead of every note that goes through the master chain. Measured from the very first sample of
 * a render, the compressor under-reports a percussive sound three to five times (Chromium: a star peaks
 * at 0.082 starting at 0 s and at 0.288 starting at 0.1 s or 0.5 s; a tap 0.076 against 0.36 to 0.38),
 * so the chain is given time to settle and every measure starts after it.
 */
const LEAD_IN = 0.1

/**
 * Renders notes offline, raw (straight into the destination) or through the master chain at a sound
 * volume, exactly as the live engine builds it. A master render is shifted by LEAD_IN and returned from
 * there, so times in the result are the notes' own.
 */
async function render(notes: readonly Note[], master: { volume: number } | null): Promise<Float32Array> {
  const lead = master ? LEAD_IN : 0
  const end = lead + Math.max(...notes.map((n) => n.at + RECIPES[n.id].duration))
  const ctx = new OfflineAudioContext(1, Math.ceil((end + MARGIN) * SAMPLE_RATE), SAMPLE_RATE)
  const out = master ? createMasterChain(ctx, outputLevel(master.volume, false)).input : ctx.destination
  const noise = makeNoiseBuffer(ctx)
  for (const n of notes) renderSound(ctx, out, noise, n.id, lead + n.at, n.pitch)
  const data = (await ctx.startRendering()).getChannelData(0)
  return data.subarray(Math.round(lead * SAMPLE_RATE))
}

async function analyze(id: SoundId, pitch = 1): Promise<SoundStats> {
  const recipe = RECIPES[id]
  const data = await render([{ id, at: 0, pitch }], null)
  return { id, pitch, duration: recipe.duration, battle: recipe.battle, ...measure(data, recipe.duration) }
}

/**
 * Notes through the master chain at a sound volume (0..1): what the player hears, compressor included.
 * `peak` must stay under 1 at volume 1; at volume 0 every sample is 0.
 */
async function analyzeMaster(
  notes: readonly Note[],
  volume = 1,
): Promise<{ peak: number; rms: number; allFinite: boolean }> {
  const end = Math.max(...notes.map((n) => n.at + RECIPES[n.id].duration))
  const m = measure(await render(notes, { volume }), end)
  return { peak: m.peak, rms: m.rms, allFinite: m.allFinite }
}

/** One frame of a pitch contour: its time, its loudest frequency and its level. */
export interface ContourFrame {
  t: number
  hz: number
  rms: number
}

const FRAME = 2048
const HOP = 1024
const MAX_HZ = 6000

/**
 * The strongest frequency of every frame (a Hann-windowed DFT with a parabolic fit between bins), for
 * frames louder than -40 dBFS. Read the list as the sound's melody: rising, falling, steps or one pitch.
 * Noise-led frames give a wandering value; that is the sound being a rustle, not a tone.
 */
async function contour(id: SoundId, pitch = 1): Promise<ContourFrame[]> {
  const data = await render([{ id, at: 0, pitch }], null)
  const bins = Math.floor((MAX_HZ * FRAME) / SAMPLE_RATE)
  const frames: ContourFrame[] = []
  const windowed = new Float32Array(FRAME)
  for (let start = 0; start + FRAME <= data.length; start += HOP) {
    let sum = 0
    for (let i = 0; i < FRAME; i++) {
      const x = data[start + i] ?? 0
      sum += x * x
      windowed[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)))
    }
    const rms = Math.sqrt(sum / FRAME)
    if (rms < 0.01) continue
    const mags: number[] = []
    for (let k = 0; k <= bins + 1; k++) {
      let re = 0
      let im = 0
      for (let i = 0; i < FRAME; i++) {
        const a = (2 * Math.PI * k * i) / FRAME
        re += (windowed[i] ?? 0) * Math.cos(a)
        im -= (windowed[i] ?? 0) * Math.sin(a)
      }
      mags.push(Math.sqrt(re * re + im * im))
    }
    let best = 2
    for (let k = 2; k <= bins; k++) if ((mags[k] ?? 0) > (mags[best] ?? 0)) best = k
    const [a, b, c] = [mags[best - 1] ?? 0, mags[best] ?? 0, mags[best + 1] ?? 0]
    const shift = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c)
    frames.push({ t: (start + FRAME / 2) / SAMPLE_RATE, hz: ((best + shift) * SAMPLE_RATE) / FRAME, rms })
  }
  return frames
}

/**
 * The worst case for the master chain: VOICE_CAP copies of the loudest sound starting on the same
 * sample at the same pitch, so they sum in phase. Also one copy, to compare with the raw render.
 */
async function analyzeStack(
  id: SoundId = 'bite',
  count = VOICE_CAP,
): Promise<{ peak: number; allFinite: boolean }> {
  const notes = Array.from({ length: count }, () => ({ id, at: 0, pitch: 1 }))
  const m = measure(await render(notes, { volume: 1 }), RECIPES[id].duration)
  return { peak: m.peak, allFinite: m.allFinite }
}

/** How loud and how bright one sound is, beyond its peak: the numbers that stand in for an ear. */
export interface Timbre {
  id: SoundId
  pitch: number
  /** The loudest 20 ms of the sound (RMS): what a short sound's loudness is heard as, unlike a peak. */
  loudness: number
  /** Share of the sound's energy above 3 kHz: the region a click or a hiss is harsh in. */
  above3k: number
  /** Share of the sound's energy above 6 kHz: sizzle. */
  above6k: number
}

/** Window of `loudness`. */
const LOUDNESS_WINDOW = Math.round(SAMPLE_RATE * 0.02)

function energy(data: Float32Array): number {
  let sum = 0
  for (const x of data) sum += x * x
  return sum
}

function loudestWindow(data: Float32Array): number {
  let best = 0
  for (let start = 0; start < data.length; start += LOUDNESS_WINDOW / 2) {
    const part = data.subarray(start, Math.min(data.length, start + LOUDNESS_WINDOW))
    best = Math.max(best, Math.sqrt(energy(part) / LOUDNESS_WINDOW))
  }
  return best
}

/** One sound rendered raw through two cascaded highpass filters at `hz` (24 dB an octave). */
async function renderAbove(id: SoundId, pitch: number, hz: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(
    1,
    Math.ceil((RECIPES[id].duration + MARGIN) * SAMPLE_RATE),
    SAMPLE_RATE,
  )
  const filters = [0, 1].map(() => {
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = hz
    // A biquad's Q is in dB for a highpass: -3.01 dB is the Butterworth response, flat with no bump.
    f.Q.value = -3.0103
    return f
  })
  const [first, second] = filters as [BiquadFilterNode, BiquadFilterNode]
  first.connect(second).connect(ctx.destination)
  renderSound(ctx, first, makeNoiseBuffer(ctx), id, 0, pitch)
  return (await ctx.startRendering()).getChannelData(0)
}

async function analyzeTimbre(id: SoundId, pitch = 1): Promise<Timbre> {
  const raw = await render([{ id, at: 0, pitch }], null)
  const total = Math.max(energy(raw), Number.MIN_VALUE)
  const above3k = energy(await renderAbove(id, pitch, 3000)) / total
  const above6k = energy(await renderAbove(id, pitch, 6000)) / total
  return { id, pitch, loudness: loudestWindow(raw), above3k, above6k }
}

declare global {
  interface Window {
    mazebloomAudio?: {
      ids: SoundId[]
      streakMaxPitch: number
      /** The pitch of a blow on a limping insect. */
      limpPitch: number
      analyze: typeof analyze
      analyzeStack: typeof analyzeStack
      analyzeMaster: typeof analyzeMaster
      analyzeTimbre: typeof analyzeTimbre
      contour: typeof contour
      stepRatio: typeof stepRatio
      /** The smallest gap between two plays of one id in a battle (the event policy's rate limit). */
      rateLimitOf: typeof rateLimitOf
    }
  }
}

window.mazebloomAudio = {
  ids: SOUND_IDS,
  streakMaxPitch: stepRatio(STREAK_MAX),
  limpPitch: LIMP_PITCH,
  analyze,
  analyzeStack,
  analyzeMaster,
  analyzeTimbre,
  contour,
  stepRatio,
  rateLimitOf,
}

// ---------------------------------------------------------------------------------------------------
// Audition UI
// ---------------------------------------------------------------------------------------------------

const audio = createAudio()
const unlock = () => audio.unlock()
window.addEventListener('pointerdown', unlock)
window.addEventListener('keydown', unlock)

const grid = document.getElementById('sounds')
for (const id of SOUND_IDS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = id
  button.dataset.sound = id
  if (RECIPES[id].battle) button.classList.add('battle')
  button.addEventListener('click', () => {
    audio.unlock()
    audio.play(id)
  })
  grid?.append(button)
}

const mute = document.getElementById('mute') as HTMLInputElement | null
mute?.addEventListener('change', () => audio.setMuted(mute.checked))
const volume = document.getElementById('volume') as HTMLInputElement | null
volume?.addEventListener('input', () => audio.setSoundVolume(Number(volume.value) / 100))
document.getElementById('reset')?.addEventListener('click', () => audio.reset())

/** The result sheet's three stars, each landing a step higher than the one before. */
document.getElementById('stars')?.addEventListener('click', () => {
  audio.unlock()
  for (const i of [0, 1, 2]) setTimeout(() => audio.play('star', { pitch: stepRatio(i) }), i * STAR_GAP_MS)
})

/** A scripted skirmish: [seconds from start, events in that batch]. Every plant fights at tier 1. */
function fakeBattle(): [number, SimEvent[]][] {
  const plant = (kind: 'lancegrass' | 'coilvine'): SimEvent => ({
    ...blow(kind),
    arm: kind === 'lancegrass' ? 1 : -1,
    reach: kind === 'lancegrass' ? 2 : 0,
  })
  const hit = (blocked: number): SimEvent => struck(blocked, false)
  const upgraded = (tier: number): SimEvent => ({
    type: 'upgraded',
    plant: 3,
    kind: 'lancegrass',
    cell: 2,
    tier,
    cost: 10,
    midWave: false,
  })
  const died: SimEvent = { type: 'died', insect: 1, kind: 'aphid', x: 0, y: 0, bounty: 1, source: 'plant' }
  const script: [number, SimEvent[]][] = [
    [0, [{ type: 'placed', plant: 1, kind: 'bramblet', cell: 0, midWave: false }]],
    [0.4, [{ type: 'placed', plant: 2, kind: 'lancegrass', cell: 1, midWave: false }]],
    [0.9, [{ type: 'grown', plant: 1, from: 'bramblet', into: 'coilvine', cell: 0, midWave: false }]],
    [1.3, [{ type: 'placed', plant: 3, kind: 'lancegrass', cell: 2, midWave: false }]],
    [1.6, [upgraded(2)]],
    [1.9, [upgraded(3)]],
    [
      2.3,
      [
        {
          type: 'reverted',
          plant: 3,
          cell: 2,
          from: 'lancegrass',
          fromTier: 3,
          kind: 'lancegrass',
          tier: 1,
          refund: 20,
        },
      ],
    ],
    [2.8, [{ type: 'waveStarted', wave: 0, rush: false, bonus: 0 }]],
  ]
  let t = 3.6
  for (let i = 0; i < 14; i++) {
    script.push([t, [plant(i % 2 ? 'coilvine' : 'lancegrass'), hit(i % 4 === 3 ? 3 : 0)]])
    // a burst of aphids dying together: the rate limit lets one pop through, the streak climbs
    if (i % 2 === 1) script.push([t + 0.08, [died, died, died]])
    t += 0.28
  }
  script.push([t, [{ type: 'bite', insect: 9, kind: 'rove', bites: 1, bitesLeft: 4 }]])
  script.push([t + 0.5, [{ type: 'bonusUsed', bonus: 'spray', zone: 1, x: 0, y: 0, radius: 2, cells: [] }]])
  script.push([t + 1.4, [{ type: 'bonusUsed', bonus: 'fire', zone: 2, x: 0, y: 0, radius: 0, cells: [] }]])
  for (let i = 0; i < 6; i++) script.push([t + 1.6 + i * 0.22, [died]])
  script.push([t + 3.2, [{ type: 'waveCleared', wave: 0, bonus: 5, jar: 1 }]])
  script.push([t + 4.6, [{ type: 'chargeGained', bonus: 'fire' }]])
  script.push([t + 5.3, [{ type: 'won', bitesLeft: 4 }]])
  return script
}

/** An attack event of a plant at tier 1 that lands at once on `targets`, nothing left in the air. */
function blow(kind: PlantId, targets: number[] = [1]): Extract<SimEvent, { type: 'attack' }> {
  return {
    type: 'attack',
    plant: 1,
    kind,
    tier: 1,
    cell: 0,
    arm: -1,
    reach: 0,
    targets,
    x: 0.5,
    y: 0.5,
    shot: -1,
    travel: 0,
  }
}

/** A plant's hit landing on insect 1. */
function struck(blocked: number, limp: boolean, damage = 3): SimEvent {
  return { type: 'hit', insect: 1, plant: 1, x: 0, y: 0, damage, blocked, limp }
}

/** Scatterpod launches shot `id`: a 0.6 s flight, nobody hit yet. */
function fling(id: number): SimEvent {
  return { ...blow('scatterpod', []), x: 4.5, y: 2.5, shot: id, travel: 36 }
}

/** Shot `id` lands and bursts on `count` insects, each taking a hit. */
function burst(id: number, count: number): SimEvent[] {
  const targets = Array.from({ length: count }, (_, i) => i + 1)
  return [
    { type: 'burst', plant: 1, kind: 'scatterpod', shot: id, x: 4.5, y: 2.5, radius: 1, targets },
    ...targets.map(() => struck(0, false, 22)),
  ]
}

function burred(insect: number): SimEvent {
  return { type: 'burred', insect, plant: 2, perCell: 1, hops: 2, cells: 16 }
}

/**
 * A made-up skirmish of the four plants of slice 1: pods flung and bursting, the slow dart of an
 * Arrowleaf, the quick stings of a Duskbloom with their hits climbing a third once a bug limps, burrs
 * that stick, hop on a kill and wear off.
 */
function fakeShots(): [number, SimEvent[]][] {
  const died = (insect: number): SimEvent => ({
    type: 'died',
    insect,
    kind: 'ant',
    x: 3,
    y: 2,
    bounty: 1,
    source: 'plant',
  })
  const script: [number, SimEvent[]][] = [[0, [{ type: 'waveStarted', wave: 0, rush: false, bonus: 0 }]]]
  let t = 0.8
  for (let i = 0; i < 4; i++) {
    script.push([t, [fling(i)]])
    script.push([t + 0.6, burst(i, 1 + (i % 4))])
    script.push([t + 0.3, [{ ...blow('hitchburr', [10 + i]), x: 2.5, y: 1.5 }, burred(10 + i)]])
    t += 1.1
  }
  for (let i = 0; i < 3; i++) {
    script.push([t, [{ ...blow('arrowleaf'), x: 6.5, y: 2.5 }, struck(1, false, 60)]])
    for (let k = 0; k < 3; k++) {
      // the sting's own bug: ordinary at first, limping from the second sting on
      script.push([t + 0.3 + k * 0.4, [blow('duskbloom'), struck(0, k > 0, k > 0 ? 24 : 12)]])
    }
    t += 1.5
  }
  script.push([
    t,
    [died(10), { type: 'burrHopped', from: 10, to: 11, x0: 3, y0: 2, x1: 4, y1: 2, perCell: 1, hops: 1 }],
  ])
  script.push([t + 0.4, [{ type: 'burrDropped', insect: 11, x: 5, y: 2 }]])
  script.push([t + 1, [{ type: 'waveCleared', wave: 0, bonus: 5, jar: 1 }]])
  return script
}

/**
 * The volleys the rate limits are for, sent the way a busy field sends them: one batch per frame.
 * Twelve Scatterpods fling on twelve frames running; twelve bursts land the same way, four bugs each;
 * a column of twelve bugs is burred in a breath; ten Duskblooms sting on ten frames, half on the limping.
 */
function volley(kind: 'pods' | 'bursts' | 'burrs' | 'stings'): [number, SimEvent[]][] {
  const frame = 1 / 60
  const at = (i: number) => i * frame
  switch (kind) {
    case 'pods':
      return Array.from({ length: 12 }, (_, i) => [at(i), [fling(i)]])
    case 'bursts':
      return Array.from({ length: 12 }, (_, i) => [at(i), burst(i, 4)])
    case 'burrs':
      return Array.from({ length: 12 }, (_, i) => [
        at(i),
        [{ ...blow('hitchburr', [i]), x: 2.5, y: 1.5 }, burred(i)],
      ])
    case 'stings':
      return Array.from({ length: 10 }, (_, i) => [at(i), [blow('duskbloom'), struck(0, i % 2 === 1)]])
  }
}

/** Plays a script: a made-up battle has no world, so it is heard by the shipping definitions. */
function playScript(script: [number, SimEvent[]][]): void {
  audio.unlock()
  for (const [at, events] of script) setTimeout(() => audio.onEvents(events, DEFS), at * 1000)
}

document.getElementById('battle')?.addEventListener('click', () => playScript(fakeBattle()))
document.getElementById('shots')?.addEventListener('click', () => playScript(fakeShots()))
for (const kind of ['pods', 'bursts', 'burrs', 'stings'] as const) {
  document.getElementById(`volley-${kind}`)?.addEventListener('click', () => playScript(volley(kind)))
}

/** A hit, then the same hit on a limping bug: the finishing blow a third higher. */
document.getElementById('limp')?.addEventListener('click', () => {
  audio.unlock()
  audio.play('hit')
  setTimeout(() => audio.play('hit', { pitch: LIMP_PITCH }), 300)
})

document.documentElement.dataset.ready = '1'
