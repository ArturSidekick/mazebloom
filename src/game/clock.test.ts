import { describe, expect, it } from 'vitest'
import { TICK_DT, TICK_RATE, secondsToTicks } from '../sim/constants.ts'
import { advanceClock, createClock } from './clock.ts'

describe('clock', () => {
  it('runs one tick per 60 Hz frame at normal speed', () => {
    const clock = createClock()
    let ticks = 0
    for (let i = 0; i < 600; i++) ticks += advanceClock(clock, 1 / 60)
    expect(ticks).toBe(600)
  })

  it('keeps the same total at other refresh rates', () => {
    for (const hz of [30, 50, 75, 120, 144]) {
      const clock = createClock()
      let ticks = 0
      for (let i = 0; i < hz * 10; i++) ticks += advanceClock(clock, 1 / hz)
      expect(Math.abs(ticks - TICK_RATE * 10)).toBeLessThanOrEqual(1)
    }
  })

  it('scales with speed', () => {
    const clock = createClock()
    clock.speed = 3
    let ticks = 0
    for (let i = 0; i < 60; i++) ticks += advanceClock(clock, 1 / 60)
    expect(ticks).toBe(180)
  })

  it('does nothing while paused', () => {
    const clock = createClock()
    clock.paused = true
    expect(advanceClock(clock, 1)).toBe(0)
    expect(clock.accumulator).toBe(0)
  })

  it('does not fast-forward after a long stall', () => {
    const clock = createClock()
    const ticks = advanceClock(clock, 30) // tab was in the background for 30 s
    expect(ticks).toBeLessThanOrEqual(6)
    expect(clock.accumulator).toBeLessThan(TICK_DT)
  })

  it('ignores zero, negative and NaN time', () => {
    const clock = createClock()
    expect(advanceClock(clock, 0)).toBe(0)
    expect(advanceClock(clock, -1)).toBe(0)
    expect(advanceClock(clock, Number.NaN)).toBe(0)
  })
})

describe('secondsToTicks', () => {
  it('rounds to whole ticks and never returns zero', () => {
    expect(secondsToTicks(1)).toBe(60)
    expect(secondsToTicks(0.5)).toBe(30)
    expect(secondsToTicks(0.001)).toBe(1)
  })
})
