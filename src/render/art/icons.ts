/**
 * Sprites as small canvases for the DOM HUD (plant cards, wave previews, the bonus tray, the dew
 * counter). They are still pictures of the same draw functions, so the HUD can never drift from the field.
 *
 * The one place outside the dev pages where the renderer reads src/data: the menu has no world, so its
 * insect portrait takes the shipping body size. Every caller that has a world passes the size from it
 * (the tray is told it with each wave), and src/render/isolation.test.ts holds the renderer to that.
 */
import { INSECTS } from '../../data/insects.ts'
import type { BonusId, InsectId, PlantId } from '../../sim/types.ts'
import { drawApple } from './apple.ts'
import { drawInsect } from './insects.ts'
import { drawPlant } from './plants.ts'
import { drawBonusIcon, drawDew } from './props.ts'
import type { Ctx } from './shared.ts'

/**
 * Draws one icon. The context is set up like a cell on the field: the origin is the centre of the icon
 * and 1 unit is its full width. `px` is one CSS pixel in those units, for line widths.
 */
export type IconDraw = (ctx: Ctx, px: number) => void

/** A square canvas `sizeCssPx` wide on the page, with a backing store sized for the device pixel ratio. */
export function iconCanvas(sizeCssPx: number, draw: IconDraw): HTMLCanvasElement {
  const ratio = Math.max(1, globalThis.devicePixelRatio || 1)
  const canvas = document.createElement('canvas')
  const side = Math.max(1, Math.round(sizeCssPx * ratio))
  canvas.width = side
  canvas.height = side
  canvas.style.width = `${sizeCssPx}px`
  canvas.style.height = `${sizeCssPx}px`
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(side, 0, 0, side, side / 2, side / 2)
    draw(ctx, 1 / sizeCssPx)
  }
  return canvas
}

/** Draws at `k` times size about the centre, keeping `px` honest so outlines stay the same weight. */
function scaled(k: number, dy: number, draw: IconDraw): IconDraw {
  return (ctx, px) => {
    ctx.save()
    ctx.translate(0, dy)
    ctx.scale(k, k)
    draw(ctx, px / k)
    ctx.restore()
  }
}

export function plantIcon(kind: PlantId, size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.94, 0, (ctx, px) =>
      drawPlant(ctx, kind, { px, t: 0, attack: 0, attackAngle: 0, reach: 0, rooting: 0, pop: 1 }),
    ),
  )
}

/**
 * Insects are drawn to fill the icon whatever their size on the field, heading up and to the right.
 * `body` is the body length in cells (InsectDef.size of the world shown); it sets how heavy the lines
 * are drawn, which is visible at chip size. Left out, it is the shipping roster's: for the menu only.
 */
export function insectIcon(kind: InsectId, size: number, body = INSECTS[kind].size): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.62 / body, 0, (ctx, px) => {
      ctx.rotate(-0.4)
      drawInsect(ctx, kind, body, {
        px,
        t: 0,
        walked: 0.07,
        hp: 1,
        slowed: false,
        burning: false,
        sprayed: false,
      })
    }),
  )
}

export function bonusIcon(bonus: BonusId, size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.92, 0.02, (ctx, px) => drawBonusIcon(ctx, bonus, px, 0)),
  )
}

export function dewIcon(size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(1.05, 0.02, (ctx, px) => drawDew(ctx, px)),
  )
}

export function appleIcon(size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.88, 0.06, (ctx, px) =>
      drawApple(ctx, { px, t: 0, bitesLeft: 1, maxBites: 1, lookX: 0, lookY: 0, fear: 0, flinch: 0 }),
    ),
  )
}
