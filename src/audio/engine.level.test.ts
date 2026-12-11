/**
 * The sound volume and reset() on the live engine.
 *
 * Node has no Web Audio, so the context is a stand-in that records what the engine sets on the gains of
 * its master chain, and sounds.ts is replaced by a list of the voices it was asked to render (id and pitch), each
 * with a source whose stop() is counted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { SimEvent } from '../sim/types.ts'
import { createAudio, MASTER_LEVEL, outputLevel } from './engine.ts'
import { LIMP_PITCH, rateLimitOf } from './events.ts'
import { stepRatio } from './scale.ts'
import type { SoundId } from './types.ts'

const rendered = vi.hoisted(() => [] as { id: string; pitch: number; stopped: () => number }[])

vi.mock('./sounds.ts', () => ({
  makeNoiseBuffer: () => ({}),
  renderSound: (_ctx: unknown, _out: unknown, _noise: unknown, id: SoundId, t: number, pitch: number) => {
    let stops = 0
    const source = { onended: null, stop: () => (stops += 1) }
    rendered.push({ id, pitch, stopped: () => stops })
    return { sources: [source], end: t + 1 }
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

/** A gain node that remembers its value and the last target it was sent to. */
class FakeGain {
  gain = {
    value: 1,
    target: null as number | null,
    setTargetAtTime(v: number) {
      this.target = v
    },
    cancelScheduledValues() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
  }
  connect = () => anything()
  disconnect() {}
  /** What the gain is at, or is gliding to. */
  level(): number {
    return this.gain.target ?? this.gain.value
  }
}

const gains: FakeGain[] = []

class FakeContext {
  static now = 1
  get currentTime() {
    return FakeContext.now
  }
  state = 'running'
  destination = anything()
  createGain = () => {
    const g = new FakeGain()
    gains.push(g)
    return g
  }
  createDynamicsCompressor = () => anything()
  resume = () => Promise.resolve()
  suspend = () => Promise.resolve()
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
