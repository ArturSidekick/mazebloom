/**
 * Maps between grid space and screen space. Grid space is measured in cells: cell (x, y) covers
 * [x, x+1) x [y, y+1), and its centre is (x + 0.5, y + 0.5). The camera fits the whole field into a
 * screen rectangle (the area the HUD leaves free), centred, with square cells.
 *
 * On a screen whose shape does not suit the level (a wide level on a tall phone) the camera can
 * TRANSPOSE the board: grid x runs down the screen and grid y runs across. This is purely a drawing
 * trick, the simulation never knows, but everything that draws or hit-tests must go through these
 * functions instead of multiplying by the cell size itself.
 */
import type { Heading } from '../sim/grid.ts'
import { DIR_X, DIR_Y } from '../sim/grid.ts'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Camera {
  /** Size of one cell in CSS pixels. */
  cell: number
  /** Screen position (CSS pixels) of the field's top-left corner. */
  originX: number
  originY: number
  cols: number
  rows: number
  /** True when grid x is drawn down the screen and grid y across it. */
  transposed: boolean
}

export interface FitOptions {
  /** Extra room around the field, in cells (space for burrows, shadows, the apple's leaf). Default 0.5. */
  margin?: number
  /** Cap on cell size so the field does not become comically large on big screens. Default 96. */
  maxCell?: number
  /** true / false to force, 'auto' (default) to transpose only when that gives larger cells. */
  transpose?: boolean | 'auto'
}

function cellSizeFor(
  acrossCells: number,
  downCells: number,
  area: Rect,
  margin: number,
  maxCell: number,
): number {
  const fit = Math.min(area.width / (acrossCells + margin * 2), area.height / (downCells + margin * 2))
  return Math.max(1, Math.min(maxCell, Math.floor(fit)))
}

/** Fits a cols x rows field into `area`. */
export function fitCamera(cols: number, rows: number, area: Rect, options: FitOptions = {}): Camera {
  const margin = options.margin ?? 0.5
  const maxCell = options.maxCell ?? 96
  const upright = cellSizeFor(cols, rows, area, margin, maxCell)
  const flipped = cellSizeFor(rows, cols, area, margin, maxCell)
  const mode = options.transpose ?? 'auto'
  const transposed = mode === 'auto' ? flipped > upright : mode
  const cell = transposed ? flipped : upright
  const across = transposed ? rows : cols
  const down = transposed ? cols : rows
  const originX = Math.round(area.x + (area.width - across * cell) / 2)
  const originY = Math.round(area.y + (area.height - down * cell) / 2)
  return { cell, originX, originY, cols, rows, transposed }
}

/** Width and height of the drawn field in CSS pixels. */
export function fieldSize(cam: Camera): { width: number; height: number } {
  return cam.transposed
    ? { width: cam.rows * cam.cell, height: cam.cols * cam.cell }
    : { width: cam.cols * cam.cell, height: cam.rows * cam.cell }
}

/** Grid coordinates (in cells, fractional) to screen pixels. */
export function gridToScreen(cam: Camera, gx: number, gy: number): { x: number; y: number } {
  return cam.transposed
    ? { x: cam.originX + gy * cam.cell, y: cam.originY + gx * cam.cell }
    : { x: cam.originX + gx * cam.cell, y: cam.originY + gy * cam.cell }
}

/** Screen pixels to fractional grid coordinates (may be outside the field). */
export function screenToGrid(cam: Camera, sx: number, sy: number): { x: number; y: number } {
  const a = (sx - cam.originX) / cam.cell
  const b = (sy - cam.originY) / cam.cell
  return cam.transposed ? { x: b, y: a } : { x: a, y: b }
}

/** The cell under a screen point, or null when the point is outside the field. */
export function screenToCell(cam: Camera, sx: number, sy: number): { x: number; y: number } | null {
  const g = screenToGrid(cam, sx, sy)
  const gx = Math.floor(g.x)
  const gy = Math.floor(g.y)
  if (gx < 0 || gy < 0 || gx >= cam.cols || gy >= cam.rows) return null
  return { x: gx, y: gy }
}

/** Screen position of a cell's centre. */
export function cellCentreToScreen(cam: Camera, cellIndex: number): { x: number; y: number } {
  const x = cellIndex % cam.cols
  const y = Math.floor(cellIndex / cam.cols)
  return gridToScreen(cam, x + 0.5, y + 0.5)
}

/** A grid direction as a unit vector on screen (x right, y down). */
export function headingToScreenVector(cam: Camera, heading: Heading): { x: number; y: number } {
  const dx = DIR_X[heading]
  const dy = DIR_Y[heading]
  return cam.transposed ? { x: dy, y: dx } : { x: dx, y: dy }
}

/** A grid direction as a screen angle in radians (0 = right, clockwise positive because y points down). */
export function headingToScreenAngle(cam: Camera, heading: Heading): number {
  const v = headingToScreenVector(cam, heading)
  return Math.atan2(v.y, v.x)
}
