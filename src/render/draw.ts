/**
 * Small drawing helpers shared by the renderer's layers. Everything here works in CSS pixels on a
 * context whose transform is the device pixel ratio (and the screen shake); positions come from the
 * camera, never from multiplying by the cell size.
 */
import type { Camera } from './camera.ts'
import { gridToScreen } from './camera.ts'
import { OUTLINE, PALETTE } from './palette.ts'

export type Ctx = CanvasRenderingContext2D

export const TAU = Math.PI * 2

/** The same stack as the HUD (src/ui/base.css), so numbers on the canvas match the numbers around it. */
export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

/** The house outline weight in CSS pixels for this camera. */
export function inkWidth(cam: Camera): number {
  return Math.max(1.5, OUTLINE * cam.cell)
}

/**
 * Moves into the art library's space: origin at grid point (gx, gy), one unit = one cell times `scale`.
 * The caller draws and then calls ctx.restore().
 */
export function enterCell(ctx: Ctx, cam: Camera, gx: number, gy: number, scale = 1): void {
  const p = gridToScreen(cam, gx, gy)
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.scale(cam.cell * scale, cam.cell * scale)
}

/** Adds a rounded rectangle to the current path. */
export function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.moveTo(x + k, y)
  ctx.arcTo(x + w, y, x + w, y + h, k)
  ctx.arcTo(x + w, y + h, x, y + h, k)
  ctx.arcTo(x, y + h, x, y, k)
  ctx.arcTo(x, y, x + w, y, k)
  ctx.closePath()
}

/** Adds the cell (x, y), shrunk by `inset` cells on every side, to the current path. */
export function cellPath(ctx: Ctx, cam: Camera, cell: number, inset: number, radius: number): void {
  const x = cell % cam.cols
  const y = (cell - x) / cam.cols
  // The grid corner (x, y) is the cell's top-left on screen in both orientations.
  const p = gridToScreen(cam, x, y)
  const k = inset * cam.cell
  roundedRect(ctx, p.x + k, p.y + k, cam.cell - 2 * k, cam.cell - 2 * k, radius * cam.cell)
}

/** Adds an X centred on (x, y) with arms `r` long to the current path. */
export function crossPath(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.moveTo(x - r, y - r)
  ctx.lineTo(x + r, y + r)
  ctx.moveTo(x + r, y - r)
  ctx.lineTo(x - r, y + r)
}

/** Adds a tick (check mark) centred on (x, y), about 2r wide, to the current path. */
export function tickPath(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.moveTo(x - r, y + r * 0.05)
  ctx.lineTo(x - r * 0.3, y + r * 0.7)
  ctx.lineTo(x + r, y - r * 0.7)
}

/** Strokes the current path as a coloured line with an ink edge, so it reads on straw, leaf and water alike. */
export function strokeInked(ctx: Ctx, colour: string, width: number, edge: number): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = width + 2 * edge
  ctx.stroke()
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.stroke()
}

/** A round badge carrying a tick or a cross: the not-by-colour-alone answer to "may I?". */
export function verdictBadge(ctx: Ctx, x: number, y: number, r: number, ok: boolean): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fillStyle = ok ? PALETTE.teal : PALETTE.danger
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(1.5, r * 0.18)
  ctx.stroke()
  ctx.beginPath()
  if (ok) tickPath(ctx, x, y, r * 0.5)
  else crossPath(ctx, x, y, r * 0.38)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = PALETTE.cream
  ctx.lineWidth = Math.max(1.5, r * 0.3)
  ctx.stroke()
}

/** Width of `text` in bold digits at `size` px, near enough for sizing a badge without measuring. */
export function textWidth(text: string, size: number): number {
  return text.length * size * 0.6
}

export function setFont(ctx: Ctx, size: number): void {
  ctx.font = `700 ${Math.round(size)}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
}

/** Keeps a box of half-size (hw, hh) centred on `v` inside [0, limit] with a small margin. */
export function clampInto(v: number, half: number, limit: number): number {
  const margin = 3
  if (limit <= 2 * (half + margin)) return limit / 2
  return Math.max(half + margin, Math.min(limit - half - margin, v))
}
