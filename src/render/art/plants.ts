/**
 * The four plants. Faceless, radially symmetric, and each silhouette hints at the shape it covers:
 * Bramblet is a square clump (a wall), Lancegrass is a plus (rows and columns), Coilvine is a spiral
 * (the ring around it), Gumweed is a disc in a halo (an aura).
 *
 * A tier changes the sprite itself (PlantPose.tier): sturdier at tier 2, one more part at tier 3, each
 * a change of shape and never a tint. That is the flavour; the count a player reads is the bud pips at
 * the plant's base (drawTierPips in props.ts), which the caller draws on top.
 *
 *   Lancegrass  thicker blades         then longer blades (it reaches further)
 *   Coilvine    a thicker coil         then a second coil end (it lashes two bugs)
 *   Gumweed     a larger sap bead      then a wider halo with droplets at its flanks (the sap spreads wider)
 *   Bramblet    one tier
 */
import type { PlantId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import type { PlantPose } from './types.ts'
import {
  TAU,
  buildScallop,
  circle,
  clamp01,
  detailW,
  easeOut,
  fill,
  fillInk,
  lerp,
  plantW,
  popScale,
  smoothstep,
  stroke,
  traceScallop,
  type Ctx,
} from './shared.ts'

/** A plant that is still rooting is drawn this small, inside its timer ring. */
const ROOTING_SCALE = 0.6
const TIMER_RADIUS = 0.4

export function drawPlant(ctx: Ctx, kind: PlantId, pose: PlantPose): void {
  const rooting = clamp01(pose.rooting)
  // Grows from the rooting size to full over the last stretch, so nothing jumps when the timer ends.
  const scale = popScale(pose.pop) * lerp(1, ROOTING_SCALE, smoothstep(0, 0.12, rooting))
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (rooting > 0) rootTimer(ctx, pose.px, rooting)
  ctx.scale(scale, scale)
  const tier = tierOf(pose)
  if (kind === 'bramblet') bramblet(ctx, pose, scale)
  else if (kind === 'lancegrass') lancegrass(ctx, pose, scale, tier)
  else if (kind === 'coilvine') coilvine(ctx, pose, scale, tier)
  else gumweed(ctx, pose, scale, tier)
  ctx.restore()
}

/** The tier a pose is drawn at: 1, 2 or 3, whatever number it was handed. */
function tierOf(pose: PlantPose): 1 | 2 | 3 {
  return pose.tier >= 3 ? 3 : pose.tier >= 2 ? 2 : 1
}

/** A ring that empties clockwise from twelve o'clock as the plant takes root. */
function rootTimer(ctx: Ctx, px: number, rooting: number): void {
  const w = plantW(px, 1)
  ctx.globalAlpha = 0.3
  circle(ctx, 0, 0, TIMER_RADIUS)
  stroke(ctx, PALETTE.ink, w)
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(0, 0, TIMER_RADIUS, -Math.PI / 2 + TAU * (1 - rooting), -Math.PI / 2 + TAU)
  stroke(ctx, PALETTE.ink, w * 2.4)
  stroke(ctx, PALETTE.sprout, w)
}

// ---------------------------------------------------------------------------------------------------
// Bramblet: a squarish hedge clump with thorns at the corners.

const BRAMBLE_EDGE = buildScallop(12, 0.375, 0.5, 4)
const BRAMBLE_TOP = buildScallop(8, 0.2, 0.3, 3, TAU / 16)

function bramblet(ctx: Ctx, pose: PlantPose, scale: number): void {
  const w = plantW(pose.px, scale)
  const breathe = 1 + 0.012 * Math.sin(pose.t * 1.7)
  ctx.scale(breathe, breathe)

  // Thorns first, so the clump hides their roots.
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    ctx.moveTo(c * 0.4 - s * 0.12, s * 0.4 + c * 0.12)
    ctx.lineTo(c * 0.61, s * 0.61)
    ctx.lineTo(c * 0.4 + s * 0.12, s * 0.4 - c * 0.12)
  }
  fill(ctx, PALETTE.cream)
  // At outline weight a thorn this narrow would be solid ink, so it gets the detail line.
  stroke(ctx, PALETTE.ink, detailW(pose.px, scale * breathe))

  traceScallop(ctx, BRAMBLE_EDGE)
  fillInk(ctx, PALETTE.leaf, w)

  // The lit crown of the clump: the single highlight.
  ctx.rotate(0.05 * Math.sin(pose.t * 1.1))
  ctx.translate(-0.025, -0.03)
  traceScallop(ctx, BRAMBLE_TOP)
  fill(ctx, PALETTE.leafLight)

  // Small thorn ticks in the foliage, one per side, so it still says "prickly" at 32 px.
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    ctx.moveTo(c * 0.3 - s * 0.045, s * 0.3 + c * 0.045)
    ctx.lineTo(c * 0.39, s * 0.39)
    ctx.lineTo(c * 0.3 + s * 0.045, s * 0.3 - c * 0.045)
    ctx.closePath()
  }
  fill(ctx, PALETTE.cream)
}

// ---------------------------------------------------------------------------------------------------
// Lancegrass: four blades in a plus. The blade facing the target thrusts out and snaps back.

const BLADE_REST = 0.44
const BLADE_HALF = 0.12
/** Tier 2 and up: the blades are this much broader. Tier 3: they are this much longer. */
const BLADE_HALF_STURDY = 0.165
const BLADE_REST_LONG = 0.53
/** The blade overshoots the reported reach a little so it visibly runs the last bug through. */
const LANCE_OVERSHOOT = 0.15
/** Shares of the attack: the blade is out by the first, and starts home at the second. */
const LANCE_OUT = 0.07
const LANCE_HOLD = 0.36

/**
 * Adds a lance-shaped leaf along +x from the crown to the current path. `bend` swings the tip sideways.
 * A path keeps the points it was given, so the caller can rotate between blades and fill them all at once.
 */
function blade(ctx: Ctx, len: number, half: number, bend: number): void {
  const mid = Math.min(len * 0.4, 0.3)
  ctx.moveTo(0.04, 0)
  ctx.quadraticCurveTo(mid, -half * 2 + bend * 0.4, len, bend)
  ctx.quadraticCurveTo(mid, half * 2 + bend * 0.4, 0.04, 0)
  ctx.closePath()
}

/**
 * Blade length through one attack. The hit lands (spark, number, health bar) on the very frame the
 * attack starts, so the blade is out on that frame too: nearly its whole reach on the first, all of it
 * on the second. It holds long enough to be seen at 60 frames a second, then eases home, drawing in a
 * little short of rest before it settles. A wind-up before the thrust would show the bug hurt a tenth
 * of a second before anything touched it. Rest length at 0 and at 1.
 */
export function lanceLength(attack: number, rest: number, reach: number): number {
  if (attack <= 0 || attack >= 1) return rest
  const far = Math.max(rest, reach)
  if (attack < LANCE_OUT) return lerp(rest, far, easeOut(attack / LANCE_OUT))
  if (attack < LANCE_HOLD) return far
  const k = (attack - LANCE_HOLD) / (1 - LANCE_HOLD)
  const recoil = 0.16 * rest * Math.sin(clamp01((k - 0.5) / 0.5) * Math.PI)
  return lerp(far, rest, smoothstep(0, 0.7, k)) - recoil
}

function lancegrass(ctx: Ctx, pose: PlantPose, scale: number, tier: number): void {
  const rest = tier >= 3 ? BLADE_REST_LONG : BLADE_REST
  const half = tier >= 2 ? BLADE_HALF_STURDY : BLADE_HALF
  const w = plantW(pose.px, scale)
  const thin = detailW(pose.px, scale)
  const attack = clamp01(pose.attack)
  const striking = attack > 0 && attack < 1
  const sway = 0.03 * Math.sin(pose.t * 1.9)
  const quarter = Math.PI / 2
  const strikeIndex = striking ? ((Math.round(pose.attackAngle / quarter) % 4) + 4) % 4 : -1

  // Short diagonal leaves fill out the crown so it reads as a plant, not a cross.
  ctx.rotate(Math.PI / 4)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    blade(ctx, tier >= 3 ? 0.32 : 0.27, tier >= 2 ? 0.115 : 0.095, -sway)
    ctx.rotate(quarter)
  }
  fillInk(ctx, PALETTE.leaf, w)
  ctx.rotate(-Math.PI / 4)

  // The four blades, then their midribs, each as one path.
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    if (i !== strikeIndex) blade(ctx, rest, half, sway)
    ctx.rotate(quarter)
  }
  fillInk(ctx, PALETTE.leafLight, w)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    if (i !== strikeIndex) {
      ctx.moveTo(0.14, sway * 0.15)
      ctx.lineTo(rest * 0.74, sway * 0.7)
    }
    ctx.rotate(quarter)
  }
  stroke(ctx, PALETTE.leafDark, thin)

  if (striking) {
    // Reach is in cells, so undo the plant's own scale for the thrusting blade.
    const reach = pose.reach > 0 ? (pose.reach + LANCE_OVERSHOOT) / scale : 0
    const len = lanceLength(attack, rest, reach)
    const flash = attack < LANCE_HOLD + 0.1
    ctx.save()
    ctx.rotate(pose.attackAngle)
    ctx.beginPath()
    blade(ctx, len, half * (flash ? 0.9 : 1), 0)
    fillInk(ctx, flash ? PALETTE.sprout : PALETTE.leafLight, w)
    ctx.beginPath()
    ctx.moveTo(0.14, 0)
    ctx.lineTo(len * 0.8, 0)
    stroke(ctx, PALETTE.leafDark, thin)
    ctx.restore()
  }

  // The crown squeezes as the blade leaves it.
  const squeeze = striking ? 1 - 0.18 * Math.sin(Math.min(1, attack / (LANCE_HOLD + 0.1)) * Math.PI) : 1
  circle(ctx, 0, 0, (tier >= 2 ? 0.105 : 0.09) * squeeze)
  fillInk(ctx, PALETTE.sprout, w)
}

// ---------------------------------------------------------------------------------------------------
// Coilvine: a vine wound twice round a bud, with eight leaf tips for the eight cells it reaches.

/** The coil is four half-turns on two alternating centres, so it costs four arcs. */
const COIL_STEP = 0.066
const COIL_START = 0.115
const COIL_TUBE = 0.085
/** Tier 2 and up: a thicker vine, and the whole coil a little larger with it. */
const COIL_TUBE_STURDY = 0.102
const COIL_END = COIL_START + COIL_STEP * 3
const LASH_RADIUS = 1.02
const LASH_SPAN = 2.3
const LASH_SAMPLES = 9
/** The share of the attack the spin takes; the rest is the wobble as it settles. */
const COIL_SPIN = 0.62
/** Drawn a little under its design size so the leaf tips stay clear of the cell edge. */
const COIL_SIZE = 0.9
const COIL_SIZE_STURDY = 0.96
/**
 * Tier 3 has two coil ends, and each lashes. At rest both stand a little way out of the coil with their
 * buds showing, so the second end is seen before the first blow.
 */
const COIL_ENDS_REST = 0.24

function coilPath(ctx: Ctx): void {
  ctx.beginPath()
  for (let k = 0; k < 4; k++) {
    const even = k % 2 === 0
    ctx.arc(
      even ? -COIL_STEP / 2 : COIL_STEP / 2,
      0,
      COIL_START + COIL_STEP * k,
      even ? 0 : Math.PI,
      even ? Math.PI : TAU,
    )
  }
}

/** Radius, in the coil's own units, of the lash centreline at `u` along it (0 = the coil, 1 = the tip). */
function lashRadius(u: number, out: number, s: number): number {
  return COIL_END + (LASH_RADIUS / s - COIL_END) * out * Math.sqrt(u)
}

/**
 * How far the Coilvine's tail is flung out through one attack, 0..1: most of the way on the first frame
 * (when the hit lands), out through the spin, drawn in again before the coil settles.
 */
export function lashOut(attack: number): number {
  if (attack <= 0 || attack >= COIL_SPIN) return 0
  const k = attack / COIL_SPIN
  return Math.min(smoothstep(0, 0.07, k), 1 - smoothstep(0.72, 1, k))
}

/**
 * One coil end flung `out` (0..1) round the ring from angle 0: a tapering ribbon with a bud at its tip.
 * The bud is bright only while it strikes: at rest a bright bud beside the base would be counted as a
 * tier pip.
 */
function coilEnd(ctx: Ctx, out: number, s: number, w: number, bud: string): void {
  const span = LASH_SPAN * out
  ctx.beginPath()
  for (let i = 0; i <= LASH_SAMPLES; i++) {
    const u = i / LASH_SAMPLES
    const r = lashRadius(u, out, s) + lerp(0.075, 0.03, u)
    const a = u * span
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  for (let i = LASH_SAMPLES; i >= 0; i--) {
    const u = i / LASH_SAMPLES
    const r = lashRadius(u, out, s) - lerp(0.075, 0.03, u)
    const a = u * span
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
  fillInk(ctx, PALETTE.leafLight, w)
  const tip = lashRadius(1, out, s)
  circle(ctx, Math.cos(span) * tip, Math.sin(span) * tip, 0.07)
  fillInk(ctx, bud, w)
}

function coilvine(ctx: Ctx, pose: PlantPose, scale: number, tier: number): void {
  const size = tier >= 2 ? COIL_SIZE_STURDY : COIL_SIZE
  const tube = tier >= 2 ? COIL_TUBE_STURDY : COIL_TUBE
  const attack = clamp01(pose.attack)
  const idle = 0.07 * Math.sin(pose.t * 1.3)
  const rest = 1 + 0.012 * Math.sin(pose.t * 1.7)

  // The hit lands on the frame the attack starts, so the tail is flung out on that frame: the coil
  // spins once anticlockwise, fast at first, with the tail out round the ring, then settles with a
  // wobble. A whole turn brings the coil back exactly where it started. (A wind-up before the lash
  // would show the bug hurt a tenth of a second before anything reached it.)
  let turn = idle
  let out = 0
  let squeeze = rest
  if (attack > 0 && attack < 1) {
    out = lashOut(attack)
    if (attack < COIL_SPIN) {
      const k = attack / COIL_SPIN
      turn = idle - TAU * (1 - (1 - k) * (1 - k))
      squeeze = lerp(0.92, 1.04, smoothstep(0, 0.25, k))
    } else {
      const k = (attack - COIL_SPIN) / (1 - COIL_SPIN)
      turn = idle - TAU + 0.25 * Math.sin(k * TAU) * (1 - k)
      squeeze = lerp(1.04, rest, k)
    }
  }

  ctx.rotate(turn)
  ctx.scale(squeeze * size, squeeze * size)
  const s = scale * squeeze * size
  const w = plantW(pose.px, s)

  // Leaf tips round the rim.
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8 + TAU / 16
    const c = Math.cos(a)
    const sn = Math.sin(a)
    ctx.moveTo(c * 0.28 - sn * 0.12, sn * 0.28 + c * 0.12)
    ctx.quadraticCurveTo(c * 0.42 - sn * 0.12, sn * 0.42 + c * 0.12, c * 0.5, sn * 0.5)
    ctx.quadraticCurveTo(
      c * 0.42 + sn * 0.12,
      sn * 0.42 - c * 0.12,
      c * 0.28 + sn * 0.12,
      sn * 0.28 - c * 0.12,
    )
  }
  fillInk(ctx, PALETTE.leafLight, w)

  // The lash: a tapering tail that continues the coil outward, drawn as one filled ribbon. At tier 3
  // there are two, half a turn apart, and neither ever draws fully in.
  const two = tier >= 3
  const flung = two ? Math.max(out, COIL_ENDS_REST) : out
  if (flung > 0) {
    const bud = out > 0 ? PALETTE.sprout : PALETTE.leafLight
    // The pair is turned back by its resting span, so that at rest the two buds sit level, to the left
    // and right of the coil and clear of the base where the pips are counted.
    const lead = two ? -LASH_SPAN * COIL_ENDS_REST : 0
    ctx.rotate(lead)
    coilEnd(ctx, flung, s, w, bud)
    if (two) {
      ctx.rotate(Math.PI)
      coilEnd(ctx, flung, s, w, bud)
      ctx.rotate(Math.PI)
    }
    ctx.rotate(-lead)
  }

  // The coil is wound on two centres, so nudge it to sit in the middle of its leaves.
  ctx.translate(-COIL_STEP / 2, COIL_STEP / 2)
  // One path, stroked twice: ink underneath, leaf on top, which leaves an ink line between the turns.
  coilPath(ctx)
  stroke(ctx, PALETTE.ink, tube + 2 * w)
  stroke(ctx, PALETTE.leaf, tube)

  // Highlight along the outer turn.
  ctx.beginPath()
  ctx.arc(COIL_STEP / 2, 0, COIL_START + COIL_STEP * 3 + 0.012, Math.PI * 1.08, Math.PI * 1.5)
  stroke(ctx, PALETTE.leafLight, 0.03)

  circle(ctx, 0, 0, 0.1)
  fillInk(ctx, PALETTE.sprout, w)
}

// ---------------------------------------------------------------------------------------------------
// Gumweed: a flower-head disc beaded with sap, in a soft sap halo.

const GUM_BRACTS = buildScallop(10, 0.27, 0.44)
const GUM_BEADS = 6
/**
 * Tier 3: the halo is this much wider, and wears droplets at its flanks only, two a side, on the line
 * between this cell and the next: level with the head and a little above. Pips are counted in a row at
 * the base of each cell, so a droplet at the base would join this plant's row, and one on the top edge
 * sat right under the row of the plant above (a tier 1 there read as tier 2); upper diagonals come too
 * close to that row on a small cell. On the border line, two tier-3 Gumweeds side by side share their
 * droplets, one dot each, instead of setting a pair of ringed dots there that reads as two pips; and
 * the two of a flank keep a pip's width of daylight between them for the same reason.
 */
const GUM_HALO_WIDE = 1.2
const GUM_DROPLETS: readonly (readonly [number, number])[] = [
  [0.5, 0],
  [0.5, -0.38],
  [-0.5, 0],
  [-0.5, -0.38],
]

function gumweed(ctx: Ctx, pose: PlantPose, scale: number, tier: number): void {
  const w = plantW(pose.px, scale)
  const pulse = 0.5 + 0.5 * Math.sin(pose.t * 2.2)
  const wide = tier >= 3 ? GUM_HALO_WIDE : 1

  // The halo: two flat discs of sap, breathing out and in.
  ctx.globalAlpha = 0.16 + 0.06 * pulse
  circle(ctx, 0, 0, (0.47 + 0.03 * pulse) * wide)
  fill(ctx, PALETTE.gum)
  ctx.globalAlpha = 0.22
  circle(ctx, 0, 0, (0.41 + 0.02 * pulse) * wide)
  fill(ctx, PALETTE.gum)
  ctx.globalAlpha = 1
  if (tier >= 3) {
    // Droplets on the rim of the wide halo: a wider tint alone would be told by colour only.
    const drop = Math.max(0.034, 1.3 * pose.px) / scale
    ctx.beginPath()
    for (const [x, y] of GUM_DROPLETS) {
      ctx.moveTo(x + drop, y)
      ctx.arc(x, y, drop, 0, TAU)
    }
    fillInk(ctx, PALETTE.gum, detailW(pose.px, scale))
  }

  ctx.rotate(0.06 * Math.sin(pose.t * 0.9))
  traceScallop(ctx, GUM_BRACTS)
  fillInk(ctx, PALETTE.leafLight, w)

  circle(ctx, 0, 0, 0.235)
  fillInk(ctx, PALETTE.leafDark, w)

  // Sap beads: six round the disc and one in the middle, swelling in a slow wave. From tier 2 the
  // middle one is a single large bead and the six make room for it.
  const large = tier >= 2
  const bead = (large ? 0.04 : 0.052) + 0.008 * pulse
  const ring = large ? 0.172 : 0.14
  const middle = (large ? 0.118 : 0.062) - 0.008 * pulse
  ctx.beginPath()
  for (let i = 0; i < GUM_BEADS; i++) {
    const a = (i * TAU) / GUM_BEADS
    const x = Math.cos(a) * ring
    const y = Math.sin(a) * ring
    ctx.moveTo(x + bead, y)
    ctx.arc(x, y, bead, 0, TAU)
  }
  ctx.moveTo(middle, 0)
  ctx.arc(0, 0, middle, 0, TAU)
  fill(ctx, PALETTE.gum)

  // The one highlight: a glint on the upper-left bead, or on the large one.
  if (large) circle(ctx, -0.04, -0.045, 0.034)
  else circle(ctx, -0.085, -0.135, 0.02)
  fill(ctx, PALETTE.gumLight)
}
