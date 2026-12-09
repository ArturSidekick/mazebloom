/**
 * Idle walls from a strip of ready-made frames. A maze is mostly Bramblets, a Bramblet is half a dozen
 * curved paths, and a settled one only sways: so its sway is painted once per cell size into a strip of
 * frames, and each wall is then a single image copy. Attackers, and walls that are popping or rooting,
 * are still drawn live.
 */
import { drawPlant } from './art/index.ts'
import type { Ctx } from './draw.ts'
import { newPlantPose } from './pose.ts'

export const WALL_FRAMES = 16

/**
 * One full sway of the Bramblet's crown (it turns with sin(1.1 t) in art/plants.ts). If that rate
 * changes, change this with it, or the loop will show a small jump where it wraps.
 */
export const WALL_LOOP_SECONDS = (2 * Math.PI) / 1.1

/** Each frame is a square this many cells wide: the thorn tips reach 0.62 cells from the centre. */
const SPRITE_CELLS = 1.34

/** Which frame of the strip shows at time `t`. */
export function wallFrame(t: number): number {
  const phase = (((t % WALL_LOOP_SECONDS) + WALL_LOOP_SECONDS) % WALL_LOOP_SECONDS) / WALL_LOOP_SECONDS
  return Math.min(WALL_FRAMES - 1, Math.floor(phase * WALL_FRAMES))
}

export interface WallSprites {
  /**
   * Draws a settled Bramblet centred on screen point (cx, cy) as it looks at time `t`. Returns false
   * when no offscreen canvas could be made; the caller then draws the plant itself.
   */
  draw(ctx: Ctx, cx: number, cy: number, cell: number, dpr: number, t: number): boolean
  /** How many times the strip has been painted; for tests. */
  builds(): number
}

export function createWallSprites(makeCanvas: () => HTMLCanvasElement | null): WallSprites {
  const pose = newPlantPose()
  let sheet: HTMLCanvasElement | null = null
  let sheetCtx: Ctx | null = null
  let tried = false
  let builtCell = 0
  let builtDpr = 0
  let side = 0
  let builds = 0

  return {
    draw(ctx, cx, cy, cell, dpr, t) {
      if (!tried) {
        tried = true
        sheet = makeCanvas()
        sheetCtx = sheet ? sheet.getContext('2d') : null
      }
      if (!sheet || !sheetCtx) return false
      if (builtCell !== cell || builtDpr !== dpr) {
        builtCell = cell
        builtDpr = dpr
        side = Math.max(1, Math.ceil(SPRITE_CELLS * cell * dpr))
        sheet.width = side * WALL_FRAMES
        sheet.height = side
        pose.px = 1 / cell
        for (let f = 0; f < WALL_FRAMES; f++) {
          pose.t = ((f + 0.5) / WALL_FRAMES) * WALL_LOOP_SECONDS
          sheetCtx.setTransform(cell * dpr, 0, 0, cell * dpr, f * side + side / 2, side / 2)
          drawPlant(sheetCtx, 'bramblet', pose)
        }
        builds++
      }
      // Snapped to whole device pixels: an image copied one to one stays as crisp as a drawn one.
      const x = Math.round(cx * dpr - side / 2) / dpr
      const y = Math.round(cy * dpr - side / 2) / dpr
      ctx.drawImage(sheet, wallFrame(t) * side, 0, side, side, x, y, side / dpr, side / dpr)
      return true
    },
    builds: () => builds,
  }
}
