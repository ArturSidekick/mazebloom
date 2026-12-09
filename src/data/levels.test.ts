import { describe, expect, it } from 'vitest'
import { createWorld, validateLevel } from '../sim/index.ts'
import { BONUSES } from './bonuses.ts'
import { INSECTS } from './insects.ts'
import { LEVELS, levelById, wave } from './levels.ts'
import { PLANTS } from './plants.ts'

describe('wave notation', () => {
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
  it('has three levels with unique ids, found by id', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(['first-furrow', 'twin-burrows', 'rockery'])
    for (const level of LEVELS) expect(levelById(level.id)).toBe(level)
    expect(levelById('nowhere')).toBeUndefined()
  })

  it.each(LEVELS)('$name is a sound level', (level) => {
    expect(validateLevel(level)).toEqual([])
  })

  it.each([
    ['first-furrow', [8]],
    ['twin-burrows', [13, 13]],
    ['rockery', [15, 15]],
  ])('%s starts with routes of %j steps', (id, steps) => {
    const world = createWorld(levelById(id)!)
    expect(world.routes.map((r) => r.length - 1)).toEqual(steps)
  })

  it.each(LEVELS)('$name only uses known content, and can afford a first plant', (level) => {
    for (const id of level.plants) expect(PLANTS[id].id).toBe(id)
    for (const b of level.bonuses) expect(BONUSES[b.id].id).toBe(b.id)
    for (const w of level.waves) for (const g of w.groups) expect(INSECTS[g.insect].id).toBe(g.insect)
    expect(level.plants.some((id) => PLANTS[id].wall)).toBe(true)
    expect(level.startDew).toBeGreaterThanOrEqual(Math.min(...level.plants.map((id) => PLANTS[id].cost)))
  })

  it('content tables are keyed by their own ids', () => {
    for (const [key, def] of Object.entries(PLANTS)) expect(def.id).toBe(key)
    for (const [key, def] of Object.entries(INSECTS)) expect(def.id).toBe(key)
    for (const [key, def] of Object.entries(BONUSES)) expect(def.id).toBe(key)
  })
})
