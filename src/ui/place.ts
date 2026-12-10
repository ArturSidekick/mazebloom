/**
 * Placement maths for floating HUD parts: where the selection panel sits next to a plant, and which
 * way the tutorial bubble's arrow points. Pure functions over rectangles, so they are unit-tested.
 */
import type { Rect } from '../render/camera.ts'

export type Side = 'above' | 'below' | 'left' | 'right'

export interface Size {
  width: number
  height: number
}

/** Room between the panel and the cell for the panel's hard shadow and its tail. */
export const TAIL_ROOM = 20

/**
 * Distance to keep between a selected plant's centre and the panel, so the panel, its shadow and its
 * tail stay off the plant's cell. `cell` is the side of the cell as the camera draws it.
 */
export function clearanceForCell(cell: number): number {
  return Math.max(0, cell) / 2 + TAIL_ROOM
}

/** Free space kept between a floating panel and the edge of the area it lives in. */
export const EDGE_MARGIN = 8

export interface Placement {
  /** Top-left corner of the panel. */
  x: number
  y: number
  /** Which side of the anchor the panel sits on. */
  side: Side
  /** Where the tail leaves the panel, measured along the edge that faces the anchor, from its start. */
  tail: number
  /** False only when nothing fitted and the panel had to overlap the anchor's cell. */
  clear: boolean
}

function shrink(r: Rect, by: number): Rect {
  return {
    x: r.x + by,
    y: r.y + by,
    width: Math.max(0, r.width - by * 2),
    height: Math.max(0, r.height - by * 2),
  }
}

function clampInto(value: number, low: number, high: number): number {
  // when the panel is larger than the area, pin it to the start so its head stays visible
  return high < low ? low : Math.max(low, Math.min(high, value))
}

/**
 * Tries one side. The panel must clear the anchor and stay inside `area` along the axis it is pushed
 * on; across that axis it is centred on the anchor and clamped into `inner` when it fits there (so it
 * keeps off the bars), else into `outer`.
 */
function tryPlace(
  anchor: { x: number; y: number },
  size: Size,
  area: Rect,
  inner: Rect,
  outer: Rect,
  clearance: number,
  side: Side,
): Placement | null {
  if (side === 'above' || side === 'below') {
    const y = side === 'above' ? anchor.y - clearance - size.height : anchor.y + clearance
    if (y < area.y || y + size.height > area.y + area.height) return null
    const across = size.width <= inner.width ? inner : outer
    const x = clampInto(anchor.x - size.width / 2, across.x, across.x + across.width - size.width)
    return { x, y, side, tail: tailAlong(anchor.x - x, size.width), clear: true }
  }
  const x = side === 'left' ? anchor.x - clearance - size.width : anchor.x + clearance
  if (x < area.x || x + size.width > area.x + area.width) return null
  const across = size.height <= inner.height ? inner : outer
  const y = clampInto(anchor.y - size.height / 2, across.y, across.y + across.height - size.height)
  return { x, y, side, tail: tailAlong(anchor.y - y, size.height), clear: true }
}

/** Keeps the tail off the panel's rounded corners. */
function tailAlong(offset: number, length: number): number {
  const inset = Math.min(22, length / 2)
  return Math.max(inset, Math.min(length - inset, offset))
}

const ORDER: Side[] = ['above', 'below', 'right', 'left']
/**
 * The order once the panel has to leave the free field. Below comes first: on a phone that is the tray,
 * and its top edge is a smaller loss than the whole top bar with the dew counter and the pause button.
 */
const ORDER_OVER_BARS: Side[] = ['below', 'above', 'right', 'left']

/**
 * Puts a panel of `size` next to `anchor` without covering the cell around it.
 *
 * Sides are tried in the order above, below, right, left inside `preferred` (the free field, so the
 * bars stay usable), and then in the order below, above, right, left inside `screen`, where it may lie
 * over a bar. If no side has room even there, the panel goes on the roomier side, clamped into the
 * screen, and `clear` is false. `clearance` is how far the panel keeps from the anchor (clearanceForCell).
 */
export function placePanel(
  anchor: { x: number; y: number },
  size: Size,
  preferred: Rect,
  screen: Rect,
  clearance: number,
  margin: number = EDGE_MARGIN,
): Placement {
  const inner = shrink(preferred, margin)
  const outer = shrink(screen, margin)
  for (const area of [inner, outer]) {
    for (const side of area === inner ? ORDER : ORDER_OVER_BARS) {
      const placed = tryPlace(anchor, size, area, inner, outer, clearance, side)
      if (placed) return placed
    }
  }
  const roomAbove = anchor.y - outer.y
  const roomBelow = outer.y + outer.height - anchor.y
  const side: Side = roomAbove >= roomBelow ? 'above' : 'below'
  const wantY = side === 'above' ? anchor.y - clearance - size.height : anchor.y + clearance
  const x = clampInto(anchor.x - size.width / 2, outer.x, outer.x + outer.width - size.width)
  const y = clampInto(wantY, outer.y, outer.y + outer.height - size.height)
  return { x, y, side, tail: tailAlong(anchor.x - x, size.width), clear: false }
}

/**
 * The most the floating panel may cover once it cannot stand beside the plant inside the stage: the
 * window from the stage's top down. It may lie over the tray (below the stage on a phone held upright,
 * beside it in a low window), never over the top bar, which holds the dew, the bites and Pause.
 */
export function panelBounds(root: Rect, stage: Rect): Rect {
  const top = Math.max(root.y, stage.y)
  return { x: root.x, y: top, width: root.width, height: Math.max(0, root.y + root.height - top) }
}

/**
 * The tallest the floating panel is drawn in `bounds` (its middle scrolls past that), so that a panel
 * that cannot stand beside its plant still fits in them whole: in a low window or a wide font it would
 * otherwise be clamped over the top bar.
 */
export function panelMaxHeight(bounds: Rect, margin: number = EDGE_MARGIN): number {
  return Math.max(0, bounds.height - margin * 2)
}

/** Height (CSS pixels) the tutorial caption takes at the top of the stage: its offset, two lines, its arrow. */
export const CAPTION_TOP_BAND = 96

/** Widest band (CSS pixels) the caption takes at the left of a low stage. */
export const CAPTION_SIDE_BAND = 208

/** Narrowest band: room for "Lancegrass" in the caption's small type, and for Skip. */
export const CAPTION_SIDE_BAND_MIN = 120

/**
 * Width of the caption's band at the left of a low stage: the room a square bed leaves beside itself
 * (stage width less stage height), within CAPTION_SIDE_BAND_MIN and CAPTION_SIDE_BAND. So on a small
 * phone on its side the caption gets narrower and taller instead of pushing the bed into tiny cells.
 * The HUD gives the caption this width (as --band), and the shell fits the bed beside it.
 */
export function captionSideBand(stage: Rect): number {
  const room = Math.floor(stage.width - stage.height)
  return Math.max(CAPTION_SIDE_BAND_MIN, Math.min(CAPTION_SIDE_BAND, room))
}

/** A stage no taller than this is "low": a phone on its side, or a very flat window. */
export const CAPTION_LOW_STAGE = 480

export type CaptionDock = 'top' | 'side'

/**
 * Where the tutorial caption stands on a stage of this shape. Normally it hangs from the top, and the
 * shell fits the bed below it. On a low stage that would cost the bed a third of its height (or leave
 * the caption lying over its top rows), so where a square bed keeps more room beside a band at the left
 * than below a band at the top, the caption stands at the left instead.
 *
 * The HUD (which places the bubble) and the shell (which fits the bed clear of it) both ask this
 * function, so they cannot disagree.
 */
export function captionDock(stage: Rect): CaptionDock {
  if (stage.height > CAPTION_LOW_STAGE) return 'top'
  const beside = Math.min(stage.width - captionSideBand(stage), stage.height)
  const below = Math.min(stage.width, stage.height - CAPTION_TOP_BAND)
  return beside > below ? 'side' : 'top'
}

/** The part of the stage the caption leaves free for the bed. */
export function stageBesideCaption(stage: Rect): Rect {
  const band = captionSideBand(stage)
  return captionDock(stage) === 'side'
    ? {
        x: stage.x + band,
        y: stage.y,
        width: Math.max(0, stage.width - band),
        height: stage.height,
      }
    : {
        x: stage.x,
        y: stage.y + CAPTION_TOP_BAND,
        width: stage.width,
        height: Math.max(0, stage.height - CAPTION_TOP_BAND),
      }
}

/** Most grow options the docked sheet holds in its one row of 44 px controls (the layout budget). */
export const DOCK_GROW_MAX = 5

export type SelectionMode = 'float' | 'dock'

/**
 * The layout a selection gets. `narrow` is the viewport's (under 430 CSS pixels wide). A wall with more
 * grow options than the docked row can hold as 44 px controls keeps the floating panel: no campaign
 * level offers that many, and a control is never dropped or shrunk to make a row fit.
 */
export function selectionMode(narrow: boolean, growOptions: number): SelectionMode {
  return narrow && growOptions <= DOCK_GROW_MAX ? 'dock' : 'float'
}

/**
 * Height (CSS pixels) of the band the padlock's strip takes at an edge of the stage: its offset from the
 * edge, its one line and its hard shadow (hud.css, .mb-strip).
 */
export const STRIP_BAND = 44

export type StripDock = 'bottom' | 'top'

/**
 * Where the strip with the padlock's words lies while the docked sheet shows a padlock: along the
 * bottom edge of the stage, directly above the sheet, unless the selected plant's cell reaches into
 * that band; then along the top edge. So the words never lie over the plant they are about. `anchor`
 * is the centre of the plant's cell and its side, as the camera draws it (SelectionInfo.anchor).
 */
export function stripDock(
  anchor: { y: number; cell: number },
  stage: Rect,
  band: number = STRIP_BAND,
): StripDock {
  const cellBottom = anchor.y + Math.max(0, anchor.cell) / 2
  return cellBottom > stage.y + stage.height - band ? 'top' : 'bottom'
}

export interface Arrow {
  /** The edge of the bubble the arrow sits on. */
  edge: 'top' | 'bottom' | 'left' | 'right'
  /** Position of the arrow along that edge, from its start, kept off the corners. */
  offset: number
}

/**
 * Which edge of `bubble` faces `target`, and where along it the arrow goes so that it leans toward the
 * target. The tray is below the bubble on phones and desktops and to its right in a low landscape
 * window, so the edge is chosen by the larger gap.
 */
export function arrowToward(bubble: Rect, target: Rect): Arrow {
  const tx = target.x + target.width / 2
  const ty = target.y + target.height / 2
  const gapRight = target.x - (bubble.x + bubble.width)
  const gapLeft = bubble.x - (target.x + target.width)
  const gapBelow = target.y - (bubble.y + bubble.height)
  const gapAbove = bubble.y - (target.y + target.height)
  const best = Math.max(gapRight, gapLeft, gapBelow, gapAbove)
  if (best === gapBelow || best === gapAbove) {
    return { edge: best === gapBelow ? 'bottom' : 'top', offset: tailAlong(tx - bubble.x, bubble.width) }
  }
  return { edge: best === gapRight ? 'right' : 'left', offset: tailAlong(ty - bubble.y, bubble.height) }
}
