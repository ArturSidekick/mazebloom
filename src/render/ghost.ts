/**
 * What the player is aiming, and what the game points at: the placement ghost with its coverage and its
 * verdict, bonus previews, the selected plant's ring and coverage, and tutorial hints.
 *
 * Legality never rests on colour: a legal cell gets teal corner brackets and a tick, an illegal one gets
 * red hatching and a cross.
 */
import type { PlantId, World } from '../sim/types.ts'
import { drawBonusIcon, drawPlant } from './art/index.ts'
import type { PlantPose } from './art/index.ts'
import type { Camera } from './camera.ts'
import { cellCentreToScreen, fieldSize, gridToScreen } from './camera.ts'
import {
  TAU,
  cellPath,
  clampInto,
  crossPath,
  inkWidth,
  setFont,
  strokeInked,
  verdictBadge,
  type Ctx,
} from './draw.ts'
import { PALETTE } from './palette.ts'
import { newPlantPose } from './pose.ts'
import type { Ghost, ViewState } from './types.ts'

/** The touch bubble floats this many cells above the finger. */
export const BUBBLE_LIFT = 1.6
const BUBBLE_RADIUS = 0.66

/**
 * Where the touch bubble's centre goes: BUBBLE_LIFT cells above the pointer (or above the target cell
 * when the pointer is unknown), kept inside the canvas.
 */
export function bubbleCentre(
  cam: Camera,
  pointer: { x: number; y: number } | null,
  target: { x: number; y: number },
  width: number,
  height: number,
): { x: number; y: number } {
  const from = pointer ?? target
  const r = Math.max(26, BUBBLE_RADIUS * cam.cell)
  return {
    x: clampInto(from.x, r, width),
    y: clampInto(from.y - BUBBLE_LIFT * cam.cell, r, height),
  }
}

/** Tints a set of cells: one path, so a block of cells is one even wash with an ink-free edge. */
function tintCells(
  ctx: Ctx,
  cam: Camera,
  world: World,
  cells: readonly number[],
  walkable: boolean,
  colour: string,
  alpha: number,
): boolean {
  ctx.beginPath()
  let any = false
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!
    if ((world.walkable[c] === 1) !== walkable) continue
    cellPath(ctx, cam, c, 0.06, 0.14)
    any = true
  }
  if (!any) return false
  ctx.globalAlpha = alpha
  ctx.fillStyle = colour
  ctx.fill()
  ctx.globalAlpha = 1
  return true
}

/**
 * Coverage: cells an insect can stand on are tinted and edged; the rest only faintly, nothing will ever
 * be hit there. `faint` (the placement is refused) keeps the shape but takes the promise out of it.
 */
export function drawCoverage(
  ctx: Ctx,
  cam: Camera,
  world: World,
  cells: readonly number[],
  faint = false,
): void {
  if (cells.length === 0) return
  ctx.save()
  tintCells(ctx, cam, world, cells, false, PALETTE.teal, faint ? 0.07 : 0.13)
  if (tintCells(ctx, cam, world, cells, true, PALETTE.tealLight, faint ? 0.16 : 0.42)) {
    ctx.globalAlpha = faint ? 0.35 : 0.9
    ctx.strokeStyle = PALETTE.teal
    ctx.lineWidth = Math.max(1.5, cam.cell * 0.04)
    ctx.stroke()
  }
  ctx.restore()
}

/** Corner brackets round a cell: "here". */
function brackets(ctx: Ctx, cam: Camera, x: number, y: number, colour: string): void {
  const p = gridToScreen(cam, x, y)
  const s = cam.cell
  const a = 0.04 * s
  const len = 0.26 * s
  ctx.beginPath()
  for (let k = 0; k < 4; k++) {
    const cx = k % 2 === 0 ? p.x + a : p.x + s - a
    const cy = k < 2 ? p.y + a : p.y + s - a
    const dx = k % 2 === 0 ? 1 : -1
    const dy = k < 2 ? 1 : -1
    ctx.moveTo(cx + dx * len, cy)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx, cy + dy * len)
  }
  strokeInked(ctx, colour, Math.max(2, 0.06 * s), Math.max(1, inkWidth(cam) * 0.5))
}

/** Diagonal hatching across a cell, without clipping: each stroke is cut to the square by hand. */
function hatch(ctx: Ctx, cam: Camera, x: number, y: number): void {
  const p = gridToScreen(cam, x, y)
  const s = cam.cell
  ctx.beginPath()
  for (let c = 0.25; c < 2; c += 0.25) {
    const x0 = Math.max(0, c - 1)
    const x1 = Math.min(1, c)
    ctx.moveTo(p.x + x0 * s, p.y + (c - x0) * s)
    ctx.lineTo(p.x + x1 * s, p.y + (c - x1) * s)
  }
  ctx.globalAlpha = 0.7
  ctx.strokeStyle = PALETTE.danger
  ctx.lineWidth = Math.max(1.5, 0.05 * s)
  ctx.lineCap = 'butt'
  ctx.stroke()
  ctx.globalAlpha = 1
}

/** A row and a column band through the target cell, so the finger's cell is clear from its far ends. */
function crosshair(ctx: Ctx, cam: Camera, x: number, y: number, colour: string): void {
  const size = fieldSize(cam)
  const p = gridToScreen(cam, x, y)
  ctx.globalAlpha = 0.2
  ctx.fillStyle = colour
  ctx.fillRect(cam.originX, p.y, size.width, cam.cell)
  ctx.fillRect(p.x, cam.originY, cam.cell, size.height)
  ctx.globalAlpha = 0.7
  ctx.strokeStyle = colour
  ctx.lineWidth = Math.max(1, cam.cell * 0.03)
  ctx.beginPath()
  ctx.moveTo(cam.originX, p.y)
  ctx.lineTo(cam.originX + size.width, p.y)
  ctx.moveTo(cam.originX, p.y + cam.cell)
  ctx.lineTo(cam.originX + size.width, p.y + cam.cell)
  ctx.moveTo(p.x, cam.originY)
  ctx.lineTo(p.x, cam.originY + size.height)
  ctx.moveTo(p.x + cam.cell, cam.originY)
  ctx.lineTo(p.x + cam.cell, cam.originY + size.height)
  ctx.stroke()
  ctx.globalAlpha = 1
}

/** An upward arrow in a disc: "this wall grows". */
function growGlyph(ctx: Ctx, x: number, y: number, r: number, ok: boolean): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fillStyle = ok ? PALETTE.teal : PALETTE.danger
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(1.5, r * 0.18)
  ctx.stroke()
  ctx.beginPath()
  if (ok) {
    ctx.moveTo(x, y + r * 0.55)
    ctx.lineTo(x, y - r * 0.5)
    ctx.moveTo(x - r * 0.45, y - r * 0.08)
    ctx.lineTo(x, y - r * 0.55)
    ctx.lineTo(x + r * 0.45, y - r * 0.08)
  } else {
    crossPath(ctx, x, y, r * 0.38)
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = PALETTE.cream
  ctx.lineWidth = Math.max(1.5, r * 0.3)
  ctx.stroke()
}

export interface GhostLayer {
  /** Under the plants: coverage of the aimed and of the selected plant, the touch crosshair. */
  drawUnder(ctx: Ctx, world: World, view: ViewState, selectedCoverage: readonly number[]): void
  /** Over everything: the ghost itself, bonus previews, the selection ring, the bubble, hints. */
  drawOver(ctx: Ctx, world: World, view: ViewState, width: number, height: number, dpr: number): void
}

/** The ghost plant is drawn into a square this many cells wide before it is laid over the field. */
const SPRITE_CELLS = 1.5

/**
 * `makeCanvas` supplies a small scratch canvas: a sprite sets its own alpha as it draws, so the only way
 * to show a whole plant see-through is to draw it aside first. Without one the ghost is drawn solid.
 */
export function createGhostLayer(makeCanvas: () => HTMLCanvasElement | null): GhostLayer {
  const pose: PlantPose = newPlantPose()
  let scratch: HTMLCanvasElement | null = null
  let scratchCtx: Ctx | null = null
  let scratchTried = false

  /** Draws `kind` centred on screen point (x, y) at `alpha`. */
  function translucentPlant(
    ctx: Ctx,
    kind: PlantId,
    x: number,
    y: number,
    cell: number,
    dpr: number,
    alpha: number,
  ): void {
    if (!scratchTried) {
      scratchTried = true
      scratch = makeCanvas()
      scratchCtx = scratch ? scratch.getContext('2d') : null
    }
    const side = SPRITE_CELLS * cell
    if (!scratch || !scratchCtx) {
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(cell, cell)
      drawPlant(ctx, kind, pose)
      ctx.restore()
      return
    }
    const pixels = Math.max(1, Math.ceil(side * dpr))
    if (scratch.width !== pixels || scratch.height !== pixels) {
      scratch.width = pixels
      scratch.height = pixels
    }
    scratchCtx.setTransform(1, 0, 0, 1, 0, 0)
    scratchCtx.clearRect(0, 0, pixels, pixels)
    scratchCtx.setTransform(cell * dpr, 0, 0, cell * dpr, pixels / 2, pixels / 2)
    drawPlant(scratchCtx, kind, pose)
    ctx.globalAlpha = alpha
    ctx.drawImage(scratch, x - pixels / dpr / 2, y - pixels / dpr / 2, pixels / dpr, pixels / dpr)
    ctx.globalAlpha = 1
  }

  function ghostPlant(
    ctx: Ctx,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'plant' }>,
    time: number,
    dpr: number,
  ): void {
    const ok = ghost.grow ? ghost.growOk : ghost.check.ok
    const colour = ok ? PALETTE.teal : PALETTE.danger
    const p = gridToScreen(cam, ghost.x, ghost.y)
    const s = cam.cell
    if (!ok) hatch(ctx, cam, ghost.x, ghost.y)
    brackets(ctx, cam, ghost.x, ghost.y, colour)

    pose.px = 1 / s
    pose.t = time
    translucentPlant(ctx, ghost.plant, p.x + s / 2, p.y + s / 2, s, dpr, !ok ? 0.5 : ghost.grow ? 0.92 : 0.75)

    const r = Math.max(8, 0.19 * s)
    if (ghost.grow) growGlyph(ctx, p.x + s * 0.86, p.y + s * 0.14, r, ok)
    else verdictBadge(ctx, p.x + s * 0.86, p.y + s * 0.14, r, ok)
  }

  function ghostSpray(
    ctx: Ctx,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'bonus' }>,
    time: number,
    still: boolean,
  ): void {
    const check = ghost.check
    const ok = check.ok
    const c = gridToScreen(cam, check.x, check.y)
    const r = check.radius * cam.cell
    ctx.beginPath()
    ctx.arc(c.x, c.y, r, 0, TAU)
    ctx.globalAlpha = ok ? 0.38 : 0.16
    ctx.fillStyle = ok ? PALETTE.spray : PALETTE.danger
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.setLineDash([cam.cell * 0.2, cam.cell * 0.14])
    ctx.lineDashOffset = still ? 0 : -time * cam.cell * 0.3
    ctx.lineCap = 'butt'
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(3.5, cam.cell * 0.09)
    ctx.stroke()
    ctx.strokeStyle = ok ? PALETTE.tealLight : PALETTE.danger
    ctx.lineWidth = Math.max(2, cam.cell * 0.05)
    ctx.stroke()
    ctx.setLineDash([])
    verdictBadge(ctx, c.x, c.y, Math.max(8, 0.19 * cam.cell), ok)
  }

  function ghostFire(ctx: Ctx, cam: Camera, ghost: Extract<Ghost, { kind: 'bonus' }>): void {
    const check = ghost.check
    const ok = check.ok
    const cells = check.cells
    // The cells that would burn, numbered in the order the fire reaches them.
    ctx.beginPath()
    for (let i = 0; i < cells.length; i++) cellPath(ctx, cam, cells[i]!, 0.07, 0.16)
    ctx.globalAlpha = ok ? 0.62 : 0.22
    ctx.fillStyle = ok ? PALETTE.flame : PALETTE.danger
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(1.2, inkWidth(cam) * 0.6)
    ctx.stroke()
    const size = Math.max(10, 0.34 * cam.cell)
    setFont(ctx, size)
    for (let i = 0; i < cells.length; i++) {
      const p = cellCentreToScreen(cam, cells[i]!)
      ctx.lineWidth = Math.max(2.5, size * 0.26)
      ctx.strokeStyle = ok ? PALETTE.flameHot : PALETTE.cream
      ctx.lineJoin = 'round'
      ctx.strokeText(String(i + 1), p.x, p.y + size * 0.04)
      ctx.fillStyle = PALETTE.ink
      ctx.fillText(String(i + 1), p.x, p.y + size * 0.04)
    }
    // The verdict sits on the corner of the drop cell, clear of the numbers.
    const drop = gridToScreen(cam, check.x, check.y)
    const r = Math.max(8, 0.19 * cam.cell)
    brackets(ctx, cam, check.x - 0.5, check.y - 0.5, ok ? PALETTE.teal : PALETTE.danger)
    verdictBadge(ctx, drop.x + 0.36 * cam.cell, drop.y - 0.36 * cam.cell, r, ok)
  }

  function bubble(ctx: Ctx, view: ViewState, ghost: Ghost, width: number, height: number): void {
    const cam = view.camera
    const ok = ghost.kind === 'plant' ? (ghost.grow ? ghost.growOk : ghost.check.ok) : ghost.check.ok
    const target = gridToScreen(cam, ghost.x + 0.5, ghost.y + 0.5)
    const c = bubbleCentre(cam, view.pointer, target, width, height)
    const r = Math.max(26, BUBBLE_RADIUS * cam.cell)
    const ink = inkWidth(cam)
    // A short tail toward the finger, then the disc.
    ctx.beginPath()
    ctx.moveTo(c.x - r * 0.3, c.y + r * 0.86)
    ctx.lineTo(c.x, c.y + r * 1.32)
    ctx.lineTo(c.x + r * 0.3, c.y + r * 0.86)
    ctx.closePath()
    ctx.fillStyle = PALETTE.ink
    ctx.fill()
    ctx.beginPath()
    ctx.arc(c.x, c.y, r, 0, TAU)
    ctx.fillStyle = PALETTE.cream
    ctx.fill()
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = ink * 1.2
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(c.x, c.y, r - ink * 1.6, 0, TAU)
    ctx.strokeStyle = ok ? PALETTE.teal : PALETTE.danger
    ctx.lineWidth = Math.max(2, ink)
    if (!ok) ctx.setLineDash([r * 0.24, r * 0.16])
    ctx.stroke()
    ctx.setLineDash([])

    const scale = r * 1.36
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.scale(scale, scale)
    if (ghost.kind === 'plant') {
      pose.px = 1 / scale
      pose.t = view.time
      drawPlant(ctx, ghost.plant, pose)
    } else {
      drawBonusIcon(ctx, ghost.bonus, 1 / scale, view.reducedMotion ? 0 : view.time)
    }
    ctx.restore()
    const b = Math.max(8, r * 0.3)
    if (ghost.kind === 'plant' && ghost.grow) growGlyph(ctx, c.x + r * 0.72, c.y - r * 0.72, b, ok)
    else verdictBadge(ctx, c.x + r * 0.72, c.y - r * 0.72, b, ok)
  }

  return {
    drawUnder(ctx, world, view, selectedCoverage) {
      const cam = view.camera
      const ghost = view.ghost
      drawCoverage(ctx, cam, world, selectedCoverage)
      if (!ghost) return
      if (view.touch) {
        const ok = ghost.kind === 'plant' ? (ghost.grow ? ghost.growOk : ghost.check.ok) : ghost.check.ok
        ctx.save()
        crosshair(ctx, cam, ghost.x, ghost.y, ok ? PALETTE.teal : PALETTE.danger)
        ctx.restore()
      }
      if (ghost.kind === 'plant') {
        drawCoverage(ctx, cam, world, ghost.coverage, !(ghost.grow ? ghost.growOk : ghost.check.ok))
      }
    },

    drawOver(ctx, world, view, width, height, dpr) {
      const cam = view.camera
      const still = view.reducedMotion
      ctx.save()
      ctx.lineJoin = 'round'

      // The selected plant: a dashed ring that turns slowly.
      if (view.selectedPlant >= 0) {
        for (let i = 0; i < world.plants.length; i++) {
          const plant = world.plants[i]!
          if (plant.id !== view.selectedPlant) continue
          const p = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
          ctx.beginPath()
          ctx.arc(p.x, p.y, 0.56 * cam.cell, 0, TAU)
          ctx.setLineDash([cam.cell * 0.22, cam.cell * 0.13])
          ctx.lineDashOffset = still ? 0 : -view.time * cam.cell * 0.25
          ctx.lineCap = 'butt'
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(4, cam.cell * 0.11)
          ctx.stroke()
          ctx.strokeStyle = PALETTE.tealLight
          ctx.lineWidth = Math.max(2, cam.cell * 0.06)
          ctx.stroke()
          ctx.setLineDash([])
          break
        }
      }

      const ghost = view.ghost
      if (ghost) {
        if (ghost.kind === 'plant') ghostPlant(ctx, cam, ghost, view.time, dpr)
        else if (ghost.check.radius > 0) ghostSpray(ctx, cam, ghost, view.time, still)
        else ghostFire(ctx, cam, ghost)
        if (view.touch) bubble(ctx, view, ghost, width, height)
      }

      // Hints: a ring that pulses and an arrow that bounces above it.
      for (let i = 0; i < view.hintCells.length; i++) {
        const cell = view.hintCells[i]!
        if (cell < 0 || cell >= cam.cols * cam.rows) continue
        const p = cellCentreToScreen(cam, cell)
        const beat = still ? 0.5 : 0.5 + 0.5 * Math.sin(view.time * 4.2)
        ctx.globalAlpha = 0.25 + 0.2 * beat
        ctx.beginPath()
        ctx.arc(p.x, p.y, (0.42 + 0.08 * beat) * cam.cell, 0, TAU)
        ctx.fillStyle = PALETTE.cream
        ctx.fill()
        ctx.globalAlpha = 1
        strokeInked(ctx, PALETTE.tealLight, Math.max(2.5, 0.07 * cam.cell), Math.max(1, inkWidth(cam) * 0.6))
        const lift = (0.62 + 0.12 * (still ? 0.5 : Math.abs(Math.sin(view.time * 3.2)))) * cam.cell
        const a = 0.2 * cam.cell
        const y = p.y - lift
        ctx.beginPath()
        ctx.moveTo(p.x, y + a)
        ctx.lineTo(p.x - a, y - a * 0.3)
        ctx.lineTo(p.x - a * 0.4, y - a * 0.3)
        ctx.lineTo(p.x - a * 0.4, y - a * 1.3)
        ctx.lineTo(p.x + a * 0.4, y - a * 1.3)
        ctx.lineTo(p.x + a * 0.4, y - a * 0.3)
        ctx.lineTo(p.x + a, y - a * 0.3)
        ctx.closePath()
        ctx.fillStyle = PALETTE.cream
        ctx.fill()
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = inkWidth(cam)
        ctx.stroke()
      }
      ctx.restore()
    },
  }
}
