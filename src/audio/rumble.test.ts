/**
 * The rumble is the one sound with no end of its own: what is checked here is that it starts every
 * source it needs, that none of them is given an end until stop(), and that stop() ends every one of
 * them after a fade, once. How it sounds is measured on the sound board (analyzeRumble).
 */
import { describe, expect, it } from 'vitest'
import { RUMBLE_FADE_IN, RUMBLE_FADE_OUT, startRumble } from './rumble.ts'

interface Ramp {
  kind: 'set' | 'linear' | 'cancel'
  value: number
  at: number
}

function fakeParam(ramps: Ramp[] = []) {
  return {
    value: 0,
    setValueAtTime(value: number, at: number) {
      ramps.push({ kind: 'set', value, at })
    },
    linearRampToValueAtTime(value: number, at: number) {
      ramps.push({ kind: 'linear', value, at })
    },
    cancelScheduledValues(at: number) {
      ramps.push({ kind: 'cancel', value: Number.NaN, at })
    },
  }
}

interface FakeSource {
  loop: boolean
  starts: number[]
  /** The time each stop() was given; undefined for a stop() with no time, which ends it at once. */
  stops: (number | undefined)[]
  onended: (() => void) | null
}

function fakeContext() {
  const sources: FakeSource[] = []
  /** The gain params in the order the gains were made: the first is the rumble's own fade. */
  const gainRamps: Ramp[][] = []
  /** How often each gain, in the same order, was disconnected. */
  const gainDisconnects: number[] = []
  const node = () => ({ connect: <T>(next: T) => next, disconnect() {} })
  const source = () => {
    const s = {
      ...node(),
      loop: false,
      buffer: null,
      type: '',
      playbackRate: fakeParam(),
      frequency: fakeParam(),
      starts: [] as number[],
      stops: [] as (number | undefined)[],
      onended: null as (() => void) | null,
      start(t: number) {
        s.starts.push(t)
      },
      stop(t?: number) {
        s.stops.push(t)
      },
    }
    sources.push(s)
    return s
  }
  const ctx = {
    sampleRate: 44100,
    createBufferSource: source,
    createOscillator: source,
    createBiquadFilter: () => ({ ...node(), type: '', frequency: fakeParam(), Q: fakeParam() }),
    createGain: () => {
      const ramps: Ramp[] = []
      const index = gainRamps.length
      gainRamps.push(ramps)
      gainDisconnects.push(0)
      return {
        ...node(),
        gain: fakeParam(ramps),
        disconnect() {
          gainDisconnects[index] = (gainDisconnects[index] ?? 0) + 1
        },
      }
    },
  }
  return { ctx: ctx as unknown as BaseAudioContext, sources, gainRamps, gainDisconnects }
}

const noise = { duration: 1 } as AudioBuffer

describe('the rumble of a charge', () => {
  it('starts its sources at its start and gives none of them an end: it runs until stopped', () => {
    const { ctx, sources } = fakeContext()
    startRumble(ctx, {} as AudioNode, noise, 2)
    expect(sources.length).toBeGreaterThan(0)
    for (const s of sources) {
      expect(s.starts).toEqual([2])
      expect(s.stops).toEqual([])
    }
    // the noise it is made of loops: a one-second buffer under a charge of any length
    expect(sources.some((s) => s.loop)).toBe(true)
  })

  it('swells in from silence, so it never starts with a click', () => {
    const { ctx, gainRamps } = fakeContext()
    startRumble(ctx, {} as AudioNode, noise, 2)
    expect(gainRamps[0]).toEqual([
      { kind: 'set', value: 0, at: 2 },
      { kind: 'linear', value: 1, at: 2 + RUMBLE_FADE_IN },
    ])
  })

  it('stop() fades it out and ends every source it started, once, however often it is called', () => {
    const { ctx, sources, gainRamps } = fakeContext()
    const loop = startRumble(ctx, {} as AudioNode, noise, 2)
    loop.stop(5)
    loop.stop(6)
    for (const s of sources) expect(s.stops).toEqual([5 + RUMBLE_FADE_OUT + 0.01])
    expect(gainRamps[0]!.slice(2)).toEqual([
      { kind: 'cancel', value: Number.NaN, at: 5 },
      { kind: 'set', value: 1, at: 5 },
      { kind: 'linear', value: 0, at: 5 + RUMBLE_FADE_OUT },
    ])
  })

  it('stop() says when it will be silent: the end of its fade, the moment its sources stop', () => {
    const { ctx, sources } = fakeContext()
    const loop = startRumble(ctx, {} as AudioNode, noise, 2)
    expect(loop.stop(5)).toBe(5 + RUMBLE_FADE_OUT + 0.01)
    // asked again, the same end: the first stop() is the one that counts
    expect(loop.stop(6)).toBe(5 + RUMBLE_FADE_OUT + 0.01)
    for (const s of sources) expect(s.stops).toEqual([5 + RUMBLE_FADE_OUT + 0.01])
  })

  it('cut() lets go of its output and ends every source now, also in the middle of a fade', () => {
    // For a context whose clock stands still (a pause): a fade scheduled on it would be heard only once
    // the clock runs again, over whatever the player has gone on to.
    const { ctx, sources, gainDisconnects } = fakeContext()
    const loop = startRumble(ctx, {} as AudioNode, noise, 2)
    loop.stop(5)
    loop.cut()
    expect(gainDisconnects[0]).toBe(1)
    for (const s of sources) expect(s.stops.at(-1)).toBeUndefined()
    // once, however often it is called, and never a throw
    expect(() => loop.cut()).not.toThrow()
    expect(gainDisconnects[0]).toBe(1)
    for (const s of sources) expect(s.stops).toHaveLength(2)
  })

  it('cut() with no fade before it ends it at once too', () => {
    const { ctx, sources, gainDisconnects } = fakeContext()
    startRumble(ctx, {} as AudioNode, noise, 2).cut()
    expect(gainDisconnects[0]).toBe(1)
    for (const s of sources) expect(s.stops).toEqual([undefined])
  })

  it('stopped while it is still swelling in, it fades from where the swell has got to', () => {
    const { ctx, gainRamps } = fakeContext()
    startRumble(ctx, {} as AudioNode, noise, 2).stop(2 + RUMBLE_FADE_IN / 4)
    const hold = gainRamps[0]!.find((r, i) => i > 1 && r.kind === 'set')
    expect(hold?.value).toBeCloseTo(0.25, 9)
  })

  it('stopped before it has started (a dash that ended on the tick it began), it ends at once', () => {
    const { ctx, sources } = fakeContext()
    startRumble(ctx, {} as AudioNode, noise, 2).stop(1.5)
    for (const s of sources) expect(s.stops).toEqual([2 + RUMBLE_FADE_OUT + 0.01])
  })

  it('a fade short enough to be covered by the skid, long enough not to click', () => {
    expect(RUMBLE_FADE_IN).toBeGreaterThanOrEqual(0.02)
    expect(RUMBLE_FADE_OUT).toBeGreaterThanOrEqual(0.02)
    expect(RUMBLE_FADE_OUT).toBeLessThanOrEqual(0.2)
  })
})
