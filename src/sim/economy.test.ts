import { describe, expect, it } from 'vitest'
import { TEST_LEVELS, wave } from './fixtures.ts'
import { checkGrow, checkSell, step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, PlantId, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const sell = (x: number, y: number): Command => ({ type: 'sell', x, y })
const calm = (w: World) => w.phase === 'calm'

/** A straight walk along row 1; a lancegrass on (4,0) kills an aphid as it passes underneath. */
const lane = (...waves: string[]) =>
  drawLevel(['.........', 'E.......A'], { waves: waves.map((w) => wave(w)), startDew: 500 })

describe('costs', () => {
  it("planting costs the plant's price", () => {
    const world = createWorld(TEST_LEVELS[2]!)
    step(world, [
      place('bramblet', 5, 5),
      place('lancegrass', 6, 5),
      place('coilvine', 7, 5),
      place('gumweed', 8, 5),
    ])
    expect(world.plants.map((p) => p.spentNow)).toEqual([10, 60, 75, 50])
    expect(world.dew).toBe(225 - 195)
    expect(world.stats).toMatchObject({ dewSpent: 195, plantsPlaced: 4 })
  })

  it('a plant placed in calm records its cost in spentNow; mid-wave in spentBefore', () => {
    const world = createWorld(lane('1S', '1A'))
    step(world, [place('lancegrass', 2, 0), CALL])
    step(world, [place('lancegrass', 6, 0)])
    expect(world.plants.map((p) => [p.spentNow, p.spentBefore])).toEqual([
      [0, 60],
      [0, 60],
    ])
    expect(world.dew).toBe(500 - 120)
  })

  it('growing costs the price difference', () => {
    const world = createWorld(TEST_LEVELS[2]!)
    step(world, [place('bramblet', 5, 5), place('bramblet', 6, 5), place('bramblet', 7, 5)])
    expect(checkGrow(world, 5, 5, 'lancegrass').cost).toBe(50)
    expect(checkGrow(world, 5, 5, 'coilvine').cost).toBe(65)
    expect(checkGrow(world, 5, 5, 'gumweed').cost).toBe(40)
    step(world, [
      { type: 'grow', x: 5, y: 5, into: 'lancegrass' },
      { type: 'grow', x: 6, y: 5, into: 'coilvine' },
      { type: 'grow', x: 7, y: 5, into: 'gumweed' },
    ])
    // Wall first and grown later costs exactly what the attacker costs outright.
    expect(world.dew).toBe(225 - 60 - 75 - 50)
    expect(world.plants.map((p) => p.spentNow)).toEqual([60, 75, 50])
    expect(world.stats.dewSpent).toBe(185)
  })
})

describe('refunds', () => {
  it('selling in the calm it was placed returns everything: a free undo', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    run(world, 50, [place('lancegrass', 2, 2), place('bramblet', 3, 3)])
    expect(checkSell(world, 2, 2)).toEqual({ ok: true, reason: null, refund: 60, undo: false, becomes: null })
    world.events.length = 0
    step(world, [sell(2, 2), sell(3, 3)])
    expect(world.events).toEqual([
      { type: 'sold', kind: 'lancegrass', cell: 20, refund: 60 },
      { type: 'sold', kind: 'bramblet', cell: 30, refund: 10 },
    ])
    expect(world.dew).toBe(110)
    expect(world.plants).toEqual([])
    expect(world.stats).toMatchObject({ dewSpent: 0, plantsPlaced: 2, plantsSold: 2 })
  })

  it('calling a wave folds spentNow into spentBefore', () => {
    const world = createWorld(lane('1A', '1A'))
    step(world, [place('lancegrass', 2, 0), place('bramblet', 3, 0)])
    expect(world.plants.map((p) => [p.spentNow, p.spentBefore])).toEqual([
      [60, 0],
      [10, 0],
    ])
    step(world, [CALL])
    expect(world.plants.map((p) => [p.spentNow, p.spentBefore])).toEqual([
      [0, 60],
      [0, 10],
    ])
    // Shown during the wave even though nothing can be sold yet.
    expect(checkSell(world, 2, 0).refund).toBe(45)
    expect(checkSell(world, 3, 0).refund).toBe(7)
  })

  it('afterwards a sale returns 75%, rounded down', () => {
    const world = createWorld(lane('1A', '1A'))
    step(world, [place('lancegrass', 2, 0), place('bramblet', 3, 0), CALL])
    runUntil(world, calm)
    const dew = world.dew
    world.events.length = 0
    step(world, [sell(2, 0), sell(3, 0)])
    expect(only(world.events, 'sold').map((e) => e.refund)).toEqual([45, 7])
    expect(world.dew).toBe(dew + 52)
  })

  it('a wall from an earlier calm, grown now: the first sell is an undo of the growth, the second sells the wall at 75%', () => {
    const world = createWorld(lane('1A', '1A'))
    step(world, [place('bramblet', 6, 0), CALL])
    runUntil(world, calm)
    step(world, [{ type: 'grow', x: 6, y: 0, into: 'lancegrass' }])
    expect(world.plants[0]).toMatchObject({ kind: 'lancegrass', spentNow: 50, spentBefore: 10 })
    // Spending of both sorts: the growth comes back in full and the plant stays, a wall again.
    expect(checkSell(world, 6, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 50,
      undo: true,
      becomes: { kind: 'bramblet', tier: 1 },
    })
    const dew = world.dew
    step(world, [sell(6, 0)])
    expect(world.dew).toBe(dew + 50)
    expect(world.plants[0]).toMatchObject({ kind: 'bramblet', spentNow: 0, spentBefore: 10 })
    // The same command again is the sale, for the wall's share.
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 7, undo: false, becomes: null })
    step(world, [sell(6, 0)])
    expect(world.dew).toBe(dew + 50 + 7)
    expect(world.plants).toEqual([])
  })

  it('a plant placed or grown mid-wave is refunded at 75% in the calm that follows', () => {
    const world = createWorld(lane('1S', '1A'))
    step(world, [place('bramblet', 2, 0), CALL])
    step(world, [place('lancegrass', 6, 0), { type: 'grow', x: 2, y: 0, into: 'gumweed' }])
    expect(world.plants.map((p) => [p.spentNow, p.spentBefore])).toEqual([
      [0, 50],
      [0, 60],
    ])
    runUntil(world, calm)
    expect(checkSell(world, 2, 0).refund).toBe(37)
    expect(checkSell(world, 6, 0).refund).toBe(45)
  })
})

describe('income', () => {
  it('a kill pays the bounty; clearing the wave pays its bonus', () => {
    const world = createWorld(lane('1P', '1A'))
    step(world, [place('lancegrass', 4, 0), CALL])
    expect(world.dew).toBe(440)
    runUntil(world, calm)
    expect(only(world.events, 'died')).toEqual([
      { type: 'died', insect: 0, kind: 'aphid', x: expect.any(Number), y: 1.5, bounty: 1, source: 'plant' },
    ])
    expect(world.dew).toBe(440 + 1 + 12)
    expect(world.stats).toMatchObject({ kills: 1, leaks: 0, dewEarned: 13, dewSpent: 60 })
  })

  it('pays each species its own bounty', () => {
    // A corridor of fire and spray would be simpler, but plants are the honest way to earn.
    for (const [code, bounty] of [
      ['A', 2],
      ['R', 2],
      ['P', 1],
      ['S', 8],
    ] as const) {
      const world = createWorld(
        drawLevel(['E.......E', '....A....'], { waves: [wave(`1${code}/E1`), wave('1A')] }),
      )
      step(world, [
        place('coilvine', 3, 1),
        place('coilvine', 2, 1),
        place('coilvine', 1, 1),
        place('coilvine', 0, 1),
        CALL,
      ])
      if (world.phase === 'wave') runUntil(world, calm)
      expect(world.stats.kills, code).toBe(1)
      expect(world.dew, code).toBe(1000 - 4 * 75 + bounty + 12)
    }
  })

  it('dew always equals startDew + dewEarned - dewSpent', () => {
    const world = createWorld(lane('3P@0.3', '1A'))
    step(world, [place('lancegrass', 4, 0), place('bramblet', 6, 0)])
    step(world, [sell(6, 0), CALL])
    runUntil(world, calm)
    step(world, [sell(4, 0)])
    expect(world.dew).toBe(500 + world.stats.dewEarned - world.stats.dewSpent)
    expect(world.stats.dewSpent).toBe(15)
  })

  it('a refused command costs nothing', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    world.dew = 59
    step(world, [
      place('lancegrass', 2, 2),
      place('bramblet', 3, 3),
      { type: 'grow', x: 3, y: 3, into: 'lancegrass' },
    ])
    expect(only(world.events, 'rejected').map((e) => [e.command, e.reason])).toEqual([
      ['place', 'dew'],
      ['grow', 'dew'],
    ])
    expect(world.dew).toBe(49)
    expect(world.plants.map((p) => p.kind)).toEqual(['bramblet'])
  })
})
