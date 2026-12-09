import type { BonusDef, BonusId } from '../sim/types.ts'

/** One-off helpers dragged from the tray onto the field. Charges are scarce; they are never bought. */
export const BONUSES: Record<BonusId, BonusDef> = {
  spray: {
    id: 'spray',
    name: 'Bug Spray',
    blurb: 'A lingering cloud that drifts over walls. Best dropped across the folds of a maze.',
    effect: { kind: 'cloud', radius: 1.75, duration: 6, dps: 15 },
  },
  fire: {
    id: 'fire',
    name: 'Fire',
    blurb: 'A struck match. Flames race along the trail and bugs that flee stay alight.',
    effect: { kind: 'burn', cells: 9, duration: 4, dps: 30, ablazeDuration: 2, ablazeDps: 10 },
  },
}

export const BONUS_IDS = Object.keys(BONUSES) as BonusId[]
