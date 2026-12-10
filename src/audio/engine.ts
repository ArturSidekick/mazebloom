/**
 * The live sound engine. Before unlock(), and wherever Web Audio does not exist, every method is a
 * silent no-op that never throws.
 */
import type { GameDefs, SimEvent } from '../sim/types.ts'
import { createEventSoundState, eventsToSounds, type EventSoundState } from './events.ts'
import { makeNoiseBuffer, renderSound } from './sounds.ts'
import type { AudioEngine, PlayOptions, SoundId } from './types.ts'

/** Simultaneous voices; past this the oldest is faded out and reused. */
export const VOICE_CAP = 12
/** Random pitch spread per play (+-3%), so repeated sounds do not machine-gun. */
const PITCH_SPREAD = 0.03
/** The fixed drive into the compressor: the level every recipe and the compressor are tuned against. */
export const MASTER_LEVEL = 0.7
/** Fade used when a voice is stolen; long enough not to click. */
const STEAL_FADE = 0.015

/** Where a voice came from: the battle (sim events, ended by reset()) or the UI (left to ring). */
type VoiceOrigin = 'event' | 'ui'

interface LiveVoice {
  gain: GainNode
  sources: AudioScheduledSourceNode[]
  end: number
  origin: VoiceOrigin
}

export interface MasterChain {
  /** Connect voices here. Fixed at MASTER_LEVEL: the drive every recipe and the compressor are tuned at. */
  input: GainNode
  compressor: DynamicsCompressorNode
  /** After the compressor: the player's volume and the mute act here. */
  output: GainNode
}

/**
 * voices -> input (MASTER_LEVEL) -> compressor -> output (volume) -> destination, so stacked sounds never
 * clip. The volume sits after the compressor on purpose: ahead of it, turning down would also compress
 * less, and a loud bite at half volume would lose a fifth of its level while a tap halved, so the slider
 * would change the mix instead of the level.
 */
export function createMasterChain(ctx: BaseAudioContext, volume = 1): MasterChain {
  const input = ctx.createGain()
  input.gain.value = MASTER_LEVEL
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -18
  compressor.knee.value = 8
  compressor.ratio.value = 12
  compressor.attack.value = 0.002
  compressor.release.value = 0.15
  const output = ctx.createGain()
  output.gain.value = volume
  input.connect(compressor).connect(output).connect(ctx.destination)
  return { input, compressor, output }
}

/**
 * The output gain for a sound volume (0..1) and the mute flag. Linear in the volume, and after the
 * compressor, so the slider scales every sound by what it says; 0 is silence.
 */
export function outputLevel(volume: number, muted: boolean): number {
  if (muted) return 0
  return Math.min(Math.max(volume, 0), 1)
}

type AudioContextCtor = new () => AudioContext

function findAudioContext(): AudioContextCtor | null {
  const g = globalThis as unknown as {
    AudioContext?: AudioContextCtor
    webkitAudioContext?: AudioContextCtor
  }
  return g.AudioContext ?? g.webkitAudioContext ?? null
}

function ignore(p: Promise<unknown> | undefined): void {
  p?.catch(() => {})
}

export function createAudio(): AudioEngine {
  let ctx: AudioContext | null = null
  let master: MasterChain | null = null
  let noiseBuffer: AudioBuffer | null = null
  let muted = false
  let soundVolume = 1
  let suspended = false
  let voices: LiveVoice[] = []
  let eventState: EventSoundState = createEventSoundState()

  /** Mute or volume 0: nothing is started at all, so no silent voice takes a slot or a CPU cycle. */
  function silent(): boolean {
    return outputLevel(soundVolume, muted) === 0
  }

  function applyLevel(): void {
    if (!ctx || !master) return
    // a short glide, so a slider dragged mid-sound does not zipper or click
    master.output.gain.setTargetAtTime(outputLevel(soundVolume, muted), ctx.currentTime, 0.01)
  }

  function steal(voice: LiveVoice, now: number): void {
    const g = voice.gain.gain
    g.cancelScheduledValues(now)
    g.setValueAtTime(g.value, now)
    g.linearRampToValueAtTime(0, now + STEAL_FADE)
    for (const s of voice.sources) {
      try {
        s.stop(now + STEAL_FADE + 0.005)
      } catch {
        // already stopped
      }
    }
  }

  function start(id: SoundId, pitch: number, volume: number, origin: VoiceOrigin): void {
    if (!ctx || !master || !noiseBuffer || silent() || suspended) return
    const now = ctx.currentTime
    voices = voices.filter((v) => v.end > now)
    while (voices.length >= VOICE_CAP) {
      const oldest = voices.shift()
      if (oldest) steal(oldest, now)
    }
    const safePitch = Number.isFinite(pitch) && pitch > 0 ? Math.min(Math.max(pitch, 0.25), 4) : 1
    const safeVolume = Number.isFinite(volume) ? Math.min(Math.max(volume, 0), 1) : 1
    if (safeVolume === 0) return
    const spread = 1 + (Math.random() * 2 - 1) * PITCH_SPREAD
    const gain = ctx.createGain()
    gain.gain.value = safeVolume
    gain.connect(master.input)
    // a hair of lookahead so the attack is never truncated by a late audio thread
    const t = now + 0.005
    const { sources, end } = renderSound(ctx, gain, noiseBuffer, id, t, safePitch * spread)
    const voice: LiveVoice = { gain, sources, end, origin }
    voices.push(voice)
    let live = sources.length
    for (const s of sources) {
      s.onended = () => {
        live -= 1
        if (live === 0) gain.disconnect()
      }
    }
  }

  return {
    unlock() {
      try {
        if (!ctx) {
          const Ctor = findAudioContext()
          if (!Ctor) return
          ctx = new Ctor()
          master = createMasterChain(ctx, outputLevel(soundVolume, muted))
          noiseBuffer = makeNoiseBuffer(ctx)
        }
        // unlock runs on every gesture; it must not undo a pause the caller asked for
        if (!suspended && ctx.state !== 'running') ignore(ctx.resume())
      } catch {
        ctx = null
        master = null
        noiseBuffer = null
      }
    },
    setMuted(value) {
      muted = value
      try {
        applyLevel()
      } catch {
        // never let a mute toggle throw
      }
    },
    isMuted() {
      return muted
    },
    setSoundVolume(volume) {
      // As the settings do: a value that is not a finite number (NaN, an infinity, a slider's unparsed
      // string) changes nothing, rather than being read as some volume.
      if (typeof volume !== 'number' || !Number.isFinite(volume)) return
      soundVolume = Math.min(Math.max(volume, 0), 1)
      try {
        applyLevel()
      } catch {
        // never let a slider throw
      }
    },
    reset() {
      // A new attempt hears its first pop at the bottom of the streak and its first blow at once.
      eventState = createEventSoundState()
      // What the last attempt was sounding ends with it (a lose jingle must not ring into the retry, and
      // a looping sound would never end on its own). Only battle voices: the tap of the button that
      // restarted or left the level is played just before this call and must be heard.
      try {
        if (!ctx) return
        const now = ctx.currentTime
        const live = voices.filter((v) => v.end > now)
        for (const v of live) if (v.origin === 'event') steal(v, now)
        voices = live.filter((v) => v.origin !== 'event')
      } catch {
        // a sound must never break the game
      }
    },
    play(id, options?: PlayOptions) {
      try {
        start(id, options?.pitch ?? 1, options?.volume ?? 1, 'ui')
      } catch {
        // a sound must never break the game
      }
    },
    onEvents(events: readonly SimEvent[], defs: GameDefs) {
      if (!ctx || silent() || suspended || events.length === 0) return
      try {
        const r = eventsToSounds(events, eventState, ctx.currentTime, defs)
        eventState = r.state
        for (const req of r.requests) start(req.id, req.pitch, req.volume, 'event')
      } catch {
        // a sound must never break the game
      }
    },
    suspend() {
      suspended = true
      try {
        if (ctx) ignore(ctx.suspend())
      } catch {
        // ignore
      }
    },
    resume() {
      suspended = false
      try {
        if (ctx) ignore(ctx.resume())
      } catch {
        // ignore
      }
    },
  }
}
