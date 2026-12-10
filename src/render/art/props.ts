/**
 * Things on and around the bed that are not plants, insects or the apple: rocks, flagstones, the burrow
 * the insects come out of, the two bonuses, the dew drop that is the currency, the star of a goal, the
 * bud pips that count a plant's tier and the leaf bits an upgrade throws.
 */
import type { BonusId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import {
  TAU,
  buildScallop,
  circle,
  detailW,
  fill,
  fillInk,
  flamePath,
  hash01,
  lineW,
  oval,
  popScale,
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
// Paving: flagstones laid flush with the straw. Ground an insect walks on and nothing is planted in, so
// it is flat where a rock is a lump: no shadow, no ink outline round a stone, joints instead of edges.
// One cell is two courses of stones in a staggered bond; the seed moves the joints and turns every
// other cell's courses upright, so a run of paving does not line up into stripes. The stones stop half
// a joint short of the cell on every side: neighbouring cells meet in a joint, and cells stay countable.

/** The joint between two stones in cells; never under a pixel, or the bond is lost on a small phone. */
function jointW(px: number): number {
  return Math.max(0.055, 1.1 * px)
}

export function drawPaving(ctx: Ctx, px: number, seed: number): void {
  const joint = jointW(px)
  const half = joint / 2
  const lo = -0.5 + half
  const hi = 0.5 - half
  ctx.save()
  // Every other cell lays its courses upright.
  if (hash01(seed, 60) < 0.5) ctx.rotate(Math.PI / 2)
  ctx.fillStyle = PALETTE.pavingDark
  ctx.fillRect(-0.5, -0.5, 1, 1)
  // Where the two courses meet, and where each course is cut.
  const course = (hash01(seed, 61) - 0.5) * 0.2
  const cutA = -0.16 + (hash01(seed, 62) - 0.5) * 0.16
  const cutB = 0.16 + (hash01(seed, 63) - 0.5) * 0.16
  const light = hash01(seed, 64) < 0.5 ? 0 : 1
  const r = Math.min(0.05, joint)
  const stone = (x0: number, y0: number, x1: number, y1: number, k: number): void => {
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, r)
    fill(ctx, (k + light) % 2 === 0 ? PALETTE.pavingLight : PALETTE.paving)
  }
  stone(lo, lo, cutA - half, course - half, 0)
  stone(cutA + half, lo, hi, course - half, 1)
  stone(lo, course + half, cutB - half, hi, 1)
  stone(cutB + half, course + half, hi, hi, 0)
  // One worn chip in a corner of a stone: the single detail, in the joint's own shade.
  const chipX = hash01(seed, 65) < 0.5 ? lo + 0.11 : hi - 0.11
  ctx.beginPath()
  ctx.moveTo(chipX - 0.05, hi - 0.1)
  ctx.lineTo(chipX + 0.04, hi - 0.15)
  stroke(ctx, PALETTE.pavingDark, Math.max(0.03, px))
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

/** The outline of a drop of dew, for the drop itself and for the icons that show dew. */
export function dewPath(ctx: Ctx): void {
  ctx.beginPath()
  ctx.moveTo(0, -0.42)
  ctx.bezierCurveTo(0.08, -0.22, 0.29, -0.06, 0.29, 0.12)
  ctx.arc(0, 0.12, 0.29, 0, Math.PI)
  ctx.bezierCurveTo(-0.29, -0.06, -0.08, -0.22, 0, -0.42)
  ctx.closePath()
}

export function drawDew(ctx: Ctx, px: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  dewPath(ctx)
  fillInk(ctx, PALETTE.dew, lineW(px))
  // The one highlight.
  ctx.beginPath()
  ctx.arc(0, 0.12, 0.18, Math.PI * 0.95, Math.PI * 1.35)
  stroke(ctx, PALETTE.dewLight, 0.065)
  ctx.restore()
}

// ---------------------------------------------------------------------------------------------------
// The star: a goal of a level. Three states that differ by shape, because a star is read at 16 px on
// straw and on paper, where gold and the ground are nearly the same grey:
//   filled   one solid piece with the ink outline
//   empty    a stencil: only the ten corners are drawn, with a gap in the middle of every edge;
//            pale inside
//   cracked  snapped in two along a jagged line, the smaller piece hanging open: the Dare is broken

const STAR_OUTER = 0.46
const STAR_INNER = 0.21
/** The points reach further up than down; this drop centres the star in its cell. */
const STAR_DROP = 0.04
/** One edge of the star, outer corner to inner corner (the law of cosines over 36 degrees). */
const STAR_EDGE = Math.sqrt(
  STAR_OUTER * STAR_OUTER + STAR_INNER * STAR_INNER - 2 * STAR_OUTER * STAR_INNER * Math.cos(TAU / 10),
)
/** How much of every edge the stencil of an empty star leaves out, in the middle of the edge. */
const STENCIL_GAP = 0.3

/** The ten corners as [x, y], from the top point clockwise; even corners are the points. */
const STAR: readonly (readonly [number, number])[] = Array.from({ length: 10 }, (_, k) => {
  const a = -TAU / 4 + (k * TAU) / 10
  const r = k % 2 === 0 ? STAR_OUTER : STAR_INNER
  return [Math.cos(a) * r, Math.sin(a) * r + STAR_DROP] as const
})

type Point = readonly [number, number]

/**
 * The crack runs from the notch right of the top point to the bottom notch, with two kinks, listed
 * from the top down. The left piece keeps three points of the star and the right piece two.
 */
const CRACK: readonly Point[] = (() => {
  const [ax, ay] = STAR[1]!
  const [bx, by] = STAR[5]!
  const len = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay))
  const nx = -(by - ay) / len
  const ny = (bx - ax) / len
  const kink = (along: number, side: number): Point => [
    ax + (bx - ax) * along + nx * side,
    ay + (by - ay) * along + ny * side,
  ]
  return [STAR[1]!, kink(0.36, -0.075), kink(0.7, 0.06), STAR[5]!]
})()
/** The rim of each piece, clockwise, from the bottom of the crack round to its top. */
const LEFT_RIM: readonly Point[] = [STAR[6]!, STAR[7]!, STAR[8]!, STAR[9]!, STAR[0]!]
const RIGHT_RIM: readonly Point[] = [STAR[2]!, STAR[3]!, STAR[4]!]
/** How far the right piece swings open about the bottom of the crack, in radians. */
const CRACK_SWING = 0.24
/**
 * A broken star has lost its gold: the dull straw holds its own on paper and on a dark button alike,
 * where the pale of an empty star would leave two thin outlines.
 */
const TARNISHED = PALETTE.strawDark

/** The air between the outlines of the two pieces at the foot of the crack: never under a pixel. */
function crackAir(px: number): number {
  return Math.max(0.045, 1.2 * px)
}

/**
 * The two pieces before they are fitted to the cell. Each stands back from the crack by `inset`, so
 * its outline lies inside the line it broke along; the right piece then moves off by `air` and swings
 * away about the foot of the crack.
 */
function crackedPieces(inset: number, air: number): { left: Point[]; right: Point[] } {
  const [hx, hy] = [STAR[5]![0] + inset + air, STAR[5]![1]]
  const cos = Math.cos(CRACK_SWING)
  const sin = Math.sin(CRACK_SWING)
  const swing = ([x, y]: Point): Point => [
    hx + (x - hx) * cos - (y - hy) * sin,
    hy + (x - hx) * sin + (y - hy) * cos,
  ]
  const left = [...LEFT_RIM, ...CRACK.map(([x, y]): Point => [x - inset, y])]
  const right = [
    ...RIGHT_RIM.map(([x, y]): Point => [x + air, y]),
    ...CRACK.map(([x, y]): Point => [x + inset + air, y]).reverse(),
  ].map(swing)
  return { left, right }
}

/** How far a cracked star must shrink for both pieces to fit in `room`, and the centre of the two. */
function crackedFit(pieces: { left: Point[]; right: Point[] }, room: number): [number, number, number] {
  let [x0, y0, x1, y1] = [0, 0, 0, 0]
  for (const [x, y] of [...pieces.left, ...pieces.right]) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return [Math.min(1, room / (x1 - x0), room / (y1 - y0)), (x0 + x1) / 2, (y0 + y1) / 2]
}

/**
 * The two pieces of a cracked star as they are drawn, and the width of their outline. The opening
 * does not shrink with the mark, so at 16 px it is a large part of it: the pieces are scaled down
 * until the whole fits its cell again, outline and all, and nothing is cut off at the edge.
 */
export function crackedStar(px: number): { left: Point[]; right: Point[]; line: number } {
  const line = lineW(px)
  const air = crackAir(px)
  // The outline's own half width and a hair of air on each side.
  const room = 1 - line - 0.02
  // Scaling the pieces down closes the crack by as much, so it is cut that much wider first.
  const [rough] = crackedFit(crackedPieces(line / 2, air), room)
  const pieces = crackedPieces(line / 2 / rough, air / rough)
  const [k, cx, cy] = crackedFit(pieces, room)
  const fit = ([x, y]: Point): Point => [(x - cx) * k, (y - cy) * k]
  return { left: pieces.left.map(fit), right: pieces.right.map(fit), line }
}

function polygon(ctx: Ctx, points: readonly Point[]): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
  ctx.closePath()
}

export function drawStar(ctx: Ctx, px: number, state: 'empty' | 'filled' | 'cracked'): void {
  const w = lineW(px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'butt'
  if (state === 'filled') {
    polygon(ctx, STAR)
    fill(ctx, PALETTE.star)
    // The single highlight: the lit facet of the top point.
    polygon(ctx, [STAR[0]!, STAR[9]!, [0, STAR_DROP]])
    fill(ctx, PALETTE.flameHot)
    polygon(ctx, STAR)
    stroke(ctx, PALETTE.ink, w)
  } else if (state === 'empty') {
    // Pale inside, so it reads as a star on a mid-tone ground too; on paper only the stencil shows.
    // The HUD sets it on paper and card only: on a dark button its soft stencil is lost in grey. Its
    // dashes are centred on the corners: every point and every notch is drawn and every edge is open.
    polygon(ctx, STAR)
    fill(ctx, PALETTE.starEmpty)
    ctx.setLineDash([STAR_EDGE * (1 - STENCIL_GAP), STAR_EDGE * STENCIL_GAP])
    ctx.lineDashOffset = (STAR_EDGE * (1 - STENCIL_GAP)) / 2
    stroke(ctx, PALETTE.inkSoft, w)
  } else {
    const { left, right, line } = crackedStar(px)
    polygon(ctx, left)
    fillInk(ctx, TARNISHED, line)
    polygon(ctx, right)
    fillInk(ctx, TARNISHED, line)
  }
  ctx.restore()
}

// ---------------------------------------------------------------------------------------------------
// Tier pips: the buds at a plant's base that count its tier, none for tier 1, one for tier 2, two for
// tier 3. They are the guaranteed readout of a tier (the sprite's own change is flavour), so they are a
// mark with a floor: a pip is never under MARK_FLOOR_PX CSS pixels across, however small the cell.

/** No mark that carries a rule is drawn smaller than this many CSS pixels. */
export const MARK_FLOOR_PX = 5

const PIP_RADIUS = 0.075

/** How many pips a tier wears. */
export function tierPips(tier: number): number {
  return tier >= 3 ? 2 : tier >= 2 ? 1 : 0
}

/** The radius of a pip's fill in cells: its natural size, or the floor when the cell is small. */
export function pipRadius(px: number): number {
  return Math.max(PIP_RADIUS, (MARK_FLOOR_PX / 2) * px)
}

/**
 * The pips of `tier`, at the base of the cell the context stands in. They sit beside the body, inside
 * the cell, and do not scale with it: the caller draws them outside the plant's own pop and rooting
 * scale. `pop` (0 -> 1) is the newest pip popping in, like a placement; left out, it has settled.
 */
export function drawTierPips(ctx: Ctx, tier: number, px: number, pop = 1): void {
  const pips = tierPips(tier)
  if (pips === 0) return
  const r = pipRadius(px)
  const y = pipY(px)
  ctx.save()
  ctx.lineJoin = 'round'
  for (let i = 0; i < pips; i++) {
    // The newest pip is the last one: it comes in with the pop of a placement.
    const k = i === pips - 1 ? popScale(pop) : 1
    circle(ctx, pipX(pips, i, px), y, r * k)
    fillInk(ctx, PALETTE.sprout, lineW(px))
  }
  ctx.restore()
}

/** Where pip `i` of `pips` sits across the cell, from its centre: one in the middle, two side by side. */
export function pipX(pips: number, i: number, px: number): number {
  if (pips < 2) return 0
  // Half the way between two centres: a radius, half an outline, and a sliver of daylight.
  const half = pipRadius(px) + lineW(px) / 2 + Math.max(0.012, 0.5 * px)
  return (i * 2 - (pips - 1)) * half
}

/** How far below the cell's centre the pips sit: their outline's outer edge stops just inside the cell. */
export function pipY(px: number): number {
  return 0.49 - pipRadius(px) - lineW(px) / 2
}

// ---------------------------------------------------------------------------------------------------
// A leaf bit: what an upgrade throws off. A small pointed leaf with its midrib, turned by `spin`.

const LEAF_BIT_LENGTH = 0.11
const LEAF_BIT_HALF = 0.05

export function drawLeafBit(ctx: Ctx, px: number, spin: number): void {
  // Never a speck: a bit keeps the floor of a mark along its length.
  const len = Math.max(LEAF_BIT_LENGTH, (MARK_FLOOR_PX / 2) * px)
  const half = (len * LEAF_BIT_HALF) / LEAF_BIT_LENGTH
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.rotate(spin)
  ctx.beginPath()
  ctx.moveTo(-len, 0)
  ctx.quadraticCurveTo(0, -half * 2, len, 0)
  ctx.quadraticCurveTo(0, half * 2, -len, 0)
  ctx.closePath()
  fillInk(ctx, PALETTE.leafLight, detailW(px))
  ctx.beginPath()
  ctx.moveTo(-len * 0.55, 0)
  ctx.lineTo(len * 0.55, 0)
  stroke(ctx, PALETTE.leafDark, Math.max(0.018, 0.8 * px))
  ctx.restore()
}
