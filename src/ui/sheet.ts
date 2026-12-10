/**
 * What every sheet and card over the field or the level select shares: a modal dialog on a dimmed
 * backdrop, and a tall form whose middle scrolls while its title and its buttons stay put.
 */
import { el } from './dom.ts'

/**
 * A dialog named `label`. `tall` sheets are a column as high as the window allows: their middle is a
 * `.mb-scroll` (scroller()), so a long list never pushes the buttons off the screen.
 */
export function dialog(className: string, label: string, children: Node[], tall = false): HTMLElement {
  const card = el('div', tall ? 'mb-sheet mb-sheet--tall' : 'mb-sheet', ...children)
  const root = el('div', tall ? `mb-overlay mb-overlay--tall ${className}` : `mb-overlay ${className}`, card)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', label)
  root.hidden = true
  return root
}

/** The scrolling middle of a tall sheet. */
export function scroller(className: string, ...children: Node[]): HTMLElement {
  return el('div', `mb-scroll ${className}`, ...children)
}
