/**
 * Wilt and the active plant (index.ts, "Words": an active plant is rooting === 0 && wilt === 0; step g's
 * timers; interaction rows 7 to 14). A plant is wilted by a snip or a stench; these tests set the wilt
 * by hand, or through raiseWilt, the one way both of those set it, so they hold whatever wilts a plant.
 *
 * Insects are parked by hand: an insect whose `from` and `to` are one cell stays on that cell's centre
 * while its progress runs up, so a test can say exactly where everyone stands when a plant looks.
 */
import { describe, expect, it } from 'vitest'
import { raiseWilt } from './abilities.ts'
import { secondsToTicks } from './constants.ts'
import { TEST_RULES, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only, runUntil } from './testkit.ts'
import type { Command, Insect, LevelDef, PlantId, SimEvent, World } from './types.ts'

const TRAY: PlantId[] = ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'scatterpod', 'hitchburr']
const ROOTING = secondsToTicks(TEST_RULES.rootingSeconds)

/** A 12 x 7 bed: the burrow on the left of row 3, the apple on its right; the trail is row 3. */
const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(
    [
      '............',
      '............',
      '............',
      'E..........A',
      '............',
      '............',
      '............',
    ],
    { plants: TRAY, startDew: 5000, ...over },
  )

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/** Plants placed in calm (ready at once), then the wave called: its spacing-0 insects stand at the burrow. */
function arena(plants: [PlantId, number, number][], groups: string[], over: Partial<LevelDef> = {}): World {
  const world = createWorld(bed({ waves: [wave(...groups)], ...over }))
  step(world, [...plants.map(([kind, x, y]) => place(kind, x, y)), { type: 'call' }])
  expect(only(world.events, 'rejected')).toEqual([])
  world.events.length = 0
  return world
}

/** Parks insect `i` (index into world.insects) on the centre of (x, y). */
function park(world: World, i: number, x: number, y: number): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = cell
  insect.to = cell
  insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  return insect
}

/** One step; returns its events. Parked insects are held where they are (their progress kept at 0). */
function tick(world: World, commands: Command[] = []): SimEvent[] {
  for (const insect of world.insects) if (insect.from === insect.to) insect.progress = 0
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

describe('wilt: a wilted plant blocks and neither attacks nor slows (rows 9, 12)', () => {
  it('a wilted attacker does not attack; its cooldown keeps running; it attacks on the tick the wilt ends', () => {
    const world = arena([['lancegrass', 5, 2]], ['1S@0'])
    park(world, 0, 5, 4)
    const lance = world.plants[0]!
    lance.wilt = lance.wiltTotal = 30
    lance.cooldown = 20
    // A wilt of D ticks costs the plant D - 1 attack checks: it runs down before the check.
    for (let t = 1; t < 30; t++) {
      expect(only(tick(world), 'attack')).toEqual([])
      expect(lance.wilt).toBe(30 - t)
      expect(lance.cooldown).toBe(Math.max(0, 20 - t))
    }
    expect(only(tick(world), 'attack')).toHaveLength(1)
    expect(lance.wilt).toBe(0)
    expect(lance.wiltTotal).toBe(30)
  })

  it('a wilted plant still blocks: it stands on its cell and the trail goes round it', () => {
    const world = arena([['bramblet', 5, 2]], ['1S@0'])
    step(world, [{ type: 'grow', x: 5, y: 2, into: 'lancegrass' }])
    const lance = world.plants[0]!
    lance.wilt = 600
    const cell = 2 * world.cols + 5
    expect(world.walkable[cell]).toBe(0)
    expect(world.plantAt[cell]).toBe(lance.id)
    tick(world)
    expect(world.walkable[cell]).toBe(0)
  })

  it('a wilted Gumweed slows nobody, and slows again from the tick after its wilt ran out (row 12)', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'])
    const ant = park(world, 0, 5, 3)
    tick(world)
    expect(ant.slow).toBe(0.5)
    const gum = world.plants[0]!
    gum.wilt = gum.wiltTotal = 3
    for (let t = 0; t < 3; t++) {
      tick(world)
      expect(ant.slow).toBe(1)
    }
    expect(gum.wilt).toBe(0)
    tick(world)
    expect(ant.slow).toBe(0.5)
  })

  it('a wilted attacker that throws burrs sticks none', () => {
    const world = arena([['hitchburr', 5, 2]], ['1A@0'])
    park(world, 0, 5, 3)
    world.plants[0]!.wilt = 10
    for (let t = 0; t < 9; t++) expect(only(tick(world), 'burred')).toEqual([])
    expect(only(tick(world), 'burred')).toHaveLength(1)
  })
})

describe('wilt + rooting: two clocks, both run every battle tick (row 8)', () => {
  it('a plant placed mid-wave and wilted for longer than it roots attacks when the wilt ends', () => {
    const world = arena([], ['1S@0'])
    park(world, 0, 5, 4)
    tick(world, [place('lancegrass', 5, 2)])
    const lance = world.plants[0]!
    expect(lance.rooting).toBe(ROOTING - 1)
    lance.wilt = lance.wiltTotal = ROOTING + 20
    for (let t = 1; t < ROOTING + 20; t++) {
      expect(only(tick(world), 'attack')).toEqual([])
      expect(lance.rooting).toBe(Math.max(0, ROOTING - 1 - t))
      expect(lance.wilt).toBe(ROOTING + 20 - t)
    }
    expect(only(tick(world), 'attack')).toHaveLength(1)
  })

  it('a wilt shorter than the rooting costs nothing: it attacks when rooted', () => {
    const world = arena([], ['1S@0'])
    park(world, 0, 5, 4)
    tick(world, [place('lancegrass', 5, 2)])
    const lance = world.plants[0]!
    lance.wilt = lance.wiltTotal = 10
    // Placed on tick T, it first attacks in the battle of tick T + ROOTING - 1, wilt or not.
    for (let t = 1; t < ROOTING - 1; t++) expect(only(tick(world), 'attack')).toEqual([])
    expect(lance.wilt).toBe(0)
    expect(only(tick(world), 'attack')).toHaveLength(1)
  })
})

describe('two wilts never add up: the longer remains (row 7)', () => {
  it('raiseWilt keeps the longer wilt and says whether it raised it', () => {
    const world = arena([['lancegrass', 5, 2]], ['1A@0'])
    const lance = world.plants[0]!
    expect(raiseWilt(world, lance, 6)).toBe(true)
    expect([lance.wilt, lance.wiltTotal]).toEqual([360, 360])
    expect(raiseWilt(world, lance, 3)).toBe(false)
    expect([lance.wilt, lance.wiltTotal]).toEqual([360, 360])
    // Equal is not longer.
    expect(raiseWilt(world, lance, 6)).toBe(false)
    expect(raiseWilt(world, lance, 10)).toBe(true)
    expect([lance.wilt, lance.wiltTotal]).toEqual([600, 600])
    // A shorter wilt raises one that has run down below it, and its total is the new one.
    lance.wilt = 100
    expect(raiseWilt(world, lance, 3)).toBe(true)
    expect([lance.wilt, lance.wiltTotal]).toEqual([180, 180])
  })

  it('walls never wilt', () => {
    const world = arena([['bramblet', 5, 2]], ['1A@0'])
    const wall = world.plants[0]!
    expect(raiseWilt(world, wall, 6)).toBe(false)
    expect([wall.wilt, wall.wiltTotal]).toEqual([0, 0])
  })

  it('a slow plant and a rooting plant are attackers: both can be wilted', () => {
    const world = arena([['gumweed', 5, 2]], ['1A@0'])
    tick(world, [place('lancegrass', 7, 2)])
    expect(raiseWilt(world, world.plants[0]!, 1)).toBe(true)
    expect(world.plants[1]!.rooting).toBeGreaterThan(0)
    expect(raiseWilt(world, world.plants[1]!, 1)).toBe(true)
  })
})

describe('wilt + upgrade or grow (rows 11, 18)', () => {
  it('upgrading a wilted plant mid-wave does not cure it, and it roots; its haste runs on untouched', () => {
    const world = arena([['lancegrass', 5, 2]], ['1A@0'])
    const lance = world.plants[0]!
    lance.wilt = lance.wiltTotal = 300
    lance.haste = lance.hasteTotal = 100
    lance.hasteRate = 2
    const events = tick(world, [{ type: 'upgrade', x: 5, y: 2 }])
    expect(only(events, 'upgraded')).toHaveLength(1)
    expect(lance.tier).toBe(2)
    expect(lance.wilt).toBe(299)
    expect(lance.wiltTotal).toBe(300)
    expect(lance.rooting).toBe(ROOTING - 1)
    expect([lance.haste, lance.hasteRate, lance.hasteTotal]).toEqual([99, 2, 100])
  })

  it('a wall is never wilted, so a plant just grown from one starts unwilted and unhasted', () => {
    const world = arena([['bramblet', 5, 2]], ['1A@0'])
    tick(world, [{ type: 'grow', x: 5, y: 2, into: 'lancegrass' }])
    const lance = world.plants[0]!
    expect(lance.kind).toBe('lancegrass')
    expect([lance.wilt, lance.haste, lance.hasteRate]).toEqual([0, 0, 1])
  })
})

describe('wilt + shots in the air (row 13)', () => {
  it('a pod already fired still lands after its plant wilts', () => {
    const world = arena([['scatterpod', 8, 0]], ['3A@0'])
    for (let i = 0; i < 3; i++) park(world, i, 8, 3)
    const fired = only(tick(world), 'attack')
    expect(fired).toHaveLength(1)
    const shot = fired[0]!.shot
    expect(shot).toBeGreaterThanOrEqual(0)
    world.plants[0]!.wilt = 1000
    let landed: SimEvent[] = []
    runUntil(world, (_, events) => {
      landed = only(events, 'burst').filter((b) => b.shot === shot)
      return landed.length > 0
    })
    expect(landed).toHaveLength(1)
  })
})

describe('wilt and haste + calm or win (row 14)', () => {
  const stretch = (plant: World['plants'][number]) => {
    plant.cooldown = plant.rooting = plant.rootingTotal = 5000
    plant.wilt = plant.wiltTotal = 5000
    plant.haste = plant.hasteTotal = 5000
    plant.hasteRate = 2
  }

  it('a calm clears every plant timer, the haste rate included; the totals stay', () => {
    const world = arena([['lancegrass', 5, 0]], ['1R@0'], { waves: [wave('1R@0'), wave('1R@0')] })
    const lance = world.plants[0]!
    stretch(lance)
    runUntil(world, (w) => w.phase === 'calm')
    expect(lance).toMatchObject({ cooldown: 0, rooting: 0, wilt: 0, haste: 0, hasteRate: 1 })
    expect(lance).toMatchObject({ rootingTotal: 5000, wiltTotal: 5000, hasteTotal: 5000 })
  })

  it('a win clears nothing: the timers stay as they were on the last tick', () => {
    const world = arena([['lancegrass', 5, 0]], ['1R@0'])
    const lance = world.plants[0]!
    stretch(lance)
    const ticks = runUntil(world, (w) => w.phase === 'won')
    expect(lance).toMatchObject({
      wilt: 5000 - ticks,
      haste: 5000 - ticks,
      hasteRate: 2,
      rooting: 5000 - ticks,
    })
  })
})
