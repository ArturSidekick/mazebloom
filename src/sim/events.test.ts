import { describe, expect, it } from 'vitest'
import { TEST_RULES, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, runUntil } from './testkit.ts'
import type { SimEvent, World } from './types.ts'

/** Two burrows facing each other along the top row, the apple below the middle. */
const duel = () => drawLevel(['E.......E', '....A....'], { waves: [wave('1P/E1'), wave('1A/E2')] })

/** Every event type there is. The Record type makes the compiler object when one is added and not listed. */
const heard: Record<SimEvent['type'], boolean> = {
  placed: false,
  grown: false,
  upgraded: false,
  sold: false,
  reverted: false,
  attack: false,
  burst: false,
  hit: false,
  burred: false,
  burrDropped: false,
  burrHopped: false,
  wilted: false,
  stench: false,
  dashStarted: false,
  dashEnded: false,
  strike: false,
  spawned: false,
  died: false,
  bite: false,
  waveStarted: false,
  waveCleared: false,
  bonusUsed: false,
  chargeGained: false,
  rejected: false,
  won: false,
  lost: false,
}

function take(world: World): SimEvent[] {
  const events = world.events.slice()
  for (const event of events) heard[event.type] = true
  world.events.length = 0
  return events
}

describe('events', () => {
  it('a won game, event by event', () => {
    const world = createWorld(duel())

    step(world, [{ type: 'place', plant: 'bramblet', x: 4, y: 0 }])
    expect(take(world)).toEqual([{ type: 'placed', plant: 0, kind: 'bramblet', cell: 4, midWave: false }])

    step(world, [{ type: 'grow', x: 4, y: 0, into: 'lancegrass' }])
    expect(take(world)).toEqual([
      { type: 'grown', plant: 0, from: 'bramblet', into: 'lancegrass', cell: 4, midWave: false },
    ])

    step(world, [
      { type: 'place', plant: 'bramblet', x: 2, y: 1 },
      { type: 'sell', x: 2, y: 1 },
    ])
    expect(take(world)).toEqual([
      { type: 'placed', plant: 1, kind: 'bramblet', cell: 11, midWave: false },
      { type: 'sold', kind: 'bramblet', cell: 11, refund: 10 },
    ])

    step(world, [
      { type: 'place', plant: 'bramblet', x: 4, y: 1 },
      { type: 'sell', x: 0, y: 0 },
    ])
    expect(take(world)).toEqual([
      { type: 'rejected', command: 'place', reason: 'terrain', x: 4, y: 1 },
      { type: 'rejected', command: 'sell', reason: 'empty', x: 0, y: 0 },
    ])

    step(world)
    expect(take(world)).toEqual([])

    // The aphid appears four cells west of the lancegrass and dies to its first thrust. A line strikes
    // from the plant's centre and fires no shot.
    const lance = {
      plant: 0,
      kind: 'lancegrass',
      tier: 1,
      cell: 4,
      x: 4.5,
      y: 0.5,
      shot: -1,
      travel: 0,
    } as const
    step(world, [{ type: 'call' }])
    const aphid = { x: 0.5 + 1.5 / 60, y: 0.5 }
    expect(take(world)).toEqual([
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
      { type: 'spawned', insect: 0, kind: 'aphid', entrance: 0 },
      { type: 'attack', ...lance, arm: 3, reach: 4, targets: [0] },
      { type: 'hit', insect: 0, plant: 0, ...aphid, damage: 10, blocked: 0, limp: false },
      { type: 'died', insect: 0, kind: 'aphid', ...aphid, bounty: 1, source: 'plant' },
      { type: 'waveCleared', wave: 0, bonus: 12, jar: 40 },
    ])
    expect(world.phase).toBe('calm')

    // Fill the jar by hand: three cleared waves would do the same.
    world.jar = TEST_RULES.jarFull
    step(world, [{ type: 'call' }, { type: 'bonus', bonus: 'spray', x: 8, y: 0 }])
    expect(take(world)).toEqual([
      { type: 'waveStarted', wave: 1, rush: false, bonus: 0 },
      {
        type: 'bonusUsed',
        bonus: 'spray',
        zone: 0,
        x: 8.5,
        y: 0.5,
        radius: 1.75,
        cells: [],
        plants: [],
        cured: [],
      },
      { type: 'spawned', insect: 1, kind: 'ant', entrance: 1 },
      { type: 'attack', ...lance, arm: 1, reach: 4, targets: [1] },
      { type: 'hit', insect: 1, plant: 0, x: 8.5 - 1.2 / 60, y: 0.5, damage: 10, blocked: 0, limp: false },
      { type: 'chargeGained', bonus: 'spray' },
    ])

    // Spray is silent: nothing is heard until the second thrust, a second later, finishes the ant.
    for (let t = 1; t < 60; t++) {
      step(world)
      expect(take(world)).toEqual([])
    }
    const ant = world.insects[0]!
    step(world)
    expect(take(world)).toEqual([
      { type: 'attack', ...lance, arm: 1, reach: 3, targets: [1] },
      { type: 'hit', insect: 1, plant: 0, x: ant.x, y: 0.5, damage: 10, blocked: 0, limp: false },
      { type: 'died', insect: 1, kind: 'ant', x: ant.x, y: 0.5, bounty: 2, source: 'plant' },
      { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 },
      { type: 'won', bitesLeft: 20 },
    ])

    step(world, [{ type: 'call' }])
    expect(take(world)).toEqual([{ type: 'rejected', command: 'call', reason: 'over', x: -1, y: -1 }])
  })

  it('a lost game, event by event', () => {
    const world = createWorld(drawLevel(['E.A'], { waves: [wave('1S')], appleBites: 3 }))
    step(world, [{ type: 'call' }])
    expect(take(world)).toEqual([
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
      { type: 'spawned', insect: 0, kind: 'shield', entrance: 0 },
    ])
    runUntil(world, (w) => w.events.length > 0)
    expect(take(world)).toEqual([
      { type: 'bite', insect: 0, kind: 'shield', bites: 3, bitesLeft: 0 },
      { type: 'lost', wave: 0 },
    ])
  })

  it('an upgrade in calm, its undo, and an upgrade during a wave, event by event', () => {
    const world = createWorld(duel())
    // The aphid dies to the first thrust, as above: the Lancegrass has stood through a call.
    step(world, [{ type: 'place', plant: 'lancegrass', x: 4, y: 0 }, { type: 'call' }])
    take(world)
    expect(world.phase).toBe('calm')

    step(world, [{ type: 'upgrade', x: 4, y: 0 }])
    expect(take(world)).toEqual([
      { type: 'upgraded', plant: 0, kind: 'lancegrass', cell: 4, tier: 2, cost: 40, midWave: false },
    ])

    // A sell on a plant with spending of this calm and of an earlier one takes this calm's back.
    step(world, [{ type: 'sell', x: 4, y: 0 }])
    expect(take(world)).toEqual([
      {
        type: 'reverted',
        plant: 0,
        cell: 4,
        from: 'lancegrass',
        fromTier: 2,
        kind: 'lancegrass',
        tier: 1,
        refund: 40,
      },
    ])

    // Upgraded after the call, it roots: the ant that appears in its east arm is not struck.
    step(world, [{ type: 'call' }, { type: 'upgrade', x: 4, y: 0 }])
    expect(take(world)).toEqual([
      { type: 'waveStarted', wave: 1, rush: false, bonus: 0 },
      { type: 'upgraded', plant: 0, kind: 'lancegrass', cell: 4, tier: 2, cost: 40, midWave: true },
      { type: 'spawned', insect: 1, kind: 'ant', entrance: 1 },
    ])
  })

  it('a game of pods and burrs: each new event follows from the one that caused it', () => {
    // A long top row: a tier 3 Hitchburr (burrs that hop twice) at the burrow, a Scatterpod and a
    // Lancegrass further on, and a Shield Bug that outlives its burr.
    const level = drawLevel(['E..................', '...................', '..................A'], {
      plants: ['bramblet', 'lancegrass', 'scatterpod', 'hitchburr'],
      waves: [wave('6A@0.4', '1S@0.4+3')],
      appleBites: 100,
    })
    const world = createWorld(level)
    step(world, [
      { type: 'place', plant: 'hitchburr', x: 1, y: 1 },
      { type: 'upgrade', x: 1, y: 1 },
      { type: 'upgrade', x: 1, y: 1 },
      { type: 'place', plant: 'scatterpod', x: 9, y: 2 },
      { type: 'place', plant: 'lancegrass', x: 7, y: 1 },
    ])
    take(world)
    step(world, [{ type: 'call' }])
    const burred = new Set<number>()
    /** Insects that died this tick carrying a burr. */
    const fallen = new Set<number>()
    const fired = new Map<number, number>()
    for (let t = 0; t < 6000 && world.phase === 'wave'; t++) {
      const events = take(world)
      events.forEach((event, i) => {
        const earlier = events.slice(0, i)
        if (event.type === 'attack' && event.shot >= 0) fired.set(event.shot, world.tick - 1 + event.travel)
        if (event.type === 'burred') {
          // Stuck by an attack of the same tick, on an insect that carried none.
          expect(
            earlier.some(
              (e) => e.type === 'attack' && e.kind === 'hitchburr' && e.targets.includes(event.insect),
            ),
          ).toBe(true)
          expect(burred.has(event.insect)).toBe(false)
          burred.add(event.insect)
        }
        if (event.type === 'burrDropped') {
          expect(burred.delete(event.insect)).toBe(true)
        }
        if (event.type === 'burrHopped') {
          // Only from a host that died on this tick, to an insect that carried none.
          expect(earlier.some((e) => e.type === 'died' && e.insect === event.from)).toBe(true)
          expect(fallen.has(event.from)).toBe(true)
          expect(burred.has(event.to)).toBe(false)
          burred.add(event.to)
        }
        if (event.type === 'died' && burred.delete(event.insect)) fallen.add(event.insect)
        if (event.type === 'burst' && event.shot >= 0) {
          // A landed pod: on the tick its attack said, where it was aimed.
          expect(fired.get(event.shot)).toBe(world.tick - 1)
          fired.delete(event.shot)
        }
      })
      fallen.clear()
      step(world)
    }
    take(world)
    expect(world.phase).not.toBe('wave')
    for (const type of ['burst', 'burred', 'burrDropped', 'burrHopped'] as const)
      expect(heard[type], type).toBe(true)
  })

  it('a game of snips, stench, a charge and a strike: each new event follows from the one that caused it', () => {
    // A long top row ending in a turn down to the apple: a Leafcutter, a Stink Bug, a Rhinoceros Beetle
    // and two ants walk past attackers below the row; a Bird Whistle drops mid-wave.
    const level = drawLevel(['E.................', '..................', '.................A'], {
      bonuses: [{ id: 'whistle', charges: 1 }],
      waves: [wave('1L', '1K+1', '1H+2', '2A@1+3')],
      appleBites: 100,
    })
    const world = createWorld(level)
    step(world, [
      { type: 'place', plant: 'lancegrass', x: 3, y: 1 },
      { type: 'place', plant: 'coilvine', x: 6, y: 1 },
      { type: 'place', plant: 'lancegrass', x: 8, y: 1 },
      { type: 'place', plant: 'lancegrass', x: 13, y: 1 },
    ])
    take(world)
    step(world, [{ type: 'call' }])
    const dashing = new Set<number>()
    const live = new Set<number>()
    for (let t = 0; t < 6000 && world.phase === 'wave'; t++) {
      const events = take(world)
      events.forEach((event, i) => {
        const earlier = events.slice(0, i)
        if (event.type === 'spawned') live.add(event.insect)
        if (event.type === 'died' || event.type === 'bite') live.delete(event.insect)
        if (event.type === 'wilted' && event.cause === 'snip') {
          // Cut by a snipper on the field, beside the plant.
          expect(live.has(event.insect)).toBe(true)
          expect(
            world.defs.insects[world.insects.find((x) => x.id === event.insect)!.kind].abilities,
          ).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'snip' })]))
        }
        if (event.type === 'stench') {
          // Right after the death of the one that let it off.
          expect(earlier.at(-1)).toMatchObject({ type: 'died', insect: event.insect })
        }
        if (event.type === 'wilted' && event.cause === 'stench') {
          const stench = earlier.findLast((e) => e.type === 'stench')
          expect(stench).toMatchObject({ insect: event.insect })
          expect(stench?.type === 'stench' && stench.plants.includes(event.plant)).toBe(true)
        }
        if (event.type === 'dashStarted') {
          expect(dashing.has(event.insect)).toBe(false)
          dashing.add(event.insect)
        }
        if (event.type === 'dashEnded') expect(dashing.delete(event.insect)).toBe(true)
        if (event.type === 'strike')
          expect(earlier.at(-1)).toMatchObject({ type: 'bonusUsed', bonus: 'whistle' })
      })
      for (const id of dashing) if (!live.has(id)) dashing.delete(id)
      // The whistle on the Beetle once it is well on its way.
      const rhino = world.insects.find((x) => x.kind === 'rhino')
      const drop =
        rhino && world.charges.whistle! > 0 && rhino.x > 4
          ? [
              {
                type: 'bonus' as const,
                bonus: 'whistle' as const,
                x: Math.floor(rhino.x),
                y: Math.floor(rhino.y),
              },
            ]
          : []
      step(world, drop)
    }
    take(world)
    expect(world.phase).not.toBe('wave')
    for (const type of ['wilted', 'stench', 'dashStarted', 'dashEnded', 'strike'] as const)
      expect(heard[type], type).toBe(true)
  })

  it('between them, those games emitted every event type', () => {
    expect(Object.entries(heard).filter(([, was]) => !was)).toEqual([])
  })

  it('the sim only appends to world.events', () => {
    const world = createWorld(duel())
    const list = world.events
    step(world, [
      { type: 'place', plant: 'lancegrass', x: 4, y: 0 },
      { type: 'sell', x: 0, y: 0 },
    ])
    step(world, [{ type: 'call' }])
    const early = list.slice()
    const frozen = JSON.stringify(early)
    expect(early.length).toBeGreaterThan(5)
    for (let t = 0; t < 400 && world.phase !== 'won'; t++) step(world, t === 0 ? [{ type: 'call' }] : [])
    step(world, [{ type: 'call' }])
    expect(world.events).toBe(list)
    expect(list.length).toBeGreaterThan(early.length)
    // The old events are the same objects, in the same places, unchanged.
    early.forEach((event, i) => expect(list[i]).toBe(event))
    expect(JSON.stringify(list.slice(0, early.length))).toBe(frozen)
  })

  it('events never share arrays with the world', () => {
    const world = createWorld(duel())
    step(world, [{ type: 'call' }, { type: 'bonus', bonus: 'fire', x: 1, y: 0 }])
    const used = world.events.find((e) => e.type === 'bonusUsed')
    expect(used).toBeDefined()
    if (used?.type === 'bonusUsed') {
      expect(used.cells).toEqual(world.zones[0]!.cells)
      expect(used.cells).not.toBe(world.zones[0]!.cells)
    }
  })
})
