/**
 * The live sound engine. Before unlock(), and wherever Web Audio does not exist, every method is a
 * silent no-op that never throws.
 *
 * One sound loops: the rumble of a charge. It runs while any insect of the world the events come from
 * is dashing (trackDashers), and only while sound can be heard: it stops at the end of the last dash, on
 * 'won' and 'lost', on reset() (a level left or restarted mid-charge sends no event), on suspend() (the
 * pause), on mute and at volume 0, and comes back on resume() or unmute if a dash is still running.
 *
 * A fade is scheduled on the context's clock, and a suspended context's clock stands still: a fade begun
 * just before a pause is heard only after it. So whatever the last attempt was sounding is cut, not
 * faded, when reset() finds the clock standing still (the player left or restarted from the pause
 * sheet), and the rumble is cut whenever it is stopped on a still clock. A still context is silent, so
 * a cut there cannot click; on a playing one everything still fades. The compressor too holds the last
 * few milliseconds it was fed until the clock runs again, so that reset() also keeps the output silent
 * over them (OUTPUT_HOLD).
 */
import type { GameDefs, SimEvent } from '../sim/types.ts'
import { createEventSoundState, eventsToSounds, trackDashers, type EventSoundState } from './events.ts'
import { startRumble, type Loop } from './rumble.ts'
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
/**
 * Seconds the output is held silent after an attempt left while the clock stands still: the compressor
 * delays what it is fed to look ahead, and on a suspended context the last attempt's final milliseconds
 * wait in it to come out on resume(). Measured in Chromium at 48 kHz: with the rumble cut, three render
 * blocks (up to 8 ms) of it still came out, then silence. Nothing new reaches the output sooner: a voice
 * starts 5 ms ahead and then waits the same look-ahead in the compressor.
 */
export const OUTPUT_HOLD = 0.008
/** Seconds the output takes to come back to the player's level after the hold. */
const OUTPUT_RETURN = 0.002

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
 * Holds the output at 0 from `now` for OUTPUT_HOLD, then brings it back to `level`. Only for
 * a still clock (see OUTPUT_HOLD): the hold is heard as the first milliseconds after resume().
 */
function holdOutput(master: MasterChain, now: number, level: number): void {
  const g = master.output.gain
  g.cancelScheduledValues(now)
  // Also the param's own value, which a browser may play for a block it renders off the schedule. Measured
  // in Chromium, restarting from the pause: the first render block after resume() still let the old sound
  // through on the first restart of 3 pages of 3 without this line, and of 4 pages of 10 with it.
  g.value = 0
  g.setValueAtTime(0, now)
  g.setValueAtTime(0, now + OUTPUT_HOLD)
  g.linearRampToValueAtTime(level, now + OUTPUT_HOLD + OUTPUT_RETURN)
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
  /** Insects dashing in the world the events come from, whether or not the rumble can be heard. */
  let dashers: number[] = []
  /** The rumble while it runs. Not in `voices`: a burst of pops must not steal it as the oldest voice. */
  let rumble: Loop | null = null
  /** Rumbles stopped and still fading, each with the context time by which it is silent. */
  let fading: { loop: Loop; end: number }[] = []
  /** Context time of the last holdOutput (an attempt left on a still clock), if any. */
  let heldFrom: number | null = null

  /** The context's clock stands still (suspended, or not yet allowed to play): nothing scheduled sounds. */
  function frozen(): boolean {
    return ctx !== null && ctx.state !== 'running'
  }

  /** Mute or volume 0: nothing is started at all, so no silent voice takes a slot or a CPU cycle. */
  function silent(): boolean {
    return outputLevel(soundVolume, muted) === 0
  }

  function applyLevel(): void {
    if (!ctx || !master) return
    const level = outputLevel(soundVolume, muted)
    // during the hold a glide set now would be overridden by the hold's return to the old level
    if (heldFrom !== null && ctx.currentTime < heldFrom + OUTPUT_HOLD + OUTPUT_RETURN) {
      holdOutput(master, heldFrom, level)
      return
    }
    // a short glide, so a slider dragged mid-sound does not zipper or click
    master.output.gain.setTargetAtTime(level, ctx.currentTime, 0.01)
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

  /** A voice of the last attempt, silenced at once: only on a still clock, where a fade would wait. */
  function cutVoice(voice: LiveVoice): void {
    try {
      voice.gain.disconnect()
    } catch {
      // already let go
    }
    for (const s of voice.sources) {
      try {
        s.stop()
      } catch {
        // already stopped
      }
    }
  }

  /** Cuts every rumble still fading; one that throws does not keep the others sounding. */
  function cutFading(): void {
    const all = fading
    fading = []
    for (const f of all) {
      try {
        f.loop.cut()
      } catch {
        // a context already closed
      }
    }
  }

  /** Starts or stops the rumble so that it runs exactly while a dash runs and sound can be heard. */
  function syncRumble(): void {
    const want = dashers.length > 0 && !silent() && !suspended
    if (want && !rumble && ctx && master && noiseBuffer) {
      rumble = startRumble(ctx, master.input, noiseBuffer, ctx.currentTime + 0.005)
    } else if (!want && rumble) {
      const loop = rumble
      rumble = null
      if (!ctx || frozen()) {
        loop.cut()
        return
      }
      const now = ctx.currentTime
      fading = fading.filter((f) => f.end > now)
      fading.push({ loop, end: loop.stop(now) })
    }
  }

  /** syncRumble, which must never throw out of a method of the engine. */
  function keepRumble(): void {
    try {
      syncRumble()
    } catch {
      rumble = null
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
      keepRumble()
    },
    setMuted(value) {
      muted = value
      try {
        applyLevel()
      } catch {
        // never let a mute toggle throw
      }
      keepRumble()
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
      keepRumble()
    },
    reset() {
      // A new attempt hears its first pop at the bottom of the streak and its first blow at once.
      eventState = createEventSoundState()
      // A level left or restarted mid-charge sends no event that ends the dash: its rumble ends here.
      dashers = []
      keepRumble()
      // What the last attempt was sounding ends with it (a lose jingle must not ring into the retry, and
      // a looping sound would never end on its own). Only battle voices: the tap of the button that
      // restarted or left the level is played just before this call and must be heard. On a still clock
      // (left from the pause sheet) a fade would be heard after resume(), over the menu: cut instead.
      try {
        if (!ctx) return
        const now = ctx.currentTime
        const still = frozen()
        // a fade whose end the clock has passed has been heard in full: nothing of it is left to cut
        fading = fading.filter((f) => f.end > now)
        if (still) cutFading()
        if (still && master) {
          holdOutput(master, now, outputLevel(soundVolume, muted))
          heldFrom = now
        }
        const live = voices.filter((v) => v.end > now)
        for (const v of live) {
          if (v.origin !== 'event') continue
          if (still) cutVoice(v)
          else steal(v, now)
        }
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
      // Who is dashing is followed through every batch, heard or not: a dash that ends while the sound is
      // muted must not come back as a rumble on unmute.
      try {
        if (events.length > 0) dashers = trackDashers(dashers, events)
      } catch {
        dashers = []
      }
      if (!ctx || silent() || suspended || events.length === 0) {
        keepRumble()
        return
      }
      try {
        const r = eventsToSounds(events, eventState, ctx.currentTime, defs)
        eventState = r.state
        for (const req of r.requests) start(req.id, req.pitch, req.volume, 'event')
      } catch {
        // a sound must never break the game
      }
      // after the batch's sounds, so a charge's kick ('dash') and its rumble start on the same tick
      keepRumble()
    },
    suspend() {
      suspended = true
      // stopped outright, not only frozen with the context: a pause is silence, also where suspend()
      // of the context is refused or late
      keepRumble()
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
      keepRumble()
    },
  }
}
