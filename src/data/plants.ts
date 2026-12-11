import type { PlantDef, PlantId } from '../sim/types.ts'

/**
 * The plants. Each attacker is defined by the SHAPE it covers, so where it stands matters more than
 * what it costs. Numbers are tuned by the balance harness (src/bot); change them there-first.
 *
 * Tier 1 of each attacker is tuned by hand. Its tiers 2 and 3 are derived from tier 1 by
 * `deriveTiers(tiers[0], MVP_TIER_RULES[id])` (tiers.ts) and written here as plain numbers: retune a
 * tier 1 and derive again (the tier lint test fails until you do). The wall has one tier.
 *
 * Scatterpod, Hitchburr, Arrowleaf and Duskbloom carry their own three tiers, written by hand and held
 * to the tier lint only (no rule table derives them). Their numbers are first guesses, retuned with the
 * levels that first offer them.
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
  scatterpod: {
    id: 'scatterpod',
    name: 'Scatterpod',
    role: 'Mortar',
    blurb: 'Lobs pods over walls onto the fullest cell. A burst catches four bugs. Blind up close.',
    wall: false,
    tiers: [
      {
        cost: 100,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 22,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1,
          maxTargets: 4,
          travel: 0.6,
        },
        note: '',
      },
      {
        cost: 60,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 31,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1,
          maxTargets: 4,
          travel: 0.6,
        },
        note: 'Heavier pods',
      },
      {
        cost: 100,
        attack: {
          kind: 'shot',
          minRange: 2,
          maxRange: 4.5,
          damage: 31,
          interval: 2.2,
          target: 'fullest',
          wallsBlock: false,
          splash: 1.5,
          maxTargets: 6,
          travel: 0.6,
        },
        note: 'Wider burst, six bugs',
      },
    ],
  },
  hitchburr: {
    id: 'hitchburr',
    name: 'Hitchburr',
    role: 'Burr',
    blurb: 'Burrs a bug: each cell it walks costs it, armour or not, until the burr drops off.',
    wall: false,
    tiers: [
      {
        cost: 70,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1,
          targets: 1,
          target: 'toughest',
          hops: 0,
          cells: 16,
        },
        note: '',
      },
      {
        cost: 42,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1.4,
          targets: 1,
          target: 'toughest',
          hops: 0,
          cells: 16,
        },
        note: 'Sharper burrs',
      },
      {
        cost: 70,
        attack: {
          kind: 'burr',
          range: 1.5,
          interval: 0.8,
          perCell: 1.4,
          targets: 1,
          target: 'toughest',
          hops: 2,
          cells: 16,
        },
        note: 'Burrs hop on',
      },
    ],
  },
  arrowleaf: {
    id: 'arrowleaf',
    name: 'Arrowleaf',
    role: 'Sniper',
    blurb: 'A heavy dart at the toughest bug in sight, far off. Walls and rocks block its view.',
    wall: false,
    tiers: [
      {
        cost: 130,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 5.5,
          damage: 60,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: '',
      },
      {
        cost: 78,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 5.5,
          damage: 84,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: 'Heavier dart',
      },
      {
        cost: 140,
        attack: {
          kind: 'shot',
          minRange: 3,
          maxRange: 7,
          damage: 84,
          interval: 2.5,
          target: 'toughest',
          wallsBlock: true,
        },
        note: 'Sees 7 cells',
      },
    ],
  },
  duskbloom: {
    id: 'duskbloom',
    name: 'Duskbloom',
    role: 'Finisher',
    blurb: 'Stings the weakest bug in sight. Limping bugs (under half health) take double.',
    wall: false,
    tiers: [
      {
        cost: 110,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 12,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 2,
        },
        note: '',
      },
      {
        cost: 66,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 17,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 2,
        },
        note: 'Sharper stings',
      },
      {
        cost: 110,
        attack: {
          kind: 'shot',
          minRange: 0,
          maxRange: 2.5,
          damage: 17,
          interval: 0.8,
          target: 'weakest',
          wallsBlock: true,
          limp: 3,
        },
        note: 'Triple to the limping',
      },
    ],
  },
}

export const PLANT_IDS = Object.keys(PLANTS) as PlantId[]
