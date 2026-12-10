/**
 * Progress kept between visits, in localStorage under one versioned key (save v2). Everything here must
 * survive missing storage (private mode), a full disk and text that is not ours: loading never throws,
 * writes nothing, and rebuilds whatever was stored field by field from a fresh save, so a corrupt or
 * hostile value (wrong types, NaN, huge arrays, unknown ids, prototype keys) ends in a sound save.
 *
 * Stars, unlocks, "Next level" and the cards a level owes are not stored: they follow from the records
 * and the campaign, and a stored copy could only disagree. The campaign (levels, areas, definitions and
 * what each tutorial teaches) is always an argument: the shell may not import src/data (hard rule 7),
 * so app.ts hands it in.
 */
import { arrivalKey, arrivalStops, levelContents } from '../sim/index.ts'
import type { AreaDef, Arrival, FeatureId, GameDefs, LevelDef, Stars } from '../sim/types.ts'
import { SPEEDS } from '../ui/format.ts'
import type { MotionSetting, StarSet } from '../ui/types.ts'

/**
 * Level id -> the arrival keys its tutorial teaches (TAUGHT of src/data/levels.ts). Its keys are the
 * known tutorial ids.
 */
export type Taught = Readonly<Record<string, readonly string[]>>

export const SAVE_KEY = 'mazebloom.save.v2'
export const SAVE_KEY_V1 = 'mazebloom.save.v1'
export const SAVE_VERSION = 2

/** The one tutorial v1 had; its `tutorialDone` flag becomes this tutorial's flag. */
export const V1_TUTORIAL_ID = 'first-furrow'

/** What is kept for a level that has been won. Having a record at all IS the Win star. */
export interface LevelRecord {
  crisp: boolean
  dare: boolean
  /** Most bites ever left at a win, 1..appleBites. */
  bestBites: number
}

export interface Settings {
  /** 0..1, on top of `muted`. */
  soundVolume: number
  muted: boolean
  /** 'system' follows prefers-reduced-motion; the other two override it. */
  motion: MotionSetting
  /** The speed a level starts at: one of the speeds the game offers (SPEEDS). */
  speed: number
}

export interface SaveData {
  version: 2
  /** By campaign level id. Present = won. */
  levels: Record<string, LevelRecord>
  settings: Settings
  /** Arrival cards already shown, as keys "kind:id": "plant:lancegrass", "insect:shield", "feature:rush". */
  seen: string[]
  /** Tutorial flags by tutorial id; true = played through or skipped. */
  tutorial: Record<string, boolean>
}

/** The part of the Web Storage API the game uses, so tests can pass a fake. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    levels: {},
    settings: { soundVolume: 1, muted: false, motion: 'system', speed: 1 },
    seen: [],
    tutorial: {},
  }
}

// --- reading what is not ours -------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * `raw[key]` when `raw` holds it itself. Never through the prototype: a stored `{"constructor": true}`
 * must not pass for a known tutorial, nor "__proto__" for a level.
 */
function own(raw: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(raw, key) ? raw[key] : undefined
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/**
 * Every feature that has a card. A Record, so the compiler fails here when FeatureId gains a member
 * (slice 6 adds 'feast') and a save could not otherwise remember its card.
 */
const FEATURES: Record<FeatureId, true> = { rush: true, paving: true, tier2: true, tier3: true, stars: true }

/** The keys a save may remember: every plant, insect and bonus of `defs`, and every feature. */
function knownKeys(defs: GameDefs): Set<string> {
  const arrivals: Arrival[] = [
    ...Object.values(defs.plants).map((plant): Arrival => ({ kind: 'plant', id: plant.id })),
    ...Object.values(defs.insects).map((insect): Arrival => ({ kind: 'insect', id: insect.id })),
    ...Object.values(defs.bonuses).map((bonus): Arrival => ({ kind: 'bonus', id: bonus.id })),
    ...(Object.keys(FEATURES) as FeatureId[]).map((id): Arrival => ({ kind: 'feature', id })),
  ]
  return new Set(arrivals.map(arrivalKey))
}

/** The sound entries of a stored record, or null when it holds no win (save.md, the sanitize table). */
function sanitizeRecord(raw: unknown, level: LevelDef): LevelRecord | null {
  if (!isRecord(raw)) return null
  const bites = own(raw, 'bestBites')
  if (!isFiniteNumber(bites)) return null
  const bestBites = clamp(Math.floor(bites), 1, level.appleBites)
  // The best run proves the Crisp star, whatever the stored flag says.
  const crisp = own(raw, 'crisp') === true || bestBites >= level.crispBites
  return { crisp, dare: own(raw, 'dare') === true, bestBites }
}

function sanitizeSettings(raw: unknown): Settings {
  const settings = defaultSave().settings
  if (!isRecord(raw)) return settings
  const volume = own(raw, 'soundVolume')
  if (isFiniteNumber(volume)) settings.soundVolume = clamp(volume, 0, 1)
  const muted = own(raw, 'muted')
  if (typeof muted === 'boolean') settings.muted = muted
  const motion = own(raw, 'motion')
  if (motion === 'system' || motion === 'reduced' || motion === 'full') settings.motion = motion
  const speed = own(raw, 'speed')
  if (isOfferedSpeed(speed)) settings.speed = speed
  return settings
}

/** One of the speeds the game offers; a level starts at it. */
export function isOfferedSpeed(value: unknown): value is number {
  return typeof value === 'number' && (SPEEDS as readonly number[]).includes(value)
}

/**
 * The known keys among `raw`, in their stored order, each once. It stops as soon as every known key is
 * found, so a stored array of a million copies costs no more than the keys there are.
 */
function sanitizeSeen(raw: unknown, known: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  for (const key of raw) {
    if (seen.size === known.size) break
    if (typeof key === 'string' && known.has(key)) seen.add(key)
  }
  return [...seen]
}

/**
 * Any value -> a sound v2 save, field by field (save.md, "sanitizeV2"): what is sound is copied onto a
 * fresh save, everything else is left at its default. A tutorial id is known when `taught` has it. The
 * stored `version` is not read: a save from a newer build keeps what this build understands.
 */
export function sanitizeV2(
  raw: unknown,
  levels: readonly LevelDef[],
  defs: GameDefs,
  taught: Taught,
): SaveData {
  const save = defaultSave()
  // Everything that touches `raw` is inside the try: a revoked proxy throws when merely asked what it is.
  try {
    if (!isRecord(raw)) return save
    const records = own(raw, 'levels')
    if (isRecord(records)) {
      for (const level of levels) {
        const record = sanitizeRecord(own(records, level.id), level)
        if (record) save.levels[level.id] = record
      }
    }
    save.settings = sanitizeSettings(own(raw, 'settings'))
    save.seen = sanitizeSeen(own(raw, 'seen'), knownKeys(defs))
    const tutorial = own(raw, 'tutorial')
    if (isRecord(tutorial)) {
      for (const id of Object.keys(taught)) if (own(tutorial, id) === true) save.tutorial[id] = true
    }
    return save
  } catch {
    // A read that throws (a getter or a proxy handed in by a test, never parsed JSON) is no save at all.
    return defaultSave()
  }
}

/**
 * A v1 value -> a v2 save (save.md, "Migration from v1"). A best of n bites proves a win with n left,
 * so it is the Win star and, when n is high enough, Crisp; the Dare is not granted. Unlocks are derived
 * now, so `unlocked` is dropped. Everything a won level contains is marked seen, and a finished tutorial
 * marks what it taught.
 */
export function migrateV1(
  raw: unknown,
  levels: readonly LevelDef[],
  defs: GameDefs,
  taught: Taught,
): SaveData {
  const save = defaultSave()
  try {
    if (!isRecord(raw)) return save
    const best = own(raw, 'best')
    const seen: string[] = []
    if (isRecord(best)) {
      for (const level of levels) {
        const value = own(best, level.id)
        if (!isFiniteNumber(value) || value < 0) continue
        // A best of 0 cannot come from a real win: it is read as 1, in the player's favour.
        const bestBites = clamp(Math.floor(value), 1, level.appleBites)
        save.levels[level.id] = { crisp: bestBites >= level.crispBites, dare: false, bestBites }
        for (const arrival of levelContents(level, defs)) seen.push(arrivalKey(arrival))
      }
    }
    const muted = own(raw, 'muted')
    if (typeof muted === 'boolean') save.settings.muted = muted
    const lessons = Object.hasOwn(taught, V1_TUTORIAL_ID) ? taught[V1_TUTORIAL_ID] : undefined
    if (own(raw, 'tutorialDone') === true && lessons) {
      save.tutorial[V1_TUTORIAL_ID] = true
      seen.push(...lessons)
    }
    save.seen = seen
    return sanitizeV2(save, levels, defs, taught)
  } catch {
    return defaultSave()
  }
}

/** The v1 shape: it says version 1, or it has a v1 field and no v2 `levels`. Throws when a read does. */
function hasV1Shape(raw: Record<string, unknown>): boolean {
  if (own(raw, 'version') === 1) return true
  if (Object.hasOwn(raw, 'levels')) return false
  return Object.hasOwn(raw, 'best') || Object.hasOwn(raw, 'unlocked') || Object.hasOwn(raw, 'tutorialDone')
}

/**
 * True for a value in the v1 shape: it says version 1, or it has a v1 field and no v2 `levels`. Only
 * putSave needs to tell them apart; loadSave knows by the key it read. A value that throws when read
 * has no shape.
 */
export function isV1Shape(raw: unknown): boolean {
  try {
    return isRecord(raw) && hasV1Shape(raw)
  } catch {
    return false
  }
}

/**
 * A save from any value handed in whole (the test hook's putSave): a v1 shape is migrated, anything
 * else is sanitized as v2. Like loadSave it never throws: telling the shapes apart reads the value too,
 * and a value whose read throws there is no save at all, as it is inside sanitizeV2 and migrateV1.
 */
export function readSave(
  raw: unknown,
  levels: readonly LevelDef[],
  defs: GameDefs,
  taught: Taught,
): SaveData {
  try {
    if (!isRecord(raw)) return defaultSave()
    return hasV1Shape(raw) ? migrateV1(raw, levels, defs, taught) : sanitizeV2(raw, levels, defs, taught)
  } catch {
    return defaultSave()
  }
}

function parse(text: string | null): unknown {
  if (text === null || text === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/**
 * The v2 key first (whenever it holds an object, even an empty one: once a v2 save exists, v1 is never
 * read again); else the v1 key, migrated; else a fresh save. Never throws and writes nothing: the v1
 * key stays where it is, so an older build on the same device still finds its progress.
 */
export function loadSave(
  storage: StorageLike | null,
  levels: readonly LevelDef[],
  defs: GameDefs,
  taught: Taught,
): SaveData {
  if (!storage) return defaultSave()
  try {
    const v2 = parse(storage.getItem(SAVE_KEY))
    if (isRecord(v2)) return sanitizeV2(v2, levels, defs, taught)
    const v1 = parse(storage.getItem(SAVE_KEY_V1))
    if (v1 !== undefined) return migrateV1(v1, levels, defs, taught)
    return defaultSave()
  } catch {
    return defaultSave()
  }
}

/** Writes the save under the v2 key; false when it could not be stored (the game carries on in memory). */
export function writeSave(storage: StorageLike | null, save: SaveData): boolean {
  if (!storage) return false
  try {
    storage.setItem(SAVE_KEY, JSON.stringify({ ...save, version: SAVE_VERSION }))
    return true
  } catch {
    return false
  }
}

/** Removes BOTH keys: with only v2 gone, the migration would bring the old progress back. */
export function clearSave(storage: StorageLike | null): void {
  for (const key of [SAVE_KEY, SAVE_KEY_V1]) {
    try {
      storage?.removeItem(key)
    } catch {
      // nothing to clear where nothing can be stored
    }
  }
}

/**
 * The browser's localStorage, or null where it is not there or may not be touched: reading the property
 * itself throws in some private modes and in sandboxed frames.
 */
export function browserStorage(): StorageLike | null {
  try {
    const storage = (globalThis as { localStorage?: StorageLike }).localStorage
    return storage ?? null
  } catch {
    return null
  }
}

// --- stars and unlocks: derived, never stored ----------------------------------------------------------

function recordOf(save: SaveData, levelId: string): LevelRecord | undefined {
  return Object.hasOwn(save.levels, levelId) ? save.levels[levelId] : undefined
}

function isWon(save: SaveData, levelId: string): boolean {
  return recordOf(save, levelId) !== undefined
}

/** A level's stars: Win is having a record at all. */
export function starsOf(save: SaveData, levelId: string): StarSet {
  const record = recordOf(save, levelId)
  return { win: record !== undefined, crisp: record?.crisp ?? false, dare: record?.dare ?? false }
}

function countStars(stars: StarSet): number {
  return (stars.win ? 1 : 0) + (stars.crisp ? 1 : 0) + (stars.dare ? 1 : 0)
}

/** Stars over the campaign `levels`. */
export function starTotal(save: SaveData, levels: readonly LevelDef[]): number {
  return levels.reduce((sum, level) => sum + countStars(starsOf(save, level.id)), 0)
}

function winsIn(save: SaveData, levels: readonly LevelDef[], area: number): number {
  return levels.filter((level) => level.area === area && isWon(save, level.id)).length
}

/**
 * What a locked area still lacks, for its lock note: stars short of its total, wins short in the area
 * before. Both 0 for an open area. An area `areas` does not list lacks nothing it could name.
 */
export function areaLack(
  save: SaveData,
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  area: number,
): { stars: number; wins: number } {
  const def = areas.find((other) => other.number === area)
  if (!def || area === 1) return { stars: 0, wins: 0 }
  return {
    stars: Math.max(0, def.starsToOpen - starTotal(save, levels)),
    wins: Math.max(0, def.winsToOpen - winsIn(save, levels, area - 1)),
  }
}

/**
 * Stars reached AND enough wins in the area before (both from AreaDef); area 1 is always open, and an
 * area `areas` does not list never is.
 */
export function isAreaOpen(
  save: SaveData,
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  area: number,
): boolean {
  if (area === 1) return true
  if (!areas.some((other) => other.number === area)) return false
  const lack = areaLack(save, levels, areas, area)
  return lack.stars === 0 && lack.wins === 0
}

/**
 * A level is open when its area is open and at most one level before it in that area is unwon: two
 * levels are open at once, so a player stuck on one can go round it. Unknown ids are never open.
 */
export function isLevelOpen(
  save: SaveData,
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  id: string,
): boolean {
  const level = levels.find((other) => other.id === id)
  if (!level || !isAreaOpen(save, levels, areas, level.area)) return false
  let unwonBefore = 0
  for (const other of levels) {
    if (other.id === id) break
    if (other.area === level.area && !isWon(save, other.id)) unwonBefore += 1
  }
  return unwonBefore <= 1
}

/**
 * The level to play next: the first open, unwon level after `afterId` in campaign order; if there is
 * none, the first open, unwon level anywhere; if there is none, null. `afterId` null (or an id the
 * campaign does not hold) = from the start.
 */
export function nextLevel(
  save: SaveData,
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  afterId: string | null,
): string | null {
  const playable = (level: LevelDef) => !isWon(save, level.id) && isLevelOpen(save, levels, areas, level.id)
  const from = levels.findIndex((level) => level.id === afterId)
  const further = levels.slice(from + 1).find(playable)
  return (further ?? levels.find(playable))?.id ?? null
}

/**
 * What the level select scrolls to. `cameFrom` = the level the player has just left, or null when the
 * game was opened. That level itself while it is unwon (a loss is retried, not skipped) and still open;
 * otherwise nextLevel after it. When that is null and an area is still locked, the first locked area:
 * its card says what it lacks. Both null only when every level is won.
 *
 * "And still open" is deliberate, and narrower than the sentence in save.md: only the test hook starts
 * a locked level, its card is disabled, and a focus on a card that cannot be pressed helps nobody.
 */
export function menuFocus(
  save: SaveData,
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  cameFrom: string | null,
): { level: string | null; area: number | null } {
  const left = levels.find((level) => level.id === cameFrom)
  if (left && !isWon(save, left.id) && isLevelOpen(save, levels, areas, left.id)) {
    return { level: left.id, area: null }
  }
  const level = nextLevel(save, levels, areas, cameFrom)
  if (level !== null) return { level, area: null }
  const locked = areas.find((area) => !isAreaOpen(save, levels, areas, area.number))
  return { level: null, area: locked?.number ?? null }
}

/**
 * After a campaign win (`stars` = evaluateStars(world)). Stars only ever get added; bestBites only
 * ever rises. Returns a new object. `gained` is the stars this win added to the record; `newBest` is
 * true for a first win and for a better one. Stars without the win record nothing: a loss is not kept.
 */
export function recordWin(
  save: SaveData,
  level: LevelDef,
  stars: Stars,
  bitesLeft: number,
): { save: SaveData; gained: StarSet; newBest: boolean } {
  const none: StarSet = { win: false, crisp: false, dare: false }
  if (!stars.win || !isFiniteNumber(bitesLeft)) return { save, gained: none, newBest: false }
  const before = recordOf(save, level.id)
  // As sanitizeV2 reads it back, so that a save survives its own round trip unchanged.
  const bites = clamp(Math.floor(bitesLeft), 1, level.appleBites)
  const bestBites = Math.max(before?.bestBites ?? 0, bites)
  const record: LevelRecord = {
    crisp: (before?.crisp ?? false) || stars.crisp || bestBites >= level.crispBites,
    dare: (before?.dare ?? false) || stars.dare,
    bestBites,
  }
  return {
    save: { ...save, levels: { ...save.levels, [level.id]: record } },
    gained: {
      win: before === undefined,
      crisp: record.crisp && !(before?.crisp ?? false),
      dare: record.dare && !(before?.dare ?? false),
    },
    newBest: before === undefined || bites > before.bestBites,
  }
}

/**
 * The save with `keys` added to `seen`, after what is there, each once. Returns a new object.
 *
 * It checks no key (it has no definitions to ask): pass arrival keys of the campaign's definitions, as
 * the shell does (arrivalKey of a level's contents, the stars card, TAUGHT, which validateCampaign holds
 * to its level's contents). Any other key stays in memory and is dropped by the next load, so only
 * with known keys does a save survive its own round trip unchanged.
 */
export function markSeen(save: SaveData, keys: readonly string[]): SaveData {
  return { ...save, seen: [...new Set([...save.seen, ...keys])] }
}

/**
 * The cards the level still owes this player, each with its stop: arrivalStops(level, defs) of the sim
 * less the keys in `seen` and less `taught`, the keys a tutorial that is running on this attempt
 * teaches (TAUGHT[level.id], handed in by app.ts; empty when no tutorial runs).
 */
export function owedArrivals(
  level: LevelDef,
  defs: GameDefs,
  seen: readonly string[],
  taught: readonly string[] = [],
): { stop: number; arrival: Arrival }[] {
  const known = new Set([...seen, ...taught])
  return arrivalStops(level, defs).filter((entry) => !known.has(arrivalKey(entry.arrival)))
}
