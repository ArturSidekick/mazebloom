/**
 * Heal (step d; interaction rows 31 to 36, 111 to 114, 122). The Nurse Ant of TEST_DEFS mends the three
 * most hurt others within 1.5 cells, 8 hp a second each. The bugs here stand still (from = to) on a bed
 * with no plants, so nothing but what a test does touches their hp.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { abilityOf, isLimping, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, GameDefs, Insect, InsectAbility, LevelDef, World } from './types.ts'

const HEAL = abilityOf(TEST_DEFS.insects.nurse, 'heal')!
const PER_TICK = HEAL.perSecond * TICK_DT
const CALL: Command = { type: 'call' }

const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(['..........', '..........', 'E........A', '..........', '..........'], {
    bonuses: [
      { id: 'whistle', charges: 5 },
      { id: 'spray', charges: 5 },
      { id: 'fire', charges: 5 },
    ],
    appleBites: 99,
    ...over,
  })

/** Defs where Garden Ants and Shield Bugs carry the abilities given. */
const withAbilities = (ant: InsectAbility[], shield: InsectAbility[] = []): GameDefs => ({
  ...TEST_DEFS,
  insects: {
    ...TEST_DEFS.insects,
    ant: { ...TEST_DEFS.insects.ant, abilities: ant },
    shield: { ...TEST_DEFS.insects.shield, abilities: shield },
  },
})

/**
 * Starts a wave of the groups given, all out at once, then stands each bug still where `at` puts it,
 * by id, at its centre (x + 0.5, y + 0.5).
 */
function field(groups: string[], at: [number, number][], defs: GameDefs = TEST_DEFS, over = {}): World {
  const world = createWorld(bed({ waves: [{ ...wave(...groups) }], ...over }), 1, defs)
  step(world, [CALL])
  expect(world.insects).toHaveLength(at.length)
  world.insects.forEach((insect, i) => stand(world, insect, at[i]![0], at[i]![1]))
  return world
}

function stand(world: World, insect: Insect, x: number, y: number): void {
  const cell = y * world.cols + x
  insect.from = insect.to = insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
}

/** Shield Bugs and Nurse Ants of 1000 hp, to take a strike, a fire and a cloud and live. */
const TOUGH: GameDefs = {
  ...TEST_DEFS,
  insects: {
    ...TEST_DEFS.insects,
    shield: { ...TEST_DEFS.insects.shield, hp: 1000 },
    nurse: { ...TEST_DEFS.insects.nurse, hp: 1000 },
  },
}

const hp = (world: World) => world.insects.map((i) => i.hp)
const healedBy = (world: World) => world.insects.map((i) => i.healedBy)

describe('heal: the most hurt in reach, up to the cap (rows 111, 113)', () => {
  it('mends the three most hurt others within the radius, maxHp - hp first, then the lower id', () => {
    // Nurse 0 on (4,2); ants 1..5 around her, ant 6 two cells off.
    const world = field(
      ['1N@0', '6A@0'],
      [
        [4, 2],
        [4, 1],
        [5, 2],
        [3, 2],
        [4, 3],
        [5, 3],
        [6, 2],
      ],
    )
    const max = world.insects[1]!.maxHp
    const missing = [0, 3, 10, 10, 1, 12, 20]
    world.insects.forEach((i, k) => (i.hp = i.maxHp - missing[k]!))
    step(world)
    // In reach: 1 (3), 2 (10), 3 (10), 4 (1), 5 (12, (1, 1) away). Ant 6 is out of reach.
    expect(healedBy(world)).toEqual([-1, -1, 0, 0, -1, 0, -1])
    expect(hp(world)).toEqual([
      world.insects[0]!.maxHp,
      max - 3,
      max - 10 + PER_TICK,
      max - 10 + PER_TICK,
      max - 1,
      max - 12 + PER_TICK,
      max - 20,
    ])
    expect(world.stats.healed).toBeCloseTo(3 * PER_TICK, 12)
  })

  it('an unhurt insect never takes a place, and the healer never heals itself', () => {
    const world = field(
      ['1N@0', '2A@0'],
      [
        [4, 2],
        [4, 1],
        [5, 2],
      ],
    )
    world.insects[0]!.hp -= 5
    world.insects[2]!.hp -= 1
    step(world)
    expect(healedBy(world)).toEqual([-1, -1, 0])
    expect(world.insects[0]!.hp).toBe(world.insects[0]!.maxHp - 5)
  })

  it('hp missing, not the share: a Shield Bug down 40 before an Ant down 20 (row 113)', () => {
    const defs = withAbilities([])
    const nurse = { ...defs.insects.nurse, abilities: [{ ...HEAL, maxTargets: 1 }] }
    const world = field(
      ['1N@0', '1A@0', '1S@0'],
      [
        [4, 2],
        [4, 1],
        [5, 2],
      ],
      { ...defs, insects: { ...defs.insects, nurse } },
    )
    world.insects[1]!.hp -= 20
    world.insects[2]!.hp -= 40
    step(world)
    expect(healedBy(world)).toEqual([-1, -1, 0])
  })

  it('judged again every tick on the hp as it finds it: the mended catch up and the order changes', () => {
    const defs = withAbilities([])
    const nurse = { ...defs.insects.nurse, abilities: [{ ...HEAL, maxTargets: 1 }] }
    const world = field(
      ['1N@0', '2A@0'],
      [
        [4, 2],
        [4, 1],
        [5, 2],
      ],
      { ...defs, insects: { ...defs.insects, nurse } },
    )
    world.insects[1]!.hp -= 10
    world.insects[2]!.hp -= 10 + PER_TICK / 2
    step(world)
    expect(healedBy(world)).toEqual([-1, -1, 0])
    step(world)
    expect(healedBy(world)).toEqual([-1, 0, -1])
  })

  it('capped at maxHp: what it restores is only what was missing (row 31)', () => {
    const world = field(
      ['1N@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    world.insects[1]!.hp -= PER_TICK / 4
    step(world)
    expect(world.insects[1]!.hp).toBe(world.insects[1]!.maxHp)
    expect(world.stats.healed).toBeCloseTo(PER_TICK / 4, 12)
    expect(healedBy(world)).toEqual([-1, 0])
  })

  it('what a healer restores is not scaled by hpScale; the cap, maxHp, is (row 114)', () => {
    const world = createWorld(bed({ waves: [{ ...wave('1N@0', '1A@0'), hpScale: 3 }] }))
    step(world, [CALL])
    stand(world, world.insects[0]!, 4, 2)
    stand(world, world.insects[1]!, 4, 1)
    const ant = world.insects[1]!
    expect(ant.maxHp).toBe(3 * TEST_DEFS.insects.ant.hp)
    ant.hp = ant.maxHp - 50
    step(world)
    expect(ant.hp).toBe(ant.maxHp - 50 + PER_TICK)
  })

  it('healedBy is set afresh every tick: -1 on whoever was not mended in it', () => {
    const world = field(
      ['1N@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    world.insects[1]!.hp -= 2 * PER_TICK
    step(world)
    expect(healedBy(world)).toEqual([-1, 0])
    step(world)
    expect(healedBy(world)).toEqual([-1, 0])
    step(world)
    expect(healedBy(world)).toEqual([-1, -1])
  })
})

describe('heal + heal (rows 36, 112)', () => {
  it('healers act strongest first; the weaker picks its own most hurt among those left', () => {
    // The ant heals 4 a second, two at a time; the nurse (8 a second) acts first though her id is higher.
    const defs = withAbilities([{ kind: 'heal', radius: 1.5, perSecond: 4, maxTargets: 2 }])
    const world = field(
      ['1A@0', '1N@0', '5S@0'],
      [
        [4, 2],
        [5, 2],
        [4, 1],
        [5, 1],
        [4, 3],
        [5, 3],
        [6, 2],
      ],
      defs,
    )
    // The ant (0) reaches 2, 3, 4, 5 and the nurse; the nurse (1) reaches 2..6 and the ant.
    const missing = [0, 0, 50, 40, 30, 20, 60]
    world.insects.forEach((i, k) => (i.hp = i.maxHp - missing[k]!))
    step(world)
    // Nurse: 6 (60), 2 (50), 3 (40). Ant, among those left in its reach: 4 (30), 5 (20).
    expect(healedBy(world)).toEqual([-1, -1, 1, 1, 0, 0, 1])
    const max = world.insects[2]!.maxHp
    expect(hp(world).slice(2)).toEqual([
      max - 50 + PER_TICK,
      max - 40 + PER_TICK,
      max - 30 + 4 * TICK_DT,
      max - 20 + 4 * TICK_DT,
      max - 60 + PER_TICK,
    ])
  })

  it('equal healers act by the lower id; nobody is mended twice in a tick', () => {
    const world = field(
      ['2N@0', '1S@0'],
      [
        [4, 2],
        [5, 2],
        [4, 1],
      ],
    )
    world.insects[2]!.hp -= 30
    step(world)
    expect(healedBy(world)).toEqual([-1, -1, 0])
    expect(world.insects[2]!.hp).toBe(world.insects[2]!.maxHp - 30 + PER_TICK)
  })

  it('two healers heal each other', () => {
    const world = field(
      ['2N@0'],
      [
        [4, 2],
        [5, 2],
      ],
    )
    world.insects[0]!.hp -= 5
    world.insects[1]!.hp -= 5
    step(world)
    expect(healedBy(world)).toEqual([1, 0])
    expect(hp(world)).toEqual(world.insects.map((i) => i.maxHp - 5 + PER_TICK))
  })
})

describe('heal and the rest of the tick (rows 31 to 35, 122)', () => {
  it('a strike lands before the heal: a struck bug at full hp is mended in the same tick (row 31)', () => {
    const world = field(
      ['1N@0', '1S@0'],
      [
        [4, 2],
        [4, 1],
      ],
      TOUGH,
    )
    const shield = world.insects[1]!
    // The whistle takes the nearest to (4,1): the Shield Bug on it.
    step(world, [{ type: 'bonus', bonus: 'whistle', x: 4, y: 1 }])
    const struck = only(world.events, 'strike')
    expect(struck).toHaveLength(1)
    expect(shield.hp).toBe(shield.maxHp - struck[0]!.damage + PER_TICK)
    expect(shield.healedBy).toBe(0)
  })

  it('a healer killed earlier in the tick heals nobody; a bug killed earlier is not healed back (row 35)', () => {
    const world = field(
      ['1N@0', '1A@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
        [6, 2],
      ],
    )
    world.insects[1]!.hp -= 5
    // The whistle at (4,2) takes the nurse.
    world.insects[0]!.hp = 1
    step(world, [{ type: 'bonus', bonus: 'whistle', x: 4, y: 2 }])
    expect(only(world.events, 'died').map((e) => e.insect)).toEqual([0])
    expect(world.insects[0]?.id).not.toBe(0)
    expect(world.stats.healed).toBe(0)

    // A second nurse beside an ant struck dead in the same tick.
    const two = field(
      ['1N@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    two.insects[1]!.hp = 1
    step(two, [{ type: 'bonus', bonus: 'whistle', x: 4, y: 1 }])
    expect(only(two.events, 'died').map((e) => e.insect)).toEqual([1])
    expect(two.stats.healed).toBe(0)
  })

  it('a healer struck dead heals nobody while another healer lives beside it (row 35)', () => {
    // Two equal Nurses, (4,2) and (5,2), both in reach of the four hurt ants around them. The struck one
    // has the lower id: were the dead to heal, it would take the first turn and the three most hurt.
    const world = field(
      ['2N@0', '4A@0'],
      [
        [4, 2],
        [5, 2],
        [4, 1],
        [5, 1],
        [4, 3],
        [5, 3],
      ],
    )
    const missing = [0, 0, 2, 4, 6, 8]
    world.insects.forEach((i, k) => (i.hp = i.maxHp - missing[k]!))
    const ants = world.insects.slice(2)
    const max = ants[0]!.maxHp
    // The whistle at (4,2) takes the Nurse standing on it.
    step(world, [{ type: 'bonus', bonus: 'whistle', x: 4, y: 2 }])
    expect(only(world.events, 'died').map((e) => e.insect)).toEqual([0])
    // The living Nurse (1) mends its three most hurt; the least hurt is left. Nobody names the dead one.
    expect(world.insects.map((i) => [i.id, i.healedBy])).toEqual([
      [1, -1],
      [2, -1],
      [3, 1],
      [4, 1],
      [5, 1],
    ])
    expect(ants.map((i) => i.hp)).toEqual([
      max - 2,
      max - 4 + PER_TICK,
      max - 6 + PER_TICK,
      max - 8 + PER_TICK,
    ])
    expect(world.stats.healed).toBeCloseTo(3 * PER_TICK, 12)
  })

  it('heal comes after the burr and before the spray: at the cap the order is the outcome (row 31)', () => {
    const world = field(
      ['1N@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    const ant = world.insects[1]!
    const start = ant.maxHp - 0.05
    ant.hp = start
    Object.assign(ant, { burr: 1, burrLeft: -1, burrTotal: -1, burrHops: 0, burrKind: 'hitchburr' })
    step(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }])
    expect([ant.healedBy, ant.inSpray, ant.burr]).toEqual([0, true, 1])
    const spray = TEST_DEFS.bonuses.spray.effect
    if (spray.kind !== 'cloud') throw new Error('the spray is a cloud')
    // The burr (step c) takes burr * d, the heal (d) fills up to maxHp, the cloud (e) takes its share of
    // that. Spray first would leave the heal room to make up for it.
    const burred = start - 1 * (TEST_DEFS.insects.ant.speed * 1 * TICK_DT)
    expect(ant.hp).toBe(Math.min(ant.maxHp, burred + PER_TICK) - spray.dps * TICK_DT)
    expect(ant.hp).toBe(ant.maxHp - spray.dps * TICK_DT)
  })

  it('healing above the limp share ends the limp: it is judged afresh at every hit (row 34)', () => {
    const world = field(
      ['1N@0', '1A@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    const ant = world.insects[1]!
    const share = ant.maxHp * world.defs.rules.limpShare
    ant.hp = share - PER_TICK / 2
    expect(isLimping(world, ant)).toBe(true)
    step(world)
    expect(ant.hp).toBeCloseTo(share + PER_TICK / 2, 12)
    expect(isLimping(world, ant)).toBe(false)
  })

  it('heal leaves burn, spray and burr as they are: both simply add and subtract (rows 32, 33)', () => {
    const world = field(
      ['1N@0', '1S@0'],
      [
        [4, 2],
        [4, 1],
      ],
      TOUGH,
    )
    const shield = world.insects[1]!
    shield.hp -= 60
    Object.assign(shield, { burr: 1, burrLeft: -1, burrTotal: -1, burrHops: 0, burrKind: 'hitchburr' })
    step(world, [{ type: 'bonus', bonus: 'fire', x: 4, y: 1 }])
    // Bonuses wait out a cooldown between drops: the cloud follows as soon as it may.
    for (let t = 0; t < 600; t++) {
      world.events.length = 0
      step(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }])
      if (only(world.events, 'bonusUsed').length > 0) break
    }
    expect(only(world.events, 'bonusUsed')).toHaveLength(1)
    const before = shield.hp
    const nurse = world.insects[0]!
    const nurseBefore = nurse.hp
    const s = world.stats.damageBySource
    const taken = s.fire + s.spray + s.burr
    step(world)
    expect(shield.healedBy).toBe(0)
    expect([shield.inFire, shield.inSpray, shield.ablaze > 0, shield.burr]).toEqual([true, true, true, 1])
    // It has walked on meanwhile (a bug stood still keeps walking once it reaches its centre): the burr
    // charges its cells, the fire and the cloud take what they always take (the nurse in them too, and
    // nobody heals her), and the heal adds.
    expect(s.burr).toBeGreaterThan(0)
    const dealt = s.fire + s.spray + s.burr - taken - (nurseBefore - nurse.hp)
    expect(shield.hp).toBeCloseTo(before + PER_TICK - dealt, 12)
  })

  it('hp healed and taken again is counted as damage again: the ledger holds (row 122)', () => {
    const world = field(
      ['1N@0', '1S@0'],
      [
        [4, 2],
        [4, 1],
      ],
    )
    const spawned = world.insects.reduce((sum, i) => sum + i.maxHp, 0)
    for (let t = 0; t < 120; t++) {
      step(world, t % 30 === 0 ? [{ type: 'bonus', bonus: 'spray', x: 4, y: 1 }] : [])
    }
    expect(world.stats.healed).toBeGreaterThan(0)
    const s = world.stats.damageBySource
    const dealt = s.plant + s.spray + s.fire + s.burr + s.strike
    const alive = world.insects.reduce((sum, i) => sum + Math.max(0, i.hp), 0)
    expect(dealt).toBeCloseTo(spawned + world.stats.healed - alive, 6)
  })
})
