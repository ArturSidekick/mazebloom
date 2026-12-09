/**
 * The panel for the plant the player tapped: what it is, what it can grow into, and what selling it
 * returns. It floats next to the plant (place.ts decides where) with a tail pointing back at it.
 */
import type { Rect } from '../render/camera.ts'
import { dewIcon, plantIcon } from '../render/art/index.ts'
import type { PlantId } from '../sim/types.ts'
import {
  attrSetter,
  button,
  decorative,
  disabledSetter,
  el,
  hiddenSetter,
  playOnce,
  styleSetter,
  textSetter,
} from './dom.ts'
import { listKey } from './format.ts'
import { glyph } from './icons.ts'
import { clearanceFor, placePanel } from './place.ts'
import type { HudHandlers, SelectionInfo } from './types.ts'

export interface SelectionPanel {
  root: HTMLElement
  /**
   * `field` is the whole free field; `free` is the part of it the panel should keep to (the field less
   * the tutorial caption, while one shows). `origin` is the viewport position of the HUD root; `layout`
   * changes whenever sizes may have.
   */
  update(
    selection: SelectionInfo | null,
    field: Rect,
    free: Rect,
    screen: Rect,
    origin: { x: number; y: number },
    layout: number,
  ): void
}

interface GrowButton {
  root: HTMLButtonElement
  update(option: SelectionInfo['grow'][number]): void
}

export function createSelection(handlers: HudHandlers): SelectionPanel {
  let current: SelectionInfo | null = null

  const close = button('mb-sel__close', glyph('close', 18))
  close.setAttribute('aria-label', 'Close')
  close.addEventListener('click', () => handlers.deselect())

  const iconSlot = decorative(el('span', 'mb-sel__icon'))
  const name = el('h3', 'mb-sel__name')
  const role = el('span', 'mb-sel__role')
  const blurb = el('p', 'mb-sel__blurb')

  const options = el('div', 'mb-sel__options')
  const grow = el('div', 'mb-sel__grow', el('span', 'mb-sel__label', 'Grow into'), options)

  const note = el('p', 'mb-sel__note')
  const refund = el('span', 'mb-num')
  const sell = button('mb-btn mb-sell', 'Sell', el('span', 'mb-cost', refund, decorative(dewIcon(14))))
  sell.addEventListener('click', () => {
    if (current) handlers.sell(current.plantId)
  })
  const foot = el('div', 'mb-sel__foot', note, sell)

  const tail = decorative(el('span', 'mb-sel__tail'))
  const root = el(
    'section',
    'mb-sel',
    tail,
    close,
    el('div', 'mb-sel__head', iconSlot, el('div', 'mb-sel__title', name, role)),
    blurb,
    grow,
    foot,
  )
  root.setAttribute('role', 'dialog')
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setLabel = attrSetter(root, 'aria-label')
  const setName = textSetter(name)
  const setRole = textSetter(role)
  const setBlurb = textSetter(blurb)
  const setGrowHidden = hiddenSetter(grow)
  const setNote = textSetter(note)
  const setNoteHidden = hiddenSetter(note)
  const setRefund = textSetter(refund)
  const setSellDisabled = disabledSetter(sell)
  const setSellLabel = attrSetter(sell, 'aria-label')
  const setTransform = styleSetter(root, 'transform')
  const setSide = attrSetter(root, 'data-side')
  const setTail = styleSetter(root, '--tail')

  // one icon per plant kind, made the first time it is needed
  const headIcons = new Map<PlantId, HTMLCanvasElement>()
  let headKind: PlantId | null = null
  const growButtons = new Map<PlantId, GrowButton>()
  let growKey = '\u0000'

  function growButton(into: PlantId): GrowButton {
    const label = el('span', 'mb-grow__name')
    const cost = el('span', 'mb-num')
    const node = button(
      'mb-btn mb-grow',
      decorative(plantIcon(into, 32)),
      label,
      el('span', 'mb-cost', decorative(dewIcon(14)), cost),
    )
    node.dataset.grow = into
    node.addEventListener('click', () => {
      if (current) handlers.grow(current.plantId, into)
    })
    const setText = textSetter(label)
    const setCost = textSetter(cost)
    const setDisabled = disabledSetter(node)
    const setAria = attrSetter(node, 'aria-label')
    return {
      root: node,
      update(option) {
        setText(option.name)
        setCost(String(option.cost))
        setDisabled(!option.enabled)
        setAria(`Grow into ${option.name} for ${option.cost} dew`)
      },
    }
  }

  // the panel is measured only when its content or the layout changed, never per frame
  let sizeKey = ''
  let width = 0
  let height = 0

  return {
    root,
    update(selection, field, free, screen, origin, layout) {
      const opened = selection !== null && selection.plantId !== current?.plantId
      current = selection
      setHidden(selection === null)
      if (!selection) return

      setLabel(selection.name)
      setName(selection.name)
      setRole(selection.role)
      setBlurb(selection.blurb)
      if (selection.kind !== headKind) {
        headKind = selection.kind
        let icon = headIcons.get(selection.kind)
        if (!icon) {
          icon = plantIcon(selection.kind, 44)
          headIcons.set(selection.kind, icon)
        }
        iconSlot.replaceChildren(icon)
      }

      const nextGrowKey = listKey(selection.grow.map((g) => g.into))
      if (nextGrowKey !== growKey) {
        growKey = nextGrowKey
        for (const g of selection.grow) {
          if (!growButtons.has(g.into)) growButtons.set(g.into, growButton(g.into))
        }
        options.replaceChildren(...selection.grow.map((g) => growButtons.get(g.into)!.root))
      }
      for (const g of selection.grow) growButtons.get(g.into)!.update(g)
      setGrowHidden(selection.grow.length === 0)

      setNote(selection.sell.note)
      setNoteHidden(selection.sell.note === '')
      setRefund(`+${selection.sell.refund}`)
      setSellDisabled(!selection.sell.enabled)
      setSellLabel(`Sell for ${selection.sell.refund} dew`)

      const nextSizeKey = listKey([
        layout,
        selection.name,
        selection.role,
        selection.blurb,
        growKey,
        selection.sell.note,
        selection.sell.refund,
      ])
      if (nextSizeKey !== sizeKey) {
        sizeKey = nextSizeKey
        width = root.offsetWidth
        height = root.offsetHeight
      }
      // the clearance is the cell's, and the cell was fitted to the whole field
      const spot = placePanel(selection.anchor, { width, height }, free, screen, clearanceFor(field))
      setTransform(`translate(${Math.round(spot.x - origin.x)}px, ${Math.round(spot.y - origin.y)}px)`)
      setSide(spot.side)
      setTail(`${Math.round(spot.tail)}px`)
      // a small pop when another plant is picked; `scale` leaves the positioning transform alone
      if (opened)
        playOnce(
          root,
          [
            { scale: '0.94', opacity: 0 },
            { scale: '1', opacity: 1 },
          ],
          120,
        )
    },
  }
}
