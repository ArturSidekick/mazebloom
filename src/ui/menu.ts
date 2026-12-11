/**
 * The level select: the title and the hook, the stars earned so far, and the campaign by area. Each
 * area lists its levels in order, also while it is locked (dimmed, under the words of what it lacks).
 * A level card says its label ("1-2"), its name, what its three stars ask and which it holds, its best
 * result, and what it introduces. A locked card is aria-disabled: it stays in the tab order so its
 * reason can be read, and a press does nothing.
 */
import { appleIcon, insectIcon, plantIcon, starIcon } from '../render/art/index.ts'
import { attrSetter, button, classSetter, decorative, el, fluid, hiddenSetter, textSetter } from './dom.ts'
import {
  areaAria,
  areaKicker,
  areaLockText,
  fraction,
  levelAria,
  levelGoals,
  levelHead,
  levelStatus,
  listKey,
  menuFocusKey,
  refKey,
} from './format.ts'
import { glyph, trailSvg } from './icons.ts'
import { refIcon, starSlot, traitBadge, type StarSlot } from './marks.ts'
import { soundButton } from './topbar.ts'
import type { AreaCard, HudHandlers, LevelCard, MenuView } from './types.ts'

export interface Menu {
  root: HTMLElement
  update(view: MenuView): void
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
  press: HTMLElement
  update(card: LevelCard, areaNote: string, next: boolean): void
}

/** One star a level asks for: its shape (held or open) and what it asks. */
function goalChip(): { root: HTMLElement; star: StarSlot; text: (value: string) => void } {
  const star = starSlot(16)
  const text = el('span', 'mb-lgoal__text')
  return { root: el('span', 'mb-lgoal', star.root, text), star, text: textSetter(text) }
}

function levelCard(id: string, handlers: HudHandlers): CardView {
  let unlocked = false
  const number = el('span', 'mb-level__num mb-num')
  const name = el('span', 'mb-level__name')
  const blurb = el('span', 'mb-level__blurb')
  const goals = [goalChip(), goalChip(), goalChip()]
  const goalRow = el('span', 'mb-level__goals', ...goals.map((g) => g.root))
  const apple = appleIcon(22)
  const lock = glyph('lock', 18)
  const status = el('span', 'mb-num')
  const best = el('span', 'mb-level__best', apple, lock, status)
  const brings = el('span', 'mb-level__brings')
  // a boss walks on this level: the trait's badge, its glyph and its word
  const boss = traitBadge('boss', 16)
  boss.classList.add('mb-level__boss')
  const upNext = el('span', 'mb-level__next', 'Up next')
  const press = button(
    'mb-level',
    decorative(number),
    decorative(
      el(
        'span',
        'mb-level__body',
        upNext,
        name,
        blurb,
        goalRow,
        el('span', 'mb-level__foot', best, brings, boss),
      ),
    ),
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
  const setNext = classSetter(press, 'is-next')
  const setNextHidden = hiddenSetter(upNext)
  const setDisabled = attrSetter(press, 'aria-disabled')
  const setLabel = attrSetter(press, 'aria-label')
  const setGoalsHidden = hiddenSetter(goalRow)
  const goalHidden = goals.map((g) => hiddenSetter(g.root))
  const setBringsHidden = hiddenSetter(brings)
  const setBossHidden = hiddenSetter(boss)
  let bringsKey = '\u0000'
  return {
    root,
    press,
    update(card, areaNote, next) {
      unlocked = card.unlocked
      setNumber(levelHead(card))
      setName(card.name)
      setBlurb(card.blurb)
      // a level in a locked area shows only the padlock: its area's heading says what is missing
      setStatus(levelStatus(card))
      setLocked(!card.unlocked)
      setWon(card.unlocked && card.bestBites !== null)
      setNext(next)
      setNextHidden(!next)
      // a locked card stays focusable so its reason can be read; it just does nothing
      setDisabled(card.unlocked ? null : 'true')
      setLabel(levelAria(card, areaNote, next))

      const asks = levelGoals(card)
      setGoalsHidden(!card.unlocked)
      goals.forEach((goal, i) => {
        const ask = asks[i]
        goalHidden[i]!(!ask)
        if (!ask) return
        goal.star.set(ask.earned ? 'filled' : 'empty')
        goal.text(ask.text)
      })

      const nextBrings = listKey(card.arrivals.map(refKey))
      if (nextBrings !== bringsKey) {
        bringsKey = nextBrings
        brings.replaceChildren(...card.arrivals.map((ref) => el('span', 'mb-level__thing', refIcon(ref, 22))))
      }
      setBringsHidden(card.arrivals.length === 0)
      setBossHidden(!card.boss)
    },
  }
}

interface AreaView {
  root: HTMLElement
  update(area: AreaCard, view: MenuView): void
}

function areaSection(number: number, handlers: HudHandlers, cards: Map<string, CardView>): AreaView {
  const kicker = el('span', 'mb-area__kicker')
  const name = el('h2', 'mb-area__name')
  const starCount = el('span', 'mb-num')
  const stars = el('span', 'mb-area__stars', decorative(starIcon('filled', 18)), starCount)
  const blurb = el('p', 'mb-area__blurb')
  const lockText = el('span')
  const lock = el('p', 'mb-area__lock', glyph('lock', 18), lockText)
  const list = el('ol', 'mb-levels')
  const root = el(
    'section',
    'mb-area',
    el('header', 'mb-area__head', el('div', 'mb-area__title', kicker, name, stars), blurb, lock),
    list,
  )
  root.dataset.area = String(number)

  const setLabel = attrSetter(root, 'aria-label')
  const setLocked = attrSetter(root, 'data-locked')
  const setNext = classSetter(root, 'is-next')
  const setKicker = textSetter(kicker)
  const setName = textSetter(name)
  const setStars = textSetter(starCount)
  const setBlurb = textSetter(blurb)
  const setBlurbHidden = hiddenSetter(blurb)
  const setLockText = textSetter(lockText)
  const setLockHidden = hiddenSetter(lock)
  let key = '\u0000'
  return {
    root,
    update(area, view) {
      setLabel(areaAria(area))
      setLocked(area.unlocked ? null : '')
      setNext(view.focusArea === area.number)
      setKicker(areaKicker(area))
      setName(area.name)
      setStars(fraction(area.stars, area.starsMax))
      setBlurb(area.blurb)
      setBlurbHidden(area.blurb === '')
      const lockWords = areaLockText(area)
      setLockText(lockWords)
      setLockHidden(lockWords === '')

      const nextKey = listKey(area.levels.map((l) => l.id))
      if (nextKey !== key) {
        key = nextKey
        for (const level of area.levels) {
          if (!cards.has(level.id)) cards.set(level.id, levelCard(level.id, handlers))
        }
        list.replaceChildren(...area.levels.map((l) => cards.get(l.id)!.root))
      }
      const areaNote = lockWords
      for (const level of area.levels) {
        cards.get(level.id)!.update(level, areaNote, view.focus === level.id)
      }
    },
  }
}

export function createMenu(handlers: HudHandlers): Menu {
  const sound = soundButton(handlers)
  const guide = button('mb-btn mb-btn--tool', 'Field guide')
  guide.addEventListener('click', () => handlers.openGuide())
  const settings = button('mb-btn mb-btn--tool', 'Settings')
  settings.addEventListener('click', () => handlers.openSettings())

  const totalNum = el('span', 'mb-num')
  const total = el('p', 'mb-menu__stars', decorative(starIcon('filled', 22)), totalNum)
  const areasRoot = el('div', 'mb-areas')
  const root = el(
    'div',
    'mb-menu',
    el(
      'div',
      'mb-menu__page',
      // the bar is part of the head, which stays in view beside a long campaign on a wide screen: the
      // guide, the settings and the sound are in reach wherever the list is scrolled to
      el(
        'header',
        'mb-menu__head',
        el('div', 'mb-menu__bar', guide, settings, sound.root),
        el('h1', 'mb-title', 'Mazebloom'),
        el('p', 'mb-hook', 'Your plants are your walls.'),
        diorama(),
        total,
      ),
      areasRoot,
    ),
  )
  root.hidden = true

  const cards = new Map<string, CardView>()
  const areas = new Map<number, AreaView>()
  const setTotal = textSetter(totalNum)
  const setEmpty = hiddenSetter(areasRoot)
  let key = '\u0000'
  let focusKey = ''

  return {
    root,
    update(view) {
      sound.update(view.muted)
      setTotal(`${fraction(view.stars, view.starsMax)} stars`)

      const nextKey = listKey(view.areas.map((a) => a.number))
      if (nextKey !== key) {
        key = nextKey
        for (const area of view.areas) {
          if (!areas.has(area.number)) areas.set(area.number, areaSection(area.number, handlers, cards))
        }
        areasRoot.replaceChildren(...view.areas.map((a) => areas.get(a.number)!.root))
      }
      for (const area of view.areas) areas.get(area.number)!.update(area, view)
      setEmpty(view.areas.length === 0)

      // the level the menu points at (or the locked area) is brought into view once, when it changes
      const nextFocus = menuFocusKey(view)
      if (nextFocus !== focusKey) {
        focusKey = nextFocus
        const target =
          view.focus !== null
            ? cards.get(view.focus)?.press
            : view.focusArea !== null
              ? areas.get(view.focusArea)?.root
              : undefined
        target?.scrollIntoView({ block: 'nearest' })
      }
    },
  }
}
