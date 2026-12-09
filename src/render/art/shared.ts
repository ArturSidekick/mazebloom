/**
 * Helpers every sprite shares, so outline weight, caps and easing are the same across the whole game.
 */
import { OUTLINE, PALETTE } from '../palette.ts'

export type Ctx = CanvasRenderingContext2D

export const TAU = Math.PI * 2

/**
 * Outline width in the current units. `scale` is whatever uniform scale the sprite has applied to the
 * context since the caller's cell units; dividing by it keeps the outline the same weight on screen
 * while a plant pops, roots, or an insect is drawn at its species size.
 */
export function lineW(px: number, scale = 1): number {
  return Math.max(OUTLINE, 1.5 * px) / scale
}

/**
 * Outline for plants. A plant drawn small (rooting, or at the start of its pop) gets a slightly lighter
 * outline, or a 60% plant would be mostly ink; never below 1.5 px on screen.
 */
export function plantW(px: number, scale: number): number {
  return Math.max(OUTLINE * Math.min(1, Math.sqrt(scale)), 1.5 * px) / scale
}

/** A thinner line for legs, antennae, veins and seams: details that would clog at outline weight. */
export function detailW(px: number, scale = 1): number {
  return Math.max(OUTLINE * 0.6, 1.2 * px) / scale
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k
}

export function smoothstep(edge0: number, edge1: number, v: number): number {
  const k = clamp01((v - edge0) / (edge1 - edge0))
  return k * k * (3 - 2 * k)
}

export function easeOut(k: number): number {
  const inv = 1 - clamp01(k)
  return 1 - inv * inv * inv
}

/** Placement pop: 0.7 at pop = 0, up to 1.15, settling to exactly 1 at pop = 1. */
export function popScale(pop: number): number {
  const p = clamp01(pop)
  if (p < 0.55) return lerp(0.7, 1.15, easeOut(p / 0.55))
  return lerp(1.15, 1, smoothstep(0.55, 1, p))
}

/** Deterministic hash of (seed, i) to [0, 1). Art only; the sim has its own Rng. */
export function hash01(seed: number, i: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

export function circle(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
}

export function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU)
}

export function fill(ctx: Ctx, colour: string): void {
  ctx.fillStyle = colour
  ctx.fill()
}

export function stroke(ctx: Ctx, colour: string, width: number): void {
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.stroke()
}

/** The house style: flat fill, then the ink outline over it. */
export function fillInk(ctx: Ctx, colour: string, width: number): void {
  fill(ctx, colour)
  stroke(ctx, PALETTE.ink, width)
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/**
 * A closed scalloped outline: `n` leafy bumps round a circle, or round a rounded square when `power`
 * is above 2 (a superellipse). Stored as [valleyX, valleyY, controlX, controlY] per bump so the hot
 * path only replays numbers.
 */
export function buildScallop(n: number, valley: number, control: number, power = 2, turn = 0): Float32Array {
  const out = new Float32Array(n * 4)
  const radius = (theta: number, r: number): number => {
    const c = Math.abs(Math.cos(theta))
    const s = Math.abs(Math.sin(theta))
    return r / Math.pow(Math.pow(c, power) + Math.pow(s, power), 1 / power)
  }
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU
    const b = turn + ((i + 0.5) / n) * TAU
    out[i * 4] = Math.cos(a) * radius(a, valley)
    out[i * 4 + 1] = Math.sin(a) * radius(a, valley)
    out[i * 4 + 2] = Math.cos(b) * radius(b, control)
    out[i * 4 + 3] = Math.sin(b) * radius(b, control)
  }
  return out
}

export function traceScallop(ctx: Ctx, d: Float32Array): void {
  const n = d.length
  ctx.beginPath()
  ctx.moveTo(d[0]!, d[1]!)
  for (let i = 0; i < n; i += 4) {
    const j = (i + 4) % n
    ctx.quadraticCurveTo(d[i + 2]!, d[i + 3]!, d[j]!, d[j + 1]!)
  }
  ctx.closePath()
}

/**
 * A teardrop flame with its round base at (x, y) and its tip `len` away along the unit vector
 * (dx, dy). `lean` pushes the tip sideways for flicker.
 */
export function flamePath(
  ctx: Ctx,
  x: number,
  y: number,
  dx: number,
  dy: number,
  len: number,
  half: number,
  lean: number,
): void {
  const nx = -dy
  const ny = dx
  const tipX = x + dx * len + nx * lean
  const tipY = y + dy * len + ny * lean
  const midX = x + dx * len * 0.45
  const midY = y + dy * len * 0.45
  ctx.beginPath()
  ctx.moveTo(x + nx * half, y + ny * half)
  ctx.quadraticCurveTo(midX + nx * half * 1.25, midY + ny * half * 1.25, tipX, tipY)
  ctx.quadraticCurveTo(midX - nx * half * 1.25, midY - ny * half * 1.25, x - nx * half, y - ny * half)
  ctx.quadraticCurveTo(x - dx * half * 1.5, y - dy * half * 1.5, x + nx * half, y + ny * half)
  ctx.closePath()
}
