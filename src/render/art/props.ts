/**
 * Things on and around the bed that are not plants, insects or the apple: rocks, flagstones, the burrow
 * the insects come out of, the bonuses, the dew drop that is the currency, the star of a goal, the
 * bud pips that count a plant's tier and the leaf bits an upgrade throws. And the marks of slice 2: mud,
 * the dry leaf and timer ring of a wilted plant, the droplets of a hasted one, the scissors beside a
 * plant a Leafcutter will cut, the rails of a straight a beetle will charge, and the Bird Whistle's bird.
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
  switch (bonus) {
    case 'spray':
      sprayCan(ctx, px, t)
      break
    case 'fire':
      match(ctx, px, t)
      break
    case 'can':
      wateringCan(ctx, px, t)
      break
    case 'tea':
      teaJug(ctx, px, t)
      break
    case 'whistle':
      whistle(ctx, px, t)
      break
    default: {
      // Every bonus has its own picture: a new one must be drawn, never shown as another.
      const unknown: never = bonus
      throw new Error(`no icon for bonus ${String(unknown)}`)
    }
  }
  ctx.restore()
}

/** A galvanised watering can tipped forward, a few drops falling from its rose. */
function wateringCan(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  const thin = detailW(px)
  const fall = (t * 1.6) % 1
  // The drops, under the rose, falling.
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const x = -0.36 + i * 0.09
    const y = 0.02 + ((fall + i * 0.33) % 1) * 0.3
    ctx.moveTo(x + 0.035, y)
    ctx.arc(x, y, 0.035, 0, TAU)
  }
  fillInk(ctx, PALETTE.dew, thin)
  ctx.rotate(-0.16)
  // The spout, out to the left, and its rose.
  ctx.beginPath()
  ctx.moveTo(-0.12, 0.08)
  ctx.lineTo(-0.36, -0.14)
  stroke(ctx, PALETTE.ink, 0.07 + 2 * w)
  stroke(ctx, PALETTE.rockLight, 0.07)
  oval(ctx, -0.38, -0.16, 0.06, 0.09)
  fillInk(ctx, PALETTE.rock, w)
  // The handle arching over the top and down the back.
  ctx.beginPath()
  ctx.moveTo(-0.04, -0.14)
  ctx.quadraticCurveTo(0.12, -0.42, 0.32, -0.12)
  stroke(ctx, PALETTE.ink, 0.06 + 2 * w)
  stroke(ctx, PALETTE.rockLight, 0.06)
  // The body: a drum, lit down one side.
  roundRect(ctx, -0.14, -0.14, 0.46, 0.44, 0.07)
  fillInk(ctx, PALETTE.rockLight, w)
  ctx.beginPath()
  ctx.moveTo(-0.05, -0.06)
  ctx.lineTo(-0.05, 0.22)
  stroke(ctx, PALETTE.cream, 0.04)
  // A band of water showing at the top.
  ctx.beginPath()
  ctx.moveTo(-0.08, -0.08)
  ctx.lineTo(0.26, -0.08)
  stroke(ctx, PALETTE.water, thin * 1.6)
}

/** A jug of compost tea: a cream jug with a brown pour from its lip and a leaf on its side. */
function teaJug(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  const thin = detailW(px)
  const flow = 0.5 + 0.5 * Math.sin(t * 4)
  // The pour, from the lip down to the left.
  ctx.beginPath()
  ctx.moveTo(-0.2, -0.22)
  ctx.quadraticCurveTo(-0.36, -0.2, -0.38, 0.1 + 0.04 * flow)
  stroke(ctx, PALETTE.ink, 0.06 + 2 * w)
  stroke(ctx, PALETTE.wood, 0.06)
  circle(ctx, -0.38, 0.2 + 0.04 * flow, 0.05)
  fillInk(ctx, PALETTE.wood, thin)
  ctx.rotate(-0.28)
  // The handle on the right, then the jug and its lip.
  ctx.beginPath()
  ctx.arc(0.24, 0.02, 0.13, -1.2, 1.2)
  stroke(ctx, PALETTE.ink, 0.06 + 2 * w)
  stroke(ctx, PALETTE.creamDark, 0.06)
  ctx.beginPath()
  ctx.moveTo(-0.2, -0.28)
  ctx.lineTo(0.18, -0.28)
  ctx.quadraticCurveTo(0.28, 0.08, 0.2, 0.36)
  ctx.lineTo(-0.16, 0.36)
  ctx.quadraticCurveTo(-0.26, 0.06, -0.2, -0.28)
  ctx.closePath()
  fillInk(ctx, PALETTE.cream, w)
  // The tea showing at the brim.
  oval(ctx, -0.01, -0.28, 0.19, 0.05)
  fillInk(ctx, PALETTE.wood, thin)
  // The leaf on its side.
  ctx.beginPath()
  ctx.moveTo(-0.08, 0.22)
  ctx.quadraticCurveTo(-0.12, 0.0, 0.06, -0.06)
  ctx.quadraticCurveTo(0.1, 0.16, -0.08, 0.22)
  ctx.closePath()
  fillInk(ctx, PALETTE.leafLight, thin)
}

/**
 * A wooden whistle, the call going out of it in two arcs: a round chamber with a flat mouthpiece and the
 * square notch of its window on top (so it is never taken for a lens on a handle), a teal bead on its cord.
 */
function whistle(ctx: Ctx, px: number, t: number): void {
  const w = lineW(px)
  const thin = detailW(px)
  const beat = 0.5 + 0.5 * Math.sin(t * 6)
  ctx.beginPath()
  for (let i = 0; i < 2; i++) {
    const r = 0.12 + i * 0.1 + 0.02 * beat
    ctx.moveTo(-0.3 + Math.cos(-2.5) * r, -0.12 + Math.sin(-2.5) * r)
    ctx.arc(-0.3, -0.12, r, -2.5, -1.2)
  }
  stroke(ctx, PALETTE.ink, Math.max(0.04, 1.6 * px))
  ctx.rotate(-0.2)
  // The chamber and the mouthpiece, one outline.
  ctx.beginPath()
  ctx.moveTo(-0.06, -0.1)
  ctx.lineTo(0.44, -0.1)
  ctx.lineTo(0.44, 0.06)
  ctx.lineTo(0.12, 0.06)
  ctx.arc(-0.06, 0.12, 0.2, -0.3, Math.PI * 1.5, false)
  ctx.closePath()
  fillInk(ctx, PALETTE.woodLight, w)
  // The window: a square notch on top where the mouthpiece meets the chamber.
  roundRect(ctx, 0.0, -0.1, 0.12, 0.08, 0.01)
  fillInk(ctx, PALETTE.ink, thin)
  // A grain line along the mouthpiece, then the cord and its teal bead.
  ctx.beginPath()
  ctx.moveTo(0.16, -0.02)
  ctx.lineTo(0.4, -0.02)
  stroke(ctx, PALETTE.wood, Math.max(0.025, thin))
  ctx.beginPath()
  ctx.moveTo(-0.2, 0.28)
  ctx.quadraticCurveTo(-0.26, 0.4, -0.16, 0.42)
  stroke(ctx, PALETTE.ink, Math.max(0.025, thin))
  circle(ctx, -0.14, 0.42, 0.06)
  fillInk(ctx, PALETTE.teal, thin)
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

// ---------------------------------------------------------------------------------------------------
// The marks of slice 2. Each one that carries a rule (the wilt leaf, the haste droplets, the scissors)
// keeps the floor of a mark, MARK_FLOOR_PX: it sits beside the plant and does not shrink with the cell.

/**
 * A cell of mud: a wet dark patch with a darker rim and two rings spreading on it. `t` drives the
 * rings (hold it still for reduced motion); `fade` 1 -> 0 over the mud's last second.
 */
export function drawMud(ctx: Ctx, px: number, t: number, fade: number): void {
  const k = Math.max(0, Math.min(1, fade))
  if (k <= 0) return
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.globalAlpha = 0.85 * k
  roundRect(ctx, -0.48, -0.48, 0.96, 0.96, 0.18)
  fill(ctx, PALETTE.mud)
  stroke(ctx, PALETTE.mudDark, Math.max(0.05, 1.6 * px))
  // Two ripples spreading out from two points of the patch and fading as they go.
  ctx.beginPath()
  for (let i = 0; i < 2; i++) {
    const g = (t * 0.45 + i * 0.5) % 1
    const x = i === 0 ? -0.16 : 0.18
    const y = i === 0 ? -0.12 : 0.16
    const r = 0.06 + 0.16 * g
    ctx.moveTo(x + r, y)
    ctx.ellipse(x, y, r, r * 0.7, 0, 0, TAU)
  }
  ctx.globalAlpha = 0.6 * k
  stroke(ctx, PALETTE.strawLight, Math.max(0.025, 1.1 * px))
  ctx.restore()
}

/** The length of the dry leaf of a wilted plant, in cells: its natural size, or the floor. */
export function wiltLeafLength(px: number): number {
  return Math.max(0.17, (MARK_FLOOR_PX + 1) * px)
}

/**
 * The mark of a wilted plant: a curled dry leaf at the top right of its cell and, with `ring`, the
 * timer ring that empties clockwise from twelve o'clock as the wilt runs out (`left` 1 -> 0). The ring
 * is the plant's one ring: drawPlant leaves it out while the plant is rooting, whose ring wins.
 */
export function drawWiltMark(ctx: Ctx, px: number, left: number, ring = true): void {
  const k = Math.max(0, Math.min(1, left))
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const w = lineW(px)
  if (ring && k > 0) {
    ctx.globalAlpha = 0.3
    circle(ctx, 0, 0, WILT_RING)
    stroke(ctx, PALETTE.ink, w)
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.arc(0, 0, WILT_RING, -Math.PI / 2 + TAU * (1 - k), -Math.PI / 2 + TAU)
    stroke(ctx, PALETTE.ink, w * 2.4)
    stroke(ctx, PALETTE.wilt, w)
  }
  // The dry leaf: a short leaf whose tip curls back on itself.
  const len = wiltLeafLength(px)
  ctx.translate(0.27, -0.3)
  ctx.rotate(-0.5)
  ctx.beginPath()
  ctx.moveTo(-len / 2, 0)
  ctx.quadraticCurveTo(0, -len * 0.42, len / 2, -len * 0.08)
  ctx.arc(len / 2 - len * 0.14, -len * 0.08, len * 0.14, 0, Math.PI * 1.3)
  ctx.quadraticCurveTo(0, len * 0.3, -len / 2, 0)
  ctx.closePath()
  fillInk(ctx, PALETTE.wilt, detailW(px))
  ctx.restore()
}

/** The radius of the wilt's timer ring: the rooting ring's, so the one ring a plant wears sits in one place. */
const WILT_RING = 0.4

/**
 * The preview that a wilt would be cured (a Compost Tea ghost over a wilted plant): a small up-tick
 * beside the dry leaf, the droop lifting. Teal, like every preview of a bonus; a shape, not a tint.
 */
export function drawCureTick(ctx: Ctx, px: number): void {
  const s = Math.max(0.13, MARK_FLOOR_PX * px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.translate(0.42, -0.1)
  ctx.beginPath()
  ctx.moveTo(0, s * 0.8)
  ctx.lineTo(0, -s * 0.6)
  ctx.moveTo(-s * 0.55, -s * 0.05)
  ctx.lineTo(0, -s * 0.7)
  ctx.lineTo(s * 0.55, -s * 0.05)
  stroke(ctx, PALETTE.ink, Math.max(0.09, 3.6 * px))
  stroke(ctx, PALETTE.tealLight, Math.max(0.045, 1.8 * px))
  ctx.restore()
}

/** How many droplets a haste with `share` of its time left shows: three, then two, then one. */
export function hasteDrops(share: number): number {
  if (!(share > 0)) return 0
  return Math.max(1, Math.min(3, Math.ceil(share * 3 - 1e-9)))
}

/**
 * The droplets of a hasted plant, `share` of its haste left (1 -> 0), on the left flank of its cell:
 * three, then two, then one, a count and never a tint. With `still` (reduced motion, a pause) they stand
 * in a column; otherwise each rises from the base and fades, and the count still thins as it runs down.
 */
export function drawHasteDrops(ctx: Ctx, px: number, share: number, t: number, still: boolean): void {
  const n = hasteDrops(share)
  if (n === 0) return
  const h = Math.max(0.13, MARK_FLOOR_PX * px)
  const k = h / 0.84
  ctx.save()
  ctx.lineJoin = 'round'
  for (let i = 0; i < n; i++) {
    const rise = still ? 0 : (t * 0.9 + i / 3) % 1
    const x = -0.4
    const y = still ? 0.32 - i * h * 1.15 : 0.34 - rise * 0.62
    ctx.save()
    ctx.globalAlpha = still ? 1 : rise < 0.7 ? 1 : (1 - rise) / 0.3
    ctx.translate(x, y)
    ctx.scale(k, k)
    dewPath(ctx)
    fillInk(ctx, PALETTE.dew, lineW(px / k))
    ctx.restore()
  }
  ctx.restore()
}

/** Where the snip mark sits in its plant's cell (origin the cell centre, cell units) and how big it is. */
export interface SnipMarkFrame {
  /** The pivot of the scissors. */
  x: number
  y: number
  /** Turn of the drawing: its blades, which open towards -y, point away from the plant (down-right). */
  angle: number
  /** One unit of drawScissors in cell units: never below the mark's floor on screen. */
  scale: number
}

export function snipMarkFrame(px: number): SnipMarkFrame {
  const scale = Math.max(0.34, (MARK_FLOOR_PX + 8) * px)
  // The finger rings rest on the plant's rim on the diagonal and the blades run out past its corner, so
  // the blades lie on the ground (or the next cell) and never on the plant or its rooting ring.
  const along = 0.3 + 0.3 * scale * Math.SQRT1_2
  return { x: along, y: along, angle: (3 * Math.PI) / 4, scale }
}

/**
 * The scissors beside a plant a Leafcutter will cut: a small pair, open, at the bottom right of its
 * cell, the blades pointing out of the cell. `struck` crosses them out: the ghost of an attacker would
 * take the mark from this plant.
 */
export function drawSnipMark(ctx: Ctx, px: number, struck: boolean): void {
  const f = snipMarkFrame(px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.translate(f.x, f.y)
  ctx.rotate(f.angle)
  ctx.scale(f.scale, f.scale)
  drawScissors(ctx, lineW(px) / f.scale, struck, 1.2 * (px / f.scale))
  ctx.restore()
}

/**
 * A pair of open scissors one unit tall, centred on the origin: two ink blades crossing at the pivot and
 * opening towards -y, each edged in cream so it reads on straw, on a dark plant and on the cream rooting
 * ring alike, and the two finger rings, cream edged in ink. `w` is the outline width in those units and
 * `edge` the least cream rim. The snip mark on the field and the HUD's badge of a snipper are this drawing.
 */
export function drawScissors(ctx: Ctx, w: number, struck = false, edge = 0): void {
  const rim = Math.max(0.05, edge)
  const blade = 0.12
  ctx.beginPath()
  for (const side of [-1, 1]) {
    // Each blade runs from the shank of the ring on the other side, through the pivot, out to its tip.
    ctx.moveTo(-side * 0.15, 0.2)
    ctx.lineTo(0, 0.03)
    ctx.lineTo(side * 0.17, -0.47)
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  stroke(ctx, PALETTE.cream, blade + 2 * rim)
  stroke(ctx, PALETTE.ink, blade)
  // The finger rings, one round and one long (as on a real pair), so the two never read as a pair of eyes.
  ctx.beginPath()
  ctx.moveTo(-0.1, 0.32)
  ctx.arc(-0.2, 0.32, 0.1, 0, TAU)
  ctx.moveTo(0.3, 0.33)
  ctx.ellipse(0.19, 0.33, 0.11, 0.15, -0.5, 0, TAU)
  stroke(ctx, PALETTE.ink, 0.08 + 2 * w)
  stroke(ctx, PALETTE.cream, 0.08)
  circle(ctx, 0, 0.03, 0.035)
  fill(ctx, PALETTE.cream)
  if (struck) {
    // Struck across both blades, square to the pair and within its own width: a slash through the
    // scissors, not a bar beside them.
    ctx.beginPath()
    ctx.moveTo(-0.36, -0.06)
    ctx.lineTo(0.36, -0.26)
    stroke(ctx, PALETTE.ink, 0.11 + 2 * w)
    stroke(ctx, PALETTE.cream, 0.11)
  }
}

/**
 * The rails of a straight a dasher will charge: a solid bar along both edges, from the near edge of the
 * first cell (the origin is that cell's centre) along +x for `cells` cells, each ending in a small
 * arrowhead at the far end. The caller turns it to the straight's direction. Not chevrons: the trail
 * itself is chevrons, and a rail must not be taken for it.
 */
export function drawDashRail(ctx: Ctx, px: number, cells: number): void {
  const n = Math.max(1, cells)
  const bar = Math.max(0.07, 3 * px)
  const edge = Math.max(0.03, 1.2 * px)
  const y = 0.44 - bar / 2
  const x0 = -0.42
  const x1 = n - 0.5 - 0.16
  const head = Math.max(0.14, 6 * px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'butt'
  ctx.beginPath()
  for (const side of [-1, 1]) {
    ctx.moveTo(x0, side * y)
    ctx.lineTo(x1, side * y)
  }
  stroke(ctx, PALETTE.ink, bar + 2 * edge)
  stroke(ctx, PALETTE.cream, bar)
  ctx.beginPath()
  for (const side of [-1, 1]) {
    ctx.moveTo(x1 + head, side * y)
    ctx.lineTo(x1 - head * 0.2, side * y - head * 0.55)
    ctx.lineTo(x1 - head * 0.2, side * y + head * 0.55)
    ctx.closePath()
  }
  fillInk(ctx, PALETTE.cream, edge)
  ctx.restore()
}

/**
 * The Bird Whistle's blackbird, seen from above and facing +x, at `swoop` 0 -> 1 of its pass: wings
 * spread as it comes in, swept back at the strike (0.5), spread again as it leaves. An ink silhouette
 * with one teal bar on each wing; no eye (only the apple has eyes) and no red breast (red is danger).
 * About a cell and a half from wing tip to wing tip.
 */
export function drawBird(ctx: Ctx, px: number, swoop: number): void {
  const k = Math.max(0, Math.min(1, swoop))
  const fold = 1 - Math.abs(k - 0.5) * 2
  const span = 0.72 - 0.34 * fold
  const sweep = 0.1 + 0.3 * fold
  const w = lineW(px)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // Wings: each a long curved blade from the shoulder out and back.
  ctx.beginPath()
  for (const side of [-1, 1]) {
    ctx.moveTo(0.1, side * 0.06)
    ctx.quadraticCurveTo(0.06, side * span * 0.6, -sweep, side * span)
    ctx.quadraticCurveTo(-0.08, side * span * 0.45, -0.16, side * 0.06)
    ctx.closePath()
  }
  // The tail fan and the body with its head and beak.
  ctx.moveTo(-0.24, 0)
  ctx.lineTo(-0.5, -0.12)
  ctx.lineTo(-0.5, 0.12)
  ctx.closePath()
  ctx.moveTo(0.22, 0)
  ctx.ellipse(-0.04, 0, 0.26, 0.11, 0, 0, TAU)
  ctx.moveTo(0.3, 0)
  ctx.arc(0.22, 0, 0.08, 0, TAU)
  ctx.moveTo(0.29, -0.03)
  ctx.lineTo(0.4, 0)
  ctx.lineTo(0.29, 0.03)
  ctx.closePath()
  fill(ctx, PALETTE.ink)
  stroke(ctx, PALETTE.ink, w)
  // The one accent: a teal bar across each wing.
  ctx.beginPath()
  for (const side of [-1, 1]) {
    ctx.moveTo(0.02, side * span * 0.42)
    ctx.lineTo(-sweep * 0.6 - 0.02, side * span * 0.7)
  }
  stroke(ctx, PALETTE.teal, Math.max(0.04, 1.8 * px))
  ctx.restore()
}
