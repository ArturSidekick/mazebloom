/**
 * Every recipe schedules something. Node has no Web Audio, so the context is a stand-in that records
 * what is started and stopped and how loud each envelope rises; what a sound actually sounds like is
 * measured by the browser suite on the sound board.
 */
import { describe, expect, it } from 'vitest'
import { RECIPES, renderSound, SOUND_IDS } from './sounds.ts'
import type { SoundId } from './types.ts'

interface FakeSource {
  startedAt: number | null
  stoppedAt: number | null
}

function fakeParam(peaks: number[]) {
  return {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime(v: number) {
      peaks.push(v)
    },
    exponentialRampToValueAtTime() {},
  }
}

function fakeContext(peaks: number[]) {
  const node = () => ({
    type: '',
    buffer: null,
    loop: false,
    frequency: fakeParam([]),
    Q: fakeParam([]),
    gain: fakeParam(peaks),
    connect: <T>(next: T) => next,
    startedAt: null as number | null,
    stoppedAt: null as number | null,
    start(t: number) {
      this.startedAt = t
    },
    stop(t: number) {
      this.stoppedAt = t
    },
  })
  return {
    sampleRate: 44100,
    createOscillator: node,
    createGain: node,
    createBiquadFilter: node,
    createBufferSource: node,
  }
}

interface FakeOscillator {
  type: string
  /** Every frequency the oscillator is set or ramped to, in Hz. */
  freqs: number[]
}

/** The oscillators a recipe starts, with the frequencies each sweeps (at pitch 1). */
function oscillatorsOf(id: SoundId): FakeOscillator[] {
  const oscillators: FakeOscillator[] = []
  const freqParam = (freqs: number[]) => ({
    set value(v: number) {
      freqs.push(v)
    },
    setValueAtTime(v: number) {
      freqs.push(v)
    },
    linearRampToValueAtTime(v: number) {
      freqs.push(v)
    },
    exponentialRampToValueAtTime(v: number) {
      freqs.push(v)
    },
  })
  const base = fakeContext([])
  const ctx = {
    ...base,
    createOscillator() {
      const osc = { ...base.createOscillator(), freqs: [] as number[] }
      osc.frequency = freqParam(osc.freqs) as unknown as typeof osc.frequency
      oscillators.push(osc)
      return osc
    },
  } as unknown as BaseAudioContext
  renderSound(ctx, {} as AudioNode, { duration: 1 } as AudioBuffer, id, 0, 1)
  return oscillators.map((o) => ({ type: o.type, freqs: o.freqs }))
}

describe('the recipes', () => {
  it('every sound starts at least one source, at or after its start time, and stops each one', () => {
    const t = 2
    for (const id of SOUND_IDS) {
      const peaks: number[] = []
      const ctx = fakeContext(peaks) as unknown as BaseAudioContext
      const noise = { duration: 1 } as AudioBuffer
      const { sources, end } = renderSound(ctx, {} as AudioNode, noise, id, t, 1)
      const started = sources as unknown as FakeSource[]
      expect(started.length, id).toBeGreaterThan(0)
      for (const s of started) {
        expect(s.startedAt, id).not.toBeNull()
        expect(s.startedAt!, id).toBeGreaterThanOrEqual(t)
        expect(s.stoppedAt!, id).toBeGreaterThan(s.startedAt!)
      }
      // something rises above silence, and the stated end is after the start
      expect(Math.max(...peaks), id).toBeGreaterThan(0)
      expect(end, id).toBeGreaterThan(t)
    }
  })

  it('a pod burst is not the planting thud: no tone of it sweeps the band the place sounds thud in', () => {
    // Regression: the burst's body was a sine falling 140 -> 55 Hz, the placeWall thud (130 -> 55 Hz)
    // again, so a burst mid-wave could be taken for a wall being planted.
    const thud = { lo: Infinity, hi: -Infinity }
    for (const id of ['place', 'placeWall'] as const) {
      for (const osc of oscillatorsOf(id)) {
        if (osc.type !== 'sine') continue
        thud.lo = Math.min(thud.lo, ...osc.freqs)
        thud.hi = Math.max(thud.hi, ...osc.freqs)
      }
    }
    expect(thud.hi, 'the place sounds have a sine thud to compare with').toBeGreaterThan(thud.lo)
    for (const osc of oscillatorsOf('podBurst')) {
      const lo = Math.min(...osc.freqs)
      const hi = Math.max(...osc.freqs)
      expect(hi < thud.lo || lo > thud.hi, `podBurst ${osc.type} ${lo}..${hi} Hz`).toBe(true)
    }
  })

  it('the sounds of the four insects of slice 2 and the tea that cures are battle sounds, short ones', () => {
    for (const id of ['snip', 'stench', 'dash', 'dashEnd', 'perkUp', 'peck'] as const) {
      expect(RECIPES[id].battle, id).toBe(true)
      // the browser suite holds every battle sound to 400 ms; a peck is a blow, as short as the lance
      expect(RECIPES[id].duration, id).toBeLessThanOrEqual(0.4)
    }
    expect(RECIPES.peck.duration).toBeLessThanOrEqual(RECIPES.lance.duration)
  })

  it('the bosses and the three bonuses are moments, not blows: longer, like the MVP bonuses', () => {
    for (const id of ['bossArrive', 'bossFall', 'can', 'tea', 'whistle'] as const) {
      expect(RECIPES[id].battle, id).toBe(false)
      expect(RECIPES[id].duration, id).toBeLessThanOrEqual(1)
    }
  })

  it('a charge is not a plant going in: its growl is no sine in the band the place sounds thud in', () => {
    const thud = { lo: Infinity, hi: -Infinity }
    for (const id of ['place', 'placeWall'] as const) {
      for (const osc of oscillatorsOf(id)) {
        if (osc.type !== 'sine') continue
        thud.lo = Math.min(thud.lo, ...osc.freqs)
        thud.hi = Math.max(thud.hi, ...osc.freqs)
      }
    }
    for (const id of ['dash', 'dashEnd'] as const) {
      for (const osc of oscillatorsOf(id)) {
        const lo = Math.min(...osc.freqs)
        const hi = Math.max(...osc.freqs)
        const inBand = lo <= thud.hi && hi >= thud.lo
        expect(osc.type === 'sine' && inBand, `${id} ${osc.type} ${lo}..${hi} Hz`).toBe(false)
      }
    }
  })

  it('the sounds of the four plants of slice 1 are battle sounds, short enough to stay out of the way', () => {
    for (const id of ['pod', 'podBurst', 'dart', 'sting', 'burr', 'burrHop'] as const) {
      expect(RECIPES[id].battle, id).toBe(true)
      // the browser suite holds every battle sound to 400 ms; these are blows, under the lance's length
      expect(RECIPES[id].duration, id).toBeLessThanOrEqual(RECIPES.lance.duration)
    }
  })
})
