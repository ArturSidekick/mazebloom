/**
 * The undo: a `sell` on a plant that stood before this calm and was grown or upgraded in it takes that
 * spending back and leaves the plant standing. Rows 53 and 131 to 135 of the interaction table.
 *
 * Numbers are those of TEST_DEFS (fixtures.ts): bramblet 10; lancegrass 60, then 40 and 60; coilvine 75,
 * then 45 and 115; gumweed 50, then 30 and 50. A sale returns 75% of earlier spending, rounded down.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { checkSell, coverageOf, step } from './index.ts'
import { createRng, nextInt } from './rng.ts'
import { createWorld, drawLevel, only, runUntil } from './testkit.ts'
import type { Command, LevelDef, PlantId, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const grow = (x: number, y: number, into: PlantId): Command => ({ type: 'grow', x, y, into })
const upgrade = (x: number, y: number): Command => ({ type: 'upgrade', x, y })
const sell = (x: number, y: number): Command => ({ type: 'sell', x, y })
const calm = (w: World) => w.phase === 'calm'

/** A straight walk along row 1 with row 0 to build on, and four waves of one ant: three calms to work in. */
const lane = (over: Partial<LevelDef> = {}) =>
  drawLevel(['.........', 'E.......A'], { waves: [wave('1A'), wave('1A'), wave('1A'), wave('1A')], ...over })

/** Calls the wave, with `commands` sent ahead of the call, and steps to the next calm. */
function fight(world: World, commands: Command[] = []): void {
  step(world, [...commands, CALL])
  runUntil(world, calm)
  world.events.length = 0
}

/** What the plant remembers, for the tables below. */
const memory = (world: World) =>
  world.plants.map((p) => [p.kind, p.tier, p.spentNow, p.spentBefore, p.kindBefore, p.tierBefore])

describe('Undo: what a plant remembers (kindBefore, tierBefore)', () => {
  it('a placement sets them; a grow or an upgrade in calm leaves them; the call moves them along', () => {
    const world = createWorld(lane())
    step(world, [place('bramblet', 2, 0), place('lancegrass', 6, 0)])
    expect(memory(world)).toEqual([
      ['bramblet', 1, 10, 0, 'bramblet', 1],
      ['lancegrass', 1, 60, 0, 'lancegrass', 1],
    ])
    step(world, [grow(2, 0, 'coilvine'), upgrade(2, 0), upgrade(6, 0)])
    // Still what they were placed as: that is what the spending before this calm paid for (nothing yet).
    expect(memory(world)).toEqual([
      ['coilvine', 2, 120, 0, 'bramblet', 1],
      ['lancegrass', 2, 100, 0, 'lancegrass', 1],
    ])
    step(world, [CALL])
    // From the call on there is nothing to undo: every plant is what its spending paid for.
    expect(memory(world)).toEqual([
      ['coilvine', 2, 0, 120, 'coilvine', 2],
      ['lancegrass', 2, 0, 100, 'lancegrass', 2],
    ])
  })

  it('a placement, a grow or an upgrade during a wave moves them at once', () => {
    const world = createWorld(lane({ waves: [wave('1S'), wave('1A')] }))
    step(world, [place('bramblet', 2, 0), place('lancegrass', 6, 0), CALL])
    step(world, [place('gumweed', 4, 0), grow(2, 0, 'coilvine'), upgrade(6, 0)])
    expect(memory(world)).toEqual([
      ['coilvine', 1, 0, 75, 'coilvine', 1],
      ['lancegrass', 2, 0, 100, 'lancegrass', 2],
      ['gumweed', 1, 0, 50, 'gumweed', 1],
    ])
    step(world, [upgrade(2, 0), upgrade(4, 0), upgrade(4, 0)])
    expect(memory(world)).toEqual([
      ['coilvine', 2, 0, 120, 'coilvine', 2],
      ['lancegrass', 2, 0, 100, 'lancegrass', 2],
      ['gumweed', 3, 0, 130, 'gumweed', 3],
    ])
  })
})

describe('Undo: rows 131 to 135', () => {
  it('row 131: one sell returns the plant to what it was at the last call, however much was done since', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    const dew = world.dew
    // A wall that stood through a call, grown and raised twice in this calm.
    step(world, [grow(6, 0, 'lancegrass'), upgrade(6, 0), upgrade(6, 0)])
    expect(memory(world)).toEqual([['lancegrass', 3, 150, 10, 'bramblet', 1]])
    expect(world.dew).toBe(dew - 150)

    // The check says so before the press: an undo, this calm's spending in full, and what will stand.
    expect(checkSell(world, 6, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 150,
      undo: true,
      becomes: { kind: 'bramblet', tier: 1 },
    })
    step(world)
    world.events.length = 0
    const tick = world.tick
    step(world, [sell(6, 0)])
    expect(world.events).toEqual([
      {
        type: 'reverted',
        plant: 0,
        cell: 6,
        from: 'lancegrass',
        fromTier: 3,
        kind: 'bramblet',
        tier: 1,
        refund: 150,
      },
    ])
    // The plant stays: same id, same cell, a wall again with only its old spending.
    expect(world.plants).toHaveLength(1)
    expect(world.plants[0]).toMatchObject({
      id: 0,
      cell: 6,
      x: 6,
      y: 0,
      cooldown: 0,
      rooting: 0,
      bornTick: tick,
    })
    expect(memory(world)).toEqual([['bramblet', 1, 0, 10, 'bramblet', 1]])
    expect(world.dew).toBe(dew)
    expect(world.plantAt[6]).toBe(0)
    // Not a sale and not an uprooting; the upgrades that were carried out stay counted.
    expect(world.stats).toMatchObject({ plantsSold: 0, plantsUprooted: 0, upgrades: 2, dewSpent: 10 })
    expect(world.dew).toBe(world.level.startDew + world.stats.dewEarned - world.stats.dewSpent)
  })

  it('row 131: an attacker raised in a later calm returns to the tier it had at the last call', () => {
    const world = createWorld(lane())
    // Tier 2 at the first call, so that is what the second calm's undo returns to.
    fight(world, [place('coilvine', 4, 0), upgrade(4, 0)])
    expect(memory(world)).toEqual([['coilvine', 2, 0, 120, 'coilvine', 2]])
    step(world, [upgrade(4, 0)])
    expect(checkSell(world, 4, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 115,
      undo: true,
      becomes: { kind: 'coilvine', tier: 2 },
    })
    world.events.length = 0
    step(world, [sell(4, 0)])
    expect(world.events).toEqual([
      {
        type: 'reverted',
        plant: 0,
        cell: 4,
        from: 'coilvine',
        fromTier: 3,
        kind: 'coilvine',
        tier: 2,
        refund: 115,
      },
    ])
    expect(memory(world)).toEqual([['coilvine', 2, 0, 120, 'coilvine', 2]])
  })

  it('row 132: the second press is a sale, at the sell share, and an uprooting', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    const dew = world.dew
    step(world, [grow(6, 0, 'lancegrass')])
    const version = world.gridVersion
    world.events.length = 0
    // The same command twice: the first is the undo, the second finds nothing spent in this calm.
    step(world, [sell(6, 0)])
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 7, undo: false, becomes: null })
    expect(world.stats).toMatchObject({ plantsSold: 0, plantsUprooted: 0 })
    step(world, [sell(6, 0)])
    expect(world.events).toEqual([
      {
        type: 'reverted',
        plant: 0,
        cell: 6,
        from: 'lancegrass',
        fromTier: 1,
        kind: 'bramblet',
        tier: 1,
        refund: 50,
      },
      { type: 'sold', kind: 'bramblet', cell: 6, refund: 7 },
    ])
    expect(world.plants).toEqual([])
    expect(world.plantAt[6]).toBe(-1)
    expect(world.dew).toBe(dew + 7)
    expect(world.stats).toMatchObject({ plantsSold: 1, plantsUprooted: 1 })
    // Only the sale changed the grid.
    expect(world.gridVersion).toBe(version + 1)
  })

  it('row 132: two sells in one step are the undo and then the sale', () => {
    const world = createWorld(lane())
    fight(world, [place('lancegrass', 6, 0)])
    step(world, [upgrade(6, 0)])
    world.events.length = 0
    step(world, [sell(6, 0), sell(6, 0), sell(6, 0)])
    expect(world.events.map((e) => (e.type === 'rejected' ? e.reason : e.type))).toEqual([
      'reverted',
      'sold',
      'empty',
    ])
    expect(only(world.events, 'sold')[0]!.refund).toBe(45)
  })

  it('row 133: a plant placed in this calm is simply sold, with everything back, upgrades included', () => {
    const world = createWorld(lane())
    step(world, [place('bramblet', 2, 0), place('gumweed', 6, 0)])
    step(world, [grow(2, 0, 'lancegrass'), upgrade(2, 0), upgrade(6, 0), upgrade(6, 0)])
    expect(memory(world)).toEqual([
      ['lancegrass', 2, 100, 0, 'bramblet', 1],
      ['gumweed', 3, 130, 0, 'gumweed', 1],
    ])
    // No spending from before this calm: not an undo, the old free undo.
    expect(checkSell(world, 2, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 100,
      undo: false,
      becomes: null,
    })
    expect(checkSell(world, 6, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 130,
      undo: false,
      becomes: null,
    })
    world.events.length = 0
    step(world, [sell(2, 0), sell(6, 0)])
    expect(world.events).toEqual([
      { type: 'sold', kind: 'lancegrass', cell: 2, refund: 100 },
      { type: 'sold', kind: 'gumweed', cell: 6, refund: 130 },
    ])
    expect(world.plants).toEqual([])
    expect(world.dew).toBe(1000)
    // Sold, but never uprooted: neither stood through a call.
    expect(world.stats).toMatchObject({ plantsSold: 2, plantsUprooted: 0, dewSpent: 0 })
  })

  it('row 134: spending made during a wave is never undone; it is what a later undo returns to', () => {
    const world = createWorld(lane({ waves: [wave('1S'), wave('1A'), wave('1A')] }))
    step(world, [place('bramblet', 4, 0), CALL])
    step(world, [grow(4, 0, 'coilvine'), upgrade(4, 0)])
    expect(memory(world)).toEqual([['coilvine', 2, 0, 120, 'coilvine', 2]])
    // Roots hold: nothing is sold or undone while insects are on the field.
    expect(checkSell(world, 4, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 90,
      undo: false,
      becomes: null,
    })
    world.events.length = 0
    step(world, [sell(4, 0)])
    expect(world.events[0]).toEqual({ type: 'rejected', command: 'sell', reason: 'wave', x: 4, y: 0 })
    expect(world.plants[0]).toMatchObject({ kind: 'coilvine', tier: 2 })

    runUntil(world, calm)
    // In the calm that follows there is nothing to undo: a sell would be the sale.
    expect(checkSell(world, 4, 0)).toEqual({ ok: true, reason: null, refund: 90, undo: false, becomes: null })
    // Spend in this calm and undo it: back to the Coilvine of tier 2 the fight left, not to the wall.
    step(world, [upgrade(4, 0)])
    expect(checkSell(world, 4, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 115,
      undo: true,
      becomes: { kind: 'coilvine', tier: 2 },
    })
    step(world, [sell(4, 0)])
    expect(memory(world)).toEqual([['coilvine', 2, 0, 120, 'coilvine', 2]])
  })

  it('row 134: a grow made in calm and then called is no longer this calm’s: nothing to undo', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    step(world, [grow(6, 0, 'lancegrass')])
    expect(checkSell(world, 6, 0).undo).toBe(true)
    step(world, [CALL])
    expect(checkSell(world, 6, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
    runUntil(world, calm)
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 45, undo: false, becomes: null })
    world.events.length = 0
    step(world, [sell(6, 0)])
    expect(world.events).toEqual([{ type: 'sold', kind: 'lancegrass', cell: 6, refund: 45 }])
  })

  it('row 135: the plant never leaves its cell: the route, the grid and gridVersion do not change', () => {
    // The wall on (3,1) is part of the maze: it bends the trail around itself.
    const bed = drawLevel(['.......', 'E.....A', '.......'], { waves: [wave('1A'), wave('1A')] })
    const world = createWorld(bed)
    fight(world, [place('bramblet', 3, 1)])
    step(world, [grow(3, 1, 'lancegrass'), upgrade(3, 1), upgrade(3, 1)])
    const plant = world.plants[0]!
    const grid = () =>
      JSON.stringify([world.routes, world.flow, world.walkable, world.plantAt, world.gridVersion])
    const before = grid()
    const covered = coverageOf(world, plant)
    expect(covered.length).toBeGreaterThan(0)

    step(world, [sell(3, 1)])
    expect(only(world.events, 'reverted')).toHaveLength(1)
    expect(grid()).toBe(before)
    expect(world.routes[0]!.length - 1).toBe(8)
    // The coverage did change, with the kind and the tier: a wall covers nothing.
    expect(coverageOf(world, plant)).toEqual([])
    // Calm has no rooting to carry over, and the plant is ready.
    expect(plant).toMatchObject({ cooldown: 0, rooting: 0 })
  })

  it('row 135: undoing a tier changes the coverage and nothing of the grid', () => {
    const world = createWorld(drawLevel(['E.....A..'], { waves: [wave('1A'), wave('1A')] }))
    fight(world, [place('lancegrass', 7, 0)])
    const plant = world.plants[0]!
    const tierOne = coverageOf(world, plant)
    step(world, [upgrade(7, 0), upgrade(7, 0)])
    expect(coverageOf(world, plant)).toHaveLength(tierOne.length + 2)
    const version = world.gridVersion
    step(world, [sell(7, 0)])
    expect(plant).toMatchObject({ kind: 'lancegrass', tier: 1, spentNow: 0, spentBefore: 60 })
    expect(coverageOf(world, plant)).toEqual(tierOne)
    expect(world.gridVersion).toBe(version)
  })

  it('an undone grow can be made again, and undone again', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    const dew = world.dew
    for (const into of ['lancegrass', 'coilvine', 'gumweed'] as const) {
      step(world, [grow(6, 0, into), upgrade(6, 0)])
      expect(checkSell(world, 6, 0)).toMatchObject({ undo: true, becomes: { kind: 'bramblet', tier: 1 } })
      step(world, [sell(6, 0)])
      expect(memory(world)).toEqual([['bramblet', 1, 0, 10, 'bramblet', 1]])
      expect(world.dew).toBe(dew)
    }
    expect(world.stats).toMatchObject({ plantsSold: 0, plantsUprooted: 0, dewSpent: 10 })
  })

  it('once the level is over nothing is undone', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    step(world, [grow(6, 0, 'lancegrass')])
    world.phase = 'won'
    expect(checkSell(world, 6, 0)).toEqual({
      ok: false,
      reason: 'over',
      refund: 0,
      undo: false,
      becomes: null,
    })
  })

  it('is pure: checkSell changes nothing, also when it answers with an undo', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 6, 0)])
    step(world, [grow(6, 0, 'lancegrass')])
    const before = JSON.stringify(world)
    const check = checkSell(world, 6, 0)
    expect(check.undo).toBe(true)
    // What it hands out is the caller's own: scribbling on it does not reach the plant.
    check.becomes!.kind = 'gumweed'
    check.becomes!.tier = 3
    expect(JSON.stringify(world)).toBe(before)
  })
})

describe('Refund: row 53', () => {
  it('a plant with spending of both sorts: the first sell is the undo and refunds spentNow, the second is the sale at sellRefund', () => {
    const world = createWorld(lane())
    // 60 + 40 before the call; 60 more in the calm after it.
    fight(world, [place('lancegrass', 6, 0), upgrade(6, 0)])
    step(world, [upgrade(6, 0)])
    expect(memory(world)).toEqual([['lancegrass', 3, 60, 100, 'lancegrass', 2]])
    const dew = world.dew
    expect(checkSell(world, 6, 0)).toMatchObject({ ok: true, refund: 60, undo: true })
    step(world, [sell(6, 0)])
    expect(world.dew).toBe(dew + 60)
    expect(memory(world)).toEqual([['lancegrass', 2, 0, 100, 'lancegrass', 2]])
    // Everything ever paid for it, upgrades included, at 75%.
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 75, undo: false, becomes: null })
    world.events.length = 0
    step(world, [sell(6, 0)])
    expect(world.events).toEqual([{ type: 'sold', kind: 'lancegrass', cell: 6, refund: 75 }])
    expect(world.dew).toBe(dew + 60 + 75)
    expect(world.dew).toBe(world.level.startDew + world.stats.dewEarned - world.stats.dewSpent)
  })

  it('the sell share is taken of everything paid earlier and rounded down once, on the sum', () => {
    const world = createWorld(lane())
    // Gumweed at tier 3: 50 + 30 + 50 = 130, and 75% of that is 97.5. Piece by piece it would be 96.
    fight(world, [place('gumweed', 2, 0), upgrade(2, 0), upgrade(2, 0), place('bramblet', 6, 0)])
    expect(checkSell(world, 2, 0)).toEqual({ ok: true, reason: null, refund: 97, undo: false, becomes: null })
    // A wall grown during the next wave: 10 + 65 = 75, and 75% of that is 56.25 (not 7 + 48).
    step(world, [CALL])
    step(world, [grow(6, 0, 'coilvine')])
    runUntil(world, calm)
    expect(checkSell(world, 6, 0)).toEqual({ ok: true, reason: null, refund: 56, undo: false, becomes: null })
  })

  it('spending of the current calm comes back in full, whichever of the two outcomes returns it', () => {
    const world = createWorld(lane())
    fight(world, [place('bramblet', 2, 0)])
    const dew = world.dew
    // An old wall grown now (an undo returns it) and a new plant raised now (a sale returns it).
    step(world, [grow(2, 0, 'gumweed'), upgrade(2, 0), place('coilvine', 6, 0), upgrade(6, 0)])
    expect(world.dew).toBe(dew - 40 - 30 - 75 - 45)
    step(world, [sell(2, 0), sell(6, 0)])
    expect(world.dew).toBe(dew)
    expect(world.plants.map((p) => p.kind)).toEqual(['bramblet'])
  })
})

describe('Undo: whatever is done, the books agree', () => {
  it('no sequence of buying, growing, upgrading, undoing and selling loses track of what was paid', () => {
    const level = lane({ waves: Array.from({ length: 30 }, () => wave('2A@0.5')), appleBites: 1000 })
    const world = createWorld(level)
    const script = createRng(5)
    const attackers = ['lancegrass', 'coilvine', 'gumweed'] as const
    const seen = { reverted: 0, sold: 0, upgraded: 0, grown: 0 }
    for (let t = 0; t < 12000 && world.phase !== 'won'; t++) {
      const x = 1 + nextInt(script, 7)
      const roll = nextInt(script, 16)
      let command: Command | null = null
      if (roll === 0) command = place('bramblet', x, 0)
      else if (roll === 1) command = place(attackers[nextInt(script, 3)]!, x, 0)
      else if (roll === 2) command = grow(x, 0, attackers[nextInt(script, 3)]!)
      else if (roll < 6) command = upgrade(x, 0)
      else if (roll < 8) command = sell(x, 0)
      else if (roll === 8 && nextInt(script, 12) === 0) command = CALL

      // What the check promises for a sell is what the step then does.
      const promised = command?.type === 'sell' ? checkSell(world, x, 0) : null
      const before = world.plants.find((plant) => plant.x === x && plant.y === 0)
      const was = before && { ...before }
      world.events.length = 0
      step(world, command ? [command] : [])
      const outcome = world.events[0]
      if (promised?.ok) {
        if (promised.undo) {
          expect(outcome).toEqual({
            type: 'reverted',
            plant: was!.id,
            cell: was!.cell,
            from: was!.kind,
            fromTier: was!.tier,
            kind: was!.kindBefore,
            tier: was!.tierBefore,
            refund: was!.spentNow,
          })
          expect(promised.becomes).toEqual({ kind: was!.kindBefore, tier: was!.tierBefore })
          expect(before).toMatchObject({ kind: was!.kindBefore, tier: was!.tierBefore, spentNow: 0 })
        } else {
          expect(outcome).toEqual({ type: 'sold', kind: was!.kind, cell: was!.cell, refund: promised.refund })
        }
      }
      for (const event of world.events) if (event.type in seen) seen[event.type as keyof typeof seen] += 1

      let standing = 0
      for (const plant of world.plants) {
        // The two sums hold the price of every tier the plant has; nothing more, nothing less.
        let price = 0
        for (let tier = 0; tier < plant.tier; tier++) price += TEST_DEFS.plants[plant.kind].tiers[tier]!.cost
        expect(plant.spentNow + plant.spentBefore).toBe(price)
        standing += price
        // During a wave nothing is this calm's; and with nothing of this calm there is nothing to undo.
        if (world.phase === 'wave') expect(plant.spentNow).toBe(0)
        if (plant.spentNow === 0) {
          expect([plant.kindBefore, plant.tierBefore]).toEqual([plant.kind, plant.tier])
        }
      }
      // A refund never returns more than was paid: what stands was paid for, the rest is what sales lost.
      expect(world.dew).toBe(level.startDew + world.stats.dewEarned - world.stats.dewSpent)
      expect(world.stats.dewSpent).toBeGreaterThanOrEqual(standing)
    }
    // The run has to have gone somewhere.
    expect(seen.reverted).toBeGreaterThan(5)
    expect(seen.sold).toBeGreaterThan(5)
    expect(seen.upgraded).toBeGreaterThan(20)
    expect(seen.grown).toBeGreaterThan(5)
  })
})
