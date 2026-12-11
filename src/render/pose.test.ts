import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../sim/constants.ts'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { createWorld, step } from '../sim/index.ts'
import type { Heading, Insect, InsectId, Plant, PlantId } from '../sim/types.ts'
import { INSECT_HALF_SPAN } from './art/index.ts'
import type { Camera } from './camera.ts'
import {
  ATTACK_SECONDS,
  BAR_FADE_SECONDS,
  BAR_SECONDS,
  FEAR_RANGE,
  LANE_FAN_CELLS,
  LANE_MARGIN,
  POP_SECONDS,
  STURDY_HITS,
  TURN_SECONDS,
  angleDelta,
  barStrength,
  easeAngle,
  emergeScale,
  fearAt,
  fillApplePose,
  fillInsectPose,
  fillPlantPose,
  laneFan,
  laneOf,
  laneOffset,
  laneSpread,
  newApplePose,
  newInsectPose,
  newPlantPose,
  plantPhase,
  burrShare,
  readyShare,
  screenAngle,
  weakestHit,
  zoneRaisesBar,
} from './pose.ts'

// First Furrow of the frozen fixtures (src/sim/fixtures.ts): a retune moves nothing here.
const FIRST = TEST_LEVELS[0]!
const INSECTS = TEST_DEFS.insects
const INSECT_IDS = Object.keys(INSECTS) as InsectId[]
const PLANTS = TEST_DEFS.plants
const PLANT_IDS = Object.keys(PLANTS) as PlantId[]
const upright: Camera = { cell: 40, originX: 0, originY: 0, cols: 9, rows: 9, transposed: false }
const flipped: Camera = { ...upright, transposed: true }

function plant(over: Partial<Plant> = {}): Plant {
  return {
    id: 3,
    kind: 'lancegrass',
    cell: 0,
    x: 0,
    y: 0,
    cooldown: 0,
    rooting: 0,
    rootingTotal: 0,
    spentNow: 0,
    spentBefore: 0,
    lastAttackTick: -1,
    lastArm: -1,
    bornTick: 0,
    tier: 1,
    kindBefore: 'lancegrass',
    tierBefore: 1,
    wilt: 0,
    wiltTotal: 0,
    haste: 0,
    hasteRate: 1,
    hasteTotal: 0,
    ...over,
  }
}

function insect(over: Partial<Insect> = {}): Insect {
  return {
    id: 1,
    kind: 'ant',
    hp: 27,
    maxHp: 27,
    x: 1.5,
    y: 4.5,
    from: 0,
    to: 1,
    progress: 0,
    heading: 1,
    cell: 0,
    slow: 1,
    ablaze: 0,
    inSpray: false,
    inFire: false,
    wave: 0,
    entrance: 0,
    lane: 0,
    walked: 3,
    deathBy: null,
    burr: 0,
    burrHops: 0,
    burrLeft: 0,
    burrTotal: 0,
    burrKind: null,
    healedBy: -1,
    dashing: false,
    snipWait: 0,
    ...over,
  }
}

describe('fillPlantPose', () => {
  it('pops over 180 ms from the tick it was planted', () => {
    const pose = newPlantPose()
    const born = plant({ bornTick: 100 })
    expect(fillPlantPose(pose, born, 100, 0, upright, 0).pop).toBe(0)
    const half = Math.round((POP_SECONDS * TICK_RATE) / 2)
    expect(fillPlantPose(pose, born, 100 + half, 0, upright, 0).pop).toBeCloseTo(
      half / (POP_SECONDS * TICK_RATE),
    )
    expect(fillPlantPose(pose, born, 100 + 11, 0, upright, 0).pop).toBe(1)
    expect(fillPlantPose(pose, born, 5000, 0, upright, 0).pop).toBe(1)
  })

  it('carries the tier of its plant, and tier 1 before any plant filled it', () => {
    const pose = newPlantPose()
    expect(pose.tier).toBe(1)
    for (const tier of [3, 2, 1]) {
      expect(fillPlantPose(pose, plant({ tier }), 50, 0, upright, 0).tier).toBe(tier)
    }
  })

  it('pops again when the tick it was born moves: an upgrade and an undo pop like a placement', () => {
    const pose = newPlantPose()
    const old = plant({ bornTick: 100, tier: 1 })
    expect(fillPlantPose(pose, old, 900, 0, upright, 0).pop).toBe(1)
    // What the sim does on an upgrade (and on an undo): the tier changes and bornTick is now.
    const raised = plant({ bornTick: 900, tier: 2 })
    expect(fillPlantPose(pose, raised, 900, 0, upright, 0).pop).toBe(0)
    expect(fillPlantPose(pose, raised, 911, 0, upright, 0).pop).toBe(1)
  })

  it('is idle when the plant never attacked, and again once the animation is over', () => {
    const pose = newPlantPose()
    expect(fillPlantPose(pose, plant(), 50, 0, upright, 2).attack).toBe(0)
    const struck = plant({ lastAttackTick: 100, lastArm: 1 })
    const over = 100 + ATTACK_SECONDS.lancegrass * TICK_RATE
    expect(fillPlantPose(pose, struck, over, 0, upright, 2).attack).toBe(0)
    expect(fillPlantPose(pose, struck, over + 300, 0, upright, 2).attack).toBe(0)
  })

  it('runs the attack from the attack tick, with the reach handed in', () => {
    const pose = newPlantPose()
    const struck = plant({ lastAttackTick: 100, lastArm: 1 })
    fillPlantPose(pose, struck, 101, 0, upright, 3)
    expect(pose.attack).toBeCloseTo(1 / (ATTACK_SECONDS.lancegrass * TICK_RATE))
    expect(pose.reach).toBe(3)
    fillPlantPose(pose, struck, 112, 0, upright, 3)
    expect(pose.attack).toBeCloseTo(0.5)
  })

  it('points the thrust along the arm, through the camera', () => {
    const pose = newPlantPose()
    const east = plant({ lastAttackTick: 100, lastArm: 1 })
    const north = plant({ lastAttackTick: 100, lastArm: 0 })
    expect(fillPlantPose(pose, east, 105, 0, upright, 1).attackAngle).toBeCloseTo(0)
    expect(fillPlantPose(pose, north, 105, 0, upright, 1).attackAngle).toBeCloseTo(-Math.PI / 2)
    // Transposed, grid east is down the screen and grid north is screen left.
    expect(fillPlantPose(pose, east, 105, 0, flipped, 1).attackAngle).toBeCloseTo(Math.PI / 2)
    expect(Math.abs(fillPlantPose(pose, north, 105, 0, flipped, 1).attackAngle)).toBeCloseTo(Math.PI)
  })

  it('gives the Coilvine no angle: it sweeps its whole ring', () => {
    const pose = newPlantPose()
    const coil = plant({ kind: 'coilvine', lastAttackTick: 100, lastArm: -1 })
    fillPlantPose(pose, coil, 110, 0, flipped, 0)
    expect(pose.attack).toBeGreaterThan(0)
    expect(pose.attackAngle).toBe(0)
  })

  it('never animates a wall or a slower', () => {
    const pose = newPlantPose()
    expect(
      fillPlantPose(pose, plant({ kind: 'bramblet', lastAttackTick: 100 }), 101, 0, upright, 0).attack,
    ).toBe(0)
    expect(
      fillPlantPose(pose, plant({ kind: 'gumweed', lastAttackTick: 100 }), 101, 0, upright, 0).attack,
    ).toBe(0)
  })

  it('reports rooting as a share of the time it started with', () => {
    const pose = newPlantPose()
    expect(fillPlantPose(pose, plant({ rooting: 60, rootingTotal: 120 }), 0, 0, upright, 0).rooting).toBe(0.5)
    expect(fillPlantPose(pose, plant({ rooting: 0, rootingTotal: 120 }), 0, 0, upright, 0).rooting).toBe(0)
    expect(fillPlantPose(pose, plant({ rooting: 0, rootingTotal: 0 }), 0, 0, upright, 0).rooting).toBe(0)
  })

  it('offsets time by a phase per plant so neighbours do not sway together', () => {
    const a = fillPlantPose(newPlantPose(), plant({ id: 1 }), 0, 2, upright, 0).t
    const b = fillPlantPose(newPlantPose(), plant({ id: 2 }), 0, 2, upright, 0).t
    expect(a).not.toBe(b)
    expect(a).toBe(2 + plantPhase(1))
    expect(plantPhase(1)).toBe(plantPhase(1))
  })

  it('sets px to one CSS pixel in cell units', () => {
    expect(fillPlantPose(newPlantPose(), plant(), 0, 0, upright, 0).px).toBe(1 / 40)
  })
})

describe('fillInsectPose', () => {
  it('passes health and the three states through', () => {
    const pose = newInsectPose()
    fillInsectPose(pose, insect({ hp: 9, maxHp: 27 }), 0, upright)
    expect(pose.hp).toBeCloseTo(1 / 3)
    expect([pose.slowed, pose.burning, pose.sprayed]).toEqual([false, false, false])
    expect(fillInsectPose(pose, insect({ slow: 0.5 }), 0, upright).slowed).toBe(true)
    expect(fillInsectPose(pose, insect({ inFire: true }), 0, upright).burning).toBe(true)
    expect(fillInsectPose(pose, insect({ ablaze: 30 }), 0, upright).burning).toBe(true)
    expect(fillInsectPose(pose, insect({ inSpray: true }), 0, upright).sprayed).toBe(true)
    expect(pose.walked).toBe(3)
  })
})

describe('easeAngle', () => {
  it('holds still without time', () => {
    expect(easeAngle(1, 2, 0)).toBe(1)
  })

  it('is nearly there after the turn time, and never overshoots', () => {
    let a = 0
    for (let i = 0; i < 9; i++) {
      const before = a
      a = easeAngle(a, Math.PI / 2, 1 / 60)
      expect(a).toBeGreaterThan(before)
      expect(a).toBeLessThanOrEqual(Math.PI / 2)
    }
    // Nine frames are TURN_SECONDS.
    expect(9 / 60).toBeCloseTo(TURN_SECONDS)
    expect(a / (Math.PI / 2)).toBeGreaterThan(0.93)
  })

  it('takes the shorter way round', () => {
    // From just short of west to just past it: a small step, not a full turn back through east.
    const from = Math.PI - 0.1
    const to = -Math.PI + 0.1
    const next = easeAngle(from, to, 1 / 60)
    expect(next).toBeGreaterThan(from)
    expect(angleDelta(from, to)).toBeCloseTo(0.2)
    expect(angleDelta(0, Math.PI)).toBeCloseTo(Math.PI)
    expect(angleDelta(0.5, 0.5)).toBe(0)
  })
})

describe('lanes', () => {
  it('give every id one fixed lane between the edges of the route', () => {
    for (let id = 0; id < 500; id++) {
      const lane = laneOf(id)
      expect(lane).toBeGreaterThanOrEqual(-1)
      expect(lane).toBeLessThan(1)
      expect(laneOf(id)).toBe(lane)
    }
  })

  it('keep insects that appear together apart: neighbouring ids never share a lane', () => {
    // Ids are handed out in spawn order, so a run of them is a pack, or two burrows firing in turn.
    const closest = (run: number, stride: number): number => {
      let least = Infinity
      for (let first = 0; first < 400; first++) {
        for (let a = 0; a < run; a++) {
          for (let b = a + 1; b < run; b++) {
            least = Math.min(least, Math.abs(laneOf(first + a * stride) - laneOf(first + b * stride)))
          }
        }
      }
      return least
    }
    expect(closest(2, 1)).toBeGreaterThan(0.7)
    expect(closest(3, 1)).toBeGreaterThan(0.45)
    expect(closest(5, 1)).toBeGreaterThan(0.25)
    // Every second id: one of two burrows spawning in turn.
    expect(closest(3, 2)).toBeGreaterThan(0.25)
  })

  it('use the whole trail over a crowd', () => {
    const lanes = Array.from({ length: 100 }, (_, id) => laneOf(id)).sort((a, b) => a - b)
    expect(lanes[0]!).toBeLessThan(-0.95)
    expect(lanes[99]!).toBeGreaterThan(0.95)
    for (let i = 1; i < 100; i++) expect(lanes[i]! - lanes[i - 1]!).toBeLessThan(0.06)
  })

  it('leave every species inside a trail one cell wide, the broad ones nearest the middle', () => {
    const feet = (kind: InsectId): number => INSECT_HALF_SPAN[kind] * INSECTS[kind].size
    const spread = (kind: InsectId): number => laneSpread(kind, INSECTS[kind].size)
    for (const kind of INSECT_IDS) {
      expect(spread(kind)).toBeGreaterThan(0)
      expect(spread(kind) + feet(kind)).toBeLessThanOrEqual(0.5)
    }
    // Ordered by the roster's own sizes, so a resized species needs no edit here: the broader, the nearer
    // the middle, and the narrowest walks right up to the margin.
    const byFeet = [...INSECT_IDS].sort((a, b) => feet(a) - feet(b))
    for (let i = 1; i < byFeet.length; i++) {
      expect(spread(byFeet[i]!)).toBeLessThanOrEqual(spread(byFeet[i - 1]!))
    }
    expect(spread(byFeet.at(-1)!)).toBeLessThan(spread(byFeet[0]!))
    expect(spread(byFeet[0]!) + feet(byFeet[0]!)).toBeCloseTo(0.5 - LANE_MARGIN)
    // A bigger body of the same species leaves it less room.
    expect(laneSpread('ant', 0.6)).toBeLessThan(laneSpread('ant', 0.4))
  })

  it('fan out from the burrow over the first cells', () => {
    expect(laneFan(0)).toBe(0)
    expect(laneFan(-1)).toBe(0)
    expect(laneFan(LANE_FAN_CELLS)).toBe(1)
    expect(laneFan(40)).toBe(1)
    let last = 0
    for (let w = 0; w <= LANE_FAN_CELLS; w += 0.05) {
      expect(laneFan(w)).toBeGreaterThanOrEqual(last)
      last = laneFan(w)
    }
  })
})

describe('laneOffset', () => {
  const out = { x: 0, y: 0 }
  // North, east, south, west as (dx, dy), and the side to the right of each.
  const right = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const

  it('is straight across the route on a straight stretch, to the right for a positive lane', () => {
    for (const heading of [0, 1, 2, 3] as Heading[]) {
      for (const progress of [0, 0.3, 0.5, 0.8, 1]) {
        laneOffset(out, 0.2, heading, heading, heading, progress, false)
        expect(out.x).toBeCloseTo(right[heading]![0] * 0.2)
        expect(out.y).toBeCloseTo(right[heading]![1] * 0.2)
        laneOffset(out, -0.2, -1, heading, -1, progress, false)
        expect(out.x).toBeCloseTo(right[heading]![0] * -0.2)
        expect(out.y).toBeCloseTo(right[heading]![1] * -0.2)
      }
    }
  })

  it('walks a line parallel to both legs of a corner, and meets itself at the corner', () => {
    // East, then south: the corner is the origin. A positive lane is the inside of this turn.
    for (const side of [0.25, -0.25]) {
      for (let p = 0.5; p <= 1; p += 0.05) {
        laneOffset(out, side, 1, 1, 2, p, false)
        // Still `side` south of the first leg, however far the turn has come.
        expect(out.y).toBeCloseTo(side)
      }
      for (let p = 0; p <= 0.5; p += 0.05) {
        laneOffset(out, side, 1, 2, 2, p, false)
        // Already `side` west of the second leg.
        expect(out.x).toBeCloseTo(-side)
      }
      const before = { ...laneOffset(out, side, 1, 1, 2, 1, false) }
      const after = { ...laneOffset(out, side, 1, 2, 2, 0, false) }
      expect(before.x).toBeCloseTo(after.x)
      expect(before.y).toBeCloseTo(after.y)
      expect(before.x).toBeCloseTo(-side)
      expect(before.y).toBeCloseTo(side)
    }
  })

  it('never walks an insect backwards through a corner, on the inside or the outside', () => {
    for (const side of [0.3, -0.3]) {
      let lastX = -Infinity
      for (let p = 0; p <= 1.0001; p += 0.02) {
        // Along the first leg the sim's x runs from -1 to 0.
        const x = p - 1 + laneOffset(out, side, 1, 1, 2, p, false).x
        expect(x).toBeGreaterThanOrEqual(lastX)
        lastX = x
      }
      let lastY = -Infinity
      for (let p = 0; p <= 1.0001; p += 0.02) {
        const y = p + laneOffset(out, side, 1, 2, 2, p, false).y
        expect(y).toBeGreaterThanOrEqual(lastY)
        lastY = y
      }
    }
  })

  it('closes in on the apple over the last step', () => {
    laneOffset(out, 0.2, 1, 1, -1, 0, true)
    expect(out.y).toBeCloseTo(0.2)
    laneOffset(out, 0.2, 1, 1, -1, 1, true)
    expect(out.y).toBeCloseTo(0.05)
    expect(out.x).toBeCloseTo(0)
  })
})

describe('health bars', () => {
  it('never show for an insect that any single hit kills, at full health, or dead', () => {
    expect(barStrength(8, 5, 0, 10)).toBe(0)
    expect(barStrength(10, 5, 0, 10)).toBe(0)
    expect(barStrength(27, 27, 0, 10)).toBe(0)
    expect(barStrength(27, 0, 0, 10)).toBe(0)
  })

  it('show in full right after damage, fade at the end, and are gone after BAR_SECONDS', () => {
    expect(barStrength(27, 17, 0, 10)).toBe(1)
    expect(barStrength(27, 17, BAR_SECONDS - BAR_FADE_SECONDS, 10)).toBeCloseTo(1)
    const fading = barStrength(27, 17, BAR_SECONDS - BAR_FADE_SECONDS / 2, 10)
    expect(fading).toBeCloseTo(0.5)
    expect(barStrength(27, 17, BAR_SECONDS, 10)).toBe(0)
    expect(barStrength(27, 17, 60, 10)).toBe(0)
    // Never raised at all (first sight of a wounded insect).
    expect(barStrength(27, 17, Infinity, 10)).toBe(0)
  })

  it('are raised by a cloud or a fire only on the sturdy', () => {
    expect(zoneRaisesBar(STURDY_HITS * 10, 10)).toBe(false)
    expect(zoneRaisesBar(STURDY_HITS * 10 + 1, 10)).toBe(true)
  })

  it('take the weakest blow from the plants that deal one', () => {
    const blows: number[] = []
    for (const id of PLANT_IDS) {
      for (const { attack } of PLANTS[id].tiers) {
        if (attack.kind === 'line' || attack.kind === 'ring') blows.push(attack.damage)
      }
    }
    expect(blows.length).toBeGreaterThan(0)
    expect(weakestHit(PLANTS)).toBe(Math.min(...blows))
  })

  it('take it over every tier, not the first alone: a later tier may strike lighter and faster', () => {
    const defs = structuredClone(TEST_DEFS)
    const first = weakestHit(defs.plants)
    defs.plants.coilvine.tiers[2]!.attack = { kind: 'ring', damage: first / 4, interval: 0.3, targets: 1 }
    expect(weakestHit(defs.plants)).toBe(first / 4)
    // A slow field and a wall deal no blow at any tier.
    defs.plants.gumweed.tiers[1]!.attack = { kind: 'slow', radius: 2, factor: 0.01 }
    expect(weakestHit(defs.plants)).toBe(first / 4)
  })
})

describe('emergeScale', () => {
  it('grows from small to full over the first half cell', () => {
    expect(emergeScale(0)).toBeCloseTo(0.45)
    expect(emergeScale(0.25)).toBeGreaterThan(0.45)
    expect(emergeScale(0.5)).toBe(1)
    expect(emergeScale(20)).toBe(1)
  })
})

describe('the apple', () => {
  it('is calm and looks nowhere on an empty field', () => {
    const world = createWorld(FIRST, 1, TEST_DEFS)
    const pose = fillApplePose(newApplePose(), world, 1, upright, 0)
    expect([pose.lookX, pose.lookY, pose.fear, pose.flinch]).toEqual([0, 0, 0, 0])
    expect(pose.bitesLeft).toBe(world.level.appleBites)
    expect(pose.maxBites).toBe(world.level.appleBites)
  })

  it('looks at the nearest insect and fears it only when it is close', () => {
    const world = createWorld(FIRST, 1, TEST_DEFS)
    step(world, [{ type: 'call' }])
    expect(world.insects.length).toBe(1)
    const pose = fillApplePose(newApplePose(), world, 1, upright, 0)
    // The burrow is straight to the left of the apple on First Furrow.
    expect(pose.lookX).toBeCloseTo(-1)
    expect(pose.lookY).toBeCloseTo(0)
    expect(pose.fear).toBe(0)
    // Transposed, the same insect is straight above.
    const turned = fillApplePose(newApplePose(), world, 1, flipped, 0)
    expect(turned.lookX).toBeCloseTo(0)
    expect(turned.lookY).toBeCloseTo(-1)

    while (world.insects[0]!.x < world.level.apple.x - 1) step(world)
    const close = fillApplePose(newApplePose(), world, 1, upright, 0.4)
    expect(close.fear).toBeGreaterThan(0.5)
    expect(close.flinch).toBe(0.4)
  })

  it('fear rises from nothing at three cells to full when the insect is on it', () => {
    expect(fearAt(FEAR_RANGE)).toBe(0)
    expect(fearAt(10)).toBe(0)
    expect(fearAt(2)).toBeGreaterThan(fearAt(2.5))
    expect(fearAt(0.5)).toBe(1)
    expect(fearAt(0)).toBe(1)
  })
})

describe('the poses of the full game', () => {
  const flat: Camera = { cell: 40, originX: 0, originY: 0, cols: 9, rows: 9, transposed: false }
  const turned: Camera = { ...flat, transposed: true }

  it('takes an aim between two screen points, so a turned board turns it too', () => {
    // A target one cell east on the grid: to the right on a flat board, down the screen on a turned one.
    expect(screenAngle(flat, 1.5, 1.5, 2.5, 1.5)).toBeCloseTo(0)
    expect(screenAngle(turned, 1.5, 1.5, 2.5, 1.5)).toBeCloseTo(Math.PI / 2)
    expect(screenAngle(flat, 1.5, 1.5, 1.5, 1.5)).toBe(0)
  })

  it('aims a shot or a burr plant at where its blow went, a line plant along its arm', () => {
    const pose = newPlantPose()
    const shot = plant({ kind: 'scatterpod', lastAttackTick: 100, lastArm: -1 })
    const aim = { x: 0.5, y: 3.5 }
    // Straight south of it on the grid: down a flat board, right on a turned one.
    expect(fillPlantPose(pose, shot, 102, 0, flat, 0, aim).attackAngle).toBeCloseTo(Math.PI / 2)
    expect(fillPlantPose(pose, shot, 102, 0, turned, 0, aim).attackAngle).toBeCloseTo(0)
    // With no aim known it strikes all the same, pointing nowhere in particular.
    const blind = fillPlantPose(pose, shot, 102, 0, flat, 0, null)
    expect(blind.attack).toBeGreaterThan(0)
    expect(blind.attackAngle).toBe(0)
  })

  it('draws back while its cooldown runs: ready 0 just after a blow, 1 when it can strike again', () => {
    expect(readyShare(0, 120)).toBe(1)
    expect(readyShare(120, 120)).toBe(0)
    expect(readyShare(30, 120)).toBeCloseTo(0.75)
    expect(readyShare(500, 120)).toBe(0)
    expect(readyShare(10, 0)).toBe(1)
    const pose = newPlantPose()
    expect(
      fillPlantPose(pose, plant({ kind: 'arrowleaf', cooldown: 60 }), 50, 0, flat, 0, null, 120).ready,
    ).toBe(0.5)
  })

  it('shrinks a burr by the wear it has left, and keeps one that never wears off whole', () => {
    expect(burrShare(insect())).toBe(0)
    expect(burrShare(insect({ burr: 2, burrLeft: 6, burrTotal: 12 }))).toBe(0.5)
    expect(burrShare(insect({ burr: 2, burrLeft: -1, burrTotal: 0 }))).toBe(1)
    expect(burrShare(insect({ burr: 2, burrLeft: 40, burrTotal: 12 }))).toBe(1)
    const pose = newInsectPose()
    expect(fillInsectPose(pose, insect({ burr: 2, burrLeft: 3, burrTotal: 12 }), 0, flat).burr).toBe(0.25)
  })

  it('limps only on the sim’s word', () => {
    const pose = newInsectPose()
    expect(fillInsectPose(pose, insect({ hp: 1 }), 0, flat).limping).toBe(false)
    expect(fillInsectPose(pose, insect(), 0, flat, true).limping).toBe(true)
  })
})
