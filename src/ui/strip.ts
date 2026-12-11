/**
 * The strip: a few words lying over an edge of the field, directly above the tray. It says one of two
 * things, which never meet (a tray item in hand ends the selection):
 *
 *  - what the tray item in hand is (PlayingHud.hint): its name and role, then its blurb; for a bonus
 *    that must land on a plant or near a bug, the words of TrayBonus.aim stand beside its name;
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
  /** `aim`: what the bonus in hand must be dropped on, or '' (format.ts, hintStrip). */
  | { kind: 'hint'; title: string; aim: string; text: string }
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
  // beside the name, never in the blurb's two lines: what a bonus must be dropped on
  const aim = el('span', 'mb-strip__aim')
  const head = el('span', 'mb-strip__head', title, aim)
  const text = el('span', 'mb-strip__text')
  const root = el('div', 'mb-strip', padlock(16), el('span', 'mb-strip__words', head, text))
  // said once when it appears: the blurb of what was picked up, or what the padlock means
  root.setAttribute('role', 'status')
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setKind = attrSetter(root, 'data-kind')
  const setDock = attrSetter(root, 'data-dock')
  const setTitle = textSetter(title)
  const setTitleHidden = hiddenSetter(title)
  const setAim = textSetter(aim)
  const setAimHidden = hiddenSetter(aim)
  const setHeadHidden = hiddenSetter(head)
  const setText = textSetter(text)
  return {
    root,
    update(content, stage) {
      setHidden(content === null)
      if (!content) return null
      const dock = content.kind === 'final' ? stripDock(content.anchor, stage) : 'bottom'
      setKind(content.kind)
      setDock(dock)
      const hint = content.kind === 'hint' ? content : null
      setTitle(hint ? hint.title : '')
      setTitleHidden(!hint || hint.title === '')
      setAim(hint ? hint.aim : '')
      setAimHidden(!hint || hint.aim === '')
      setHeadHidden(!hint || (hint.title === '' && hint.aim === ''))
      setText(content.kind === 'hint' ? content.text : content.note)
      return dock
    },
  }
}
