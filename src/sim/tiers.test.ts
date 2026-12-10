/**
 * Tiers and the upgrade command. Numbers are those of TEST_DEFS (fixtures.ts):
 *   lancegrass 60 (10 damage, range 4), tier 2 for 40 (14 damage), tier 3 for 60 (range 6)
 *   coilvine 75 (28 damage, 1 target), tier 2 for 45 (40 damage), tier 3 for 115 (2 targets)
 *   gumweed 50 (radius 1.5, factor 0.5), tier 2 for 30 (factor 0.4), tier 3 for 50 (radius 2)
 *   bramblet 10, one tier. Rooting lasts 120 ticks; a sale returns 75%.
 */
import { describe, expect, it } from 'vitest'
import { TICK_RATE } from './constants.ts'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import {
  attackOf,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  coverageOf,
  plantCoverage,
  step,
  topTier,
} from './index.ts'
import { createWorld, drawLevel, only, runUntil, validateLevel } from './testkit.ts'
import type { Command, GameDefs, LevelDef, PlantDef, PlantId, SimEvent, World } from './types.ts'

const CALL: Command = { type: 'call' }
const ROOTING = TEST_RULES.rootingSeconds * TICK_RATE
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const upgrade = (x: number, y: number): Command => ({ type: 'upgrade', x, y })
const grow = (x: number, y: number, into: PlantId): Command => ({ type: 'grow', x, y, into })

/**
 * One row: the burrow on the left, the apple on (6,0) and two cells behind it. A Lancegrass on (7,0)
 * looks back up the trail: its west arm lies on the apple and the cells before it.
 */
const row = (over: Partial<LevelDef> = {}) => drawLevel(['E.....A..'], over)
/** A straight walk along row 0 with row 1 to build on: a plant on (4,1) has (3,0), (4,0), (5,0) in its ring. */
const lane = (over: Partial<LevelDef> = {}) => drawLevel(['E.......A', '.........'], over)

interface Logged {
  tick: number
  event: SimEvent
}

/** Steps `ticks` times, sending `script[tick]` on that tick, and returns each event with its tick. */
function play(world: World, ticks: number, script: Record<number, Command[]> = {}): Logged[] {
  const log: Logged[] = []
  for (let i = 0; i < ticks; i++) {
    const tick = world.tick
    world.events.length = 0
    step(world, script[tick] ?? [])
    for (const event of world.events) log.push({ tick, event })
  }
  return log
}

const attacksIn = (log: Logged[]) =>
  log.flatMap((l) => (l.event.type === 'attack' ? [{ ...l.event, tick: l.tick }] : []))
const hitsIn = (log: Logged[]) => log.flatMap((l) => (l.event.type === 'hit' ? [l.event] : []))

/** A world with a plant of `kind` on (x, y), raised to `tier` in the calm it was planted. */
function withPlant(level: LevelDef, kind: PlantId, x: number, y: number, tier: number): World {
  const world = createWorld(level)
  const commands = [place(kind, x, y)]
  for (let t = 1; t < tier; t++) commands.push(upgrade(x, y))
  step(world, commands)
  expect(world.plants[0]).toMatchObject({ kind, tier })
  world.events.length = 0
  return world
}

describe('Tiers: a plant fights with tiers[tier - 1].attack', () => {
  it('attackOf gives the attack of that kind and tier, and null for a tier the plant does not have', () => {
    for (const kind of ['bramblet', 'lancegrass', 'coilvine', 'gumweed'] as const) {
      TEST_DEFS.plants[kind].tiers.forEach((tier, i) => {
        expect(attackOf(TEST_DEFS, kind, i + 1)).toBe(tier.attack)
      })
    }
    expect(attackOf(TEST_DEFS, 'bramblet', 2)).toBeNull()
    expect(attackOf(TEST_DEFS, 'lancegrass', 4)).toBeNull()
    expect(attackOf(TEST_DEFS, 'lancegrass', 0)).toBeNull()
    expect(attackOf(TEST_DEFS, 'lancegrass', 1.5)).toBeNull()
    expect(attackOf(TEST_DEFS, 'lancegrass', NaN)).toBeNull()
    expect(attackOf(TEST_DEFS, 'rose' as PlantId, 1)).toBeNull()
    expect(attackOf(TEST_DEFS, 'toString' as PlantId, 1)).toBeNull()
  })

  it('line: tier 2 strikes with the damage of tier 2, tier 3 with the reach of tier 3', () => {
    const first = [1, 2, 3].map((tier) => {
      const world = withPlant(row(), 'lancegrass', 7, 0, tier)
      const log = play(world, 200, { [world.tick]: [CALL] })
      return { attack: attacksIn(log)[0]!, hit: hitsIn(log)[0]! }
    })
    // Tiers 1 and 2 reach 4 cells, to (3,0); tier 3 reaches 6, to (1,0), and so strikes sooner.
    expect(first.map((f) => [f.attack.tier, f.attack.arm, f.attack.reach])).toEqual([
      [1, 3, 4],
      [2, 3, 4],
      [3, 3, 6],
    ])
    expect(first.map((f) => [f.hit.damage, f.hit.blocked])).toEqual([
      [10, 0],
      [14, 0],
      [14, 0],
    ])
    expect(first[1]!.attack.tick).toBe(first[0]!.attack.tick)
    expect(first[2]!.attack.tick).toBeLessThan(first[0]!.attack.tick)
  })

  it('ring: tier 2 lashes with the damage of tier 2, tier 3 lashes two insects', () => {
    // Two Shield Bugs appear together, so both are in the ring at the first lash. Armour takes 6.
    const first = [1, 2, 3].map((tier) => {
      const world = withPlant(lane({ waves: [wave('2S@0')] }), 'coilvine', 4, 1, tier)
      const log = play(world, 300, { [world.tick]: [CALL] })
      return { attack: attacksIn(log)[0]!, hits: hitsIn(log).slice(0, attacksIn(log)[0]!.targets.length) }
    })
    expect(first.map((f) => [f.attack.tier, f.attack.targets])).toEqual([
      [1, [0]],
      [2, [0]],
      [3, [0, 1]],
    ])
    expect(first.map((f) => f.hits.map((h) => h.damage))).toEqual([[22], [34], [34, 34]])
  })

  it('slow: the aura has the factor and the radius of the plant’s tier', () => {
    const numbers = [
      { tier: 1, radius: 1.5, factor: 0.5 },
      { tier: 2, radius: 1.5, factor: 0.4 },
      { tier: 3, radius: 2, factor: 0.4 },
    ]
    const firstSlowedAt = numbers.map(({ tier, radius, factor }) => {
      const world = withPlant(lane(), 'gumweed', 4, 1, tier)
      step(world, [CALL])
      let first = -1
      while (world.insects.length > 0) {
        const ant = world.insects[0]!
        // Slows are read from where the insect stands before it moves; the plant's centre is (4.5, 1.5).
        const before = ant.x
        const dx = before - 4.5
        const inside = dx * dx + 1 <= radius * radius
        step(world)
        if (world.insects.length === 0) break
        expect(ant.slow).toBe(inside ? factor : 1)
        if (inside && first < 0) first = before
      }
      expect(first).toBeGreaterThan(0)
      return first
    })
    // The wider aura of tier 3 catches the ant earlier on its way.
    expect(firstSlowedAt[1]).toBe(firstSlowedAt[0])
    expect(firstSlowedAt[2]!).toBeLessThan(firstSlowedAt[1]!)
  })

  it('a placed plant is tier 1, and a grown plant is tier 1 of what it became (row 54)', () => {
    const world = createWorld(lane({ waves: [wave('1S'), wave('1A')] }))
    step(world, [place('bramblet', 2, 1), place('bramblet', 6, 1), place('lancegrass', 0, 1)])
    expect(world.plants.map((p) => p.tier)).toEqual([1, 1, 1])
    step(world, [grow(2, 1, 'coilvine')])
    expect(world.plants[0]).toMatchObject({ kind: 'coilvine', tier: 1 })
    // Also when it is grown during a wave.
    step(world, [CALL])
    step(world, [grow(6, 1, 'gumweed')])
    expect(world.plants[1]).toMatchObject({ kind: 'gumweed', tier: 1 })
  })

  it('a grown plant is tier 1 even where a wall could be raised (definitions nobody validated)', () => {
    // validateDefs refuses a wall of two tiers; the sim still has one answer for it.
    const bramblet: PlantDef = {
      ...TEST_DEFS.plants.bramblet,
      tiers: [...TEST_DEFS.plants.bramblet.tiers, { cost: 5, attack: { kind: 'none' }, note: '' }],
    }
    const defs: GameDefs = { ...TEST_DEFS, plants: { ...TEST_DEFS.plants, bramblet } }
    const world = createWorld(lane(), 1, defs)
    step(world, [place('bramblet', 4, 1), upgrade(4, 1)])
    expect(world.plants[0]).toMatchObject({ kind: 'bramblet', tier: 2, spentNow: 15 })
    step(world, [grow(4, 1, 'lancegrass')])
    expect(world.plants[0]).toMatchObject({ kind: 'lancegrass', tier: 1 })
  })

  it('a grown plant fights with tier 1 of its new kind', () => {
    const world = createWorld(lane({ waves: [wave('1S')] }))
    step(world, [place('bramblet', 4, 1)])
    step(world, [grow(4, 1, 'coilvine'), CALL])
    const log = play(world, 300)
    expect(attacksIn(log)[0]).toMatchObject({ kind: 'coilvine', tier: 1, targets: [0] })
    expect(hitsIn(log)[0]).toMatchObject({ damage: 22, blocked: 6 })
  })

  it('a wall has one tier: it can never be upgraded, whatever the level allows (row 54)', () => {
    for (const maxTier of [undefined, 1, 3] as const) {
      const world = createWorld(lane(maxTier === undefined ? {} : { maxTier }))
      step(world, [place('bramblet', 4, 1)])
      expect(TEST_DEFS.plants.bramblet.tiers).toHaveLength(1)
      expect(topTier(world, 'bramblet')).toBe(1)
      expect(checkUpgrade(world, 4, 1)).toEqual({ ok: false, reason: 'top', cost: 0, tier: 1 })
      world.events.length = 0
      step(world, [upgrade(4, 1)])
      expect(world.events).toEqual([{ type: 'rejected', command: 'upgrade', reason: 'top', x: 4, y: 1 }])
      expect(world.plants[0]).toMatchObject({ kind: 'bramblet', tier: 1, spentNow: 10 })
      expect(world.dew).toBe(990)
    }
  })

  it('every coverage question takes the tier: plantCoverage is told it, coverageOf reads it (row 94)', () => {
    const world = withPlant(row(), 'lancegrass', 7, 0, 1)
    const plant = world.plants[0]!
    // North and south are off the field; east is (8,0); west runs back up the trail.
    expect(coverageOf(world, plant)).toEqual([8, 6, 5, 4, 3])
    expect(coverageOf(world, plant)).toEqual(plantCoverage(world, 'lancegrass', 7, 0, 1))
    expect(plantCoverage(world, 'lancegrass', 7, 0, 3)).toEqual([8, 6, 5, 4, 3, 2, 1])
    // A tier the plant does not have covers nothing, as an unknown plant does.
    expect(plantCoverage(world, 'lancegrass', 7, 0, 4)).toEqual([])
    expect(plantCoverage(world, 'lancegrass', 7, 0, 0)).toEqual([])
    expect(plantCoverage(world, 'bramblet', 7, 0, 2)).toEqual([])

    const version = world.gridVersion
    step(world, [upgrade(7, 0), upgrade(7, 0)])
    // The grid did not change, the coverage did: whatever is derived from it is keyed by tier too.
    expect(world.gridVersion).toBe(version)
    expect(coverageOf(world, plant)).toEqual([8, 6, 5, 4, 3, 2, 1])
  })

  it('coverage of a ring and of an aura at each tier', () => {
    const world = createWorld(drawLevel(['E....', '.....', '.....', '.....', '....A']))
    const ring = [6, 7, 8, 11, 13, 16, 17, 18]
    for (const tier of [1, 2, 3]) expect(plantCoverage(world, 'coilvine', 2, 2, tier)).toEqual(ring)
    expect(plantCoverage(world, 'gumweed', 2, 2, 1)).toEqual(ring)
    expect(plantCoverage(world, 'gumweed', 2, 2, 2)).toEqual(ring)
    // Radius 2 adds the four cells two steps away in a straight line.
    expect(plantCoverage(world, 'gumweed', 2, 2, 3)).toEqual([2, 6, 7, 8, 10, 11, 13, 14, 16, 17, 18, 22])
  })
})

describe('Upgrade: checkUpgrade refuses in a fixed order and says what it would cost', () => {
  /** A Lancegrass on (4,1), a Bramblet on (5,1), dew to spare, and the tier cap given. */
  const garden = (over: Partial<LevelDef> = {}) => {
    const world = createWorld(lane(over))
    step(world, [place('lancegrass', 4, 1), place('bramblet', 5, 1)])
    world.events.length = 0
    return world
  }

  it('ok: the cost is the entry of the next tier and the tier is the one it would reach', () => {
    const world = garden()
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: true, reason: null, cost: 40, tier: 2 })
    step(world, [upgrade(4, 1)])
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: true, reason: null, cost: 60, tier: 3 })
  })

  it('over beats bounds; bounds beats empty; each reports cost 0 and tier 0', () => {
    const world = garden()
    expect(checkUpgrade(world, 2, 1)).toEqual({ ok: false, reason: 'empty', cost: 0, tier: 0 })
    for (const [x, y] of [
      [-1, 1],
      [9, 1],
      [4, 2],
      [4, 0.5],
      [NaN, 1],
    ] as const) {
      expect(checkUpgrade(world, x, y)).toEqual({ ok: false, reason: 'bounds', cost: 0, tier: 0 })
    }
    world.phase = 'lost'
    expect(checkUpgrade(world, -1, 1)).toEqual({ ok: false, reason: 'over', cost: 0, tier: 0 })
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: false, reason: 'over', cost: 0, tier: 0 })
  })

  it('top beats cap and dew, and reports cost 0 and the tier the plant has', () => {
    // A wall on a level capped at tier 1, with no dew left: it has no tier above, and that is said first.
    const capped = garden({ maxTier: 1 })
    capped.dew = 0
    expect(checkUpgrade(capped, 5, 1)).toEqual({ ok: false, reason: 'top', cost: 0, tier: 1 })
    // A Lancegrass at its third tier on a level capped at 3.
    const world = garden({ maxTier: 3 })
    step(world, [upgrade(4, 1), upgrade(4, 1)])
    world.dew = 0
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: false, reason: 'top', cost: 0, tier: 3 })
  })

  it('cap beats dew, and both report the real cost and the tier above', () => {
    const capped = garden({ maxTier: 1 })
    expect(checkUpgrade(capped, 4, 1)).toEqual({ ok: false, reason: 'cap', cost: 40, tier: 2 })
    capped.dew = 0
    expect(checkUpgrade(capped, 4, 1)).toEqual({ ok: false, reason: 'cap', cost: 40, tier: 2 })

    const world = garden()
    world.dew = 39
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: false, reason: 'dew', cost: 40, tier: 2 })
    world.dew = 40
    expect(checkUpgrade(world, 4, 1)).toEqual({ ok: true, reason: null, cost: 40, tier: 2 })
  })

  it('a refused upgrade emits rejected with its reason and changes nothing', () => {
    const world = garden({ maxTier: 1 })
    const before = JSON.stringify({ ...world, events: [], tick: 0 })
    step(world, [upgrade(4, 1), upgrade(5, 1), upgrade(2, 1), upgrade(-1, 1)])
    expect(world.events).toEqual([
      { type: 'rejected', command: 'upgrade', reason: 'cap', x: 4, y: 1 },
      { type: 'rejected', command: 'upgrade', reason: 'top', x: 5, y: 1 },
      { type: 'rejected', command: 'upgrade', reason: 'empty', x: 2, y: 1 },
      { type: 'rejected', command: 'upgrade', reason: 'bounds', x: -1, y: 1 },
    ])
    expect(JSON.stringify({ ...world, events: [], tick: 0 })).toBe(before)
  })

  it('once the level is over an upgrade is rejected as over and the tick does not advance', () => {
    const world = garden()
    world.phase = 'won'
    const tick = world.tick
    step(world, [upgrade(4, 1)])
    expect(world.events).toEqual([{ type: 'rejected', command: 'upgrade', reason: 'over', x: 4, y: 1 }])
    expect(world.tick).toBe(tick)
    expect(world.plants[0]!.tier).toBe(1)
  })

  it('is pure: the check changes nothing', () => {
    const world = garden()
    const before = JSON.stringify(world)
    checkUpgrade(world, 4, 1)
    checkUpgrade(world, 5, 1)
    checkUpgrade(world, -1, 7)
    coverageOf(world, world.plants[0]!)
    topTier(world, 'lancegrass')
    expect(JSON.stringify(world)).toBe(before)
  })
})

describe('Upgrade: the command', () => {
  it('in calm: one tier up, paid into this calm’s spending, nothing else about the field moves', () => {
    const world = withPlant(row(), 'lancegrass', 7, 0, 1)
    const routes = JSON.stringify(world.routes)
    const version = world.gridVersion
    step(world)
    const tick = world.tick
    step(world, [upgrade(7, 0)])
    expect(world.events).toEqual([
      { type: 'upgraded', plant: 0, kind: 'lancegrass', cell: 7, tier: 2, cost: 40, midWave: false },
    ])
    expect(world.plants).toHaveLength(1)
    expect(world.plants[0]).toMatchObject({
      id: 0,
      kind: 'lancegrass',
      tier: 2,
      cell: 7,
      cooldown: 0,
      rooting: 0,
      rootingTotal: 0,
      spentNow: 100,
      spentBefore: 0,
      bornTick: tick,
      lastAttackTick: -1,
    })
    expect(world.dew).toBe(1000 - 100)
    expect(world.stats).toMatchObject({ upgrades: 1, dewSpent: 100, plantsPlaced: 1, plantsSold: 0 })
    expect(world.gridVersion).toBe(version)
    expect(JSON.stringify(world.routes)).toBe(routes)
  })

  it('in calm it is ready at once: it strikes on the same tick as a plant that was never upgraded', () => {
    const plain = withPlant(row({ waves: [wave('1S')] }), 'lancegrass', 7, 0, 1)
    const raised = withPlant(row({ waves: [wave('1S')] }), 'lancegrass', 7, 0, 1)
    const plainLog = play(plain, 260, { [plain.tick]: [CALL] })
    // Upgraded and called in one step: no rooting, no cooldown to wait for.
    const raisedLog = play(raised, 260, { [raised.tick]: [upgrade(7, 0), CALL] })
    expect(raised.plants[0]).toMatchObject({ tier: 2, rootingTotal: 0 })
    expect(attacksIn(raisedLog)[0]!.tick).toBe(attacksIn(plainLog)[0]!.tick)
    expect(attacksIn(raisedLog)[0]!.tier).toBe(2)
    // Shield Bug: armour 6 off a blow of 10, and off a blow of 14.
    expect(hitsIn(plainLog)[0]).toMatchObject({ damage: 4, blocked: 6 })
    expect(hitsIn(raisedLog)[0]).toMatchObject({ damage: 8, blocked: 6 })
  })

  it('mid-wave it roots for the full time, even while still rooting, and its cost is committed at once (row 18)', () => {
    const world = withPlant(row({ waves: [wave('1S'), wave('1A')] }), 'lancegrass', 7, 0, 1)
    const log = play(world, 1, { [world.tick]: [CALL] })
    // The bug walks into the arm and is struck; the plant's cooldown starts.
    while (world.plants[0]!.lastAttackTick < 0) log.push(...play(world, 1))
    const struck = world.plants[0]!.lastAttackTick
    expect(world.plants[0]!.cooldown).toBeGreaterThan(0)

    const first = world.tick
    log.push(...play(world, 1, { [first]: [upgrade(7, 0)] }))
    expect(log.at(-1)!.event).toEqual({
      type: 'upgraded',
      plant: 0,
      kind: 'lancegrass',
      cell: 7,
      tier: 2,
      cost: 40,
      midWave: true,
    })
    // One battle tick has already run on it. The cooldown is gone; the last attack is remembered.
    expect(world.plants[0]).toMatchObject({
      tier: 2,
      rooting: ROOTING - 1,
      rootingTotal: ROOTING,
      cooldown: 0,
      lastAttackTick: struck,
      bornTick: first,
      // Committed at once: nothing of it is this calm's spending, and it is what the plant now "was".
      spentNow: 0,
      spentBefore: 100,
      kindBefore: 'lancegrass',
      tierBefore: 2,
    })
    expect(world.dew).toBe(1000 - 100)

    // A second upgrade 50 ticks on, while it still roots: the rooting starts again from the full time.
    log.push(...play(world, 49))
    expect(world.plants[0]!.rooting).toBe(ROOTING - 50)
    const second = world.tick
    log.push(...play(world, 1, { [second]: [upgrade(7, 0)] }))
    expect(world.plants[0]).toMatchObject({
      tier: 3,
      rooting: ROOTING - 1,
      rootingTotal: ROOTING,
      spentNow: 0,
      spentBefore: 160,
      tierBefore: 3,
    })
    expect(world.stats.upgrades).toBe(2)

    // It strikes again only when rooted: in the battle of tick T + R - 1, at its new tier.
    log.push(...play(world, ROOTING))
    const attacks = attacksIn(log)
    expect(attacks.map((a) => [a.tick, a.tier])).toEqual([
      [struck, 1],
      [second + ROOTING - 1, 3],
    ])

    // Nothing is sold or undone during the wave, and in the calm after it there is nothing to undo.
    expect(checkSell(world, 7, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 120,
      undo: false,
      becomes: null,
    })
    runUntil(world, (w) => w.phase === 'calm')
    expect(checkSell(world, 7, 0)).toEqual({
      ok: true,
      reason: null,
      refund: 120,
      undo: false,
      becomes: null,
    })
  })

  it('a slow plant upgraded mid-wave slows nobody until it has rooted: first on tick T + R', () => {
    const world = withPlant(lane({ waves: [wave('1S')] }), 'gumweed', 4, 1, 1)
    step(world, [CALL])
    runUntil(world, (w) => w.insects[0]!.slow === 0.5)
    const at = world.tick
    step(world, [upgrade(4, 1)])
    const bug = world.insects[0]!
    expect(bug.slow).toBe(1)
    for (let t = at + 1; t < at + ROOTING; t++) {
      step(world)
      expect(bug.slow).toBe(1)
    }
    expect(world.tick).toBe(at + ROOTING)
    expect(world.plants[0]!.rooting).toBe(0)
    step(world)
    // Rooted, and at the factor of its new tier.
    expect(bug.slow).toBe(0.4)
  })

  it('the level’s maxTier caps the upgrade, and an absent cap allows three (row 55)', () => {
    const reached = ([undefined, 3, 2, 1] as const).map((maxTier) => {
      const world = createWorld(lane(maxTier === undefined ? {} : { maxTier }))
      step(world, [place('lancegrass', 4, 1)])
      expect(topTier(world, 'lancegrass')).toBe(maxTier ?? 3)
      world.events.length = 0
      step(world, [upgrade(4, 1), upgrade(4, 1), upgrade(4, 1)])
      const refused = only(world.events, 'rejected').map((e) => e.reason)
      return [world.plants[0]!.tier, world.plants[0]!.spentNow, refused]
    })
    expect(reached).toEqual([
      [3, 160, ['top']],
      [3, 160, ['top']],
      [2, 100, ['cap', 'cap']],
      [1, 60, ['cap', 'cap', 'cap']],
    ])
  })

  it('a level that states a cap must state 1, 2 or 3', () => {
    for (const maxTier of [1, 2, 3] as const) expect(validateLevel(lane({ maxTier }))).toEqual([])
    expect(validateLevel(lane())).toEqual([])
    for (const wrong of [0, 4, 1.5, -1, NaN]) {
      const maxTier = wrong as LevelDef['maxTier']
      expect(validateLevel(lane({ maxTier })).join('\n')).toMatch(/maxTier/)
      expect(() => createWorld(lane({ maxTier }))).toThrow(/maxTier/)
    }
  })

  it('the cap only limits the upgrade command: placing and growing are as on any level (row 55)', () => {
    const world = createWorld(lane({ maxTier: 1 }))
    expect(checkPlace(world, 'coilvine', 4, 1).ok).toBe(true)
    step(world, [place('bramblet', 4, 1)])
    expect(checkGrow(world, 4, 1, 'coilvine')).toEqual({ ok: true, reason: null, cost: 65 })
    step(world, [grow(4, 1, 'coilvine')])
    expect(world.plants[0]).toMatchObject({ kind: 'coilvine', tier: 1 })
    expect(topTier(world, 'coilvine')).toBe(1)
    expect(topTier(world, 'rose' as PlantId)).toBe(0)
  })

  it('upgrading costs exactly the tiers bought: dew always equals startDew + dewEarned - dewSpent', () => {
    const world = createWorld(lane())
    step(world, [place('coilvine', 4, 1), place('gumweed', 6, 1), place('bramblet', 2, 1)])
    step(world, [upgrade(4, 1), upgrade(4, 1), upgrade(6, 1), grow(2, 1, 'lancegrass'), upgrade(2, 1)])
    expect(world.plants.map((p) => [p.kind, p.tier, p.spentNow])).toEqual([
      ['coilvine', 3, 75 + 45 + 115],
      ['gumweed', 2, 50 + 30],
      ['lancegrass', 2, 60 + 40],
    ])
    expect(world.stats.upgrades).toBe(4)
    expect(world.stats.dewSpent).toBe(235 + 80 + 100)
    expect(world.dew).toBe(1000 - world.stats.dewSpent)
  })
})
