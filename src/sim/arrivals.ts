/**
 * Arrival cards: what a level contains, the stop each card falls on, and a level's label.
 *
 * Pure functions of a level and the definitions. They live in the sim because two parties must agree on
 * them and neither may import the other: the shell, which shows the cards, and validateCampaign in
 * src/data, which holds a level's own arrivals to them. step and createWorld never call them.
 */
import type { Arrival, GameDefs, LevelDef } from './types.ts'

/** "plant:lancegrass", "insect:shield", "bonus:spray", "feature:rush": the key the save remembers. */
export function arrivalKey(a: Arrival): string {
  return `${a.kind}:${a.id}`
}

/**
 * Everything the level contains, each with its stop: 0 = before the first calm, n >= 1 = before the wave
 * with index n. In card order: the level's own `arrivals` first, as listed (those it does not contain
 * are skipped); then the tray (plants, then bonuses), the species by the first wave that sends them
 * (within a wave by group), and the features paving, tier2, tier3, rush. Each key appears once.
 *
 * 'stars' is never contained: that card belongs to the shell.
 */
export function arrivalStops(level: LevelDef, defs: GameDefs): { stop: number; arrival: Arrival }[] {
  // Nothing of a level's contents hangs on the definitions yet. The parameter is the contract's: a
  // species that is born is read from them once insects have abilities.
  void defs
  // A Map keeps the order things were first met in, which is the card order of the rule.
  const found = new Map<string, { stop: number; arrival: Arrival }>()
  const add = (arrival: Arrival, stop: number) => {
    // Waves are read in order, so the first meeting of a species is its earliest stop.
    const key = arrivalKey(arrival)
    if (!found.has(key)) found.set(key, { stop, arrival })
  }
  for (const id of level.plants) add({ kind: 'plant', id }, 0)
  for (const bonus of level.bonuses) add({ kind: 'bonus', id: bonus.id }, 0)
  level.waves.forEach((wave, index) => {
    for (const group of wave.groups) add({ kind: 'insect', id: group.insect }, index)
  })
  if (level.terrain.some((row) => row.includes('='))) add({ kind: 'feature', id: 'paving' }, 0)
  // An absent maxTier is a test level without a cap: it owes no tier card.
  if (level.maxTier !== undefined && level.maxTier >= 2) add({ kind: 'feature', id: 'tier2' }, 0)
  if (level.maxTier === 3) add({ kind: 'feature', id: 'tier3' }, 0)
  // The first wave cannot be rushed, so the rule is met before the second.
  if (level.allowRush) add({ kind: 'feature', id: 'rush' }, 1)

  const stops: { stop: number; arrival: Arrival }[] = []
  for (const own of level.arrivals ?? []) {
    const key = arrivalKey(own)
    const entry = found.get(key)
    if (!entry) continue
    stops.push(entry)
    // Taken out, so that a key the level lists twice still appears once.
    found.delete(key)
  }
  for (const entry of found.values()) stops.push(entry)
  return stops
}

/** Everything the level contains, in card order: arrivalStops without the stops. */
export function levelContents(level: LevelDef, defs: GameDefs): Arrival[] {
  return arrivalStops(level, defs).map((entry) => entry.arrival)
}

/**
 * "1-3": the level's area, then its place among the levels of that area, in the order given. So a level
 * that joins an area later moves the labels behind it. '' when `id` is not in `levels`.
 */
export function levelLabel(levels: readonly LevelDef[], id: string): string {
  const level = levels.find((other) => other.id === id)
  if (!level) return ''
  let place = 0
  for (const other of levels) {
    if (other.area === level.area) place += 1
    if (other.id === id) break
  }
  return `${level.area}-${place}`
}
