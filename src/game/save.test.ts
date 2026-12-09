import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  browserStorage,
  clearSave,
  defaultSave,
  isUnlocked,
  loadSave,
  migrateSave,
  parseSave,
  recordWin,
  SAVE_KEY,
  writeSave,
  type StorageLike,
} from './save.ts'

const IDS = ['one', 'two', 'three']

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

describe('loading a save', () => {
  it('uses one versioned key', () => {
    expect(SAVE_KEY).toBe('mazebloom.save.v1')
  })

  it('starts fresh when nothing is stored', () => {
    expect(loadSave(memory(), IDS)).toEqual(defaultSave())
    expect(defaultSave()).toEqual({ version: 1, best: {}, unlocked: [], muted: false, tutorialDone: false })
  })

  it('starts fresh without storage, and when storage throws', () => {
    expect(loadSave(null, IDS)).toEqual(defaultSave())
    expect(() => loadSave(broken, IDS)).not.toThrow()
    expect(loadSave(broken, IDS)).toEqual(defaultSave())
  })

  it('starts fresh from text that is not a save', () => {
    for (const text of ['', '{', 'null', '42', '"hello"', '[1,2,3]', 'undefined', '{"best":']) {
      expect(parseSave(text, IDS), text).toEqual(defaultSave())
    }
    expect(parseSave(null, IDS)).toEqual(defaultSave())
  })

  it('keeps what is sound and drops what is not, field by field', () => {
    const save = migrateSave(
      {
        version: 1,
        best: { one: 17.9, two: 'lots', gone: 12, three: -4 },
        unlocked: ['two', 7, 'gone', null],
        muted: 'yes',
        tutorialDone: true,
        extra: { anything: 1 },
      },
      IDS,
    )
    expect(save).toEqual({
      version: 1,
      best: { one: 17 },
      unlocked: ['one', 'two'],
      muted: false,
      tutorialDone: true,
    })
  })

  it('survives fields of the wrong shape', () => {
    expect(migrateSave({ best: [1, 2], unlocked: 'two', muted: 1, tutorialDone: null }, IDS)).toEqual(
      defaultSave(),
    )
    expect(migrateSave({ best: null, unlocked: { 0: 'two' } }, IDS)).toEqual(defaultSave())
    expect(migrateSave({ best: { one: Number.NaN, two: Number.POSITIVE_INFINITY } }, IDS).best).toEqual({})
  })

  it('unlocks the level after every level that was won, whatever the stored list says', () => {
    expect(migrateSave({ best: { one: 5, two: 0 }, unlocked: [] }, IDS).unlocked).toEqual([
      'one',
      'two',
      'three',
    ])
    // winning the last level unlocks nothing beyond it
    expect(migrateSave({ best: { three: 5 } }, IDS).unlocked).toEqual(['three'])
  })

  it('reads a save whatever version it claims, and always writes the current one', () => {
    for (const version of [undefined, 0, 1, 99, 'one']) {
      const save = migrateSave({ version, best: { one: 12 }, muted: true, tutorialDone: true }, IDS)
      expect(save, String(version)).toEqual({
        version: 1,
        best: { one: 12 },
        unlocked: ['one', 'two'],
        muted: true,
        tutorialDone: true,
      })
    }
  })

  it('never hands back the object it was given', () => {
    const raw = { best: { one: 3 }, unlocked: ['two'] }
    const save = migrateSave(raw, IDS)
    save.best.one = 99
    save.unlocked.push('three')
    expect(raw).toEqual({ best: { one: 3 }, unlocked: ['two'] })
  })
})

describe('writing a save', () => {
  it('round-trips through storage', () => {
    const storage = memory()
    const { save } = recordWin({ ...defaultSave(), muted: true }, IDS, 'one', 14)
    expect(writeSave(storage, save)).toBe(true)
    expect(Object.keys(storage.data)).toEqual([SAVE_KEY])
    expect(loadSave(storage, IDS)).toEqual(save)
  })

  it('reports failure instead of throwing', () => {
    expect(writeSave(null, defaultSave())).toBe(false)
    expect(writeSave(broken, defaultSave())).toBe(false)
    expect(() => clearSave(broken)).not.toThrow()
    expect(() => clearSave(null)).not.toThrow()
  })

  it('clears', () => {
    const storage = memory({ [SAVE_KEY]: '{"muted":true}', other: 'kept' })
    clearSave(storage)
    expect(storage.data).toEqual({ other: 'kept' })
  })
})

describe('progress', () => {
  it('the first level is always unlocked', () => {
    expect(isUnlocked(defaultSave(), IDS, 'one')).toBe(true)
    expect(isUnlocked(defaultSave(), IDS, 'two')).toBe(false)
    expect(isUnlocked(defaultSave(), IDS, 'nowhere')).toBe(false)
  })

  it('a win records the best and unlocks the next level', () => {
    const first = recordWin(defaultSave(), IDS, 'one', 12)
    expect(first.newBest).toBe(true)
    expect(first.save.best).toEqual({ one: 12 })
    expect(isUnlocked(first.save, IDS, 'two')).toBe(true)
    expect(isUnlocked(first.save, IDS, 'three')).toBe(false)
  })

  it('a worse win keeps the best, a better one raises it', () => {
    const first = recordWin(defaultSave(), IDS, 'one', 12).save
    const worse = recordWin(first, IDS, 'one', 9)
    expect(worse.newBest).toBe(false)
    expect(worse.save.best.one).toBe(12)
    const same = recordWin(first, IDS, 'one', 12)
    expect(same.newBest).toBe(false)
    const better = recordWin(first, IDS, 'one', 20)
    expect(better.newBest).toBe(true)
    expect(better.save.best.one).toBe(20)
  })

  it('does not change the save it was given', () => {
    const before = defaultSave()
    recordWin(before, IDS, 'one', 12)
    expect(before).toEqual(defaultSave())
  })

  it('winning the last level, or a level that does not exist, unlocks nothing new', () => {
    const last = recordWin(defaultSave(), IDS, 'three', 1)
    expect(last.save.unlocked).toEqual(['three'])
    const unknown = recordWin(defaultSave(), IDS, 'nowhere', 1)
    expect(unknown).toEqual({ save: defaultSave(), newBest: false })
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
