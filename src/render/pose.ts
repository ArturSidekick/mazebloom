/**
 * Turns world state into the poses the art library draws. Pure: everything a sprite does on screen
 * follows from the world, the camera and the clock passed in, so it can be tested without a canvas.
 * Unit numbers (a body size, a blow) are handed in from the world's definitions, never looked up here.
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { Heading } from '../sim/grid.ts'
import { DIR_X, DIR_Y } from '../sim/grid.ts'
import type { Insect, InsectId, Plant, PlantDef, PlantId, World } from '../sim/types.ts'
import { INSECT_HALF_SPAN } from './art/index.ts'
import type { ApplePose, InsectPose, PlantPose } from './art/index.ts'
import { hash01 } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { gridToScreen, headingToScreenAngle } from './camera.ts'

/** The placement pop lasts this long (the feel budget: 0.7 -> 1.15 -> 1.0 in 180 ms). */
export const POP_SECONDS = 0.18

/**
 * How long each attack animation plays. The hit itself lands on the attack's tick, so the sprites strike
 * on their first frame and spend the rest holding and recovering (art/plants.ts).
 *
 * Keyed by species, like the sprites: a strike is drawn art. The Lancegrass thrusts, the Coilvine lashes,
 * the Scatterpod flings, the Hitchburr throws a burr, the Arrowleaf looses and the Duskbloom flares. These are not unit numbers and are not read from world.defs. Two things follow for a world
 * on other definitions: a plant that strikes faster than its animation runs starts it afresh at each
 * blow, and a species given an attack it has no art for (a Bramblet that strikes) lands its damage with
 * no strike frame. The sound does follow the attack's shape (audio/events.ts).
 */
export const ATTACK_SECONDS: Record<PlantId, number> = {
  bramblet: 0,
  lancegrass: 0.4,
  coilvine: 0.6,
  gumweed: 0,
  scatterpod: 0.35,
  hitchburr: 0.5,
  arrowleaf: 0.3,
  duskbloom: 0.25,
}

/** An insect further than this many cells from the apple does not frighten it. */
export const FEAR_RANGE = 3

/** Seconds for a flinch to fade after a bite. */
export const FLINCH_SECONDS = 0.35

/** Seconds the drawn heading of an insect takes to settle after a corner (to within a few percent). */
export const TURN_SECONDS = 0.15

/** Feet stay this far inside the edge of the trail's cells, so no insect walks on a plant. */
export const LANE_MARGIN = 0.07

/** Even the broadest insect is drawn this far off the route at most, so two of them never coincide. */
export const LANE_MIN = 0.05

/** An insect fans out to its lane over this many cells from the burrow. */
export const LANE_FAN_CELLS = 0.8

/** A health bar stays up this long after damage last raised it, the last part of it fading. */
export const BAR_SECONDS = 1.4
export const BAR_FADE_SECONDS = 0.3

/** An insect with more health than this many of the weakest blow is sturdy; see zoneRaisesBar. */
export const STURDY_HITS = 4

export function newPlantPose(): PlantPose {
  return {
    px: 0,
    t: 0,
    attack: 0,
    attackAngle: 0,
    reach: 0,
    rooting: 0,
    pop: 1,
    tier: 1,
    ready: 1,
    wilt: 0,
    haste: 0,
  }
}

export function newInsectPose(): InsectPose {
  return {
    px: 0,
    t: 0,
    walked: 0,
    hp: 1,
    slowed: false,
    burning: false,
    sprayed: false,
    limping: false,
    burr: 0,
    healed: false,
    dashing: false,
    carrying: false,
  }
}

export function newApplePose(): ApplePose {
  return { px: 0, t: 0, bitesLeft: 0, maxBites: 0, lookX: 0, lookY: 0, fear: 0, flinch: 0 }
}

/** A per-plant offset for idle sway, so neighbours do not move in unison. */
export function plantPhase(id: number): number {
  return hash01(id, 7) * 12
}

/** A point of the grid, in cells: where a shot or a burr went. */
export interface GridPoint {
  x: number
  y: number
}

/**
 * Fills `pose` for `plant`. `tick` is world.tick, `time` the free-running clock, `reach` the reach of
 * its last line attack (from the 'attack' event). `aim` is where its last shot or burr went (the
 * attack event's x, y), or null for a plant that strikes along an arm or all round. `interval` is its
 * attack's interval in ticks at its tier (from world.defs), 0 for a plant that never attacks: from it
 * and the plant's cooldown comes `ready`.
 */
export function fillPlantPose(
  pose: PlantPose,
  plant: Plant,
  tick: number,
  time: number,
  cam: Camera,
  reach: number,
  aim: GridPoint | null = null,
  interval = 0,
): PlantPose {
  pose.px = 1 / cam.cell
  pose.t = time + plantPhase(plant.id)
  // The plant's own tier, never 1 by habit: a tier is drawn (art/plants.ts) and counted in pips.
  pose.tier = plant.tier
  // bornTick is also the tick of its last grow, upgrade or undo, so each of those pops like a placement.
  pose.pop = Math.max(0, Math.min(1, (tick - plant.bornTick) / (POP_SECONDS * TICK_RATE)))
  pose.rooting = plant.rootingTotal > 0 ? Math.max(0, Math.min(1, plant.rooting / plant.rootingTotal)) : 0
  const seconds = ATTACK_SECONDS[plant.kind]
  pose.attack = 0
  pose.attackAngle = 0
  pose.reach = 0
  if (seconds > 0 && plant.lastAttackTick >= 0) {
    const progress = (tick - plant.lastAttackTick) / (seconds * TICK_RATE)
    if (progress > 0 && progress < 1) {
      pose.attack = progress
      pose.reach = reach
      // The Coilvine sweeps its whole ring; a line attacker points along its arm, a shot or a burr at
      // where it went. An angle on screen is taken between two screen points: the camera decides the
      // axes, so a turned board turns the aim with it.
      if (plant.lastArm >= 0) pose.attackAngle = headingToScreenAngle(cam, plant.lastArm as Heading)
      else if (aim) pose.attackAngle = screenAngle(cam, plant.x + 0.5, plant.y + 0.5, aim.x, aim.y)
    }
  }
  pose.ready = readyShare(plant.cooldown, interval)
  pose.wilt = timerShare(plant.wilt, plant.wiltTotal)
  pose.haste = timerShare(plant.haste, plant.hasteTotal)
  return pose
}

/**
 * The share of a timer still to run, 0..1: 0 when it is not running. A timer whose total is unknown (0)
 * but that runs counts as full, so a state the sim reports is never drawn as absent.
 */
export function timerShare(left: number, total: number): number {
  if (!(left > 0)) return 0
  if (!(total > 0)) return 1
  return Math.max(0, Math.min(1, left / total))
}

/** The screen angle (0 = right, clockwise) from grid point (x0, y0) to (x1, y1); 0 when they meet. */
export function screenAngle(cam: Camera, x0: number, y0: number, x1: number, y1: number): number {
  const a = gridToScreen(cam, x0, y0)
  const b = gridToScreen(cam, x1, y1)
  if (a.x === b.x && a.y === b.y) return 0
  return Math.atan2(b.y - a.y, b.x - a.x)
}

/** How far a cooldown of `cooldown` ticks out of `interval` has run: 1 = ready (or nothing to run). */
export function readyShare(cooldown: number, interval: number): number {
  if (!(interval > 0)) return 1
  return Math.max(0, Math.min(1, 1 - cooldown / interval))
}

/**
 * The share of a burr's wear still left, for drawing it shrink: 0 without a burr, 1 for one that never
 * wears off (burrLeft -1), else burrLeft / burrTotal.
 */
export function burrShare(insect: Insect): number {
  if (!(insect.burr > 0)) return 0
  if (insect.burrLeft < 0 || !(insect.burrTotal > 0)) return 1
  return Math.max(0, Math.min(1, insect.burrLeft / insect.burrTotal))
}

/** `limping` is the sim's own verdict (isLimping), handed in so that the rule lives in one place. */
export function fillInsectPose(
  pose: InsectPose,
  insect: Insect,
  time: number,
  cam: Camera,
  limping = false,
): InsectPose {
  pose.px = 1 / cam.cell
  // Offset by id so a pack does not weave or flicker in step.
  pose.t = time + hash01(insect.id, 3) * 5
  pose.walked = insect.walked
  pose.hp = insect.maxHp > 0 ? Math.max(0, Math.min(1, insect.hp / insect.maxHp)) : 0
  pose.slowed = insect.slow < 1
  pose.burning = insect.inFire || insect.ablaze > 0
  pose.sprayed = insect.inSpray
  pose.limping = limping
  pose.burr = burrShare(insect)
  pose.healed = insect.healedBy >= 0
  pose.dashing = insect.dashing
  // Only a snipper ever waits: snipWait stays 0 for every other insect.
  pose.carrying = insect.snipWait > 0
  return pose
}

/**
 * Which lane an insect walks in, from -1 (far left of the route) to 1 (far right), fixed for its id.
 * Insects with neighbouring ids appear together and meet where trails join, so the lanes follow the
 * golden-ratio sequence: any run of consecutive ids is spread evenly across the trail, never clumped
 * the way random lanes are. Drawing only; the sim's position is the middle of the trail for all of them.
 */
export function laneOf(id: number): number {
  const turns = id * 0.6180339887498949
  return 2 * (turns - Math.floor(turns)) - 1
}

/**
 * How far either side of the route a species may be drawn, in cells: what its feet leave free of a
 * trail one cell wide, for a body `size` cells long (its InsectDef.size). The broad Shield Bug hardly
 * leaves the middle; small bugs use the whole width.
 */
export function laneSpread(kind: InsectId, size: number): number {
  return Math.max(LANE_MIN, 0.5 - LANE_MARGIN - INSECT_HALF_SPAN[kind] * size)
}

/** The share of its lane an insect has reached after walking `walked` cells from the burrow. */
export function laneFan(walked: number): number {
  const k = Math.max(0, Math.min(1, walked / LANE_FAN_CELLS))
  return k * k * (3 - 2 * k)
}

export interface LaneOffset {
  x: number
  y: number
}

/**
 * Where an insect in a lane `side` cells to the right of the route is drawn, relative to its position
 * in the sim, in grid cells. It walks a line parallel to the route: `progress` runs 0..1 along a step
 * with `heading`; `prev` and `next` are the headings of the steps before and after (-1 when unknown or
 * none). Through a corner the lane keeps its distance from both legs, so the inside of a turn is short
 * and the outside long, and a crowd wheels round a fold instead of pivoting on the spot. On the last
 * step (`last`) the lanes close in on the apple.
 */
export function laneOffset(
  out: LaneOffset,
  side: number,
  prev: Heading | -1,
  heading: Heading,
  next: Heading | -1,
  progress: number,
  last: boolean,
): LaneOffset {
  // The normal to the right of a heading (dx, dy) is (-dy, dx).
  let nx = -DIR_Y[heading]
  let ny = DIR_X[heading]
  const p = Math.max(0, Math.min(1, progress))
  if (p < 0.5) {
    if (prev >= 0 && prev !== heading) {
      const w = 1 - 2 * p
      nx -= DIR_Y[prev as Heading] * w
      ny += DIR_X[prev as Heading] * w
    }
  } else if (next >= 0 && next !== heading) {
    const w = 2 * p - 1
    nx -= DIR_Y[next as Heading] * w
    ny += DIR_X[next as Heading] * w
  }
  const k = last ? side * (1 - 0.75 * p) : side
  out.x = nx * k
  out.y = ny * k
  return out
}

/**
 * The weakest blow any of `plants` deals (a world's defs.plants), at any tier: an insect with no more
 * health than this never survives a hit, whichever plant lands it and however far that plant has grown.
 * A shot is a blow; a burr is not (it takes a little for every cell, like a cloud).
 */
export function weakestHit(plants: Readonly<Record<PlantId, PlantDef>>): number {
  let least = Infinity
  for (const id in plants) {
    for (const tier of plants[id as PlantId].tiers) {
      const attack = tier.attack
      if (attack.kind === 'line' || attack.kind === 'ring' || attack.kind === 'shot') {
        least = Math.min(least, attack.damage)
      }
    }
  }
  return least
}

/**
 * Whether damage from a zone (spray, fire) raises an insect's health bar. A blow from a plant always
 * does, but a cloud hurts everything in it on every tick: there only the sturdy bugs, worth more than
 * STURDY_HITS of the weakest blow, show their bar draining. The rest already wear the beads or the
 * flames that say they are being hurt, and a bar over each would bury the crowd.
 */
export function zoneRaisesBar(maxHp: number, oneHit: number): boolean {
  return maxHp > STURDY_HITS * oneHit
}

/**
 * How strongly an insect's health bar shows, 0..1. Not at all for one that dies to any single hit (a
 * bar over each Aphid is only noise), for one at full health, or once `sinceRaised` seconds have passed
 * since damage last raised it: in a crowd only the bugs being fought carry a bar. It fades out at the end.
 */
export function barStrength(maxHp: number, hp: number, sinceRaised: number, oneHit: number): number {
  if (maxHp <= oneHit || hp >= maxHp || hp <= 0) return 0
  if (!(sinceRaised < BAR_SECONDS)) return 0
  return Math.min(1, (BAR_SECONDS - sinceRaised) / BAR_FADE_SECONDS)
}

/** The difference b - a between two angles, folded into (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d <= -Math.PI) d += Math.PI * 2
  return d
}

/**
 * Moves `current` toward `target` by the shorter way round, so that about 95% of a turn is done after
 * TURN_SECONDS. dt = 0 leaves it where it is.
 */
export function easeAngle(current: number, target: number, dt: number): number {
  if (!(dt > 0)) return current
  const k = 1 - Math.exp((-3 * dt) / TURN_SECONDS)
  return current + angleDelta(current, target) * k
}

/** An insect steps out of the burrow small and grows to full size over its first half cell. */
export function emergeScale(walked: number): number {
  const k = Math.max(0, Math.min(1, walked / 0.5))
  return 0.45 + 0.55 * k
}

/** How frightened the apple is of an insect `distance` cells away: 0 at FEAR_RANGE or more, 1 when it touches. */
export function fearAt(distance: number): number {
  return Math.max(0, Math.min(1, (FEAR_RANGE - distance) / (FEAR_RANGE - 0.5)))
}

/**
 * Fills the apple's pose: where it looks (toward the nearest insect, as a unit vector on screen), how
 * frightened it is, and the flinch handed in by the effects.
 */
export function fillApplePose(
  pose: ApplePose,
  world: World,
  time: number,
  cam: Camera,
  flinch: number,
): ApplePose {
  const ax = (world.appleCell % world.cols) + 0.5
  const ay = Math.floor(world.appleCell / world.cols) + 0.5
  let best = Infinity
  let bx = 0
  let by = 0
  for (let i = 0; i < world.insects.length; i++) {
    const insect = world.insects[i]!
    const dx = insect.x - ax
    const dy = insect.y - ay
    const d2 = dx * dx + dy * dy
    if (d2 < best) {
      best = d2
      bx = dx
      by = dy
    }
  }
  pose.px = 1 / cam.cell
  pose.t = time
  pose.bitesLeft = world.bites
  pose.maxBites = world.level.appleBites
  pose.flinch = Math.max(0, Math.min(1, flinch))
  if (best === Infinity || best === 0) {
    pose.lookX = 0
    pose.lookY = 0
    pose.fear = best === 0 ? 1 : 0
    return pose
  }
  // The direction on screen is the difference of two screen points, so the camera decides the axes.
  const from = gridToScreen(cam, ax, ay)
  const to = gridToScreen(cam, ax + bx, ay + by)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  pose.lookX = length > 0 ? (to.x - from.x) / length : 0
  pose.lookY = length > 0 ? (to.y - from.y) / length : 0
  pose.fear = fearAt(Math.sqrt(best))
  return pose
}
