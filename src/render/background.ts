/**
 * Everything that does not move: the lawn, the raised bed with its wooden frame, the straw with its
 * faint checker, rocks, ponds and paving. It is painted once into an offscreen canvas and repainted only when
 * the camera, the level or the canvas size changes. The pond's ripple is the one moving part and is
 * drawn live on top.
 */
import { TERRAIN_OPEN, TERRAIN_WALK } from '../sim/types.ts'
import type { World } from '../sim/types.ts'
import { drawPaving, drawRock } from './art/index.ts'
import { hash01 } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { cellCentreToScreen, fieldSize, gridToScreen } from './camera.ts'
import { TAU, enterCell, inkWidth, roundedRect, type Ctx } from './draw.ts'
import { PALETTE } from './palette.ts'
import { insetLoop, regionLoops } from './shapes.ts'

/** Width of the wooden frame in cells. */
export const FRAME = 0.22

export interface Background {
  /** Paints the still part of the frame at the context's origin (so a screen shake moves it too). */
  draw(ctx: Ctx, world: World, cam: Camera, width: number, height: number, dpr: number): void
  /** The pond's ripple; call after draw(). A constant `time` holds it still. */
  drawLive(ctx: Ctx, world: World, cam: Camera, time: number): void
  /** Forget the cache (a new level). */
  invalidate(): void
  /** How many times the cache has been painted; for tests. */
  paints(): number
}

/** The level's character for paving (LevelDef.terrain). */
const PAVING = '='

/**
 * Cells that are neither walkable nor open (rocks), cells that are open but not walkable (water), and
 * paving. Paving is read from the level's own map and not from the flags: a burrow and the apple are
 * walkable, open and not buildable too, and soil under them must stay straw.
 */
export function terrainCells(world: World): { rocks: number[]; water: number[]; paving: number[] } {
  const rocks: number[] = []
  const water: number[] = []
  const paving: number[] = []
  const map = world.level.terrain
  for (let c = 0; c < world.terrain.length; c++) {
    const x = c % world.cols
    if (map[(c - x) / world.cols]?.[x] === PAVING) {
      paving.push(c)
      continue
    }
    const t = world.terrain[c]!
    if (t & TERRAIN_WALK) continue
    if (t & TERRAIN_OPEN) water.push(c)
    else rocks.push(c)
  }
  return { rocks, water, paving }
}

/** Traces a closed loop of grid corners with rounded corners, through the camera. */
function loopPath(ctx: Ctx, cam: Camera, loop: readonly number[], radius: number): void {
  const n = loop.length / 2
  if (n < 3) return
  const last = gridToScreen(cam, loop[n * 2 - 2]!, loop[n * 2 - 1]!)
  const first = gridToScreen(cam, loop[0]!, loop[1]!)
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2)
  for (let i = 0; i < n; i++) {
    const a = gridToScreen(cam, loop[i * 2]!, loop[i * 2 + 1]!)
    const b = gridToScreen(cam, loop[((i + 1) % n) * 2]!, loop[((i + 1) % n) * 2 + 1]!)
    // Stop the arc at the middle of the next edge, so short edges still round cleanly.
    ctx.arcTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2, radius * cam.cell)
  }
  ctx.closePath()
}

function paintLawn(ctx: Ctx, width: number, height: number): void {
  ctx.fillStyle = PALETTE.lawn
  ctx.fillRect(0, 0, width, height)
  // Sparse tufts, two tones, so the lawn is a surface and not a flat colour. Kept faint: it is backdrop.
  const step = 46
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.6
  ctx.globalAlpha = 0.7
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass === 0 ? PALETTE.lawnDark : PALETTE.lawnLight
    ctx.beginPath()
    let i = 0
    for (let y = 0; y < height + step; y += step) {
      for (let x = 0; x < width + step; x += step) {
        i++
        if (hash01(11, i) < 0.5 !== (pass === 0)) continue
        const tx = x + (hash01(12, i) - 0.5) * step
        const ty = y + (hash01(13, i) - 0.5) * step
        const lean = (hash01(14, i) - 0.5) * 5
        ctx.moveTo(tx - 3, ty)
        ctx.lineTo(tx - 4 + lean, ty - 6)
        ctx.moveTo(tx + 1, ty)
        ctx.lineTo(tx + 1 + lean, ty - 8)
        ctx.moveTo(tx + 5, ty)
        ctx.lineTo(tx + 6 + lean, ty - 5)
      }
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function paintBed(ctx: Ctx, world: World, cam: Camera): void {
  const size = fieldSize(cam)
  const x0 = cam.originX
  const y0 = cam.originY
  const cell = cam.cell
  const ink = inkWidth(cam)
  const f = Math.max(6, FRAME * cell)

  // The bed throws a short shadow on the lawn: it is raised.
  ctx.globalAlpha = 0.3
  ctx.beginPath()
  roundedRect(ctx, x0 - f, y0 - f + 0.16 * cell, size.width + 2 * f, size.height + 2 * f, f * 0.6)
  ctx.fillStyle = PALETTE.ink
  ctx.fill()
  ctx.globalAlpha = 1

  // The frame: four planks, lit from the top left.
  ctx.beginPath()
  roundedRect(ctx, x0 - f, y0 - f, size.width + 2 * f, size.height + 2 * f, f * 0.45)
  ctx.fillStyle = PALETTE.wood
  ctx.fill()
  ctx.fillStyle = PALETTE.woodLight
  ctx.fillRect(x0 - f * 0.7, y0 - f * 0.78, size.width + f * 1.4, f * 0.3)
  ctx.fillRect(x0 - f * 0.78, y0 - f * 0.7, f * 0.3, size.height + f * 1.4)
  ctx.fillStyle = PALETTE.woodDark
  ctx.fillRect(x0 - f * 0.7, y0 + size.height + f * 0.5, size.width + f * 1.4, f * 0.26)
  ctx.fillRect(x0 + size.width + f * 0.5, y0 - f * 0.7, f * 0.26, size.height + f * 1.4)
  ctx.beginPath()
  roundedRect(ctx, x0 - f, y0 - f, size.width + 2 * f, size.height + 2 * f, f * 0.45)
  // Butt joints at the four corners.
  ctx.moveTo(x0 - f, y0)
  ctx.lineTo(x0, y0)
  ctx.moveTo(x0 + size.width, y0)
  ctx.lineTo(x0 + size.width + f, y0)
  ctx.moveTo(x0 - f, y0 + size.height)
  ctx.lineTo(x0, y0 + size.height)
  ctx.moveTo(x0 + size.width, y0 + size.height)
  ctx.lineTo(x0 + size.width + f, y0 + size.height)
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = ink
  ctx.lineJoin = 'round'
  ctx.stroke()

  // Straw, with every other cell a touch lighter so cells can be counted.
  ctx.fillStyle = PALETTE.straw
  ctx.fillRect(x0, y0, size.width, size.height)
  ctx.globalAlpha = 0.5
  ctx.fillStyle = PALETTE.strawLight
  for (let c = 0; c < world.cols * world.rows; c++) {
    const x = c % world.cols
    const y = (c - x) / world.cols
    if ((x + y) % 2 === 0) continue
    const p = gridToScreen(cam, x, y)
    ctx.fillRect(p.x, p.y, cell, cell)
  }
  // Loose stalks: three short strokes per cell.
  ctx.globalAlpha = 0.45
  ctx.strokeStyle = PALETTE.strawDark
  ctx.lineWidth = Math.max(1, cell * 0.025)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let c = 0; c < world.cols * world.rows; c++) {
    const x = c % world.cols
    const y = (c - x) / world.cols
    for (let k = 0; k < 3; k++) {
      const p = gridToScreen(cam, x + 0.12 + 0.76 * hash01(c, k * 4), y + 0.12 + 0.76 * hash01(c, k * 4 + 1))
      const a = hash01(c, k * 4 + 2) * Math.PI
      const len = (0.05 + 0.06 * hash01(c, k * 4 + 3)) * cell
      ctx.moveTo(p.x - Math.cos(a) * len, p.y - Math.sin(a) * len)
      ctx.lineTo(p.x + Math.cos(a) * len, p.y + Math.sin(a) * len)
    }
  }
  ctx.stroke()
  // The frame shades the soil along its lit sides.
  ctx.globalAlpha = 0.4
  ctx.fillStyle = PALETTE.strawDark
  ctx.fillRect(x0, y0, size.width, 0.09 * cell)
  ctx.fillRect(x0, y0, 0.09 * cell, size.height)
  ctx.globalAlpha = 1
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = ink
  ctx.strokeRect(x0, y0, size.width, size.height)
}

function paintPonds(ctx: Ctx, world: World, cam: Camera, water: readonly number[]): void {
  if (water.length === 0) return
  const loops = regionLoops(water, world.cols, world.rows)
  const ink = inkWidth(cam)
  for (const loop of loops) {
    // A damp bank, then the water inside it.
    ctx.beginPath()
    loopPath(ctx, cam, insetLoop(loop, 0.05), 0.34)
    ctx.fillStyle = PALETTE.strawDark
    ctx.fill()
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = ink
    ctx.stroke()
    ctx.beginPath()
    loopPath(ctx, cam, insetLoop(loop, 0.14), 0.27)
    ctx.fillStyle = PALETTE.water
    ctx.fill()
    ctx.lineWidth = Math.max(1, ink * 0.7)
    ctx.stroke()
    ctx.beginPath()
    loopPath(ctx, cam, insetLoop(loop, 0.3), 0.2)
    ctx.globalAlpha = 0.35
    ctx.fillStyle = PALETTE.waterDeep
    ctx.fill()
    ctx.globalAlpha = 1
  }
}

/**
 * Paving: flagstones laid flush in the bed. Walkable ground that nothing is planted in, so it is flat
 * (no shadow, where a rock has one) and its edge is a thin line, not the full ink of an obstacle.
 * Told from straw by its bond of stones, not by its grey.
 */
function paintPaving(ctx: Ctx, world: World, cam: Camera, paving: readonly number[]): void {
  if (paving.length === 0) return
  const cell = cam.cell
  const px = 1 / cell
  // The joints first, as one shape under every stone, so no straw shows between two cells.
  ctx.beginPath()
  for (const c of paving) {
    const x = c % world.cols
    const p = gridToScreen(cam, x, (c - x) / world.cols)
    ctx.rect(p.x, p.y, cell, cell)
  }
  ctx.fillStyle = PALETTE.pavingDark
  ctx.fill()
  for (const c of paving) {
    const x = c % world.cols
    enterCell(ctx, cam, x + 0.5, (c - x) / world.cols + 0.5)
    // The seed is the cell, so a flagstone never changes its joints.
    drawPaving(ctx, px, c * 17 + 3)
    ctx.restore()
  }
  // One line round each stretch of paving, where the stones meet the straw.
  ctx.beginPath()
  for (const loop of regionLoops(paving, world.cols, world.rows)) loopPath(ctx, cam, loop, 0.04)
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(1, inkWidth(cam) * 0.5)
  ctx.lineJoin = 'round'
  ctx.stroke()
}

function paintApplePatch(ctx: Ctx, world: World, cam: Camera): void {
  // A trodden ring where the apple sits, so its cell is marked even while the apple shivers.
  const p = cellCentreToScreen(cam, world.appleCell)
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.arc(p.x, p.y, 0.47 * cam.cell, 0, TAU)
  ctx.fillStyle = PALETTE.strawLight
  ctx.fill()
  ctx.globalAlpha = 0.5
  ctx.strokeStyle = PALETTE.strawDark
  ctx.lineWidth = Math.max(1, 0.04 * cam.cell)
  ctx.stroke()
  ctx.globalAlpha = 1
}

/** Paints the whole still picture. Exported for tests; the renderer goes through createBackground. */
export function paintBackground(ctx: Ctx, world: World, cam: Camera, width: number, height: number): void {
  const { rocks, water, paving } = terrainCells(world)
  ctx.save()
  paintLawn(ctx, width, height)
  paintBed(ctx, world, cam)
  // The apple's trodden ring is straw; under paving it would show through no joint, so paving goes over it.
  paintApplePatch(ctx, world, cam)
  paintPaving(ctx, world, cam, paving)
  paintPonds(ctx, world, cam, water)
  const px = 1 / cam.cell
  for (const c of rocks) {
    const x = c % world.cols
    const y = (c - x) / world.cols
    // A soft contact shadow, then the boulder; the seed is the cell, so a rock never changes shape.
    enterCell(ctx, cam, x + 0.5, y + 0.5)
    ctx.globalAlpha = 0.22
    ctx.beginPath()
    ctx.ellipse(0.03, 0.1, 0.46, 0.4, 0, 0, TAU)
    ctx.fillStyle = PALETTE.ink
    ctx.fill()
    ctx.globalAlpha = 1
    drawRock(ctx, px, c * 31 + 7)
    ctx.restore()
  }
  ctx.restore()
}

/**
 * `makeCanvas` supplies the offscreen canvas (the renderer asks the game canvas's own document, which
 * keeps this file free of globals). Without one the background is simply painted every frame.
 */
export function createBackground(makeCanvas: () => HTMLCanvasElement | null): Background {
  let cache: HTMLCanvasElement | null = null
  let cacheCtx: Ctx | null = null
  let tried = false
  // What the cache was painted for. Compared field by field: the shell may hand in a new camera object
  // every frame, and the same object with new numbers after a resize.
  let level: unknown = null
  let cell = 0
  let originX = 0
  let originY = 0
  let cols = 0
  let rows = 0
  let transposed = false
  let paintedWidth = 0
  let paintedHeight = 0
  let paintedDpr = 0
  let painted = 0
  let water: number[] = []
  let waterLevel: unknown = null

  return {
    draw(ctx, world, cam, width, height, dpr) {
      if (!tried) {
        tried = true
        cache = makeCanvas()
        cacheCtx = cache ? cache.getContext('2d') : null
      }
      if (!cache || !cacheCtx) {
        paintBackground(ctx, world, cam, width, height)
        painted++
        return
      }
      const stale =
        level !== world.level ||
        cell !== cam.cell ||
        originX !== cam.originX ||
        originY !== cam.originY ||
        cols !== cam.cols ||
        rows !== cam.rows ||
        transposed !== cam.transposed ||
        paintedWidth !== width ||
        paintedHeight !== height ||
        paintedDpr !== dpr
      if (stale) {
        level = world.level
        cell = cam.cell
        originX = cam.originX
        originY = cam.originY
        cols = cam.cols
        rows = cam.rows
        transposed = cam.transposed
        paintedWidth = width
        paintedHeight = height
        paintedDpr = dpr
        // Whole device pixels, so the cache lands on the canvas without resampling.
        cache.width = Math.max(1, Math.round(width * dpr))
        cache.height = Math.max(1, Math.round(height * dpr))
        cacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
        paintBackground(cacheCtx, world, cam, width, height)
        painted++
      }
      ctx.drawImage(cache, 0, 0, width, height)
    },

    drawLive(ctx, world, cam, time) {
      if (waterLevel !== world.level) {
        waterLevel = world.level
        water = terrainCells(world).water
      }
      if (water.length === 0) return
      // Two short wavelets per water cell that breathe and slide a little: a gentle ripple, no clipping.
      ctx.save()
      ctx.lineCap = 'round'
      ctx.strokeStyle = PALETTE.waterLight
      ctx.lineWidth = Math.max(1.2, 0.045 * cam.cell)
      for (let i = 0; i < water.length; i++) {
        const c = water[i]!
        const x = c % world.cols
        const y = (c - x) / world.cols
        for (let k = 0; k < 2; k++) {
          const phase = hash01(c, k) * TAU
          const wave = Math.sin(time * 0.9 + phase)
          const gx = x + 0.3 + 0.4 * hash01(c, k + 5) + 0.05 * wave
          const gy = y + 0.3 + 0.4 * hash01(c, k + 9)
          const p = gridToScreen(cam, gx, gy)
          const w = (0.09 + 0.03 * wave) * cam.cell
          ctx.globalAlpha = 0.45 + 0.35 * wave
          ctx.beginPath()
          ctx.moveTo(p.x - w, p.y)
          ctx.quadraticCurveTo(p.x - w / 2, p.y - w * 0.45, p.x, p.y)
          ctx.quadraticCurveTo(p.x + w / 2, p.y + w * 0.45, p.x + w, p.y)
          ctx.stroke()
        }
      }
      ctx.restore()
    },

    invalidate() {
      level = null
      waterLevel = null
    },

    paints: () => painted,
  }
}
