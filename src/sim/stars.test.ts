/**
 * Stars and Dares: evaluateStars for each star, every row of the dareStatus table, every row of the
 * wouldBreakDare table, and the counters the Dares read (rows 98 to 102 of the interaction table).
 *
 * Numbers are those of TEST_DEFS (fixtures.ts): bramblet 10 dew, lancegrass 60 (tier 2 for 40 more),
 * coilvine 75, gumweed 50; a coilvine kills an ant (27 hp) or an aphid with one lash of 28.
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import {
  checkBonus,
  checkCall,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  cloneWorld,
  dareStatus,
  evaluateStars,
  hashWorld,
  step,
  wouldBreakDare,
} from './index.ts'
import { createRng } from './rng.ts'
import { createWorld, drawLevel, only, randomCommands, run, runUntil, validateLevel } from './testkit.ts'
import type { BonusId, Command, Dare, LevelDef, PlantId, WaveDef, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const grow = (x: number, y: number, into: PlantId): Command => ({ type: 'grow', x, y, into })
const upgrade = (x: number, y: number): Command => ({ type: 'upgrade', x, y })
const sell = (x: number, y: number): Command => ({ type: 'sell', x, y })
const drop = (bonus: BonusId, x = 1, y = 0): Command => ({ type: 'bonus', bonus, x, y })
const COOLDOWN = secondsToTicks(TEST_DEFS.rules.bonusCooldownSeconds)

const ants = (n: number): WaveDef[] => Array.from({ length: n }, () => wave('1A'))

/**
 * A straight walk along row 0 and two rows to build on, off the trail. Three waves of one ant unless
 * told otherwise; a plant on (4,1) has (3,0), (4,0) and (5,0) in its ring.
 */
const bed = (dare: Dare | undefined, over: Partial<LevelDef> = {}): LevelDef =>
  drawLevel(['E.......A', '.........', '.........'], { waves: ants(3), ...(dare ? { dare } : {}), ...over })

const toCalm = (world: World) => runUntil(world, (w) => w.phase === 'calm')
const toEnd = (world: World) => runUntil(world, (w) => w.phase === 'won' || w.phase === 'lost')
/** Calls every wave from calm until the level is over. */
function playOut(world: World): void {
  for (let t = 0; t < 20000 && world.phase !== 'won' && world.phase !== 'lost'; t++) {
    step(world, world.phase === 'calm' ? [CALL] : [])
  }
  world.events.length = 0
}

// ---------------------------------------------------------------------------------------------------
// evaluateStars
// ---------------------------------------------------------------------------------------------------

describe('Stars: evaluateStars', () => {
  const NONE = { win: false, crisp: false, dare: false }

  it('no star while the level is not won: in calm, during a wave', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 5 }))
    expect(evaluateStars(world)).toEqual(NONE)
    step(world, [CALL])
    expect(world.phase).toBe('wave')
    expect(evaluateStars(world)).toEqual(NONE)
  })

  it('Win: the level is won', () => {
    const world = createWorld(bed(undefined, { crispBites: 20 }))
    playOut(world)
    expect(world.phase).toBe('won')
    // Three ants got through: won, and nothing more.
    expect(world.bites).toBe(17)
    expect(evaluateStars(world)).toEqual({ win: true, crisp: false, dare: false })
  })

  it('Crisp: won with at least crispBites bites left, and not with one fewer', () => {
    const exactly = createWorld(bed(undefined, { crispBites: 17 }))
    playOut(exactly)
    expect(exactly.bites).toBe(17)
    expect(evaluateStars(exactly)).toEqual({ win: true, crisp: true, dare: false })

    const oneShort = createWorld(bed(undefined, { crispBites: 18 }))
    playOut(oneShort)
    expect(oneShort.bites).toBe(17)
    expect(evaluateStars(oneShort).crisp).toBe(false)

    const untouched = createWorld(bed(undefined, { crispBites: 17 }))
    step(untouched, [place('coilvine', 4, 1)])
    playOut(untouched)
    expect(untouched.bites).toBe(20)
    expect(evaluateStars(untouched).crisp).toBe(true)
  })

  it('a level whose crispBites is above its appleBites is sound and never earns Crisp', () => {
    const level = bed(undefined, { appleBites: 3, crispBites: 17 })
    expect(validateLevel(level)).toEqual([])
    const world = createWorld(level)
    step(world, [place('coilvine', 4, 1)])
    playOut(world)
    // A flawless win: every bite the apple ever had is left, and it is still short of the threshold.
    expect([world.phase, world.bites]).toEqual(['won', 3])
    expect(evaluateStars(world)).toEqual({ win: true, crisp: false, dare: false })
  })

  it('Dare: won with the Dare held', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 1 }, { crispBites: 20 }))
    step(world, [place('bramblet', 4, 2)])
    playOut(world)
    expect(evaluateStars(world)).toEqual({ win: true, crisp: false, dare: true })
  })

  it('Dare: not when it was broken on the way, however the level ended', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 1 }))
    step(world, [place('coilvine', 4, 1), place('bramblet', 4, 2)])
    playOut(world)
    expect([world.phase, world.bites]).toEqual(['won', 20])
    expect(evaluateStars(world)).toEqual({ win: true, crisp: true, dare: false })
  })

  it('a level without a Dare has no third star', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('coilvine', 4, 1)])
    playOut(world)
    expect(evaluateStars(world)).toEqual({ win: true, crisp: true, dare: false })
  })

  it('a lost level earns nothing, though its counters would hold the Dare', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 5 }, { appleBites: 1, crispBites: 1 }))
    playOut(world)
    expect(world.phase).toBe('lost')
    expect(world.stats.peakPlants).toBe(0)
    expect(evaluateStars(world)).toEqual(NONE)
  })

  it('reads the world and changes nothing', () => {
    const world = createWorld(bed({ kind: 'maxDew', amount: 100 }))
    step(world, [place('coilvine', 4, 1), CALL])
    const before = hashWorld(world)
    const text = JSON.stringify(world)
    evaluateStars(world)
    dareStatus(world)
    wouldBreakDare(world, place('lancegrass', 5, 2))
    wouldBreakDare(world, CALL)
    expect(hashWorld(world)).toBe(before)
    expect(JSON.stringify(world)).toBe(text)
  })
})

// ---------------------------------------------------------------------------------------------------
// dareStatus: one describe per row of the table
// ---------------------------------------------------------------------------------------------------

describe('Stars: dareStatus', () => {
  it('is null on a level without a Dare', () => {
    expect(dareStatus(createWorld(bed(undefined)))).toBeNull()
  })

  it('maxPlants: the value is the larger of the peak and what stands; it breaks when the peak passes the count', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 2 }))
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 2 })
    // In calm the value may pass the limit while the Dare is still open: nothing counts until the call.
    step(world, [place('bramblet', 1, 2), place('bramblet', 2, 2), place('bramblet', 3, 2)])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 3, limit: 2 })
    step(world, [sell(3, 2)])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 2, limit: 2 })
    step(world, [CALL])
    expect(world.stats.peakPlants).toBe(2)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 2, limit: 2 })
    // A third plant in the fight is counted at once.
    step(world, [place('bramblet', 5, 2)])
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 3, limit: 2 })
    // Selling down afterwards mends nothing: the peak stays.
    toCalm(world)
    step(world, [sell(1, 2), sell(2, 2)])
    expect(world.plants).toHaveLength(1)
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 3, limit: 2 })
    playOut(world)
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 3, limit: 2 })
  })

  it('maxPlants: held to the end it is earned', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 2 }))
    step(world, [place('bramblet', 1, 2), place('bramblet', 2, 2)])
    playOut(world)
    expect(dareStatus(world)).toEqual({ state: 'earned', value: 2, limit: 2 })
  })

  it('maxPlants with attackersOnly: walls are free, and it reads the peak of attackers', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 1, attackersOnly: true }))
    step(world, [place('bramblet', 1, 2), place('bramblet', 2, 2), place('bramblet', 3, 2)])
    step(world, [place('coilvine', 6, 2), CALL])
    expect(world.stats).toMatchObject({ peakPlants: 4, peakAttackers: 1 })
    expect(dareStatus(world)).toEqual({ state: 'open', value: 1, limit: 1 })
    toCalm(world)
    // A wall grown in calm: a second attacker stands, and it counts at the call.
    step(world, [grow(1, 2, 'lancegrass')])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 2, limit: 1 })
    step(world, [CALL])
    expect(world.stats.peakAttackers).toBe(2)
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 2, limit: 1 })
  })

  it('maxBonuses without a bonus: every drop counts', () => {
    const world = createWorld(bed({ kind: 'maxBonuses', count: 1 }, { waves: [wave('3S@1')] }))
    step(world, [CALL])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 1 })
    step(world, [drop('spray')])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 1, limit: 1 })
    run(world, COOLDOWN)
    step(world, [drop('fire')])
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 2, limit: 1 })
  })

  it.each([
    ['listed first', ['fire', 'spray']],
    ['listed second', ['spray', 'fire']],
  ] as const)('maxBonuses naming a bonus %s in the tray: only its drops count', (_name, tray) => {
    const bonuses = tray.map((id) => ({ id, charges: 2 }))
    const dare: Dare = { kind: 'maxBonuses', count: 0, bonus: 'fire' }
    const world = createWorld(bed(dare, { waves: [wave('3S@1')], bonuses }))
    step(world, [CALL])
    step(world, [drop('spray')])
    expect(world.stats.bonusesUsed).toBe(1)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 0 })
    run(world, COOLDOWN)
    step(world, [drop('fire')])
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 1, limit: 0 })
  })

  it('neverSell: the value is the plants uprooted, the limit 0', () => {
    const world = createWorld(bed({ kind: 'neverSell' }))
    // Placed and sold in one calm: the free undo, no uprooting.
    step(world, [place('bramblet', 1, 2)])
    step(world, [sell(1, 2)])
    expect(world.stats.plantsSold).toBe(1)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 0 })
    step(world, [place('bramblet', 2, 2), CALL])
    toCalm(world)
    // A grow taken back from an older plant: the plant stays, no uprooting.
    step(world, [grow(2, 2, 'lancegrass')])
    const undone = run(world, 1, [sell(2, 2)])
    expect(only(undone, 'reverted')).toHaveLength(1)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 0 })
    // The same press again sells the plant that stood through a call.
    const sold = run(world, 1, [sell(2, 2)])
    expect(only(sold, 'sold')).toHaveLength(1)
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 1, limit: 0 })
  })

  it('maxDew: the value is what is committed plus what this calm has spent; it breaks on the committed', () => {
    const world = createWorld(bed({ kind: 'maxDew', amount: 100 }))
    step(world, [place('lancegrass', 1, 2), place('coilvine', 2, 2)])
    // 135 spent, none of it committed: the value passes the limit and the Dare is still open.
    expect(world.stats.dewCommitted).toBe(0)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 135, limit: 100 })
    step(world, [sell(2, 2)])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 60, limit: 100 })
    step(world, [CALL])
    expect(world.stats.dewCommitted).toBe(60)
    expect(dareStatus(world)).toEqual({ state: 'open', value: 60, limit: 100 })
    step(world, [place('bramblet', 3, 2)])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 70, limit: 100 })
    step(world, [place('lancegrass', 5, 2)])
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 130, limit: 100 })
    // A later sale returns dew and lowers nothing.
    toCalm(world)
    step(world, [sell(5, 2)])
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 130, limit: 100 })
  })

  it('maxDew: exactly the amount is held', () => {
    const world = createWorld(bed({ kind: 'maxDew', amount: 70 }))
    step(world, [place('lancegrass', 1, 2), place('bramblet', 2, 2)])
    playOut(world)
    expect(dareStatus(world)).toEqual({ state: 'earned', value: 70, limit: 70 })
  })

  describe('minRushes', () => {
    const dare = (count: number): Dare => ({ kind: 'minRushes', count })

    it('the value is the rushes made; a missed window does not break it while enough waves remain', () => {
      const world = createWorld(bed(dare(2), { waves: ants(4) }))
      expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 2 })
      // Wave 0 fought alone. The calm before wave 1 uses one window up: two rushes are still possible.
      step(world, [CALL])
      toCalm(world)
      expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 2 })
    })

    it('it breaks at the moment a calm begins with too few waves left', () => {
      const world = createWorld(bed(dare(2), { waves: ants(4) }))
      step(world, [CALL])
      toCalm(world)
      step(world, [CALL])
      // Still fighting wave 1: both waves that remain could be rushed.
      expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 2 })
      toCalm(world)
      expect(world.wave).toBe(2)
      // The call of wave 2 takes the last window but one: one rush left, two needed.
      expect(dareStatus(world)).toEqual({ state: 'broken', value: 0, limit: 2 })
    })

    it('during a wave every wave not yet started can still be rushed', () => {
      const world = createWorld(bed(dare(3), { waves: ants(4) }))
      step(world, [CALL])
      expect(world.phase).toBe('wave')
      expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 3 })
      // "Rush every wave": the first calm that begins breaks it.
      toCalm(world)
      expect(dareStatus(world)).toEqual({ state: 'broken', value: 0, limit: 3 })
    })

    it('rushes made count, and enough of them earn it', () => {
      const world = createWorld(bed(dare(2), { waves: ants(4) }))
      step(world, [CALL])
      step(world, [CALL])
      expect(dareStatus(world)).toEqual({ state: 'open', value: 1, limit: 2 })
      toCalm(world)
      // One rush made, one window left: still open.
      expect(world.wave).toBe(2)
      expect(dareStatus(world)).toEqual({ state: 'open', value: 1, limit: 2 })
      step(world, [CALL])
      step(world, [CALL])
      expect(dareStatus(world)).toEqual({ state: 'open', value: 2, limit: 2 })
      toEnd(world)
      expect(dareStatus(world)).toEqual({ state: 'earned', value: 2, limit: 2 })
      expect(evaluateStars(world).dare).toBe(true)
    })

    it('one rush short at the end is broken, not earned', () => {
      const world = createWorld(bed(dare(2), { waves: ants(3) }))
      step(world, [CALL])
      toCalm(world)
      step(world, [CALL])
      step(world, [CALL])
      toEnd(world)
      expect(world.phase).toBe('won')
      expect(dareStatus(world)).toEqual({ state: 'broken', value: 1, limit: 2 })
      expect(evaluateStars(world)).toMatchObject({ win: true, dare: false })
    })
  })

  it('the state is broken once the level is lost, whatever the row says', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 5 }, { appleBites: 1 }))
    playOut(world)
    expect(world.phase).toBe('lost')
    expect(dareStatus(world)).toEqual({ state: 'broken', value: 0, limit: 5 })
  })
})

// ---------------------------------------------------------------------------------------------------
// wouldBreakDare: one describe per row of the table
// ---------------------------------------------------------------------------------------------------

/** A world in the fight of its first wave, with `plants` put in during the calm before. */
function fighting(dare: Dare, plants: Command[] = [], over: Partial<LevelDef> = {}): World {
  const world = createWorld(bed(dare, over))
  step(world, [...plants, CALL])
  expect(world.phase).toBe('wave')
  expect(world.plants).toHaveLength(plants.length)
  return world
}

const OTHER_DARES: Dare[] = [
  { kind: 'maxBonuses', count: 0 },
  { kind: 'neverSell' },
  { kind: 'minRushes', count: 2 },
]

describe('Stars: wouldBreakDare, place', () => {
  const TWO: Dare = { kind: 'maxPlants', count: 2 }

  it('maxPlants: during a wave, when one more plant would pass the count', () => {
    const world = fighting(TWO, [place('bramblet', 1, 2)])
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(false)
    step(world, [place('bramblet', 5, 2)])
    expect(wouldBreakDare(world, place('bramblet', 6, 2))).toBe(true)
    expect(wouldBreakDare(world, place('coilvine', 6, 2))).toBe(true)
  })

  it('never in calm: nothing is committed until the call', () => {
    const world = createWorld(bed(TWO))
    step(world, [place('bramblet', 1, 2), place('bramblet', 2, 2)])
    expect(wouldBreakDare(world, place('bramblet', 3, 2))).toBe(false)
    const dew = createWorld(bed({ kind: 'maxDew', amount: 0 }))
    expect(wouldBreakDare(dew, place('coilvine', 3, 2))).toBe(false)
  })

  it('the cell is not looked at and the command need not be acceptable', () => {
    const world = fighting(TWO, [place('bramblet', 1, 2), place('bramblet', 2, 2)])
    // A tray slot has no cell: the shell passes -1, -1.
    expect(checkPlace(world, 'bramblet', -1, -1).reason).toBe('bounds')
    expect(wouldBreakDare(world, place('bramblet', -1, -1))).toBe(true)
    expect(checkPlace(world, 'bramblet', 1, 2).reason).toBe('occupied')
    expect(wouldBreakDare(world, place('bramblet', 1, 2))).toBe(true)
    expect(wouldBreakDare(world, place('bramblet', NaN, 0.5))).toBe(true)
    // Not a matter of dew either: whether the slot can be used is the slot's own state.
    world.dew = 0
    expect(checkPlace(world, 'bramblet', 5, 2).reason).toBe('dew')
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(true)
  })

  it('a plant the tray does not hold breaks nothing', () => {
    const world = fighting(TWO, [place('bramblet', 1, 2), place('bramblet', 2, 2)], {
      plants: ['bramblet', 'lancegrass'],
    })
    expect(wouldBreakDare(world, place('lancegrass', 5, 2))).toBe(true)
    expect(wouldBreakDare(world, place('coilvine', 5, 2))).toBe(false)
    expect(wouldBreakDare(world, place('nope' as PlantId, 5, 2))).toBe(false)
  })

  it('maxPlants with attackersOnly: an attacker when one more would pass the count; a wall never', () => {
    const dare: Dare = { kind: 'maxPlants', count: 1, attackersOnly: true }
    const none = fighting(dare, [place('bramblet', 1, 2)])
    expect(wouldBreakDare(none, place('lancegrass', 5, 2))).toBe(false)
    const one = fighting(dare, [place('coilvine', 1, 2), place('bramblet', 2, 2)])
    expect(wouldBreakDare(one, place('lancegrass', 5, 2))).toBe(true)
    expect(wouldBreakDare(one, place('gumweed', 5, 2))).toBe(true)
    expect(wouldBreakDare(one, place('bramblet', 5, 2))).toBe(false)
  })

  it('maxDew: when the committed dew plus the price of its first tier would pass the amount', () => {
    const world = fighting({ kind: 'maxDew', amount: 100 }, [place('lancegrass', 1, 2)])
    expect(world.stats.dewCommitted).toBe(60)
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(false)
    expect(wouldBreakDare(world, place('gumweed', 5, 2))).toBe(true)
    // 60 + 60 is exactly the amount: held.
    const exact = fighting({ kind: 'maxDew', amount: 120 }, [place('lancegrass', 1, 2)])
    expect(wouldBreakDare(exact, place('lancegrass', 5, 2))).toBe(false)
    expect(wouldBreakDare(exact, place('coilvine', 5, 2))).toBe(true)
  })

  it.each(OTHER_DARES)('breaks no $kind Dare', (dare) => {
    const world = fighting(dare, [place('bramblet', 1, 2)], { waves: ants(4) })
    expect(dareStatus(world)!.state).toBe('open')
    expect(wouldBreakDare(world, place('coilvine', 5, 2))).toBe(false)
  })
})

describe('Stars: wouldBreakDare, bonus', () => {
  it('maxBonuses naming no bonus: when one more drop of any kind would pass the count', () => {
    const world = fighting({ kind: 'maxBonuses', count: 1 }, [], { waves: [wave('3S@1')] })
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
    expect(wouldBreakDare(world, drop('fire'))).toBe(false)
    step(world, [drop('spray')])
    expect(wouldBreakDare(world, drop('spray'))).toBe(true)
    expect(wouldBreakDare(world, drop('fire'))).toBe(true)
  })

  it.each([
    ['listed first', ['fire', 'spray']],
    ['listed second', ['spray', 'fire']],
  ] as const)('maxBonuses naming a bonus %s: its own drops only', (_name, tray) => {
    const bonuses = tray.map((id) => ({ id, charges: 2 }))
    const dare: Dare = { kind: 'maxBonuses', count: 1, bonus: 'fire' }
    const world = fighting(dare, [], { waves: [wave('3S@1')], bonuses })
    step(world, [drop('spray')])
    run(world, COOLDOWN)
    step(world, [drop('spray')])
    run(world, COOLDOWN)
    // Two sprays dropped: the Dare about fire has not moved.
    expect(wouldBreakDare(world, drop('fire'))).toBe(false)
    step(world, [drop('fire')])
    expect(wouldBreakDare(world, drop('fire'))).toBe(true)
    // A drop of the other bonus never touches it.
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
  })

  it('the cell, the phase, the charges and the cooldown play no part', () => {
    const calm = createWorld(bed({ kind: 'maxBonuses', count: 0 }))
    expect(checkBonus(calm, 'spray', -1, -1).reason).toBe('bounds')
    expect(wouldBreakDare(calm, drop('spray', -1, -1))).toBe(true)
    expect(checkBonus(calm, 'spray', 1, 0).reason).toBe('calm')
    expect(wouldBreakDare(calm, drop('spray'))).toBe(true)

    const world = fighting({ kind: 'maxBonuses', count: 1 }, [], { waves: [wave('3S@1')] })
    step(world, [drop('fire')])
    expect(checkBonus(world, 'fire', 1, 0).reason).toBe('charges')
    expect(wouldBreakDare(world, drop('fire'))).toBe(true)
    expect(checkBonus(world, 'spray', 1, 0).reason).toBe('cooldown')
    expect(wouldBreakDare(world, drop('spray'))).toBe(true)
  })

  it('a bonus the tray does not hold breaks nothing', () => {
    const world = createWorld(
      bed({ kind: 'maxBonuses', count: 0 }, { bonuses: [{ id: 'spray', charges: 1 }] }),
    )
    expect(wouldBreakDare(world, drop('spray'))).toBe(true)
    expect(wouldBreakDare(world, drop('fire'))).toBe(false)
    expect(wouldBreakDare(world, drop('nope' as BonusId))).toBe(false)
  })

  it.each<Dare>([
    { kind: 'maxPlants', count: 0 },
    { kind: 'maxDew', amount: 0 },
    { kind: 'neverSell' },
    { kind: 'minRushes', count: 2 },
  ])('breaks no $kind Dare', (dare) => {
    const world = createWorld(bed(dare, { waves: ants(4) }))
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
    step(world, [CALL])
    expect(dareStatus(world)!.state).toBe('open')
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
  })
})

describe('Stars: wouldBreakDare, grow', () => {
  const ONE: Dare = { kind: 'maxPlants', count: 1, attackersOnly: true }
  const garden = [place('coilvine', 1, 2), place('bramblet', 2, 2)]

  it('maxPlants with attackersOnly: during a wave, when one more attacker would pass the count', () => {
    const world = fighting(ONE, garden)
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(true)
    const room = fighting({ ...ONE, count: 2 }, garden)
    expect(wouldBreakDare(room, grow(2, 2, 'lancegrass'))).toBe(false)
  })

  it('only this very command, and only if it is acceptable now', () => {
    const world = fighting(ONE, garden)
    expect(checkGrow(world, 1, 2, 'lancegrass').reason).toBe('notWall')
    expect(wouldBreakDare(world, grow(1, 2, 'lancegrass'))).toBe(false)
    expect(checkGrow(world, 5, 2, 'lancegrass').reason).toBe('empty')
    expect(wouldBreakDare(world, grow(5, 2, 'lancegrass'))).toBe(false)
    expect(wouldBreakDare(world, grow(-1, -1, 'lancegrass'))).toBe(false)
    expect(wouldBreakDare(world, grow(2, 2, 'bramblet'))).toBe(false)
    world.dew = 0
    expect(checkGrow(world, 2, 2, 'lancegrass').reason).toBe('dew')
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(false)
  })

  it('never in calm', () => {
    const world = createWorld(bed(ONE))
    step(world, garden)
    expect(checkGrow(world, 2, 2, 'lancegrass').ok).toBe(true)
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(false)
  })

  it('a grow adds no plant: plain maxPlants is never broken by one', () => {
    const world = fighting({ kind: 'maxPlants', count: 2 }, garden)
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(false)
  })

  it('maxDew: when the committed dew plus the price of the grow would pass the amount', () => {
    // 85 committed; into Gumweed costs 40 more, into Lancegrass 50.
    const world = fighting({ kind: 'maxDew', amount: 125 }, garden)
    expect(world.stats.dewCommitted).toBe(85)
    expect(wouldBreakDare(world, grow(2, 2, 'gumweed'))).toBe(false)
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(true)
  })

  it.each(OTHER_DARES)('breaks no $kind Dare', (dare) => {
    const world = fighting(dare, garden, { waves: ants(4) })
    expect(wouldBreakDare(world, grow(2, 2, 'lancegrass'))).toBe(false)
  })
})

describe('Stars: wouldBreakDare, upgrade', () => {
  const lance = [place('lancegrass', 1, 2), place('bramblet', 2, 2)]

  it('maxDew: during a wave, when the committed dew plus the price of the tier would pass the amount', () => {
    // 70 committed, the second tier of a Lancegrass costs 40.
    const held = fighting({ kind: 'maxDew', amount: 110 }, lance)
    expect(checkUpgrade(held, 1, 2)).toMatchObject({ ok: true, cost: 40 })
    expect(wouldBreakDare(held, upgrade(1, 2))).toBe(false)
    const broken = fighting({ kind: 'maxDew', amount: 109 }, lance)
    expect(wouldBreakDare(broken, upgrade(1, 2))).toBe(true)
  })

  it('only if it is acceptable now, and never in calm', () => {
    const world = fighting({ kind: 'maxDew', amount: 70 }, lance)
    expect(checkUpgrade(world, 2, 2).reason).toBe('top')
    expect(wouldBreakDare(world, upgrade(2, 2))).toBe(false)
    expect(wouldBreakDare(world, upgrade(5, 2))).toBe(false)
    expect(wouldBreakDare(world, upgrade(1, 2))).toBe(true)
    const capped = fighting({ kind: 'maxDew', amount: 70 }, lance, { maxTier: 1 })
    expect(checkUpgrade(capped, 1, 2).reason).toBe('cap')
    expect(wouldBreakDare(capped, upgrade(1, 2))).toBe(false)

    const calm = createWorld(bed({ kind: 'maxDew', amount: 70 }))
    step(calm, lance)
    expect(checkUpgrade(calm, 1, 2).ok).toBe(true)
    expect(wouldBreakDare(calm, upgrade(1, 2))).toBe(false)
  })

  it.each<Dare>([
    { kind: 'maxPlants', count: 2 },
    { kind: 'maxPlants', count: 1, attackersOnly: true },
    ...OTHER_DARES,
  ])('breaks no $kind Dare', (dare) => {
    const world = fighting(dare, lance, { waves: ants(4) })
    expect(dareStatus(world)!.state).toBe('open')
    expect(checkUpgrade(world, 1, 2).ok).toBe(true)
    expect(wouldBreakDare(world, upgrade(1, 2))).toBe(false)
  })
})

describe('Stars: wouldBreakDare, sell', () => {
  const NEVER: Dare = { kind: 'neverSell' }

  it('neverSell: the sale of a plant that stood through a call', () => {
    const world = createWorld(bed(NEVER))
    step(world, [place('bramblet', 1, 2), CALL])
    toCalm(world)
    expect(checkSell(world, 1, 2)).toMatchObject({ ok: true, undo: false })
    expect(wouldBreakDare(world, sell(1, 2))).toBe(true)
  })

  it('not the sale of a plant placed in this calm', () => {
    const world = createWorld(bed(NEVER))
    step(world, [place('bramblet', 1, 2)])
    expect(wouldBreakDare(world, sell(1, 2))).toBe(false)
  })

  it('not an undo: the plant stays', () => {
    const world = createWorld(bed(NEVER))
    step(world, [place('bramblet', 1, 2), CALL])
    toCalm(world)
    step(world, [grow(1, 2, 'lancegrass')])
    expect(checkSell(world, 1, 2)).toMatchObject({ ok: true, undo: true })
    expect(wouldBreakDare(world, sell(1, 2))).toBe(false)
    // Taken back, the next press is the sale, and that one breaks it.
    step(world, [sell(1, 2)])
    expect(wouldBreakDare(world, sell(1, 2))).toBe(true)
  })

  it('only if it is acceptable now', () => {
    const world = fighting(NEVER, [place('bramblet', 1, 2)])
    expect(checkSell(world, 1, 2).reason).toBe('wave')
    expect(wouldBreakDare(world, sell(1, 2))).toBe(false)
    toCalm(world)
    expect(wouldBreakDare(world, sell(5, 2))).toBe(false)
    expect(wouldBreakDare(world, sell(-1, -1))).toBe(false)
  })

  it.each<Dare>([
    { kind: 'maxPlants', count: 5 },
    { kind: 'maxDew', amount: 500 },
    { kind: 'maxBonuses', count: 0 },
    { kind: 'minRushes', count: 1 },
  ])('breaks no $kind Dare', (dare) => {
    const world = createWorld(bed(dare, { waves: ants(4) }))
    step(world, [place('bramblet', 1, 2), CALL])
    toCalm(world)
    expect(dareStatus(world)!.state).toBe('open')
    expect(wouldBreakDare(world, sell(1, 2))).toBe(false)
  })
})

describe('Stars: wouldBreakDare, call', () => {
  const walls = [place('bramblet', 1, 2), place('bramblet', 2, 2), place('bramblet', 3, 2)]

  it('maxPlants: from calm, when more plants stand than the count', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 2 }))
    step(world, walls)
    expect(wouldBreakDare(world, CALL)).toBe(true)
    step(world, [sell(3, 2)])
    expect(wouldBreakDare(world, CALL)).toBe(false)
  })

  it('maxPlants with attackersOnly: when more attackers stand than the count', () => {
    const world = createWorld(bed({ kind: 'maxPlants', count: 1, attackersOnly: true }))
    step(world, [...walls, place('coilvine', 5, 2)])
    expect(wouldBreakDare(world, CALL)).toBe(false)
    step(world, [grow(1, 2, 'gumweed')])
    expect(wouldBreakDare(world, CALL)).toBe(true)
  })

  it('maxDew: when the committed dew plus what this calm has spent would pass the amount', () => {
    const world = createWorld(bed({ kind: 'maxDew', amount: 100 }))
    step(world, [place('lancegrass', 1, 2), CALL])
    toCalm(world)
    step(world, [place('bramblet', 2, 2), place('bramblet', 3, 2), place('bramblet', 5, 2)])
    step(world, [place('bramblet', 6, 2)])
    // 60 committed and 40 spent now: exactly the amount.
    expect(wouldBreakDare(world, CALL)).toBe(false)
    step(world, [upgrade(1, 2)])
    expect(wouldBreakDare(world, CALL)).toBe(true)
  })

  it('a rush breaks nothing', () => {
    for (const dare of [
      { kind: 'maxPlants', count: 3 },
      { kind: 'maxDew', amount: 30 },
      { kind: 'minRushes', count: 1 },
      { kind: 'neverSell' },
    ] as Dare[]) {
      const world = fighting(dare, walls)
      expect(checkCall(world)).toMatchObject({ ok: true, rush: true })
      expect(dareStatus(world)!.state).toBe('open')
      expect(wouldBreakDare(world, CALL)).toBe(false)
    }
  })

  it('no call breaks minRushes: a calm does', () => {
    // "Rush every wave" of four. The call from the first calm is no rush, and it breaks nothing.
    const world = createWorld(bed({ kind: 'minRushes', count: 3 }, { waves: ants(4) }))
    expect(wouldBreakDare(world, CALL)).toBe(false)
    step(world, [CALL])
    expect(dareStatus(world)!.state).toBe('open')
    toCalm(world)
    expect(dareStatus(world)!.state).toBe('broken')
  })

  it.each<Dare>([{ kind: 'maxBonuses', count: 0 }, { kind: 'neverSell' }])('breaks no $kind Dare', (dare) => {
    const world = createWorld(bed(dare))
    step(world, walls)
    expect(wouldBreakDare(world, CALL)).toBe(false)
  })
})

describe('Stars: wouldBreakDare, only an open Dare can be broken', () => {
  it('false on a level without a Dare', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), CALL])
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(false)
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
  })

  it('false once the Dare is broken', () => {
    const world = fighting({ kind: 'maxPlants', count: 1 }, [place('bramblet', 1, 2)])
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(true)
    step(world, [place('bramblet', 5, 2)])
    expect(dareStatus(world)!.state).toBe('broken')
    expect(wouldBreakDare(world, place('bramblet', 6, 2))).toBe(false)
  })

  it('false once the level is over', () => {
    const world = createWorld(bed({ kind: 'maxBonuses', count: 0 }))
    expect(wouldBreakDare(world, drop('spray'))).toBe(true)
    playOut(world)
    expect(dareStatus(world)!.state).toBe('earned')
    expect(wouldBreakDare(world, drop('spray'))).toBe(false)
    expect(wouldBreakDare(world, place('bramblet', 5, 2))).toBe(false)
    expect(wouldBreakDare(world, CALL)).toBe(false)
  })

  it('an unknown command breaks nothing', () => {
    const world = fighting({ kind: 'maxPlants', count: 0 }, [])
    expect(wouldBreakDare(world, { type: 'dance' } as unknown as Command)).toBe(false)
  })
})

describe('Stars: what wouldBreakDare promises is what step does', () => {
  const DARES: Dare[] = [
    { kind: 'maxPlants', count: 3 },
    { kind: 'maxPlants', count: 2, attackersOnly: true },
    { kind: 'maxBonuses', count: 1 },
    { kind: 'maxBonuses', count: 0, bonus: 'fire' },
    { kind: 'neverSell' },
    { kind: 'maxDew', amount: 150 },
    { kind: 'minRushes', count: 2 },
  ]

  /** Would step() accept this command now? */
  function accepted(world: World, c: Command): boolean {
    if (c.type === 'place') return checkPlace(world, c.plant, c.x, c.y).ok
    if (c.type === 'grow') return checkGrow(world, c.x, c.y, c.into).ok
    if (c.type === 'upgrade') return checkUpgrade(world, c.x, c.y).ok
    if (c.type === 'sell') return checkSell(world, c.x, c.y).ok
    if (c.type === 'bonus') return checkBonus(world, c.bonus, c.x, c.y).ok
    return checkCall(world).ok
  }

  it.each(DARES)('$kind: an accepted command breaks the Dare exactly when the mark said so', (dare) => {
    // A small bed and many short waves: plenty of calms, calls, rushes, sales and undos.
    const level = drawLevel(['E....A', '......', '......'], { waves: ants(12), startDew: 400, dare })
    const script = createRng(77)
    let world = createWorld(level, 1)
    let judged = 0
    let breaks = 0
    for (let t = 0; t < 30000; t++) {
      const command = randomCommands(script, world)[0]
      if (command !== undefined && dareStatus(world)!.state === 'open' && accepted(world, command)) {
        const promised = wouldBreakDare(world, command)
        const acted = cloneWorld(world)
        step(acted, [command])
        // The battle tick of the step may break a Dare by itself: the level is lost, or a calm begins
        // with too few waves left (also in the very step of a call, when the wave falls at the burrow).
        // That is the tick's doing, not the command's.
        const byTheTick = acted.phase === 'lost' || (acted.phase === 'calm' && acted.wave !== world.wave)
        if (!byTheTick) {
          const broke = dareStatus(acted)!.state === 'broken'
          if (broke !== promised) {
            throw new Error(
              `tick ${world.tick}: ${JSON.stringify(command)} promised ${promised}, broke ${broke}`,
            )
          }
          judged += 1
          if (broke) breaks += 1
        }
      }
      step(world, command === undefined ? [] : [command])
      world.events.length = 0
      // A broken Dare has nothing more to tell: start over, on another seed.
      const state = dareStatus(world)!.state
      if (state !== 'open') world = createWorld(level, t)
    }
    expect(judged).toBeGreaterThan(200)
    // minRushes is broken by a calm, never by a command; every other kind was broken by one, often.
    if (dare.kind === 'minRushes') expect(breaks).toBe(0)
    else expect(breaks).toBeGreaterThan(5)
  })
})

// ---------------------------------------------------------------------------------------------------
// The counters the Dares read: rows 98 to 102
// ---------------------------------------------------------------------------------------------------

describe('Dares and the stats they read', () => {
  it('row 98: a grow adds no plant, and adds an attacker at the next call', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), place('coilvine', 2, 2), CALL])
    expect(world.stats).toMatchObject({ peakPlants: 2, peakAttackers: 1 })
    toCalm(world)
    step(world, [grow(1, 2, 'lancegrass')])
    // In calm nothing is counted yet.
    expect(world.stats).toMatchObject({ peakPlants: 2, peakAttackers: 1 })
    step(world, [CALL])
    expect(world.stats).toMatchObject({ peakPlants: 2, peakAttackers: 2 })
  })

  it('row 98: a grow during a wave adds the attacker at once', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), place('coilvine', 2, 2), CALL])
    step(world, [grow(1, 2, 'gumweed')])
    expect(world.stats).toMatchObject({ peakPlants: 2, peakAttackers: 2 })
  })

  it('a plant put in during a wave is counted at once: a wall as a plant, an attacker as both', () => {
    const world = createWorld(bed(undefined))
    step(world, [CALL])
    expect(world.stats).toMatchObject({ peakPlants: 0, peakAttackers: 0 })
    step(world, [place('bramblet', 1, 2)])
    expect(world.stats).toMatchObject({ peakPlants: 1, peakAttackers: 0 })
    step(world, [place('lancegrass', 2, 2)])
    expect(world.stats).toMatchObject({ peakPlants: 2, peakAttackers: 1 })
  })

  it('the peaks are peaks: selling down in a later calm lowers neither', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), place('coilvine', 2, 2), place('lancegrass', 3, 2), CALL])
    toCalm(world)
    step(world, [sell(1, 2), sell(2, 2), CALL])
    expect(world.plants).toHaveLength(1)
    expect(world.stats).toMatchObject({ peakPlants: 3, peakAttackers: 2 })
  })

  it('row 99: dew is committed at the call, by what this calm still holds spent', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('lancegrass', 1, 2), place('coilvine', 2, 2)])
    expect(world.stats.dewCommitted).toBe(0)
    // Taken back in the same calm: never committed.
    step(world, [sell(2, 2)])
    step(world, [upgrade(1, 2), CALL])
    expect(world.stats.dewCommitted).toBe(60 + 40)
  })

  it('row 99: dew spent during a wave is committed at once: a plant, a grow, an upgrade', () => {
    const world = createWorld(bed(undefined))
    step(world, [CALL])
    step(world, [place('bramblet', 1, 2)])
    expect(world.stats.dewCommitted).toBe(10)
    step(world, [grow(1, 2, 'lancegrass')])
    expect(world.stats.dewCommitted).toBe(60)
    step(world, [upgrade(1, 2)])
    expect(world.stats.dewCommitted).toBe(100)
    // Committed for good: nothing of it is this calm's spending when the calm comes.
    toCalm(world)
    expect(world.plants[0]).toMatchObject({ spentNow: 0, spentBefore: 100 })
  })

  it('row 99: it is never lowered: not by a sale in a later calm, not by an undo', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('lancegrass', 1, 2), place('bramblet', 2, 2), CALL])
    expect(world.stats.dewCommitted).toBe(70)
    toCalm(world)
    step(world, [sell(1, 2)])
    expect(world.stats.dewCommitted).toBe(70)
    step(world, [grow(2, 2, 'coilvine')])
    step(world, [sell(2, 2)])
    expect(world.plants[0]).toMatchObject({ kind: 'bramblet', spentNow: 0 })
    step(world, [CALL])
    // The grow was taken back before the call: nothing new was committed.
    expect(world.stats.dewCommitted).toBe(70)
  })

  it('row 100: a refused command changes no stat', () => {
    const world = createWorld(bed({ kind: 'maxBonuses', count: 1 }, { startDew: 100, waves: [wave('3S@1')] }))
    step(world, [place('lancegrass', 1, 2), place('bramblet', 2, 2), CALL])
    step(world, [drop('spray')])
    expect(world.dew).toBe(30)
    const refused: Command[] = [
      place('coilvine', 5, 2), // dew
      place('bramblet', 1, 2), // occupied
      grow(1, 2, 'coilvine'), // notWall
      grow(2, 2, 'coilvine'), // dew
      upgrade(2, 2), // top
      upgrade(1, 2), // dew
      sell(1, 2), // wave
      drop('fire'), // cooldown
      drop('spray', 99, 99), // bounds
      CALL, // fighting: no wave is left to rush
    ]
    // The battle tick of the step moves hp and so the damage totals: the same step without the
    // commands says what the tick alone does.
    const quiet = cloneWorld(world)
    step(quiet)
    world.events.length = 0
    step(world, refused)
    expect(only(world.events, 'rejected').map((e) => `${e.command}:${e.reason}`)).toEqual([
      'place:dew',
      'place:occupied',
      'grow:notWall',
      'grow:dew',
      'upgrade:top',
      'upgrade:dew',
      'sell:wave',
      'bonus:cooldown',
      'bonus:bounds',
      'call:fighting',
    ])
    expect(world.stats).toEqual(quiet.stats)
    expect(hashWorld(world)).toBe(hashWorld(quiet))
    expect(dareStatus(world)).toEqual(dareStatus(quiet))
  })

  it('row 101: neither undo is an uprooting, commits dew or moves a peak', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), place('lancegrass', 2, 2), CALL])
    toCalm(world)
    const before = { ...world.stats }
    // The free undo: a plant placed and sold in this calm.
    step(world, [place('coilvine', 3, 2)])
    step(world, [sell(3, 2)])
    // The undo of this calm's spending: a grow and an upgrade taken back, the plants stay.
    step(world, [grow(1, 2, 'coilvine'), upgrade(2, 2)])
    const events = run(world, 1, [sell(1, 2), sell(2, 2)])
    expect(only(events, 'reverted')).toHaveLength(2)
    expect(world.plants.map((plant) => [plant.kind, plant.tier])).toEqual([
      ['bramblet', 1],
      ['lancegrass', 1],
    ])
    expect(world.stats).toMatchObject({
      plantsUprooted: 0,
      dewCommitted: before.dewCommitted,
      peakPlants: before.peakPlants,
      peakAttackers: before.peakAttackers,
      dewSpent: before.dewSpent,
    })
    // And at the call nothing of it is counted: what was undone never stood through a fight.
    step(world, [CALL])
    expect(world.stats).toMatchObject({
      plantsUprooted: 0,
      dewCommitted: 70,
      peakPlants: 2,
      peakAttackers: 1,
    })
  })

  it('row 101: only the sale of a plant that stood through a call is an uprooting', () => {
    const world = createWorld(bed(undefined))
    step(world, [place('bramblet', 1, 2), CALL])
    toCalm(world)
    step(world, [sell(1, 2)])
    expect(world.stats).toMatchObject({ plantsSold: 1, plantsUprooted: 1 })
  })

  it('row 102: a rush is counted when the call is carried out, and a refused one is not', () => {
    const world = createWorld(bed(undefined, { waves: [wave('2A@1'), wave('1A'), wave('1A')] }))
    step(world, [CALL])
    // Still spawning: the rush is refused.
    const refused = run(world, 1, [CALL])
    expect(only(refused, 'rejected')).toMatchObject([{ reason: 'fighting' }])
    expect(world.stats.rushes).toBe(0)
    runUntil(world, (w) => w.spawningDone)
    step(world, [CALL])
    expect(world.stats.rushes).toBe(1)
  })

  it('row 102: the Dare breaks only when too few waves remain to reach the count', () => {
    const world = createWorld(bed({ kind: 'minRushes', count: 1 }, { waves: ants(3) }))
    // Two calms pass without a rush. The first leaves a window; the second leaves none.
    step(world, [CALL])
    toCalm(world)
    expect(dareStatus(world)!.state).toBe('open')
    step(world, [CALL])
    toCalm(world)
    expect(world.wave).toBe(2)
    expect(dareStatus(world)!.state).toBe('broken')
  })
})
