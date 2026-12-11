/**
 * Pointer and keyboard input, the same in spirit for a mouse and a finger.
 *
 * Everything is driven by pointer events on the window (never mouse or touch events, so nothing is
 * handled twice), which lets a press that starts on a tray item travel onto the field as a drag.
 * The rule: a placement is committed when the tracked pointer is RELEASED over a cell of the field,
 * never when it goes down. Released over the HUD or off the field, the placement is dropped and the item
 * stays in hand.
 */
import { screenToCell, type Camera } from '../render/camera.ts'
import type { Armed, Ghost } from '../render/types.ts'
import {
  checkBonus,
  checkGrow,
  checkPlace,
  plantAtCell,
  plantCoverage,
  sightLost,
  wouldBreakDare,
} from '../sim/index.ts'
import type { Command, PlaceCheck, World } from '../sim/types.ts'
import type { SoundId } from '../audio/types.ts'
import { BONUS_HOTKEYS, PLANT_HOTKEYS } from './screen.ts'
import type { Session } from './session.ts'

type PlantGhost = Extract<Ghost, { kind: 'plant' }>

export function sameItem(a: Armed | null, b: Armed | null): boolean {
  if (!a || !b) return a === b
  if (a.kind === 'plant') return b.kind === 'plant' && a.plant === b.plant
  return b.kind === 'bonus' && a.bonus === b.bonus
}

/** True when `item` dropped on (x, y) would grow the wall standing there instead of planting. */
export function wouldGrow(world: World, item: Armed, x: number, y: number): boolean {
  const plants = world.defs.plants
  if (item.kind !== 'plant' || plants[item.plant].wall) return false
  const standing = plantAtCell(world, x, y)
  return standing !== null && plants[standing.kind].wall
}

/** The command that dropping `item` on cell (x, y) sends. */
export function commandFor(world: World, item: Armed, x: number, y: number): Command {
  if (item.kind === 'bonus') return { type: 'bonus', bonus: item.bonus, x, y }
  if (wouldGrow(world, item, x, y)) return { type: 'grow', x, y, into: item.plant }
  return { type: 'place', plant: item.plant, x, y }
}

/**
 * What the renderer should preview for `item` held over cell (x, y). `dare`: the goals are shown (the
 * 'stars' card has been seen), so a ghost the sim would let through wears the cracked star when it
 * would break the Dare; until then no ghost does. A plant ghost is always of tier 1.
 */
export function ghostFor(world: World, item: Armed, x: number, y: number, dare = false): Ghost {
  if (item.kind === 'bonus') {
    const check = checkBonus(world, item.bonus, x, y)
    const breaksDare = dare && check.ok && wouldBreakDare(world, { type: 'bonus', bonus: item.bonus, x, y })
    return { kind: 'bonus', bonus: item.bonus, x, y, check, breaksDare }
  }
  const grow = wouldGrow(world, item, x, y)
  const check = checkPlace(world, item.plant, x, y)
  const growOk = grow && checkGrow(world, x, y, item.plant).ok
  const command: Command = grow
    ? { type: 'grow', x, y, into: item.plant }
    : { type: 'place', plant: item.plant, x, y }
  const lets = grow ? growOk : check.ok
  return {
    kind: 'plant',
    plant: item.plant,
    x,
    y,
    check,
    coverage: plantCoverage(world, item.plant, x, y, 1),
    grow,
    growOk,
    blinds: blindsFor(world, check, x, y),
    breaksDare: dare && lets && wouldBreakDare(world, command),
  }
}

/**
 * The refusals that say no plant can stand on the cell at all: the level is over, the plant is not on
 * offer, or the cell is off the field, not soil, or taken (a grow included: it is aimed at a wall, which
 * already blocks the view). Every other refusal (a bug on the cell, a cut or bent trail, a short purse) is
 * about the moment or the maze, not the cell.
 */
const NOWHERE_TO_STAND: ReadonlySet<PlaceCheck['reason']> = new Set([
  'over',
  'tray',
  'bounds',
  'terrain',
  'occupied',
])

/**
 * What a placement on (x, y) would cost the plants that need a clear line (Ghost.blinds). Shown for any
 * plant that could stand there, also while it is refused for now: mid-wave a bug walking over the cell
 * would otherwise make the crosses blink on and off under the finger. None where no plant can ever
 * stand: a burrow does not block a line, so sightLost counts it, yet nothing is ever planted on it.
 */
function blindsFor(world: World, check: PlaceCheck, x: number, y: number): PlantGhost['blinds'] {
  if (NOWHERE_TO_STAND.has(check.reason)) return []
  return sightLost(world, x, y)
}

/** The tray item a key picks up on this level, or null. Plants are 1-8 in tray order, bonuses Q and W. */
export function itemForKey(world: World, key: string, code: string): Armed | null {
  const digit = /^Digit(\d)$/.exec(code)?.[1] ?? key
  const plantIndex = PLANT_HOTKEYS.indexOf(digit as (typeof PLANT_HOTKEYS)[number])
  const plant = world.level.plants[plantIndex]
  if (plant) return { kind: 'plant', plant }
  const bonusIndex = BONUS_HOTKEYS.indexOf(key.toUpperCase() as (typeof BONUS_HOTKEYS)[number])
  const bonus = world.level.bonuses[bonusIndex]
  if (bonus) return { kind: 'bonus', bonus: bonus.id }
  return null
}

export interface InputDeps {
  /** The level in play, or null when input should not reach it (menu, paused, result). */
  session(): Session | null
  /** The camera for the current layout, or null when there is no field. */
  camera(): Camera | null
  isOverUi(x: number, y: number): boolean
  /** True while the goals are shown: a ghost then wears the cracked star where it would break the Dare. */
  marksDare(): boolean
  /** The HUD's root element. */
  uiRoot: Pick<Node, 'contains'>
  unlockAudio(): void
  play(id: SoundId): void
  /** Keys that are not about the field. */
  keys: {
    call(): void
    togglePause(): void
    cycleSpeed(): void
    toggleMute(): void
    /** Escape with nothing to disarm or deselect. Returns true when it did something. */
    escape(): boolean
  }
}

export interface PointerView {
  ghost: Ghost | null
  /** The ghost follows a finger. */
  touch: boolean
  /** Pointer position while it is over the field, else null. */
  pointer: { x: number; y: number } | null
}

export interface Input {
  /** A tray item was pressed (HudHandlers.pressPlant / pressBonus). */
  pressItem(item: Armed, event: PointerEvent): void
  /** Arms `item`, or disarms it when it is already in hand. Returns false when it was refused. */
  toggleArm(item: Armed): boolean
  /** What to draw for the pointer this frame. */
  view(): PointerView
  /** Forget every pointer (a level starts, the game pauses). */
  reset(): void
  dispose(): void
}

interface Press {
  id: number
  /** The tray item the press started on, or null when it started on the field. */
  fromTray: Armed | null
  /** Cell index the press started on, or -1. */
  startCell: number
}

const NO_VIEW: PointerView = { ghost: null, touch: false, pointer: null }

export function createInput(target: Window, deps: InputDeps): Input {
  const doc = target.document
  /** Last known pointer position: a hovering mouse, or a finger that is down. */
  let hover: { x: number; y: number } | null = null
  let hoverOverUi = false
  let touch = false
  let press: Press | null = null
  /** The tray press already handled through pressItem, so the window listener skips it. */
  let trayEvent: Event | null = null

  // The ghost is worked out once per frame at most, and not at all while nothing changes under it.
  let ghostKey = ''
  let ghost: Ghost | null = null

  function cellAt(x: number, y: number): { x: number; y: number } | null {
    const cam = deps.camera()
    return cam ? screenToCell(cam, x, y) : null
  }

  function moveTo(x: number, y: number): void {
    hover = { x, y }
    hoverOverUi = deps.isOverUi(x, y)
  }

  function toggleArm(item: Armed): boolean {
    const session = deps.session()
    if (!session) return false
    if (sameItem(session.armed, item)) {
      session.arm(null)
      deps.play('tap')
      return true
    }
    // an empty bonus cannot be picked up; anything else can, so its ghost can at least be looked at
    if (item.kind === 'bonus' && (session.world.charges[item.bonus] ?? 0) <= 0) {
      session.say('No charges left', 'warn')
      deps.play('error')
      return false
    }
    session.arm(item)
    deps.play('arm')
    return true
  }

  function disarmOrDeselect(session: Session): boolean {
    if (session.armed) {
      session.arm(null)
      return true
    }
    if (session.selected >= 0) {
      session.select(-1)
      return true
    }
    return false
  }

  function onPointerDown(event: PointerEvent): void {
    deps.unlockAudio()
    if (event === trayEvent) return
    const session = deps.session()
    if (!session) return
    const mouse = event.pointerType === 'mouse'
    if (mouse && event.button === 2) {
      disarmOrDeselect(session)
      return
    }
    if (mouse && event.button !== 0) return
    touch = !mouse
    moveTo(event.clientX, event.clientY)
    if (hoverOverUi) {
      // a HUD button: it handles its own click, and its release must not plant anything
      press = null
      return
    }
    const cell = cellAt(event.clientX, event.clientY)
    press = {
      id: event.pointerId,
      fromTray: null,
      startCell: cell ? cell.y * session.world.cols + cell.x : -1,
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const mouse = event.pointerType === 'mouse'
    // a mouse button let go outside the window never reported its release
    if (mouse && event.buttons === 0 && press) press = null
    const tracked = press !== null && press.id === event.pointerId
    if (!mouse && !tracked) return
    touch = !mouse
    moveTo(event.clientX, event.clientY)
    // A drag out of the tray that began on the item already in hand: the press put it down, the drag
    // picks it up again.
    const session = deps.session()
    if (tracked && session && press?.fromTray && !session.armed && !hoverOverUi) {
      if (cellAt(event.clientX, event.clientY)) session.arm(press.fromTray)
    }
  }

  function onPointerUp(event: PointerEvent): void {
    // A HUD button pressed with a pointer should not keep keyboard focus, or the next Space meant for
    // "call the wave" would press it again. Its click still fires; focus that came by Tab is untouched.
    const focused = doc.activeElement as HTMLElement | null
    if (focused && deps.uiRoot.contains(focused) && typeof focused.blur === 'function') focused.blur()
    const held = press
    if (!held || held.id !== event.pointerId) return
    press = null
    const mouse = event.pointerType === 'mouse'
    const x = event.clientX
    const y = event.clientY
    const overUi = deps.isOverUi(x, y)
    // a finger leaves nothing behind; a mouse keeps hovering
    if (mouse) moveTo(x, y)
    else hover = null
    const session = deps.session()
    if (!session || overUi) return
    const cell = cellAt(x, y)
    if (!cell) return
    if (session.armed) {
      session.command(commandFor(session.world, session.armed, cell.x, cell.y))
      return
    }
    // nothing in hand: a tap (down and up on one cell of the field) selects the plant there
    if (held.fromTray || held.startCell !== cell.y * session.world.cols + cell.x) return
    const plant = plantAtCell(session.world, cell.x, cell.y)
    if (plant) {
      session.select(plant.id === session.selected ? -1 : plant.id)
      deps.play('tap')
    } else {
      session.select(-1)
    }
  }

  function onPointerCancel(event: PointerEvent): void {
    if (press && press.id === event.pointerId) press = null
    if (event.pointerType !== 'mouse') hover = null
  }

  function onPointerLeave(): void {
    if (!touch) hover = null
  }

  function onBlur(): void {
    press = null
    if (touch) hover = null
  }

  function onContextMenu(event: Event): void {
    // right click disarms; the browser's menu has no business on the field
    if (deps.session()) event.preventDefault()
  }

  function onKeyDown(event: KeyboardEvent): void {
    deps.unlockAudio()
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    const key = event.key
    const lower = key.toLowerCase()
    // Space and Enter on a focused control belong to that control
    const target = event.target as Partial<Pick<Element, 'closest'>> | null
    const onControl =
      typeof target?.closest === 'function' && target.closest('button, a, input, select, textarea') !== null

    if (lower === 'm') {
      deps.keys.toggleMute()
      return
    }
    if (lower === 'p') {
      deps.keys.togglePause()
      return
    }
    if (key === 'Escape') {
      const session = deps.session()
      if (session && disarmOrDeselect(session)) return
      if (deps.keys.escape()) event.preventDefault()
      return
    }
    const session = deps.session()
    if (!session) return
    if (key === ' ' || key === 'Enter') {
      if (onControl) return
      event.preventDefault()
      deps.keys.call()
      return
    }
    if (lower === 'f') {
      deps.keys.cycleSpeed()
      return
    }
    const item = itemForKey(session.world, key, event.code)
    if (item) toggleArm(item)
  }

  target.addEventListener('pointerdown', onPointerDown)
  target.addEventListener('pointermove', onPointerMove)
  target.addEventListener('pointerup', onPointerUp)
  target.addEventListener('pointercancel', onPointerCancel)
  target.addEventListener('blur', onBlur)
  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('contextmenu', onContextMenu)
  doc.documentElement.addEventListener('pointerleave', onPointerLeave)

  return {
    pressItem(item, event) {
      deps.unlockAudio()
      const session = deps.session()
      if (!session) return
      const armed = toggleArm(item)
      // A keyboard or assistive activation arrives as a click (or with pointer id -1): there is no
      // pointer to follow, so nothing is tracked and no release is waited for.
      if (event.type !== 'pointerdown' || event.pointerId < 0) return
      trayEvent = event
      touch = event.pointerType !== 'mouse'
      moveTo(event.clientX, event.clientY)
      press = armed ? { id: event.pointerId, fromTray: item, startCell: -1 } : null
    },
    toggleArm,
    view() {
      const session = deps.session()
      const cam = deps.camera()
      if (!session || !cam || !hover || hoverOverUi) return NO_VIEW
      const pointer = { x: hover.x, y: hover.y }
      const item = session.armed
      const cell = item ? screenToCell(cam, hover.x, hover.y) : null
      if (!item || !cell) {
        ghostKey = ''
        ghost = null
        return { ghost: null, touch, pointer }
      }
      const world = session.world
      // during a wave the answer moves with the insects; in calm only with the grid and the purse
      const id = item.kind === 'plant' ? item.plant : item.bonus
      const dare = deps.marksDare()
      const key = `${id}|${cell.x}|${cell.y}|${world.gridVersion}|${world.dew}|${world.plants.length}|${
        world.phase === 'calm' ? -1 : world.tick
      }|${world.phase}|${dare}`
      if (key !== ghostKey || !ghost) {
        ghostKey = key
        ghost = ghostFor(world, item, cell.x, cell.y, dare)
      }
      return { ghost, touch, pointer }
    },
    reset() {
      press = null
      ghostKey = ''
      ghost = null
      if (touch) hover = null
    },
    dispose() {
      target.removeEventListener('pointerdown', onPointerDown)
      target.removeEventListener('pointermove', onPointerMove)
      target.removeEventListener('pointerup', onPointerUp)
      target.removeEventListener('pointercancel', onPointerCancel)
      target.removeEventListener('blur', onBlur)
      target.removeEventListener('keydown', onKeyDown)
      target.removeEventListener('contextmenu', onContextMenu)
      doc.documentElement.removeEventListener('pointerleave', onPointerLeave)
    },
  }
}
