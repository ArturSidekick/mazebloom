/**
 * The sound volume, reset() and the rumble of a charge on the live engine.
 *
 * Node has no Web Audio, so the context is a stand-in that records what the engine sets on the gains of
 * its master chain, and sounds.ts is replaced by a list of the voices it was asked to render (id and pitch), each
 * with a source whose stop() is counted. rumble.ts is replaced the same way: a list of the rumbles
 * started, each with its stops counted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { SimEvent } from '../sim/types.ts'
import { createAudio, MASTER_LEVEL, OUTPUT_HOLD, outputLevel } from './engine.ts'
import { LIMP_PITCH, rateLimitOf } from './events.ts'
import { stepRatio } from './scale.ts'
import type { SoundId } from './types.ts'

const rendered = vi.hoisted(
  () =>
    [] as {
      id: string
      pitch: number
      stopped: () => number
      /** The time its last stop() was given: undefined for a stop() with no time, which ends it at once. */
      lastStop: () => number | undefined
    }[],
)
const rumbles = vi.hoisted(() => [] as { at: number; stops: number[]; cuts: number }[])
/** Set to make the stand-in rumble throw as it is stopped, as a loop on a closed context might. */
const failStop = vi.hoisted(() => ({ value: false }))

vi.mock('./sounds.ts', () => ({
  makeNoiseBuffer: () => ({}),
  renderSound: (_ctx: unknown, _out: unknown, _noise: unknown, id: SoundId, t: number, pitch: number) => {
    let stops = 0
    let last: number | undefined
    const source = {
      onended: null,
      stop: (at?: number) => {
        stops += 1
        last = at
      },
    }
    rendered.push({ id, pitch, stopped: () => stops, lastStop: () => last })
    return { sources: [source], end: t + 1 }
  },
}))

vi.mock('./rumble.ts', () => ({
  startRumble: (_ctx: unknown, _out: unknown, _noise: unknown, t: number) => {
    const rumble = { at: t, stops: [] as number[], cuts: 0 }
    rumbles.push(rumble)
    return {
      stop: (at: number) => {
        rumble.stops.push(at)
        if (failStop.value) throw new Error('closed')
        return at + 0.1
      },
      cut: () => {
        rumble.cuts += 1
        if (failStop.value) throw new Error('closed')
      },
    }
  },
}))

/** An audio node that accepts anything: every property is itself, every call returns itself. */
function anything(): unknown {
  const node: unknown = new Proxy(function () {}, {
    get: (_target, key) => (key === 'value' ? 1 : node),
    set: () => true,
    apply: () => node,
  })
  return node
}

/** A gain node that remembers its value, the last target it was sent to and how often it was let go. */
class FakeGain {
  gain = {
    value: 1,
    target: null as number | null,
    /** What was scheduled on it, in order (the glide of setTargetAtTime is kept in `target` instead). */
    events: [] as { kind: 'set' | 'linear' | 'cancel'; value: number; at: number }[],
    setTargetAtTime(v: number) {
      this.target = v
    },
    cancelScheduledValues(at: number) {
      this.events.push({ kind: 'cancel', value: Number.NaN, at })
    },
    setValueAtTime(value: number, at: number) {
      this.events.push({ kind: 'set', value, at })
    },
    linearRampToValueAtTime(value: number, at: number) {
      this.events.push({ kind: 'linear', value, at })
    },
  }
  connect = () => anything()
  disconnects = 0
  disconnect() {
    this.disconnects += 1
  }
  /** What the gain is at, or is gliding to. */
  level(): number {
    return this.gain.target ?? this.gain.value
  }
}

const gains: FakeGain[] = []

/** Every context the engine made, the last one last. */
const contexts: FakeContext[] = []

class FakeContext {
  static now = 1
  constructor() {
    contexts.push(this)
  }
  get currentTime() {
    return FakeContext.now
  }
  /** As a real context's: 'suspended' once suspend() has taken hold, and its clock then stands still. */
  state = 'running'
  destination = anything()
  createGain = () => {
    const g = new FakeGain()
    gains.push(g)
    return g
  }
  createDynamicsCompressor = () => anything()
  // A real context changes state a moment later; here at once, as it has by the next gesture.
  resume = () => {
    this.state = 'running'
    return Promise.resolve()
  }
  suspend = () => {
    this.state = 'suspended'
    return Promise.resolve()
  }
}

/**
 * The engine's first two gains are its chain: the drive into the compressor, then the output after it.
 * The output is where the volume and the mute act.
 */
const drive = () => gains[0]!.level()
const master = () => gains[1]!.level()

const died: SimEvent = { type: 'died', insect: 1, kind: 'ant', x: 0, y: 0, bounty: 1, source: 'plant' }
const lost: SimEvent = { type: 'lost', wave: 2 }

function unlocked() {
  const audio = createAudio()
  audio.unlock()
  return audio
}

describe('the sound volume', () => {
  beforeEach(() => {
    rendered.length = 0
    gains.length = 0
    FakeContext.now = 1
    vi.stubGlobal('AudioContext', FakeContext)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('scales the output linearly, and 1 is the level the recipes are tuned at', () => {
    const audio = unlocked()
    expect(master()).toBe(1)
    for (const v of [0.5, 0.25, 0.8, 1]) {
      audio.setSoundVolume(v)
      expect(master()).toBeCloseTo(v, 12)
    }
  })

  it('acts after the compressor: the drive into it stays at the tuned level whatever the volume or mute', () => {
    // Turned down ahead of the compressor, a loud sound is compressed less and so falls by less than
    // the slider says: a bite at half volume lost only a fifth of its level while a tap halved.
    const audio = unlocked()
    for (const v of [1, 0.5, 0.1, 0]) {
      audio.setSoundVolume(v)
      expect(drive()).toBe(MASTER_LEVEL)
    }
    audio.setMuted(true)
    expect(drive()).toBe(MASTER_LEVEL)
  })

  it('set before the first gesture, it is the level the engine starts at', () => {
    const audio = createAudio()
    audio.setSoundVolume(0.4)
    audio.unlock()
    expect(master()).toBeCloseTo(0.4, 12)
    expect(drive()).toBe(MASTER_LEVEL)
  })

  it('muted before the first gesture, the engine starts silent', () => {
    const audio = createAudio()
    audio.setMuted(true)
    audio.unlock()
    expect(master()).toBe(0)
  })

  it('at 0 starts no voice at all, from the UI or from events', () => {
    const audio = unlocked()
    audio.setSoundVolume(0)
    expect(master()).toBe(0)
    audio.play('tap')
    audio.play('star')
    audio.onEvents([died], TEST_DEFS)
    expect(rendered).toEqual([])
    audio.setSoundVolume(0.5)
    audio.play('tap')
    expect(rendered.map((r) => r.id)).toEqual(['tap'])
  })

  it('is held to 0..1', () => {
    const audio = unlocked()
    audio.setSoundVolume(2)
    expect(master()).toBe(1)
    audio.setSoundVolume(-1)
    expect(master()).toBe(0)
    expect(outputLevel(0.25, false)).toBe(0.25)
  })

  it('a value that is not a finite number changes nothing, as in the settings', () => {
    const audio = unlocked()
    audio.setSoundVolume(0.3)
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '0.5',
      null,
      undefined,
    ]) {
      audio.setSoundVolume(bad as number)
      expect(master()).toBeCloseTo(0.3, 12)
    }
    // and before the first gesture, so the engine still starts at the last good value
    const early = createAudio()
    early.setSoundVolume(0.6)
    early.setSoundVolume(Number.NEGATIVE_INFINITY)
    gains.length = 0
    early.unlock()
    expect(master()).toBeCloseTo(0.6, 12)
  })

  it('survives a mute: unmuting returns to the volume, not to full', () => {
    const audio = unlocked()
    audio.setSoundVolume(0.5)
    audio.setMuted(true)
    expect(master()).toBe(0)
    audio.setMuted(false)
    expect(master()).toBeCloseTo(0.5, 12)
    expect(outputLevel(1, true)).toBe(0)
  })

  it('muted, starts no voice at all, from the UI or from events', () => {
    const audio = unlocked()
    audio.setMuted(true)
    audio.play('tap')
    audio.play('star')
    audio.onEvents([died, lost], TEST_DEFS)
    expect(rendered).toEqual([])
    audio.setMuted(false)
    audio.play('tap')
    expect(rendered.map((r) => r.id)).toEqual(['tap'])
  })
})

describe('reset: an attempt begins or is left', () => {
  beforeEach(() => {
    rendered.length = 0
    gains.length = 0
    FakeContext.now = 1
    vi.stubGlobal('AudioContext', FakeContext)
    // no random pitch spread, so a pitch is the one the policy asked for
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('clears the kill streak, so the first pop of the next attempt is not pitched up', () => {
    const audio = unlocked()
    audio.onEvents([died], TEST_DEFS)
    FakeContext.now = 1.3
    audio.onEvents([died], TEST_DEFS)
    expect(rendered.map((r) => r.pitch)).toEqual([1, stepRatio(1)])
    audio.reset()
    FakeContext.now = 1.6
    audio.onEvents([died], TEST_DEFS)
    expect(rendered[2]?.pitch).toBe(1)
  })

  it('clears the rate limits, so the first blow of the next attempt is heard at once', () => {
    const audio = unlocked()
    audio.onEvents([died], TEST_DEFS)
    audio.onEvents([died], TEST_DEFS)
    expect(rendered).toHaveLength(1)
    audio.reset()
    audio.onEvents([died], TEST_DEFS)
    expect(rendered).toHaveLength(2)
  })

  it('keeps the volume and the mute', () => {
    const audio = unlocked()
    audio.setSoundVolume(0.3)
    audio.reset()
    expect(master()).toBeCloseTo(0.3, 12)
    audio.setMuted(true)
    audio.reset()
    expect(audio.isMuted()).toBe(true)
    expect(master()).toBe(0)
  })

  it('lets the tap of the button that restarted the level ring out', () => {
    // the shell plays the tap, then starts the level, which resets the audio
    const audio = unlocked()
    audio.play('tap')
    audio.reset()
    expect(rendered.map((r) => [r.id, r.stopped()])).toEqual([['tap', 0]])
  })

  it('ends what the last attempt was sounding: the lose jingle does not ring into the next one', () => {
    const audio = unlocked()
    audio.onEvents([lost], TEST_DEFS)
    audio.play('tap')
    FakeContext.now = 1.2
    audio.reset()
    expect(rendered.map((r) => [r.id, r.stopped()])).toEqual([
      ['lose', 1],
      ['tap', 0],
    ])
    // once: a second reset does not stop it again, and the next attempt's sounds start as usual
    audio.reset()
    audio.onEvents([died], TEST_DEFS)
    expect(rendered.map((r) => [r.id, r.stopped()])).toEqual([
      ['lose', 1],
      ['tap', 0],
      ['pop', 0],
    ])
  })

  it('leaves alone a sound of the last attempt that has already ended', () => {
    const audio = unlocked()
    audio.onEvents([died], TEST_DEFS)
    // the stand-in voice lasts one second
    FakeContext.now = 2.5
    audio.reset()
    expect(rendered[0]?.stopped()).toBe(0)
  })

  it('ends the last attempt while the game is suspended, and works again after resume', () => {
    const audio = unlocked()
    audio.onEvents([lost], TEST_DEFS)
    audio.suspend()
    expect(() => audio.reset()).not.toThrow()
    expect(rendered[0]?.stopped()).toBe(1)
    audio.resume()
    audio.onEvents([died], TEST_DEFS)
    expect(rendered.map((r) => r.id)).toEqual(['lose', 'pop'])
  })

  it('cuts a sound of the last attempt at once when the attempt ends during a pause, rather than fading it', () => {
    // The paused context's clock stands still: a fade scheduled on it is heard only after resume(), over
    // the menu or the restarted level. The context is silent, so a cut cannot click.
    const audio = unlocked()
    audio.onEvents([lost], TEST_DEFS)
    const voiceGain = gains.at(-1)!
    audio.suspend()
    audio.reset()
    expect(rendered[0]?.stopped()).toBe(1)
    expect(rendered[0]?.lastStop()).toBeUndefined()
    expect(voiceGain.disconnects).toBe(1)
  })

  it('holds the output silent over the compressor look-ahead when the attempt ends during a pause', () => {
    // The compressor delays what it is fed by a few milliseconds to look ahead, and a still clock keeps
    // those samples in it: after resume() they would come out over the menu, a thump of the last attempt
    // that ends on a click. The output is held at 0 over them, then comes back to the player's level.
    const audio = unlocked()
    audio.setSoundVolume(0.5)
    audio.onEvents([lost], TEST_DEFS)
    FakeContext.now = 3
    audio.suspend()
    gains[1]!.gain.events.length = 0
    audio.reset()
    const events = gains[1]!.gain.events
    expect(events[0]).toEqual({ kind: 'cancel', value: Number.NaN, at: 3 })
    expect(events[1]).toEqual({ kind: 'set', value: 0, at: 3 })
    // and the param's own value, which Chromium plays for a block in which the schedule is busy
    expect(gains[1]!.gain.value).toBe(0)
    const back = events.at(-1)!
    expect(back.kind).toBe('linear')
    expect(back.value).toBe(0.5)
    expect(back.at - 3).toBeGreaterThanOrEqual(OUTPUT_HOLD)
    // silent until the look-ahead has passed
    const hold = events.find((e) => e.kind === 'set' && e.at > 3)
    expect(hold).toEqual({ kind: 'set', value: 0, at: 3 + OUTPUT_HOLD })
    expect(OUTPUT_HOLD).toBeGreaterThanOrEqual(0.006)
  })

  it('a volume or mute set during that hold is the level the output comes back to', () => {
    const audio = unlocked()
    FakeContext.now = 3
    audio.suspend()
    audio.reset()
    audio.setSoundVolume(0.3)
    expect(gains[1]!.gain.events.at(-1)).toEqual({ kind: 'linear', value: 0.3, at: 3 + OUTPUT_HOLD + 0.002 })
    audio.setMuted(true)
    expect(gains[1]!.gain.events.at(-1)).toEqual({ kind: 'linear', value: 0, at: 3 + OUTPUT_HOLD + 0.002 })
    // once the clock has run past the hold, the volume glides as ever
    audio.setMuted(false)
    audio.resume()
    FakeContext.now = 4
    const scheduled = gains[1]!.gain.events.length
    audio.setSoundVolume(0.8)
    expect(gains[1]!.gain.events).toHaveLength(scheduled)
    expect(gains[1]!.level()).toBe(0.8)
  })

  it('leaves the output alone on a reset while the context plays, and on a pause alone', () => {
    const audio = unlocked()
    audio.reset()
    audio.suspend()
    audio.resume()
    expect(gains[1]!.gain.events).toEqual([])
  })

  it('fades a sound of the last attempt out when the attempt ends while the context plays, so it never clicks', () => {
    const audio = unlocked()
    audio.onEvents([lost], TEST_DEFS)
    const voiceGain = gains.at(-1)!
    FakeContext.now = 1.2
    audio.reset()
    expect(rendered[0]?.lastStop()).toBeGreaterThan(1.2)
    expect(voiceGain.disconnects).toBe(0)
  })

  it('starts nothing of its own', () => {
    const audio = unlocked()
    const made = gains.length
    audio.reset()
    expect(rendered).toEqual([])
    expect(gains).toHaveLength(made)
  })
})

describe('upgrade events through the engine', () => {
  beforeEach(() => {
    rendered.length = 0
    gains.length = 0
    vi.stubGlobal('AudioContext', FakeContext)
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('a plant reaching tier 3 is heard one scale step higher than tier 2', () => {
    const upgraded = (tier: number): SimEvent => ({
      type: 'upgraded',
      plant: 1,
      kind: 'lancegrass',
      cell: 0,
      tier,
      cost: 10,
      midWave: false,
    })
    unlocked().onEvents([upgraded(2)], TEST_DEFS)
    unlocked().onEvents([upgraded(3)], TEST_DEFS)
    expect(rendered.map((r) => [r.id, r.pitch])).toEqual([
      ['upgrade', 1],
      ['upgrade', stepRatio(1)],
    ])
  })
})

describe('the shot and burr plants through the engine', () => {
  beforeEach(() => {
    rendered.length = 0
    gains.length = 0
    FakeContext.now = 1
    vi.stubGlobal('AudioContext', FakeContext)
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const hit = (limp: boolean): SimEvent => ({
    type: 'hit',
    insect: 1,
    plant: 1,
    x: 0,
    y: 0,
    damage: 6,
    blocked: 0,
    limp,
  })
  const burred: SimEvent = { type: 'burred', insect: 1, plant: 2, perCell: 1, hops: 0, cells: 16 }

  it('a hit on a limping insect reaches the voice a major third up', () => {
    const audio = unlocked()
    audio.onEvents([hit(false)], TEST_DEFS)
    FakeContext.now = 1.5
    audio.onEvents([hit(true)], TEST_DEFS)
    expect(rendered.map((r) => [r.id, r.pitch])).toEqual([
      ['hit', 1],
      ['hit', LIMP_PITCH],
    ])
  })

  it('reset clears the longer gap of a volley sound too', () => {
    const audio = unlocked()
    audio.onEvents([burred], TEST_DEFS)
    FakeContext.now = 1 + rateLimitOf('burr') / 2
    audio.onEvents([burred], TEST_DEFS)
    expect(rendered.map((r) => r.id)).toEqual(['burr'])
    audio.reset()
    audio.onEvents([burred], TEST_DEFS)
    expect(rendered.map((r) => r.id)).toEqual(['burr', 'burr'])
  })
})

describe('the rumble of a charge', () => {
  beforeEach(() => {
    rendered.length = 0
    rumbles.length = 0
    gains.length = 0
    FakeContext.now = 1
    vi.stubGlobal('AudioContext', FakeContext)
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const started = (insect = 7): SimEvent => ({
    type: 'dashStarted',
    insect,
    x: 1.5,
    y: 2.5,
    heading: 1,
    cells: 6,
  })
  const ended = (insect = 7): SimEvent => ({ type: 'dashEnded', insect, x: 7.5, y: 2.5 })
  const rhinoDied: SimEvent = {
    type: 'died',
    insect: 7,
    kind: 'rhino',
    x: 7,
    y: 2,
    bounty: 60,
    source: 'plant',
  }
  const rhinoBit: SimEvent = { type: 'bite', insect: 7, kind: 'rhino', bites: 10, bitesLeft: 5 }
  /** How many rumbles are running: started and not yet stopped or cut. */
  const running = () => rumbles.filter((r) => r.stops.length === 0 && r.cuts === 0).length

  /** A unlocked engine with a charge under way. */
  function charging() {
    const audio = unlocked()
    audio.onEvents([started()], TEST_DEFS)
    expect(running()).toBe(1)
    return audio
  }

  it('starts with the charge, beside its kick, and runs until the dash ends', () => {
    const audio = charging()
    expect(rendered.map((r) => r.id)).toEqual(['dash'])
    // a fight going on round it neither stops it nor starts a second
    FakeContext.now = 1.5
    audio.onEvents([died, started(9), ended(9)], TEST_DEFS)
    expect(rumbles).toHaveLength(1)
    expect(running()).toBe(1)
    FakeContext.now = 3
    audio.onEvents([ended()], TEST_DEFS)
    expect(running()).toBe(0)
    expect(rumbles[0]!.stops).toEqual([3])
    expect(rendered.map((r) => r.id)).toEqual(['dash', 'pop', 'dash', 'dashEnd', 'dashEnd'])
  })

  it('stops when the dasher dies or bites, which end a dash without a dashEnded', () => {
    charging().onEvents([rhinoDied], TEST_DEFS)
    expect(running()).toBe(0)
    rumbles.length = 0
    charging().onEvents([rhinoBit], TEST_DEFS)
    expect(running()).toBe(0)
  })

  it('stops on won and on lost, with a dasher still dashing', () => {
    charging().onEvents([{ type: 'won', bitesLeft: 3 }], TEST_DEFS)
    expect(running()).toBe(0)
    rumbles.length = 0
    charging().onEvents([lost], TEST_DEFS)
    expect(running()).toBe(0)
  })

  it('stops on reset: a level left or restarted mid-charge sends no event at all', () => {
    const audio = charging()
    audio.reset()
    expect(running()).toBe(0)
    // and the next attempt does not bring it back: nothing of the last world is dashing in it
    audio.resume()
    audio.onEvents([died], TEST_DEFS)
    expect(rumbles).toHaveLength(1)
    expect(running()).toBe(0)
  })

  it('stops while the game is paused and comes back on resume if the charge goes on', () => {
    const audio = charging()
    audio.suspend()
    expect(running()).toBe(0)
    // nothing restarts it while paused, not even a batch of events
    audio.onEvents([died], TEST_DEFS)
    expect(running()).toBe(0)
    audio.resume()
    expect(rumbles).toHaveLength(2)
    expect(running()).toBe(1)
    // a charge that ended during the pause (its end came while the sound was off) does not come back
    audio.suspend()
    audio.onEvents([ended()], TEST_DEFS)
    audio.resume()
    expect(rumbles).toHaveLength(2)
    expect(running()).toBe(0)
  })

  it('stops on mute and at volume 0, follows the dash while silent, and comes back only if it still runs', () => {
    const audio = charging()
    audio.setMuted(true)
    expect(running()).toBe(0)
    audio.setMuted(false)
    expect(running()).toBe(1)
    audio.setSoundVolume(0)
    expect(running()).toBe(0)
    // the dash ends while the sound is off: turning it back up must not bring a rumble with no charge
    audio.onEvents([ended()], TEST_DEFS)
    audio.setSoundVolume(0.6)
    expect(running()).toBe(0)
    expect(rumbles).toHaveLength(2)
    // and a charge that starts while muted is heard from the moment the sound comes back
    audio.setMuted(true)
    audio.onEvents([started()], TEST_DEFS)
    expect(running()).toBe(0)
    audio.setMuted(false)
    expect(running()).toBe(1)
  })

  it('a rumble faded out by the pause is cut when the attempt ends during it, and not heard after resume', () => {
    // The pause fades it (the context may still be playing for a moment when asked to stop), but the
    // context's clock then stands still, so the fade would be heard only after resume(): over the menu,
    // or over a restarted level. Leaving or restarting from the pause sheet cuts it instead.
    const audio = charging()
    FakeContext.now = 2
    audio.suspend()
    expect(rumbles[0]!.stops).toEqual([2])
    expect(rumbles[0]!.cuts).toBe(0)
    audio.reset()
    expect(rumbles[0]!.cuts).toBe(1)
    audio.resume()
    expect(rumbles).toHaveLength(1)
    expect(running()).toBe(0)
  })

  it('every rumble still fading is cut, also two left by a pause, a resume and a second pause', () => {
    const audio = charging()
    FakeContext.now = 2
    audio.suspend()
    // resumed and paused again before the first fade (0.1 s for the stand-in) has been heard
    FakeContext.now = 2.05
    audio.resume()
    expect(rumbles).toHaveLength(2)
    FakeContext.now = 2.06
    audio.suspend()
    audio.reset()
    expect(rumbles.map((r) => r.cuts)).toEqual([1, 1])
  })

  it('a rumble whose fade has been heard is not cut again by a later reset during a pause', () => {
    const audio = charging()
    FakeContext.now = 2
    audio.onEvents([ended()], TEST_DEFS)
    // the stand-in's fade ends 0.1 s after its stop
    FakeContext.now = 2.5
    audio.suspend()
    audio.reset()
    expect(rumbles[0]!.cuts).toBe(0)
  })

  it('a rumble ended by reset while the context plays fades out, so leaving mid-charge never clicks', () => {
    const audio = charging()
    FakeContext.now = 2
    audio.reset()
    expect(rumbles[0]!.stops).toEqual([2])
    expect(rumbles[0]!.cuts).toBe(0)
  })

  it('a rumble stopped while the context is not playing (its clock stands still) is cut, not faded', () => {
    // a context the browser has stopped by itself, with no pause of the game's: a fade would wait for it
    const audio = charging()
    contexts.at(-1)!.state = 'suspended'
    audio.onEvents([ended()], TEST_DEFS)
    expect(rumbles[0]!.cuts).toBe(1)
    expect(rumbles[0]!.stops).toEqual([])
  })

  it('is one rumble for two dashers, which runs until the last of them stops', () => {
    const audio = unlocked()
    audio.onEvents([started(7), started(8)], TEST_DEFS)
    expect(rumbles).toHaveLength(1)
    audio.onEvents([ended(7)], TEST_DEFS)
    expect(running()).toBe(1)
    audio.onEvents([ended(8)], TEST_DEFS)
    expect(running()).toBe(0)
  })

  it('a dash that ends and another that starts in one batch keep the one rumble going', () => {
    const audio = charging()
    audio.onEvents([ended(), started()], TEST_DEFS)
    expect(rumbles).toHaveLength(1)
    expect(running()).toBe(1)
  })

  it('is not a voice: a crowd of sounds past the cap never steals it', () => {
    const audio = charging()
    for (let i = 0; i < 30; i++) audio.play('tap')
    expect(running()).toBe(1)
    expect(rumbles[0]!.stops).toEqual([])
  })

  it('is not started before the first gesture, and a charge under way is heard from the gesture on', () => {
    const audio = createAudio()
    audio.onEvents([started()], TEST_DEFS)
    expect(rumbles).toHaveLength(0)
    audio.unlock()
    expect(running()).toBe(1)
  })

  it('a rumble that throws as it stops does not take the engine down, and the next charge is heard', () => {
    const audio = charging()
    failStop.value = true
    try {
      expect(() => audio.onEvents([ended()], TEST_DEFS)).not.toThrow()
      expect(() => audio.reset()).not.toThrow()
      expect(() => audio.suspend()).not.toThrow()
    } finally {
      failStop.value = false
    }
    audio.resume()
    audio.onEvents([started()], TEST_DEFS)
    expect(rumbles).toHaveLength(2)
    expect(running()).toBe(1)
  })
})
