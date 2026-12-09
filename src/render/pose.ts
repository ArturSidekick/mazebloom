/**
 * Turns world state into the poses the art library draws. Pure: everything a sprite does on screen
 * follows from the world, the camera and the clock passed in, so it can be tested without a canvas.
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { Heading } from '../sim/grid.ts'
import type { Insect, Plant, PlantId, World } from '../sim/types.ts'
import type { ApplePose, InsectPose, PlantPose } from './art/index.ts'
import { hash01 } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { gridToScreen, headingToScreenAngle } from './camera.ts'

/** The placement pop lasts this long (the feel budget: 0.7 -> 1.15 -> 1.0 in 180 ms). */
export const POP_SECONDS = 0.18

/**
 * How long each attack animation plays. The hit itself lands on the attack's tick; the sprite's wind-up
 * is short enough that blade and spark still read as one blow, and each fits inside the plant's interval.
 */
export const ATTACK_SECONDS: Record<PlantId, number> = {
  bramblet: 0,
  lancegrass: 0.4,
  coilvine: 0.6,
  gumweed: 0,
}

/** An insect further than this many cells from the apple does not frighten it. */
export const FEAR_RANGE = 3

/** Seconds for a flinch to fade after a bite. */
export const FLINCH_SECONDS = 0.35

/** Seconds the drawn heading of an insect takes to settle after a corner (to within a few percent). */
export const TURN_SECONDS = 0.15

/** Sideways spread of a pack, in cells either side of the route. */
export const LANE_SPREAD = 0.17

export function newPlantPose(): PlantPose {
  return { px: 0, t: 0, attack: 0, attackAngle: 0, reach: 0, rooting: 0, pop: 1 }
}

export function newInsectPose(): InsectPose {
  return { px: 0, t: 0, walked: 0, hp: 1, slowed: false, burning: false, sprayed: false }
}

export function newApplePose(): ApplePose {
  return { px: 0, t: 0, bitesLeft: 0, maxBites: 0, lookX: 0, lookY: 0, fear: 0, flinch: 0 }
}

/** A per-plant offset for idle sway, so neighbours do not move in unison. */
export function plantPhase(id: number): number {
  return hash01(id, 7) * 12
}

/**
 * Fills `pose` for `plant`. `tick` is world.tick, `time` the free-running clock, `reach` the reach of
 * its last line attack (from the 'attack' event).
 */
export function fillPlantPose(
  pose: PlantPose,
  plant: Plant,
  tick: number,
  time: number,
  cam: Camera,
  reach: number,
): PlantPose {
  pose.px = 1 / cam.cell
  pose.t = time + plantPhase(plant.id)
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
      // The Coilvine sweeps its whole ring; only a line attacker points.
      if (plant.lastArm >= 0) pose.attackAngle = headingToScreenAngle(cam, plant.lastArm as Heading)
    }
  }
  return pose
}

export function fillInsectPose(pose: InsectPose, insect: Insect, time: number, cam: Camera): InsectPose {
  pose.px = 1 / cam.cell
  // Offset by id so a pack does not weave or flicker in step.
  pose.t = time + hash01(insect.id, 3) * 5
  pose.walked = insect.walked
  pose.hp = insect.maxHp > 0 ? Math.max(0, Math.min(1, insect.hp / insect.maxHp)) : 0
  pose.slowed = insect.slow < 1
  pose.burning = insect.inFire || insect.ablaze > 0
  pose.sprayed = insect.inSpray
  return pose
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
