/**
 * Small marks that several parts of the HUD wear: the "new" tag and the cracked star of a tray slot or
 * a button, a star that changes its shape, the padlock of a final purchase, the pips of a tier, a
 * price. The pictures themselves come from the art library; this file only places them.
 */
import {
  bonusIcon,
  dewIcon,
  featureIcon,
  insectIcon,
  lockIcon,
  plantIcon,
  starIcon,
  traitIcon,
} from '../render/art/index.ts'
import { decorative, el, fluid, hiddenSetter, textSetter } from './dom.ts'
import { listKey, TRAIT_LABELS, type StarLook, type TierPip } from './format.ts'
import type { IconRef, InsectTrait } from './types.ts'

export interface Marks {
  root: HTMLElement
  /** `fresh`: the "new" tag. `breaksDare`: the cracked star. */
  update(fresh: boolean, breaksDare: boolean): void
}

/**
 * The marks of a control, in a row that hangs over its top edge (hud.css, .mb-marks). They are
 * drawings on the control, never tap targets of their own, and the control's accessible name says
 * what they mean.
 */
export function marks(): Marks {
  // the cracked star stands on a paper disc, so it is the same mark on a card, a green button and wood
  const crack = el('span', 'mb-crack', starIcon('cracked', 14))
  // The word itself is drawn by the stylesheet. The control's accessible name says "new"; as text here
  // it would also turn up in the control's own text ("23 bugs leftnew") whether the mark shows or not.
  const fresh = el('span', 'mb-new')
  const root = decorative(el('span', 'mb-marks', crack, fresh))
  const setHidden = hiddenSetter(root)
  const setCrackHidden = hiddenSetter(crack)
  const setFreshHidden = hiddenSetter(fresh)
  return {
    root,
    update(isFresh, breaksDare) {
      setHidden(!isFresh && !breaksDare)
      setCrackHidden(!breaksDare)
      setFreshHidden(!isFresh)
    },
  }
}

export interface StarSlot {
  root: HTMLElement
  /** Shows the star in this shape. True when the shape changed from another one (not on the first call). */
  set(look: StarLook): boolean
}

/**
 * A star that can change between its three shapes; each is drawn once, for `size` CSS pixels. The
 * stylesheet sets the size it is shown at (the same or smaller), so one drawing serves every layout.
 */
export function starSlot(size: number): StarSlot {
  const root = decorative(el('span', 'mb-star'))
  const drawn = new Map<StarLook, HTMLCanvasElement>()
  let shown: StarLook | null = null
  return {
    root,
    set(look) {
      if (look === shown) return false
      const changed = shown !== null
      shown = look
      let canvas = drawn.get(look)
      if (!canvas) {
        canvas = fluid(starIcon(look, size))
        drawn.set(look, canvas)
      }
      root.replaceChildren(canvas)
      root.dataset.look = look
      return changed
    },
  }
}

/** The padlock a purchase wears while it is final (lockIcon), as a drawing on its button. */
export function padlock(size: number): HTMLElement {
  return decorative(el('span', 'mb-lock', lockIcon(size)))
}

export interface TierRow {
  root: HTMLElement
  update(pips: readonly TierPip[]): void
}

/** The pips of a tier under a plant's icon (format.ts, tierPips). Empty for a plant that shows none. */
export function tierRow(): TierRow {
  const root = decorative(el('span', 'mb-tier'))
  let key = '\u0000'
  return {
    root,
    update(pips) {
      const next = listKey(pips)
      if (next === key) return
      key = next
      root.replaceChildren(...pips.map((pip) => el('i', `mb-tier__pip is-${pip}`)))
    },
  }
}

/** A price or a refund: the number and the dew drop. `before` puts the drop first. */
export function costTag(before = true): { root: HTMLElement; set: (value: string) => void } {
  const num = el('span', 'mb-num')
  const drop = decorative(dewIcon(14))
  const root = before ? el('span', 'mb-cost', drop, num) : el('span', 'mb-cost', num, drop)
  return { root, set: textSetter(num) }
}

/** The picture of whatever an IconRef names, drawn by the art library at `size` CSS pixels. */
export function refIcon(ref: IconRef, size: number): HTMLCanvasElement {
  switch (ref.kind) {
    case 'plant':
      return plantIcon(ref.plant, size)
    case 'insect':
      return insectIcon(ref.insect, size)
    case 'bonus':
      return bonusIcon(ref.bonus, size)
    case 'feature':
      return featureIcon(ref.feature, size)
  }
}

/**
 * A trait as a badge: its glyph and its word, never one without the other (a trait is a rule, and no
 * rule is told by a picture or a colour alone).
 */
export function traitBadge(trait: InsectTrait, size = 16): HTMLElement {
  return el(
    'span',
    'mb-trait',
    decorative(traitIcon(trait, size)),
    el('span', 'mb-trait__word', TRAIT_LABELS[trait]),
  )
}
