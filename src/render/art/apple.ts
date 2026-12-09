/**
 * The apple: what the player defends, and the only thing in the game with eyes (two eyes, no mouth).
 * Seen from above at a slight tilt, so the stem hollow sits above centre and the eyes below it.
 */
import { PALETTE } from '../palette.ts'
import type { ApplePose } from './types.ts'
import { TAU, circle, clamp01, detailW, fill, fillInk, lineW, oval, stroke, type Ctx } from './shared.ts'

/** Whole, four stages of ever larger bites, and the core that is left when the level is lost. */
export const APPLE_STAGES = 6

/**
 * Which picture to show: 0 = whole, 1..4 = bitten (the first bite always shows), 5 = eaten to the core
 * (only when no bites are left). Stages are proportional, so any `maxBites` works.
 */
export function appleBiteStage(bitesLeft: number, maxBites: number): number {
  if (!(maxBites > 0) || bitesLeft >= maxBites) return 0
  if (bitesLeft <= 0) return APPLE_STAGES - 1
  const lost = 1 - bitesLeft / maxBites
  return 1 + Math.min(3, Math.floor(lost * 4))
}

/**
 * Bite marks as [x, y, radius] circles; two or three overlapping circles make one toothy bite.
 * BITE_COUNT[stage] is how many of them are out at that stage. The eyes stay clear until the core.
 */
const BITES = [
  // stage 1: lower right
  0.47, 0.13, 0.14, 0.37, 0.31, 0.11,
  // stage 2: upper left
  -0.47, -0.15, 0.15, -0.38, -0.33, 0.11,
  // stage 3: lower left
  -0.24, 0.43, 0.14, -0.41, 0.27, 0.13,
  // stage 4: upper right and the bottom
  0.46, -0.2, 0.14, 0.11, 0.46, 0.12,
]
const BITE_COUNT = [0, 2, 4, 6, 8]
/** The core: both sides and the bottom are gone. */
const CORE = [-0.53, 0.02, 0.31, 0.53, 0.02, 0.31, -0.3, 0.42, 0.16, 0.3, 0.42, 0.16, 0, -0.56, 0.2]
/** How far the cream flesh shows in from a bitten edge (the ink edge covers the first part). */
const FLESH = 0.13
/** The core is flesh right through: no skin is left between the two sides. */
const CORE_FLESH = 0.32

function bodyPath(ctx: Ctx): void {
  ctx.beginPath()
  ctx.moveTo(0, -0.34)
  ctx.bezierCurveTo(0.1, -0.45, 0.44, -0.43, 0.44, -0.06)
  ctx.bezierCurveTo(0.44, 0.24, 0.22, 0.42, 0, 0.39)
  ctx.bezierCurveTo(-0.22, 0.42, -0.44, 0.24, -0.44, -0.06)
  ctx.bezierCurveTo(-0.44, -0.43, -0.1, -0.45, 0, -0.34)
  ctx.closePath()
}

export function drawApple(ctx: Ctx, pose: ApplePose): void {
  const w = lineW(pose.px)
  const thin = detailW(pose.px)
  const fear = clamp01(pose.fear)
  const flinch = clamp01(pose.flinch)
  const stage = appleBiteStage(pose.bitesLeft, pose.maxBites)
  const core = stage === APPLE_STAGES - 1
  const bites = core ? CORE : BITES
  const biteEnd = core ? CORE.length : BITE_COUNT[stage]! * 3

  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // Shiver when frightened; squash flat for a moment when bitten; otherwise just breathe.
  const breathe = 0.012 * Math.sin(pose.t * 2.1)
  ctx.translate(Math.sin(pose.t * 53) * 0.014 * fear, 0.04 * flinch)
  ctx.scale(1 + 0.15 * flinch + breathe, 1 - 0.17 * flinch - breathe)

  // Everything red is drawn with the bites clipped away, so the chunks are really missing.
  ctx.save()
  for (let i = 0; i < biteEnd; i += 3) {
    ctx.beginPath()
    ctx.rect(-1, -1, 2, 2)
    ctx.arc(bites[i]!, bites[i + 1]!, bites[i + 2]!, 0, TAU)
    ctx.clip('evenodd')
  }
  bodyPath(ctx)
  fill(ctx, PALETTE.apple)
  // The one highlight.
  ctx.beginPath()
  ctx.arc(0, -0.02, 0.31, Math.PI * 1.1, Math.PI * 1.42)
  stroke(ctx, PALETTE.appleLight, 0.07)
  // The hollow the stem grows from.
  oval(ctx, 0, -0.2, 0.11, 0.045)
  fill(ctx, PALETTE.appleDark)
  if (biteEnd > 0) {
    // Cream flesh along every bitten edge, kept inside the apple.
    ctx.save()
    bodyPath(ctx)
    ctx.clip()
    ctx.beginPath()
    for (let i = 0; i < biteEnd; i += 3) {
      const r = bites[i + 2]! + (core ? CORE_FLESH : FLESH)
      ctx.moveTo(bites[i]! + r, bites[i + 1]!)
      ctx.arc(bites[i]!, bites[i + 1]!, r, 0, TAU)
    }
    fill(ctx, PALETTE.appleFlesh)
    // Only the outer half of this stroke survives the clip, which makes it outline weight.
    ctx.beginPath()
    for (let i = 0; i < biteEnd; i += 3) {
      ctx.moveTo(bites[i]! + bites[i + 2]!, bites[i + 1]!)
      ctx.arc(bites[i]!, bites[i + 1]!, bites[i + 2]!, 0, TAU)
    }
    stroke(ctx, PALETTE.ink, w * 2)
    ctx.restore()
  }
  bodyPath(ctx)
  stroke(ctx, PALETTE.ink, w)
  ctx.restore()

  if (!core) {
    // Stem and its one leaf.
    ctx.beginPath()
    ctx.moveTo(0.34, -0.47)
    ctx.quadraticCurveTo(0.17, -0.6, 0.04, -0.37)
    ctx.quadraticCurveTo(0.24, -0.3, 0.34, -0.47)
    ctx.closePath()
    fillInk(ctx, PALETTE.leafLight, w)
    ctx.beginPath()
    ctx.moveTo(0.1, -0.39)
    ctx.lineTo(0.26, -0.45)
    stroke(ctx, PALETTE.leafDark, thin)
  }
  ctx.beginPath()
  ctx.moveTo(0, -0.2)
  ctx.quadraticCurveTo(0, -0.36, 0.06, -0.46)
  stroke(ctx, PALETTE.ink, 0.04 + w * 1.2)
  stroke(ctx, PALETTE.woodLight, 0.04)

  eyes(ctx, pose, fear, flinch, core, thin)
  ctx.restore()
}

function eyes(ctx: Ctx, pose: ApplePose, fear: number, flinch: number, core: boolean, thin: number): void {
  const gap = core ? 0.095 : 0.145
  const y = 0.07
  const rx = (core ? 0.07 : 0.088) + 0.012 * fear
  const ry = (core ? 0.085 : 0.105) + 0.03 * fear

  if (flinch > 0.3) {
    // Screwed shut: > <
    ctx.beginPath()
    ctx.moveTo(-gap - rx, y - ry * 0.7)
    ctx.lineTo(-gap + rx * 0.7, y)
    ctx.lineTo(-gap - rx, y + ry * 0.7)
    ctx.moveTo(gap + rx, y - ry * 0.7)
    ctx.lineTo(gap - rx * 0.7, y)
    ctx.lineTo(gap + rx, y + ry * 0.7)
    stroke(ctx, PALETTE.ink, thin * 1.6)
    return
  }

  // A calm apple blinks now and then. (Offset so t = 0, used for icons, is open-eyed.)
  if (fear < 0.3 && (pose.t + 2) % 4.6 < 0.13) {
    ctx.beginPath()
    ctx.moveTo(-gap - rx, y)
    ctx.quadraticCurveTo(-gap, y + ry * 0.6, -gap + rx, y)
    ctx.moveTo(gap - rx, y)
    ctx.quadraticCurveTo(gap, y + ry * 0.6, gap + rx, y)
    stroke(ctx, PALETTE.ink, thin * 1.6)
    return
  }

  ctx.beginPath()
  ctx.ellipse(-gap, y, rx, ry, 0, 0, TAU)
  ctx.moveTo(gap + rx, y)
  ctx.ellipse(gap, y, rx, ry, 0, 0, TAU)
  fillInk(ctx, PALETTE.cream, thin)

  // Pupils follow the nearest insect; with none about they wander. Fear shrinks them.
  let lx = pose.lookX
  let ly = pose.lookY
  if (lx === 0 && ly === 0) {
    lx = 0.6 * Math.sin(pose.t * 0.6)
    ly = 0.25 * Math.sin(pose.t * 0.37 + 1)
  }
  const pupil = (core ? 0.034 : 0.046) - 0.012 * fear
  const px = lx * (rx - pupil) * 0.8
  const py = ly * (ry - pupil) * 0.8
  ctx.beginPath()
  ctx.arc(-gap + px, y + py, pupil, 0, TAU)
  ctx.moveTo(gap + px + pupil, y + py)
  ctx.arc(gap + px, y + py, pupil, 0, TAU)
  fill(ctx, PALETTE.ink)
  if (!core) {
    circle(ctx, -gap + px - pupil * 0.35, y + py - pupil * 0.4, pupil * 0.32)
    fill(ctx, PALETTE.cream)
    circle(ctx, gap + px - pupil * 0.35, y + py - pupil * 0.4, pupil * 0.32)
    fill(ctx, PALETTE.cream)
  }
}
