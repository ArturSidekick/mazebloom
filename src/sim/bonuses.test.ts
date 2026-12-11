import { describe, expect, it } from 'vitest'
import { TICK_RATE } from './constants.ts'
import { TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { checkBonus, step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { BonusId, Command, LevelDef, World } from './types.ts'

const CALL: Command = { type: 'call' }
const COOLDOWN = TEST_RULES.bonusCooldownSeconds * TICK_RATE
const drop = (bonus: BonusId, x: number, y = 0): Command => ({ type: 'bonus', bonus, x, y })

/** One row, 15 steps: a Shield Bug needs almost 19 s, long enough to outlast any zone. */
const long = (insects = '1S', over: Partial<LevelDef> = {}) =>
  drawLevel(['E..............A'], { waves: [wave(insects), wave('1A')], ...over })

/** Calls the wave and steps until the first insect's centre has reached `x`. */
function walkTo(world: World, x: number): void {
  step(world, [CALL])
  runUntil(world, (w) => w.insects[0]!.x >= x)
  world.events.length = 0
}

describe('checkBonus reasons, in order', () => {
  const refused = (reason: string, x: number, y: number, radius = 0, cells: number[] = []) => ({
    ok: false,
    reason,
    x,
    y,
    radius,
    cells,
    plants: [],
    cured: [],
    insect: -1,
  })

  it('over (beats tray)', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    world.phase = 'lost'
    expect(checkBonus(world, 'fire', 1, 1)).toEqual(refused('over', 1.5, 1.5))
  })

  it('tray: the level does not offer the bonus (beats bounds)', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    expect(checkBonus(world, 'fire', -1, 0).reason).toBe('tray')
    step(world, [CALL])
    expect(checkBonus(world, 'fire', 1, 1)).toEqual(refused('tray', 1.5, 1.5))
  })

  it('bounds: outside the field (beats calm), and like over and tray it reports no shape', () => {
    const world = createWorld(long())
    expect(checkBonus(world, 'spray', 16, 0)).toEqual(refused('bounds', 16.5, 0.5))
    expect(checkBonus(world, 'fire', -1, 0)).toEqual(refused('bounds', -0.5, 0.5))
    expect(checkBonus(world, 'spray', 0, -1).reason).toBe('bounds')
    expect(checkBonus(world, 'fire', 2.5, 0).reason).toBe('bounds')
    step(world, [CALL])
    expect(checkBonus(world, 'spray', 0, 1).reason).toBe('bounds')
  })

  it('calm: bonuses are for bugs (beats charges); the shape is still previewed', () => {
    const world = createWorld(long())
    world.charges.spray = 0
    expect(checkBonus(world, 'spray', 5, 0)).toEqual(refused('calm', 5.5, 0.5, 1.75))
    expect(checkBonus(world, 'fire', 5, 0)).toEqual(refused('calm', 5.5, 0.5, 0, [5, 6, 4, 7, 3, 8, 2, 9, 1]))
  })

  it('charges: none left (beats cooldown)', () => {
    const world = createWorld(long())
    run(world, 1, [CALL, drop('fire', 5)])
    expect(world.bonusCooldown).toBeGreaterThan(0)
    expect(checkBonus(world, 'fire', 5, 0).reason).toBe('charges')
    run(world, COOLDOWN)
    expect(checkBonus(world, 'fire', 5, 0).reason).toBe('charges')
  })

  it('cooldown: the shared cooldown is running (beats target)', () => {
    const world = createWorld(long())
    run(world, 1, [CALL, drop('spray', 5)])
    expect(checkBonus(world, 'spray', 5, 0).reason).toBe('cooldown')
    expect(checkBonus(world, 'fire', 5, 0).reason).toBe('cooldown')
    world.walkable.fill(0)
    expect(checkBonus(world, 'fire', 5, 0).reason).toBe('cooldown')
  })

  it('target: no walkable cell to burn (cannot happen on a sound level; the grid is emptied by hand)', () => {
    const world = createWorld(long())
    step(world, [CALL])
    world.walkable.fill(0)
    expect(checkBonus(world, 'fire', 5, 0)).toEqual(refused('target', 5.5, 0.5))
    // A cloud needs nothing to stand on.
    expect(checkBonus(world, 'spray', 5, 0).ok).toBe(true)
  })

  it('a refused drop emits rejected and spends nothing', () => {
    const world = createWorld(long())
    step(world, [drop('spray', 5)])
    expect(world.events).toEqual([{ type: 'rejected', command: 'bonus', reason: 'calm', x: 5, y: 0 }])
    expect(world.charges).toEqual({ spray: 2, fire: 1 })
    expect(world.zones).toEqual([])
    expect(world.stats.bonusesUsed).toBe(0)
  })
})

describe('charges and the shared cooldown', () => {
  it('a drop spends one charge, starts the cooldown and creates a zone', () => {
    const world = createWorld(long())
    step(world, [CALL])
    world.events.length = 0
    expect(checkBonus(world, 'spray', 5, 0)).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 0.5,
      radius: 1.75,
      cells: [],
      plants: [],
      cured: [],
      insect: -1,
    })
    step(world, [drop('spray', 5)])
    expect(world.events).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'spray',
        zone: 0,
        x: 5.5,
        y: 0.5,
        radius: 1.75,
        cells: [],
        plants: [],
        cured: [],
      },
    ])
    // The zone and the cooldown have already lived through this tick's battle.
    expect(world.zones).toEqual([
      { id: 0, bonus: 'spray', x: 5.5, y: 0.5, radius: 1.75, cells: [], ttl: 359, duration: 360 },
    ])
    expect(world.charges).toEqual({ spray: 1, fire: 1 })
    expect(world.bonusCooldown).toBe(COOLDOWN - 1)
    expect(world.stats.bonusesUsed).toBe(1)
  })

  it('the cooldown is shared by every bonus and lasts exactly rules.bonusCooldownSeconds', () => {
    const world = createWorld(long())
    run(world, 1, [CALL])
    step(world, [drop('spray', 5)])
    for (let t = 1; t < COOLDOWN; t++) {
      expect(checkBonus(world, 'fire', 9, 0).reason, `${t} ticks after the drop`).toBe('cooldown')
      step(world, [drop('fire', 9)])
    }
    expect(world.charges.fire).toBe(1)
    expect(only(world.events, 'rejected')).toHaveLength(COOLDOWN - 1)
    expect(checkBonus(world, 'fire', 9, 0).ok).toBe(true)
    step(world, [drop('fire', 9)])
    expect(world.charges.fire).toBe(0)
    expect(world.zones.map((z) => z.id)).toEqual([0, 1])
  })

  it('charges run out', () => {
    const world = createWorld(long())
    run(world, COOLDOWN, [CALL, drop('spray', 5)])
    run(world, COOLDOWN, [drop('spray', 5)])
    expect(world.charges.spray).toBe(0)
    step(world, [drop('spray', 5)])
    expect(only(world.events, 'rejected')).toEqual([
      { type: 'rejected', command: 'bonus', reason: 'charges', x: 5, y: 0 },
    ])
    expect(world.stats.bonusesUsed).toBe(2)
  })
})

describe('Bug Spray', () => {
  it("hurts every insect whose centre is within the radius of the drop cell's centre, ignoring armour", () => {
    const world = createWorld(long())
    walkTo(world, 3)
    step(world, [drop('spray', 5)])
    const bug = world.insects[0]!
    let ticksInside = 0
    let sawOutsideBefore = false
    let sawOutsideAfter = false
    for (let t = 1; t < 360; t++) {
      const hp = bug.hp
      step(world)
      const inside = Math.abs(bug.x - 5.5) <= 1.75
      // 15 a second, a quarter a tick, straight through the Shield Bug's armour.
      expect(hp - bug.hp).toBe(inside ? 0.25 : 0)
      expect(bug.inSpray).toBe(inside)
      if (inside) ticksInside += 1
      else if (bug.x < 5.5) sawOutsideBefore = true
      else sawOutsideAfter = true
    }
    expect(sawOutsideBefore && sawOutsideAfter).toBe(true)
    // The chord is 3.5 cells and the bug walks 0.8 cells a second.
    expect(Math.abs(ticksInside - (3.5 / 0.8) * 60)).toBeLessThanOrEqual(1)
    expect(bug.hp).toBe(120 - ticksInside * 0.25)
  })

  it('drifts over walls: the radius ignores what is in the way', () => {
    const world = createWorld(drawLevel(['E...', '###.', 'A...'], { waves: [wave('1S')] }))
    step(world, [CALL, drop('spray', 0, 2)])
    // The bug is on the burrow, two cells from the drop as the crow flies, a rock in between.
    expect(world.insects[0]!.inSpray).toBe(false)
    expect(world.insects[0]!.hp).toBe(120)
    // One cell nearer, on the rock itself: a cloud needs no ground, and reaches over the wall.
    const reach = createWorld(drawLevel(['E...', '###.', 'A...'], { waves: [wave('1S')] }))
    step(reach, [CALL, drop('spray', 0, 1)])
    expect(reach.insects[0]!.inSpray).toBe(true)
    expect(reach.insects[0]!.hp).toBe(119.75)
  })

  it('lasts exactly its duration', () => {
    const world = createWorld(long())
    step(world, [CALL])
    run(world, 359, [drop('spray', 0)])
    expect(world.zones).toHaveLength(1)
    expect(world.zones[0]!.ttl).toBe(1)
    step(world)
    expect(world.zones).toEqual([])
  })

  it('does not stack: two clouds over one insect hurt like one', () => {
    const world = createWorld(long())
    step(world, [CALL, drop('spray', 1)])
    run(world, COOLDOWN - 1)
    step(world, [drop('spray', 2)])
    expect(world.zones).toHaveLength(2)
    const bug = world.insects[0]!
    for (let t = 0; t < 20; t++) {
      const hp = bug.hp
      step(world)
      expect(Math.abs(bug.x - 1.5) <= 1.75 && Math.abs(bug.x - 2.5) <= 1.75).toBe(true)
      expect(hp - bug.hp).toBe(0.25)
    }
  })

  it('a kill by spray pays the bounty and names its source', () => {
    const world = createWorld(long('1P'))
    step(world, [CALL, drop('spray', 0)])
    const dew = world.dew
    runUntil(world, (_w, events) => events.some((e) => e.type === 'died'))
    expect(only(world.events, 'died')).toEqual([
      { type: 'died', insect: 0, kind: 'aphid', x: expect.any(Number), y: 0.5, bounty: 1, source: 'spray' },
    ])
    // 8 hp at a quarter a tick: the 32nd tick of spray, the drop tick included.
    expect(world.tick).toBe(32)
    expect(world.dew).toBe(dew + 1 + 12)
  })
})

describe('Fire', () => {
  const open = () => createWorld(drawLevel(['E....', '.....', '.....', '.....', '....A']))

  it('burns the 9 nearest walkable cells, breadth first in N, E, S, W order from the drop cell', () => {
    const world = open()
    step(world, [CALL])
    expect(checkBonus(world, 'fire', 2, 2)).toEqual({
      ok: true,
      reason: null,
      x: 2.5,
      y: 2.5,
      radius: 0,
      cells: [12, 7, 13, 17, 11, 2, 8, 6, 14],
      plants: [],
      cured: [],
      insect: -1,
    })
    world.events.length = 0
    step(world, [drop('fire', 2, 2)])
    expect(world.events).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'fire',
        zone: 0,
        x: 2.5,
        y: 2.5,
        radius: 0,
        cells: [12, 7, 13, 17, 11, 2, 8, 6, 14],
        plants: [],
        cured: [],
      },
    ])
    expect(world.zones).toEqual([
      {
        id: 0,
        bonus: 'fire',
        x: 2.5,
        y: 2.5,
        radius: 0,
        cells: [12, 7, 13, 17, 11, 2, 8, 6, 14],
        ttl: 239,
        duration: 240,
      },
    ])
  })

  it('measures by walking distance, so it follows the trail around rocks and plants', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    step(world, [CALL])
    world.charges.fire = 1
    // West of the rock fence: (5,2) is two cells away as the crow flies but is not reached; (4,1), the gap, is.
    expect(checkBonus(world, 'fire', 3, 2).cells).toEqual([21, 12, 30, 20, 3, 13, 11, 39, 29])

    const lane = createWorld(long())
    run(lane, 1, [CALL])
    expect(checkBonus(lane, 'fire', 5, 0).cells).toEqual([5, 6, 4, 7, 3, 8, 2, 9, 1])
    expect(checkBonus(lane, 'fire', 0, 0).cells).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('does not spread through plants, and burns fewer cells when there are no more to reach', () => {
    const world = createWorld(drawLevel(['E.....', '......', '.....A']))
    run(world, 1, [
      { type: 'place', plant: 'bramblet', x: 2, y: 0 },
      { type: 'place', plant: 'bramblet', x: 2, y: 1 },
      CALL,
    ])
    expect(world.plants).toHaveLength(2)
    // (3,0) is two cells east of the drop, but the way there leads round the hedge: too far.
    expect(checkBonus(world, 'fire', 1, 0).cells).toEqual([1, 7, 0, 13, 6, 14, 12, 15, 9])
    const tiny = createWorld(drawLevel(['E..A']))
    run(tiny, 1, [CALL])
    expect(checkBonus(tiny, 'fire', 1, 0).cells).toEqual([1, 2, 0, 3])
  })

  it('dropped on a cell that cannot burn, starts from the nearest walkable cell (ties: lowest index)', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    world.charges.fire = 1
    run(world, 1, [{ type: 'place', plant: 'bramblet', x: 1, y: 7 }, CALL])
    // The rock (4,2) touches (4,1), (3,2) and (5,2): cell 13 is the lowest index.
    const onRock = checkBonus(world, 'fire', 4, 2)
    // x, y stay on the drop cell; cells[0] says where the fire really starts.
    expect(onRock).toMatchObject({ ok: true, x: 4.5, y: 2.5 })
    expect(onRock.cells[0]).toBe(13)
    expect(onRock.cells).toHaveLength(9)
    // The rock (4,6) has rock above and below: west (3,6) = 57 beats east (5,6) = 59.
    expect(checkBonus(world, 'fire', 4, 6).cells[0]).toBe(57)
    // A plant cannot burn either: (1,7) snaps north to (1,6).
    expect(checkBonus(world, 'fire', 1, 7)).toMatchObject({ x: 1.5, y: 7.5 })
    expect(checkBonus(world, 'fire', 1, 7).cells[0]).toBe(6 * 9 + 1)
    world.events.length = 0
    step(world, [drop('fire', 4, 2)])
    expect(only(world.events, 'bonusUsed')[0]).toMatchObject({ x: 4.5, y: 2.5, cells: onRock.cells })
    expect(world.zones[0]).toMatchObject({ x: 4.5, y: 2.5, cells: onRock.cells })
  })

  it('burns insects in its cells, sets them ablaze, and the afterburn runs its course once they leave', () => {
    const world = createWorld(long())
    walkTo(world, 8)
    // Cells 0 to 8 burn; the bug is in the last of them.
    step(world, [drop('fire', 4)])
    const cells = world.zones[0]!.cells
    expect([...cells].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    const bug = world.insects[0]!
    expect(bug).toMatchObject({ cell: 8, ablaze: 120, inFire: true, hp: 119.5 })

    let burning = 1
    let ablaze = 0
    for (let t = 0; t < 400; t++) {
      const before = { hp: bug.hp, ablaze: bug.ablaze }
      const fireAlive = world.zones.length > 0
      step(world)
      if (fireAlive && cells.includes(bug.cell)) {
        // 30 a second, half a tick, armour ignored.
        expect(before.hp - bug.hp).toBe(0.5)
        expect(bug.ablaze).toBe(120)
        expect(bug.inFire).toBe(true)
        expect(ablaze).toBe(0)
        burning += 1
      } else if (before.ablaze > 0) {
        expect(before.hp - bug.hp).toBeCloseTo(10 / 60, 12)
        expect(bug.ablaze).toBe(before.ablaze - 1)
        expect(bug.inFire).toBe(true)
        ablaze += 1
      } else {
        expect(before.hp - bug.hp).toBe(0)
        expect(bug.inFire).toBe(false)
      }
    }
    // It leaves cell 8 when its centre crosses x = 9, one cell (75 ticks) after the drop.
    expect(Math.abs(burning - 75)).toBeLessThanOrEqual(1)
    expect(ablaze).toBe(120)
    expect(bug.ablaze).toBe(0)
    expect(bug.hp).toBeCloseTo(120 - burning * 0.5 - 20, 9)
  })

  it('lasts exactly its duration, and an insect still inside when it dies down stays ablaze', () => {
    const world = createWorld(long())
    step(world, [CALL])
    const bug = world.insects[0]!
    bug.hp = 500
    run(world, 239, [drop('fire', 4)])
    expect(world.zones[0]!.ttl).toBe(1)
    step(world)
    expect(world.zones).toEqual([])
    expect(bug.ablaze).toBe(120)
    expect(bug.hp).toBe(500 - 240 * 0.5)
    run(world, 121)
    expect(bug.ablaze).toBe(0)
    expect(bug.hp).toBeCloseTo(500 - 120 - 20, 9)
  })

  it('does not stack: two fires on one cell burn like one', () => {
    const world = createWorld(long('1S', { bonuses: [{ id: 'fire', charges: 2 }] }))
    step(world, [CALL, drop('fire', 4)])
    run(world, COOLDOWN - 1)
    step(world, [drop('fire', 3)])
    expect(world.zones).toHaveLength(2)
    const bug = world.insects[0]!
    const hp = bug.hp
    run(world, 10)
    expect(hp - bug.hp).toBe(5)
  })

  it('spray and fire are different things and do add up', () => {
    const world = createWorld(long())
    step(world, [CALL, drop('fire', 4)])
    run(world, COOLDOWN - 1)
    step(world, [drop('spray', 2)])
    const bug = world.insects[0]!
    const hp = bug.hp
    step(world)
    expect(hp - bug.hp).toBe(0.75)
    expect([bug.inSpray, bug.inFire]).toEqual([true, true])
  })

  it('a kill by fire, or by the afterburn, names fire as its source', () => {
    const burnt = createWorld(long('1P'))
    step(burnt, [CALL, drop('fire', 0)])
    runUntil(burnt, (_w, events) => events.some((e) => e.type === 'died'))
    expect(only(burnt.events, 'died')[0]).toMatchObject({ insect: 0, bounty: 1, source: 'fire' })
    expect(burnt.tick).toBe(16)

    // A rove runs out of the fire's last cell and dies of the afterburn a moment later.
    const fled = createWorld(long('1R'))
    walkTo(fled, 8)
    const rove = fled.insects[0]!
    rove.hp = 100
    step(fled, [drop('fire', 4)])
    runUntil(fled, () => rove.cell === 9)
    expect(fled.zones[0]!.cells).not.toContain(9)
    expect(rove.ablaze).toBe(119)
    // Three more ticks of afterburn at a sixth each.
    rove.hp = 0.4
    runUntil(fled, (_w, events) => events.some((e) => e.type === 'died'))
    expect(rove.cell).toBe(9)
    expect(rove.ablaze).toBe(116)
    expect(only(fled.events, 'died')[0]).toMatchObject({ insect: 0, bounty: 2, source: 'fire' })
  })

  it('never harms plants', () => {
    const world = createWorld(drawLevel(['......', 'E....A']))
    run(world, 1, [{ type: 'place', plant: 'lancegrass', x: 2, y: 0 }, CALL])
    const plant = JSON.stringify({ ...world.plants[0], cooldown: 0, lastAttackTick: 0, lastArm: 0 })
    const version = world.gridVersion
    run(world, 240, [drop('fire', 2, 0)])
    expect(JSON.stringify({ ...world.plants[0], cooldown: 0, lastAttackTick: 0, lastArm: 0 })).toBe(plant)
    expect(world.gridVersion).toBe(version)
  })
})
