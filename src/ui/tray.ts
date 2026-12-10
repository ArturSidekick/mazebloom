/**
 * The tray: one card per plant, one token per bonus, the jar and the big Call button.
 *
 * Plant and bonus items report pointerdown (not click) so the shell can follow that same pointer onto
 * the field as a drag. For that to work they never keep the pointer: touch-action is none (hud.css), the
 * implicit touch capture is released at once, and nothing here calls preventDefault.
 */
import { bonusIcon, dewIcon, insectIcon, plantIcon } from '../render/art/index.ts'
import type { BonusId, InsectId, PlantId } from '../sim/types.ts'
import {
  attrSetter,
  button,
  classSetter,
  decorative,
  disabledSetter,
  el,
  fluid,
  hiddenSetter,
  styleSetter,
  textSetter,
} from './dom.ts'
import {
  bonusAria,
  callAria,
  callTitle,
  chipsKey,
  groupChips,
  listKey,
  percent,
  pips,
  plantAria,
} from './format.ts'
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
  update(hud: PlayingHud): void
  /** The control a tutorial caption points at, or null when it is not in the tray. */
  target(target: UiTarget): HTMLElement | null
}

interface Item<T> {
  root: HTMLButtonElement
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

function costTag(): { root: HTMLElement; set: (value: string) => void } {
  const num = el('span', 'mb-num')
  const root = el('span', 'mb-cost', decorative(dewIcon(14)), num)
  return { root, set: textSetter(num) }
}

function plantItem(plant: PlantId, handlers: HudHandlers): Item<TrayPlant> {
  const key = el('kbd', 'mb-key')
  const name = el('span', 'mb-card__name')
  const cost = costTag()
  const icon = decorative(fluid(plantIcon(plant, 44)))
  icon.classList.add('mb-card__icon')
  const root = button('mb-card mb-plant', decorative(key), icon, name, cost.root)
  root.dataset.plant = plant
  onPress(root, (event) => handlers.pressPlant(plant, event))

  const setKey = textSetter(key)
  const setName = textSetter(name)
  const setArmed = classSetter(root, 'is-armed')
  const setShort = classSetter(root, 'is-dim')
  const setLabel = attrSetter(root, 'aria-label')
  const setPressed = attrSetter(root, 'aria-pressed')
  const setHotkey = attrSetter(root, 'aria-keyshortcuts')
  return {
    root,
    update(p) {
      setKey(p.hotkey)
      setName(p.name)
      cost.set(String(p.cost))
      setArmed(p.armed)
      setShort(!p.affordable && !p.armed)
      setLabel(plantAria(p))
      setPressed(p.armed ? 'true' : 'false')
      setHotkey(p.hotkey || null)
    },
  }
}

function bonusItem(bonus: BonusId, handlers: HudHandlers): Item<TrayBonus> {
  const key = el('kbd', 'mb-key')
  const name = el('span', 'mb-card__name')
  const sweep = el('span', 'mb-sweep')
  const icon = fluid(bonusIcon(bonus, 44))
  const pipRow = el('span', 'mb-pips')
  const root = button(
    'mb-card mb-bonus',
    decorative(key),
    decorative(el('span', 'mb-bonus__icon', icon, sweep)),
    name,
    decorative(pipRow),
  )
  root.dataset.bonus = bonus
  onPress(root, (event) => handlers.pressBonus(bonus, event))

  const setKey = textSetter(key)
  const setName = textSetter(name)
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
    update(b) {
      setKey(b.hotkey)
      setName(b.name)
      setArmed(b.armed)
      setDim(!b.usable && !b.armed)
      const cooling = percent(b.cooldown)
      setCooling(cooling > 0)
      setSweep(String(cooling))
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
  const call = button('mb-call', callHead, decorative(callChips))
  call.addEventListener('click', () => handlers.call())
  const setCallTitle = textSetter(callTitleText)
  const setCallKind = attrSetter(call, 'data-kind')
  const setCallDisabled = disabledSetter(call)
  const setCallLabel = attrSetter(call, 'aria-label')
  const setChipsHidden = hiddenSetter(callChips)

  const root = el('div', 'mb-tray', plantRow, tools, call)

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

  return {
    root,
    update(hud) {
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
      setChipsHidden(!showChips)
      const nextKey = showChips ? chipsKey(hud.nextWave) : ''
      if (nextKey !== chipKey) {
        chipKey = nextKey
        rebuilt = true
        callChips.replaceChildren(
          ...groupChips(showChips && hud.nextWave ? hud.nextWave : []).map((group) =>
            el(
              'span',
              'mb-chip',
              el('span', 'mb-chip__burrow mb-num', String(group.entrance)),
              ...group.items.map((item) =>
                el(
                  'span',
                  'mb-chip__bugs',
                  insect(item.insect, group.entrance, item.size),
                  el('span', 'mb-num', String(item.count)),
                ),
              ),
            ),
          ),
        )
      }
      if (rebuilt) onLayout()
    },
    target(target) {
      if (target.kind === 'call') return call
      if (target.kind === 'plant') return plants.get(target.plant)?.root ?? null
      return bonuses.get(target.bonus)?.root ?? null
    },
  }
}
