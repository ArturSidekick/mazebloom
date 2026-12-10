import type { PlantDef, PlantId } from '../sim/types.ts'

/**
 * The plants. Each attacker is defined by the SHAPE it covers, so where it stands matters more than
 * what it costs. Numbers are tuned by the balance harness (src/bot); change them there-first.
 *
 * Tier 1 of each attacker is tuned by hand. Its tiers 2 and 3 are derived from tier 1 by
 * `deriveTiers(tiers[0], MVP_TIER_RULES[id])` (tiers.ts) and written here as plain numbers: retune a
 * tier 1 and derive again (the tier lint test fails until you do). The wall has one tier.
 */
export const PLANTS: Record<PlantId, PlantDef> = {
  bramblet: {
    id: 'bramblet',
    name: 'Bramblet',
    role: 'Wall',
    blurb: 'A cheap hedge. Bends the trail, and can grow into any attacker later.',
    wall: true,
    tiers: [{ cost: 10, attack: { kind: 'none' }, note: '' }],
  },
  lancegrass: {
    id: 'lancegrass',
    name: 'Lancegrass',
    role: 'Piercer',
    blurb: 'Thrusts a blade down its row or column and skewers the first three bugs in line.',
    wall: false,
    tiers: [
      { cost: 60, attack: { kind: 'line', damage: 10, range: 4, interval: 1.0, maxTargets: 3 }, note: '' },
      {
        cost: 36,
        attack: { kind: 'line', damage: 14, range: 4, interval: 1.0, maxTargets: 3 },
        note: 'Sharper blade',
      },
      {
        cost: 60,
        attack: { kind: 'line', damage: 14, range: 6, interval: 1.0, maxTargets: 3 },
        note: 'Longer blade',
      },
    ],
  },
  coilvine: {
    id: 'coilvine',
    name: 'Coilvine',
    role: 'Bruiser',
    blurb: 'One heavy lash at the toughest bug in the eight cells around it. Loves a U-turn.',
    wall: false,
    tiers: [
      { cost: 75, attack: { kind: 'ring', damage: 26, interval: 1.4, targets: 1 }, note: '' },
      { cost: 45, attack: { kind: 'ring', damage: 36, interval: 1.4, targets: 1 }, note: 'Heavier lash' },
      { cost: 115, attack: { kind: 'ring', damage: 36, interval: 1.4, targets: 2 }, note: 'Lashes two bugs' },
    ],
  },
  gumweed: {
    id: 'gumweed',
    name: 'Gumweed',
    role: 'Slower',
    blurb: 'Sticky sap halves the speed of every bug near it. Deals no damage.',
    wall: false,
    tiers: [
      { cost: 50, attack: { kind: 'slow', radius: 1.5, factor: 0.5 }, note: '' },
      { cost: 30, attack: { kind: 'slow', radius: 1.5, factor: 0.4 }, note: 'Stickier sap' },
      { cost: 50, attack: { kind: 'slow', radius: 2, factor: 0.4 }, note: 'Sap spreads wider' },
    ],
  },
}

export const PLANT_IDS = Object.keys(PLANTS) as PlantId[]
