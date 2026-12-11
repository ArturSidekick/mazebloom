/**
 * CAMPAIGN data tests: what must hold for ANY campaign, however many levels it has and however they are
 * tuned. Nothing here names a shipping number except First Furrow's frozen facts, each marked with why.
 * Route-finding and the rules are tested on the frozen fixtures in src/sim (conformance.test.ts holds
 * the fixture beds' exact routes), so a retune or a new level never costs a round of test repair here.
 */
import { describe, expect, it } from 'vitest'
import { arrivalKey, createWorld, levelContents, levelLabel, validateLevel } from '../sim/index.ts'
import { DEFS } from './defs.ts'
import { AREAS, LEVELS, TAUGHT, levelById, wave } from './levels.ts'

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

  it('reads the letters of the ground insects: L Leafcutter Ant, N Nurse Ant, K Stink Bug, H Rhinoceros Beetle', () => {
    expect(wave('1L', '2N', '3K', '1H@4+2/E2').groups).toEqual([
      { insect: 'leafcutter', count: 1, spacing: 1, delay: 0, entrance: 0 },
      { insect: 'nurse', count: 2, spacing: 1, delay: 0, entrance: 0 },
      { insect: 'stink', count: 3, spacing: 1, delay: 0, entrance: 0 },
      { insect: 'rhino', count: 1, spacing: 4, delay: 2, entrance: 1 },
    ])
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
      const cheapest = Math.min(...level.plants.map((id) => DEFS.plants[id].tiers[0]!.cost))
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

describe('the level format: areas, tier cap, stars and arrivals', () => {
  it.each(LEVELS)('$id belongs to an area of AREAS', (level) => {
    expect(
      AREAS.map((a) => a.number),
      `${level.id}: area ${level.area}`,
    ).toContain(level.area)
  })

  it('every area of AREAS holds a level, and the first is open from the start', () => {
    for (const area of AREAS) {
      expect(
        LEVELS.some((l) => l.area === area.number),
        `area ${area.number} holds a level`,
      ).toBe(true)
    }
    const first = AREAS[0]
    expect(first, 'there is an area').toBeDefined()
    expect(first?.starsToOpen, 'the first area asks for no star').toBe(0)
    expect(first?.winsToOpen, 'the first area asks for no win').toBe(0)
  })

  it('labels each level by its area and its place in that area, in campaign order', () => {
    for (const area of AREAS) {
      LEVELS.filter((l) => l.area === area.number).forEach((level, i) => {
        expect(levelLabel(LEVELS, level.id), level.id).toBe(`${area.number}-${i + 1}`)
      })
    }
  })

  it.each(LEVELS)('$id states a tier cap of 1, 2 or 3', (level) => {
    expect([1, 2, 3], `${level.id}: maxTier`).toContain(level.maxTier)
  })

  it.each(LEVELS)('$id asks a Crisp its apple can give: a whole number in 1..appleBites', (level) => {
    expect(Number.isInteger(level.crispBites), `${level.id}: crispBites is whole`).toBe(true)
    expect(level.crispBites, `${level.id}: crispBites`).toBeGreaterThanOrEqual(1)
    expect(level.crispBites, `${level.id}: crispBites`).toBeLessThanOrEqual(level.appleBites)
  })

  it.each(LEVELS)('$id has a Dare', (level) => {
    expect(level.dare, `${level.id}: dare`).toBeDefined()
  })

  it.each(LEVELS)('$id lists as arrivals only what it contains, each once', (level) => {
    const contained = levelContents(level, DEFS).map(arrivalKey)
    const own = (level.arrivals ?? []).map(arrivalKey)
    for (const key of own) expect(contained, `${level.id}: arrival ${key}`).toContain(key)
    expect(new Set(own).size, `${level.id}: no arrival listed twice`).toBe(own.length)
  })

  // The data's own convention, not a contract rule: levels.md calls `arrivals` a level's "intended first
  // meeting", and validateCampaign does not refuse a key two levels list. A level designer who needs a
  // second listing (a thing re-introduced in a later area, say) changes this test, not validateCampaign.
  it('no thing has two first meetings: an arrival is listed by one level only', () => {
    const owners = new Map<string, string>()
    for (const level of LEVELS) {
      for (const key of (level.arrivals ?? []).map(arrivalKey)) {
        expect(owners.get(key), `${key} is an arrival of ${level.id}`).toBeUndefined()
        owners.set(key, level.id)
      }
    }
  })

  it('TAUGHT names levels of the campaign', () => {
    const ids = LEVELS.map((l) => l.id)
    for (const id of Object.keys(TAUGHT)) expect(ids, `TAUGHT names ${id}`).toContain(id)
  })
})
