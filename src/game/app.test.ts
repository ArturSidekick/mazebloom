/**
 * The shell's wiring of the test hook, on a stand-in window with a stand-in HUD, renderer and audio.
 * app.ts is bound to the DOM, so the Playwright specs cover it in a real browser; this pins the hook's
 * own promises (hook.ts) where a browser spec would only find them by accident. Levels are fixtures,
 * played as practice on TEST_DEFS.
 */
import { describe, expect, it } from 'vitest'
import type { AudioEngine } from '../audio/types.ts'
import type { Renderer } from '../render/types.ts'
import type { Hud, HudHandlers, Screen } from '../ui/types.ts'
import { createApp, type App } from './app.ts'
import { SAVE_KEY, type StorageLike } from './save.ts'
import type { LevelDef } from '../sim/types.ts'
import { FIRST, ONE_ANT, TEST_DEFS } from './testkit.ts'

interface Rig {
  app: App
  storage: Map<string, string>
  /** Calls the stand-in audio received, by method name. */
  audio: string[]
  handlers: () => HudHandlers
  screen: () => Screen | null
}

/** A stand-in whose every method does nothing and records its name (takeHitStop holds nothing back). */
function stub<T>(calls: string[]): T {
  return new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === 'then') return undefined
        if (name === 'takeHitStop') return () => 0
        if (name === 'isMuted') return () => false
        return () => {
          calls.push(String(name))
        }
      },
    },
  ) as T
}

function rig(): Rig {
  const storage = new Map<string, string>()
  const store: StorageLike = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => void storage.set(key, value),
    removeItem: (key) => void storage.delete(key),
  }
  const documentElement = Object.assign(new EventTarget(), {
    setAttribute: () => {},
    removeAttribute: () => {},
  })
  const document = Object.assign(new EventTarget(), { documentElement, activeElement: null, hidden: false })
  const win = Object.assign(new EventTarget(), {
    document,
    performance: { now: () => 0 },
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
  })
  const audio: string[] = []
  let handlers: HudHandlers | null = null
  let last: Screen | null = null
  const hud: Hud = {
    render: (screen) => {
      last = screen
    },
    fieldRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    dewAnchor: () => null,
    isOverUi: () => false,
  }
  const app = createApp({
    window: win as unknown as Window,
    canvas: { clientWidth: 800, clientHeight: 600 } as unknown as HTMLCanvasElement,
    uiRoot: { contains: () => false } as unknown as HTMLElement,
    createHud: (_root, given) => {
      handlers = given
      return hud
    },
    renderer: stub<Renderer>([]),
    audio: stub<AudioEngine>(audio),
    storage: store,
  })
  return { app, storage, audio, handlers: () => handlers!, screen: () => last }
}

describe('the hook', () => {
  it('resetSave() during a level drops the attempt and returns to the menu of a fresh game (save.md)', () => {
    const r = rig()
    r.app.hook.putSave({ seen: ['feature:stars'], settings: { muted: true } })
    expect(r.app.hook.startLevel(ONE_ANT, { defs: TEST_DEFS, seed: 1 })).toBe(true)
    r.app.hook.setPaused(true)
    r.audio.length = 0

    r.app.hook.resetSave()

    const state = r.app.hook.state()
    expect(state).toMatchObject({ screen: 'menu', level: null, practice: false, muted: false })
    expect(r.app.hook.save().seen).toEqual([])
    expect(r.storage.has(SAVE_KEY)).toBe(false)
    expect(r.audio).toContain('reset')
    // the HUD is shown the menu at once, not a frame later
    expect(r.screen()?.screen).toBe('menu')
  })

  it('resetSave() on the menu leaves it there with every setting back at its default', () => {
    const r = rig()
    r.app.hook.putSave({ settings: { muted: true, speed: 2 } })
    r.app.hook.resetSave()
    expect(r.app.hook.state()).toMatchObject({ screen: 'menu', level: null, muted: false, speed: 1 })
  })
})

describe('the goals and a tutorial (CLAUDE.md, Three stars)', () => {
  it('on an attempt that starts with a tutorial the goals wait, also once the stars card has been seen and after Skip; without it they show', () => {
    // the fixture First Furrow (the tutorial is keyed to its id) with a Dare its tutorial build breaks
    const level: LevelDef = { ...FIRST, dare: { kind: 'maxPlants', count: 2 } }
    const r = rig()
    r.app.hook.putSave({ seen: ['feature:stars'] })
    const goals = () => {
      const screen = r.screen()
      return screen?.screen === 'playing' ? screen.hud.goals : undefined
    }
    expect(r.app.hook.startLevel(level, { defs: TEST_DEFS, seed: 1, tutorial: true })).toBe(true)
    r.app.hook.advance(1)
    expect(r.app.hook.state().caption, 'the tutorial runs').not.toBeNull()
    expect(goals()).toBeNull()
    // a skip does not bring them in mid-attempt, where the tutorial's build may already break the Dare
    r.handlers().skipTutorial()
    r.app.hook.advance(1)
    expect(r.app.hook.state().caption, 'the tutorial was skipped').toBeNull()
    expect(goals()).toBeNull()
    expect(r.app.hook.startLevel(level, { defs: TEST_DEFS, seed: 1, tutorial: false })).toBe(true)
    r.app.hook.advance(1)
    expect(goals()).toMatchObject({ dare: { kind: 'maxPlants', state: 'open' } })
  })
})

describe('practice and the save (hook.ts: a practice level never writes progress)', () => {
  it('a practice win records no level, nothing seen and no tutorial', () => {
    const r = rig()
    r.app.hook.putSave({ seen: ['feature:stars'] })
    const before = r.app.hook.save()
    r.app.hook.startLevel(ONE_ANT, { defs: TEST_DEFS, seed: 1 })
    r.app.hook.command({ type: 'call' })
    r.app.hook.advance(60 * 120)
    expect(r.app.hook.state().phase).toBe('won')
    const after = r.app.hook.save()
    expect(after.levels).toEqual(before.levels)
    expect(after.seen).toEqual(before.seen)
    expect(after.tutorial).toEqual(before.tutorial)
  })

  it('a mute pressed during practice is a setting, not progress, and is kept', () => {
    const r = rig()
    r.app.hook.startLevel(ONE_ANT, { defs: TEST_DEFS, seed: 1 })
    r.handlers().toggleMute()
    expect(r.app.hook.state().muted).toBe(true)
    expect(JSON.parse(r.storage.get(SAVE_KEY)!).settings.muted).toBe(true)
  })
})
