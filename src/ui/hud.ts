/**
 * The DOM interface: menu, top bar, tray, selection (floating panel or docked sheet), the strip above
 * the tray, toast, tutorial caption, the paused and result sheets, the arrival card, the Field guide and
 * the settings. Implements the contract in types.ts.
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
import { createCard } from './card.ts'
import { attrSetter, el, hiddenSetter } from './dom.ts'
import { hintStrip } from './format.ts'
import { createGuide } from './guide.ts'
import { createMenu } from './menu.ts'
import { createCaption, createToast } from './messages.ts'
import { createPaused, createResult } from './overlays.ts'
import { panelBounds, stageBesideCaption } from './place.ts'
import { createSelection } from './selection.ts'
import { createSettings } from './settings.ts'
import { createStrip, type StripContent } from './strip.ts'
import { createTopBar } from './topbar.ts'
import { createTray } from './tray.ts'
import type { Hud, HudHandlers, MenuView, PlayingHud, Screen, UiTarget } from './types.ts'

/** "Narrow" in the layout budget (types.ts): a viewport under this many CSS pixels wide. */
export const NARROW_WIDTH = 430

function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect()
  return { x: r.left, y: r.top, width: r.width, height: r.height }
}

/**
 * What lies under a screen's sheet or card: the field's HUD, or the level select, or neither (the
 * Field guide and the settings opened from the menu carry no menu of their own; the level select
 * simply stays as it was drawn last, and shows behind them).
 */
function behind(screen: Screen): { hud: PlayingHud | null; menu: MenuView | null } {
  if (screen.screen === 'menu') return { hud: null, menu: screen }
  if (screen.screen === 'arrival') return { hud: screen.hud, menu: screen.menu }
  return { hud: screen.hud, menu: null }
}

type Kind = Screen['screen']

/** The screens that are a dialog over another one, and whose Escape closes them back to it. */
function closerOf(kind: Kind | null, handlers: HudHandlers): (() => void) | null {
  if (kind === 'arrival') return () => handlers.dismissArrival()
  if (kind === 'guide') return () => handlers.closeGuide()
  if (kind === 'settings') return () => handlers.closeSettings()
  return null
}

/** True for a screen that opens over the one before it, so leaving it goes back there. */
const OVER: readonly Kind[] = ['paused', 'arrival', 'guide', 'settings']

/** What the strip above the tray says this frame (strip.ts); a tutorial caption takes its place. */
function stripContent(hud: PlayingHud, docked: boolean): StripContent | null {
  if (hud.caption) return null
  if (hud.hint) return hintStrip(hud.hint, hud.bonuses)
  const selection = hud.selection
  if (docked && selection && selection.finalNote !== '') {
    return { kind: 'final', note: selection.finalNote, anchor: selection.anchor }
  }
  return null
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
  const strip = createStrip()
  const paused = createPaused(handlers)
  const result = createResult(handlers)
  const guide = createGuide(handlers)
  const settings = createSettings(handlers)
  const card = createCard(handlers)

  const stage = el('div', 'mb-stage', caption.root, strip.root, toast.root)
  const play = el('div', 'mb-play', top.root, stage, tray.root, selection.root)
  play.hidden = true

  root.classList.add('mb')
  // the card last: it can lie over anything, the guide included
  root.replaceChildren(menu.root, play, paused.root, result.root, guide.root, settings.root, card.root)

  const setScreen = attrSetter(root, 'data-screen')
  const setMenuHidden = hiddenSetter(menu.root)
  const setPlayHidden = hiddenSetter(play)
  const setPausedHidden = hiddenSetter(paused.root)
  const setResultHidden = hiddenSetter(result.root)
  const setGuideHidden = hiddenSetter(guide.root)
  const setSettingsHidden = hiddenSetter(settings.root)
  const setCardHidden = hiddenSetter(card.root)
  // while a sheet is up, or once the level is over, the level can be neither clicked nor tabbed into
  const setPlayInert = attrSetter(play, 'inert')
  const setMenuInert = attrSetter(menu.root, 'inert')
  // the toast stands above a strip that lies along the bottom edge (hud.css)
  const setStageStrip = attrSetter(stage, 'data-strip')

  const targetOf = (target: UiTarget): HTMLElement | null => tray.target(target) ?? selection.target(target)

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

  let lastScreen: Kind | null = null
  let lastAttempt: number | null = null
  /**
   * Where the focus goes back to: one entry for every dialog open over another screen, holding the
   * screen beneath and the control the dialog was opened from (the pause button, Field guide, an entry
   * of the guide). Closing a dialog lands on that screen again, and the focus on that control. On the
   * field only a keyboard opener is kept: after a pointer press, a Space meant for the game would press
   * that control again.
   */
  let openers: { under: Kind; opener: HTMLElement | null }[] = []

  function openerOf(active: Element | null, under: Kind): HTMLElement | null {
    if (!(active instanceof HTMLElement) || !root.contains(active)) return null
    if (under === 'playing' && !active.matches(':focus-visible')) return null
    return active
  }

  /** The focus when the screen changes: back to an opener, or to the first control of a dialog. */
  function moveFocus(kind: Kind, left: Kind | null, active: Element | null): void {
    const back = openers.findLastIndex((entry) => entry.under === kind)
    if (back >= 0) {
      const opener = openers[back]!.opener
      openers = openers.slice(0, back)
      if (opener?.isConnected && opener.checkVisibility()) {
        opener.focus({ preventScroll: true })
        return
      }
    } else if (left !== null && OVER.includes(kind)) {
      openers.push({ under: left, opener: openerOf(active, left) })
    } else {
      openers = []
    }
    const first =
      kind === 'paused'
        ? paused.primary
        : kind === 'result'
          ? result.primary()
          : kind === 'arrival'
            ? card.primary
            : kind === 'guide'
              ? guide.primary()
              : kind === 'settings'
                ? settings.primary
                : null
    first?.focus({ preventScroll: true })
  }

  // Escape closes a card, the guide and the settings back to where they were opened from. The HUD
  // takes the key before the shell sees it (whose Escape would resume a paused game underneath).
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return
      const close = closerOf(lastScreen, handlers)
      if (!close) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) close()
    },
    true,
  )

  return {
    render(screen) {
      const kind = screen.screen
      const changed = kind !== lastScreen
      // what had the focus before anything is hidden: the control this screen was opened from
      const active = changed ? document.activeElement : null
      const { hud, menu: menuView } = behind(screen)
      playing = hud !== null
      setScreen(kind)
      setMenuHidden(playing)
      setPlayHidden(!playing)
      setPausedHidden(kind !== 'paused')
      setResultHidden(kind !== 'result')
      setGuideHidden(kind !== 'guide')
      setSettingsHidden(kind !== 'settings')
      setCardHidden(kind !== 'arrival')
      const over = hud !== null && hud.call.kind === 'over'
      setPlayInert(kind !== 'playing' || over ? '' : null)
      setMenuInert(kind !== 'menu' ? '' : null)
      if (changed) relayout()

      if (menuView) menu.update(menuView)
      if (!hud) {
        lastAttempt = null
      } else {
        // an attempt's first frame (a restart too): counters snap to their values, nothing pulses or counts
        const fresh = hud.attempt !== lastAttempt
        lastAttempt = hud.attempt
        top.update(hud, fresh, performance.now())
        tray.update(hud, layout)
        toast.update(hud.toast, fresh)
        measure()
        caption.update(hud.caption, hud.caption?.target ? targetOf(hud.caption.target) : null, field, layout)
        // while the caption shows it is part of the HUD: the panel keeps off it as it keeps off the bars
        const free = hud.caption ? stageBesideCaption(field) : field
        const narrow = rootRect.width < NARROW_WIDTH
        const mode = selection.update(
          hud.selection,
          free,
          panelBounds(rootRect, field),
          rootRect,
          layout,
          narrow ? tray.plants : null,
        )
        tray.setDocked(mode === 'dock')
        const edge = strip.update(stripContent(hud, mode === 'dock'), field)
        setStageStrip(edge === 'bottom' ? (hud.hint ? 'hint' : 'final') : null)
        if (screen.screen === 'paused') paused.update(hud)
        if (screen.screen === 'result') result.update(screen.result, changed)
      }
      if (screen.screen === 'arrival') card.update(screen, changed)
      if (screen.screen === 'guide') guide.update(screen.guide)
      if (screen.screen === 'settings') settings.update(screen.settings)

      if (changed) {
        const left = lastScreen
        lastScreen = kind
        moveFocus(kind, left, active)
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
