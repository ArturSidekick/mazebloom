import type { PlantDef, PlantId } from '../sim/types.ts'

/**
 * The plants. Each attacker is defined by the SHAPE it covers, so where it stands matters more than
 * what it costs. Numbers are tuned by the balance harness (src/bot); change them there-first.
 */
export const PLANTS: Record<PlantId, PlantDef> = {
  bramblet: {
    id: 'bramblet',
    name: 'Bramblet',
    role: 'Wall',
    blurb: 'A cheap hedge. Bends the trail, and can grow into any attacker later.',
    cost: 10,
    wall: true,
    attack: { kind: 'none' },
  },
  lancegrass: {
    id: 'lancegrass',
    name: 'Lancegrass',
    role: 'Piercer',
    blurb: 'Thrusts a blade down its row or column and skewers the first three bugs in line.',
    cost: 60,
    wall: false,
    attack: { kind: 'line', damage: 10, range: 4, interval: 1.0, maxTargets: 3 },
  },
  coilvine: {
    id: 'coilvine',
    name: 'Coilvine',
    role: 'Bruiser',
    blurb: 'One heavy lash at the toughest bug in the eight cells around it. Loves a U-turn.',
    cost: 75,
    wall: false,
    attack: { kind: 'ring', damage: 28, interval: 1.4, targets: 1 },
  },
  gumweed: {
    id: 'gumweed',
    name: 'Gumweed',
    role: 'Slower',
    blurb: 'Sticky sap halves the speed of every bug near it. Deals no damage.',
    cost: 50,
    wall: false,
    attack: { kind: 'slow', radius: 1.5, factor: 0.5 },
  },
}

export const PLANT_IDS = Object.keys(PLANTS) as PlantId[]
