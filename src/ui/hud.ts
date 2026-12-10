/**
 * The DOM interface: menu, top bar, tray, selection panel, toast, tutorial caption, paused and result
 * sheets. Implements the contract in types.ts.
 *
 * render() is called every frame with a freshly built Screen, so nothing here compares objects: every
 * DOM write goes through a setter that remembers its last value (dom.ts), lists are rebuilt only when
 * their ids change, and sizes are measured only after something that can move them.
 *
 * Layout: the play layer is a CSS grid of top bar, stage and tray. The stage is the empty cell the field
 * shows through, so fieldRect() is simply its measured rectangle, whatever shape the screen has.
 */
import './tokens.css'
import './hud.css'
import type { Rect } from '../render/camera.ts'
import { attrSetter, el, hiddenSetter } from './dom.ts'
import { createMenu } from './menu.ts'
import { createCaption, createToast } from './messages.ts'
import { createPaused, createResult } from './overlays.ts'
import { stageBesideCaption } from './place.ts'
import { createSelection } from './selection.ts'
import { createTopBar } from './topbar.ts'
import { createTray } from './tray.ts'
import type { Hud, HudHandlers, Screen } from './types.ts'

function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect()
  return { x: r.left, y: r.top, width: r.width, height: r.height }
}

export function createHud(root: HTMLElement, handlers: HudHandlers): Hud {
  // Sizes are cached. Anything that can move the bars calls relayout(); the next read measures again.
  let dirty = true
  let layout = 0
  const relayout = (): void => {
    dirty = true
    layout++
  }

  const menu = createMenu(handlers)
  const top = createTopBar(handlers)
  const tray = createTray(handlers, relayout)
  const toast = createToast()
  const caption = createCaption(handlers)
  const selection = createSelection(handlers)
  const paused = createPaused(handlers)
  const result = createResult(handlers)

  const stage = el('div', 'mb-stage', caption.root, toast.root)
  const play = el('div', 'mb-play', top.root, stage, tray.root, selection.root)
  play.hidden = true

  root.classList.add('mb')
  root.replaceChildren(menu.root, play, paused.root, result.root)

  const setScreen = attrSetter(root, 'data-screen')
  const setMenuHidden = hiddenSetter(menu.root)
  const setPlayHidden = hiddenSetter(play)
  const setPausedHidden = hiddenSetter(paused.root)
  const setResultHidden = hiddenSetter(result.root)
  // while a sheet is up, or once the level is over, the level can be neither clicked nor tabbed into
  const setPlayInert = attrSetter(play, 'inert')

  let rootRect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  let field: Rect = rootRect
  let dewPoint: { x: number; y: number } | null = null
  let playing = false

  function measure(): void {
    if (!dirty) return
    dirty = false
    rootRect = rectOf(root)
    if (playing) {
      field = rectOf(stage)
      const dew = rectOf(top.dewIcon)
      dewPoint = { x: dew.x + dew.width / 2, y: dew.y + dew.height / 2 }
    } else {
      field = rootRect
      dewPoint = null
    }
  }

  // iOS Safari applies :active (the pressed look) only where a touch listener exists
  root.addEventListener('touchstart', () => {}, { passive: true })

  window.addEventListener('resize', relayout)
  // A face that arrives after the first frame resizes the text in the selection panel and the caption,
  // and nothing above notices: the bars keep their size whatever the font (hud.css).
  document.fonts?.addEventListener('loadingdone', relayout)
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(relayout)
    observer.observe(root)
    observer.observe(top.root)
    observer.observe(tray.root)
  }

  let lastScreen: Screen['screen'] | null = null
  let lastAttempt: number | null = null

  return {
    render(screen) {
      const kind = screen.screen
      const changed = kind !== lastScreen
      playing = kind !== 'menu'
      setScreen(kind)
      setMenuHidden(kind !== 'menu')
      setPlayHidden(kind === 'menu')
      setPausedHidden(kind !== 'paused')
      setResultHidden(kind !== 'result')
      const over = screen.screen !== 'menu' && screen.hud.call.kind === 'over'
      setPlayInert(kind === 'paused' || kind === 'result' || over ? '' : null)
      if (changed) relayout()

      if (screen.screen === 'menu') {
        menu.update(screen)
        lastAttempt = null
      } else {
        const hud = screen.hud
        // an attempt's first frame (a restart too): counters snap to their values, nothing pulses or counts
        const fresh = hud.attempt !== lastAttempt
        lastAttempt = hud.attempt
        top.update(hud, fresh, performance.now())
        tray.update(hud)
        toast.update(hud.toast)
        measure()
        caption.update(
          hud.caption,
          hud.caption?.target ? tray.target(hud.caption.target) : null,
          field,
          layout,
        )
        // while the caption shows it is part of the HUD: the panel keeps off it as it keeps off the bars
        const free = hud.caption ? stageBesideCaption(field) : field
        selection.update(hud.selection, free, rootRect, rootRect, layout)
        if (screen.screen === 'paused') paused.update(hud)
        if (screen.screen === 'result') result.update(screen.result)
      }

      if (changed) {
        lastScreen = kind
        if (kind === 'paused') paused.primary.focus({ preventScroll: true })
        if (kind === 'result') result.primary().focus({ preventScroll: true })
      }
    },
    fieldRect() {
      measure()
      return { x: field.x, y: field.y, width: field.width, height: field.height }
    },
    dewAnchor() {
      measure()
      return dewPoint ? { x: dewPoint.x, y: dewPoint.y } : null
    },
    isOverUi(x, y) {
      // #ui lets the pointer through everywhere except on its interactive parts, so whatever the
      // browser would hit at this point is the answer
      const hit = document.elementFromPoint(x, y)
      return hit !== null && hit !== root && root.contains(hit)
    },
  }
}
