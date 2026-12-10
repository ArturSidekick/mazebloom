/**
 * The pointer and keyboard flows of input.ts, driven with hand-made events on a stand-in window. The
 * real thing (real mouse, real touch, the real HUD) is covered by the Playwright specs; this pins the
 * rules: nothing is committed on the way down, a release over the HUD cancels, one press plants once.
 */
import { describe, expect, it } from 'vitest'
import { fitCamera } from '../render/camera.ts'
import type { Armed } from '../render/types.ts'
import { TICK_DT } from '../sim/constants.ts'
import { plantAtCell } from '../sim/index.ts'
import { createInput, type Input } from './input.ts'
import { createSession, type Session } from './session.ts'
import { FIRST, TEST_DEFS } from './testkit.ts'

const CELL = 60
/** The field is 9 x 9 cells from the top left; everything below it is "the tray". */
const TRAY_Y = 9 * CELL
const BRAMBLET: Armed = { kind: 'plant', plant: 'bramblet' }
const LANCE: Armed = { kind: 'plant', plant: 'lancegrass' }
const SPRAY: Armed = { kind: 'bonus', bonus: 'spray' }

interface Rig {
  session: Session
  input: Input
  win: EventTarget
  root: EventTarget
  sounds: string[]
  keys: string[]
  /** Set to false to stand for the menu, the paused sheet or the result sheet. */
  live: { on: boolean }
  /** What document.activeElement is, and whether it was blurred. */
  focus: { element: { blur(): void } | null; blurred: number; inUi: boolean }
  step(): void
}

function rig(): Rig {
  const sounds: string[] = []
  const keys: string[] = []
  const live = { on: true }
  const focus: Rig['focus'] = { element: null, blurred: 0, inUi: true }
  // the fixture First Furrow on the fixture definitions: the dew below is theirs
  const session = createSession(
    FIRST,
    { seed: 1, tutorial: false, defs: TEST_DEFS },
    {
      renderer: { reset: () => {}, onEvents: () => {}, takeHitStop: () => 0 },
      audio: { onEvents: () => {}, play: () => {} },
    },
  )
  const root = new EventTarget()
  const win = Object.assign(new EventTarget(), {
    document: {
      documentElement: root,
      get activeElement() {
        return focus.element
      },
    },
  })
  const camera = fitCamera(9, 9, { x: 0, y: 0, width: 9 * CELL, height: 9 * CELL }, { margin: 0 })
  expect(camera.cell).toBe(CELL)
  const input = createInput(win as unknown as Window, {
    session: () => (live.on ? session : null),
    camera: () => camera,
    isOverUi: (_x, y) => y >= TRAY_Y,
    marksDare: () => false,
    uiRoot: { contains: () => focus.inUi },
    unlockAudio: () => sounds.push('unlock'),
    play: (id) => sounds.push(id),
    keys: {
      call: () => keys.push('call'),
      togglePause: () => keys.push('pause'),
      cycleSpeed: () => keys.push('speed'),
      toggleMute: () => keys.push('mute'),
      escape: () => {
        keys.push('escape')
        return false
      },
    },
  })
  return { session, input, win, root, sounds, keys, live, focus, step: () => session.frame(TICK_DT, true) }
}

function centre(x: number, y: number): { x: number; y: number } {
  return { x: x * CELL + CELL / 2, y: y * CELL + CELL / 2 }
}
const TRAY = { x: 100, y: TRAY_Y + 40 }

interface PointerInit {
  id?: number
  type?: 'mouse' | 'touch'
  button?: number
  buttons?: number
}

function pointer(kind: string, at: { x: number; y: number }, init: PointerInit = {}): PointerEvent {
  const type = init.type ?? 'mouse'
  return Object.assign(new Event(kind, { cancelable: true }), {
    pointerId: init.id ?? (type === 'mouse' ? 1 : 7),
    pointerType: type,
    clientX: at.x,
    clientY: at.y,
    button: init.button ?? 0,
    buttons: init.buttons ?? (kind === 'pointerup' ? 0 : 1),
  }) as unknown as PointerEvent
}

function fire(r: Rig, kind: string, at: { x: number; y: number }, init: PointerInit = {}): void {
  r.win.dispatchEvent(pointer(kind, at, init))
}

/** A press on a tray item as the HUD reports it: the handler first, then the event reaches the window. */
function pressTray(r: Rig, item: Armed, init: PointerInit = {}): void {
  const event = pointer('pointerdown', TRAY, init)
  r.input.pressItem(item, event)
  r.win.dispatchEvent(event)
}

function key(r: Rig, value: string, extra: Record<string, unknown> = {}): Event {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: value,
    code: /^\d$/.test(value) ? `Digit${value}` : '',
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...extra,
  })
  r.win.dispatchEvent(event)
  return event
}

function plants(r: Rig): string[] {
  return r.session.world.plants.map((p) => `${p.kind}@${p.x},${p.y}`)
}

describe('placing with a mouse', () => {
  it('shows the ghost on hover and commits on the release, never on the press', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointermove', centre(4, 4), { buttons: 0 })
    expect(r.input.view()).toMatchObject({ touch: false, pointer: centre(4, 4) })
    expect(r.input.view().ghost).toMatchObject({ kind: 'plant', plant: 'bramblet', x: 4, y: 4 })

    fire(r, 'pointerdown', centre(4, 4))
    r.step()
    expect(plants(r)).toEqual([])
    fire(r, 'pointerup', centre(4, 4))
    r.step()
    expect(plants(r)).toEqual(['bramblet@4,4'])
    // the plant stays in hand, and the mouse keeps its ghost
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(r.input.view().ghost).toMatchObject({ x: 4, y: 4 })
    expect(r.input.view().ghost?.check).toMatchObject({ ok: false, reason: 'occupied' })
  })

  it('one click is one plant', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointerdown', centre(2, 2))
    fire(r, 'pointerup', centre(2, 2))
    for (let i = 0; i < 5; i++) r.step()
    expect(plants(r)).toEqual(['bramblet@2,2'])
    expect(r.session.world.dew).toBe(100)
  })

  it('hides the ghost over the HUD and off the field', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointermove', TRAY, { buttons: 0 })
    expect(r.input.view()).toEqual({ ghost: null, touch: false, pointer: null })
    fire(r, 'pointermove', { x: 9 * CELL + 30, y: 100 }, { buttons: 0 })
    expect(r.input.view()).toEqual({ ghost: null, touch: false, pointer: { x: 9 * CELL + 30, y: 100 } })
    fire(r, 'pointermove', centre(1, 1), { buttons: 0 })
    r.root.dispatchEvent(new Event('pointerleave'))
    expect(r.input.view().ghost).toBeNull()
  })

  it('a press on a tray item arms it and can be dragged straight onto the field', () => {
    const r = rig()
    pressTray(r, BRAMBLET)
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(r.sounds).toContain('arm')
    fire(r, 'pointermove', centre(4, 4))
    expect(r.input.view().ghost).toMatchObject({ x: 4, y: 4 })
    fire(r, 'pointerup', centre(4, 4))
    r.step()
    expect(plants(r)).toEqual(['bramblet@4,4'])
    expect(r.session.armed).toEqual(BRAMBLET)
  })

  it('a click on a tray item arms it and plants nothing', () => {
    const r = rig()
    pressTray(r, BRAMBLET)
    fire(r, 'pointerup', TRAY)
    r.step()
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(plants(r)).toEqual([])
  })

  it('pressing the item in hand puts it down; dragging it out picks it up again', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    pressTray(r, BRAMBLET)
    expect(r.session.armed).toBeNull()
    fire(r, 'pointerup', TRAY)
    expect(r.session.armed).toBeNull()

    r.input.toggleArm(BRAMBLET)
    pressTray(r, BRAMBLET)
    expect(r.session.armed).toBeNull()
    fire(r, 'pointermove', centre(3, 3))
    expect(r.session.armed).toEqual(BRAMBLET)
    fire(r, 'pointerup', centre(3, 3))
    r.step()
    expect(plants(r)).toEqual(['bramblet@3,3'])
  })

  it('a release that never came does not leave a drag behind', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    pressTray(r, BRAMBLET)
    expect(r.session.armed).toBeNull()
    // the button was let go outside the window; the mouse comes back with no button down
    fire(r, 'pointermove', centre(3, 3), { buttons: 0 })
    expect(r.session.armed).toBeNull()
  })

  it('a keyboard activation of a tray item toggles it without waiting for a release', () => {
    const r = rig()
    const click = pointer('click', TRAY, { id: -1 })
    r.input.pressItem(BRAMBLET, click)
    expect(r.session.armed).toEqual(BRAMBLET)
    // an unrelated release over the field plants nothing
    fire(r, 'pointerup', centre(4, 4))
    r.step()
    expect(plants(r)).toEqual([])
    r.input.pressItem(BRAMBLET, pointer('pointerdown', TRAY, { id: -1 }))
    expect(r.session.armed).toBeNull()
  })

  it('right click disarms, then deselects, and plants nothing', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointerdown', centre(4, 4), { button: 2 })
    fire(r, 'pointerup', centre(4, 4), { button: 2 })
    r.step()
    expect(r.session.armed).toBeNull()
    expect(plants(r)).toEqual([])
    const menu = new Event('contextmenu', { cancelable: true })
    r.win.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
  })

  it('an attacker dropped on a wall grows it', () => {
    const r = rig()
    r.session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    r.step()
    r.input.toggleArm(LANCE)
    fire(r, 'pointermove', centre(4, 4), { buttons: 0 })
    expect(r.input.view().ghost).toMatchObject({ kind: 'plant', grow: true, growOk: true })
    fire(r, 'pointerdown', centre(4, 4))
    fire(r, 'pointerup', centre(4, 4))
    r.step()
    expect(plants(r)).toEqual(['lancegrass@4,4'])
    expect(r.session.world.dew).toBe(50)
    // now it is an attacker: the ghost is an ordinary refused placement
    expect(r.input.view().ghost).toMatchObject({ kind: 'plant', grow: false })
  })
})

describe('placing with a finger', () => {
  const touch = { type: 'touch' } as const

  it('the ghost appears under the finger, follows it, and the release plants', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    expect(r.input.view().ghost).toBeNull()
    fire(r, 'pointerdown', centre(2, 4), touch)
    expect(r.input.view()).toMatchObject({ touch: true, pointer: centre(2, 4) })
    expect(r.input.view().ghost).toMatchObject({ x: 2, y: 4 })
    r.step()
    expect(plants(r)).toEqual([])
    fire(r, 'pointermove', centre(4, 4), touch)
    expect(r.input.view().ghost).toMatchObject({ x: 4, y: 4 })
    fire(r, 'pointerup', centre(4, 4), touch)
    r.step()
    expect(plants(r)).toEqual(['bramblet@4,4'])
    // a lifted finger leaves no ghost, and the plant stays in hand
    expect(r.input.view()).toEqual({ ghost: null, touch: false, pointer: null })
    expect(r.session.armed).toEqual(BRAMBLET)
  })

  it('a drag from the tray shows the ghost once it enters the field', () => {
    const r = rig()
    pressTray(r, BRAMBLET, touch)
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(r.input.view().ghost).toBeNull()
    fire(r, 'pointermove', { x: TRAY.x, y: TRAY_Y + 5 }, touch)
    expect(r.input.view().ghost).toBeNull()
    fire(r, 'pointermove', centre(1, 8), touch)
    expect(r.input.view()).toMatchObject({ touch: true })
    expect(r.input.view().ghost).toMatchObject({ x: 1, y: 8 })
    fire(r, 'pointerup', centre(1, 8), touch)
    r.step()
    expect(plants(r)).toEqual(['bramblet@1,8'])
  })

  it('released over the HUD or off the field, nothing is planted and the item stays in hand', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointerdown', centre(4, 4), touch)
    fire(r, 'pointermove', TRAY, touch)
    fire(r, 'pointerup', TRAY, touch)
    r.step()
    fire(r, 'pointerdown', centre(4, 4), touch)
    fire(r, 'pointerup', { x: 9 * CELL + 20, y: 100 }, touch)
    r.step()
    expect(plants(r)).toEqual([])
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(r.input.view().ghost).toBeNull()
  })

  it('a cancelled touch plants nothing', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointerdown', centre(4, 4), touch)
    fire(r, 'pointercancel', centre(4, 4), touch)
    expect(r.input.view().ghost).toBeNull()
    fire(r, 'pointerup', centre(4, 4), touch)
    r.step()
    expect(plants(r)).toEqual([])
  })

  it('only the finger that went down commits', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    fire(r, 'pointerdown', centre(4, 4), { type: 'touch', id: 7 })
    fire(r, 'pointerup', centre(6, 6), { type: 'touch', id: 8 })
    r.step()
    expect(plants(r)).toEqual([])
    fire(r, 'pointerup', centre(4, 4), { type: 'touch', id: 7 })
    r.step()
    expect(plants(r)).toEqual(['bramblet@4,4'])
  })

  it('a bonus is dropped on release and refused in calm with the item still in hand', () => {
    const r = rig()
    r.input.toggleArm(SPRAY)
    fire(r, 'pointerdown', centre(2, 4), touch)
    expect(r.input.view().ghost).toMatchObject({ kind: 'bonus', bonus: 'spray', x: 2, y: 4 })
    fire(r, 'pointerup', centre(2, 4), touch)
    r.step()
    expect(r.session.toast?.text).toBe('Save it for the bugs')
    expect(r.session.armed).toEqual(SPRAY)
    r.session.command({ type: 'call' })
    r.step()
    fire(r, 'pointerdown', centre(2, 4), touch)
    fire(r, 'pointerup', centre(2, 4), touch)
    r.step()
    expect(r.session.world.charges.spray).toBe(1)
    expect(r.session.armed).toBeNull()
  })
})

describe('with nothing in hand', () => {
  it('a tap on a plant selects it, a second tap or a tap on bare ground lets go', () => {
    const r = rig()
    r.session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    r.step()
    const id = plantAtCell(r.session.world, 4, 4)!.id
    for (const type of ['mouse', 'touch'] as const) {
      fire(r, 'pointerdown', centre(4, 4), { type })
      expect(r.session.selected).toBe(-1)
      fire(r, 'pointerup', centre(4, 4), { type })
      expect(r.session.selected).toBe(id)
      fire(r, 'pointerdown', centre(4, 4), { type })
      fire(r, 'pointerup', centre(4, 4), { type })
      expect(r.session.selected).toBe(-1)
      fire(r, 'pointerdown', centre(4, 4), { type })
      fire(r, 'pointerup', centre(4, 4), { type })
      fire(r, 'pointerdown', centre(6, 6), { type })
      fire(r, 'pointerup', centre(6, 6), { type })
      expect(r.session.selected).toBe(-1)
    }
    expect(plants(r)).toEqual(['bramblet@4,4'])
  })

  it('a drag across cells is not a tap, and a press that began on the HUD selects nothing', () => {
    const r = rig()
    r.session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    r.step()
    fire(r, 'pointerdown', centre(2, 4), { type: 'touch' })
    fire(r, 'pointermove', centre(4, 4), { type: 'touch' })
    fire(r, 'pointerup', centre(4, 4), { type: 'touch' })
    expect(r.session.selected).toBe(-1)
    fire(r, 'pointerdown', TRAY)
    fire(r, 'pointerup', centre(4, 4))
    expect(r.session.selected).toBe(-1)
  })

  it('an empty bonus cannot be picked up, and says so', () => {
    const r = rig()
    r.session.command({ type: 'call' })
    r.session.command({ type: 'bonus', bonus: 'spray', x: 1, y: 4 })
    r.step()
    for (let i = 0; i < 200; i++) r.step()
    r.session.command({ type: 'bonus', bonus: 'spray', x: 1, y: 4 })
    r.step()
    expect(r.session.world.charges.spray).toBe(0)
    expect(r.input.toggleArm(SPRAY)).toBe(false)
    expect(r.session.armed).toBeNull()
    expect(r.session.toast?.text).toBe('No charges left')
    expect(r.sounds).toContain('error')
  })
})

describe('while the level cannot be played (menu, paused, result)', () => {
  it('nothing is armed, planted or selected', () => {
    const r = rig()
    r.input.toggleArm(BRAMBLET)
    r.live.on = false
    fire(r, 'pointermove', centre(4, 4), { buttons: 0 })
    expect(r.input.view()).toEqual({ ghost: null, touch: false, pointer: null })
    fire(r, 'pointerdown', centre(4, 4))
    fire(r, 'pointerup', centre(4, 4))
    pressTray(r, LANCE)
    key(r, '2')
    key(r, ' ')
    r.step()
    expect(plants(r)).toEqual([])
    expect(r.session.armed).toEqual(BRAMBLET)
    expect(r.keys).toEqual([])
  })
})

describe('the keyboard', () => {
  it('unlocks audio on every key and every press', () => {
    const r = rig()
    key(r, 'x')
    fire(r, 'pointerdown', centre(1, 1))
    expect(r.sounds.filter((s) => s === 'unlock')).toHaveLength(2)
  })

  it('1-4 and Q, W pick up tray items; the same key puts the item down', () => {
    const r = rig()
    key(r, '1')
    expect(r.session.armed).toEqual(BRAMBLET)
    key(r, '2')
    expect(r.session.armed).toEqual(LANCE)
    key(r, '2')
    expect(r.session.armed).toBeNull()
    key(r, 'q')
    expect(r.session.armed).toEqual(SPRAY)
    key(r, '3') // First Furrow has no third plant
    expect(r.session.armed).toEqual(SPRAY)
  })

  it('Space and Enter call the wave, unless a control has the focus', () => {
    const r = rig()
    expect(key(r, ' ').defaultPrevented).toBe(true)
    key(r, 'Enter')
    expect(r.keys).toEqual(['call', 'call'])
    // Events here are dispatched on the stand-in window, so it is their target: let it pass for a button
    // that has the focus. Its own click will do what the key means; the game must not act as well.
    Object.assign(r.win, { closest: (selector: string) => (selector.includes('button') ? {} : null) })
    expect(key(r, ' ').defaultPrevented).toBe(false)
    key(r, 'Enter')
    expect(r.keys).toEqual(['call', 'call'])
    // other keys still reach the game from there
    key(r, '1')
    expect(r.session.armed).toEqual(BRAMBLET)
  })

  it('P pauses, F changes speed, M mutes; held keys and shortcuts are ignored', () => {
    const r = rig()
    key(r, 'p')
    key(r, 'F')
    key(r, 'm')
    key(r, 'p', { repeat: true })
    key(r, 'm', { ctrlKey: true })
    key(r, 'f', { metaKey: true })
    expect(r.keys).toEqual(['pause', 'speed', 'mute'])
  })

  it('Escape disarms, then deselects, then goes to the shell', () => {
    const r = rig()
    r.session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    r.step()
    r.session.select(plantAtCell(r.session.world, 4, 4)!.id)
    r.input.toggleArm(LANCE)
    key(r, 'Escape')
    expect(r.session.armed).toBeNull()
    expect(r.keys).toEqual([])
    r.session.select(plantAtCell(r.session.world, 4, 4)!.id)
    key(r, 'Escape')
    expect(r.session.selected).toBe(-1)
    expect(r.keys).toEqual([])
    key(r, 'Escape')
    expect(r.keys).toEqual(['escape'])
  })
})

describe('focus', () => {
  it('a HUD button pressed with a pointer gives the keyboard back', () => {
    const r = rig()
    r.focus.element = {
      blur: () => {
        r.focus.blurred += 1
      },
    }
    fire(r, 'pointerup', TRAY)
    expect(r.focus.blurred).toBe(1)
    // focus outside the HUD is left alone
    r.focus.inUi = false
    fire(r, 'pointerup', TRAY)
    expect(r.focus.blurred).toBe(1)
  })
})

describe('dispose', () => {
  it('stops listening', () => {
    const r = rig()
    r.input.dispose()
    key(r, '1')
    fire(r, 'pointerdown', centre(4, 4))
    expect(r.session.armed).toBeNull()
    expect(r.sounds).toEqual([])
  })
})
