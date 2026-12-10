/**
 * The strip: a few words lying over an edge of the field, directly above the tray. It says one of two
 * things, which never meet (a tray item in hand ends the selection):
 *
 *  - what the tray item in hand is (PlayingHud.hint): its name and role, then its blurb;
 *  - the padlock's words (SelectionInfo.finalNote), while the docked selection sheet shows a padlock.
 *    The sheet itself holds no sentence, and a mark without its words is a riddle on a phone.
 *
 * It is an overlay of fixed height: it takes no pointer events and never moves the field. The padlock's
 * strip keeps off the plant it is about (place.ts, stripDock). A tutorial caption takes the strip's
 * place when both are due; hud.ts decides that.
 */
import type { Rect } from '../render/camera.ts'
import { el, attrSetter, hiddenSetter, textSetter } from './dom.ts'
import { padlock } from './marks.ts'
import { stripDock, type StripDock } from './place.ts'

export type StripContent =
  | { kind: 'hint'; title: string; text: string }
  | { kind: 'final'; note: string; anchor: { y: number; cell: number } }

export interface Strip {
  root: HTMLElement
  /**
   * Shows `content`, or nothing for null. `stage` is the rectangle the field shows through. Returns
   * the edge the strip lies along, or null when it is not shown.
   */
  update(content: StripContent | null, stage: Rect): StripDock | null
}

export function createStrip(): Strip {
  const title = el('b', 'mb-strip__title')
  const text = el('span', 'mb-strip__text')
  const root = el('div', 'mb-strip', padlock(16), el('span', 'mb-strip__words', title, text))
  // said once when it appears: the blurb of what was picked up, or what the padlock means
  root.setAttribute('role', 'status')
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setKind = attrSetter(root, 'data-kind')
  const setDock = attrSetter(root, 'data-dock')
  const setTitle = textSetter(title)
  const setTitleHidden = hiddenSetter(title)
  const setText = textSetter(text)
  return {
    root,
    update(content, stage) {
      setHidden(content === null)
      if (!content) return null
      const dock = content.kind === 'final' ? stripDock(content.anchor, stage) : 'bottom'
      setKind(content.kind)
      setDock(dock)
      setTitle(content.kind === 'hint' ? content.title : '')
      setTitleHidden(content.kind !== 'hint' || content.title === '')
      setText(content.kind === 'hint' ? content.text : content.note)
      return dock
    },
  }
}
