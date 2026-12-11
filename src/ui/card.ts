/**
 * The arrival card: one thing the player meets for the first time, or the card of something asked for
 * (an entry of the Field guide or of an "Also new here" list, or the selected plant). One card at a
 * time over a dimmed field or level select, with one button: Next while more cards of this stop
 * follow, Got it on the last, Back on a card the player asked for.
 *
 * The "Also new here" card lists what a stop owes beyond its two full cards; each entry is a button
 * that opens its own card (HudHandlers.inspect).
 */
import { attrSetter, button, decorative, el, fluid, hiddenSetter, textSetter } from './dom.ts'
import { cardAria, cardButton, cardCounter, listKey, refKey, statAria, TRAIT_LABELS } from './format.ts'
import { refIcon, traitBadge } from './marks.ts'
import { dialog, scroller } from './sheet.ts'
import type { ArrivalCard, HudHandlers, IconRef, Screen, StatLine } from './types.ts'

type ArrivalScreen = Extract<Screen, { screen: 'arrival' }>

export interface CardSheet {
  root: HTMLElement
  /** The control to focus when a card comes up: its one button. */
  primary: HTMLElement
  /**
   * `first`: the card has just come up (hud.ts moves the focus then). When one card follows another,
   * the focus stays on the card's button, or goes back to the entry of the list that opened the card
   * just closed.
   */
  update(screen: ArrivalScreen, first: boolean): void
}

function statRow(line: StatLine): HTMLElement {
  const next = line.next === null ? null : el('span', 'mb-stats__next mb-num', line.next)
  const row = el(
    'li',
    'mb-stats__row',
    decorative(el('span', 'mb-stats__label', line.label)),
    decorative(
      el(
        'span',
        'mb-stats__value',
        el('span', 'mb-num', line.value),
        // the arrow and the value it points at never part, when the row has no room for all of it
        next ? el('span', 'mb-stats__then', el('span', 'mb-stats__arrow'), next) : null,
      ),
    ),
  )
  row.setAttribute('aria-label', statAria(line))
  if (next) row.dataset.next = ''
  return row
}

function alsoEntry(entry: ArrivalCard['also'][number], handlers: HudHandlers): HTMLElement {
  const press = button(
    'mb-also__entry',
    decorative(el('span', 'mb-also__icon', refIcon(entry.icon, 36))),
    el(
      'span',
      'mb-also__words',
      el('span', 'mb-also__title', entry.title),
      el('span', 'mb-also__line', entry.line),
    ),
    decorative(el('span', 'mb-also__more')),
  )
  press.dataset.key = entry.key
  const icon: IconRef = entry.icon
  press.addEventListener('click', () => handlers.inspect(icon))
  return el('li', 'mb-also__item', press)
}

export function createCard(handlers: HudHandlers): CardSheet {
  const kicker = el('span', 'mb-arrival__kicker')
  const counter = el('span', 'mb-arrival__counter mb-num')
  const top = el('div', 'mb-arrival__top', kicker, counter)
  const iconSlot = decorative(el('div', 'mb-arrival__icon'))
  const title = el('h2', 'mb-sheet__title mb-arrival__title')
  const tag = el('span', 'mb-arrival__tag')
  const traits = el('span', 'mb-arrival__traits')
  const tagLine = el('p', 'mb-arrival__tagline', tag, traits)
  // The blurb, then the numbers, then the other lines (the perk on offer, the notes of the buttons):
  // the numbers are what the card of a selected plant is opened for, so on a small screen they come
  // into view with it, ahead of the notes.
  const lead = el('div', 'mb-arrival__lines')
  const stats = el('ul', 'mb-stats')
  const more = el('div', 'mb-arrival__lines mb-arrival__more')
  const also = el('ul', 'mb-also')
  const body = scroller('mb-arrival__body', lead, stats, more, also)

  const go = button('mb-btn mb-btn--go mb-arrival__go')
  go.addEventListener('click', () => handlers.dismissArrival())

  const root = dialog(
    'mb-arrival',
    'New',
    [top, iconSlot, title, tagLine, body, el('div', 'mb-sheet__actions', go)],
    true,
  )

  const setLabel = attrSetter(root, 'aria-label')
  const setOver = attrSetter(root, 'data-over')
  const setMode = attrSetter(root, 'data-mode')
  const setList = attrSetter(root, 'data-list')
  const setKicker = textSetter(kicker)
  const setKickerHidden = hiddenSetter(kicker)
  const setCounter = textSetter(counter)
  const setCounterHidden = hiddenSetter(counter)
  const setTitle = textSetter(title)
  const setTag = textSetter(tag)
  const setTagLineHidden = hiddenSetter(tagLine)
  const setIconHidden = hiddenSetter(iconSlot)
  const setStatsHidden = hiddenSetter(stats)
  const setAlsoHidden = hiddenSetter(also)
  const setGo = textSetter(go)

  let shown = ''
  let iconKey = ''
  let linesKey = '\u0000'
  let traitsKey = '\u0000'
  let statsKey = '\u0000'
  let alsoKey = '\u0000'

  return {
    root,
    primary: go,
    update(screen, first) {
      const card = screen.card
      const before = shown
      shown = card.key
      const isList = card.also.length > 0
      setLabel(cardAria(card))
      setOver(screen.over)
      setMode(screen.mode)
      setList(isList ? '' : null)
      setKicker(card.kicker)
      setKickerHidden(card.kicker === '')
      const count = cardCounter(screen)
      setCounter(count)
      setCounterHidden(count === '')
      setTitle(card.title)
      // a bug's nature that is also one of its traits is said once, by the badge
      const tagText = card.traits.some((trait) => TRAIT_LABELS[trait] === card.tag) ? '' : card.tag
      setTag(tagText)
      setTagLineHidden(tagText === '' && card.traits.length === 0)
      setGo(cardButton(screen))

      // the list card is a list, not a thing: no big picture of its first entry
      setIconHidden(isList)
      const nextIcon = refKey(card.icon)
      if (!isList && nextIcon !== iconKey) {
        iconKey = nextIcon
        iconSlot.replaceChildren(fluid(refIcon(card.icon, 88)))
      }

      const nextTraits = listKey(card.traits)
      if (nextTraits !== traitsKey) {
        traitsKey = nextTraits
        traits.replaceChildren(...card.traits.map((trait) => traitBadge(trait, 18)))
      }

      const nextLines = listKey(card.lines)
      if (nextLines !== linesKey) {
        linesKey = nextLines
        const [blurb, ...rest] = card.lines
        lead.replaceChildren(...(blurb === undefined ? [] : [el('p', 'mb-arrival__line', blurb)]))
        more.replaceChildren(...rest.map((line) => el('p', 'mb-arrival__line', line)))
      }

      const nextStats = listKey(card.stats.map((line) => `${line.label}:${line.value}:${line.next ?? ''}`))
      if (nextStats !== statsKey) {
        statsKey = nextStats
        stats.replaceChildren(...card.stats.map(statRow))
      }
      setStatsHidden(card.stats.length === 0)

      const nextAlso = listKey(card.also.map((entry) => `${entry.key}:${entry.title}:${entry.line}`))
      if (nextAlso !== alsoKey) {
        alsoKey = nextAlso
        also.replaceChildren(...card.also.map((entry) => alsoEntry(entry, handlers)))
      }
      setAlsoHidden(!isList)

      if (first || card.key === before) return
      const entry = also.querySelector<HTMLElement>(`[data-key="${CSS.escape(before)}"]`)
      if (isList && entry) entry.focus({ preventScroll: true })
      else if (!root.contains(document.activeElement)) go.focus({ preventScroll: true })
    },
  }
}
