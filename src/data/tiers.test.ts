/**
 * The tier lint (gate L, tier-lint.md): "a tier may cost more per effect than planting again, never
 * less". Tests 1 to 3 of tier-lint.md, section 4 (the first block) read the shipping plants by purpose
 * and derive every expectation from them; tests 4 and 5 (the blocks "the derivation is safe" and "the
 * measure", the lint's own edges among them) run on made-up values. No test names a shipping number.
 */
import { describe, expect, it } from 'vitest'
import type { PlantAttack, PlantTier } from '../sim/types.ts'
import { PLANTS } from './plants.ts'
import { bandCells, deriveTiers, lintTiers, minStepCost, MVP_TIER_RULES, tierWorth } from './tiers.ts'
import type { TierRule } from './tiers.ts'

const MVP_ATTACKERS = Object.keys(MVP_TIER_RULES) as (keyof typeof MVP_TIER_RULES)[]

describe('the tier lint on the shipping plants', () => {
  it.each(Object.values(PLANTS))('$id: no tier pays better per dew than planting again', (plant) => {
    const problems = lintTiers(plant.id, plant.tiers)
    expect(problems, problems.join('; ')).toEqual([])
  })

  it.each(Object.values(PLANTS).filter((plant) => !plant.wall))(
    '$id: the lint judges it by a real worth, every tier above none',
    (plant) => {
      // A worth of 0 (a kind the measure has no case for) would make the bound vacuous: 0 per dew.
      plant.tiers.forEach((tier, t) => {
        const worth = tierWorth(tier.attack)
        expect(Number.isFinite(worth), `${plant.id} tier ${t + 1}: a finite worth`).toBe(true)
        expect(worth, `${plant.id} tier ${t + 1}: a worth above 0`).toBeGreaterThan(0)
      })
    },
  )

  it.each(MVP_ATTACKERS)('%s: tiers 2 and 3 are the derivation from the live tier 1', (id) => {
    const tiers = PLANTS[id].tiers
    const first = tiers[0]
    if (!first) throw new Error(`${id} has no tier`)
    // tier for tier: price, attack and note
    expect(tiers, `${id}: derive again from tier 1 and write the result into plants.ts`).toEqual(
      deriveTiers(first, MVP_TIER_RULES[id]),
    )
  })

  it.each(Object.values(PLANTS))(
    '$id: a wall has one tier, and every price is whole dew, 1 or more',
    (plant) => {
      if (plant.wall) expect(plant.tiers, `${plant.id}: a wall has one tier`).toHaveLength(1)
      plant.tiers.forEach((tier, t) => {
        expect(Number.isInteger(tier.cost), `${plant.id} tier ${t + 1}: a whole price`).toBe(true)
        expect(tier.cost, `${plant.id} tier ${t + 1}: a price of 1 dew or more`).toBeGreaterThanOrEqual(1)
      })
    },
  )

  it.each(Object.values(PLANTS))(
    '$id: tier 1 has no note, and every later tier says what it adds',
    (plant) => {
      // PlantTier.note is the upgrade button's line: '' for tier 1, one short line for each step after it.
      // The rule table writes it for the MVP attackers; the hand-written tiers must keep it as well.
      plant.tiers.forEach((tier, t) => {
        if (t === 0) expect(tier.note, `${plant.id} tier 1: no note`).toBe('')
        else expect(tier.note.trim(), `${plant.id} tier ${t + 1}: a note for its upgrade`).not.toBe('')
      })
    },
  )

  it('every attacker of the rule table is a shipping plant with three tiers', () => {
    for (const id of MVP_ATTACKERS) {
      expect(PLANTS[id].tiers, `${id}: tier 1 and one tier per rule`).toHaveLength(
        MVP_TIER_RULES[id].length + 1,
      )
    }
  })
})

describe('the derivation is safe', () => {
  it('a step whose share undercuts the least price is raised to it, and the result passes the lint', () => {
    // Made-up rules and a made-up tier 1, so that no retune of MVP_TIER_RULES moves this test: a range
    // of 1 grows to 3, which is worth far more than 0.2 of the price, so the share undercuts the bound.
    const tier1: PlantTier = {
      cost: 12,
      attack: { kind: 'line', damage: 8, range: 1, interval: 1, maxTargets: 2 },
      note: '',
    }
    const rules: TierRule[] = [{ costShare: 0.2, note: 'Far', plus: { range: 2 } }]
    const tiers = deriveTiers(tier1, rules)
    // worth 16 at 12 dew is 4/3 per dew; range 3 is worth 48, a gain of 32: no less than 24 dew, not 2
    expect(tiers[1]).toEqual({
      cost: 24,
      attack: { kind: 'line', damage: 8, range: 3, interval: 1, maxTargets: 2 },
      note: 'Far',
    })
    expect(lintTiers('made-up', tiers)).toEqual([])
    // where the share is above the bound, the share stands
    const dear = deriveTiers(tier1, [{ costShare: 3, note: 'Far', plus: { range: 2 } }])
    expect(dear[1]?.cost).toBe(36)
  })

  it('the rule table derives tiers that pass the lint from a cheap, strong made-up tier 1 of each kind', () => {
    const line: PlantTier = {
      cost: 5,
      attack: { kind: 'line', damage: 40, range: 1, interval: 0.5, maxTargets: 3 },
      note: '',
    }
    const slow: PlantTier = { cost: 2, attack: { kind: 'slow', radius: 1.2, factor: 0.9 }, note: '' }
    const ring: PlantTier = {
      cost: 3,
      attack: { kind: 'ring', damage: 50, interval: 0.5, targets: 2 },
      note: '',
    }
    const cases: [string, PlantTier, keyof typeof MVP_TIER_RULES][] = [
      ['made-up line', line, 'lancegrass'],
      ['made-up slow', slow, 'gumweed'],
      ['made-up ring', ring, 'coilvine'],
    ]
    for (const [name, tier1, id] of cases) {
      const tiers = deriveTiers(tier1, MVP_TIER_RULES[id])
      expect(tiers, name).toHaveLength(MVP_TIER_RULES[id].length + 1)
      expect(lintTiers(name, tiers), name).toEqual([])
    }
  })

  it('a step that costs less than the least price is refused, with the plant, the tier and both prices', () => {
    const tier1: PlantTier = {
      cost: 27,
      attack: { kind: 'line', damage: 9, range: 3, interval: 1, maxTargets: 2 },
      note: '',
    }
    const stronger: PlantAttack = { kind: 'line', damage: 13, range: 3, interval: 1, maxTargets: 2 }
    // worth 54 at 27 dew is 2 per dew; the step adds 24, so it may cost no less than 12
    expect(minStepCost(tier1, tier1.attack, stronger)).toBe(12)
    expect(lintTiers('x', [tier1, { cost: 12, attack: stronger, note: '' }])).toEqual([])
    expect(lintTiers('x', [tier1, { cost: 11, attack: stronger, note: '' }])).toEqual([
      'x tier 2: costs 11, the lint asks for 12 or more',
    ])
  })

  it('the least price is rounded up to whole dew, never down', () => {
    const tier1: PlantTier = {
      cost: 30,
      attack: { kind: 'line', damage: 12, range: 5, interval: 1, maxTargets: 2 },
      note: '',
    }
    const stronger: PlantAttack = { kind: 'line', damage: 17, range: 5, interval: 1, maxTargets: 2 }
    // worth 120 at 30 dew is 4 per dew; the step adds 50, which is 12.5 dew: no less than 13
    expect(minStepCost(tier1, tier1.attack, stronger)).toBe(13)
    expect(lintTiers('w', [tier1, { cost: 13, attack: stronger, note: '' }])).toEqual([])
    expect(lintTiers('w', [tier1, { cost: 12, attack: stronger, note: '' }])).toEqual([
      'w tier 2: costs 12, the lint asks for 13 or more',
    ])
  })

  it('a step that adds no worth is refused', () => {
    const tier1: PlantTier = { cost: 45, attack: { kind: 'slow', radius: 2.5, factor: 0.7 }, note: '' }
    const problems = lintTiers('y', [tier1, { ...tier1, cost: 100 }])
    expect(problems).toContain('y tier 2: adds no worth')
  })

  it('a tier 3 that adds no worth over tier 2 is refused, though it adds worth over tier 1', () => {
    const tier1: PlantTier = { cost: 45, attack: { kind: 'slow', radius: 2.5, factor: 0.7 }, note: '' }
    const tier2: PlantTier = { cost: 100, attack: { kind: 'slow', radius: 2.5, factor: 0.6 }, note: '' }
    const problems = lintTiers('z', [tier1, tier2, { ...tier2 }])
    expect(problems).toContain('z tier 3: adds no worth')
    expect(problems).not.toContain('z tier 2: adds no worth')
  })
})

describe('the measure', () => {
  it('bandCells counts the cells whose centre lies within the band', () => {
    expect(bandCells(0, 1.5)).toBe(9)
    expect(bandCells(0, 2)).toBe(13)
    expect(bandCells(0, 0)).toBe(1)
    // a band that leaves out the centre: the 13 cells within 2, less the one at 0
    expect(bandCells(1, 2)).toBe(12)
  })

  it('tierWorth of one made-up attack of each kind is the number worked out by hand', () => {
    expect(tierWorth({ kind: 'none' })).toBe(0)
    // damage 7 x min(2, 6) heads / 1 s x range 3
    expect(tierWorth({ kind: 'line', damage: 7, range: 3, interval: 1, maxTargets: 2 })).toBe(42)
    // the heads cap at 6: damage 5 x 6 / 0.5 s x range 2
    expect(tierWorth({ kind: 'line', damage: 5, range: 2, interval: 0.5, maxTargets: 10 })).toBe(120)
    // damage 28 x min(2, 6) / 0.8 s
    expect(tierWorth({ kind: 'ring', damage: 28, interval: 0.8, targets: 2 })).toBeCloseTo(70, 9)
    // the heads cap at 6 for a ring too: damage 5 x 6 / 0.5 s
    expect(tierWorth({ kind: 'ring', damage: 5, interval: 0.5, targets: 10 })).toBe(60)
    // (1 / 0.8 - 1) x (21 - 1) other cells within radius 2.5
    expect(tierWorth({ kind: 'slow', radius: 2.5, factor: 0.8 })).toBe(5)
  })

  it('tierWorth of a made-up shot is the number worked out by hand: splash, heads and limp', () => {
    const shot = {
      kind: 'shot',
      minRange: 1,
      maxRange: 2,
      damage: 10,
      interval: 2,
      target: 'fullest',
      wallsBlock: false,
    } as const
    // without a splash one bug is hit: damage 10 x 1 / 2 s x the 12 cells from 1 to 2
    expect(tierWorth(shot)).toBe(60)
    // a burst of up to 3 bugs: 10 x 3 / 2 x 12
    expect(tierWorth({ ...shot, splash: 1, maxTargets: 3 })).toBe(180)
    // a burst with no cap, or a cap past the heads, is credited with 6 bugs: 10 x 6 / 2 x 12
    expect(tierWorth({ ...shot, splash: 1 })).toBe(360)
    expect(tierWorth({ ...shot, splash: 1, maxTargets: 10 })).toBe(360)
    // maxTargets without a splash still hits one bug
    expect(tierWorth({ ...shot, maxTargets: 3 })).toBe(60)
    // limp 3 counts for half a life: x (1 + (3 - 1) x 0.5) = x 2. Damage 6 x 1 x 2 / 1 s x the 9 cells within 1.5
    const sting = { ...shot, minRange: 0, maxRange: 1.5, damage: 6, interval: 1, target: 'weakest' } as const
    expect(tierWorth({ ...sting, limp: 3 })).toBe(108)
    // no limp, or a limp of 1, is no bonus
    expect(tierWorth(sting)).toBe(54)
    expect(tierWorth({ ...sting, limp: 1 })).toBe(54)
    // travel and wallsBlock do not enter the measure
    expect(tierWorth({ ...sting, travel: 0.5, wallsBlock: true })).toBe(54)
  })

  it('tierWorth of a made-up burr is the number worked out by hand: cells, heads and hops', () => {
    const burr = {
      kind: 'burr',
      range: 1.5,
      interval: 0.5,
      perCell: 2,
      targets: 1,
      target: 'toughest',
      hops: 0,
      cells: 5,
    } as const
    // 2 a cell x 5 cells x 1 bug / 0.5 s
    expect(tierWorth(burr)).toBe(20)
    // two hops add a quarter of a fresh burr each: x 1.5
    expect(tierWorth({ ...burr, hops: 2 })).toBe(30)
    // a burr that never wears off is credited with 30 cells: 2 x 30 x 1 / 0.5
    expect(tierWorth({ ...burr, cells: undefined })).toBe(120)
    // the heads cap at 6: 2 x 5 x 6 / 0.5; the reach does not enter the measure
    expect(tierWorth({ ...burr, targets: 9, range: 3 })).toBe(120)
  })
})
