import type { InsectDef, InsectId } from '../sim/types.ts'

/** The insects. Each one pressures a different part of a defence. */
export const INSECTS: Record<InsectId, InsectDef> = {
  ant: {
    id: 'ant',
    name: 'Garden Ant',
    blurb: 'Steady and numerous. Tests whether your lines cover the trail.',
    hp: 27,
    speed: 1.2,
    bounty: 2,
    bites: 1,
    armour: 0,
    size: 0.5,
  },
  rove: {
    id: 'rove',
    name: 'Rove Beetle',
    blurb: 'Fast and frail. Slips past short lines and slow plants.',
    hp: 18,
    speed: 2.6,
    bounty: 2,
    bites: 1,
    armour: 0,
    size: 0.55,
  },
  shield: {
    id: 'shield',
    name: 'Shield Bug',
    blurb: 'Slow and armoured: shrugs 6 off every hit. Needs heavy blows, spray or fire.',
    hp: 120,
    speed: 0.8,
    bounty: 8,
    bites: 3,
    armour: 6,
    size: 0.7,
  },
  aphid: {
    id: 'aphid',
    name: 'Aphid',
    blurb: 'Tiny, and never alone. A pack swamps anything that hits one bug at a time.',
    hp: 8,
    speed: 1.5,
    bounty: 1,
    bites: 1,
    armour: 0,
    size: 0.3,
  },
}

export const INSECT_IDS = Object.keys(INSECTS) as InsectId[]
