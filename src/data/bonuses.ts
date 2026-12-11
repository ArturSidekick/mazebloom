import type { BonusDef, BonusId } from '../sim/types.ts'

/** One-off helpers dragged from the tray onto the field. Charges are scarce; they are never bought. */
export const BONUSES: Record<BonusId, BonusDef> = {
  spray: {
    id: 'spray',
    name: 'Bug Spray',
    blurb: 'A lingering cloud that drifts over walls. Best dropped across the folds of a maze.',
    effect: { kind: 'cloud', radius: 1.75, duration: 4, dps: 15 },
  },
  fire: {
    id: 'fire',
    name: 'Fire',
    blurb: 'A struck match. Flames race along the trail and bugs that flee stay alight.',
    effect: { kind: 'burn', cells: 6, duration: 4, dps: 30, ablazeDuration: 2, ablazeDps: 10 },
  },
  // The Watering Can must slow harder than any sap: validateCampaign holds its factor below every tier of
  // every slow plant.
  can: {
    id: 'can',
    name: 'Watering Can',
    // "Most": the Rhinoceros Beetle is never slowed, mud included.
    blurb: 'Turns a three-by-three patch to mud. Most bugs wade through at 30% of their speed.',
    effect: { kind: 'mud', size: 3, duration: 8, factor: 0.3 },
  },
  tea: {
    id: 'tea',
    name: 'Compost Tea',
    blurb: 'A plant and its neighbours attack twice as fast for a while. Wilted ones perk up.',
    effect: { kind: 'haste', duration: 8, rate: 2 },
  },
  whistle: {
    id: 'whistle',
    name: 'Bird Whistle',
    blurb: 'A blackbird swoops on the bug nearest the drop: a heavy peck, armour or not.',
    effect: { kind: 'strike', radius: 1.5, damage: 250, target: 'nearest' },
  },
}

export const BONUS_IDS = Object.keys(BONUSES) as BonusId[]
