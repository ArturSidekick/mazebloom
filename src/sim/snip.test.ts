/**
 * Snip (step d; the snip count of step c; interaction rows 7, 72 to 75, 107), and the two previews it
 * hangs on: walkerWay and snipTargets. The Leafcutter Ant of TEST_DEFS wilts the plant it snips for 6 s
 * (360 ticks) and is ready again 9 cells on. Whether the previews are the law on whole games is
 * previews.test.ts; here each rule alone.
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { flowIfBlocked, tracePath } from './grid.ts'
import { abilityOf, checkBonus, cloneWorld, hashWorld, snipTargets, step, walkerWay } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { Command, GameDefs, Insect, LevelDef, PlantId, SimEvent, World } from './types.ts'

const SNIP = abilityOf(TEST_DEFS.insects.leafcutter, 'snip')!
const WILT = secondsToTicks(SNIP.duration)
const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/** A 9 x 5 open bed, burrow (0,2) to apple (8,2): the trail is the middle row. */
const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(['.........', '.........', 'E.......A', '.........', '.........'], {
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'tea', charges: 3 },
      { id: 'spray', charges: 3 },
    ],
    waves: [{ ...wave('1L'), hpScale: 50 }, wave('1A')],
    appleBites: 99,
    ...over,
  })

/** Ticks until the snipper (insects[i]) stands in `cell`; returns the events of the tick it got there. */
function walkTo(world: World, cell: number, i = 0): SimEvent[] {
  for (let t = 0; t < 5000; t++) {
    world.events.length = 0
    step(world)
    if (world.insects[i]?.cell === cell) return world.events.slice()
  }
  throw new Error('never got there')
}

/** Stands the i-th insect still on the centre of (x, y) (from = to, so it stays there). */
function park(world: World, i: number, x: number, y: number): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = insect.to = insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  return insect
}

describe('snip: the first attacker N, E, S, W of the cell', () => {
  it('a snipper is ready from its first cell: an attacker beside the burrow is cut on the spawn tick', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 0, 1)])
    world.events.length = 0
    step(world, [CALL])
    expect(world.events.map((e) => e.type)).toEqual(['waveStarted', 'spawned', 'wilted'])
    expect(only(world.events, 'wilted')).toEqual([
      { type: 'wilted', plant: 0, cell: 9, ticks: WILT, cause: 'snip', insect: 0 },
    ])
    expect(world.plants[0]!.wilt).toBe(WILT - 1)
    expect(world.plants[0]!.wiltTotal).toBe(WILT)
    expect(world.insects[0]!.snipWait).toBe(SNIP.every)
  })

  it.each([
    ['N before E, S and W', [], 'n'],
    ['E before S and W', ['n'], 'e'],
    ['S before W', ['n', 'e'], 's'],
    ['W last', ['n', 'e', 's'], 'w'],
  ] as const)('%s', (_name, gone, expected) => {
    // A snipper standing on (4,3), off the trail along the top row, with an attacker on every side of it
    // but the ones taken away.
    const world = createWorld(
      drawLevel(['E.......A', '.........', '.........', '.........', '.........'], {
        waves: [{ ...wave('1L', '1A+60'), hpScale: 50 }],
      }),
    )
    const sides = { n: [4, 2], e: [5, 3], s: [4, 4], w: [3, 3] } as const
    step(world, [CALL])
    park(world, 0, 1, 2)
    world.insects[0]!.snipWait = 1
    const ids = new Map<string, number>()
    for (const [side, [x, y]] of Object.entries(sides)) {
      if ((gone as readonly string[]).includes(side)) continue
      ids.set(side, world.stats.plantsPlaced)
      // Placed mid-wave: rooting attackers are attackers (row 72).
      step(world, [place('lancegrass', x, y)])
    }
    expect(world.plants).toHaveLength(4 - gone.length)
    const snipper = park(world, 0, 4, 3)
    snipper.snipWait = 0
    const id = ids.get(expected)!
    expect(snipTargets(world, [snipper.cell], SNIP.every)).toEqual([
      { plant: id, cell: world.plants.find((p) => p.id === id)!.cell, at: 0 },
    ])
    world.events.length = 0
    step(world)
    expect(only(world.events, 'wilted').map((e) => e.plant)).toEqual([id])
  })

  it('walls are passed over: never snipped, and no shield for the attacker after them in the order', () => {
    const world = createWorld(bed())
    step(world, [place('bramblet', 1, 1), place('bramblet', 1, 3), place('gumweed', 2, 3)])
    expect(snipTargets(world, world.routes[0]!, SNIP.every)).toEqual([{ plant: 2, cell: 29, at: 2 }])
    step(world, [CALL])
    const events = walkTo(world, 20)
    expect(only(events, 'wilted').map((e) => e.plant)).toEqual([2])
    expect(world.plants.map((p) => p.wilt > 0)).toEqual([false, false, true])
  })

  it('a Gumweed is an attacker: it is snipped and then slows nobody (row 73)', () => {
    const world = createWorld(bed())
    step(world, [place('gumweed', 1, 1)])
    step(world, [CALL])
    walkTo(world, 19)
    expect(world.plants[0]!.wilt).toBeGreaterThan(0)
    // The sap of that tick was read before the snip (step b); from the next on it holds back nobody.
    expect(world.insects[0]!.slow).toBe(0.5)
    step(world)
    expect(world.insects[0]!.slow).toBe(1)
  })

  it('no attacker beside it: nothing happens and it stays ready for the first one it meets', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 6, 3)])
    step(world, [CALL])
    // Up to (5,2), the cell before the first beside an attacker: ready all along, and nothing cut.
    for (let t = 0; t < 1000 && world.insects[0]!.cell !== 23; t++) {
      world.events.length = 0
      step(world)
      expect(world.insects[0]!.snipWait).toBe(0)
      expect(only(world.events, 'wilted')).toEqual([])
    }
    expect(world.insects[0]!.cell).toBe(23)
    walkTo(world, 24)
    expect(world.insects[0]!.snipWait).toBe(SNIP.every)
    expect(world.plants[0]!.wilt).toBe(WILT - 1)
  })
})

describe('snip: ready again after `every` cells', () => {
  it('counts the cells it enters (its cell changes at the half-way point), not the ticks', () => {
    const world = createWorld(bed({ waves: [{ ...wave('1L'), hpScale: 50 }] }))
    step(world, [place('lancegrass', 0, 1)])
    step(world, [CALL])
    const snipper = world.insects[0]!
    expect(snipper.snipWait).toBe(SNIP.every)
    let last = snipper.cell
    let wait = snipper.snipWait
    for (let t = 0; t < 600 && world.insects.length > 0; t++) {
      step(world)
      if (snipper.cell !== last) {
        // One cell entered, one less to wait: the moment the centre crosses into the next cell.
        expect(snipper.progress).toBeGreaterThanOrEqual(0.5)
        wait = Math.max(0, wait - 1)
        last = snipper.cell
      }
      expect(snipper.snipWait).toBe(wait)
    }
    // Eight cells from the burrow to the apple: it bites one cell short of ready.
    expect(wait).toBe(SNIP.every - 8)
  })

  it('with every = 9: cuts at its first ready cell, then nine cells on, whatever stands between', () => {
    const world = createWorld(
      drawLevel(['............', 'E..........A', '............'], {
        waves: [{ ...wave('1L'), hpScale: 50 }],
        appleBites: 99,
      }),
    )
    // Attackers beside every cell of the trail but the burrow's.
    const commands: Command[] = []
    for (let x = 1; x <= 10; x++) commands.push(place(x % 2 ? 'lancegrass' : 'coilvine', x, x % 2 ? 0 : 2))
    step(world, commands)
    const promised = snipTargets(world, world.routes[0]!, SNIP.every)
    expect(promised.map((c) => c.at)).toEqual([1, 10])
    step(world, [CALL])
    const cuts: number[] = []
    for (let t = 0; t < 3000 && world.phase === 'wave'; t++) {
      world.events.length = 0
      step(world)
      for (const e of only(world.events, 'wilted')) cuts.push(e.plant)
    }
    expect(cuts).toEqual(promised.map((c) => c.plant))
    expect(cuts).toEqual([0, 9])
  })
})

describe('snip and wilt (rows 7, 72, 74, 107)', () => {
  it('a second snip only renews a wilt: the longer remains, never added (row 7)', () => {
    const world = createWorld(
      bed({ waves: [{ ...wave('2L@1'), hpScale: 50 }], plants: ['bramblet', 'lancegrass'] }),
    )
    step(world, [place('lancegrass', 2, 1)])
    step(world, [CALL])
    walkTo(world, 20, 0)
    expect(world.plants[0]!.wilt).toBe(WILT - 1)
    const events = walkTo(world, 20, 1)
    // The second Leafcutter renews it to the full 6 s, from what is left.
    expect(only(events, 'wilted')).toEqual([
      { type: 'wilted', plant: 0, cell: 11, ticks: WILT, cause: 'snip', insect: 1 },
    ])
    expect(world.plants[0]!.wilt).toBe(WILT - 1)
  })

  it('a plant wilted for longer keeps its wilt; the snip is spent all the same and nothing is sent', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 1, 1)])
    world.plants[0]!.wilt = WILT * 3
    step(world, [CALL])
    const events = walkTo(world, 19)
    expect(only(events, 'wilted')).toEqual([])
    expect(world.insects[0]!.snipWait).toBe(SNIP.every)
    // Only the battle ticks ran it down (the wave was called on tick 1).
    expect(world.plants[0]!.wilt).toBe(WILT * 3 - (world.tick - 1))
  })

  it('a rooting attacker is snipped; both timers run (row 72)', () => {
    const world = createWorld(bed())
    step(world, [CALL])
    step(world, [place('lancegrass', 2, 1)])
    const plant = world.plants[0]!
    expect(plant.rooting).toBeGreaterThan(0)
    walkTo(world, 20)
    expect(plant.wilt).toBe(WILT - 1)
    expect(plant.rooting).toBeGreaterThan(0)
    const rooting = plant.rooting
    step(world)
    expect([plant.rooting, plant.wilt]).toEqual([rooting - 1, WILT - 2])
  })

  it('several snippers and one plant in one tick: the first wilts it, the others spend their snip (row 74)', () => {
    const world = createWorld(bed({ waves: [{ ...wave('3L@0'), hpScale: 50 }] }))
    step(world, [place('lancegrass', 2, 1)])
    step(world, [CALL])
    const events = walkTo(world, 20)
    expect(world.insects.map((i) => i.cell)).toEqual([20, 20, 20])
    expect(only(events, 'wilted')).toEqual([
      { type: 'wilted', plant: 0, cell: 11, ticks: WILT, cause: 'snip', insect: 0 },
    ])
    expect(world.insects.map((i) => i.snipWait)).toEqual([SNIP.every, SNIP.every, SNIP.every])
  })

  it('a snipper struck dead in the command step snips nothing, not even a plant placed beside it then', () => {
    const level = bed({ waves: [wave('1L'), wave('1A')], bonuses: [{ id: 'whistle', charges: 1 }] })
    const struck = createWorld(level)
    step(struck, [CALL])
    expect(struck.insects[0]!.snipWait).toBe(0)
    const control = cloneWorld(struck)
    struck.events.length = 0
    step(struck, [{ type: 'bonus', bonus: 'whistle', x: 0, y: 2 }, place('lancegrass', 0, 1)])
    expect(only(struck.events, 'died').map((e) => e.insect)).toEqual([0])
    expect(only(struck.events, 'placed')).toHaveLength(1)
    expect(only(struck.events, 'wilted')).toEqual([])
    // Alive, the same snipper cuts the same placement on the same tick: the dead do not act.
    control.events.length = 0
    step(control, [place('lancegrass', 0, 1)])
    expect(only(control.events, 'wilted').map((e) => e.insect)).toEqual([0])
  })

  it('a snipper just under the speed validateDefs refuses (30 cells a second) cuts what snipTargets names', () => {
    const fast: GameDefs = {
      ...TEST_DEFS,
      insects: {
        ...TEST_DEFS.insects,
        leafcutter: { ...TEST_DEFS.insects.leafcutter, speed: 29.9, abilities: [{ ...SNIP, every: 2 }] },
      },
    }
    const level = drawLevel(['............', 'E..........A', '............'], {
      waves: [{ ...wave('1L'), hpScale: 50 }],
      appleBites: 99,
      startDew: 5000,
    })
    const world = createWorld(level, 1, fast)
    // A Lancegrass above every cell of the trail, the burrow's included: it moves on the tick it appears,
    // and is still in its burrow cell when it first looks. A cut is due every second cell.
    step(
      world,
      Array.from({ length: 11 }, (_, k) => place('lancegrass', k, 0)),
    )
    const promised = snipTargets(world, world.routes[0]!, 2).map((c) => c.plant)
    expect(promised).toEqual([0, 2, 4, 6, 8, 10])
    step(world, [CALL])
    const cuts = only(world.events, 'wilted').map((e) => e.plant)
    for (let t = 0; t < 600 && world.phase === 'wave'; t++) {
      world.events.length = 0
      step(world)
      cuts.push(...only(world.events, 'wilted').map((e) => e.plant))
    }
    expect(cuts).toEqual(promised)
  })

  it('a plant cured by Compost Tea is wilted again by a ready snipper in the very tick (row 107)', () => {
    const world = createWorld(bed({ waves: [{ ...wave('2L@0.5'), hpScale: 50 }] }))
    step(world, [place('lancegrass', 2, 1)])
    step(world, [CALL])
    walkTo(world, 20, 0)
    // The second is a step behind: it enters (2,2) a few ticks later, ready. Pour the tea on that tick.
    while (world.insects[1]!.cell !== 19) step(world)
    for (let t = 0; t < 200; t++) {
      const probe = cloneWorld(world)
      step(probe)
      if (probe.insects[1]!.cell === 20) break
      step(world)
    }
    expect(checkBonus(world, 'tea', 2, 1).cured).toEqual([0])
    world.events.length = 0
    step(world, [{ type: 'bonus', bonus: 'tea', x: 2, y: 1 }])
    expect(world.events.map((e) => e.type)).toEqual(['bonusUsed', 'wilted'])
    expect(world.plants[0]!.wilt).toBe(WILT - 1)
    // The haste runs on underneath.
    expect(world.plants[0]!.haste).toBeGreaterThan(0)
  })
})

describe('snip and Compost Tea (row 108)', () => {
  it('the tea does not move the marks: the hasted plant is still the one cut, where it was marked', () => {
    const world = createWorld(bed())
    step(world, [place('lancegrass', 4, 1), place('coilvine', 6, 3)])
    step(world, [CALL])
    const snipper = world.insects[0]!
    for (let t = 0; t < 30; t++) step(world)
    // The Coilvine below (6,2) is beside the way too, but two cells after the cut: not marked.
    const marks = () =>
      snipTargets(world, walkerWay(world, snipper), SNIP.every, -1, snipper.snipWait).map((c) => [
        c.plant,
        c.cell,
      ])
    const before = marks()
    expect(before).toEqual([[0, 13]])
    world.events.length = 0
    step(world, [{ type: 'bonus', bonus: 'tea', x: 4, y: 1 }])
    expect(only(world.events, 'bonusUsed')[0]!.plants).toEqual([0])
    expect(world.plants[0]!.haste).toBeGreaterThan(0)
    expect(marks()).toEqual(before)
    const cuts: number[] = []
    for (let t = 0; t < 2000 && world.phase === 'wave'; t++) {
      world.events.length = 0
      step(world)
      cuts.push(...only(world.events, 'wilted').map((e) => e.plant))
    }
    expect(cuts).toEqual([0])
  })
})

describe('snip: the one case the preview cannot see (decided)', () => {
  it('an attacker placed beside a ready snipper on the tick it crosses into the next cell is not cut', () => {
    const world = createWorld(bed())
    step(world, [CALL])
    const snipper = world.insects[0]!
    // Walk on until the next tick takes it over the half-way point from (3,2) into (4,2).
    for (;;) {
      const probe = cloneWorld(world)
      step(probe)
      if (snipper.cell === 21 && probe.insects[0]!.cell === 22) break
      step(world)
    }
    expect(snipper.snipWait).toBe(0)
    // Under the ghost on (3,1) the mark sits at index 0: from (3,2), where it stands as the command is
    // given.
    expect(snipTargets(world, walkerWay(world, snipper), SNIP.every, 1 * 9 + 3)).toEqual([
      { plant: -1, cell: 12, at: 0 },
    ])
    world.events.length = 0
    step(world, [place('lancegrass', 3, 1)])
    // The place lands first, then the move (step c) takes it into (4,2), and the snip (step d) looks
    // beside (4,2): (3,1) is only diagonal to it. Nothing is cut and it stays ready.
    expect(only(world.events, 'placed')).toHaveLength(1)
    expect(snipper.cell).toBe(22)
    expect(only(world.events, 'wilted')).toEqual([])
    expect(world.plants[0]!.wilt).toBe(0)
    expect(snipper.snipWait).toBe(0)
    // From the next frame on the preview, taken where it now stands, agrees.
    expect(snipTargets(world, walkerWay(world, snipper), SNIP.every)).toEqual([])
  })
})

describe('walkerWay: the cells a walker will be in', () => {
  const walking = () => {
    const world = createWorld(
      drawLevel(['E.......', '........', '........', '.......A'], {
        waves: [{ ...wave('1A'), hpScale: 50 }],
      }),
    )
    step(world, [CALL])
    return world
  }

  it('its own cell first: `from` while progress < 0.5, then the step rule from `to`, the apple last', () => {
    const world = walking()
    const ant = world.insects[0]!
    expect(ant.progress).toBeLessThan(0.5)
    const { cols, rows } = world
    expect(walkerWay(world, ant)).toEqual([
      ant.from,
      ...tracePath(world.flow, cols, rows, ant.to, ant.heading),
    ])
    while (ant.progress < 0.5) step(world)
    expect(walkerWay(world, ant)).toEqual(tracePath(world.flow, cols, rows, ant.to, ant.heading))
    expect(walkerWay(world, ant)[0]).toBe(ant.cell)
    expect(walkerWay(world, ant).at(-1)).toBe(world.appleCell)
  })

  it('with a blocked cell: the same on the flow field with a plant there, and the world untouched', () => {
    const world = walking()
    for (let t = 0; t < 40; t++) step(world)
    const ant = world.insects[0]!
    const hash = hashWorld(world)
    const way = walkerWay(world, ant)
    const blocked = way[3]!
    const flow = flowIfBlocked(world.cols, world.rows, world.walkable, world.appleCell, blocked)
    const ahead = tracePath(flow, world.cols, world.rows, ant.to, ant.heading)
    const expected = ant.progress < 0.5 ? [ant.from, ...ahead] : ahead
    expect(walkerWay(world, ant, blocked)).toEqual(expected)
    expect(walkerWay(world, ant, blocked)).not.toContain(blocked)
    // Asked twice (the second from the memo) and of a clone: the same answer, and nothing moved.
    expect(walkerWay(cloneWorld(world), ant, blocked)).toEqual(expected)
    expect(hashWorld(world)).toBe(hash)
    expect(walkerWay(world, ant)).toEqual(way)
  })

  it('the memo of a blocked field is per world: two worlds at one grid version never share it', () => {
    const a = walking()
    const b = walking()
    // Another grid at the same version: a hand-made wall in b only.
    b.walkable[1 * b.cols + 3] = 0
    b.plantAt[1 * b.cols + 3] = 99
    const cell = 2 * a.cols + 5
    const wayA = walkerWay(a, a.insects[0]!, cell)
    const wayB = walkerWay(b, b.insects[0]!, cell)
    const flowB = flowIfBlocked(b.cols, b.rows, b.walkable, b.appleCell, cell)
    const antB = b.insects[0]!
    expect(wayB).toEqual([antB.from, ...tracePath(flowB, b.cols, b.rows, antB.to, antB.heading)])
    expect(walkerWay(a, a.insects[0]!, cell)).toEqual(wayA)
  })

  it('[] when the blocked cell is the one it comes from or goes to, or leaves it no way', () => {
    const world = createWorld(
      drawLevel(['E.....', '######', '.....A'], {
        terrain: ['......', '#####.', '......'],
        waves: [{ ...wave('1A'), hpScale: 50 }],
      }),
    )
    step(world, [CALL])
    const ant = world.insects[0]!
    expect(walkerWay(world, ant, ant.to)).toEqual([])
    expect(walkerWay(world, ant, ant.from)).toEqual([])
    // (5,1) is the one gap: with it blocked nothing reaches the apple.
    expect(walkerWay(world, ant, 1 * 6 + 5)).toEqual([])
    expect(walkerWay(world, ant).length).toBeGreaterThan(0)
  })
})

describe('snipTargets: the plants a snipper walking a route will cut', () => {
  const world = (() => {
    const w = createWorld(bed())
    step(w, [
      place('lancegrass', 1, 1),
      place('bramblet', 2, 1),
      place('coilvine', 3, 3),
      place('gumweed', 5, 1),
      place('lancegrass', 7, 3),
    ])
    return w
  })()
  const route = () => world.routes[0]!

  it('from a fresh count: the first attacker beside its way, then the first `every` cells on', () => {
    expect(snipTargets(world, route(), 2)).toEqual([
      { plant: 0, cell: 10, at: 1 },
      { plant: 2, cell: 30, at: 3 },
      { plant: 3, cell: 14, at: 5 },
      { plant: 4, cell: 34, at: 7 },
    ])
    expect(snipTargets(world, route(), 9)).toEqual([{ plant: 0, cell: 10, at: 1 }])
  })

  it('`wait`: the cells it must still enter, as a walking snipper with its snipWait', () => {
    expect(snipTargets(world, route(), 9, -1, 3)).toEqual([{ plant: 2, cell: 30, at: 3 }])
    expect(snipTargets(world, route(), 2, -1, 4)).toEqual([
      { plant: 3, cell: 14, at: 5 },
      { plant: 4, cell: 34, at: 7 },
    ])
  })

  it('`ghost`: a cell treated as an attacker, ahead of the others in N, E, S, W; its cut names plant -1', () => {
    // Beside the burrow: cut where the snipper stands, fresh from it.
    expect(snipTargets(world, route(), 9, 1 * 9 + 0)).toEqual([{ plant: -1, cell: 9, at: 0 }])
    // South of (1,2), where the Lancegrass north of it comes first: the ghost takes its place in the
    // order, no better.
    expect(snipTargets(world, route(), 9, 3 * 9 + 1)).toEqual([{ plant: 0, cell: 10, at: 1 }])
    // A ghost on a wall's cell (a grow) is an attacker there.
    expect(snipTargets(world, route(), 1, 1 * 9 + 2).map((c) => c.plant)).toEqual([0, -1, 2, 3, 4])
    expect(snipTargets(world, route(), 1).map((c) => c.plant)).toEqual([0, 2, 3, 4])
  })

  it('an empty route cuts nothing, and the world is left as it was', () => {
    const hash = hashWorld(world)
    expect(snipTargets(world, [], 9)).toEqual([])
    snipTargets(world, route(), 1, 20, 2)
    expect(hashWorld(world)).toBe(hash)
  })
})

describe('snip on defs of its own: the sim never asks which species it is', () => {
  it('a Garden Ant given the ability snips like a Leafcutter', () => {
    const defs: GameDefs = {
      ...TEST_DEFS,
      insects: {
        ...TEST_DEFS.insects,
        ant: { ...TEST_DEFS.insects.ant, abilities: [{ kind: 'snip', duration: 1, every: 1 }] },
      },
    }
    const world = createWorld(bed({ waves: [{ ...wave('1A'), hpScale: 50 }] }), 1, defs)
    step(world, [place('lancegrass', 1, 1), place('lancegrass', 2, 3)])
    step(world, [CALL])
    const plants: number[] = []
    for (let t = 0; t < 200; t++) {
      world.events.length = 0
      step(world)
      plants.push(...only(world.events, 'wilted').map((e) => e.plant))
    }
    expect(plants).toEqual([0, 1])
    expect(world.plants.map((p) => p.wiltTotal)).toEqual([60, 60])
  })
})
