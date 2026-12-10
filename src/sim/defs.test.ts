/**
 * The defs contract: a world plays by the definitions it was created with (world.defs), not by any
 * module-level numbers. Every number below differs from TEST_DEFS, so a sim file that read a constant
 * instead of world.defs would fail here.
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { checkCall, checkPlace, checkSell, cloneWorld, hashWorld, step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, GameDefs, LevelDef, RulesDef } from './types.ts'

const RULES: RulesDef = {
  sellRefund: 0.5,
  waveClearBase: 7,
  waveClearPerWave: 3,
  rushBonus: 25,
  rootingSeconds: 3,
  midWaveDetourCap: 2,
  jarFull: 90,
  jarPerWave: 30,
  bonusCooldownSeconds: 1,
}
const ANT = { ...TEST_DEFS.insects.ant, hp: 77, bites: 2 }
const BRAMBLET = { ...TEST_DEFS.plants.bramblet, cost: 14 }
const OTHER: GameDefs = {
  ...TEST_DEFS,
  plants: { ...TEST_DEFS.plants, bramblet: BRAMBLET },
  insects: { ...TEST_DEFS.insects, ant: ANT },
  rules: RULES,
}

/** One row of trail from the burrow on the left to the apple on the right, with two open rows below. */
const strip = (...waves: string[][]): LevelDef =>
  drawLevel(['E.......A', '.........', '.........'], { waves: waves.map((groups) => wave(...groups)) })

const CALL: Command = { type: 'call' }

describe('a world plays by its own defs', () => {
  it('keeps the defs it was given, and a clone shares them', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    expect(world.defs).toBe(OTHER)
    expect(cloneWorld(world).defs).toBe(OTHER)
  })

  it('spawns insects with their hp and takes their bites', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    expect(world.insects[0]).toMatchObject({ hp: 77, maxHp: 77 })
    runUntil(world, (w) => w.insects.length === 0)
    expect(world.bites).toBe(20 - 2)
  })

  it('pays the clear bonus and fills the jar by its rules', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    const events = run(world, 1, [CALL])
    runUntil(world, (w, e) => {
      events.push(...e)
      return w.phase === 'calm'
    })
    expect(only(events, 'waveCleared')).toEqual([{ type: 'waveCleared', wave: 0, bonus: 7 + 3, jar: 30 }])
  })

  it('pours a jar at its own size', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    world.charges.spray = 0
    world.jar = 60
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'calm')
    // 60 + 30 reaches the jar of 90 (never 100), so it pours at once.
    expect(world).toMatchObject({ jar: 0, charges: { spray: 1 } })
  })

  it('charges the plant costs and refunds a sale at its sell share', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    step(world, [{ type: 'place', plant: 'bramblet', x: 4, y: 2 }])
    expect(world.dew).toBe(1000 - 14)
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'calm')
    expect(checkSell(world, 4, 2).refund).toBe(Math.floor(14 * 0.5))
  })

  it('pays its rush bonus', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    step(world, [CALL])
    expect(world.spawningDone).toBe(true)
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: 25 })
  })

  it('roots a mid-wave plant for its rooting time', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    step(world, [{ type: 'place', plant: 'lancegrass', x: 4, y: 2 }])
    expect(world.plants[0]).toMatchObject({ rootingTotal: secondsToTicks(3) })
  })

  it('starts the bonus cooldown at its own length', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    step(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 2 }])
    // Set on the drop, then one battle tick has already run it down (step d).
    expect(world.bonusCooldown).toBe(secondsToTicks(1) - 1)
  })

  it('allows a mid-wave detour up to its cap, and no further', () => {
    // A bramblet on the trail at (6, 0) sends the walker down a row and back up: 2 steps longer.
    const onTrail = (defs: GameDefs) => {
      const world = createWorld(strip(['1A']), 1, defs)
      step(world, [CALL])
      return checkPlace(world, 'bramblet', 6, 0).reason
    }
    expect(onTrail(OTHER)).toBe(null)
    expect(onTrail(TEST_DEFS)).toBe('reroutes')
  })
})

describe('defs and the hash', () => {
  it('hashWorld leaves the defs out: equal copies of one set of defs hash alike', () => {
    const copy: GameDefs = structuredClone(TEST_DEFS)
    const a = createWorld(strip(['3A@0.5']), 1, TEST_DEFS)
    const b = createWorld(strip(['3A@0.5']), 1, copy)
    expect(b.defs).not.toBe(a.defs)
    for (let t = 0; t < 300; t++) {
      step(a, t === 0 ? [CALL] : [])
      step(b, t === 0 ? [CALL] : [])
      expect(hashWorld(b)).toBe(hashWorld(a))
    }
  })
})
