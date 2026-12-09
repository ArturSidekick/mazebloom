/**
 * The menu: the title, the hook, and one card per level.
 */
import { appleIcon, insectIcon, plantIcon } from '../render/art/index.ts'
import { attrSetter, button, classSetter, decorative, el, fluid, hiddenSetter, textSetter } from './dom.ts'
import { levelAria, levelStatus, listKey } from './format.ts'
import { glyph, trailSvg } from './icons.ts'
import { soundButton } from './topbar.ts'
import type { HudHandlers, LevelCard, Screen } from './types.ts'

export interface Menu {
  root: HTMLElement
  update(screen: Extract<Screen, { screen: 'menu' }>): void
}

/**
 * The game in one line of picture: an ant's trail bending around three hedges on its way to the apple.
 * A 9 x 2 strip of cells; hud.css sizes the cell.
 */
function diorama(): HTMLElement {
  const at = (node: HTMLElement, col: number, row: number): HTMLElement => {
    node.style.setProperty('--col', String(col))
    node.style.setProperty('--row', String(row))
    return node
  }
  const trail = trailSvg(9, 2, [
    [1.05, 1.5],
    [1.5, 1.5],
    [1.5, 0.5],
    [3.5, 0.5],
    [3.5, 1.5],
    [5.5, 1.5],
    [5.5, 0.5],
    [7.5, 0.5],
    [7.5, 1.5],
    [7.95, 1.5],
  ])
  return decorative(
    el(
      'div',
      'mb-diorama',
      trail,
      at(fluid(insectIcon('ant', 48)), 0, 1),
      at(fluid(plantIcon('bramblet', 48)), 2, 1),
      at(fluid(plantIcon('lancegrass', 48)), 4, 0),
      at(fluid(plantIcon('bramblet', 48)), 6, 1),
      at(fluid(appleIcon(48)), 8, 1),
    ),
  )
}

interface CardView {
  root: HTMLElement
  update(card: LevelCard): void
}

function levelCard(id: string, handlers: HudHandlers): CardView {
  let unlocked = false
  const number = el('span', 'mb-level__num mb-num')
  const name = el('span', 'mb-level__name')
  const blurb = el('span', 'mb-level__blurb')
  const apple = appleIcon(22)
  const lock = glyph('lock', 18)
  const status = el('span', 'mb-num')
  const best = el('span', 'mb-level__best', apple, lock, status)
  const press = button(
    'mb-level',
    decorative(number),
    decorative(el('span', 'mb-level__body', name, blurb, best)),
  )
  press.dataset.level = id
  press.addEventListener('click', () => {
    if (unlocked) handlers.startLevel(id)
  })
  const root = el('li', 'mb-levels__item', press)

  const setNumber = textSetter(number)
  const setName = textSetter(name)
  const setBlurb = textSetter(blurb)
  const setStatus = textSetter(status)
  const setLocked = classSetter(press, 'is-locked')
  const setWon = classSetter(press, 'is-won')
  const setDisabled = attrSetter(press, 'aria-disabled')
  const setLabel = attrSetter(press, 'aria-label')
  return {
    root,
    update(card) {
      unlocked = card.unlocked
      setNumber(String(card.number))
      setName(card.name)
      setBlurb(card.blurb)
      setStatus(levelStatus(card))
      setLocked(!card.unlocked)
      setWon(card.unlocked && card.bestBites !== null)
      // a locked card stays focusable so its reason can be read; it just does nothing
      setDisabled(card.unlocked ? null : 'true')
      setLabel(levelAria(card))
    },
  }
}

export function createMenu(handlers: HudHandlers): Menu {
  const sound = soundButton(handlers)
  const list = el('ol', 'mb-levels')
  const root = el(
    'div',
    'mb-menu',
    el(
      'div',
      'mb-menu__page',
      el('div', 'mb-menu__bar', sound.root),
      el(
        'header',
        'mb-menu__head',
        el('h1', 'mb-title', 'Mazebloom'),
        el('p', 'mb-hook', 'Your plants are your walls.'),
        diorama(),
      ),
      list,
    ),
  )
  root.hidden = true

  const cards = new Map<string, CardView>()
  let key = '\u0000'
  const setEmpty = hiddenSetter(list)
  return {
    root,
    update(screen) {
      sound.update(screen.muted)
      const nextKey = listKey(screen.levels.map((l) => l.id))
      if (nextKey !== key) {
        key = nextKey
        for (const level of screen.levels) {
          if (!cards.has(level.id)) cards.set(level.id, levelCard(level.id, handlers))
        }
        list.replaceChildren(...screen.levels.map((l) => cards.get(l.id)!.root))
      }
      for (const level of screen.levels) cards.get(level.id)!.update(level)
      setEmpty(screen.levels.length === 0)
    },
  }
}
