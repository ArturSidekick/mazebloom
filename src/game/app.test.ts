/**
 * The shell's wiring of the test hook, on a stand-in window with a stand-in HUD, renderer and audio.
 * app.ts is bound to the DOM, so the Playwright specs cover it in a real browser; this pins the hook's
 * own promises (hook.ts) where a browser spec would only find them by accident. Levels are fixtures,
 * played as practice on TEST_DEFS.
 */
import { describe, expect, it } from 'vitest'
import type { AudioEngine } from '../audio/types.ts'
import type { Renderer, ViewState } from '../render/types.ts'
import type { Hud, HudHandlers, Screen } from '../ui/types.ts'
import { createApp, type App } from './app.ts'
import { SAVE_KEY, type StorageLike } from './save.ts'
import type { LevelDef } from '../sim/types.ts'
import { CHARGE, FIRST, ONE_ANT, TEST_DEFS } from './testkit.ts'

interface Rig {
  app: App
  storage: Map<string, string>
  /** Calls the stand-in audio received, by method name ('play:tap' for a sound played). */
  audio: string[]
  /** The views the stand-in renderer was asked to draw, frame by frame. */
  views: ViewState[]
  /** A mouse click on the middle of cell (x, y) of the field, through the stand-in window. */
  click: (x: number, y: number) => void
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
        return (...args: unknown[]) => {
          calls.push(name === 'play' ? `play:${String(args[0])}` : String(name))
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
  const views: ViewState[] = []
  const renderer = stub<Renderer>([])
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
    renderer: new Proxy(renderer, {
      get: (target, name) =>
        name === 'draw'
          ? (_world: unknown, view: ViewState) => void views.push(view)
          : Reflect.get(target, name),
    }),
    audio: stub<AudioEngine>(audio),
    storage: store,
  })
  const click = (x: number, y: number): void => {
    const point = app.hook.cellPoint(x, y)!
    for (const type of ['pointerdown', 'pointerup']) {
      const event = Object.assign(new Event(type), {
        pointerType: 'mouse',
        pointerId: 1,
        button: 0,
        buttons: type === 'pointerdown' ? 1 : 0,
        clientX: point.x,
        clientY: point.y,
      })
      win.dispatchEvent(event)
    }
  }
  return { app, storage, audio, views, click, handlers: () => handlers!, screen: () => last }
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

/** The level's HUD as last rendered, or null off the field. */
function hudOf(r: Rig) {
  const screen = r.screen()
  return screen && 'hud' in screen ? screen.hud : null
}

/**
 * CHARGE as practice with its cards: the cards of the start closed in calm, the wave called, and the
 * Rhinoceros Beetle out with its one wave spawned, so a rush (which reaches the Garden Ant's card) is on
 * offer. Frames run on a clock of their own, a tick at a time.
 */
function chargeFought(): Rig & { frame: () => void } {
  const r = rig()
  let at = 0
  const frame = () => {
    at += 1000 / 60
    r.app.frame(at)
  }
  expect(r.app.hook.startLevel(CHARGE, { defs: TEST_DEFS, seed: 1, cards: true })).toBe(true)
  frame()
  for (let i = 0; i < 10 && r.app.hook.state().card !== null; i++) r.handlers().dismissArrival()
  expect(r.app.hook.state().card).toBeNull()
  r.handlers().call()
  r.app.hook.advance(60)
  frame()
  expect(r.app.hook.state()).toMatchObject({ phase: 'wave', card: null, spawningDone: true })
  expect(hudOf(r)?.call.kind).toBe('rush')
  return { ...r, frame }
}

describe('a card over a fight holds its sound too (a charge must not rumble on behind it)', () => {
  it('in calm a card leaves the sound alone: its chime and its taps are heard', () => {
    const r = rig()
    let at = 0
    r.app.hook.startLevel(CHARGE, { defs: TEST_DEFS, seed: 1, cards: true })
    r.audio.length = 0
    r.app.frame((at += 16))
    expect(r.app.hook.state().card).not.toBeNull()
    r.handlers().dismissArrival()
    expect(r.audio).toContain('play:arrival')
    expect(r.audio).toContain('play:tap')
    expect(r.audio).not.toContain('suspend')
    expect(r.audio).not.toContain('resume')
  })

  it('a rush that brings up a card suspends the sound before the card chimes, and closing it resumes before its tap', () => {
    const r = chargeFought()
    r.audio.length = 0
    r.handlers().call()
    expect(r.app.hook.state().card).toBe('insect:ant')
    r.frame()
    expect(r.audio[0]).toBe('suspend')
    expect(r.audio.filter((call) => call === 'suspend')).toHaveLength(1)
    // the card's chime is asked for after the suspend, so it is dropped rather than heard at the close
    expect(r.audio.indexOf('play:arrival')).toBeGreaterThan(0)
    // the stop owes more than one card: the sound comes back with the last
    r.audio.length = 0
    for (let i = 0; i < 10 && r.app.hook.state().card !== null; i++) {
      expect(r.audio).not.toContain('resume')
      r.handlers().dismissArrival()
    }
    expect(r.app.hook.state().card).toBeNull()
    expect(r.audio.slice(-2)).toEqual(['resume', 'play:tap'])
    expect(r.audio.filter((call) => call === 'resume')).toHaveLength(1)
    // the rush they held is sent once the last card is closed
    r.app.hook.advance(1)
    expect(r.app.hook.state().wave).toBe(1)
  })

  it("the selected plant's card opened mid-wave: suspended before its tap, resumed before the closing tap", () => {
    const r = rig()
    r.app.hook.startLevel(CHARGE, { defs: TEST_DEFS, seed: 1 })
    r.app.hook.command({ type: 'place', plant: 'lancegrass', x: 1, y: 1 })
    r.app.hook.command({ type: 'call' })
    r.app.hook.advance(120)
    r.app.frame(16)
    r.click(1, 1)
    expect(r.app.hook.state()).toMatchObject({ phase: 'wave', selected: r.app.hook.state().plants[0]!.id })
    r.audio.length = 0
    r.handlers().inspectSelection()
    expect(r.app.hook.state().card).toBe('plant:lancegrass')
    // the opening tap comes after the suspend, so it is lost rather than heard when the card closes
    expect(r.audio).toEqual(['suspend', 'play:tap'])
    r.audio.length = 0
    r.handlers().dismissArrival()
    expect(r.audio).toEqual(['resume', 'play:tap'])
  })

  it('paused under the card, the sound stays off when the card closes, and comes back with Resume', () => {
    const r = chargeFought()
    r.handlers().call()
    r.frame()
    r.app.hook.setPaused(true)
    // unpaused while the card still lies over the fight: still quiet
    r.app.hook.setPaused(false)
    expect(r.audio.slice(r.audio.lastIndexOf('suspend'))).not.toContain('resume')
    r.app.hook.setPaused(true)
    r.audio.length = 0
    for (let i = 0; i < 10 && r.app.hook.state().card !== null; i++) r.handlers().dismissArrival()
    expect(r.app.hook.state().card).toBeNull()
    expect(r.audio).not.toContain('resume')
    r.app.hook.setPaused(false)
    expect(r.audio).toContain('resume')
  })

  it('leaving the level from under a card wakes the sound for the menu, with every loop stopped', () => {
    const r = chargeFought()
    r.handlers().call()
    r.frame()
    r.audio.length = 0
    r.app.hook.toMenu()
    expect(r.audio).toEqual(['reset', 'resume'])
    r.app.frame(100000)
    expect(r.audio).not.toContain('suspend')
  })
})

describe('the boss the HUD points at is rung on the field (HudHandlers.markBoss, ViewState.markedInsect)', () => {
  it('for as long as the bar is pointed at, and no longer than the boss lives', () => {
    const r = chargeFought()
    const marked = () => r.views[r.views.length - 1]?.markedInsect
    expect(marked()).toBe(-1)
    const bar = hudOf(r)?.bosses[0]
    expect(bar).toMatchObject({ kind: 'rhino' })
    r.handlers().markBoss(bar!.insectId)
    r.frame()
    expect(marked()).toBe(bar!.insectId)
    r.handlers().markBoss(null)
    r.frame()
    expect(marked()).toBe(-1)
    // an id that is no boss alive rings nothing
    r.handlers().markBoss(bar!.insectId + 1000)
    r.frame()
    expect(marked()).toBe(-1)
    // the beetle reaches the apple: the ring goes with it, and stays gone
    r.handlers().markBoss(bar!.insectId)
    r.app.hook.advance(60 * 60)
    expect(hudOf(r)?.bosses).toEqual([])
    r.frame()
    expect(marked()).toBe(-1)
  })

  it('a new attempt starts with nothing rung', () => {
    const r = chargeFought()
    const bar = hudOf(r)?.bosses[0]
    r.handlers().markBoss(bar!.insectId)
    r.handlers().restart()
    r.app.frame(1e6)
    r.app.hook.command({ type: 'call' })
    r.app.hook.advance(60)
    r.app.frame(1e6 + 16)
    expect(r.views[r.views.length - 1]?.markedInsect).toBe(-1)
  })
})
