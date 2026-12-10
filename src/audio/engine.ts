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
const MASTER_LEVEL = 0.7
/** Fade used when a voice is stolen; long enough not to click. */
const STEAL_FADE = 0.015

interface LiveVoice {
  gain: GainNode
  sources: AudioScheduledSourceNode[]
  end: number
}

export interface MasterChain {
  /** Connect voices here. */
  input: GainNode
  compressor: DynamicsCompressorNode
}

/** voices -> master gain -> compressor -> destination, so stacked sounds never clip. */
export function createMasterChain(ctx: BaseAudioContext, level = MASTER_LEVEL): MasterChain {
  const input = ctx.createGain()
  input.gain.value = level
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -18
  compressor.knee.value = 8
  compressor.ratio.value = 12
  compressor.attack.value = 0.002
  compressor.release.value = 0.15
  input.connect(compressor).connect(ctx.destination)
  return { input, compressor }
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
  let suspended = false
  let voices: LiveVoice[] = []
  let eventState: EventSoundState = createEventSoundState()

  function applyMute(): void {
    if (!ctx || !master) return
    master.input.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime, 0.01)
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

  function start(id: SoundId, pitch: number, volume: number): void {
    if (!ctx || !master || !noiseBuffer || muted || suspended) return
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
    const voice: LiveVoice = { gain, sources, end }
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
          master = createMasterChain(ctx)
          noiseBuffer = makeNoiseBuffer(ctx)
          master.input.gain.value = muted ? 0 : MASTER_LEVEL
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
        applyMute()
      } catch {
        // never let a mute toggle throw
      }
    },
    isMuted() {
      return muted
    },
    play(id, options?: PlayOptions) {
      try {
        start(id, options?.pitch ?? 1, options?.volume ?? 1)
      } catch {
        // a sound must never break the game
      }
    },
    onEvents(events: readonly SimEvent[], defs: GameDefs) {
      if (!ctx || muted || suspended || events.length === 0) return
      try {
        const r = eventsToSounds(events, eventState, ctx.currentTime, defs)
        eventState = r.state
        for (const req of r.requests) start(req.id, req.pitch, req.volume)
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
