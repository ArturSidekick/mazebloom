/**
 * What the plants of the full game throw, and the marks that say what it will do: the Scatterpod's pod in
 * the air with its shadow, the ring on the ground where it will burst (with a seed pip for every bug it
 * can catch), and the burr, on the plant's own sprite, in flight, on a bug's back and dropped as a husk.
 *
 * A burr on a bug carries a rule, the wear it has left, so it is a mark with a floor (MARK_FLOOR_PX) and
 * it counts its wear in hooks, one lost at a time: a count, never a tint. The landing ring's pips are a
 * count too, and keep the same floor.
 */
import { PALETTE } from '../palette.ts'
import { podShape } from './plants.ts'
import { MARK_FLOOR_PX } from './props.ts'
import { TAU, circle, clamp01, detailW, fill, fillInk, lineW, oval, stroke, type Ctx } from './shared.ts'

/** The pod in the air is this wide across its ridges, in cells. */
const POD_RADIUS = 0.15

/** A Scatterpod's pod in flight, tumbling by `spin` (radians). */
export function drawPod(ctx: Ctx, px: number, spin: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.rotate(spin)
  podShape(ctx, Math.max(POD_RADIUS, 3 * px), lineW(px), detailW(px))
  ctx.restore()
}

/**
 * A soft shadow on the ground under something in the air, `size` cells across. The higher the thing,
 * the smaller the caller makes it.
 */
export function drawShadow(ctx: Ctx, px: number, size: number): void {
  const r = Math.max(size / 2, 2 * px)
  ctx.save()
  ctx.globalAlpha = 0.28
  oval(ctx, 0, 0, r, r * 0.62)
  fill(ctx, PALETTE.ink)
  ctx.restore()
}

/** The landing ring is cut into this many arcs, which close into a whole ring as the pod comes down. */
const LANDING_ARCS = 10

/** The radius of one seed pip of a landing ring, in cells: its natural size, or the floor. */
export function landingPipRadius(px: number): number {
  return Math.max(0.085, (MARK_FLOOR_PX / 2) * px)
}

/**
 * Where a shot will burst: a ring of `radius` cells round the impact point, in arcs that close as it lands
 * (`close` 0 -> 1), wearing `pips` seed pips evenly round it, one for each bug the burst can hit (none
 * when the burst has no cap). The ring is cream on ink, so it reads on straw, trail and paving alike;
 * nothing in it is red, because a burst is the player's own.
 */
export function drawLandingMark(ctx: Ctx, px: number, radius: number, close: number, pips: number): void {
  const k = clamp01(close)
  const r = Math.max(radius, 4 * px)
  const width = Math.max(0.05, 2 * px)
  const edge = Math.max(0.025, 1.2 * px)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // The arcs turn in as they close, so the ring is seen tightening on the spot.
  const turn = (1 - k) * 0.7
  const span = (TAU / LANDING_ARCS) * (0.3 + 0.7 * k)
  ctx.beginPath()
  for (let i = 0; i < LANDING_ARCS; i++) {
    const a = turn + (i / LANDING_ARCS) * TAU
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    ctx.arc(0, 0, r, a, a + span)
  }
  stroke(ctx, PALETTE.ink, width + 2 * edge)
  stroke(ctx, PALETTE.cream, width)
  // A faint wash inside: the ground the burst will cover.
  ctx.globalAlpha = 0.12 + 0.12 * k
  circle(ctx, 0, 0, r)
  fill(ctx, PALETTE.cream)
  ctx.globalAlpha = 1
  if (pips > 0) {
    const pr = landingPipRadius(px)
    ctx.beginPath()
    for (let i = 0; i < pips; i++) {
      // The first pip sits at twelve o'clock; the rest share the ring evenly.
      const a = -TAU / 4 + (i / pips) * TAU
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      ctx.moveTo(x + pr, y)
      ctx.ellipse(x, y, pr, pr * 0.78, a, 0, TAU)
    }
    fillInk(ctx, PALETTE.wood, Math.max(0.03, 1.5 * px))
  }
  ctx.restore()
}

/** A whole burr has this many hooks; it loses them one by one as it wears. */
export const BURR_HOOKS = 8

/** The ball of a burr on a bug, in cells: its natural size, or the floor of a mark. */
export function burrRadius(px: number): number {
  return Math.max(0.065, (MARK_FLOOR_PX / 2) * px)
}

/**
 * How many hooks a burr with `left` of its wear (1 -> 0) still has: all of them when whole, one when
 * nearly spent, and none only when it is gone (`left` 0, the husk that dropped off).
 */
export function burrHooksLeft(left: number): number {
  if (!(left > 0)) return 0
  return Math.max(1, Math.min(BURR_HOOKS, Math.ceil(left * BURR_HOOKS - 1e-9)))
}

/**
 * A burr: a brown seed ball with its hooks, `left` 1 -> 0 the share of its wear still to run (the hooks
 * that remain, counted from twelve o'clock clockwise). 0 is the bare husk. Drawn at the floor of a mark:
 * the caller passes the context in cells and the burr keeps its size however small the cell.
 */
export function drawBurr(ctx: Ctx, px: number, left: number): void {
  const r = burrRadius(px)
  const len = r * 0.75
  const hooks = burrHooksLeft(left)
  const thin = Math.max(0.022, 1.1 * px)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (hooks > 0) {
    ctx.beginPath()
    for (let i = 0; i < hooks; i++) {
      const a = -TAU / 4 + (i / BURR_HOOKS) * TAU
      const c = Math.cos(a)
      const s = Math.sin(a)
      const tipX = c * (r + len)
      const tipY = s * (r + len)
      ctx.moveTo(c * r * 0.7, s * r * 0.7)
      ctx.lineTo(tipX, tipY)
      ctx.lineTo(tipX - c * len * 0.4 - s * len * 0.45, tipY - s * len * 0.4 + c * len * 0.45)
    }
    stroke(ctx, PALETTE.ink, thin)
  }
  circle(ctx, 0, 0, r)
  fillInk(ctx, hooks > 0 ? PALETTE.burr : PALETTE.strawDark, thin)
  // A seam across the ball, so a husk on the ground still reads as a burr and not as a pebble.
  ctx.beginPath()
  ctx.moveTo(-r * 0.5, -r * 0.1)
  ctx.lineTo(r * 0.5, r * 0.1)
  stroke(ctx, PALETTE.ink, thin * 0.8)
  ctx.restore()
}
