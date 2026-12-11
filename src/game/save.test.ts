import { afterEach, describe, expect, it, vi } from 'vitest'
import { arrivalKey, arrivalStops, levelContents } from '../sim/index.ts'
import type { AreaDef, LevelDef, Stars } from '../sim/types.ts'
import {
  areaLack,
  browserStorage,
  clearSave,
  defaultSave,
  isAreaOpen,
  isLevelOpen,
  isV1Shape,
  loadSave,
  markSeen,
  menuFocus,
  migrateV1,
  nextLevel,
  owedArrivals,
  readSave,
  recordWin,
  sanitizeV2,
  SAVE_KEY,
  SAVE_KEY_V1,
  SAVE_VERSION,
  starsOf,
  starTotal,
  V1_TUTORIAL_ID,
  writeSave,
  type LevelRecord,
  type SaveData,
  type StorageLike,
  type Taught,
} from './save.ts'
import { TEST_AREAS, TEST_CAMPAIGN, TEST_DEFS, wave } from './testkit.ts'

const LEVELS = TEST_CAMPAIGN
const AREAS = TEST_AREAS
const DEFS = TEST_DEFS
/** A literal of the test: the one tutorial v1 knew, and what it teaches. */
const LESSONS = ['plant:bramblet', 'plant:lancegrass', 'bonus:spray', 'insect:ant']
const TAUGHT: Taught = { [V1_TUTORIAL_ID]: LESSONS }

const A = LEVELS.slice(0, 5)
const B = LEVELS.slice(5, 10)
const a = (n: number): LevelDef => A[n - 1]!

function memory(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
  }
}

const broken: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
  removeItem: () => {
    throw new Error('SecurityError')
  },
}

const sanitize = (raw: unknown) => sanitizeV2(raw, LEVELS, DEFS, TAUGHT)
const read = (raw: unknown) => readSave(raw, LEVELS, DEFS, TAUGHT)
const migrate = (raw: unknown) => migrateV1(raw, LEVELS, DEFS, TAUGHT)
const load = (storage: StorageLike | null) => loadSave(storage, LEVELS, DEFS, TAUGHT)

/** A proxy whose target is gone: even Array.isArray throws on it. */
function revoked(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {})
  revoke()
  return proxy
}

/** A save with these records, nothing else. */
function withRecords(records: Record<string, LevelRecord>): SaveData {
  return { ...defaultSave(), levels: records }
}

const bare = (bestBites = 10): LevelRecord => ({ crisp: false, dare: false, bestBites })
const full = (): LevelRecord => ({ crisp: true, dare: true, bestBites: 20 })
/** Bare wins on these levels. */
function wins(...levels: LevelDef[]): SaveData {
  return withRecords(Object.fromEntries(levels.map((level) => [level.id, bare()])))
}

describe('the shape of save v2', () => {
  it('uses the v2 key, and knows the v1 key to migrate from', () => {
    expect(SAVE_KEY).toBe('mazebloom.save.v2')
    expect(SAVE_KEY_V1).toBe('mazebloom.save.v1')
    expect(SAVE_VERSION).toBe(2)
  })

  it('a fresh save has no records, default settings, nothing seen and no tutorial done', () => {
    expect(defaultSave()).toEqual({
      version: 2,
      levels: {},
      settings: { soundVolume: 1, muted: false, motion: 'system', speed: 1 },
      seen: [],
      tutorial: {},
    })
  })

  it('holds no feast and no music volume before slice 6, and drops stored ones', () => {
    expect(defaultSave()).not.toHaveProperty('feast')
    expect(defaultSave().settings).not.toHaveProperty('musicVolume')
    const save = sanitize({ feast: { a1: 3 }, settings: { musicVolume: 0.2 } })
    expect(save).toEqual(defaultSave())
  })
})

describe('loadSave', () => {
  const v2 = JSON.stringify({ levels: { a1: { bestBites: 12 } } })
  const v1 = JSON.stringify({
    version: 1,
    best: { a2: 9 },
    unlocked: ['a2'],
    muted: true,
    tutorialDone: false,
  })

  it('starts fresh with no storage, and when storage throws', () => {
    expect(load(null)).toEqual(defaultSave())
    expect(() => load(broken)).not.toThrow()
    expect(load(broken)).toEqual(defaultSave())
  })

  it('starts fresh when neither key holds a save', () => {
    expect(load(memory())).toEqual(defaultSave())
    expect(load(memory({ [SAVE_KEY]: '', [SAVE_KEY_V1]: '' }))).toEqual(defaultSave())
  })

  it('reads the v2 key alone', () => {
    expect(load(memory({ [SAVE_KEY]: v2 })).levels).toEqual({ a1: bare(12) })
  })

  it('migrates the v1 key alone', () => {
    const save = load(memory({ [SAVE_KEY_V1]: v1 }))
    expect(save.levels).toEqual({ a2: bare(9) })
    expect(save.settings.muted).toBe(true)
  })

  it('reads v2 when both are there: once a v2 save exists, v1 is never read again', () => {
    expect(load(memory({ [SAVE_KEY]: v2, [SAVE_KEY_V1]: v1 })).levels).toEqual({ a1: bare(12) })
    // even an empty v2 object wins
    expect(load(memory({ [SAVE_KEY]: '{}', [SAVE_KEY_V1]: v1 }))).toEqual(defaultSave())
  })

  it('falls through to v1 when the v2 text is null, an array, not JSON or not an object', () => {
    for (const text of ['null', '[1,2]', '{', '42', '"hello"', 'undefined']) {
      expect(load(memory({ [SAVE_KEY]: text, [SAVE_KEY_V1]: v1 })).levels, text).toEqual({ a2: bare(9) })
      expect(load(memory({ [SAVE_KEY]: text })), text).toEqual(defaultSave())
    }
  })

  it('starts fresh from v1 text that is not a save', () => {
    for (const text of ['{', 'null', '42', '"hello"', '[1,2,3]', '{"best":']) {
      expect(load(memory({ [SAVE_KEY_V1]: text })), text).toEqual(defaultSave())
    }
  })

  it('writes nothing while loading, and leaves the v1 key in place', () => {
    const storage = memory({ [SAVE_KEY_V1]: v1 })
    load(storage)
    expect(storage.data).toEqual({ [SAVE_KEY_V1]: v1 })
  })
})

describe('sanitizeV2 rebuilds a save field by field', () => {
  it('turns anything that is not an object into a fresh save', () => {
    for (const raw of [undefined, null, 42, 'save', [1, 2], true]) {
      expect(sanitize(raw), String(raw)).toEqual(defaultSave())
    }
  })

  it('keeps a record only for a campaign level whose entry is an object', () => {
    const save = sanitize({
      levels: { a1: { bestBites: 12 }, gone: { bestBites: 12 }, a2: 12, a3: [12], a4: null, b1: 'won' },
    })
    expect(save.levels).toEqual({ a1: bare(12) })
  })

  it('drops a record whose best bites are not a finite number', () => {
    const save = sanitize({
      levels: {
        a1: { bestBites: 'lots' },
        a2: { bestBites: Number.NaN },
        a3: { bestBites: Number.POSITIVE_INFINITY },
        a4: {},
        a5: { bestBites: null },
      },
    })
    expect(save.levels).toEqual({})
  })

  it('floors best bites and clamps them to 1..appleBites', () => {
    const save = sanitize({
      levels: {
        a1: { bestBites: 12.9 },
        a2: { bestBites: 0 },
        a3: { bestBites: -4 },
        a4: { bestBites: 999 },
      },
    })
    expect(save.levels.a1!.bestBites).toBe(12)
    expect(save.levels.a2!.bestBites).toBe(1)
    expect(save.levels.a3!.bestBites).toBe(1)
    expect(save.levels.a4!.bestBites).toBe(a(4).appleBites)
  })

  it('keeps crisp and dare only when exactly true', () => {
    const save = sanitize({
      levels: {
        a1: { bestBites: 10, crisp: true, dare: true },
        a2: { bestBites: 10, crisp: 'true', dare: 1 },
        a3: { bestBites: 10 },
      },
    })
    expect(save.levels).toEqual({
      a1: { crisp: true, dare: true, bestBites: 10 },
      a2: bare(10),
      a3: bare(10),
    })
  })

  it('repairs Crisp in the player`s favour when the best bites prove it', () => {
    const crisp = a(1).crispBites
    const save = sanitize({
      levels: { a1: { bestBites: crisp, crisp: false }, a2: { bestBites: crisp - 1, crisp: false } },
    })
    expect(save.levels.a1!.crisp).toBe(true)
    expect(save.levels.a2!.crisp).toBe(false)
  })

  it('keeps sound settings and puts back the default of each one that is not', () => {
    const kept = sanitize({ settings: { soundVolume: 0.25, muted: true, motion: 'reduced', speed: 3 } })
    expect(kept.settings).toEqual({ soundVolume: 0.25, muted: true, motion: 'reduced', speed: 3 })
    const wrong = sanitize({ settings: { soundVolume: '0.5', muted: 'yes', motion: 'fast', speed: '2' } })
    expect(wrong.settings).toEqual(defaultSave().settings)
    const nan = sanitize({ settings: { soundVolume: Number.NaN, speed: Number.NaN } })
    expect(nan.settings).toEqual(defaultSave().settings)
    expect(sanitize({ settings: 'loud' }).settings).toEqual(defaultSave().settings)
    expect(sanitize({ settings: [1] }).settings).toEqual(defaultSave().settings)
  })

  it('clamps the volume to 0..1 and keeps only a speed the game offers', () => {
    expect(sanitize({ settings: { soundVolume: 2 } }).settings.soundVolume).toBe(1)
    expect(sanitize({ settings: { soundVolume: -1 } }).settings.soundVolume).toBe(0)
    for (const speed of [0, 2.5, 4, -1, 100]) {
      expect(sanitize({ settings: { speed } }).settings.speed, String(speed)).toBe(1)
    }
    expect(sanitize({ settings: { speed: 2 } }).settings.speed).toBe(2)
  })

  it('keeps the seen keys of known plants, insects, bonuses and features, in order, each once', () => {
    const save = sanitize({
      seen: [
        'insect:shield',
        'plant:lancegrass',
        7,
        null,
        'plant:nothing',
        'feature:feast',
        'feature:stars',
        'plant:lancegrass',
        'bonus:fire',
        'feature:rush',
        'lancegrass',
        { key: 'plant:bramblet' },
      ],
    })
    expect(save.seen).toEqual([
      'insect:shield',
      'plant:lancegrass',
      'feature:stars',
      'bonus:fire',
      'feature:rush',
    ])
  })

  it('knows every key a fixture level can owe', () => {
    for (const level of LEVELS) {
      const keys = levelContents(level, DEFS).map(arrivalKey)
      expect(sanitize({ seen: keys }).seen).toEqual(keys)
    }
    const features = ['feature:rush', 'feature:paving', 'feature:tier2', 'feature:tier3', 'feature:stars']
    expect(sanitize({ seen: features }).seen).toEqual(features)
  })

  it('keeps the keys of the insects and bonuses of slice 2, which no save of an older game held', () => {
    const keys = [
      'insect:leafcutter',
      'insect:nurse',
      'insect:stink',
      'insect:rhino',
      'bonus:can',
      'bonus:tea',
      'bonus:whistle',
    ]
    expect(sanitize({ seen: keys }).seen).toEqual(keys)
  })

  it('drops a seen list that is not an array', () => {
    for (const seen of ['plant:bramblet', { 0: 'plant:bramblet' }, 3, null]) {
      expect(sanitize({ seen }).seen).toEqual([])
    }
  })

  it('reads a huge seen array and comes back bounded', () => {
    const junk: unknown[] = Array.from({ length: 1_000_000 }, () => 'plant:nothing')
    expect(sanitize({ seen: junk }).seen).toEqual([])
    const repeats: unknown[] = Array.from({ length: 1_000_000 }, () => 'plant:bramblet')
    expect(sanitize({ seen: repeats }).seen).toEqual(['plant:bramblet'])
  })

  it('keeps a tutorial flag only when exactly true and the tutorial is known', () => {
    expect(sanitize({ tutorial: { [V1_TUTORIAL_ID]: true } }).tutorial).toEqual({ [V1_TUTORIAL_ID]: true })
    expect(sanitize({ tutorial: { [V1_TUTORIAL_ID]: 'yes' } }).tutorial).toEqual({})
    expect(sanitize({ tutorial: { [V1_TUTORIAL_ID]: false } }).tutorial).toEqual({})
    expect(sanitize({ tutorial: { elsewhere: true } }).tutorial).toEqual({})
    expect(sanitizeV2({ tutorial: { [V1_TUTORIAL_ID]: true } }, LEVELS, DEFS, {}).tutorial).toEqual({})
  })

  it('ignores the stored version: a save from a newer build keeps what this build understands', () => {
    for (const version of [undefined, 1, 2, 3, 99, 'two']) {
      const save = sanitize({
        version,
        levels: { a1: { bestBites: 12 } },
        gadgets: [1, 2],
        settings: { speed: 2 },
      })
      expect(save, String(version)).toEqual({
        ...defaultSave(),
        levels: { a1: bare(12) },
        settings: { ...defaultSave().settings, speed: 2 },
      })
    }
  })

  it('is not fooled by prototype keys', () => {
    const raw: unknown = JSON.parse(
      '{"__proto__":{"levels":{"a1":{"bestBites":5}}},"levels":{"__proto__":{"bestBites":5},"constructor":{"bestBites":5}},' +
        '"tutorial":{"__proto__":true,"constructor":true,"toString":true},"settings":{"__proto__":{"speed":2}}}',
    )
    const save = sanitize(raw)
    expect(save).toEqual(defaultSave())
    expect(({} as Record<string, unknown>).bestBites).toBeUndefined()
    expect(Object.getPrototypeOf(save.levels)).toBe(Object.prototype)
    // A taught table is read for its own keys only, too.
    expect(sanitizeV2({ tutorial: { constructor: true } }, LEVELS, DEFS, {}).tutorial).toEqual({})
  })

  it('reads only what the value holds itself: nothing a field inherits is a save', () => {
    const stored = {
      levels: { a1: { bestBites: 5, crisp: true, dare: true } },
      settings: { muted: true, speed: 2 },
      seen: ['plant:bramblet'],
      tutorial: { [V1_TUTORIAL_ID]: true },
    }
    // the same fields, sound when own (so the test would notice a guard that reads through the prototype)
    expect(sanitize(stored)).not.toEqual(defaultSave())
    expect(sanitize(Object.create(stored))).toEqual(defaultSave())
    const inside = {
      levels: Object.create(stored.levels) as unknown,
      settings: Object.create(stored.settings) as unknown,
      tutorial: Object.create(stored.tutorial) as unknown,
    }
    expect(sanitize(inside)).toEqual(defaultSave())
    const record = { levels: { a1: Object.create(stored.levels.a1) as unknown } }
    expect(sanitize(record)).toEqual(defaultSave())
  })

  it('survives a value whose fields throw when read', () => {
    const hostile = {
      get levels(): unknown {
        throw new Error('no')
      },
    }
    expect(() => sanitize(hostile)).not.toThrow()
    expect(sanitize(hostile)).toEqual(defaultSave())
  })

  it('survives a value that cannot even be asked what it is (a revoked proxy)', () => {
    expect(() => sanitize(revoked())).not.toThrow()
    expect(sanitize(revoked())).toEqual(defaultSave())
  })

  it('never hands back the object it was given', () => {
    const raw = { levels: { a1: { bestBites: 12 } }, seen: ['plant:bramblet'], settings: { speed: 2 } }
    const save = sanitize(raw)
    save.levels.a1!.bestBites = 1
    save.seen.push('plant:gumweed')
    save.settings.speed = 3
    expect(raw).toEqual({
      levels: { a1: { bestBites: 12 } },
      seen: ['plant:bramblet'],
      settings: { speed: 2 },
    })
  })
})

describe('migrateV1', () => {
  it('migrates a full v1 save: records, Crisp where the bites prove it, mute, the tutorial and what was seen', () => {
    const crisp = a(1).crispBites
    const save = migrate({
      version: 1,
      best: { a1: crisp + 0.9, a2: crisp - 1, a3: 0 },
      unlocked: ['a1', 'a2', 'a3', 'a4'],
      muted: true,
      tutorialDone: true,
    })
    expect(save.levels).toEqual({
      a1: { crisp: true, dare: false, bestBites: crisp },
      a2: { crisp: false, dare: false, bestBites: crisp - 1 },
      a3: { crisp: false, dare: false, bestBites: 1 },
    })
    expect(save.settings).toEqual({ ...defaultSave().settings, muted: true })
    expect(save.tutorial).toEqual({ [V1_TUTORIAL_ID]: true })
    const contained = [a(1), a(2), a(3)].flatMap((level) => levelContents(level, DEFS).map(arrivalKey))
    expect(new Set(save.seen)).toEqual(new Set([...contained, ...LESSONS]))
    expect(save.seen).toHaveLength(new Set(save.seen).size)
    // the stars are new to a v1 player
    expect(save.seen).not.toContain('feature:stars')
  })

  it('never grants the Dare', () => {
    const save = migrate({ best: { a1: 20 } })
    expect(starsOf(save, 'a1')).toEqual({ win: true, crisp: true, dare: false })
  })

  it('drops bests of ids that no longer exist, and bests that are no sound number', () => {
    const save = migrate({
      best: { gone: 12, a1: 'lots', a2: -4, a3: Number.NaN, a4: Number.POSITIVE_INFINITY, a5: 7.5 },
    })
    expect(save.levels).toEqual({ a5: bare(7) })
  })

  it('reads a best of 0 as 1 and clamps a best above the apple', () => {
    const save = migrate({ best: { a1: 0, a2: 999 } })
    expect(save.levels.a1!.bestBites).toBe(1)
    expect(save.levels.a2!.bestBites).toBe(a(2).appleBites)
  })

  it('does not honour the unlocked list: unlocks are derived', () => {
    const save = migrate({ best: {}, unlocked: ['a1', 'a2', 'a3', 'a4', 'b1'] })
    expect(save).toEqual(defaultSave())
    expect(isLevelOpen(save, LEVELS, AREAS, 'a3')).toBe(false)
    expect(isLevelOpen(save, LEVELS, AREAS, 'b1')).toBe(false)
  })

  it('a finished tutorial marks what it taught as seen, with no level won at all', () => {
    const save = migrate({ tutorialDone: true })
    expect(save).toEqual({ ...defaultSave(), tutorial: { [V1_TUTORIAL_ID]: true }, seen: LESSONS })
    // and an unfinished one marks nothing
    expect(migrate({ tutorialDone: false }).seen).toEqual([])
  })

  it('marks no tutorial when the campaign has no tutorial of that id', () => {
    const save = migrateV1({ tutorialDone: true }, LEVELS, DEFS, {})
    expect(save).toEqual(defaultSave())
    expect(migrate({ tutorialDone: 'yes' })).toEqual(defaultSave())
  })

  it('survives fields of the wrong shape', () => {
    expect(migrate({ best: [1, 2], unlocked: 'two', muted: 1, tutorialDone: null })).toEqual(defaultSave())
    expect(migrate({ best: null, unlocked: { 0: 'two' } })).toEqual(defaultSave())
    for (const raw of [undefined, null, 42, 'save', [1]])
      expect(migrate(raw), String(raw)).toEqual(defaultSave())
  })

  it('reads a v1 save whatever version it claims', () => {
    for (const version of [undefined, 0, 1, 99, 'one']) {
      const save = migrate({ version, best: { a1: 12 }, muted: true })
      expect(save.levels, String(version)).toEqual({ a1: bare(12) })
      expect(save.settings.muted).toBe(true)
      expect(save.version).toBe(2)
    }
  })

  it('is not fooled by prototype keys', () => {
    const raw: unknown = JSON.parse(
      '{"best":{"__proto__":{"a1":12},"constructor":12},"__proto__":{"tutorialDone":true}}',
    )
    expect(migrate(raw)).toEqual(defaultSave())
  })

  it('reads only what the value holds itself: nothing a field inherits is a save', () => {
    const stored = { best: { a1: 12 }, muted: true, tutorialDone: true }
    expect(migrate(stored)).not.toEqual(defaultSave())
    expect(migrate(Object.create(stored))).toEqual(defaultSave())
    expect(migrate({ best: Object.create(stored.best) as unknown })).toEqual(defaultSave())
  })

  it('survives a value that throws when read, and one that cannot even be asked what it is', () => {
    const hostile = {
      get best(): unknown {
        throw new Error('no')
      },
    }
    expect(() => migrate(hostile)).not.toThrow()
    expect(migrate(hostile)).toEqual(defaultSave())
    expect(() => migrate(revoked())).not.toThrow()
    expect(migrate(revoked())).toEqual(defaultSave())
  })

  it('never hands back the object it was given', () => {
    const raw = { best: { a1: 3 }, unlocked: ['a2'] }
    const save = migrate(raw)
    save.levels.a1!.bestBites = 99
    expect(raw).toEqual({ best: { a1: 3 }, unlocked: ['a2'] })
  })
})

describe('readSave (a save handed in whole, as putSave does)', () => {
  it('migrates a v1 shape and sanitizes anything else', () => {
    expect(isV1Shape({ version: 1 })).toBe(true)
    expect(isV1Shape({ best: {} })).toBe(true)
    expect(isV1Shape({ tutorialDone: true })).toBe(true)
    expect(isV1Shape({ levels: {}, best: {} })).toBe(false)
    expect(isV1Shape({ seen: ['feature:stars'] })).toBe(false)
    expect(isV1Shape(null)).toBe(false)
    expect(readSave({ best: { a1: 12 } }, LEVELS, DEFS, TAUGHT).levels).toEqual({ a1: bare(12) })
    expect(readSave({ seen: ['feature:stars'] }, LEVELS, DEFS, TAUGHT)).toEqual({
      ...defaultSave(),
      seen: ['feature:stars'],
    })
    expect(readSave('junk', LEVELS, DEFS, TAUGHT)).toEqual(defaultSave())
  })

  it('never throws: a value whose first read throws ends in a fresh save, as loadSave would', () => {
    const hostile: [string, () => unknown][] = [
      [
        'a version that throws when read',
        () => ({
          get version(): unknown {
            throw new Error('boom')
          },
          levels: { a1: { bestBites: 20 } },
        }),
      ],
      [
        'a proxy that refuses to say what it holds',
        () =>
          new Proxy(
            {},
            {
              getOwnPropertyDescriptor() {
                throw new Error('gopd')
              },
              get() {
                throw new Error('get')
              },
            },
          ),
      ],
      ['a revoked proxy', revoked],
      [
        'a v1 shape whose best throws',
        () => ({
          version: 1,
          get best(): unknown {
            throw new Error('boom')
          },
        }),
      ],
    ]
    for (const [name, make] of hostile) {
      expect(() => read(make()), name).not.toThrow()
      expect(read(make()), name).toEqual(defaultSave())
      expect(() => isV1Shape(make()), name).not.toThrow()
    }
    // a value that cannot be read has no shape at all
    expect(isV1Shape(revoked())).toBe(false)
  })
})

describe('writing and clearing', () => {
  it('round-trips through storage under the v2 key, written as version 2', () => {
    const storage = memory()
    const { save } = recordWin(markSeen(defaultSave(), ['plant:bramblet']), a(1), win(), 14)
    expect(writeSave(storage, save)).toBe(true)
    expect(Object.keys(storage.data)).toEqual([SAVE_KEY])
    expect(JSON.parse(storage.data[SAVE_KEY]!)).toMatchObject({ version: 2 })
    expect(load(storage)).toEqual(save)
  })

  it('always writes version 2, whatever version the save in memory claims', () => {
    for (const version of [7, 1, undefined]) {
      const storage = memory()
      const save = { ...defaultSave(), version } as unknown as SaveData
      expect(writeSave(storage, save)).toBe(true)
      expect((JSON.parse(storage.data[SAVE_KEY]!) as { version: unknown }).version, String(version)).toBe(
        SAVE_VERSION,
      )
    }
  })

  it('reports failure instead of throwing', () => {
    expect(writeSave(null, defaultSave())).toBe(false)
    expect(writeSave(broken, defaultSave())).toBe(false)
    expect(() => clearSave(broken)).not.toThrow()
    expect(() => clearSave(null)).not.toThrow()
  })

  it('clearSave removes both keys and nothing else', () => {
    const storage = memory({ [SAVE_KEY]: '{}', [SAVE_KEY_V1]: '{"best":{"a1":3}}', other: 'kept' })
    clearSave(storage)
    expect(storage.data).toEqual({ other: 'kept' })
  })

  it('a v1 save, migrated, then cleared, loads as a fresh save', () => {
    const storage = memory({ [SAVE_KEY_V1]: JSON.stringify({ best: { a1: 12 }, muted: true }) })
    const migrated = load(storage)
    expect(migrated.levels).toEqual({ a1: bare(12) })
    writeSave(storage, migrated)
    clearSave(storage)
    expect(load(storage)).toEqual(defaultSave())
  })

  it('clears the v2 key even when removing the v1 key throws', () => {
    const storage = memory({ [SAVE_KEY]: '{}' })
    const picky: StorageLike = {
      ...storage,
      removeItem: (key) => {
        if (key === SAVE_KEY_V1) throw new Error('no')
        storage.removeItem(key)
      },
    }
    clearSave(picky)
    expect(storage.data).toEqual({})
  })
})

function win(crisp = false, dare = false): Stars {
  return { win: true, crisp, dare }
}

describe('recordWin', () => {
  it('a first win records the level with the stars it earned', () => {
    const first = recordWin(defaultSave(), a(1), win(false, true), 12)
    expect(first.save.levels).toEqual({ a1: { crisp: false, dare: true, bestBites: 12 } })
    expect(first.gained).toEqual({ win: true, crisp: false, dare: true })
    expect(first.newBest).toBe(true)
  })

  it('a better repeat raises the best, a worse or equal one keeps it', () => {
    const first = recordWin(defaultSave(), a(1), win(), 12).save
    const worse = recordWin(first, a(1), win(), 9)
    expect(worse.newBest).toBe(false)
    expect(worse.save.levels.a1!.bestBites).toBe(12)
    expect(worse.gained).toEqual({ win: false, crisp: false, dare: false })
    expect(recordWin(first, a(1), win(), 12).newBest).toBe(false)
    const better = recordWin(first, a(1), win(), 15)
    expect(better.newBest).toBe(true)
    expect(better.save.levels.a1!.bestBites).toBe(15)
  })

  it('a repeat that adds only the Dare gains only the Dare', () => {
    const first = recordWin(defaultSave(), a(1), win(), 12).save
    const dare = recordWin(first, a(1), win(false, true), 10)
    expect(dare.gained).toEqual({ win: false, crisp: false, dare: true })
    expect(dare.newBest).toBe(false)
    expect(dare.save.levels.a1).toEqual({ crisp: false, dare: true, bestBites: 12 })
  })

  it('never takes a star away', () => {
    const crisp = a(1).crispBites
    const first = recordWin(defaultSave(), a(1), win(true, true), crisp).save
    const later = recordWin(first, a(1), win(), 3)
    expect(later.save.levels.a1).toEqual({ crisp: true, dare: true, bestBites: crisp })
    expect(starsOf(later.save, 'a1')).toEqual({ win: true, crisp: true, dare: true })
  })

  it('records nothing without the win', () => {
    const save = defaultSave()
    const lost = recordWin(save, a(1), { win: false, crisp: false, dare: false }, 0)
    expect(lost).toEqual({ save, gained: { win: false, crisp: false, dare: false }, newBest: false })
  })

  it('floors and clamps the bites, and sets Crisp when the bites prove it', () => {
    expect(recordWin(defaultSave(), a(1), win(), 12.7).save.levels.a1!.bestBites).toBe(12)
    expect(recordWin(defaultSave(), a(1), win(), 0).save.levels.a1!.bestBites).toBe(1)
    expect(recordWin(defaultSave(), a(1), win(), 999).save.levels.a1!.bestBites).toBe(a(1).appleBites)
    const proved = recordWin(defaultSave(), a(1), win(false), a(1).crispBites)
    expect(proved.save.levels.a1!.crisp).toBe(true)
    expect(proved.gained.crisp).toBe(true)
  })

  it('does not change the save it was given', () => {
    const before = defaultSave()
    recordWin(before, a(1), win(true, true), 18)
    expect(before).toEqual(defaultSave())
  })
})

describe('stars', () => {
  it('a level`s stars are its record: having one is the Win star', () => {
    expect(starsOf(defaultSave(), 'a1')).toEqual({ win: false, crisp: false, dare: false })
    const save = withRecords({ a1: bare(), a2: { crisp: true, dare: false, bestBites: 18 }, a3: full() })
    expect(starsOf(save, 'a1')).toEqual({ win: true, crisp: false, dare: false })
    expect(starsOf(save, 'a2')).toEqual({ win: true, crisp: true, dare: false })
    expect(starsOf(save, 'a3')).toEqual({ win: true, crisp: true, dare: true })
    expect(starsOf(save, 'nowhere')).toEqual({ win: false, crisp: false, dare: false })
    expect(starsOf(save, 'constructor')).toEqual({ win: false, crisp: false, dare: false })
  })

  it('the total counts every star of the campaign`s levels', () => {
    const save = withRecords({ a1: bare(), a2: { crisp: true, dare: false, bestBites: 18 }, b1: full() })
    expect(starTotal(save, LEVELS)).toBe(6)
    expect(starTotal(defaultSave(), LEVELS)).toBe(0)
  })

  it('the total counts no record of a level the campaign does not hold', () => {
    const save = withRecords({ a1: bare(), gone: full() })
    expect(starTotal(save, LEVELS)).toBe(1)
    expect(starTotal(save, A.slice(1))).toBe(0)
  })
})

describe('unlocks: inside an area two levels are open at once', () => {
  const open = (save: SaveData) =>
    LEVELS.filter((level) => isLevelOpen(save, LEVELS, AREAS, level.id)).map((l) => l.id)

  it('a fresh save opens the first two levels of the first area', () => {
    expect(open(defaultSave())).toEqual(['a1', 'a2'])
  })

  it('a level is closed behind two unbeaten levels of its area', () => {
    expect(open(wins(a(1)))).toEqual(['a1', 'a2', 'a3'])
    expect(isLevelOpen(wins(a(1)), LEVELS, AREAS, 'a4')).toBe(false)
  })

  it('a player stuck on one level can go round it', () => {
    expect(open(wins(a(1), a(3)))).toEqual(['a1', 'a2', 'a3', 'a4'])
    expect(open(wins(a(1), a(3), a(4)))).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])
  })

  it('an unknown level is never open', () => {
    expect(isLevelOpen(defaultSave(), LEVELS, AREAS, 'nowhere')).toBe(false)
  })
})

describe('unlocks: an area opens at a star total AND wins in the area before', () => {
  it('area 1 is always open', () => {
    expect(isAreaOpen(defaultSave(), LEVELS, AREAS, 1)).toBe(true)
    expect(areaLack(defaultSave(), LEVELS, AREAS, 1)).toEqual({ stars: 0, wins: 0 })
  })

  it('area 2 is closed with two wins, however many stars they carry', () => {
    const save = withRecords({ a1: full(), a2: full() })
    expect(starTotal(save, LEVELS)).toBe(6)
    expect(isAreaOpen(save, LEVELS, AREAS, 2)).toBe(false)
    expect(areaLack(save, LEVELS, AREAS, 2)).toEqual({ stars: 0, wins: 1 })
  })

  it('area 2 is closed with three bare wins', () => {
    const save = wins(a(1), a(2), a(3))
    expect(isAreaOpen(save, LEVELS, AREAS, 2)).toBe(false)
    expect(areaLack(save, LEVELS, AREAS, 2)).toEqual({ stars: 2, wins: 0 })
  })

  it('area 2 opens with three wins and five stars, and its first two levels open at once', () => {
    const save = withRecords({ a1: full(), a2: bare(), a3: bare() })
    expect(isAreaOpen(save, LEVELS, AREAS, 2)).toBe(true)
    expect(areaLack(save, LEVELS, AREAS, 2)).toEqual({ stars: 0, wins: 0 })
    expect(B.map((level) => isLevelOpen(save, LEVELS, AREAS, level.id))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })

  it('a closed area lacks both stars and wins at once', () => {
    expect(areaLack(defaultSave(), LEVELS, AREAS, 2)).toEqual({ stars: 5, wins: 3 })
  })

  it('an area the campaign does not list is never open', () => {
    expect(isAreaOpen(withRecords({ a1: full() }), LEVELS, AREAS, 7)).toBe(false)
    expect(areaLack(defaultSave(), LEVELS, AREAS, 7)).toEqual({ stars: 0, wins: 0 })
  })

  describe('with a third area (13 stars and three wins in area 2)', () => {
    const THIRD: AreaDef = { number: 3, name: 'Three', blurb: '', starsToOpen: 13, winsToOpen: 3 }
    const AREAS3 = [...AREAS, THIRD]
    const C = ['c1', 'c2'].map((id): LevelDef => ({ ...a(1), id, name: id, area: 3 }))
    const LEVELS3 = [...LEVELS, ...C]

    it('stars alone cannot open it: all fifteen of area 1 and nothing won in area 2', () => {
      const save = withRecords(Object.fromEntries(A.map((level) => [level.id, full()])))
      expect(starTotal(save, LEVELS3)).toBe(15)
      expect(isAreaOpen(save, LEVELS3, AREAS3, 3)).toBe(false)
      expect(areaLack(save, LEVELS3, AREAS3, 3)).toEqual({ stars: 0, wins: 3 })
    })

    it('closed with three wins in area 2 and 12 stars, open with 13', () => {
      const twelve = withRecords({
        a1: full(),
        a2: full(),
        a3: bare(),
        b1: bare(),
        b2: bare(),
        b3: { crisp: true, dare: true, bestBites: 20 },
      })
      expect(starTotal(twelve, LEVELS3)).toBe(12)
      expect(isAreaOpen(twelve, LEVELS3, AREAS3, 3)).toBe(false)
      expect(areaLack(twelve, LEVELS3, AREAS3, 3)).toEqual({ stars: 1, wins: 0 })
      const thirteen = withRecords({ ...twelve.levels, a4: bare() })
      expect(isAreaOpen(thirteen, LEVELS3, AREAS3, 3)).toBe(true)
      expect(areaLack(thirteen, LEVELS3, AREAS3, 3)).toEqual({ stars: 0, wins: 0 })
    })

    it('with ten bare wins nothing open is left to win: Next is null and the menu points at area 3', () => {
      const save = wins(...A, ...B)
      expect(nextLevel(save, LEVELS3, AREAS3, 'b5')).toBeNull()
      expect(menuFocus(save, LEVELS3, AREAS3, 'b5')).toEqual({ level: null, area: 3 })
      expect(menuFocus(save, LEVELS3, AREAS3, null)).toEqual({ level: null, area: 3 })
    })
  })
})

describe('nextLevel and menuFocus', () => {
  it('a fresh save starts at the first level', () => {
    expect(nextLevel(defaultSave(), LEVELS, AREAS, null)).toBe('a1')
    expect(menuFocus(defaultSave(), LEVELS, AREAS, null)).toEqual({ level: 'a1', area: null })
  })

  it('after a win: the first open, unwon level further on', () => {
    expect(nextLevel(wins(a(1)), LEVELS, AREAS, 'a1')).toBe('a2')
    // a2 gone round: Next after a3 is a4
    expect(nextLevel(wins(a(1), a(3)), LEVELS, AREAS, 'a3')).toBe('a4')
  })

  it('when nothing further on is open and unwon: the first one anywhere', () => {
    const save = wins(a(1), a(3), a(4), a(5))
    expect(isAreaOpen(save, LEVELS, AREAS, 2)).toBe(false)
    expect(nextLevel(save, LEVELS, AREAS, 'a5')).toBe('a2')
  })

  it('five bare wins open the next area, and Next leads there', () => {
    expect(nextLevel(wins(...A), LEVELS, AREAS, 'a5')).toBe('b1')
  })

  it('never leads to a locked level', () => {
    // a1 to a3 bare: area 2 lacks stars; a4 and a5 are open
    const save = wins(a(1), a(2), a(3))
    expect(nextLevel(save, LEVELS, AREAS, 'a5')).toBe('a4')
    expect(nextLevel(wins(...A), LEVELS, AREAS, 'b5')).toBe('b1')
  })

  it('after a loss the menu stays on the level just left', () => {
    const save = wins(a(1), a(2), a(3))
    expect(menuFocus(save, LEVELS, AREAS, 'a4')).toEqual({ level: 'a4', area: null })
  })

  it('a locked level just left does not keep the focus: it goes to the next level to play', () => {
    // Only the test hook starts a locked level. Its card is disabled, so the menu does not point at it.
    expect(isLevelOpen(defaultSave(), LEVELS, AREAS, 'a3')).toBe(false)
    expect(menuFocus(defaultSave(), LEVELS, AREAS, 'a3')).toEqual({ level: 'a1', area: null })
    expect(menuFocus(defaultSave(), LEVELS, AREAS, 'b1')).toEqual({ level: 'a1', area: null })
    // an open, unwon level just left keeps it
    expect(menuFocus(defaultSave(), LEVELS, AREAS, 'a2')).toEqual({ level: 'a2', area: null })
    // behind a locked level left, the search still goes on from it
    expect(menuFocus(wins(a(1), a(2), a(3)), LEVELS, AREAS, 'b1')).toEqual({ level: 'a4', area: null })
  })

  it('a level the campaign does not hold counts as none left', () => {
    expect(menuFocus(wins(a(1)), LEVELS, AREAS, 'nowhere')).toEqual({ level: 'a2', area: null })
  })

  it('after a win the menu points at Next', () => {
    expect(menuFocus(wins(a(1)), LEVELS, AREAS, 'a1')).toEqual({ level: 'a2', area: null })
  })

  it('a locked area takes the focus when no open level is left to win', () => {
    const save = withRecords({ a1: bare(), a2: bare(), a3: bare(), a4: bare(), a5: bare() })
    const short: readonly AreaDef[] = [AREAS[0]!, { ...AREAS[1]!, starsToOpen: 6 }]
    expect(nextLevel(save, LEVELS, short, 'a5')).toBeNull()
    expect(menuFocus(save, LEVELS, short, 'a5')).toEqual({ level: null, area: 2 })
  })

  it('with every level won both are null', () => {
    const save = wins(...LEVELS)
    expect(nextLevel(save, LEVELS, AREAS, 'b5')).toBeNull()
    expect(menuFocus(save, LEVELS, AREAS, 'b5')).toEqual({ level: null, area: null })
    expect(menuFocus(save, LEVELS, AREAS, null)).toEqual({ level: null, area: null })
  })
})

describe('owedArrivals', () => {
  it('owes everything the level contains on a fresh save, with the stops of the sim', () => {
    expect(owedArrivals(a(1), DEFS, [])).toEqual(arrivalStops(a(1), DEFS))
  })

  it('owes less what the save has seen and less what a running tutorial teaches', () => {
    const owed = owedArrivals(a(1), DEFS, ['plant:coilvine', 'feature:rush'], LESSONS)
    const keys = owed.map((entry) => arrivalKey(entry.arrival))
    const expected = levelContents(a(1), DEFS)
      .map(arrivalKey)
      .filter((key) => !['plant:coilvine', 'feature:rush', ...LESSONS].includes(key))
    expect(keys).toEqual(expected)
  })

  it('a level reached by going round still owes what it contains, its own arrivals first', () => {
    // A level that plans to introduce the Shield Bug, met by a save that has seen only a1.
    const level: LevelDef = {
      ...a(3),
      waves: [wave('1A'), wave('1S')],
      arrivals: [{ kind: 'insect', id: 'shield' }],
    }
    const seen = levelContents(a(1), DEFS).map(arrivalKey)
    expect(owedArrivals(level, DEFS, seen)).toEqual([{ stop: 1, arrival: { kind: 'insect', id: 'shield' } }])
    const fresh = owedArrivals(level, DEFS, [])
    expect(fresh[0]).toEqual({ stop: 1, arrival: { kind: 'insect', id: 'shield' } })
  })
})

describe('markSeen', () => {
  it('adds keys after those there, each once, and returns a new save', () => {
    const before = markSeen(defaultSave(), ['plant:bramblet'])
    const after = markSeen(before, ['insect:ant', 'plant:bramblet', 'insect:ant'])
    expect(after.seen).toEqual(['plant:bramblet', 'insect:ant'])
    expect(before.seen).toEqual(['plant:bramblet'])
    expect(after).not.toBe(before)
  })

  it('checks no key: one that no definition knows is kept in memory and dropped by the next load', () => {
    // markSeen has no definitions to ask. Its callers pass arrival keys of the campaign's definitions
    // (the contents of a level, the stars card, what a tutorial teaches); any other key is not stored
    // progress, and the round trip below does not cover it.
    const odd = markSeen(defaultSave(), ['plant:nope', 'plant:bramblet'])
    expect(odd.seen).toEqual(['plant:nope', 'plant:bramblet'])
    expect(sanitize(JSON.parse(JSON.stringify(odd))).seen).toEqual(['plant:bramblet'])
  })
})

describe('round trip', () => {
  it('sanitizeV2 of a stored copy equals any save the helpers produce from the campaign`s levels and keys', () => {
    let save = defaultSave()
    const saves: SaveData[] = [save]
    save = recordWin(save, a(1), win(), 12).save
    saves.push(save)
    save = recordWin(save, a(2), win(true, true), 20).save
    saves.push(save)
    save = recordWin(save, a(2), win(), 1).save
    saves.push(save)
    save = recordWin(save, a(3), win(false), a(3).crispBites).save
    saves.push(save)
    save = markSeen(save, ['feature:stars', 'plant:gumweed'])
    saves.push(save)
    save = {
      ...save,
      settings: { soundVolume: 0.3, muted: true, motion: 'full', speed: 3 },
      tutorial: { [V1_TUTORIAL_ID]: true },
    }
    saves.push(save)
    saves.push(migrate({ best: { a1: 0, a2: 19.5, b4: 3 }, muted: true, tutorialDone: true }))
    for (const each of saves) expect(sanitize(JSON.parse(JSON.stringify(each)))).toEqual(each)
  })
})

describe('browserStorage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is null where there is no localStorage', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(browserStorage()).toBeNull()
  })

  it('is null where touching localStorage throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError')
      },
    })
    try {
      expect(browserStorage()).toBeNull()
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: undefined,
        writable: true,
      })
    }
  })

  it('hands back the real thing when it is there', () => {
    const storage = memory()
    vi.stubGlobal('localStorage', storage)
    expect(browserStorage()).toBe(storage)
  })
})
