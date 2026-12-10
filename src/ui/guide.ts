/**
 * The Field guide: everything the player has met, in groups (Plants, Bugs, Bonuses, Rules). Each entry
 * is a button that opens its card as a reference; closing the card comes back here. Opened from the
 * level select and from the pause sheet, and closed back to where it came from.
 *
 * The list is rebuilt only when what it holds changes, so an entry that opened a card is still the
 * same element when the guide comes back, and the focus can return to it.
 */
import { button, decorative, el, hiddenSetter } from './dom.ts'
import { GUIDE_EMPTY_TEXT, listKey } from './format.ts'
import { refIcon } from './marks.ts'
import { dialog, scroller } from './sheet.ts'
import type { GuideEntry, GuideView, HudHandlers } from './types.ts'

export interface GuideSheet {
  root: HTMLElement
  /** The control to focus when the guide opens: its first entry, or Back when it is empty. */
  primary(): HTMLElement
  update(view: GuideView): void
}

function entryButton(entry: GuideEntry, handlers: HudHandlers): HTMLElement {
  const press = button(
    'mb-guide__entry',
    decorative(el('span', 'mb-guide__icon', refIcon(entry.icon, 40))),
    el(
      'span',
      'mb-guide__words',
      el('span', 'mb-guide__title', entry.title),
      el('span', 'mb-guide__tag', entry.tag),
    ),
  )
  press.dataset.key = entry.key
  const icon = entry.icon
  press.addEventListener('click', () => handlers.inspect(icon))
  return el('li', 'mb-guide__item', press)
}

export function createGuide(handlers: HudHandlers): GuideSheet {
  const groups = el('div', 'mb-guide__groups')
  const empty = el('p', 'mb-guide__empty', GUIDE_EMPTY_TEXT)
  const back = button('mb-btn mb-btn--go', 'Back')
  back.addEventListener('click', () => handlers.closeGuide())

  const root = dialog(
    'mb-guide',
    'Field guide',
    [
      el('h2', 'mb-sheet__title', 'Field guide'),
      el('p', 'mb-sheet__sub', 'Everything you have met so far. Open one to read its card.'),
      scroller('mb-guide__list', groups, empty),
      el('div', 'mb-sheet__actions', back),
    ],
    true,
  )

  const setEmptyHidden = hiddenSetter(empty)
  let key = '\u0000'

  return {
    root,
    primary: () => groups.querySelector<HTMLElement>('.mb-guide__entry') ?? back,
    update(view) {
      const next = listKey(
        view.groups.flatMap((group) => [
          `#${group.title}`,
          ...group.entries.map((entry) => `${entry.key}:${entry.title}:${entry.tag}`),
        ]),
      )
      if (next !== key) {
        key = next
        groups.replaceChildren(
          ...view.groups
            .filter((group) => group.entries.length > 0)
            .map((group) =>
              el(
                'section',
                'mb-guide__group',
                el('h3', 'mb-guide__head', group.title),
                el('ul', 'mb-guide__entries', ...group.entries.map((entry) => entryButton(entry, handlers))),
              ),
            ),
        )
      }
      setEmptyHidden(view.groups.some((group) => group.entries.length > 0))
    },
  }
}
