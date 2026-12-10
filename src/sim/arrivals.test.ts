/**
 * Arrival cards: what a level contains, the stop of each card, their order, and a level's label.
 * On levels drawn for the purpose: no world is built, the four helpers read a level and nothing else.
 */
import { describe, expect, it } from 'vitest'
import { arrivalKey, arrivalStops, levelContents, levelLabel } from './arrivals.ts'
import { TEST_CAMPAIGN, TEST_DEFS, TEST_LEVELS, wave } from './fixtures.ts'
import { drawLevel } from './testkit.ts'
import type { Arrival, LevelDef } from './types.ts'

/** The keys of a level's cards, in card order. */
const keys = (level: LevelDef) => levelContents(level, TEST_DEFS).map(arrivalKey)

/** The stop of each card by its key. */
const stops = (level: LevelDef) =>
  Object.fromEntries(arrivalStops(level, TEST_DEFS).map((entry) => [arrivalKey(entry.arrival), entry.stop]))

/** One row of trail; everything a test is about is stated in `over`. */
const strip = (over: Partial<LevelDef> = {}): LevelDef =>
  drawLevel(['E...A'], { plants: ['bramblet'], bonuses: [], allowRush: false, ...over })

describe('arrivalKey', () => {
  it('names a thing by its kind and its id', () => {
    const things: Arrival[] = [
      { kind: 'plant', id: 'lancegrass' },
      { kind: 'insect', id: 'shield' },
      { kind: 'bonus', id: 'spray' },
      { kind: 'feature', id: 'rush' },
    ]
    expect(things.map(arrivalKey)).toEqual([
      'plant:lancegrass',
      'insect:shield',
      'bonus:spray',
      'feature:rush',
    ])
  })
})

describe('what a level contains', () => {
  it('every plant and bonus of its tray, every species of its waves, and the features it uses', () => {
    const level = drawLevel(['E.=.A'], {
      plants: ['bramblet', 'coilvine'],
      bonuses: [{ id: 'fire', charges: 1 }],
      waves: [wave('2A', '1R'), wave('1S')],
      maxTier: 3,
      allowRush: true,
    })
    expect(keys(level)).toEqual([
      'plant:bramblet',
      'plant:coilvine',
      'bonus:fire',
      'insect:ant',
      'insect:rove',
      'insect:shield',
      'feature:paving',
      'feature:tier2',
      'feature:tier3',
      'feature:rush',
    ])
  })

  it('nothing the level does not use: no bonus, no paving, no rush, a tier cap of 1', () => {
    expect(keys(strip({ maxTier: 1 }))).toEqual(['plant:bramblet', 'insect:ant'])
  })

  it('a tier cap of 2 contains tier2 alone, a cap of 3 both tier features', () => {
    expect(keys(strip({ maxTier: 2 }))).toContain('feature:tier2')
    expect(keys(strip({ maxTier: 2 }))).not.toContain('feature:tier3')
    expect(keys(strip({ maxTier: 3 }))).toEqual(expect.arrayContaining(['feature:tier2', 'feature:tier3']))
  })

  it('an absent maxTier owes no tier card', () => {
    const level = strip()
    expect(level.maxTier).toBeUndefined()
    expect(keys(level)).toEqual(['plant:bramblet', 'insect:ant'])
  })

  it('paving anywhere in the terrain is the paving feature', () => {
    expect(keys(drawLevel(['E...A', '....='], { allowRush: false }))).toContain('feature:paving')
    expect(keys(drawLevel(['E...A', '..#.~'], { allowRush: false }))).not.toContain('feature:paving')
  })

  it('never the stars card, which belongs to the shell, even when a level lists it', () => {
    const level = strip({ arrivals: [{ kind: 'feature', id: 'stars' }] })
    expect(keys(level)).toEqual(['plant:bramblet', 'insect:ant'])
  })

  it('each key once, however often the waves send a species', () => {
    const level = strip({ waves: [wave('1A', '1R', '3A'), wave('2R', '1A')] })
    expect(keys(level)).toEqual(['plant:bramblet', 'insect:ant', 'insect:rove'])
  })

  it('levelContents is arrivalStops without the stops', () => {
    for (const level of TEST_LEVELS) {
      expect(levelContents(level, TEST_DEFS)).toEqual(
        arrivalStops(level, TEST_DEFS).map((entry) => entry.arrival),
      )
    }
  })
})

describe('the stop of each kind of thing', () => {
  const level = drawLevel(['E.=.A'], {
    plants: ['bramblet', 'lancegrass'],
    bonuses: [
      { id: 'spray', charges: 1 },
      { id: 'fire', charges: 1 },
    ],
    waves: [wave('1A'), wave('1A', '1R'), wave('1R'), wave('1S', '1A')],
    maxTier: 3,
    allowRush: true,
  })

  it('a plant, a bonus, paving and both tier features come before the first calm', () => {
    expect(stops(level)).toMatchObject({
      'plant:bramblet': 0,
      'plant:lancegrass': 0,
      'bonus:spray': 0,
      'bonus:fire': 0,
      'feature:paving': 0,
      'feature:tier2': 0,
      'feature:tier3': 0,
    })
  })

  it('a species comes before the first wave that sends it', () => {
    expect(stops(level)).toMatchObject({ 'insect:ant': 0, 'insect:rove': 1, 'insect:shield': 3 })
  })

  it('rush comes before the second wave, the first that can be rushed', () => {
    expect(stops(level)['feature:rush']).toBe(1)
  })

  it('every card has exactly one stop', () => {
    const all = arrivalStops(level, TEST_DEFS).map((entry) => arrivalKey(entry.arrival))
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('the order of the cards', () => {
  const level = drawLevel(['E.=.A'], {
    plants: ['bramblet', 'lancegrass', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 1 },
      { id: 'fire', charges: 1 },
    ],
    waves: [wave('1R', '1A'), wave('1S', '1A')],
    maxTier: 2,
    allowRush: true,
  })

  it('without own arrivals: tray plants, tray bonuses, species by wave and group, then the features', () => {
    expect(keys(level)).toEqual([
      'plant:bramblet',
      'plant:lancegrass',
      'plant:gumweed',
      'bonus:spray',
      'bonus:fire',
      'insect:rove',
      'insect:ant',
      'insect:shield',
      'feature:paving',
      'feature:tier2',
      'feature:rush',
    ])
  })

  it("the level's own arrivals come first, as listed, and keep their stops", () => {
    const own: Arrival[] = [
      { kind: 'insect', id: 'shield' },
      { kind: 'feature', id: 'rush' },
      { kind: 'plant', id: 'gumweed' },
    ]
    const withOwn = { ...level, arrivals: own }
    expect(keys(withOwn)).toEqual([
      'insect:shield',
      'feature:rush',
      'plant:gumweed',
      'plant:bramblet',
      'plant:lancegrass',
      'bonus:spray',
      'bonus:fire',
      'insect:rove',
      'insect:ant',
      'feature:paving',
      'feature:tier2',
    ])
    expect(stops(withOwn)).toEqual(stops(level))
  })

  it('an own arrival the level does not contain is skipped', () => {
    const own: Arrival[] = [
      { kind: 'plant', id: 'coilvine' },
      { kind: 'insect', id: 'aphid' },
      { kind: 'feature', id: 'tier3' },
      { kind: 'bonus', id: 'fire' },
    ]
    const withOwn = { ...level, arrivals: own }
    expect(keys(withOwn)[0]).toBe('bonus:fire')
    expect([...keys(withOwn)].sort()).toEqual([...keys(level)].sort())
  })

  it('an own arrival listed twice still appears once', () => {
    const own: Arrival[] = [
      { kind: 'bonus', id: 'fire' },
      { kind: 'bonus', id: 'fire' },
    ]
    const all = keys({ ...level, arrivals: own })
    expect(all.filter((key) => key === 'bonus:fire')).toEqual(['bonus:fire'])
    expect(all).toHaveLength(keys(level).length)
  })
})

describe('the helpers are pure', () => {
  it('read a frozen level and frozen definitions, and answer the same twice', () => {
    // TEST_LEVELS and TEST_DEFS are deeply frozen: a helper that wrote to either would throw here.
    for (const level of TEST_LEVELS) {
      expect(arrivalStops(level, TEST_DEFS)).toEqual(arrivalStops(level, TEST_DEFS))
    }
  })

  it('hand out no object of the level', () => {
    const own: Arrival = { kind: 'plant', id: 'bramblet' }
    const level = strip({ arrivals: [own] })
    const first = arrivalStops(level, TEST_DEFS)[0]!
    expect(first.arrival).toEqual(own)
    expect(first.arrival).not.toBe(own)
  })
})

describe('levelLabel', () => {
  it('is the area and the place within it: "1-1" to "2-5" on the test campaign', () => {
    expect(TEST_CAMPAIGN.map((level) => levelLabel(TEST_CAMPAIGN, level.id))).toEqual([
      '1-1',
      '1-2',
      '1-3',
      '1-4',
      '1-5',
      '2-1',
      '2-2',
      '2-3',
      '2-4',
      '2-5',
    ])
  })

  it("is '' for an id that is not in the list", () => {
    expect(levelLabel(TEST_CAMPAIGN, 'nowhere')).toBe('')
    expect(levelLabel([], 'a1')).toBe('')
  })

  it('counts places in the order given, whatever lies between the levels of an area', () => {
    const [a1, a2, , , , b1] = TEST_CAMPAIGN
    const mixed = [b1!, a1!, a2!]
    expect(mixed.map((level) => levelLabel(mixed, level.id))).toEqual(['2-1', '1-1', '1-2'])
  })

  it('a level that joins an area later moves the labels behind it', () => {
    const [a1, a2] = TEST_CAMPAIGN
    const joined = [a1!, { ...a1!, id: 'new' }, a2!]
    expect(levelLabel(joined, 'new')).toBe('1-2')
    expect(levelLabel(joined, a2!.id)).toBe('1-3')
  })
})
