/**
 * The tiers of the MVP attackers, and the tier lint. Lands in slice 0 as src/data/tiers.ts.
 *
 * Tier 1 of an MVP plant IS its shipping attack and price on the day the slice lands (the owner's
 * ruling): nothing here names those numbers. Tiers 2 and 3 are DERIVED from that live tier 1 by the
 * rule table below, once, when the slice lands and again whenever tier 1 is retuned; the result is
 * written into src/data/plants.ts as plain numbers, like all data. `deriveTiers` is the derivation;
 * `lintTiers` is the bound the result must keep, and it runs on the live data in a unit test
 * (tier-lint.md). The new plants (plants.new.ts) carry their own three tiers and are held to the same
 * lint.
 *
 * Headless and pure, under the sim's rules: only + - * /, Math.floor/min/max.
 */
import type { PlantAttack, PlantTier } from '../sim/types.ts'

/** The lint's weights. Harness constants and first guesses, not balance: a retune never touches them. */
export const LINT = {
  /** The most insects one attack is credited with. */
  heads: 6,
  /** The share of its life an insect is taken to spend limping. */
  limpLife: 0.5,
  /** A hop is worth this share of a fresh burr. */
  hop: 0.25,
  /** The cells a burr that never wears off is credited with. */
  foreverCells: 30,
  /** Slack for the comparison of two real numbers. */
  epsilon: 1e-9,
} as const

/** Cells whose centre lies between `min` and `max` cells from a cell's centre (that cell itself when min is 0). */
export function bandCells(min: number, max: number): number {
  const reach = Math.floor(max)
  let cells = 0
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const d2 = dx * dx + dy * dy
      if (d2 >= min * min && d2 <= max * max) cells += 1
    }
  }
  return cells
}

/**
 * What an attack can do, as one number: its rate of damage (or of delay) times the cells it reaches.
 * A proxy: it cannot see sight lines, trail shape or the other plants. It catches an upgrade that is
 * plainly better than planting again; the balance gates prove the rest by play.
 */
export function tierWorth(attack: PlantAttack): number {
  switch (attack.kind) {
    case 'none':
      return 0
    case 'line':
      return ((attack.damage * Math.min(attack.maxTargets, LINT.heads)) / attack.interval) * attack.range
    case 'ring':
      return (attack.damage * Math.min(attack.targets, LINT.heads)) / attack.interval
    case 'slow':
      // the cells of its preview: every other cell whose centre is within the radius
      return (1 / attack.factor - 1) * (bandCells(0, attack.radius) - 1)
    case 'shot': {
      const hits = attack.splash ? Math.min(attack.maxTargets ?? LINT.heads, LINT.heads) : 1
      const limp = 1 + ((attack.limp ?? 1) - 1) * LINT.limpLife
      return ((attack.damage * hits * limp) / attack.interval) * bandCells(attack.minRange, attack.maxRange)
    }
    case 'burr': {
      const cells = attack.cells ?? LINT.foreverCells
      const heads = Math.min(attack.targets, LINT.heads)
      return ((attack.perCell * cells * heads) / attack.interval) * (1 + attack.hops * LINT.hop)
    }
  }
}

/** Math.ceil is not in the sim's vocabulary; this is the same number. */
function ceil(value: number): number {
  return -Math.floor(-value)
}

/**
 * The least whole price of the step `from` -> `to` that keeps the lint: the worth the step adds, per
 * dew, may not exceed the worth per dew of tier 1. Never under 1 dew.
 */
export function minStepCost(tier1: PlantTier, from: PlantAttack, to: PlantAttack): number {
  const perDew = tierWorth(tier1.attack) / tier1.cost
  const gain = tierWorth(to) - tierWorth(from)
  if (gain <= 0 || perDew <= 0) return 1
  return Math.max(1, ceil(gain / perDew - LINT.epsilon))
}

/**
 * THE LINT. For every tier above the first: the worth it adds per dew of its price is at most the worth
 * per dew of tier 1 ("a tier may cost more per effect than planting again, never less"), and it adds
 * some worth at all. Returns one line per problem; empty = sound.
 */
export function lintTiers(name: string, tiers: readonly PlantTier[]): string[] {
  const problems: string[] = []
  const first = tiers[0]
  if (first === undefined) return [`${name}: no tier`]
  for (let t = 1; t < tiers.length; t++) {
    const below = tiers[t - 1]!
    const tier = tiers[t]!
    const gain = tierWorth(tier.attack) - tierWorth(below.attack)
    if (!(gain > 0)) problems.push(`${name} tier ${t + 1}: adds no worth`)
    const least = minStepCost(first, below.attack, tier.attack)
    if (tier.cost < least)
      problems.push(`${name} tier ${t + 1}: costs ${tier.cost}, the lint asks for ${least} or more`)
  }
  return problems
}

/** One step of the rule table: how a tier differs from the tier below it. */
export interface TierRule {
  /** The step's price as a share of the tier-1 price, rounded to whole dew (half up). */
  costShare: number
  /** PlantTier.note of the tier this step reaches. */
  note: string
  /** Multiplied into the attack. A damage is then rounded to a whole number (half up), a factor to hundredths. */
  times?: { damage?: number; factor?: number }
  /** Added to the attack. */
  plus?: { range?: number; targets?: number; radius?: number }
}

/**
 * THE RULE TABLE: tier 2, then tier 3, of the three MVP attackers. (Bramblet, the wall, has one tier.)
 * The owner's fixed points are in it: Coilvine's tier 3 costs about 115 at a tier-1 price of 75
 * (share 1.53), Gumweed's tier 3 has radius 2 at a tier-1 radius of 1.5 (plus 0.5).
 */
export const MVP_TIER_RULES = {
  lancegrass: [
    { costShare: 0.6, note: 'Sharper blade', times: { damage: 1.4 } },
    { costShare: 1, note: 'Longer blade', plus: { range: 2 } },
  ],
  coilvine: [
    { costShare: 0.6, note: 'Heavier lash', times: { damage: 1.4 } },
    { costShare: 1.53, note: 'Lashes two bugs', plus: { targets: 1 } },
  ],
  gumweed: [
    { costShare: 0.6, note: 'Stickier sap', times: { factor: 0.8 } },
    { costShare: 1, note: 'Sap spreads wider', plus: { radius: 0.5 } },
  ],
} as const satisfies Record<string, readonly [TierRule, TierRule]>

function round(value: number, step: number): number {
  return Math.floor(value / step + 0.5) * step
}

/** The attack one rule step makes of `attack`. A kind the rule has no word for is left as it is. */
export function applyRule(attack: PlantAttack, rule: TierRule): PlantAttack {
  switch (attack.kind) {
    case 'line':
      return {
        ...attack,
        damage: round(attack.damage * (rule.times?.damage ?? 1), 1),
        range: attack.range + (rule.plus?.range ?? 0),
      }
    case 'ring':
      return {
        ...attack,
        damage: round(attack.damage * (rule.times?.damage ?? 1), 1),
        targets: attack.targets + (rule.plus?.targets ?? 0),
      }
    case 'slow':
      return {
        ...attack,
        // rounded to hundredths, written so that 0.5 * 0.8 gives 0.4 and not 0.4000000001
        factor: Math.floor(attack.factor * (rule.times?.factor ?? 1) * 100 + 0.5) / 100,
        radius: attack.radius + (rule.plus?.radius ?? 0),
      }
    default:
      return attack
  }
}

/**
 * Tier 1 as given, then one tier per rule. A step's price is its share of the tier-1 price, raised to
 * the lint's minimum where the share would undercut it: the derived tiers pass lintTiers by
 * construction, whatever tier 1 is retuned to.
 */
export function deriveTiers(tier1: PlantTier, rules: readonly TierRule[]): PlantTier[] {
  const tiers: PlantTier[] = [tier1]
  for (const rule of rules) {
    const below = tiers[tiers.length - 1]!
    const attack = applyRule(below.attack, rule)
    const cost = Math.max(round(tier1.cost * rule.costShare, 1), minStepCost(tier1, below.attack, attack))
    tiers.push({ cost, attack, note: rule.note })
  }
  return tiers
}
