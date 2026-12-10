/**
 * dev/sounds.html: audition every sound, play a fake battle, and (for e2e) measure offline renders.
 * Imports only from src/audio and the shipping definitions, so it keeps working while the rest of the
 * game is in flux.
 *
 * Nobody on the team can listen, so every sound is also described by numbers: its level, its length,
 * its edges (a click is a sample far from zero where the sound starts or stops) and its pitch contour.
 */
import { DEFS } from '../data/defs.ts'
import type { SimEvent } from '../sim/types.ts'
import { createAudio, createMasterChain, outputLevel, VOICE_CAP } from './engine.ts'
import { STREAK_MAX } from './events.ts'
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

declare global {
  interface Window {
    mazebloomAudio?: {
      ids: SoundId[]
      streakMaxPitch: number
      analyze: typeof analyze
      analyzeStack: typeof analyzeStack
      analyzeMaster: typeof analyzeMaster
      contour: typeof contour
      stepRatio: typeof stepRatio
    }
  }
}

window.mazebloomAudio = {
  ids: SOUND_IDS,
  streakMaxPitch: stepRatio(STREAK_MAX),
  analyze,
  analyzeStack,
  analyzeMaster,
  contour,
  stepRatio,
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
    type: 'attack',
    plant: 1,
    kind,
    tier: 1,
    cell: 0,
    arm: 1,
    reach: 2,
    targets: [1],
  })
  const hit = (blocked: number): SimEvent => ({
    type: 'hit',
    insect: 1,
    plant: 1,
    x: 0,
    y: 0,
    damage: 3,
    blocked,
  })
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

document.getElementById('battle')?.addEventListener('click', () => {
  audio.unlock()
  // A made-up battle has no world: it is heard by the shipping definitions.
  for (const [at, events] of fakeBattle()) setTimeout(() => audio.onEvents(events, DEFS), at * 1000)
})

document.documentElement.dataset.ready = '1'
