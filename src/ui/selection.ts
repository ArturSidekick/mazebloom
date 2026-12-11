/**
 * The selection: the plant the player tapped, what it is, what it can become and what selling it
 * returns. One element in two layouts (hud.css, .mb-sel[data-mode]):
 *
 *  - float: a panel beside the plant (place.ts decides where) with a tail pointing back at it. It
 *    prints everything SelectionInfo holds.
 *  - dock: on a narrow screen, a row of controls lying exactly over the tray's plant rows. THE SAME
 *    BOX, never taller, so it never covers the plant, its coverage or a field row. It holds no
 *    sentence: the padlock's words go to the strip above it (strip.ts), and a switched-off control
 *    still reports its press, so that the shell can say why in a toast.
 *
 * The controls are the same buttons in both, so a test, the tutorial and the keyboard find them by the
 * same names whatever the screen.
 */
import type { Rect } from '../render/camera.ts'
import { dareIcon, dewIcon, featureIcon, plantIcon } from '../render/art/index.ts'
import type { PlantId } from '../sim/types.ts'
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
  playOnce,
  type FitName,
  styleSetter,
  textSetter,
} from './dom.ts'
import {
  growAria,
  listKey,
  sellAria,
  sellWord,
  showsTier,
  statusSeconds,
  tierPips,
  tierText,
  upgradeAria,
} from './format.ts'
import { glyph, type GlyphId } from './icons.ts'
import { costTag, marks, padlock, tierRow } from './marks.ts'
import {
  clearanceForCell,
  DOCK_GROW_MAX,
  panelMaxHeight,
  placePanel,
  selectionMode,
  type SelectionMode,
} from './place.ts'
import type { HudHandlers, PlantStatus, SelectionInfo, StatLine, UiTarget } from './types.ts'

/** Counts the panels made, for the ids their parts refer to each other by. */
let panels = 0

/**
 * The glyph before a status's seconds. The docked sheet prints no label, so each status has its own
 * shape there: never a colour alone.
 */
const STATUS_GLYPHS: Record<PlantStatus['kind'], GlyphId> = {
  rooting: 'timer',
  wilted: 'wilt',
  hasted: 'haste',
}

/** Most statuses the selection lists. */
export const STATUS_MAX = 3

export interface SelectionPanel {
  root: HTMLElement
  /**
   * `free` is the part of the field the panel should keep to (the field less the tutorial caption, while
   * one shows); `bounds` is the most it may cover when it cannot (place.ts, panelBounds), and it is never
   * drawn taller than they hold. `origin` is the viewport position of the HUD root; `layout` changes
   * whenever sizes may have. `dock` is the box the docked sheet lies over (the tray's plant rows) on a
   * narrow screen, else null. Returns the layout it drew, or null when nothing is selected.
   */
  update(
    selection: SelectionInfo | null,
    free: Rect,
    bounds: Rect,
    origin: { x: number; y: number },
    layout: number,
    dock: HTMLElement | null,
  ): SelectionMode | null
  /** The control a tutorial caption points at (upgrade, sell, a grow option), or null. */
  target(target: UiTarget): HTMLElement | null
}

type GrowOption = SelectionInfo['grow'][number]

interface GrowButton {
  root: HTMLButtonElement
  /** Its name, fitted to the option (dom.ts, fitNames). */
  name: FitName
  update(option: GrowOption, finalNote: string, docked: boolean): void
}

/**
 * Switches a control off. In the floating panel it is disabled outright and its note is printed beside
 * it. On the docked sheet there is no room for the note, so the control stays pressable: it is drawn
 * off, says so to assistive technology, and its press reaches the shell, which answers with the note.
 */
function offSetter(node: HTMLButtonElement): (off: boolean, docked: boolean) => void {
  const setDisabled = disabledSetter(node)
  const setAriaDisabled = attrSetter(node, 'aria-disabled')
  const setOff = classSetter(node, 'is-off')
  return (off, docked) => {
    setDisabled(off && !docked)
    setAriaDisabled(off && docked ? 'true' : null)
    setOff(off)
  }
}

/** A list whose rows are rebuilt only when `key` changes. */
function keyedList<T>(
  host: HTMLElement,
  keyOf: (values: readonly T[]) => string,
  row: (value: T) => Node,
): (values: readonly T[]) => void {
  let key = '\u0000'
  return (values) => {
    const next = keyOf(values)
    if (next === key) return
    key = next
    host.replaceChildren(...values.map(row))
  }
}

export function createSelection(handlers: HudHandlers): SelectionPanel {
  let current: SelectionInfo | null = null

  const close = button('mb-sel__close', glyph('close', 18))
  close.setAttribute('aria-label', 'Close')
  close.addEventListener('click', () => handlers.deselect())

  // the plant's icon wears its tier pips; a press opens its card
  const plantSlot = decorative(el('span', 'mb-sel__plant'))
  const tiers = tierRow()
  const icon = button('mb-sel__icon', plantSlot, tiers.root)
  icon.addEventListener('click', () => handlers.inspectSelection())
  const name = el('h3', 'mb-sel__name')
  const role = el('span', 'mb-sel__role')
  const tier = el('span', 'mb-sel__tier')
  const blurb = el('p', 'mb-sel__blurb')

  const status = el('ul', 'mb-sel__status')
  const stats = el('ul', 'mb-sel__stats')

  // ---- upgrade ----
  const upIconSlot = decorative(el('span', 'mb-upgrade__icon'))
  const upCost = costTag()
  const upMarks = marks()
  const upgrade = button(
    'mb-btn mb-upgrade',
    upIconSlot,
    el('span', 'mb-upgrade__text', el('span', 'mb-upgrade__word', 'Upgrade'), upCost.root),
    padlock(15),
    upMarks.root,
  )
  upgrade.addEventListener('click', () => {
    if (current) handlers.upgrade(current.plantId)
  })
  // A desktop extra: the shell may brighten the cells the tier would add while the mouse or the
  // keyboard focus is on the button. `previewing` is the plant it was last told about.
  let previewing: number | null = null
  const preview = (on: boolean): void => {
    const next = on && current?.upgrade ? current.plantId : null
    if (next === previewing) return
    previewing = next
    handlers.previewUpgrade(next)
  }
  upgrade.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') preview(true)
  })
  upgrade.addEventListener('pointerleave', () => preview(false))
  upgrade.addEventListener('focus', () => {
    if (upgrade.matches(':focus-visible')) preview(true)
  })
  upgrade.addEventListener('blur', () => preview(false))
  const perk = el('span', 'mb-sel__perk')
  const upNote = el('span', 'mb-sel__upnote')
  const up = el('div', 'mb-sel__up', upgrade, el('p', 'mb-sel__upwords', perk, upNote))

  // ---- grow ----
  const options = el('div', 'mb-sel__options')
  // up to three options stand side by side as cards; more become a list of compact rows
  const setMany = attrSetter(options, 'data-many')
  const grow = el('div', 'mb-sel__grow', el('span', 'mb-sel__label', 'Grow into'), options)

  // ---- the padlock's words, under the controls that wear it (the floating panel only) ----
  const finalText = el('span')
  const final = el('p', 'mb-sel__final', padlock(15), finalText)

  // ---- sell or undo ----
  const note = el('p', 'mb-sel__note')
  const sellWordText = el('span', 'mb-sell__word')
  const refund = costTag(false)
  const sellMarks = marks()
  const sell = button(
    'mb-btn mb-sell',
    // the trowel that digs a plant up, or the arrow that takes a purchase back: not only another word
    decorative(el('span', 'mb-sell__glyph', dareIcon('neverSell', 20), glyph('undo', 18))),
    sellWordText,
    refund.root,
    sellMarks.root,
  )
  sell.addEventListener('click', () => {
    if (current) handlers.sell(current.plantId)
  })
  // The note is the button's description, not part of its name ("Sell for 10 dew"): it is printed beside
  // the button in the floating panel, and on the docked sheet, which prints nothing, it is still read out.
  note.id = `mb-sel-note-${++panels}`
  sell.setAttribute('aria-describedby', note.id)
  const foot = el('div', 'mb-sel__foot', note, sell)

  const tail = decorative(el('span', 'mb-sel__tail'))
  // The middle of the floating panel scrolls where the panel would be taller than it may be (a low
  // window, a wide font); the head, the padlock's words and Sell stay in view whatever it holds.
  const body = el('div', 'mb-sel__body', blurb, status, stats, up, grow)
  const root = el(
    'section',
    'mb-sel',
    tail,
    close,
    el('div', 'mb-sel__head', icon, el('div', 'mb-sel__title', name, el('span', 'mb-sel__tags', role, tier))),
    body,
    final,
    foot,
  )
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setMode = attrSetter(root, 'data-mode')
  // every one of the docked row's seven places is taken: the statuses have no column of their own
  const setTight = attrSetter(root, 'data-tight')
  const setRoleAttr = attrSetter(root, 'role')
  const setLabel = attrSetter(root, 'aria-label')
  const setName = textSetter(name)
  const setRole = textSetter(role)
  const setTier = textSetter(tier)
  const setTierHidden = hiddenSetter(tier)
  const setIconLabel = attrSetter(icon, 'aria-label')
  const setBlurb = textSetter(blurb)
  const setStatusHidden = hiddenSetter(status)
  const setStatsHidden = hiddenSetter(stats)
  const setUpHidden = hiddenSetter(up)
  const setUpOff = offSetter(upgrade)
  const setUpLabel = attrSetter(upgrade, 'aria-label')
  const setUpFinal = attrSetter(upgrade, 'data-final')
  const setPerk = textSetter(perk)
  const setUpNote = textSetter(upNote)
  const setUpNoteHidden = hiddenSetter(upNote)
  const setGrowHidden = hiddenSetter(grow)
  const setFinal = textSetter(finalText)
  const setFinalHidden = hiddenSetter(final)
  const setNote = textSetter(note)
  const setNoteHidden = hiddenSetter(note)
  const setSellWord = textSetter(sellWordText)
  const setSellOff = offSetter(sell)
  const setSellLabel = attrSetter(sell, 'aria-label')
  const setUndo = attrSetter(sell, 'data-undo')
  const setTransform = styleSetter(root, 'transform')
  const setWidth = styleSetter(root, 'width')
  const setHeight = styleSetter(root, 'height')
  const setMaxHeight = styleSetter(root, 'max-height')
  const setSide = attrSetter(root, 'data-side')
  const setTail = styleSetter(root, '--tail')

  // one icon per plant kind and per tier on offer, made the first time it is needed
  // keyed by kind and tier: the icon wears the plant's tier pips, as the plant does on the field
  const headIcons = new Map<string, HTMLCanvasElement>()
  let headKey: string | null = null
  const upIcons = new Map<number, HTMLCanvasElement>()
  let upTier = 0
  const growButtons = new Map<PlantId, GrowButton>()
  let growKey = '\u0000'

  // The seconds run down every frame; the rows are rebuilt only when another status comes or goes.
  let statusKey = '\u0000'
  let statusRows: ((s: PlantStatus) => void)[] = []
  function statusRow(s: PlantStatus): HTMLElement {
    const seconds = el('span', 'mb-num')
    const set = textSetter(seconds)
    statusRows.push((next) => set(statusSeconds(next.seconds)))
    const row = el(
      'li',
      'mb-status',
      glyph(STATUS_GLYPHS[s.kind], 15),
      el('span', 'mb-status__label', s.label),
      seconds,
    )
    row.dataset.status = s.kind
    return row
  }
  function syncStatus(list: readonly PlantStatus[]): void {
    const next = listKey(list.map((s) => `${s.kind}:${s.label}`))
    if (next !== statusKey) {
      statusKey = next
      statusRows = []
      status.replaceChildren(...list.map(statusRow))
    }
    list.forEach((s, i) => statusRows[i]?.(s))
  }
  const syncStats = keyedList<StatLine>(
    stats,
    (list) => listKey(list.map((s) => `${s.label}:${s.value}:${s.next ?? ''}`)),
    (s) =>
      el(
        'li',
        'mb-statline',
        el('span', 'mb-statline__label', s.label),
        el('span', 'mb-statline__value mb-num', s.value),
        // the value the tier on offer would make it, behind an arrow: a shape, not only a tint
        s.next === null ? null : el('span', 'mb-statline__next mb-num', `→ ${s.next}`),
      ),
  )

  function growButton(into: PlantId): GrowButton {
    const label = fitName('mb-grow__name')
    const cost = el('span', 'mb-num')
    const price = el('span', 'mb-cost', decorative(dewIcon(14)), cost)
    // Why the option is off ("Need 15 more dew"): the dimming alone would not say. It stands where the
    // price was, so the panel does not grow taller when a note appears; the price stays in the label.
    const why = el('span', 'mb-grow__note')
    const lock = padlock(15)
    const worn = marks()
    const node = button(
      'mb-btn mb-grow',
      decorative(fluid(plantIcon(into, 32))),
      label.root,
      price,
      why,
      lock,
      worn.root,
    )
    node.dataset.grow = into
    node.addEventListener('click', () => {
      if (current) handlers.grow(current.plantId, into)
    })
    const setCost = textSetter(cost)
    const setWhy = textSetter(why)
    const setWhyHidden = hiddenSetter(why)
    const setPriceHidden = hiddenSetter(price)
    const setOff = offSetter(node)
    const setFinalAttr = attrSetter(node, 'data-final')
    const setAria = attrSetter(node, 'aria-label')
    return {
      root: node,
      name: label,
      update(option, finalNote, docked) {
        label.set(option.name)
        setCost(String(option.cost))
        setWhy(option.note)
        // the docked sheet prints no note: the price stays, and the shell toasts the note on a press
        const noted = option.note !== '' && !docked
        setWhyHidden(!noted)
        setPriceHidden(noted)
        setOff(!option.enabled, docked)
        setFinalAttr(option.final ? '' : null)
        worn.update(false, option.breaksDare)
        setAria(growAria(option, finalNote))
      },
    }
  }

  // the panel is measured only when its content or the layout changed, never per frame
  let sizeKey = ''
  let namesKey = ''
  let width = 0
  let height = 0
  let box: Rect = { x: 0, y: 0, width: 0, height: 0 }

  return {
    root,
    update(selection, free, bounds, origin, layout, dock) {
      const opened = selection !== null && selection.plantId !== current?.plantId
      current = selection
      setHidden(selection === null)
      if (previewing !== null && (selection?.plantId !== previewing || !selection.upgrade)) preview(false)
      if (!selection) return null

      const mode = selectionMode(dock !== null, selection.grow.length)
      const docked = mode === 'dock'
      setMode(mode)
      setTight(docked && selection.grow.length >= DOCK_GROW_MAX ? '' : null)
      // a panel that opens beside the plant is a small dialog; the docked row is a group of controls
      setRoleAttr(docked ? 'group' : 'dialog')
      const tiered = showsTier(selection)
      const tierLine = tiered ? tierText(selection.tier, selection.tiers) : ''
      setLabel(docked ? `${selection.name}, ${selection.role}` : selection.name)
      setName(selection.name)
      setRole(selection.role)
      setTier(tierLine)
      setTierHidden(!tiered)
      setIconLabel(tiered ? `About ${selection.name}, ${tierLine}` : `About ${selection.name}`)
      tiers.update(tiered ? tierPips(selection.tier, selection.tiers, selection.tierCap) : [])
      setBlurb(selection.blurb)
      const nextHead = `${selection.kind}@${selection.tier}`
      if (nextHead !== headKey) {
        headKey = nextHead
        let head = headIcons.get(nextHead)
        if (!head) {
          head = plantIcon(selection.kind, 44, selection.tier)
          headIcons.set(nextHead, head)
        }
        plantSlot.replaceChildren(head)
      }

      const statuses = selection.status.slice(0, STATUS_MAX)
      syncStatus(statuses)
      setStatusHidden(statuses.length === 0)
      syncStats(selection.stats)
      setStatsHidden(selection.stats.length === 0)

      const offer = selection.upgrade
      setUpHidden(offer === null)
      if (offer) {
        if (offer.toTier !== upTier) {
          upTier = offer.toTier
          let pips = upIcons.get(upTier)
          if (!pips) {
            // the mark of the tier on offer, as the field draws it: one bud for tier 2, two for tier 3
            pips = fluid(featureIcon(upTier >= 3 ? 'tier3' : 'tier2', 34))
            upIcons.set(upTier, pips)
          }
          upIconSlot.replaceChildren(pips)
        }
        upCost.set(String(offer.cost))
        setUpOff(!offer.enabled, docked)
        setUpFinal(offer.final ? '' : null)
        upMarks.update(false, offer.breaksDare)
        setPerk(offer.perk)
        setUpNote(offer.note)
        setUpNoteHidden(offer.note === '')
        setUpLabel(upgradeAria(offer, selection.finalNote))
      }

      const nextGrowKey = listKey(selection.grow.map((g) => g.into))
      if (nextGrowKey !== growKey) {
        growKey = nextGrowKey
        for (const g of selection.grow) {
          if (!growButtons.has(g.into)) growButtons.set(g.into, growButton(g.into))
        }
        options.replaceChildren(...selection.grow.map((g) => growButtons.get(g.into)!.root))
        setMany(selection.grow.length > 3 ? '' : null)
      }
      for (const g of selection.grow) growButtons.get(g.into)!.update(g, selection.finalNote, docked)
      setGrowHidden(selection.grow.length === 0)
      // the names fitted to their options when a name, the layout or the panel's shape changed (dom.ts,
      // fitNames); a docked option prints no name, so there is nothing to fit
      const nextNames = listKey([mode, layout, ...selection.grow.map((g) => `${g.into}:${g.name}`)])
      if (nextNames !== namesKey) {
        namesKey = nextNames
        fitNames(selection.grow.map((g) => growButtons.get(g.into)!.name))
      }

      setFinal(selection.finalNote)
      setFinalHidden(selection.finalNote === '')

      setNote(selection.sell.note)
      setNoteHidden(selection.sell.note === '')
      setSellWord(sellWord(selection.sell))
      setUndo(selection.sell.undo ? '' : null)
      refund.set(`+${selection.sell.refund}`)
      setSellOff(!selection.sell.enabled, docked)
      sellMarks.update(false, selection.sell.breaksDare)
      setSellLabel(sellAria(selection.sell))

      if (docked && dock) {
        // the sheet takes the plant rows' own box, whatever is selected: measured when the layout moves
        const nextSizeKey = `dock|${layout}`
        if (nextSizeKey !== sizeKey) {
          sizeKey = nextSizeKey
          const r = dock.getBoundingClientRect()
          box = { x: r.left, y: r.top, width: r.width, height: r.height }
        }
        setWidth(`${box.width}px`)
        setHeight(`${box.height}px`)
        setMaxHeight('')
        setTransform(`translate(${box.x - origin.x}px, ${box.y - origin.y}px)`)
        setSide(null)
      } else {
        setWidth('')
        setHeight('')
        const most = panelMaxHeight(bounds)
        setMaxHeight(`${most}px`)
        const nextSizeKey = listKey([
          'float',
          layout,
          most,
          selection.name,
          selection.role,
          selection.blurb,
          tierLine,
          selection.status.length,
          listKey(selection.stats.map((s) => `${s.label}:${s.value}:${s.next ?? ''}`)),
          offer ? `${offer.toTier}:${offer.cost}:${offer.perk}:${offer.note}` : '',
          // a name or a note can wrap onto another line, so they change the panel's size too
          listKey(selection.grow.map((g) => `${g.into}:${g.name}:${g.cost}:${g.note}`)),
          selection.finalNote,
          selection.sell.note,
          selection.sell.refund,
          selection.sell.undo,
        ])
        if (nextSizeKey !== sizeKey) {
          sizeKey = nextSizeKey
          width = root.offsetWidth
          height = root.offsetHeight
        }
        const spot = placePanel(
          selection.anchor,
          { width, height },
          free,
          bounds,
          clearanceForCell(selection.anchor.cell),
        )
        setTransform(`translate(${Math.round(spot.x - origin.x)}px, ${Math.round(spot.y - origin.y)}px)`)
        setSide(spot.side)
        setTail(`${Math.round(spot.tail)}px`)
      }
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
      return mode
    },
    target(target) {
      if (!current) return null
      if (target.kind === 'upgrade') return current.upgrade ? upgrade : null
      if (target.kind === 'sell') return sell
      if (target.kind === 'grow') {
        const shown = current.grow.some((g) => g.into === target.into)
        return shown ? (growButtons.get(target.into)?.root ?? null) : null
      }
      return null
    },
  }
}
