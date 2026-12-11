/**
 * What the player is aiming, and what the game points at: the placement ghost with its coverage and its
 * verdict, bonus previews, the selected plant's ring and coverage, the cells its next tier would add,
 * and tutorial hints.
 *
 * Legality never rests on colour: a legal cell gets teal corner brackets and a tick, an illegal one gets
 * red hatching and a cross (over rock, water and paving alike: the sim refuses all three as terrain).
 * A ghost that would go through and break the level's Dare also wears the cracked star, a shape. The
 * cells an upgrade would add are outlined in dashes with a plus inside and are not filled, so they are
 * told from the filled cells the plant covers today without any colour.
 *
 * What walls cost a plant is shown too. The cells of its band it cannot see (sim.plantBand less its
 * coverage: never a band rebuilt here) are hatched and dim, beside its lit cells; and while any plant
 * is aimed, the cells the placement would take from the plants that need a clear line (Ghost.blinds,
 * sim.sightLost) are crossed out and those plants ringed, before the tap.
 */
import { plantBand, plantById } from '../sim/index.ts'
import { secondsToTicks } from '../sim/constants.ts'
import type { PlantId, World } from '../sim/types.ts'
import {
  MARK_FLOOR_PX,
  drawBonusIcon,
  drawCureTick,
  drawHasteDrops,
  drawPlant,
  drawSnipMark,
  drawStar,
} from './art/index.ts'
import type { PlantPose } from './art/index.ts'
import type { Camera } from './camera.ts'
import { cellCentreToScreen, fieldSize, gridToScreen } from './camera.ts'
import {
  TAU,
  cellPath,
  clampInto,
  enterCell,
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
  dashed = false,
): void {
  if (cells.length === 0) return
  ctx.save()
  tintCells(ctx, cam, world, cells, false, PALETTE.teal, faint ? 0.07 : 0.13)
  if (tintCells(ctx, cam, world, cells, true, PALETTE.tealLight, faint || dashed ? 0.16 : 0.42)) {
    ctx.globalAlpha = faint ? 0.35 : 0.9
    ctx.strokeStyle = PALETTE.teal
    ctx.lineWidth = Math.max(1.5, cam.cell * 0.04)
    // A wilted plant's coverage: the same cells, edged in dashes, for it strikes none of them now.
    if (dashed) ctx.setLineDash([cam.cell * 0.12, cam.cell * 0.1])
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.restore()
}

/**
 * The cells of `next` that `current` does not hold, written into `out`: what an upgrade would add to a
 * plant's coverage. Most upgrades add none (a heavier blow covers the same cells).
 */
export function addedCells(out: number[], current: readonly number[], next: readonly number[]): number[] {
  out.length = 0
  for (let i = 0; i < next.length; i++) {
    const c = next[i]!
    if (!current.includes(c) && !out.includes(c)) out.push(c)
  }
  return out
}

/**
 * The cells of `band` that `coverage` does not hold, written into `out`: what walls and rocks cost a
 * plant (sim.plantBand less its coverage). Empty for a plant nothing can block.
 */
export function blockedCells(out: number[], band: readonly number[], coverage: readonly number[]): number[] {
  out.length = 0
  for (let i = 0; i < band.length; i++) {
    const c = band[i]!
    if (!coverage.includes(c)) out.push(c)
  }
  return out
}

/**
 * The band a plant cannot see, hatched and dim: diagonal ink strokes running the other way from the red
 * hatch of a refused cell, with no fill, so it is told from a lit cell and from a refusal by its shape.
 * Where no insect can stand it is fainter still, as coverage is.
 */
export function drawBlockedBand(ctx: Ctx, cam: Camera, world: World, cells: readonly number[]): void {
  if (cells.length === 0) return
  const s = cam.cell
  ctx.save()
  ctx.lineCap = 'butt'
  ctx.lineWidth = Math.max(1, 0.035 * s)
  ctx.strokeStyle = PALETTE.inkSoft
  for (let pass = 0; pass < 2; pass++) {
    const walkable = pass === 1
    ctx.beginPath()
    let any = false
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]!
      if ((world.walkable[c] === 1) !== walkable) continue
      const x = c % cam.cols
      const p = gridToScreen(cam, x, (c - x) / cam.cols)
      const inset = 0.08
      // Strokes down to the right, each cut to the cell (less an inset) by hand.
      for (let k = -0.7; k < 0.84; k += 0.28) {
        const a0 = Math.max(inset, inset - k)
        const a1 = Math.min(1 - inset, 1 - inset - k)
        if (a1 <= a0) continue
        ctx.moveTo(p.x + a0 * s, p.y + (a0 + k) * s)
        ctx.lineTo(p.x + a1 * s, p.y + (a1 + k) * s)
      }
      any = true
    }
    if (!any) continue
    ctx.globalAlpha = walkable ? 0.55 : 0.28
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * What a placement would cost the plants that need a clear line (Ghost.blinds): each cell it would take
 * is crossed out over its tint, and the plant that loses it is ringed. Ink and cream, no red: a cost the
 * player weighs, not a refusal.
 */
export function drawBlinds(
  ctx: Ctx,
  cam: Camera,
  world: World,
  blinds: readonly { plant: number; cells: number[] }[],
): void {
  if (blinds.length === 0) return
  const s = cam.cell
  const edge = Math.max(1, inkWidth(cam) * 0.45)
  ctx.save()
  for (let b = 0; b < blinds.length; b++) {
    const lost = blinds[b]!
    if (lost.cells.length === 0) continue
    tintCells(ctx, cam, world, lost.cells, true, PALETTE.tealLight, 0.3)
    tintCells(ctx, cam, world, lost.cells, false, PALETTE.teal, 0.1)
    ctx.beginPath()
    const arm = Math.max(4, 0.2 * s)
    for (let i = 0; i < lost.cells.length; i++) {
      const p = cellCentreToScreen(cam, lost.cells[i]!)
      crossPath(ctx, p.x, p.y, arm)
    }
    strokeInked(ctx, PALETTE.cream, Math.max(2, 0.07 * s), edge)
    const plant = plantById(world, lost.plant)
    if (!plant) continue
    const c = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
    ctx.beginPath()
    ctx.arc(c.x, c.y, 0.52 * s, 0, TAU)
    ctx.setLineDash([s * 0.12, s * 0.09])
    ctx.lineCap = 'butt'
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(3.5, s * 0.09)
    ctx.stroke()
    ctx.strokeStyle = PALETTE.cream
    ctx.lineWidth = Math.max(2, s * 0.05)
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.restore()
}

/** Adds the cells of `cells` that are (or are not) walkable to the current path; says whether any were. */
function cellsPath(
  ctx: Ctx,
  cam: Camera,
  world: World,
  cells: readonly number[],
  walkable: boolean,
): boolean {
  ctx.beginPath()
  let any = false
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!
    if ((world.walkable[c] === 1) !== walkable) continue
    cellPath(ctx, cam, c, 0.09, 0.14)
    any = true
  }
  return any
}

/**
 * The upgrade preview: the cells the next tier would add, outlined and left empty. Where an insect can
 * stand the outline is bold and carries a plus; elsewhere it is faint, as coverage is, because nothing
 * will ever be hit there. It does not move: a promise, not an alarm.
 */
export function drawUpgradePreview(ctx: Ctx, cam: Camera, world: World, cells: readonly number[]): void {
  if (cells.length === 0) return
  const s = cam.cell
  ctx.save()
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'round'
  ctx.setLineDash([s * 0.17, s * 0.11])
  if (cellsPath(ctx, cam, world, cells, false)) {
    ctx.globalAlpha = 0.45
    ctx.strokeStyle = PALETTE.teal
    ctx.lineWidth = Math.max(1.5, s * 0.04)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  if (cellsPath(ctx, cam, world, cells, true)) {
    const edge = Math.max(1, inkWidth(cam) * 0.45)
    const width = Math.max(2, s * 0.055)
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = width + 2 * edge
    ctx.stroke()
    ctx.strokeStyle = PALETTE.tealLight
    ctx.lineWidth = width
    ctx.stroke()
    ctx.setLineDash([])
    // The plus: "this cell is added". A mark, so it keeps its floor on a small cell.
    const arm = Math.max(MARK_FLOOR_PX / 2, s * 0.1)
    ctx.beginPath()
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]!
      if (world.walkable[c] !== 1) continue
      const p = cellCentreToScreen(cam, c)
      ctx.moveTo(p.x - arm, p.y)
      ctx.lineTo(p.x + arm, p.y)
      ctx.moveTo(p.x, p.y - arm)
      ctx.lineTo(p.x, p.y + arm)
    }
    strokeInked(ctx, PALETTE.tealLight, width, edge)
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * The cracked star on a paper disc: "this would break the Dare". The same mark the tray slot and the
 * goal wear, set where the finger is. A shape, so it needs no colour to be read.
 */
export function dareBadge(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fillStyle = PALETTE.cream
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = dareOutline(r)
  ctx.stroke()
  // The star's cell is 1.55 radii wide: its points stay clear of the disc's outline.
  const k = r * 1.55
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(k, k)
  drawStar(ctx, 1 / k, 'cracked')
  ctx.restore()
}

/** The cracked star's natural radius as a share of the cell, its floor in CSS px, and its corner inset. */
const DARE_SHARE = 0.21
const DARE_FLOOR = 9
const DARE_INSET = 0.14

/** Where the star on a cell sits: its centre and radius. */
export interface DareSpot {
  x: number
  y: number
  r: number
}

/**
 * The star in the top-left corner of the cell whose corner is (x, y), reaching no further into the cell
 * than it does at its natural size. On a small cell its floor makes it larger than that share, and it
 * then hangs out over the corner instead of covering the ghost; it stays on the canvas.
 */
export function dareSpot(
  out: DareSpot,
  x: number,
  y: number,
  cell: number,
  width: number,
  height: number,
): DareSpot {
  const r = Math.max(DARE_FLOOR, DARE_SHARE * cell)
  const d = (DARE_INSET + DARE_SHARE) * cell - r
  // The disc with its outline, and no more: the room round the bed is the shell's, and a wider margin
  // here would push the star back over the ghost.
  const keep = r + dareOutline(r) / 2
  out.x = Math.max(keep, Math.min(width - keep, x + d))
  out.y = Math.max(keep, Math.min(height - keep, y + d))
  out.r = r
  return out
}

function dareOutline(r: number): number {
  return Math.max(1.5, r * 0.18)
}

/** Whether the sim would let the aimed item through. */
function ghostOk(ghost: Ghost): boolean {
  return ghost.kind === 'plant' ? (ghost.grow ? ghost.growOk : ghost.check.ok) : ghost.check.ok
}

/** The star is for a ghost that would go through; a refused one already wears its cross. */
function breaksDare(ghost: Ghost): boolean {
  return ghost.breaksDare && ghostOk(ghost)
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
  /**
   * Under the plants: coverage of the aimed and of the selected plant with the part of its band it
   * cannot see (`selectedBlocked`: its plantBand less its coverage), the cells the selected plant's next
   * tier would add (view.upgradePreview less that coverage), the touch crosshair.
   */
  drawUnder(
    ctx: Ctx,
    world: World,
    view: ViewState,
    selectedCoverage: readonly number[],
    selectedBlocked?: readonly number[],
  ): void
  /**
   * Over everything: the ghost itself, bonus previews, the selection ring, the bubble, hints. With
   * `snipGhost` the plant ghost wears the scissors: a snipper would cut it, taking the mark from another.
   */
  drawOver(
    ctx: Ctx,
    world: World,
    view: ViewState,
    width: number,
    height: number,
    dpr: number,
    snipGhost?: boolean,
  ): void
}

/** The ghost plant is drawn into a square this many cells wide before it is laid over the field. */
const SPRITE_CELLS = 1.5

/**
 * `makeCanvas` supplies a small scratch canvas: a sprite sets its own alpha as it draws, so the only way
 * to show a whole plant see-through is to draw it aside first. Without one the ghost is drawn solid.
 */
export function createGhostLayer(makeCanvas: () => HTMLCanvasElement | null): GhostLayer {
  // A ghost is always tier 1: the pose is never given another.
  const pose: PlantPose = newPlantPose()
  const added: number[] = []
  // The aimed plant's blocked band, worked out again only when the ghost moves or the grid changes.
  const ghostBlocked: number[] = []
  let ghostWorld: World | null = null
  let ghostKind = ''
  let ghostX = -1
  let ghostY = -1
  let ghostVersion = -1

  function blockedOfGhost(world: World, ghost: Extract<Ghost, { kind: 'plant' }>): readonly number[] {
    if (
      ghostWorld !== world ||
      ghostKind !== ghost.plant ||
      ghostX !== ghost.x ||
      ghostY !== ghost.y ||
      ghostVersion !== world.gridVersion
    ) {
      ghostWorld = world
      ghostKind = ghost.plant
      ghostX = ghost.x
      ghostY = ghost.y
      ghostVersion = world.gridVersion
      // A ghost is always tier 1, as its coverage is.
      blockedCells(ghostBlocked, plantBand(world, ghost.plant, ghost.x, ghost.y, 1), ghost.coverage)
    }
    return ghostBlocked
  }
  const spot: DareSpot = { x: 0, y: 0, r: 0 }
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
    width: number,
    height: number,
  ): void {
    const ok = ghostOk(ghost)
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
    // The verdict has the right corner; the star takes the left.
    if (breaksDare(ghost)) {
      const star = dareSpot(spot, p.x, p.y, s, width, height)
      dareBadge(ctx, star.x, star.y, star.r)
    }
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
    const b = Math.max(8, 0.19 * cam.cell)
    verdictBadge(ctx, c.x, c.y, b, ok)
    // At the drop point, beside the verdict.
    if (breaksDare(ghost)) dareBadge(ctx, c.x - 2.3 * b, c.y, Math.max(9, 0.21 * cam.cell))
  }

  function ghostFire(
    ctx: Ctx,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'bonus' }>,
    width: number,
    height: number,
  ): void {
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
    if (breaksDare(ghost)) {
      const star = dareSpot(spot, drop.x - 0.5 * cam.cell, drop.y - 0.5 * cam.cell, cam.cell, width, height)
      dareBadge(ctx, star.x, star.y, star.r)
    }
  }

  /** Mud: the cells that would turn to mud, in its colour, with the verdict on the drop cell. */
  function ghostMud(
    ctx: Ctx,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'bonus' }>,
    width: number,
    height: number,
  ): void {
    const check = ghost.check
    const ok = check.ok
    ctx.beginPath()
    for (let i = 0; i < check.cells.length; i++) cellPath(ctx, cam, check.cells[i]!, 0.06, 0.18)
    ctx.globalAlpha = ok ? 0.55 : 0.2
    ctx.fillStyle = ok ? PALETTE.mud : PALETTE.danger
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.setLineDash([cam.cell * 0.16, cam.cell * 0.1])
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(1.2, inkWidth(cam) * 0.6)
    ctx.stroke()
    ctx.setLineDash([])
    dropVerdict(ctx, cam, ghost, width, height)
  }

  /**
   * Compost Tea: droplets on every plant it would haste and an up-tick on every wilted one it would
   * cure. A plant that does not strike on an interval (a slow aura) is cured only: up-tick, no droplets.
   */
  function ghostTea(
    ctx: Ctx,
    world: World,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'bonus' }>,
    time: number,
    still: boolean,
    width: number,
    height: number,
  ): void {
    const check = ghost.check
    const px = 1 / cam.cell
    ctx.beginPath()
    for (let i = 0; i < check.cells.length; i++) cellPath(ctx, cam, check.cells[i]!, 0.06, 0.18)
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = PALETTE.tealLight
    ctx.lineWidth = Math.max(1.5, cam.cell * 0.045)
    ctx.stroke()
    ctx.globalAlpha = 1
    // A refused drop promises nothing: tea on an empty cell is refused ('target') while check.plants
    // still lists the ring's gainers (the sim gives the full shape), and it must not show them gaining.
    const gains = check.reason === null ? check.plants.length : 0
    for (let i = 0; i < gains; i++) {
      const plant = plantById(world, check.plants[i]!)
      if (!plant) continue
      enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5)
      const tier = world.defs.plants[plant.kind]?.tiers[plant.tier - 1]
      if (tier && 'interval' in tier.attack && secondsToTicks(tier.attack.interval) > 0) {
        drawHasteDrops(ctx, px, 1, time, still)
      }
      if (check.cured.includes(plant.id)) drawCureTick(ctx, px)
      ctx.restore()
    }
    dropVerdict(ctx, cam, ghost, width, height)
  }

  /** The Bird Whistle: its reach round the drop cell. The insect it would take is ringed (markedInsect). */
  function ghostStrike(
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
    ctx.globalAlpha = 0.12
    ctx.fillStyle = ok ? PALETTE.cream : PALETTE.danger
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.setLineDash([cam.cell * 0.08, cam.cell * 0.12])
    ctx.lineDashOffset = still ? 0 : -time * cam.cell * 0.3
    ctx.lineCap = 'round'
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(3, cam.cell * 0.08)
    ctx.stroke()
    ctx.strokeStyle = ok ? PALETTE.tealLight : PALETTE.danger
    ctx.lineWidth = Math.max(1.6, cam.cell * 0.04)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineCap = 'butt'
    const b = Math.max(8, 0.19 * cam.cell)
    verdictBadge(ctx, c.x, c.y, b, ok)
    if (breaksDare(ghost)) dareBadge(ctx, c.x - 2.3 * b, c.y, Math.max(9, 0.21 * cam.cell))
  }

  /** Brackets on the drop cell, the verdict on its corner and the cracked star if the drop breaks the Dare. */
  function dropVerdict(
    ctx: Ctx,
    cam: Camera,
    ghost: Extract<Ghost, { kind: 'bonus' }>,
    width: number,
    height: number,
  ): void {
    const ok = ghost.check.ok
    const drop = gridToScreen(cam, ghost.check.x, ghost.check.y)
    const r = Math.max(8, 0.19 * cam.cell)
    brackets(ctx, cam, ghost.check.x - 0.5, ghost.check.y - 0.5, ok ? PALETTE.teal : PALETTE.danger)
    verdictBadge(ctx, drop.x + 0.36 * cam.cell, drop.y - 0.36 * cam.cell, r, ok)
    if (breaksDare(ghost)) {
      const star = dareSpot(spot, drop.x - 0.5 * cam.cell, drop.y - 0.5 * cam.cell, cam.cell, width, height)
      dareBadge(ctx, star.x, star.y, star.r)
    }
  }

  function bubble(ctx: Ctx, view: ViewState, ghost: Ghost, width: number, height: number): void {
    const cam = view.camera
    const ok = ghostOk(ghost)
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
    // The finger covers the cell, so the bubble wears the star too.
    if (breaksDare(ghost)) dareBadge(ctx, c.x - r * 0.72, c.y - r * 0.72, Math.max(9, r * 0.34))
  }

  return {
    drawUnder(ctx, world, view, selectedCoverage, selectedBlocked = []) {
      const cam = view.camera
      const ghost = view.ghost
      const selected = view.selectedPlant >= 0 ? plantById(world, view.selectedPlant) : null
      drawCoverage(ctx, cam, world, selectedCoverage, false, selected !== null && selected.wilt > 0)
      drawBlockedBand(ctx, cam, world, selectedBlocked)
      if (view.upgradePreview) {
        drawUpgradePreview(ctx, cam, world, addedCells(added, selectedCoverage, view.upgradePreview))
      }
      if (!ghost) return
      if (view.touch) {
        const ok = ghostOk(ghost)
        ctx.save()
        crosshair(ctx, cam, ghost.x, ghost.y, ok ? PALETTE.teal : PALETTE.danger)
        ctx.restore()
      }
      if (ghost.kind === 'plant') {
        drawCoverage(ctx, cam, world, ghost.coverage, !ghostOk(ghost))
        // A grow stands on a wall that is already there: its band is the plant's own once grown.
        drawBlockedBand(ctx, cam, world, blockedOfGhost(world, ghost))
      }
    },

    drawOver(ctx, world, view, width, height, dpr, snipGhost = false) {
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
      // What this placement would cost the sighted plants, crossed out before the tap.
      if (ghost && ghost.kind === 'plant') drawBlinds(ctx, cam, world, ghost.blinds)
      if (ghost) {
        if (ghost.kind === 'plant') {
          ghostPlant(ctx, cam, ghost, view.time, dpr, width, height)
          if (snipGhost) {
            enterCell(ctx, cam, ghost.x + 0.5, ghost.y + 0.5)
            drawSnipMark(ctx, 1 / cam.cell, false)
            ctx.restore()
          }
        } else {
          // Drawn by the effect its world defines for the bonus, never by the bonus's name.
          const kind = world.defs.bonuses[ghost.bonus].effect.kind
          if (kind === 'cloud') ghostSpray(ctx, cam, ghost, view.time, still)
          else if (kind === 'burn') ghostFire(ctx, cam, ghost, width, height)
          else if (kind === 'mud') ghostMud(ctx, cam, ghost, width, height)
          else if (kind === 'haste') ghostTea(ctx, world, cam, ghost, view.time, still, width, height)
          else ghostStrike(ctx, cam, ghost, view.time, still)
        }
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

/**
 * The ring round the insect a strike would take, or the boss the HUD names (ViewState.markedInsect):
 * screen point (x, y), the insect's drawn half-span `r` in pixels. Four ink-edged arcs with gaps, turning
 * slowly, so it is told from the solid selection ring and from a health bar without colour.
 */
export function drawMarkRing(
  ctx: Ctx,
  cam: Camera,
  x: number,
  y: number,
  r: number,
  time: number,
  still: boolean,
): void {
  const radius = Math.max(r + 0.12 * cam.cell, 0.36 * cam.cell)
  const turn = still ? 0 : time * 1.2
  ctx.save()
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = turn + (i * TAU) / 4
    ctx.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius)
    ctx.arc(x, y, radius, a, a + TAU / 4 - 0.5)
  }
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(4.5, cam.cell * 0.12)
  ctx.stroke()
  ctx.strokeStyle = PALETTE.cream
  ctx.lineWidth = Math.max(2.5, cam.cell * 0.065)
  ctx.stroke()
  ctx.restore()
}
