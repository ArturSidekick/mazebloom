/**
 * Progress kept between visits, in localStorage under one versioned key. Everything here must survive
 * missing storage (private mode), a full disk and text that is not ours: loading never throws and falls
 * back to a fresh save, field by field.
 */

export const SAVE_KEY = 'mazebloom.save.v1'
export const SAVE_VERSION = 1

export interface SaveData {
  version: number
  /** Most bites left at a win, per level id. A level is "won" when it has an entry. */
  best: Record<string, number>
  /** Ids of unlocked levels. The first level of the campaign is always unlocked, listed or not. */
  unlocked: string[]
  muted: boolean
  /** The First Furrow tutorial has been played through (the level was won) or skipped. */
  tutorialDone: boolean
}

/** The part of the Web Storage API the game uses, so tests can pass a fake. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function defaultSave(): SaveData {
  return { version: SAVE_VERSION, best: {}, unlocked: [], muted: false, tutorialDone: false }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Turns whatever was stored into a sound save of the current version, field by field. Anything unknown,
 * mistyped or about a level that no longer exists is dropped, and a win always unlocks the next level
 * even when the stored list says otherwise. The stored `version` is not trusted or required: v1 is the
 * only format there has ever been. When the format changes, bump SAVE_VERSION, keep reading the old key
 * here and convert it before the field checks.
 */
export function migrateSave(raw: unknown, levelIds: readonly string[]): SaveData {
  const save = defaultSave()
  if (!isRecord(raw)) return save

  const best = isRecord(raw.best) ? raw.best : {}
  for (const id of levelIds) {
    const value = best[id]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) save.best[id] = Math.floor(value)
  }

  const listed = Array.isArray(raw.unlocked) ? raw.unlocked : []
  const open = new Set<string>()
  for (const id of listed) if (typeof id === 'string' && levelIds.includes(id)) open.add(id)
  levelIds.forEach((id, i) => {
    const next = levelIds[i + 1]
    if (save.best[id] !== undefined) {
      open.add(id)
      if (next !== undefined) open.add(next)
    }
  })
  save.unlocked = levelIds.filter((id) => open.has(id))

  if (typeof raw.muted === 'boolean') save.muted = raw.muted
  if (typeof raw.tutorialDone === 'boolean') save.tutorialDone = raw.tutorialDone
  return save
}

/** Parses stored text. Bad JSON, null and anything that is not an object give a fresh save. */
export function parseSave(text: string | null, levelIds: readonly string[]): SaveData {
  if (text === null || text === '') return defaultSave()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return defaultSave()
  }
  return migrateSave(raw, levelIds)
}

export function loadSave(storage: StorageLike | null, levelIds: readonly string[]): SaveData {
  if (!storage) return defaultSave()
  try {
    return parseSave(storage.getItem(SAVE_KEY), levelIds)
  } catch {
    return defaultSave()
  }
}

/** Writes the save; false when it could not be stored (the game carries on in memory). */
export function writeSave(storage: StorageLike | null, save: SaveData): boolean {
  if (!storage) return false
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(save))
    return true
  } catch {
    return false
  }
}

export function clearSave(storage: StorageLike | null): void {
  try {
    storage?.removeItem(SAVE_KEY)
  } catch {
    // nothing to clear where nothing can be stored
  }
}

export function isUnlocked(save: SaveData, levelIds: readonly string[], id: string): boolean {
  return levelIds[0] === id || save.unlocked.includes(id)
}

/**
 * The save after winning `id` with `bitesLeft` bites to spare: the best is raised, the next level is
 * unlocked. `newBest` is true for a first win and for a better one. Returns a new object.
 */
export function recordWin(
  save: SaveData,
  levelIds: readonly string[],
  id: string,
  bitesLeft: number,
): { save: SaveData; newBest: boolean } {
  const index = levelIds.indexOf(id)
  if (index < 0) return { save, newBest: false }
  const before = save.best[id]
  const newBest = before === undefined || bitesLeft > before
  const open = new Set(save.unlocked)
  open.add(id)
  const next = levelIds[index + 1]
  if (next !== undefined) open.add(next)
  return {
    save: {
      ...save,
      best: newBest ? { ...save.best, [id]: bitesLeft } : save.best,
      unlocked: levelIds.filter((level) => open.has(level)),
    },
    newBest,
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
