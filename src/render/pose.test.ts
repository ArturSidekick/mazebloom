import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { TICK_RATE } from '../sim/constants.ts'
import { createWorld, step } from '../sim/index.ts'
import type { Insect, Plant } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import {
  ATTACK_SECONDS,
  FEAR_RANGE,
  POP_SECONDS,
  TURN_SECONDS,
  angleDelta,
  easeAngle,
  emergeScale,
  fearAt,
  fillApplePose,
  fillInsectPose,
  fillPlantPose,
  newApplePose,
  newInsectPose,
  newPlantPose,
  plantPhase,
} from './pose.ts'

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
    const world = createWorld(LEVELS[0]!)
    const pose = fillApplePose(newApplePose(), world, 1, upright, 0)
    expect([pose.lookX, pose.lookY, pose.fear, pose.flinch]).toEqual([0, 0, 0, 0])
    expect(pose.bitesLeft).toBe(world.level.appleBites)
    expect(pose.maxBites).toBe(world.level.appleBites)
  })

  it('looks at the nearest insect and fears it only when it is close', () => {
    const world = createWorld(LEVELS[0]!)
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
