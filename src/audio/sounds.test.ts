/**
 * Every recipe schedules something. Node has no Web Audio, so the context is a stand-in that records
 * what is started and stopped and how loud each envelope rises; what a sound actually sounds like is
 * measured by the browser suite on the sound board.
 */
import { describe, expect, it } from 'vitest'
import { renderSound, SOUND_IDS } from './sounds.ts'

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
})
