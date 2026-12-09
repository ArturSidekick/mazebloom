import { describe, expect, it } from 'vitest'
import { createRng, nextFloat, nextInt, nextRange } from './rng.ts'

describe('rng', () => {
  it('replays the same sequence for the same seed', () => {
    const a = createRng(1234)
    const b = createRng(1234)
    const seqA = Array.from({ length: 50 }, () => nextFloat(a))
    const seqB = Array.from({ length: 50 }, () => nextFloat(b))
    expect(seqA).toEqual(seqB)
  })

  it('differs between seeds', () => {
    const a = createRng(1)
    const b = createRng(2)
    expect(nextFloat(a)).not.toBe(nextFloat(b))
  })

  it('stays inside its ranges', () => {
    const rng = createRng(99)
    for (let i = 0; i < 2000; i++) {
      const f = nextFloat(rng)
      expect(f).toBeGreaterThanOrEqual(0)
      expect(f).toBeLessThan(1)
      const n = nextInt(rng, 7)
      expect(Number.isInteger(n)).toBe(true)
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThan(7)
      const r = nextRange(rng, -2, 3)
      expect(r).toBeGreaterThanOrEqual(-2)
      expect(r).toBeLessThan(3)
    }
  })

  it('can be snapshotted and restored through its state', () => {
    const rng = createRng(5)
    nextFloat(rng)
    const saved = rng.state
    const next = nextFloat(rng)
    rng.state = saved
    expect(nextFloat(rng)).toBe(next)
  })
})
