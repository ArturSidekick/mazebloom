/**
 * The tray: one card per plant, one token per bonus, the jar and the big Call button.
 *
 * Plant and bonus items report pointerdown (not click) so the shell can follow that same pointer onto
 * the field as a drag. For that to work they never keep the pointer: touch-action is none (hud.css), the
 * implicit touch capture is released at once, and nothing here calls preventDefault.
 */
import { bonusIcon, dewIcon, insectIcon, plantIcon, traitIcon } from '../render/art/index.ts'
import type { BonusId, InsectId, PlantId } from '../sim/types.ts'
import { createBosses } from './bosses.ts'
import {
  attrSetter,
  button,
  classSetter,
  decorative,
  disabledSetter,
  el,
  fitName,
  fitNames,
  fluid,
  hiddenSetter,
  type FitName,
  styleSetter,
  textSetter,
} from './dom.ts'
import {
  bonusAria,
  bossPlace,
  callAria,
  callTitle,
  chipsKey,
  fitChips,
  groupChips,
  listKey,
  percent,
  pips,
  plantAria,
  stripFit,
  type BurrowGroup,
  type StripFit,
} from './format.ts'
import { costTag, marks } from './marks.ts'
import type { HudHandlers, PlayingHud, TrayBonus, TrayPlant, UiTarget } from './types.ts'

/** Most plants that stand in one row of the tray; more go in two rows. */
export const MAX_PLANTS_IN_A_ROW = 4
/** Most bonuses that share a row with the Call button; more get a row of their own. */
export const MAX_ROOMY_BONUSES = 2

/** How many rows the tray's plants take. */
export function trayPlantRows(plants: number): number {
  return plants > MAX_PLANTS_IN_A_ROW ? 2 : 1
}

export interface Tray {
  root: HTMLElement
  /**
   * The box of the plant rows. The docked selection sheet lies exactly over it (selection.ts), so it
   * keeps its size whether its cards show or not.
   */
  plants: HTMLElement
  /** `layout` changes whenever sizes may have: the Call slab then fits its chips again. */
  update(hud: PlayingHud, layout: number): void
  /** True while the docked selection sheet stands in the plant rows' place: the cards are put away. */
  setDocked(docked: boolean): void
  /** The control a tutorial caption points at, or null when it is not in the tray. */
  target(target: UiTarget): HTMLElement | null
}

interface Item<T> {
  root: HTMLButtonElement
  /** Its name, fitted to the card (dom.ts, fitNames). */
  name: FitName
  update(value: T): void
}

/**
 * Wires a tray item. `press` gets the pointerdown itself; a keyboard or assistive-technology activation
 * arrives as a click with no pointer behind it (detail 0) and is passed on as the click event.
 */
function onPress(node: HTMLButtonElement, press: (event: PointerEvent) => void): void {
  let pressedAt = -Infinity
  node.draggable = false
  node.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    // touch pointers are captured by the element they land on; let go so the field sees the drag
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId)
    pressedAt = performance.now()
    press(event)
  })
  // A pointer press should not leave keyboard focus on the item, or the next Space or Enter meant for
  // the game would press it again. Focus that arrives by keyboard stays.
  node.addEventListener('focus', () => {
    if (performance.now() - pressedAt < 700) node.blur()
  })
  // lib.dom types every click as a PointerEvent; older engines still send a plain MouseEvent
  node.addEventListener('click', (event: MouseEvent) => {
    if (event.detail !== 0) return
    press(
      event instanceof PointerEvent
        ? event
        : new PointerEvent('pointerdown', { pointerId: -1, clientX: event.clientX, clientY: event.clientY }),
    )
  })
}

function plantItem(plant: PlantId, handlers: HudHandlers): Item<TrayPlant> {
  const key = el('kbd', 'mb-key')
  const name = fitName('mb-card__name')
  const cost = costTag()
  const icon = decorative(fluid(plantIcon(plant, 44)))
  icon.classList.add('mb-card__icon')
  // the marks are drawings on the card: a card is pressed to arm, so it holds no second tap target
  const worn = marks()
  const root = button('mb-card mb-plant', decorative(key), icon, name.root, cost.root, worn.root)
  root.dataset.plant = plant
  onPress(root, (event) => handlers.pressPlant(plant, event))

  const setKey = textSetter(key)
  const setArmed = classSetter(root, 'is-armed')
  const setShort = classSetter(root, 'is-dim')
  const setLabel = attrSetter(root, 'aria-label')
  const setPressed = attrSetter(root, 'aria-pressed')
  const setHotkey = attrSetter(root, 'aria-keyshortcuts')
  return {
    root,
    name,
    update(p) {
      setKey(p.hotkey)
      name.set(p.name)
      cost.set(String(p.cost))
      setArmed(p.armed)
      setShort(!p.affordable && !p.armed)
      worn.update(p.fresh, p.breaksDare)
      setLabel(plantAria(p))
      setPressed(p.armed ? 'true' : 'false')
      setHotkey(p.hotkey || null)
    },
  }
}

function bonusItem(bonus: BonusId, handlers: HudHandlers): Item<TrayBonus> {
  const key = el('kbd', 'mb-key')
  const name = fitName('mb-card__name')
  const sweep = el('span', 'mb-sweep')
  const icon = fluid(bonusIcon(bonus, 44))
  const pipRow = el('span', 'mb-pips')
  const worn = marks()
  const root = button(
    'mb-card mb-bonus',
    decorative(key),
    decorative(el('span', 'mb-bonus__icon', icon, sweep)),
    name.root,
    decorative(pipRow),
    worn.root,
  )
  root.dataset.bonus = bonus
  onPress(root, (event) => handlers.pressBonus(bonus, event))

  const setKey = textSetter(key)
  const setArmed = classSetter(root, 'is-armed')
  const setDim = classSetter(root, 'is-dim')
  const setCooling = classSetter(root, 'is-cooling')
  const setSweep = styleSetter(sweep, '--cd')
  const setLabel = attrSetter(root, 'aria-label')
  const setPressed = attrSetter(root, 'aria-pressed')
  const setHotkey = attrSetter(root, 'aria-keyshortcuts')
  let pipKey = ''
  return {
    root,
    name,
    update(b) {
      setKey(b.hotkey)
      name.set(b.name)
      setArmed(b.armed)
      setDim(!b.usable && !b.armed)
      const cooling = percent(b.cooldown)
      setCooling(cooling > 0)
      setSweep(String(cooling))
      worn.update(b.fresh, b.breaksDare)
      setLabel(bonusAria(b))
      setPressed(b.armed ? 'true' : 'false')
      setHotkey(b.hotkey || null)
      const slots = pips(b.charges, b.max)
      const nextKey = listKey(slots)
      if (nextKey !== pipKey) {
        pipKey = nextKey
        pipRow.replaceChildren(...slots.map((full) => el('i', full ? 'mb-pip is-full' : 'mb-pip')))
      }
    },
  }
}

/** Keeps `items` in step with `values`: rebuilt when the set of ids changes, otherwise updated in place. */
function syncList<Id extends string, T>(
  host: HTMLElement,
  items: Map<Id, Item<T>>,
  values: readonly T[],
  idOf: (value: T) => Id,
  make: (id: Id) => Item<T>,
  state: { key: string },
): boolean {
  const key = listKey(values.map(idOf))
  const rebuilt = key !== state.key
  if (rebuilt) {
    state.key = key
    for (const value of values) {
      const id = idOf(value)
      if (!items.has(id)) items.set(id, make(id))
    }
    host.replaceChildren(...values.map((value) => items.get(idOf(value))!.root))
  }
  for (const value of values) items.get(idOf(value))!.update(value)
  return rebuilt
}

/** One burrow's chip on the Call slab, with the parts the fitting measures and puts away. */
interface ChipView {
  root: HTMLElement
  disc: HTMLElement
  entries: HTMLElement[]
  /** The "+N" for the species left out. */
  tail: HTMLElement
}

const px = (value: string): number => parseFloat(value) || 0
const widthOf = (node: Element): number => node.getBoundingClientRect().width

/** Puts a part of the chips line away (hud.css, .is-out: out of the line, still measurable). */
function setOut(node: Element, out: boolean): void {
  node.classList.toggle('is-out', out)
}

function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text
}

export function createTray(handlers: HudHandlers, onLayout: () => void): Tray {
  const plantRow = el('div', 'mb-tray__plants')
  plantRow.setAttribute('role', 'group')
  plantRow.setAttribute('aria-label', 'Plants')
  const bonusRow = el('div', 'mb-tray__bonuses')
  bonusRow.setAttribute('role', 'group')
  bonusRow.setAttribute('aria-label', 'Bonuses')

  // the jar: glass with a lid, filling from the bottom
  const jarFill = el('span', 'mb-jar__fill')
  const jar = el('div', 'mb-jar', el('span', 'mb-jar__lid'), el('span', 'mb-jar__glass', jarFill))
  jar.setAttribute('role', 'meter')
  jar.setAttribute('aria-label', 'Bonus jar')
  jar.setAttribute('aria-valuemin', '0')
  jar.setAttribute('aria-valuemax', '100')
  const setJarNow = attrSetter(jar, 'aria-valuenow')
  const setJarFill = styleSetter(jarFill, '--fill')
  const setJarHidden = hiddenSetter(jar)

  const tools = el('div', 'mb-tray__tools', bonusRow, jar)

  const callTitleText = el('span')
  const callDew = decorative(dewIcon(18))
  const callHead = el('span', 'mb-call__title', callTitleText, callDew)
  const callChips = el('span', 'mb-call__chips')
  const callMarks = marks()
  const call = button('mb-call', callHead, decorative(callChips), callMarks.root)
  call.addEventListener('click', () => handlers.call())
  const setCallTitle = textSetter(callTitleText)
  const setCallKind = attrSetter(call, 'data-kind')
  const setCallDisabled = disabledSetter(call)
  const setCallLabel = attrSetter(call, 'aria-label')
  const setChipsHidden = hiddenSetter(callChips)

  // the boss bars lie over the button, on its grid area (bosses.ts)
  const bosses = createBosses(handlers)
  const root = el('div', 'mb-tray', plantRow, tools, call, bosses.root)
  // Pointing at a bar is reported by where the pointer is: as a strip the bars take no pointer events,
  // so that a press there is a press of the Rush button. A touch never points (HudHandlers.markBoss).
  root.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') bosses.pointAt({ x: event.clientX, y: event.clientY })
  })
  root.addEventListener('pointerleave', () => bosses.pointAt(null))
  // where the line of chips starts in the slab, for the bars that take it while the wave is fought
  let lineTop = 0
  // where the strip lies on the button's top edge while a rush is on offer
  let strip: StripFit = stripFit(-Infinity, Infinity)
  let lineKey = ''

  /**
   * The room for the rush strip: where the tray's lowest row above the button ends and where the
   * button's title starts, from the button's top edge. Read from the boxes on screen; the button is not
   * pressed or lifted while a rush is on offer and the layout changes, so its box is where it stands.
   */
  function stripRoom(): StripFit {
    const box = call.getBoundingClientRect()
    let above = -Infinity
    for (const row of [plantRow, tools]) {
      const r = row.getBoundingClientRect()
      const across = Math.min(r.right, box.right) - Math.max(r.left, box.left)
      if (r.width > 0 && r.top < box.top && across > 0) above = Math.max(above, r.bottom - box.top)
    }
    return stripFit(above, callHead.getBoundingClientRect().top - box.top)
  }

  const plants = new Map<PlantId, Item<TrayPlant>>()
  const bonuses = new Map<BonusId, Item<TrayBonus>>()
  const plantState = { key: '\u0000' }
  const bonusState = { key: '\u0000' }
  const setPlantCount = attrSetter(root, 'data-plants')
  const setBonusCount = attrSetter(root, 'data-bonuses')
  // A tray is laid out for up to four plants and two bonuses. Past that (the full game has up to eight
  // and five), hud.css packs the plants in two rows and gives the bonuses a row of their own.
  const setPlantRows = attrSetter(root, 'data-plant-rows')
  const setPlantCols = styleSetter(root, '--plant-cols')
  const setManyTools = attrSetter(root, 'data-many-tools')

  // Insect icons are kept by burrow, species and body size, so a new wave reuses the canvases it can.
  // The size is the one the level plays by (the HUD is told it), not the shipping roster's: it sets the
  // weight of the icon's lines, and a level on other definitions must not show the shipping ones.
  const insectIcons = new Map<string, HTMLCanvasElement>()
  function insect(kind: InsectId, entrance: number, size: number): HTMLCanvasElement {
    const id = `${kind}@${entrance}@${size}`
    let icon = insectIcons.get(id)
    if (!icon) {
      icon = insectIcon(kind, 20, size)
      insectIcons.set(id, icon)
    }
    return icon
  }
  let chipKey = '\u0000'
  let chipViews: ChipView[] = []
  // the chip of the burrows left out: the dark disc that numbers a burrow, reading "+2"
  const moreDisc = el('span', 'mb-chip__burrow mb-num')
  // (not an .mb-chip: those are the burrows, one each, whether or not the line has room for them)
  const more = el('span', 'mb-burrows is-out', moreDisc)
  let fitKey = ''
  let namesKey = ''

  function chipView(group: BurrowGroup): ChipView {
    const disc = el('span', 'mb-chip__burrow mb-num', String(group.entrance))
    const entries = group.items.map((item) => {
      const trait = item.traits[0]
      return el(
        'span',
        'mb-chip__bugs',
        insect(item.insect, group.entrance, item.size),
        el('span', 'mb-num', String(item.count)),
        // a bare glyph here; the pause sheet sets its label beside it
        trait ? traitIcon(trait, 13) : null,
        item.fresh ? el('i', 'mb-chip__new') : null,
      )
    })
    const tail = el('span', 'mb-chip__more mb-num is-out', `+${Math.max(1, entries.length - 1)}`)
    const chip = el('span', 'mb-chip', disc, ...entries, tail)
    chip.dataset.burrow = String(group.entrance)
    return { root: chip, disc, entries, tail }
  }

  /**
   * Fits the chips into the slab's one line (format.ts, fitChips): measures every part, shows what
   * fits and counts the rest in "+N". Parts that are put away stay measurable, so fitting again (a
   * resize, another font) writes to the DOM only where the answer changed.
   */
  function fitLine(): void {
    const first = chipViews[0]
    if (!first) return
    const line = getComputedStyle(callChips)
    const chip = getComputedStyle(first.root)
    const inner = px(chip.columnGap)
    const edges =
      px(chip.paddingLeft) + px(chip.paddingRight) + px(chip.borderLeftWidth) + px(chip.borderRightWidth)
    setText(moreDisc, `+${Math.max(1, chipViews.length - 1)}`)
    const fit = fitChips(
      {
        frames: chipViews.map((view) => edges + widthOf(view.disc) + inner),
        entries: chipViews.map((view) => view.entries.map(widthOf)),
        tail: Math.max(...chipViews.map((view) => widthOf(view.tail))),
        more: widthOf(more),
        gap: px(line.columnGap),
        inner,
      },
      // half a pixel in hand: the parts are measured to a fraction and laid out to a device pixel
      callChips.clientWidth - 0.5,
    )
    chipViews.forEach((view, i) => {
      const shown = fit.species[i] ?? 0
      setOut(view.root, i >= fit.species.length)
      view.entries.forEach((entry, k) => setOut(entry, k >= shown))
      const left = view.entries.length - shown
      setOut(view.tail, left <= 0)
      if (left > 0) setText(view.tail, `+${left}`)
    })
    setOut(more, fit.burrowsLeft === 0)
    if (fit.burrowsLeft > 0) setText(moreDisc, `+${fit.burrowsLeft}`)
  }

  const setDocked = classSetter(plantRow, 'is-docked')

  return {
    root,
    plants: plantRow,
    setDocked,
    update(hud, layout) {
      let rebuilt = syncList(
        plantRow,
        plants,
        hud.plants,
        (p) => p.plant,
        (id) => plantItem(id, handlers),
        plantState,
      )
      if (
        syncList(
          bonusRow,
          bonuses,
          hud.bonuses,
          (b) => b.bonus,
          (id) => bonusItem(id, handlers),
          bonusState,
        )
      ) {
        rebuilt = true
      }
      setPlantCount(String(hud.plants.length))
      setBonusCount(String(hud.bonuses.length))
      const rows = trayPlantRows(hud.plants.length)
      setPlantRows(String(rows))
      setPlantCols(String(Math.max(1, Math.ceil(hud.plants.length / rows))))
      setManyTools(hud.bonuses.length > MAX_ROOMY_BONUSES ? '' : null)

      const fill = percent(hud.jar)
      setJarNow(String(fill))
      setJarFill(`${fill}%`)
      setJarHidden(hud.bonuses.length === 0)

      const kind = hud.call.kind
      setCallKind(kind)
      setCallTitle(callTitle(hud))
      setCallDisabled(kind === 'fighting' || kind === 'over' || !hud.call.enabled)
      setCallLabel(callAria(hud))

      const showChips =
        (kind === 'call' || kind === 'rush') && hud.nextWave !== null && hud.nextWave.length > 0
      const place = bossPlace(hud)
      // in the fight the empty line of chips keeps the title where it stands in calm, and the bars lie on it
      setChipsHidden(!showChips && place !== 'slab')
      const nextLine = place === null ? '' : `${layout}|${place}`
      if (nextLine !== lineKey) {
        lineKey = nextLine
        // read only when the layout changed: the slab's parts and the tray's rows have fixed heights
        if (place === 'slab') lineTop = call.clientTop + callChips.offsetTop
        if (place === 'strip') strip = stripRoom()
      }
      bosses.update(hud.bosses, hud.bossesMore, place, lineTop, strip)
      const nextKey = showChips ? chipsKey(hud.nextWave) : ''
      if (nextKey !== chipKey) {
        chipKey = nextKey
        chipViews = groupChips(showChips && hud.nextWave ? hud.nextWave : []).map(chipView)
        // no chips, no "+N" either: the slab's text is then its title alone
        const tail = chipViews.length > 0 ? [more] : []
        callChips.replaceChildren(...chipViews.map((view) => view.root), ...tail)
        fitKey = ''
      }
      // The slab keeps its height whatever the wave and the font, so nothing here moves the field: no
      // onLayout(). The line is fitted when the wave, the layout or the font changed, never per frame.
      const nextFit = showChips ? `${chipKey}|${layout}` : ''
      if (nextFit !== fitKey) {
        fitKey = nextFit
        if (showChips) fitLine()
      }
      // Names are fitted to their cards when a name, the layout or the font changed, never per frame. A
      // fitted name keeps its card's size (dom.ts, fitName), so nothing here moves the field either.
      const nextNames = listKey([
        layout,
        ...hud.plants.map((p) => `${p.plant}:${p.name}`),
        ...hud.bonuses.map((b) => `${b.bonus}:${b.name}`),
      ])
      if (nextNames !== namesKey) {
        namesKey = nextNames
        fitNames([
          ...hud.plants.map((p) => plants.get(p.plant)!.name),
          ...hud.bonuses.map((b) => bonuses.get(b.bonus)!.name),
        ])
      }
      callMarks.update(false, hud.call.breaksDare)
      if (rebuilt) onLayout()
    },
    target(target) {
      if (target.kind === 'call') return call
      if (target.kind === 'plant') return plants.get(target.plant)?.root ?? null
      if (target.kind === 'bonus') return bonuses.get(target.bonus)?.root ?? null
      // upgrade, sell and grow are controls of the selection (selection.ts)
      return null
    },
  }
}
