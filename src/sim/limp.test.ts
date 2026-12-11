import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import { isLimping, step } from './index.ts'
import { createWorld, drawLevel, only, runUntil } from './testkit.ts'
import type { GameDefs, Insect, PlantId, SimEvent, WaveDef, World } from './types.ts'

/** A straight walk along row 1, with row 0 to build on. */
const lane = (...groups: string[]) => drawLevel(['.........', 'E.......A'], { waves: [wave(...groups)] })

/** A world with one ant on the field. */
function withAnt(defs: GameDefs = TEST_DEFS): World {
  const world = createWorld(lane('1A'), 1, defs)
  step(world, [{ type: 'call' }])
  return world
}

describe('Limp: isLimping at the share', () => {
  it('limps only below the share of its maximum: at exactly the share it does not', () => {
    const world = withAnt()
    const ant = world.insects[0]!
    const share = ant.maxHp * TEST_RULES.limpShare
    expect(isLimping(world, ant)).toBe(false)
    ant.hp = share
    expect(isLimping(world, ant)).toBe(false)
    ant.hp = share - 0.001
    expect(isLimping(world, ant)).toBe(true)
  })

  it('reads the share from the world`s own rules and the insect`s own maximum', () => {
    const world = withAnt({ ...TEST_DEFS, rules: { ...TEST_DEFS.rules, limpShare: 0.9 } })
    const ant = world.insects[0]!
    ant.hp = ant.maxHp * 0.8
    expect(isLimping(world, ant)).toBe(true)
    // A wave's hpScale raises the maximum, and with it the line.
    ant.maxHp *= 2
    ant.hp = ant.maxHp * 0.95
    expect(isLimping(world, ant)).toBe(false)
  })
})

describe('the events of a line attack', () => {
  it('an attack is made from the plant`s centre and fires no shot; its hits are never limp hits', () => {
    const world = createWorld(lane('1A'))
    step(world, [{ type: 'place', plant: 'lancegrass', x: 4, y: 0 }, { type: 'call' }])
    let attack = only(world.events, 'attack')
    if (attack.length === 0) {
      runUntil(world, (_, events) => {
        attack = only(events, 'attack')
        return attack.length > 0
      })
    }
    expect(attack[0]).toMatchObject({ kind: 'lancegrass', x: 4.5, y: 0.5, shot: -1, travel: 0 })
    const hits = only(world.events, 'hit')
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) expect(hit.limp).toBe(false)
  })
})

/** An open bed with the eight-plant tray; `plants` placed in calm, then the wave called. */
function arena(plants: [PlantId, number, number][], ...groups: string[]): World {
  return arenaOn(plants, wave(...groups))
}

/** The same, with the wave given whole (an hpScale, say). */
function arenaOn(plants: [PlantId, number, number][], waveDef: WaveDef): World {
  const level = drawLevel(['E........', '.........', '.........', '.........', '........A'], {
    plants: [
      'bramblet',
      'lancegrass',
      'coilvine',
      'gumweed',
      'scatterpod',
      'hitchburr',
      'arrowleaf',
      'duskbloom',
    ],
    waves: [waveDef],
  })
  const world = createWorld(level)
  step(world, [...plants.map(([plant, x, y]) => ({ type: 'place' as const, plant, x, y })), { type: 'call' }])
  expect(only(world.events, 'rejected')).toEqual([])
  expect(only(world.events, 'attack')).toEqual([])
  world.events.length = 0
  return world
}

/** Parks insect `i` on the centre of (x, y) with `hp` left: with from === to it stays there for a while. */
function park(world: World, i: number, x: number, y: number, hp: number): Insect {
  const insect = world.insects[i]!
  insect.from = insect.to = insect.cell = y * world.cols + x
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  insect.hp = hp
  return insect
}

function hitsOfNextTick(world: World): Extract<SimEvent, { type: 'hit' }>[] {
  world.events.length = 0
  step(world)
  return only(world.events, 'hit')
}

describe('Limp: the multiplier of a shot', () => {
  it('is applied before armour: max(1, damage * limp - armour) (row 90)', () => {
    const world = arena([['duskbloom', 6, 2]], '1S@0')
    // Half a Shield Bug is 60: at 59 it limps. 12 * 2 - 6 = 18, not (12 - 6) * 2 = 12.
    park(world, 0, 7, 2, 59)
    expect(hitsOfNextTick(world)).toEqual([
      { type: 'hit', insect: 0, plant: 0, x: 7.5, y: 2.5, damage: 18, blocked: 6, limp: true },
    ])
    expect(world.insects[0]!.hp).toBe(59 - 18)
  })

  it('a bug at or above the share takes the plain hit', () => {
    const world = arena([['duskbloom', 6, 2]], '1S@0')
    park(world, 0, 7, 2, 60)
    expect(hitsOfNextTick(world)).toMatchObject([{ damage: 6, blocked: 6, limp: false }])
  })

  it('is re-judged at every hit: an earlier hit of the same tick makes the next one a limp hit', () => {
    const world = arena(
      [
        ['duskbloom', 6, 2],
        ['duskbloom', 6, 3],
      ],
      '1A@0',
    )
    // Half an ant is 13.5. The first sting takes 15 to 3; the second finds it limping.
    park(world, 0, 7, 2, 15)
    expect(hitsOfNextTick(world).map((h) => [h.plant, h.damage, h.limp])).toEqual([
      [0, 12, false],
      [1, 24, true],
    ])
    // Only hp that was there is counted: 12, then the 3 it had left.
    expect(world.stats.damageBySource.plant).toBe(15)
  })

  it('the share is of the insect`s own maximum: on an hpScale 2 wave an ant limps where an unscaled one would not', () => {
    const world = arenaOn([['duskbloom', 6, 2]], { ...wave('1A@0'), hpScale: 2 })
    const share = TEST_RULES.limpShare
    const species = TEST_DEFS.insects.ant.hp
    const ant = world.insects[0]!
    expect(ant.maxHp).toBe(species * 2)
    // Above half the species' hp, below half its own maximum.
    const hp = (species * share + ant.maxHp * share) / 2
    park(world, 0, 7, 2, hp)
    expect(hp).toBeGreaterThan(species * share)
    expect(isLimping(world, ant)).toBe(true)
    const sting = TEST_DEFS.plants.duskbloom.tiers[0]!.attack as { damage: number; limp: number }
    expect(hitsOfNextTick(world)).toMatchObject([
      { insect: ant.id, damage: sting.damage * sting.limp - TEST_DEFS.insects.ant.armour, limp: true },
    ])
  })

  it('a multiplier of 1 is no multiplier: written or left out, the hit is plain and not a limp hit', () => {
    const def = TEST_DEFS.plants.duskbloom
    const defs: GameDefs = {
      ...TEST_DEFS,
      plants: {
        ...TEST_DEFS.plants,
        duskbloom: { ...def, tiers: def.tiers.map((t) => ({ ...t, attack: { ...t.attack, limp: 1 } })) },
      },
    }
    const level = drawLevel(['E........', '.........', '.........', '.........', '........A'], {
      plants: ['duskbloom'],
      waves: [wave('1S@0')],
    })
    const world = createWorld(level, 1, defs)
    step(world, [{ type: 'place', plant: 'duskbloom', x: 6, y: 2 }, { type: 'call' }])
    // A limping Shield Bug (20 of 120): 12 - 6, as for any shot without a multiplier.
    park(world, 0, 7, 2, 20)
    expect(isLimping(world, world.insects[0]!)).toBe(true)
    expect(hitsOfNextTick(world)).toMatchObject([{ damage: 6, blocked: 6, limp: false }])
  })

  it('a line, a ring and a shot without a multiplier deal the same to the limping (row 89)', () => {
    const world = arena(
      [
        ['lancegrass', 4, 1],
        ['coilvine', 4, 3],
        ['arrowleaf', 8, 0],
      ],
      '3S@0',
    )
    // Three limping Shield Bugs (under 60 of 120): in the lance's arm, in the ring, in the dart's band.
    park(world, 0, 4, 2, 20)
    park(world, 1, 3, 4, 20)
    park(world, 2, 5, 0, 20)
    const hits = hitsOfNextTick(world)
    expect(hits.length).toBeGreaterThanOrEqual(3)
    for (const hit of hits) expect(hit).toMatchObject({ limp: false, blocked: 6 })
    const dealt = (plant: number) => hits.filter((h) => h.plant === plant).map((h) => h.damage)
    const attack = (plant: PlantId) => TEST_DEFS.plants[plant].tiers[0]!.attack as { damage: number }
    expect(dealt(0)).toEqual([attack('lancegrass').damage - 6])
    expect(new Set(dealt(1))).toEqual(new Set([attack('coilvine').damage - 6]))
    expect(dealt(2)).toEqual([attack('arrowleaf').damage - 6])
  })
})
