/**
 * Active bonuses on the field: the spray cloud, the fire and the mud. All are drawn under plants and
 * insects so none ever hides a bug. Fire is cream and yellow, never red; spray is pale teal; mud is a wet
 * brown patch with rings on it. A zone is drawn by the effect its world defines for its bonus (a cloud,
 * a burn or mud), not by the bonus's name; an effect that leaves no zone (haste, strike) draws none.
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { World, Zone } from '../sim/types.ts'
import { drawMud } from './art/index.ts'
import { flamePath, hash01 } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { gridToScreen } from './camera.ts'
import { TAU, cellPath, enterCell, type Ctx } from './draw.ts'
import { OUTLINE, PALETTE } from './palette.ts'

/** The fire reaches its last cell this long after the drop, so it visibly races along the trail. */
export const FIRE_SPREAD_SECONDS = 0.3
const FIRE_GROW_SECONDS = 0.18
const FIRE_DIE_SECONDS = 0.5
const SPRAY_FADE_SECONDS = 1
const SPRAY_BLOOM_SECONDS = 0.25

/** How much of a spray cloud shows: blooms in over the first quarter second, fades over the last second. */
export function sprayStrength(zone: Zone): number {
  const left = zone.ttl / TICK_RATE
  const age = (zone.duration - zone.ttl) / TICK_RATE
  return Math.max(0, Math.min(1, left / SPRAY_FADE_SECONDS, 0.3 + (0.7 * age) / SPRAY_BLOOM_SECONDS))
}

/**
 * How tall the flames on the `index`-th burning cell stand, 0..1: nothing until the fire has reached
 * that cell, then a quick flare up, and a dying down at the end.
 */
export function flameStrength(zone: Zone, index: number): number {
  const age = (zone.duration - zone.ttl) / TICK_RATE
  const left = zone.ttl / TICK_RATE
  const count = zone.cells.length
  const lit = count > 1 ? (index / (count - 1)) * FIRE_SPREAD_SECONDS : 0
  if (age < lit) return 0
  const grow = Math.min(1, 0.25 + (0.75 * (age - lit)) / FIRE_GROW_SECONDS)
  return Math.max(0, Math.min(grow, left / FIRE_DIE_SECONDS))
}

/** Puffs as [distance from the centre as a share of the radius, angle, size as a share of the radius]. */
const PUFFS = [
  0, 0, 0.5, 0.42, 0.4, 0.42, 0.42, 2.5, 0.42, 0.42, 4.6, 0.42, 0.7, 0, 0.32, 0.7, 0.9, 0.3, 0.7, 1.8, 0.32,
  0.7, 2.7, 0.3, 0.7, 3.6, 0.32, 0.7, 4.5, 0.3, 0.7, 5.4, 0.32,
]

function drawSpray(ctx: Ctx, cam: Camera, zone: Zone, time: number, still: boolean): void {
  const strength = sprayStrength(zone)
  if (strength <= 0) return
  const centre = gridToScreen(cam, zone.x, zone.y)
  const radius = zone.radius * cam.cell
  const drift = still ? 0 : time
  ctx.save()
  // One path for all the puffs, so overlaps do not darken: the cloud is one soft shape.
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath()
    for (let i = layer * 3; i < PUFFS.length; i += 3) {
      const seed = zone.id * 17 + i
      const turn = PUFFS[i + 1]! + 0.12 * drift + 0.25 * Math.sin(drift * 0.7 + hash01(seed, 1) * TAU)
      const reach = PUFFS[i]! * radius * (layer === 0 ? 1 : 0.8)
      const swell = 1 + 0.08 * Math.sin(drift * 1.3 + hash01(seed, 2) * TAU)
      const size = PUFFS[i + 2]! * radius * swell * (layer === 0 ? 1 : 0.62)
      const x = centre.x + Math.cos(turn) * reach
      const y = centre.y + Math.sin(turn) * reach
      ctx.moveTo(x + size, y)
      ctx.arc(x, y, size, 0, TAU)
    }
    ctx.globalAlpha = (layer === 0 ? 0.78 : 0.4) * strength
    ctx.fillStyle = layer === 0 ? PALETTE.spray : PALETTE.dewLight
    ctx.fill()
  }
  // The true edge of the cloud: what is inside this ring is being hurt.
  ctx.globalAlpha = 0.75 * strength
  ctx.beginPath()
  ctx.arc(centre.x, centre.y, radius, 0, TAU)
  ctx.setLineDash([cam.cell * 0.14, cam.cell * 0.12])
  ctx.lineDashOffset = -drift * cam.cell * 0.2
  ctx.strokeStyle = PALETTE.teal
  ctx.lineWidth = Math.max(1.5, cam.cell * 0.035)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

/** Flames as [x, base y, length, half width] in cell units, back to front. */
const FLAMES = [-0.2, 0.2, 0.44, 0.13, 0.21, 0.24, 0.4, 0.12, 0.0, 0.3, 0.56, 0.16]

function drawFire(ctx: Ctx, cam: Camera, zone: Zone, time: number, still: boolean): void {
  const px = 1 / cam.cell
  const w = Math.max(OUTLINE * 0.7, 1.2 * px)
  const flicker = still ? 0 : time
  // Scorched cells first, as one shape under every flame.
  ctx.save()
  ctx.beginPath()
  let any = false
  for (let i = 0; i < zone.cells.length; i++) {
    if (flameStrength(zone, i) <= 0) continue
    cellPath(ctx, cam, zone.cells[i]!, 0.05, 0.16)
    any = true
  }
  if (any) {
    ctx.globalAlpha = 0.5
    ctx.fillStyle = PALETTE.flameHot
    ctx.fill()
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = PALETTE.ember
    ctx.lineWidth = Math.max(1.5, cam.cell * 0.04)
    ctx.stroke()
  }
  ctx.restore()

  for (let i = 0; i < zone.cells.length; i++) {
    const strength = flameStrength(zone, i)
    if (strength <= 0) continue
    const cell = zone.cells[i]!
    const x = cell % cam.cols
    const y = (cell - x) / cam.cols
    enterCell(ctx, cam, x + 0.5, y + 0.5)
    ctx.lineJoin = 'round'
    for (let k = 0; k < FLAMES.length; k += 4) {
      const phase = hash01(cell, k) * TAU
      const lick = 1 + 0.16 * Math.sin(flicker * 11 + phase)
      const lean = 0.05 * Math.sin(flicker * 5.3 + phase * 2)
      const len = FLAMES[k + 2]! * strength * lick
      const half = FLAMES[k + 3]! * (0.6 + 0.4 * strength)
      flamePath(ctx, FLAMES[k]!, FLAMES[k + 1]!, 0, -1, len, half, lean)
      ctx.fillStyle = PALETTE.flame
      ctx.fill()
      ctx.strokeStyle = PALETTE.ink
      ctx.lineWidth = w
      ctx.stroke()
      flamePath(ctx, FLAMES[k]!, FLAMES[k + 1]! - 0.01, 0, -1, len * 0.52, half * 0.55, lean * 0.5)
      ctx.fillStyle = PALETTE.flameHot
      ctx.fill()
    }
    ctx.restore()
  }
}

const MUD_FADE_SECONDS = 1
const MUD_SETTLE_SECONDS = 0.3

/**
 * How much of a patch of mud shows, 0..1: it settles in over the splash (MUD_SETTLE_SECONDS; the splash
 * itself is an effect) and fades out over its last second. Its edge is the rule, so it never shows less
 * than half while the mud still slows.
 */
export function mudStrength(zone: Zone): number {
  const left = zone.ttl / TICK_RATE
  const age = (zone.duration - zone.ttl) / TICK_RATE
  if (!(left > 0)) return 0
  return Math.max(
    0,
    Math.min(1, Math.max(0.15, left / MUD_FADE_SECONDS), 0.5 + (0.5 * age) / MUD_SETTLE_SECONDS),
  )
}

function drawMudZone(ctx: Ctx, cam: Camera, zone: Zone, time: number, still: boolean): void {
  const strength = mudStrength(zone)
  if (strength <= 0) return
  const px = 1 / cam.cell
  for (let i = 0; i < zone.cells.length; i++) {
    const cell = zone.cells[i]!
    const x = cell % cam.cols
    const y = (cell - x) / cam.cols
    enterCell(ctx, cam, x + 0.5, y + 0.5)
    // Each cell's rings keep their own beat, so a patch does not pulse as one.
    drawMud(ctx, px, still ? 0.3 + hash01(cell, 5) : time + hash01(cell, 5) * 2, strength)
    ctx.restore()
  }
}

/** `still` (reduced motion) keeps the fades and the spreading but stops the drift and the flicker. */
export function drawZones(ctx: Ctx, world: World, cam: Camera, time: number, still: boolean): void {
  for (let i = 0; i < world.zones.length; i++) {
    const zone = world.zones[i]!
    const kind = world.defs.bonuses[zone.bonus].effect.kind
    if (kind === 'cloud') drawSpray(ctx, cam, zone, time, still)
    else if (kind === 'burn') drawFire(ctx, cam, zone, time, still)
    else if (kind === 'mud') drawMudZone(ctx, cam, zone, time, still)
    // haste and strike leave no zone; a zone of either would be the sim's to explain, not to draw.
  }
}
