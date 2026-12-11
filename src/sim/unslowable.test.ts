/**
 * Unslowable (step b; interaction row 5): immune to sap and mud, and only to those. Each test plays a
 * Shield Bug given the ability beside the same game with a plain one, so whatever differs is the
 * ability's doing.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { BonusId, Command, GameDefs, LevelDef, PlantId, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const bonus = (id: BonusId, x: number, y: number): Command => ({ type: 'bonus', bonus: id, x, y })

/** Shield Bugs of 5000 hp, plain or unslowable. */
const shieldDefs = (unslowable: boolean): GameDefs => ({
  ...TEST_DEFS,
  insects: {
    ...TEST_DEFS.insects,
    shield: {
      ...TEST_DEFS.insects.shield,
      hp: 5000,
      abilities: unslowable ? [{ kind: 'unslowable' }] : [],
    },
  },
})

const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(['............', 'E..........A', '............'], {
    bonuses: [
      { id: 'can', charges: 2 },
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 2 },
      { id: 'whistle', charges: 2 },
    ],
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'hitchburr'],
    waves: [wave('1S')],
    appleBites: 99,
    ...over,
  })

/** The same game twice: plain and unslowable, `ticks` battle ticks, commands by battle tick. */
function twins(calm: Command[], ticks: number, during: Record<number, Command[]> = {}): [World, World] {
  return [false, true].map((unslowable) => {
    const world = createWorld(bed(), 1, shieldDefs(unslowable))
    step(world, calm)
    step(world, [CALL])
    for (let t = 0; t < ticks; t++) step(world, during[t] ?? [])
    return world
  }) as [World, World]
}

describe('unslowable: immune to sap and mud (row 5)', () => {
  it('sap: the Gumweed holds a plain bug back, never the unslowable one', () => {
    const [plain, immune] = twins([place('gumweed', 2, 0)], 120)
    expect(plain.insects[0]!.walked).toBeLessThan(immune.insects[0]!.walked)
    const speed = TEST_DEFS.insects.shield.speed
    expect(immune.insects[0]!.walked).toBeCloseTo((121 * speed) / 60, 10)
    expect(immune.insects[0]!.slow).toBe(1)
  })

  it('mud: the Watering Can holds a plain bug back, never the unslowable one', () => {
    const [plain, immune] = twins([], 120, { 0: [bonus('can', 1, 1)] })
    expect(only(immune.events, 'rejected')).toEqual([])
    expect(plain.insects[0]!.slow).toBeLessThan(1)
    expect(immune.insects[0]!.slow).toBe(1)
    expect(plain.insects[0]!.walked).toBeLessThan(immune.insects[0]!.walked)
  })

  it('sap and mud together: still its own speed', () => {
    const [plain, immune] = twins([place('gumweed', 1, 0)], 60, { 0: [bonus('can', 1, 1)] })
    expect(plain.insects[0]!.slow).toBeLessThan(0.5)
    expect(immune.insects[0]!.slow).toBe(1)
  })
})

describe('unslowable: and only to those (row 5)', () => {
  it('burned, sprayed, struck, burred and hit like anyone: the same hp lost as a plain bug walking as fast', () => {
    // No slow anywhere, so both walk alike and everything that lands lands alike.
    const calm = [place('lancegrass', 3, 0), place('coilvine', 5, 2), place('hitchburr', 2, 2)]
    const during = { 0: [bonus('fire', 1, 1)], 200: [bonus('spray', 4, 1)], 400: [bonus('whistle', 5, 1)] }
    const [plain, immune] = twins(calm, 600, during)
    for (const world of [plain, immune]) expect(only(world.events, 'rejected')).toEqual([])
    const a = plain.insects[0]!
    const b = immune.insects[0]!
    expect(b.hp).toBe(a.hp)
    expect(b.walked).toBe(a.walked)
    expect(immune.stats.damageBySource).toEqual(plain.stats.damageBySource)
    for (const source of ['plant', 'fire', 'spray', 'strike', 'burr'] as const) {
      expect(immune.stats.damageBySource[source], source).toBeGreaterThan(0)
    }
  })

  it('healed like anyone', () => {
    const [plain, immune] = [false, true].map((unslowable) => {
      const world = createWorld(bed({ waves: [wave('1S@0', '1N@0')] }), 1, shieldDefs(unslowable))
      step(world, [CALL])
      world.insects[0]!.hp -= 100
      step(world)
      return world
    })
    expect(immune!.insects[0]!.healedBy).toBe(1)
    expect(immune!.insects[0]!.hp).toBe(plain!.insects[0]!.hp)
  })
})
