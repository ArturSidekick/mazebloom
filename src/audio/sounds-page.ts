/**
 * dev/sounds.html: audition every sound, play a fake battle, and (for e2e) measure offline renders.
 * Imports only from src/audio and the shipping definitions, so it keeps working while the rest of the
 * game is in flux.
 */
import { DEFS } from '../data/defs.ts'
import type { SimEvent } from '../sim/types.ts'
import { createAudio, createMasterChain, VOICE_CAP } from './engine.ts'
import { STREAK_MAX } from './events.ts'
import { stepRatio } from './scale.ts'
import { makeNoiseBuffer, RECIPES, renderSound, SOUND_IDS } from './sounds.ts'
import type { SoundId } from './types.ts'

const SAMPLE_RATE = 44100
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
}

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
  return { peak, rms: Math.sqrt(sum / active), allFinite, audibleUntil: (last + 1) / SAMPLE_RATE, tailPeak }
}

async function analyze(id: SoundId, pitch = 1): Promise<SoundStats> {
  const recipe = RECIPES[id]
  const ctx = new OfflineAudioContext(1, Math.ceil((recipe.duration + MARGIN) * SAMPLE_RATE), SAMPLE_RATE)
  renderSound(ctx, ctx.destination, makeNoiseBuffer(ctx), id, 0, pitch)
  const buffer = await ctx.startRendering()
  return {
    id,
    pitch,
    duration: recipe.duration,
    battle: recipe.battle,
    ...measure(buffer.getChannelData(0), recipe.duration),
  }
}

/**
 * The worst case for the master chain: VOICE_CAP copies of the loudest sound starting on the same
 * sample at the same pitch, so they sum in phase. Also one copy, to compare with the raw render.
 */
async function analyzeStack(
  id: SoundId = 'bite',
  count = VOICE_CAP,
): Promise<{ peak: number; allFinite: boolean }> {
  const ctx = new OfflineAudioContext(
    1,
    Math.ceil((RECIPES[id].duration + MARGIN) * SAMPLE_RATE),
    SAMPLE_RATE,
  )
  const master = createMasterChain(ctx)
  const noise = makeNoiseBuffer(ctx)
  for (let i = 0; i < count; i++) renderSound(ctx, master.input, noise, id, 0, 1)
  const buffer = await ctx.startRendering()
  const m = measure(buffer.getChannelData(0), RECIPES[id].duration)
  return { peak: m.peak, allFinite: m.allFinite }
}

declare global {
  interface Window {
    mazebloomAudio?: {
      ids: SoundId[]
      streakMaxPitch: number
      analyze: typeof analyze
      analyzeStack: typeof analyzeStack
    }
  }
}

window.mazebloomAudio = { ids: SOUND_IDS, streakMaxPitch: stepRatio(STREAK_MAX), analyze, analyzeStack }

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

/** A scripted skirmish: [seconds from start, events in that batch]. */
function fakeBattle(): [number, SimEvent[]][] {
  const plant = (kind: 'lancegrass' | 'coilvine'): SimEvent => ({
    type: 'attack',
    plant: 1,
    kind,
    cell: 0,
    arm: 1,
    reach: 2,
    targets: [1],
  })
  const hit = (blocked: number): SimEvent => ({ type: 'hit', insect: 1, x: 0, y: 0, damage: 3, blocked })
  const died: SimEvent = { type: 'died', insect: 1, kind: 'aphid', x: 0, y: 0, bounty: 1, source: 'plant' }
  const script: [number, SimEvent[]][] = [
    [0, [{ type: 'placed', plant: 1, kind: 'bramblet', cell: 0, midWave: false }]],
    [0.4, [{ type: 'placed', plant: 2, kind: 'lancegrass', cell: 1, midWave: false }]],
    [0.9, [{ type: 'grown', plant: 1, from: 'bramblet', into: 'coilvine', cell: 0, midWave: false }]],
    [1.4, [{ type: 'waveStarted', wave: 0, rush: false, bonus: 0 }]],
  ]
  let t = 2.2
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
