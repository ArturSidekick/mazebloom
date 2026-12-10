/**
 * The two things the HUD says: the toast (a short remark above the tray) and the tutorial caption (a
 * speech bubble at the top of the field that can point at a tray control).
 */
import type { Rect } from '../render/camera.ts'
import {
  attrSetter,
  button,
  classSetter,
  decorative,
  el,
  hiddenSetter,
  playOnce,
  styleSetter,
  textSetter,
} from './dom.ts'
import { glyph } from './icons.ts'
import { arrowToward, captionDock, captionSideBand } from './place.ts'
import type { HudHandlers, PlayingHud } from './types.ts'

export interface Toast {
  root: HTMLElement
  /** `fresh` on an attempt's first frame: an earlier attempt's toast is dropped at once, with no fade. */
  update(toast: PlayingHud['toast'], fresh?: boolean): void
}

export function createToast(): Toast {
  const text = el('span', 'mb-toast__text')
  const mark = decorative(el('span', 'mb-toast__mark', glyph('cross', 14)))
  const root = el('div', 'mb-toast is-empty', mark, text)
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'polite')

  const setEmpty = classSetter(root, 'is-empty')
  const setCut = classSetter(root, 'is-cut')
  const setTone = attrSetter(root, 'data-tone')
  let lastId: number | null = null
  return {
    root,
    update(toast, fresh = false) {
      if (fresh) {
        // a new level is not the place for the last one's remark: gone now, not faded over the field
        for (const animation of root.getAnimations?.() ?? []) animation.cancel()
        text.textContent = ''
        lastId = null
      }
      // the cut holds until the next toast shows: its own exit fades as usual
      if (fresh || toast !== null) setCut(fresh)
      setEmpty(toast === null)
      if (!toast) {
        lastId = null
        return
      }
      setTone(toast.tone)
      if (toast.id === lastId) return
      lastId = toast.id
      // written afresh even when the words repeat, so it is announced and pops again
      text.textContent = toast.text
      playOnce(
        root,
        [
          { transform: 'translate(-50%, 10px) scale(0.9)', opacity: 0 },
          { transform: 'translate(-50%, -3px) scale(1.04)', opacity: 1, offset: 0.6 },
          { transform: 'translate(-50%, 0) scale(1)', opacity: 1 },
        ],
        220,
      )
    },
  }
}

function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect()
  return { x: r.left, y: r.top, width: r.width, height: r.height }
}

/** A side band narrower than this gets the caption's compact type (hud.css). */
const NARROW_BAND = 170

export interface Caption {
  root: HTMLElement
  /**
   * `target` is the control to point at (already resolved), `stage` the rectangle the field shows
   * through, and `layout` changes whenever sizes may have.
   */
  update(caption: PlayingHud['caption'], target: HTMLElement | null, stage: Rect, layout: number): void
}

export function createCaption(handlers: HudHandlers): Caption {
  const text = el('p', 'mb-bubble__text')
  text.setAttribute('aria-live', 'polite')
  const skip = button('mb-btn mb-skip', 'Skip')
  skip.setAttribute('aria-label', 'Skip the tutorial')
  skip.addEventListener('click', () => handlers.skipTutorial())
  const arrow = decorative(el('span', 'mb-bubble__arrow'))
  const bubble = el('div', 'mb-bubble', arrow, text, skip)
  const root = el('div', 'mb-caption', bubble)
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setText = textSetter(text)
  const setSkipHidden = hiddenSetter(skip)
  const setDock = attrSetter(root, 'data-dock')
  const setBand = styleSetter(root, '--band')
  const setNarrow = attrSetter(root, 'data-narrow')
  const setEdge = attrSetter(bubble, 'data-arrow')
  const setOffset = styleSetter(bubble, '--arrow')
  let lastId: number | null = null
  let aimKey = ''
  let pointed: HTMLElement | null = null

  function point(next: HTMLElement | null): void {
    if (next === pointed) return
    pointed?.classList.remove('is-pointed')
    next?.classList.add('is-pointed')
    pointed = next
  }

  return {
    root,
    update(caption, target, stage, layout) {
      setHidden(caption === null)
      if (!caption) {
        point(null)
        lastId = null
        aimKey = ''
        return
      }
      setText(caption.text)
      setSkipHidden(!caption.canSkip)
      const aim = target && target.isConnected ? target : null
      point(aim)
      const isNew = caption.id !== lastId
      lastId = caption.id
      // measured only when the words, the target or the layout changed
      const aimed = aim ? (aim.dataset.plant ?? aim.dataset.bonus ?? aim.dataset.grow ?? aim.className) : ''
      const nextKey = `${layout}|${caption.id}|${caption.text}|${caption.canSkip}|${aimed}`
      if (nextKey !== aimKey) {
        aimKey = nextKey
        // first where the bubble stands and how wide its band is (hud.css reads these), then the arrow,
        // measured where it stands
        const dock = captionDock(stage)
        const band = captionSideBand(stage)
        setDock(dock)
        setBand(dock === 'side' ? `${band}px` : '')
        setNarrow(dock === 'side' && band < NARROW_BAND ? '' : null)
        if (aim) {
          const found = arrowToward(rectOf(bubble), rectOf(aim))
          setEdge(found.edge)
          setOffset(`${Math.round(found.offset)}px`)
        } else {
          setEdge(null)
        }
      }
      // after measuring, so the pop's scale does not skew the arrow
      if (isNew) {
        playOnce(
          bubble,
          [
            { transform: 'scale(0.9)', opacity: 0 },
            { transform: 'scale(1)', opacity: 1 },
          ],
          180,
        )
      }
    },
  }
}
