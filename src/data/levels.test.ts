/**
 * CAMPAIGN data tests: what must hold for ANY campaign, however many levels it has and however they are
 * tuned. Nothing here names a shipping number except First Furrow's frozen facts, each marked with why.
 * Route-finding and the rules are tested on the frozen fixtures in src/sim (conformance.test.ts holds
 * the fixture beds' exact routes), so a retune or a new level never costs a round of test repair here.
 */
import { describe, expect, it } from 'vitest'
import { createWorld, validateLevel } from '../sim/index.ts'
import { DEFS } from './defs.ts'
import { LEVELS, levelById, wave } from './levels.ts'

describe('wave notation', () => {
  // These test the parser itself on strings written here, not any level's waves.
  it('reads count, type, spacing, delay and entrance', () => {
    expect(wave('6A@1.2').groups).toEqual([{ insect: 'ant', count: 6, spacing: 1.2, delay: 0, entrance: 0 }])
    expect(wave('5R@0.6+6').groups).toEqual([
      { insect: 'rove', count: 5, spacing: 0.6, delay: 6, entrance: 0 },
    ])
    expect(wave('16P@0.2/E2').groups).toEqual([
      { insect: 'aphid', count: 16, spacing: 0.2, delay: 0, entrance: 1 },
    ])
    expect(wave('1S+12').groups).toEqual([{ insect: 'shield', count: 1, spacing: 1, delay: 12, entrance: 0 }])
  })

  it('keeps groups in the order written', () => {
    expect(wave('2A', '3R', '1S').groups.map((g) => g.insect)).toEqual(['ant', 'rove', 'shield'])
  })

  it('refuses what it cannot read', () => {
    expect(() => wave('six ants')).toThrow()
    expect(() => wave('3X')).toThrow()
    expect(() => wave('3A@')).toThrow()
  })
})

describe('the campaign', () => {
  it('has at least one level, and no id is used twice', () => {
    expect(LEVELS.length, 'the campaign has levels').toBeGreaterThan(0)
    const ids = LEVELS.map((l) => l.id)
    const twice = ids.filter((id, i) => ids.indexOf(id) !== i)
    expect(twice, 'level ids used more than once').toEqual([])
  })

  it('finds every level by its id, and nothing for an unknown id', () => {
    for (const level of LEVELS) expect(levelById(level.id), level.id).toBe(level)
    expect(levelById('no-such-level')).toBeUndefined()
  })

  it('opens with First Furrow', () => {
    // Frozen: the tutorial runs on the first level and its hints point at First Furrow's cells.
    expect(LEVELS[0]?.id, 'the id of the first level').toBe('first-furrow')
  })

  it('First Furrow starts with one route of 8 steps', () => {
    // Frozen: First Furrow's terrain may not change (the tutorial points at its cells), so neither does
    // its opening trail, which the tutorial's first caption asks the player to block.
    const first = levelById('first-furrow')
    // (a guard, not an expect: it narrows the type, and its message names what is missing)
    if (!first) throw new Error('the campaign has no level "first-furrow"')
    const steps = createWorld(first, 1, DEFS).routes.map((r) => r.length - 1)
    expect(steps, 'first-furrow: steps of each opening route (its terrain is frozen)').toEqual([8])
  })

  it.each(LEVELS)('$id is a sound level by the shipping definitions', (level) => {
    const problems = validateLevel(level, DEFS)
    // the problems in the message itself, so a failure reads without expanding the diff
    expect(problems, `${level.id}: ${problems.join('; ')}`).toEqual([])
  })

  it.each(LEVELS)('$id starts with one route per entrance, each ending at the apple', (level) => {
    const world = createWorld(level, 1, DEFS)
    const apple = level.apple.y * level.cols + level.apple.x
    expect(world.routes, `${level.id}: one route per entrance`).toHaveLength(level.entrances.length)
    level.entrances.forEach((e, i) => {
      const route = world.routes[i]!
      expect(route[0], `${level.id}: route ${i + 1} starts at its entrance`).toBe(e.y * level.cols + e.x)
      expect(route[route.length - 1], `${level.id}: route ${i + 1} ends at the apple`).toBe(apple)
    })
  })

  it.each(LEVELS)(
    '$id offers only known plants and bonuses, a wall, and an affordable first plant',
    (level) => {
      const plants = Object.keys(DEFS.plants)
      const bonuses = Object.keys(DEFS.bonuses)
      for (const id of level.plants) expect(plants, `${level.id}: tray plant "${id}"`).toContain(id)
      for (const b of level.bonuses) expect(bonuses, `${level.id}: bonus "${b.id}"`).toContain(b.id)
      expect(
        level.plants.some((id) => DEFS.plants[id].wall),
        `${level.id}: the tray has a wall plant`,
      ).toBe(true)
      const cheapest = Math.min(...level.plants.map((id) => DEFS.plants[id].cost))
      expect(level.startDew, `${level.id}: start dew buys the cheapest plant`).toBeGreaterThanOrEqual(
        cheapest,
      )
    },
  )

  it.each(LEVELS)('$id has waves of known insects from its own entrances', (level) => {
    const insects = Object.keys(DEFS.insects)
    expect(level.waves.length, `${level.id}: has waves`).toBeGreaterThan(0)
    level.waves.forEach((w, wi) => {
      expect(w.groups.length, `${level.id}: wave ${wi + 1} has groups`).toBeGreaterThan(0)
      for (const g of w.groups) {
        const label = `${level.id}: wave ${wi + 1}`
        expect(insects, `${label} insect "${g.insect}"`).toContain(g.insect)
        expect(g.count, `${label} count`).toBeGreaterThanOrEqual(1)
        expect(g.entrance, `${label} entrance`).toBeGreaterThanOrEqual(0)
        expect(g.entrance, `${label} entrance`).toBeLessThan(level.entrances.length)
      }
    })
  })

  it('content tables are keyed by their own ids', () => {
    for (const [key, def] of Object.entries(DEFS.plants)) expect(def.id).toBe(key)
    for (const [key, def] of Object.entries(DEFS.insects)) expect(def.id).toBe(key)
    for (const [key, def] of Object.entries(DEFS.bonuses)) expect(def.id).toBe(key)
  })
})
