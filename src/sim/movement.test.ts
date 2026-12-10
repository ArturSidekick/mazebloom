import { describe, expect, it } from 'vitest'
import { TICK_RATE } from './constants.ts'
import { TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, SimEvent, World } from './types.ts'

const CALL: Command = { type: 'call' }
const ROOTING = TEST_RULES.rootingSeconds * TICK_RATE

/** One row, 12 steps from burrow to apple. */
const corridor = (insects = '1A') => drawLevel(['E...........A'], { waves: [wave(insects)] })
/** The same walk with a row to build on either side. */
const lane = (insects = '1A') =>
  drawLevel(['.............', 'E...........A', '.............'], { waves: [wave(insects)] })

const bitten = (_w: World, events: SimEvent[]) => events.some((e) => e.type === 'bite')

describe('spawning', () => {
  it('puts the insect on its entrance, facing its first step, and lets it move on that same tick', () => {
    const world = createWorld(corridor(), 5)
    step(world, [CALL])
    expect(world.insects).toHaveLength(1)
    const ant = world.insects[0]!
    expect(ant).toMatchObject({
      id: 0,
      kind: 'ant',
      hp: 27,
      maxHp: 27,
      from: 0,
      to: 1,
      heading: 1,
      cell: 0,
      slow: 1,
      ablaze: 0,
      inSpray: false,
      inFire: false,
      wave: 0,
      entrance: 0,
    })
    expect(ant.progress).toBeCloseTo(1.2 / 60, 12)
    expect(ant.x).toBeCloseTo(0.5 + 1.2 / 60, 12)
    expect(ant.y).toBe(0.5)
    expect(ant.walked).toBeCloseTo(1.2 / 60, 12)
    expect(ant.lane).toBeGreaterThanOrEqual(-1)
    expect(ant.lane).toBeLessThanOrEqual(1)
  })

  it('takes the first step by the step rule when the entrance heading is walled', () => {
    const world = createWorld(drawLevel(['E#...', '....A']))
    step(world, [CALL])
    // East is rock: north is off the field, east is not closer, south is.
    expect(world.insects[0]).toMatchObject({ from: 0, to: 5, heading: 2 })
  })

  it('gives each insect its own id and a lane drawn from the seeded rng', () => {
    const a = createWorld(corridor('3A@0.1'), 11)
    const b = createWorld(corridor('3A@0.1'), 11)
    const c = createWorld(corridor('3A@0.1'), 12)
    for (const w of [a, b, c]) run(w, 20, [CALL])
    expect(a.insects.map((i) => i.id)).toEqual([0, 1, 2])
    expect(a.insects.map((i) => i.lane)).toEqual(b.insects.map((i) => i.lane))
    expect(a.insects.map((i) => i.lane)).not.toEqual(c.insects.map((i) => i.lane))
    expect(new Set(a.insects.map((i) => i.lane)).size).toBe(3)
  })
})

describe('walking', () => {
  it('follows world.routes[entrance] cell for cell', () => {
    const world = createWorld(TEST_LEVELS[0]!)
    run(world, 1, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'bramblet', x: 4, y: 1 },
    ])
    const route = world.routes[0]!
    expect(route).toHaveLength(17)
    step(world, [CALL])
    const visited: number[] = []
    const steps: [number, number][] = []
    while (world.insects.some((i) => i.id === 0)) {
      const ant = world.insects.find((i) => i.id === 0)!
      if (visited.at(-1) !== ant.cell) visited.push(ant.cell)
      if (steps.at(-1)?.[1] !== ant.to) steps.push([ant.from, ant.to])
      // The centre is always on the segment between the two cell centres.
      const at = route.indexOf(ant.from)
      expect(route[at + 1]).toBe(ant.to)
      expect(ant.cell).toBe(ant.progress < 0.5 ? ant.from : ant.to)
      step(world)
    }
    expect(visited).toEqual(route)
    expect(steps).toEqual(route.slice(0, -1).map((cell, i) => [cell, route[i + 1]]))
  })

  it("follows each entrance's own route on a level with two", () => {
    const world = createWorld(TEST_LEVELS[2]!)
    run(world, 1, [
      { type: 'place', plant: 'bramblet', x: 0, y: 2 },
      { type: 'place', plant: 'bramblet', x: 6, y: 8 },
    ])
    // Wave 1 (index 1) sends ants from entrance 2 and roves from entrance 1; skip to it by hand.
    world.wave = 1
    step(world, [CALL])
    const seen: number[][] = [[], []]
    const leader: (number | undefined)[] = [undefined, undefined]
    for (let t = 0; t < 1200; t++) {
      for (const e of [0, 1]) {
        // The first insect out of each burrow, followed until it is gone.
        leader[e] ??= world.insects.find((i) => i.entrance === e)?.id
        const insect = world.insects.find((i) => i.id === leader[e])
        if (insect && seen[e]!.at(-1) !== insect.cell) seen[e]!.push(insect.cell)
      }
      step(world)
    }
    expect(seen[0]).toEqual(world.routes[0])
    expect(seen[1]).toEqual(world.routes[1])
  })

  it('is exact over a long walk: an ant at 1.2 cells/s covers 12 cells in 10 s, within one tick', () => {
    const world = createWorld(corridor())
    step(world, [CALL])
    const ticks = 1 + runUntil(world, bitten)
    expect(Math.abs(ticks - 10 * TICK_RATE)).toBeLessThanOrEqual(1)
  })

  it('is exact for every species', () => {
    for (const [code, speed] of [
      ['A', 1.2],
      ['R', 2.6],
      ['S', 0.8],
      ['P', 1.5],
    ] as const) {
      const world = createWorld(corridor(`1${code}`))
      step(world, [CALL])
      const ticks = 1 + runUntil(world, bitten)
      expect(Math.abs(ticks - (12 / speed) * TICK_RATE), code).toBeLessThanOrEqual(1)
    }
  })

  it('moves speed / 60 cells per tick and tracks x, y, cell and walked', () => {
    const world = createWorld(corridor('1R'))
    run(world, 30, [CALL])
    const rove = world.insects[0]!
    // 30 ticks at 2.6 cells/s = 1.3 cells.
    expect(rove.walked).toBeCloseTo(1.3, 9)
    expect(rove.x).toBeCloseTo(1.8, 9)
    expect(rove).toMatchObject({ from: 1, to: 2, cell: 1, y: 0.5 })
    expect(rove.progress).toBeCloseTo(0.3, 9)
    run(world, 5)
    // 35 ticks = 1.5167 cells: past the half-way point, so its centre is now in the next cell.
    expect(world.insects[0]!.cell).toBe(2)
  })

  it('carries the remainder over at a cell centre instead of stopping there', () => {
    const world = createWorld(corridor('1R'))
    // 24 ticks at 2.6 cells/s = 1.04 cells: one whole step and 0.04 of the next.
    run(world, 24, [CALL])
    const rove = world.insects[0]!
    expect(rove).toMatchObject({ from: 1, to: 2 })
    expect(rove.progress).toBeCloseTo(0.04, 9)
    expect(rove.x).toBeCloseTo(1.54, 9)
  })

  it('carries the remainder around a corner', () => {
    const world = createWorld(drawLevel(['E.#', '#.A'], { waves: [wave('1R')] }))
    run(world, 24, [CALL])
    const rove = world.insects[0]!
    expect(rove).toMatchObject({ from: 1, to: 4, heading: 2 })
    expect(rove.x).toBe(1.5)
    expect(rove.y).toBeCloseTo(0.54, 9)
  })
})

describe('Gumweed', () => {
  const gum = (x: number, y: number): Command => ({ type: 'place', plant: 'gumweed', x, y })

  it('halves the speed of an insect whose centre is within 1.5 cells of its centre', () => {
    const world = createWorld(lane())
    run(world, 1, [gum(3, 0)])
    step(world, [CALL])
    let slowTicks = 0
    let firstSlowX = -1
    let lastFreeX = -1
    while (world.insects.length > 0) {
      const ant = world.insects[0]!
      const before = { x: ant.x, y: ant.y, walked: ant.walked }
      step(world)
      if (world.insects.length === 0) break
      // Centre to centre: the plant's centre is (3.5, 0.5), the walk is along y = 1.5.
      const inAura = (before.x - 3.5) ** 2 + (before.y - 0.5) ** 2 <= 1.5 ** 2
      expect(ant.slow).toBe(inAura ? 0.5 : 1)
      expect(ant.walked - before.walked).toBeCloseTo(inAura ? 0.01 : 0.02, 12)
      if (inAura) {
        slowTicks += 1
        if (firstSlowX < 0) firstSlowX = before.x
      } else if (firstSlowX < 0) lastFreeX = before.x
    }
    // The aura cuts the walk where (x - 3.5)^2 + 1 = 2.25, so x = 3.5 -+ 1.118: a 2.236-cell chord.
    const edge = 3.5 - Math.sqrt(1.25)
    expect(lastFreeX).toBeLessThan(edge)
    expect(firstSlowX).toBeGreaterThanOrEqual(edge)
    expect(firstSlowX - lastFreeX).toBeCloseTo(0.02, 9)
    expect(Math.abs(slowTicks - (2 * Math.sqrt(1.25)) / 0.01)).toBeLessThanOrEqual(2)
  })

  it('makes the whole walk take longer by exactly the slowed stretch', () => {
    const world = createWorld(lane())
    run(world, 1, [gum(3, 0)])
    step(world, [CALL])
    const ticks = 1 + runUntil(world, bitten)
    // 2.236 cells at half speed cost 2.236 / 1.2 s more than the plain 10 s.
    expect(Math.abs(ticks - (600 + (2 * Math.sqrt(1.25) * 60) / 1.2))).toBeLessThanOrEqual(2)
  })

  it('does not stack: two Gumweeds over one insect still halve it once', () => {
    const world = createWorld(lane())
    run(world, 1, [gum(3, 0), gum(3, 2), gum(4, 0)])
    step(world, [CALL])
    const slows = new Set<number>()
    while (world.insects.length > 0) {
      slows.add(world.insects[0]!.slow)
      step(world)
    }
    expect([...slows].sort()).toEqual([0.5, 1])
  })

  it('is inactive while rooting, then slows', () => {
    const world = createWorld(lane('1S'))
    step(world, [CALL])
    // Wait until the bug is inside where the aura will be, with two seconds of aura still ahead.
    runUntil(world, (w) => w.insects[0]!.x >= 2.5)
    step(world, [gum(3, 0)])
    const bug = world.insects[0]!
    expect(bug.slow).toBe(1)
    for (let t = 1; t < ROOTING; t++) {
      step(world)
      expect(bug.slow, `tick ${t} after planting`).toBe(1)
    }
    step(world)
    expect(bug.slow).toBe(0.5)
    expect((bug.x - 3.5) ** 2 + 1).toBeLessThan(1.5 ** 2)
  })
})

describe('reaching the apple', () => {
  it("takes the insect's bites, removes it without bounty and counts a leak", () => {
    const world = createWorld(corridor())
    step(world, [CALL])
    const dew = world.dew
    runUntil(world, bitten)
    expect(only(world.events, 'bite')).toEqual([
      { type: 'bite', insect: 0, kind: 'ant', bites: 1, bitesLeft: 19 },
    ])
    expect(only(world.events, 'died')).toEqual([])
    expect(world.bites).toBe(19)
    expect(world.insects).toEqual([])
    expect(world.stats.leaks).toBe(1)
    expect(world.stats.kills).toBe(0)
    // Only the wave bonus was paid: no bounty for a bug that got through.
    expect(world.dew).toBe(dew + 12)
  })

  it('a Shield Bug takes three bites', () => {
    const world = createWorld(corridor('1S'))
    step(world, [CALL])
    runUntil(world, bitten)
    expect(world.bites).toBe(17)
  })

  it('never takes the apple below zero', () => {
    const world = createWorld({ ...corridor('1S'), appleBites: 2 })
    step(world, [CALL])
    runUntil(world, bitten)
    expect(only(world.events, 'bite')).toEqual([
      { type: 'bite', insect: 0, kind: 'shield', bites: 3, bitesLeft: 0 },
    ])
    expect(world.bites).toBe(0)
    expect(world.phase).toBe('lost')
  })

  it('losing ends the level at once: no wave bonus, later insects do not move, the tick still counts', () => {
    const level = { ...corridor('2A@0.5'), appleBites: 1 }
    const world = createWorld(level)
    step(world, [CALL])
    const dew = world.dew
    const steps = runUntil(world, bitten)
    expect(world.phase).toBe('lost')
    expect(world.events.slice(-2)).toEqual([
      { type: 'bite', insect: 0, kind: 'ant', bites: 1, bitesLeft: 0 },
      { type: 'lost', wave: 0 },
    ])
    expect(world.tick).toBe(1 + steps)
    expect(world.dew).toBe(dew)
    expect(world.insects.map((i) => i.id)).toEqual([1])
    expect(world.waveRemaining).toEqual([1])

    // The second ant is frozen mid-stride for good.
    const x = world.insects[0]!.x
    const tick = world.tick
    world.events.length = 0
    step(world, [CALL, { type: 'place', plant: 'bramblet', x: 1, y: 0 }])
    expect(world.tick).toBe(tick)
    expect(world.insects[0]!.x).toBe(x)
    expect(world.events).toEqual([
      { type: 'rejected', command: 'call', reason: 'over', x: -1, y: -1 },
      { type: 'rejected', command: 'place', reason: 'over', x: 1, y: 0 },
    ])
  })

  it('on the losing tick, insects behind the biter keep their place in the list', () => {
    const level = { ...corridor(), appleBites: 1 }
    level.waves = [wave('1A', '1R@1+3', '1A@1+4')]
    const world = createWorld(level)
    step(world, [CALL])
    runUntil(world, bitten)
    // The rove (id 1) overtook the first ant and bit; both ants are still listed, in id order.
    expect(only(world.events, 'bite')[0]!.insect).toBe(1)
    expect(world.insects.map((i) => i.id)).toEqual([0, 2])
  })
})
