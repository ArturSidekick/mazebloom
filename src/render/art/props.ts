/**
 * Things on and around the bed that are not plants, insects or the apple: rocks, the burrow the
 * insects come out of, the two bonuses, and the dew drop that is the currency.
 */
import type { BonusId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import {
  TAU,
  buildScallop,
  detailW,
  fill,
  fillInk,
  flamePath,
  hash01,
  lineW,
  oval,
  roundRect,
  stroke,
  traceScallop,
  type Ctx,
} from './shared.ts'

// ---------------------------------------------------------------------------------------------------
// Rock: a rounded boulder whose outline, facet and pebble all follow from the seed.

const ROCK_CORNERS = 7

/** Traces the boulder, scaled by `k` about (ox, oy), as a smooth curve through the corner midpoints. */
function rockPath(ctx: Ctx, seed: number, k: number, ox: number, oy: number): void {
  const spin = hash01(seed, 99) * TAU
  let prevX = 0
  let prevY = 0
  let firstX = 0
  let firstY = 0
  ctx.beginPath()
  for (let i = 0; i <= ROCK_CORNERS + 1; i++) {
    const j = i % ROCK_CORNERS
    const a = spin + ((j + 0.5 * hash01(seed, j)) / ROCK_CORNERS) * TAU
    const r = (0.36 + 0.11 * hash01(seed, j + 20)) * k
    const x = ox + Math.cos(a) * r
    const y = oy + Math.sin(a) * r * 0.92
    if (i === 1) {
      firstX = (prevX + x) / 2
      firstY = (prevY + y) / 2
      ctx.moveTo(firstX, firstY)
    } else if (i > 1) {
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2)
    }
    prevX = x
    prevY = y
  }
  ctx.closePath()
}

export function drawRock(ctx: Ctx, px: number, seed: number): void {
  const w = lineW(px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  rockPath(ctx, seed, 1, 0, 0.01)
  fillInk(ctx, PALETTE.rock, w)
  // The lit top face: the single highlight.
  rockPath(ctx, seed, 0.56, -0.07, -0.08)
  fill(ctx, PALETTE.rockLight)
  // A crack, and a pebble that has rolled off one corner.
  const a = hash01(seed, 50) * TAU
  ctx.beginPath()
  ctx.moveTo(0.1 + Math.cos(a) * 0.05, 0.12 + Math.sin(a) * 0.05)
  ctx.lineTo(0.2, 0.2)
  ctx.lineTo(0.2 + Math.cos(a) * 0.08, 0.28)
  stroke(ctx, PALETTE.rockDark, detailW(px))
  const side = hash01(seed, 51) < 0.5 ? -1 : 1
  oval(ctx, side * 0.33, 0.35, 0.1, 0.08)
  fill(ctx, PALETTE.rock)
  stroke(ctx, PALETTE.ink, detailW(px) * 1.2)
  ctx.restore()
}

// ---------------------------------------------------------------------------------------------------
// Burrow: a dark hole in a ring of turned soil, with crumbs thrown out around it.

const BURROW_MOUND = buildScallop(9, 0.37, 0.52, 2, 0.3)
/** Crumbs as [x, y, radius]. */
const BURROW_CRUMBS = [
  -0.4, -0.3, 0.05, 0.36, -0.36, 0.04, 0.44, 0.18, 0.05, -0.2, 0.43, 0.04, -0.46, 0.14, 0.035, 0.14, 0.45,
  0.045,
]

export function drawBurrow(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  traceScallop(ctx, BURROW_MOUND)
  fillInk(ctx, PALETTE.wood, w)
  // Highlight on the lit side of the mound.
  ctx.beginPath()
  ctx.arc(0, 0, 0.335, Math.PI * 1.05, Math.PI * 1.45)
  stroke(ctx, PALETTE.woodLight, 0.05)

  oval(ctx, 0, 0.01, 0.26, 0.24)
  fillInk(ctx, PALETTE.burrow, w)
  // The dark goes down and to the right, and stirs a little: something is coming.
  const stir = 0.012 * Math.sin(t * 1.6)
  oval(ctx, 0.03, 0.045, 0.18 + stir, 0.16 + stir)
  fill(ctx, PALETTE.ink)

  ctx.beginPath()
  for (let i = 0; i < BURROW_CRUMBS.length; i += 3) {
    const x = BURROW_CRUMBS[i]!
    const y = BURROW_CRUMBS[i + 1]!
    const r = BURROW_CRUMBS[i + 2]!
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, TAU)
  }
  fillInk(ctx, PALETTE.woodDark, detailW(px))
  ctx.restore()
}

// ---------------------------------------------------------------------------------------------------
// Bonuses.

export function drawBonusIcon(ctx: Ctx, bonus: BonusId, px: number, t: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (bonus === 'spray') sprayCan(ctx, px, t)
  else match(ctx, px, t)
  ctx.restore()
}

/** A teal spray can, tipped back a little, with a puff leaving the nozzle. */
function sprayCan(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  const thin = detailW(px)
  const puff = 0.5 + 0.5 * Math.sin(t * 3)

  // The puff, in three clouds that swell away from the nozzle.
  ctx.beginPath()
  ctx.arc(-0.12, -0.33, 0.07 + 0.01 * puff, 0, TAU)
  ctx.moveTo(-0.15, -0.36)
  ctx.arc(-0.26, -0.36, 0.11 + 0.015 * puff, 0, TAU)
  ctx.moveTo(-0.2, -0.2)
  ctx.arc(-0.32, -0.2, 0.09 + 0.02 * puff, 0, TAU)
  fillInk(ctx, PALETTE.spray, w)
  ctx.beginPath()
  ctx.arc(-0.12, -0.33, 0.07 + 0.01 * puff - w / 2, 0, TAU)
  ctx.moveTo(-0.15, -0.36)
  ctx.arc(-0.26, -0.36, 0.11 + 0.015 * puff - w / 2, 0, TAU)
  ctx.moveTo(-0.2, -0.2)
  ctx.arc(-0.32, -0.2, 0.09 + 0.02 * puff - w / 2, 0, TAU)
  fill(ctx, PALETTE.spray)

  ctx.translate(0.1, 0.05)
  ctx.rotate(0.14)
  // Nozzle, collar, can.
  roundRect(ctx, -0.07, -0.44, 0.14, 0.14, 0.03)
  fillInk(ctx, PALETTE.cream, w)
  roundRect(ctx, -0.12, -0.33, 0.24, 0.12, 0.04)
  fillInk(ctx, PALETTE.creamDark, w)
  roundRect(ctx, -0.19, -0.24, 0.38, 0.64, 0.07)
  fillInk(ctx, PALETTE.teal, w)
  // Highlight down the lit side.
  ctx.beginPath()
  ctx.moveTo(-0.115, -0.14)
  ctx.lineTo(-0.115, 0.3)
  stroke(ctx, PALETTE.tealLight, 0.045)
  // A paper label with a leaf on it.
  roundRect(ctx, -0.06, -0.08, 0.2, 0.3, 0.03)
  fill(ctx, PALETTE.cream)
  stroke(ctx, PALETTE.ink, thin)
  ctx.beginPath()
  ctx.moveTo(0.04, 0.16)
  ctx.quadraticCurveTo(-0.04, 0.06, 0.04, -0.02)
  ctx.quadraticCurveTo(0.12, 0.06, 0.04, 0.16)
  fill(ctx, PALETTE.teal)
}

/** A struck wooden match. The flame is cream and yellow: fire is never red here. */
function match(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  const flick = Math.sin(t * 11)
  const sway = Math.sin(t * 4.3)

  ctx.beginPath()
  ctx.moveTo(-0.3, 0.4)
  ctx.lineTo(0.05, 0.02)
  stroke(ctx, PALETTE.ink, 0.09 + 2 * w)
  stroke(ctx, PALETTE.woodLight, 0.09)

  flamePath(ctx, 0.08, -0.02, 0.12, -0.993, 0.46 + 0.03 * flick, 0.15, 0.035 * sway)
  fillInk(ctx, PALETTE.flame, w)
  flamePath(ctx, 0.08, 0.0, 0.12, -0.993, 0.24 + 0.02 * flick, 0.08, 0.02 * sway)
  fill(ctx, PALETTE.flameHot)

  // The burnt head sits inside the flame.
  ctx.beginPath()
  ctx.ellipse(0.06, 0.01, 0.07, 0.055, -0.83, 0, TAU)
  fillInk(ctx, PALETTE.woodDark, detailW(px))
}

// ---------------------------------------------------------------------------------------------------
// Dew: the currency.

export function drawDew(ctx: Ctx, px: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, -0.42)
  ctx.bezierCurveTo(0.08, -0.22, 0.29, -0.06, 0.29, 0.12)
  ctx.arc(0, 0.12, 0.29, 0, Math.PI)
  ctx.bezierCurveTo(-0.29, -0.06, -0.08, -0.22, 0, -0.42)
  ctx.closePath()
  fillInk(ctx, PALETTE.dew, lineW(px))
  // The one highlight.
  ctx.beginPath()
  ctx.arc(0, 0.12, 0.18, Math.PI * 0.95, Math.PI * 1.35)
  stroke(ctx, PALETTE.dewLight, 0.065)
  ctx.restore()
}
