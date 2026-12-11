/**
 * The insects, drawn facing +x; the caller rotates them to their heading. Bodies are ink with one
 * accent colour each, and they differ in SHAPE and GAIT: the ant is three beads on a tripod gait, the
 * rove beetle a thin wriggling chain with a hooked tail, the shield bug a broad plated shield that
 * rocks along, the aphid a hopping pear-shaped dot. Slice 2 adds four: the Leafcutter Ant, an ant with a
 * big square head and scissor jaws (open while it may snip, closed on a piece of leaf while it may
 * not); the Nurse Ant, an ant with a pale banded abdomen and a cross of two leaf bits on it; the Stink
 * Bug, a broad shield with spiked shoulders trailing curls of its smell; and the Rhinoceros Beetle, the
 * boss, a heavy dome with a forked horn on six thick legs.
 *
 * Each species is drawn in units of its own body length (x runs from the tail at -0.5 to the head at
 * +0.5) and scaled by the body length in cells the caller gives (InsectDef.size of the world drawn).
 * What a state puts round a bug (gum, beads, flames, plus marks, dust) is drawn beside or behind it,
 * never over its body: a bug's ink and accent always say who it is (CLAUDE.md, Reading a fight).
 */
import type { InsectId } from '../../sim/types.ts'
import { INSECT_ACCENT, PALETTE } from '../palette.ts'
import { burrRadius, drawBurr } from './missiles.ts'
import { MARK_FLOOR_PX } from './props.ts'
import type { InsectPose } from './types.ts'
import {
  TAU,
  circle,
  detailW,
  fill,
  fillInk,
  flamePath,
  oval,
  roundRect,
  stroke,
  type Ctx,
} from './shared.ts'

/** Cells walked per full leg cycle. Shorter is a quicker patter. */
const STRIDE: Record<InsectId, number> = {
  ant: 0.36,
  rove: 0.28,
  shield: 0.5,
  aphid: 0.3,
  leafcutter: 0.38,
  nurse: 0.34,
  stink: 0.46,
  rhino: 0.62,
}
/** Half the body width in body lengths, for placing flames, droplets and the gum strand. */
const HALF_WIDTH: Record<InsectId, number> = {
  ant: 0.17,
  rove: 0.11,
  shield: 0.4,
  aphid: 0.34,
  leafcutter: 0.17,
  nurse: 0.17,
  stink: 0.42,
  rhino: 0.33,
}
/**
 * How far the feet reach either side of the midline, in body lengths: the room a species needs across
 * the trail. The renderer keeps a crowd inside the trail with it; change it with the legs below.
 */
export const INSECT_HALF_SPAN: Record<InsectId, number> = {
  ant: 0.31,
  rove: 0.23,
  shield: 0.54,
  aphid: 0.45,
  leafcutter: 0.32,
  nurse: 0.31,
  stink: 0.5,
  rhino: 0.4,
}
/** Where the rear of the shell is, in body lengths: the limp notch is cut there. */
const REAR: Record<InsectId, number> = {
  ant: -0.5,
  rove: -0.42,
  shield: -0.49,
  aphid: -0.5,
  leafcutter: -0.48,
  nurse: -0.5,
  stink: -0.47,
  rhino: -0.5,
}

/** Draws `kind` with a body `size` cells long (its InsectDef.size) in `pose`. */
export function drawInsect(ctx: Ctx, kind: InsectId, size: number, pose: InsectPose): void {
  const thin = detailW(pose.px, size)
  const even = (pose.walked / STRIDE[kind]) * TAU
  // A limping bug hitches: its legs hurry through half the stride and drag through the other, and the
  // body dips on the bad side once a stride. It follows `walked`, so a bug that stops stops limping.
  const phase = pose.limping ? even + 0.75 * Math.sin(even) : even
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.scale(size, size)
  if (pose.slowed) gumStrand(ctx, pose, thin, HALF_WIDTH[kind])
  if (pose.dashing) dust(ctx, pose, thin, HALF_WIDTH[kind])
  ctx.save()
  // Woozy: a sprayed bug weaves.
  if (pose.sprayed) ctx.rotate(0.16 * Math.sin(pose.t * 6))
  if (pose.limping) ctx.rotate(0.09 * Math.max(0, Math.sin(even)))
  // Head down: a charging bug is drawn long and low.
  if (pose.dashing) ctx.scale(1.08, 0.9)
  switch (kind) {
    case 'ant':
      ant(ctx, phase, thin)
      break
    case 'rove':
      rove(ctx, phase, thin)
      break
    case 'shield':
      shield(ctx, phase, thin)
      break
    case 'aphid':
      aphid(ctx, phase, thin)
      break
    case 'leafcutter':
      leafcutter(ctx, phase, thin, pose.carrying)
      break
    case 'nurse':
      nurse(ctx, phase, thin)
      break
    case 'stink':
      stink(ctx, phase, thin, pose.t)
      break
    case 'rhino':
      rhino(ctx, phase, thin, pose.dashing)
      break
    default: {
      // Every species has its own sprite: a new one must be drawn, never shown as another insect.
      const unknown: never = kind
      throw new Error(`no sprite for insect ${String(unknown)}`)
    }
  }
  if (pose.limping) limpNotch(ctx, REAR[kind], HALF_WIDTH[kind], pose.px / size, thin)
  ctx.restore()
  if (pose.healed) healMarks(ctx, pose, size, HALF_WIDTH[kind])
  if (pose.burr > 0) burrOnBack(ctx, pose, size, HALF_WIDTH[kind])
  if (pose.sprayed) sprayBeads(ctx, pose, thin, HALF_WIDTH[kind])
  if (pose.burning) flames(ctx, pose, thin, HALF_WIDTH[kind])
  ctx.restore()
}

/**
 * The limp mark: a notch bitten out of the rear of the shell, cut in on the left side of it. Its edges
 * are ink and its inside straw, so it reads as a piece missing; never under the floor of a mark.
 * `px` is a CSS pixel in body lengths.
 */
function limpNotch(ctx: Ctx, rear: number, half: number, px: number, thin: number): void {
  const deep = Math.max(0.17, MARK_FLOOR_PX * px)
  const wide = deep * 0.8
  const y = -half * 0.35
  ctx.beginPath()
  ctx.moveTo(rear - 0.02, y - wide / 2)
  ctx.lineTo(rear + deep, y)
  ctx.lineTo(rear - 0.02, y + wide / 2)
  ctx.closePath()
  fill(ctx, PALETTE.strawLight)
  ctx.beginPath()
  ctx.moveTo(rear - 0.02, y - wide / 2)
  ctx.lineTo(rear + deep, y)
  ctx.lineTo(rear - 0.02, y + wide / 2)
  stroke(ctx, PALETTE.ink, thin)
}

/**
 * The burr, hooked on at the bug's left shoulder and hanging over its edge: beside the body, so the
 * ink and the accent stay whole. It is drawn in cells, not in body lengths, so it keeps the floor of a
 * mark on the smallest bug and the smallest cell, and wears its hooks away with `pose.burr`.
 */
function burrOnBack(ctx: Ctx, pose: InsectPose, size: number, half: number): void {
  const px = pose.px
  const r = burrRadius(px)
  ctx.save()
  ctx.translate(-0.12, -half - (r * 0.55) / size)
  ctx.scale(1 / size, 1 / size)
  drawBurr(ctx, px, pose.burr)
  ctx.restore()
}

/** One jointed leg from the body to a foot that swings fore and aft. Adds to the current path. */
function leg(ctx: Ctx, ax: number, ay: number, fx: number, fy: number, swing: number): void {
  const side = fy < 0 ? -1 : 1
  ctx.moveTo(ax, ay)
  ctx.lineTo((ax + fx) / 2 + swing * 0.4 + 0.03, (ay + fy) / 2 + side * 0.05)
  ctx.lineTo(fx + swing, fy)
}

// ---------------------------------------------------------------------------------------------------
// Garden Ant: head, thorax, abdomen; six legs in a tripod gait; elbowed antennae.

function ant(ctx: Ctx, phase: number, thin: number): void {
  // The feet swing about two pixels either way on a desktop cell: less than that is not seen to move.
  const a = Math.sin(phase) * 0.1
  const wag = Math.sin(phase) * 0.018

  // Tripod gait: front-left, mid-right, rear-left move together, the other three opposite them.
  ctx.beginPath()
  leg(ctx, 0.13, -0.06, 0.29, -0.27, a)
  leg(ctx, 0.07, 0.07, 0.04, 0.31, a)
  leg(ctx, 0.01, -0.06, -0.22, -0.29, a)
  leg(ctx, 0.13, 0.06, 0.29, 0.27, -a)
  leg(ctx, 0.07, -0.07, 0.04, -0.31, -a)
  leg(ctx, 0.01, 0.06, -0.22, 0.29, -a)
  stroke(ctx, PALETTE.ink, thin)
  // Antennae: from the front of the head, out and then an elbow forward. Finer than the legs, and
  // held ahead, so the ant does not read as eight-legged.
  ctx.beginPath()
  ctx.moveTo(0.43, -0.06)
  ctx.lineTo(0.53, -0.15 - wag)
  ctx.lineTo(0.68, -0.1 - wag * 2)
  ctx.moveTo(0.43, 0.06)
  ctx.lineTo(0.53, 0.15 - wag)
  ctx.lineTo(0.68, 0.1 - wag * 2)
  stroke(ctx, PALETTE.ink, thin * 0.75)

  ctx.beginPath()
  ctx.ellipse(-0.27, wag, 0.24, 0.18, 0, 0, TAU)
  ctx.moveTo(0.19, 0)
  ctx.ellipse(0.07, 0, 0.12, 0.095, 0, 0, TAU)
  ctx.moveTo(0.48, -wag)
  ctx.arc(0.34, -wag, 0.14, 0, TAU)
  fill(ctx, PALETTE.ink)

  oval(ctx, -0.28, wag, 0.15, 0.1)
  fill(ctx, INSECT_ACCENT.ant)
}

// ---------------------------------------------------------------------------------------------------
// Rove Beetle: long, thin, segmented, tail hooked up and over; short legs in a scurry.

const ROVE_X = [0.41, 0.26, 0.11, -0.03, -0.15, -0.26, -0.35]
const ROVE_R = [0.095, 0.115, 0.125, 0.115, 0.102, 0.088, 0.072]

function rove(ctx: Ctx, phase: number, thin: number): void {
  // A wave runs down the body, growing toward the tail.
  const y = (i: number): number => Math.sin(phase - i * 0.9) * 0.012 * i
  const a = Math.sin(phase) * 0.06

  ctx.beginPath()
  leg(ctx, 0.27, -0.06, 0.33, -0.21, a)
  leg(ctx, 0.14, 0.06, 0.13, 0.23, a)
  leg(ctx, 0.02, -0.06, -0.07, -0.22, a)
  leg(ctx, 0.27, 0.06, 0.33, 0.21, -a)
  leg(ctx, 0.14, -0.06, 0.13, -0.23, -a)
  leg(ctx, 0.02, 0.06, -0.07, 0.22, -a)
  // Antennae and jaws.
  ctx.moveTo(0.46, -0.05)
  ctx.lineTo(0.6, -0.14 + y(1))
  ctx.moveTo(0.46, 0.05)
  ctx.lineTo(0.6, 0.14 + y(1))
  stroke(ctx, PALETTE.ink, thin)

  // The hooked tail: the last segments curl round to one side and flick with the wave.
  const tailY = y(6)
  const flick = Math.sin(phase - 5.4) * 0.03
  ctx.beginPath()
  ctx.moveTo(ROVE_X[6]!, tailY)
  ctx.quadraticCurveTo(-0.52, tailY - 0.02, -0.5, tailY - 0.13 + flick)
  ctx.quadraticCurveTo(-0.48, tailY - 0.22 + flick, -0.39, tailY - 0.2 + flick)
  stroke(ctx, PALETTE.ink, 0.085)

  ctx.beginPath()
  for (let i = 0; i < ROVE_X.length; i++) {
    const r = ROVE_R[i]!
    ctx.moveTo(ROVE_X[i]! + r, y(i))
    ctx.arc(ROVE_X[i]!, y(i), r, 0, TAU)
  }
  fill(ctx, PALETTE.ink)

  // Short wing cases, then a band on each tail segment.
  oval(ctx, ROVE_X[2]!, y(2), 0.08, 0.085)
  fill(ctx, INSECT_ACCENT.rove)
  ctx.beginPath()
  for (let i = 3; i < 6; i++) {
    const half = ROVE_R[i]! - 0.04
    ctx.moveTo(ROVE_X[i]!, y(i) - half)
    ctx.lineTo(ROVE_X[i]!, y(i) + half)
  }
  stroke(ctx, INSECT_ACCENT.rove, 0.06)
}

// ---------------------------------------------------------------------------------------------------
// Shield Bug: a broad heraldic shield in plates, on six stubby legs.

function shieldBody(ctx: Ctx, k: number, dx: number): void {
  ctx.beginPath()
  ctx.moveTo(dx + 0.3 * k, -0.17 * k)
  ctx.lineTo(dx + 0.24 * k, -0.42 * k)
  ctx.quadraticCurveTo(dx + 0.02 * k, -0.44 * k, dx - 0.2 * k, -0.3 * k)
  ctx.bezierCurveTo(dx - 0.36 * k, -0.2 * k, dx - 0.5 * k, -0.1 * k, dx - 0.5 * k, 0)
  ctx.bezierCurveTo(dx - 0.5 * k, 0.1 * k, dx - 0.36 * k, 0.2 * k, dx - 0.2 * k, 0.3 * k)
  ctx.quadraticCurveTo(dx + 0.02 * k, 0.44 * k, dx + 0.24 * k, 0.42 * k)
  ctx.lineTo(dx + 0.3 * k, 0.17 * k)
  ctx.quadraticCurveTo(dx + 0.36 * k, 0, dx + 0.3 * k, -0.17 * k)
  ctx.closePath()
}

function shield(ctx: Ctx, phase: number, thin: number): void {
  const a = Math.sin(phase) * 0.05
  // Heavy: the whole shell rocks from side to side as the legs trade places.
  ctx.rotate(Math.sin(phase) * 0.045)

  ctx.beginPath()
  leg(ctx, 0.18, -0.3, 0.3, -0.52, a)
  leg(ctx, -0.02, 0.3, -0.04, 0.54, a)
  leg(ctx, -0.22, -0.22, -0.38, -0.44, a)
  leg(ctx, 0.18, 0.3, 0.3, 0.52, -a)
  leg(ctx, -0.02, -0.3, -0.04, -0.54, -a)
  leg(ctx, -0.22, 0.22, -0.38, 0.44, -a)
  ctx.moveTo(0.46, -0.07)
  ctx.lineTo(0.56, -0.2)
  ctx.lineTo(0.66, -0.2)
  ctx.moveTo(0.46, 0.07)
  ctx.lineTo(0.56, 0.2)
  ctx.lineTo(0.66, 0.2)
  stroke(ctx, PALETTE.ink, thin * 1.5)

  circle(ctx, 0.38, 0, 0.135)
  fill(ctx, PALETTE.ink)
  shieldBody(ctx, 1, 0)
  fill(ctx, PALETTE.ink)
  stroke(ctx, PALETTE.ink, thin)

  shieldBody(ctx, 0.76, -0.015)
  fill(ctx, INSECT_ACCENT.shield)

  // Seams between the plates: across the shoulders, the V of the scutellum, and down the wings.
  ctx.beginPath()
  ctx.moveTo(0.07, -0.33)
  ctx.lineTo(0.07, 0.33)
  ctx.moveTo(0.07, -0.25)
  ctx.lineTo(-0.2, 0)
  ctx.lineTo(0.07, 0.25)
  ctx.moveTo(-0.2, 0)
  ctx.lineTo(-0.4, 0)
  stroke(ctx, PALETTE.ink, thin * 1.2)

  // The one highlight: a glint on the shoulder plate.
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.moveTo(0.16, -0.25)
  ctx.lineTo(0.16, -0.1)
  stroke(ctx, PALETTE.cream, thin * 1.2)
  ctx.globalAlpha = 1
}

// ---------------------------------------------------------------------------------------------------
// Aphid: a pear-shaped dot. Drawn in packs, so it is three fills and one stroke.

function aphid(ctx: Ctx, phase: number, thin: number): void {
  // A hopping waddle: the body stretches and squashes as it goes. On a body this small anything under
  // a tenth is less than a pixel and the pack looks like it is sliding.
  const hop = Math.sin(phase) * 0.11
  ctx.scale(1 + hop, 1 - hop)

  // Two short antennae and four stubs of leg, in one stroke.
  ctx.beginPath()
  ctx.moveTo(0.42, -0.07)
  ctx.lineTo(0.6, -0.24)
  ctx.moveTo(0.42, 0.07)
  ctx.lineTo(0.6, 0.24)
  ctx.moveTo(0.08, -0.2)
  ctx.lineTo(0.16 + hop, -0.42)
  ctx.moveTo(0.08, 0.2)
  ctx.lineTo(0.16 + hop, 0.42)
  ctx.moveTo(-0.24, -0.2)
  ctx.lineTo(-0.34 - hop, -0.45)
  ctx.moveTo(-0.24, 0.2)
  ctx.lineTo(-0.34 - hop, 0.45)
  stroke(ctx, PALETTE.ink, thin)

  // The pear: a fat rear narrowing to a small head.
  ctx.beginPath()
  ctx.moveTo(0.48, -0.1)
  ctx.bezierCurveTo(0.2, -0.13, 0.12, -0.37, -0.16, -0.37)
  ctx.bezierCurveTo(-0.62, -0.37, -0.62, 0.37, -0.16, 0.37)
  ctx.bezierCurveTo(0.12, 0.37, 0.2, 0.13, 0.48, 0.1)
  ctx.quadraticCurveTo(0.56, 0, 0.48, -0.1)
  fill(ctx, PALETTE.ink)

  oval(ctx, -0.16, 0, 0.23, 0.21)
  fill(ctx, INSECT_ACCENT.aphid)
}

// ---------------------------------------------------------------------------------------------------
// Leafcutter Ant: a small abdomen, a spined thorax and a big square head in the accent, with two
// curved scissor blades. Open, the jaws are ready to snip; closed, they hold a piece of leaf.

function leafcutter(ctx: Ctx, phase: number, thin: number, carrying: boolean): void {
  const a = Math.sin(phase) * 0.1
  const wag = Math.sin(phase) * 0.018

  ctx.beginPath()
  leg(ctx, 0.1, -0.06, 0.27, -0.3, a)
  leg(ctx, 0.04, 0.07, 0.0, 0.32, a)
  leg(ctx, -0.02, -0.06, -0.25, -0.29, a)
  leg(ctx, 0.1, 0.06, 0.27, 0.3, -a)
  leg(ctx, 0.04, -0.07, 0.0, -0.32, -a)
  leg(ctx, -0.02, 0.06, -0.25, 0.29, -a)
  // Antennae from the corners of the head, swept out to the sides, clear of the jaws.
  ctx.moveTo(0.4, -0.12)
  ctx.lineTo(0.46, -0.24 - wag)
  ctx.lineTo(0.6, -0.28 - wag * 2)
  ctx.moveTo(0.4, 0.12)
  ctx.lineTo(0.46, 0.24 - wag)
  ctx.lineTo(0.6, 0.28 - wag * 2)
  // The two thorns of the thorax.
  ctx.moveTo(0.05, -0.06)
  ctx.lineTo(-0.02, -0.16)
  ctx.moveTo(0.05, 0.06)
  ctx.lineTo(-0.02, 0.16)
  stroke(ctx, PALETTE.ink, thin)

  ctx.beginPath()
  ctx.ellipse(-0.3, wag, 0.19, 0.14, 0, 0, TAU)
  ctx.moveTo(0.15, 0)
  ctx.ellipse(0.04, 0, 0.11, 0.08, 0, 0, TAU)
  fill(ctx, PALETTE.ink)

  if (carrying) {
    // The piece it cut, held up in the jaws ahead of the head: a bitten-off half leaf with its rib.
    ctx.beginPath()
    ctx.moveTo(0.58, -0.24)
    ctx.quadraticCurveTo(0.9, -0.2, 0.86, 0.04)
    ctx.quadraticCurveTo(0.82, 0.24, 0.58, 0.22)
    ctx.lineTo(0.64, 0.1)
    ctx.lineTo(0.58, 0.0)
    ctx.lineTo(0.64, -0.1)
    ctx.closePath()
    fillInk(ctx, PALETTE.leafLight, thin)
    ctx.beginPath()
    ctx.moveTo(0.6, 0)
    ctx.lineTo(0.8, 0.02)
    stroke(ctx, PALETTE.leafDark, thin * 0.8)
  }
  // The jaws: two blades from the front of the head, crossing to a point when shut.
  const gape = carrying ? 0.02 : 0.16
  ctx.beginPath()
  ctx.moveTo(0.42, -0.1)
  ctx.quadraticCurveTo(0.58, -0.1 - gape, 0.66, -gape * 0.4 + 0.03)
  ctx.moveTo(0.42, 0.1)
  ctx.quadraticCurveTo(0.58, 0.1 + gape, 0.66, gape * 0.4 - 0.03)
  stroke(ctx, PALETTE.ink, thin * 2.2)

  // The head is the accent: the big head is what tells a Leafcutter from a Garden Ant.
  roundRect(ctx, 0.16, -0.15, 0.3, 0.3, 0.1)
  fillInk(ctx, INSECT_ACCENT.leafcutter, thin)
}

// ---------------------------------------------------------------------------------------------------
// Nurse Ant: the ant's three beads with a pale banded abdomen and a cross of two leaf bits on it.

function nurse(ctx: Ctx, phase: number, thin: number): void {
  const a = Math.sin(phase) * 0.1
  const wag = Math.sin(phase) * 0.018

  ctx.beginPath()
  leg(ctx, 0.13, -0.06, 0.29, -0.27, a)
  leg(ctx, 0.07, 0.07, 0.04, 0.31, a)
  leg(ctx, 0.01, -0.06, -0.22, -0.29, a)
  leg(ctx, 0.13, 0.06, 0.29, 0.27, -a)
  leg(ctx, 0.07, -0.07, 0.04, -0.31, -a)
  leg(ctx, 0.01, 0.06, -0.22, 0.29, -a)
  stroke(ctx, PALETTE.ink, thin)
  ctx.beginPath()
  ctx.moveTo(0.43, -0.06)
  ctx.lineTo(0.55, -0.12 - wag)
  ctx.lineTo(0.66, -0.05 - wag * 2)
  ctx.moveTo(0.43, 0.06)
  ctx.lineTo(0.55, 0.12 - wag)
  ctx.lineTo(0.66, 0.05 - wag * 2)
  stroke(ctx, PALETTE.ink, thin * 0.75)

  ctx.beginPath()
  ctx.ellipse(-0.25, wag, 0.26, 0.19, 0, 0, TAU)
  ctx.moveTo(0.19, 0)
  ctx.ellipse(0.08, 0, 0.11, 0.09, 0, 0, TAU)
  ctx.moveTo(0.46, -wag)
  ctx.arc(0.34, -wag, 0.12, 0, TAU)
  fill(ctx, PALETTE.ink)

  // Pale bands across the abdomen, front and back, with the cross between them.
  ctx.beginPath()
  ctx.moveTo(-0.43, wag - 0.1)
  ctx.lineTo(-0.43, wag + 0.1)
  ctx.moveTo(-0.08, wag - 0.12)
  ctx.lineTo(-0.08, wag + 0.12)
  stroke(ctx, INSECT_ACCENT.nurse, 0.07)
  const s = 0.11
  ctx.beginPath()
  ctx.ellipse(-0.255, wag, s, s * 0.38, TAU / 8, 0, TAU)
  ctx.moveTo(-0.255 + s, wag)
  ctx.ellipse(-0.255, wag, s, s * 0.38, -TAU / 8, 0, TAU)
  fill(ctx, PALETTE.leafLight)
  stroke(ctx, PALETTE.ink, thin * 0.6)
}

// ---------------------------------------------------------------------------------------------------
// Stink Bug: a broad shield with spiked shoulders and a pointed nose, trailing two curls of its smell.

function stinkBody(ctx: Ctx, k: number, dx: number): void {
  ctx.beginPath()
  ctx.moveTo(dx + 0.32 * k, -0.11 * k)
  ctx.lineTo(dx + 0.15 * k, -0.28 * k)
  ctx.lineTo(dx + 0.12 * k, -0.45 * k)
  ctx.lineTo(dx - 0.05 * k, -0.35 * k)
  ctx.quadraticCurveTo(dx - 0.42 * k, -0.3 * k, dx - 0.47 * k, 0)
  ctx.quadraticCurveTo(dx - 0.42 * k, 0.3 * k, dx - 0.05 * k, 0.35 * k)
  ctx.lineTo(dx + 0.12 * k, 0.45 * k)
  ctx.lineTo(dx + 0.15 * k, 0.28 * k)
  ctx.lineTo(dx + 0.32 * k, 0.11 * k)
  ctx.closePath()
}

function stink(ctx: Ctx, phase: number, thin: number, t: number): void {
  const a = Math.sin(phase) * 0.05
  // Two curls of smell drift off the tail and fade, one after the other: behind it, never over it.
  for (let i = 0; i < 2; i++) {
    const k = (t * 0.6 + i * 0.5) % 1
    const x = -0.56 - k * 0.32
    const y = (i === 0 ? -0.14 : 0.14) + Math.sin(t * 2 + i * 2) * 0.04
    const r = 0.06 + 0.05 * k
    ctx.globalAlpha = 1 - k
    ctx.beginPath()
    ctx.arc(x, y, r, 0.3, TAU * 0.8)
    stroke(ctx, PALETTE.inkSoft, thin)
  }
  ctx.globalAlpha = 1

  ctx.beginPath()
  leg(ctx, 0.14, -0.26, 0.26, -0.47, a)
  leg(ctx, -0.04, 0.3, -0.06, 0.5, a)
  leg(ctx, -0.22, -0.22, -0.36, -0.42, a)
  leg(ctx, 0.14, 0.26, 0.26, 0.47, -a)
  leg(ctx, -0.04, -0.3, -0.06, -0.5, -a)
  leg(ctx, -0.22, 0.22, -0.36, 0.42, -a)
  ctx.moveTo(0.38, -0.05)
  ctx.lineTo(0.5, -0.17)
  ctx.moveTo(0.38, 0.05)
  ctx.lineTo(0.5, 0.17)
  stroke(ctx, PALETTE.ink, thin * 1.4)

  circle(ctx, 0.35, 0, 0.08)
  fill(ctx, PALETTE.ink)
  stinkBody(ctx, 1, 0)
  fillInk(ctx, PALETTE.ink, thin)
  stinkBody(ctx, 0.74, -0.03)
  fill(ctx, INSECT_ACCENT.stink)
  // The triangle of the scutellum, its point toward the tail.
  ctx.beginPath()
  ctx.moveTo(0.1, -0.2)
  ctx.lineTo(-0.26, 0)
  ctx.lineTo(0.1, 0.2)
  stroke(ctx, PALETTE.ink, thin * 1.2)
}

// ---------------------------------------------------------------------------------------------------
// Rhinoceros Beetle (a boss): a heavy dome in the accent on six thick legs, with one forked horn.
// Charging, it puts its head down and the horn juts further.

function rhino(ctx: Ctx, phase: number, thin: number, dashing: boolean): void {
  const a = Math.sin(phase) * 0.05
  // Heavy: it rolls a little from side to side as it walks.
  ctx.rotate(Math.sin(phase) * 0.03)

  ctx.beginPath()
  leg(ctx, 0.16, -0.22, 0.3, -0.39, a)
  leg(ctx, -0.06, 0.28, -0.08, 0.4, a)
  leg(ctx, -0.26, -0.24, -0.42, -0.38, a)
  leg(ctx, 0.16, 0.22, 0.3, 0.39, -a)
  leg(ctx, -0.06, -0.28, -0.08, -0.4, -a)
  leg(ctx, -0.26, 0.24, -0.42, 0.38, -a)
  stroke(ctx, PALETTE.ink, thin * 2)

  // The horn: a thick curve out of the head, forked at the tip.
  const tip = dashing ? 0.7 : 0.62
  ctx.beginPath()
  ctx.moveTo(0.3, 0)
  ctx.quadraticCurveTo(0.46, -0.06, tip, -0.02)
  ctx.moveTo(tip, -0.02)
  ctx.lineTo(tip + 0.06, -0.09)
  ctx.moveTo(tip, -0.02)
  ctx.lineTo(tip + 0.07, 0.04)
  stroke(ctx, PALETTE.ink, 0.06)

  ctx.beginPath()
  ctx.ellipse(0.3, 0, 0.09, 0.11, 0, 0, TAU)
  ctx.moveTo(0.29, 0)
  ctx.ellipse(0.14, 0, 0.15, 0.26, 0, 0, TAU)
  ctx.moveTo(0.16, 0)
  ctx.ellipse(-0.18, 0, 0.34, 0.33, 0, 0, TAU)
  fill(ctx, PALETTE.ink)

  oval(ctx, -0.19, 0, 0.28, 0.27)
  fill(ctx, INSECT_ACCENT.rhino)
  // The seam down the wing cases, and the one highlight: a glint on the dome.
  ctx.beginPath()
  ctx.moveTo(0.08, 0)
  ctx.lineTo(-0.46, 0)
  stroke(ctx, PALETTE.ink, thin * 1.3)
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.arc(-0.19, 0, 0.2, Math.PI * 1.15, Math.PI * 1.42)
  stroke(ctx, PALETTE.cream, thin * 1.4)
  ctx.globalAlpha = 1
}

// ---------------------------------------------------------------------------------------------------
// States. Each has a shape of its own, so none is told by colour alone.

/** Slowed: one stretchy strand of gum drags behind, still stuck to the ground by a blob. */
function gumStrand(ctx: Ctx, pose: InsectPose, thin: number, half: number): void {
  const wave = Math.sin(pose.walked * 9) * 0.05
  const side = half * 0.6 + 0.08
  ctx.beginPath()
  ctx.moveTo(-0.3, 0)
  ctx.bezierCurveTo(-0.55, side + wave, -0.68, -side - wave, -0.9, wave)
  stroke(ctx, PALETTE.ink, thin * 2.8)
  stroke(ctx, PALETTE.gum, thin * 1.4)
  circle(ctx, -0.93, wave, 0.1)
  fill(ctx, PALETTE.gum)
  stroke(ctx, PALETTE.ink, thin * 0.85)
}

/**
 * Sprayed: beads of spray chase each other round the body, each dragging a short tail, and the bug
 * weaves (see drawInsect). Everything is drawn clear of the silhouette: nothing is laid over the body,
 * so its ink and its accent stay exactly as they are and the species still reads.
 */
function sprayBeads(ctx: Ctx, pose: InsectPose, thin: number, half: number): void {
  const rx = 0.56
  const ry = half + 0.2
  const turn = pose.t * 2.6
  // The tails first, in one stroke, so every bead sits on top of its own.
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * TAU) / 3
    ctx.moveTo(Math.cos(a - 0.2) * rx, Math.sin(a - 0.2) * ry)
    ctx.ellipse(0, 0, rx, ry, 0, a - 0.2, a - 0.75, true)
  }
  stroke(ctx, PALETTE.teal, thin * 0.85)
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * TAU) / 3
    const x = Math.cos(a) * rx
    const y = Math.sin(a) * ry
    ctx.moveTo(x + 0.075, y)
    ctx.arc(x, y, 0.075, 0, TAU)
  }
  fill(ctx, PALETTE.spray)
  stroke(ctx, PALETTE.teal, thin * 0.85)
}

/** Burning: cream and yellow flames streaming back off it. Never red. */
function flames(ctx: Ctx, pose: InsectPose, thin: number, half: number): void {
  const reach = 0.3 + half * 0.5
  for (let i = 0; i < 3; i++) {
    const flick = Math.sin(pose.t * 17 + i * 2.1)
    const x = 0.12 - i * 0.24
    const y = (i - 1) * half * 0.7
    const len = reach * (0.8 + 0.25 * flick) * (i === 1 ? 1.25 : 1)
    flamePath(ctx, x, y, -1, 0, len, 0.1, flick * 0.05)
    fill(ctx, PALETTE.flame)
    stroke(ctx, PALETTE.ember, thin * 0.85)
    if (i === 1) {
      flamePath(ctx, x - 0.02, y, -1, 0, len * 0.55, 0.055, flick * 0.03)
      fill(ctx, PALETTE.flameHot)
    }
  }
}

/**
 * Mended: two small plus marks drift out from its sides and fade, beside the body and never on it. Drawn
 * in cells, not body lengths, with a floor, so they read on the smallest bug at the smallest cell.
 */
function healMarks(ctx: Ctx, pose: InsectPose, size: number, half: number): void {
  const arm = Math.max(0.06, (MARK_FLOOR_PX / 2) * pose.px) / size
  const w = Math.max(0.035, 1.6 * pose.px) / size
  ctx.beginPath()
  for (let i = 0; i < 2; i++) {
    const k = (pose.t * 1.3 + i * 0.5) % 1
    const side = i === 0 ? -1 : 1
    const x = -0.05 + i * 0.12
    const y = side * (half + arm + 0.04 / size + (k * 0.16) / size)
    ctx.moveTo(x - arm, y)
    ctx.lineTo(x + arm, y)
    ctx.moveTo(x, y - arm)
    ctx.lineTo(x, y + arm)
  }
  stroke(ctx, PALETTE.ink, w * 2.2)
  stroke(ctx, PALETTE.sprout, w)
}

/** Charging: puffs of dust kicked up behind it, rolling back as it runs. */
function dust(ctx: Ctx, pose: InsectPose, thin: number, half: number): void {
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const k = (pose.walked * 2.5 + i / 3) % 1
    const x = -0.6 - k * 0.35
    const y = (i - 1) * half * 0.8
    const r = 0.07 + 0.08 * k
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, TAU)
  }
  fill(ctx, PALETTE.strawLight)
  stroke(ctx, PALETTE.inkSoft, thin * 0.8)
}
