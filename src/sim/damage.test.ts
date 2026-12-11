/**
 * The one Damage rule and the counters that follow a fight: the damage totals (rows 120 and 121 of the
 * interaction table), the hp that leaked (row 123), the largest crowd, what killed an insect (deathBy),
 * and the counters ids and tallies are read from (spawned, rushes, wavesCleared, bonusUses).
 *
 * Numbers are those of TEST_DEFS (fixtures.ts): ant 27 hp, shield 120 hp with armour 6, aphid 8 hp,
 * rove 18 hp; lancegrass 10 damage, coilvine 28; spray 15 a second, fire 30 a second, ablaze 10.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT, secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, LevelDef, PlantId, SimEvent, WaveDef, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const SPRAY = (x: number, y: number): Command => ({ type: 'bonus', bonus: 'spray', x, y })
const FIRE = (x: number, y: number): Command => ({ type: 'bonus', bonus: 'fire', x, y })

/** A straight walk along row 0 with row 1 to build on: a plant on (4,1) has (3,0), (4,0), (5,0) in its ring. */
const lane = (waves: WaveDef[], over: Partial<LevelDef> = {}) =>
  drawLevel(['E.......A', '.........'], { waves, ...over })

const COOLDOWN = secondsToTicks(TEST_DEFS.rules.bonusCooldownSeconds)
const sum = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0)

/** A Shield Bug of 360 hp (a wave scaled by 3), a second into its walk: it outlasts a whole fire. */
function walking(over: Partial<LevelDef> = {}): World {
  const world = createWorld(lane([{ ...wave('1S'), hpScale: 3 }], over))
  run(world, 60, [CALL])
  return world
}
/** The cell under the first insect. */
const under = (world: World) => Math.floor(world.insects[0]!.x)

/**
 * Plays to the end of the level, calling every wave as soon as it can be called and sending `beats`
 * on their ticks. Returns the hp that appeared and the hp that bit, each measured from outside: the
 * first from the 'spawned' events (times `scale`, the hpScale every wave of the level has), the second
 * from what an insect had after the step before its bite.
 */
function playOut(world: World, beats: Record<number, Command[]> = {}, scale = 1) {
  const defs = world.defs.insects
  const hpOf = new Map<number, number>()
  let appeared = 0
  let bit = 0
  const events: SimEvent[] = []
  for (let t = 0; t < 20000 && world.phase !== 'won' && world.phase !== 'lost'; t++) {
    world.events.length = 0
    const commands = [...(beats[world.tick] ?? [])]
    if (world.phase === 'calm') commands.push(CALL)
    step(world, commands)
    for (const event of world.events) {
      if (event.type === 'spawned') {
        hpOf.set(event.insect, defs[event.kind].hp * scale)
        appeared += defs[event.kind].hp * scale
      }
      if (event.type === 'bite') bit += hpOf.get(event.insect)!
    }
    for (const insect of world.insects) hpOf.set(insect.id, insect.hp)
    events.push(...world.events)
  }
  const alive = sum(world.insects.map((i) => i.hp))
  return { appeared, bit, alive, events }
}

/** Two waves with every species: some die to one blow with hp to spare, some get through. */
const BUSY = [wave('6A@0.5', '2S+2'), wave('10P@0.2', '3R@0.4+1')]

describe('Damage: the totals count only hp that was there (row 120)', () => {
  it('a blow of 28 on an insect with 8 hp adds 8', () => {
    const world = createWorld(lane([wave('1P')]))
    const events = run(world, 200, [place('coilvine', 4, 1), CALL])
    expect(only(events, 'hit')).toMatchObject([{ damage: 28 }])
    expect(world.stats.damageBySource).toEqual({ plant: 8, spray: 0, fire: 0, burr: 0, strike: 0 })
    expect(world.stats.damageByPlant).toEqual([0, 0, 8, 0])
  })

  it('a blow the insect survives adds all of it', () => {
    const world = createWorld(lane([wave('1S')]))
    step(world, [place('coilvine', 4, 1), CALL])
    runUntil(world, (_w, events) => only(events, 'hit').length > 0)
    expect(world.insects[0]!.hp).toBe(120 - 22)
    expect(world.stats.damageBySource.plant).toBe(22)
  })

  it('plants alone: the total is exactly the hp that appeared less the hp that bit', () => {
    const world = createWorld(lane(BUSY, { appleBites: 100 }))
    step(world, [place('coilvine', 4, 1), place('lancegrass', 2, 1), place('lancegrass', 6, 1)])
    const { appeared, bit, alive, events } = playOut(world)
    expect(world.phase).toBe('won')
    expect(alive).toBe(0)
    // Some died and some got through, so both halves of the sum are at work.
    expect(world.stats.kills).toBeGreaterThan(3)
    expect(world.stats.leaks).toBeGreaterThan(0)
    expect(only(events, 'hit').length).toBeGreaterThan(10)
    // Every blow and every hp here is a whole number, so the sums are exact.
    expect(world.stats.damageBySource).toEqual({
      plant: appeared - bit,
      spray: 0,
      fire: 0,
      burr: 0,
      strike: 0,
    })
    // More was thrown than landed: the events say what each blow was worth, the total what it took.
    expect(sum(only(events, 'hit').map((hit) => hit.damage))).toBeGreaterThan(appeared - bit)
  })

  it('plants, spray and fire together: the three totals add up to the hp insects lost', () => {
    const world = createWorld(lane(BUSY, { appleBites: 100 }))
    step(world, [place('coilvine', 4, 1), place('lancegrass', 6, 1)])
    const { appeared, bit, alive } = playOut(world, { 150: [SPRAY(3, 0)], 300: [FIRE(5, 0)] })
    expect(world.phase).toBe('won')
    const { plant, spray, fire } = world.stats.damageBySource
    for (const total of [plant, spray, fire]) expect(total).toBeGreaterThan(1)
    // Spray and fire take fractions of a point a tick: the sums agree to rounding, not to the last bit.
    expect(plant + spray + fire).toBeCloseTo(appeared - bit - alive, 6)
  })

  it('on a scaled wave the totals follow the hp that is really there', () => {
    const world = createWorld(lane([{ ...wave('4P@0.3'), hpScale: 2 }]))
    step(world, [place('coilvine', 4, 1)])
    const { appeared, bit } = playOut(world, {}, 2)
    expect(appeared).toBe(4 * 16)
    expect(world.stats.damageBySource.plant).toBe(appeared - bit)
  })
})

describe('Damage: damageByPlant counts what got through armour (row 121)', () => {
  it('a blade of 10 on armour 6 books 4, not 10', () => {
    const world = createWorld(lane([wave('1S')]))
    step(world, [place('lancegrass', 4, 1), CALL])
    const hits: SimEvent[] = []
    runUntil(world, (_w, events) => hits.push(...only(events, 'hit')) > 0)
    expect(hits).toMatchObject([{ damage: 4, blocked: 6 }])
    expect(world.stats.damageByPlant).toEqual([0, 4, 0, 0])
    expect(world.stats.damageBySource.plant).toBe(4)
  })

  it('is indexed by the tray of the level, not by the order of the definitions', () => {
    const level = lane([wave('3A@0.5')], { plants: ['coilvine', 'bramblet', 'lancegrass'] })
    const world = createWorld(level)
    step(world, [place('coilvine', 6, 1), place('lancegrass', 2, 1)])
    const { events } = playOut(world)
    const byKind = { coilvine: 0, lancegrass: 0 }
    // What each kind took, told from the events: every blow in full but the killing one.
    const hpOf = new Map<number, number>()
    const attacker = new Map(world.plants.map((plant) => [plant.id, plant.kind as keyof typeof byKind]))
    for (const hit of only(events, 'hit')) {
      const before = hpOf.get(hit.insect) ?? 27
      byKind[attacker.get(hit.plant)!] += Math.min(hit.damage, before)
      hpOf.set(hit.insect, before - hit.damage)
    }
    expect(byKind.coilvine).toBeGreaterThan(0)
    expect(byKind.lancegrass).toBeGreaterThan(0)
    expect(world.stats.damageByPlant).toEqual([byKind.coilvine, 0, byKind.lancegrass])
  })

  it('has one entry per offered plant, and its entries add up to the plants’ share', () => {
    const world = createWorld(lane([wave('6A@0.5', '1S+1')]))
    step(world, [place('coilvine', 4, 1), place('lancegrass', 6, 1)])
    playOut(world, { 100: [SPRAY(2, 0)] })
    expect(world.stats.damageByPlant).toHaveLength(world.level.plants.length)
    expect(sum(world.stats.damageByPlant)).toBe(world.stats.damageBySource.plant)
    expect(world.stats.damageBySource.spray).toBeGreaterThan(0)
  })

  it('a grown plant’s blows are booked under what it became', () => {
    const world = createWorld(lane([wave('1A'), wave('1A')]))
    step(world, [place('bramblet', 4, 1), CALL])
    runUntil(world, (w) => w.phase === 'calm')
    expect(world.stats.damageByPlant).toEqual([0, 0, 0, 0])
    step(world, [{ type: 'grow', x: 4, y: 1, into: 'coilvine' }, CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats.damageByPlant).toEqual([0, 0, 27, 0])
  })
})

describe('Damage: spray and fire are booked under their own source', () => {
  it('a cloud: dps * TICK_DT a tick, under spray', () => {
    const world = walking()
    step(world, [SPRAY(under(world), 0)])
    expect(world.stats.damageBySource).toEqual({ plant: 0, spray: 15 * TICK_DT, fire: 0, burr: 0, strike: 0 })
    expect(world.insects[0]!.hp).toBe(360 - 15 * TICK_DT)
    expect(world.stats.damageByPlant).toEqual([0, 0, 0, 0])
  })

  it('a burning cell, and the afterburn once the fire is out: both under fire', () => {
    const world = walking()
    step(world, [FIRE(under(world), 0)])
    expect(world.stats.damageBySource).toEqual({ plant: 0, spray: 0, fire: 30 * TICK_DT, burr: 0, strike: 0 })
    // The fire burns out after its 4 seconds; the insect is still ablaze for 2 more.
    runUntil(world, (w) => w.zones.length === 0)
    const burned = world.stats.damageBySource.fire
    expect(world.insects[0]!.ablaze).toBeGreaterThan(0)
    step(world)
    expect(world.stats.damageBySource.fire).toBe(burned + 10 * TICK_DT)
    expect(world.stats.damageBySource.spray).toBe(0)
  })

  it('two clouds over one insect do not add up, in hp or in the total', () => {
    const world = walking()
    step(world, [SPRAY(under(world), 0)])
    run(world, COOLDOWN)
    const before = world.stats.damageBySource.spray
    const hp = world.insects[0]!.hp
    step(world, [SPRAY(under(world), 0)])
    expect(world.zones).toHaveLength(2)
    expect(world.stats.damageBySource.spray).toBe(before + 15 * TICK_DT)
    expect(world.insects[0]!.hp).toBe(hp - 15 * TICK_DT)
  })
})

describe('Damage: deathBy names the source of the killing blow', () => {
  it('is null on an insect that lives, however hurt', () => {
    const world = createWorld(lane([wave('1S')]))
    step(world, [place('coilvine', 4, 1), CALL])
    expect(world.insects[0]!.deathBy).toBeNull()
    runUntil(world, (w) => w.insects[0]!.hp < 120)
    expect(world.insects[0]!.deathBy).toBeNull()
  })

  it('a plant: the insect carries "plant", the event says so, and it is gone in the deaths step', () => {
    const world = createWorld(lane([wave('1P', '1S+1')]))
    step(world, [place('coilvine', 4, 1), CALL])
    const aphid = world.insects[0]!
    const died: SimEvent[] = []
    runUntil(world, (_w, events) => died.push(...only(events, 'died')) > 0)
    expect(aphid.deathBy).toBe('plant')
    expect(died).toMatchObject([{ insect: aphid.id, source: 'plant' }])
    expect(world.insects).not.toContain(aphid)
  })

  it.each([
    ['spray', SPRAY],
    ['fire', FIRE],
  ] as const)('%s: the insect carries it and the event says so', (source, drop) => {
    const world = createWorld(lane([wave('1P')]))
    run(world, 30, [CALL])
    const aphid = world.insects[0]!
    const died: SimEvent[] = []
    step(world, [drop(Math.floor(aphid.x), 0)])
    runUntil(world, (_w, events) => died.push(...only(events, 'died')) > 0)
    expect(aphid.deathBy).toBe(source)
    expect(died).toMatchObject([{ insect: aphid.id, source }])
    expect(world.stats.damageBySource[source]).toBeCloseTo(8, 9)
  })

  it('the afterburn kills as fire', () => {
    const world = walking()
    const bug = world.insects[0]!
    step(world, [FIRE(under(world), 0)])
    runUntil(world, (w) => w.zones.length === 0)
    // Out of the flames with a point of hp: what is left of the afterburn finishes it.
    expect(bug.ablaze).toBeGreaterThan(10)
    bug.hp = 1
    const died: SimEvent[] = []
    runUntil(world, (_w, events) => died.push(...only(events, 'died')) > 0)
    expect(bug.deathBy).toBe('fire')
    expect(died).toMatchObject([{ insect: bug.id, source: 'fire' }])
  })

  it('the first blow that takes it to 0 is the one that killed it: the cloud comes before the fire', () => {
    const world = walking()
    const bug = world.insects[0]!
    step(world, [SPRAY(under(world), 0)])
    run(world, COOLDOWN)
    // One tick of spray (0.25) is enough for what is left; the fire of the same tick finds it dead.
    bug.hp = 0.2
    const before = { ...world.stats.damageBySource }
    const events = run(world, 1, [FIRE(under(world), 0)])
    expect(only(events, 'bonusUsed')).toHaveLength(1)
    expect(only(events, 'died')).toMatchObject([{ insect: bug.id, source: 'spray' }])
    expect(bug.deathBy).toBe('spray')
    // A dead insect is not hurt again: the fire took nothing, and the spray only the 0.2 that was there.
    expect(world.stats.damageBySource.fire).toBe(before.fire)
    expect(world.stats.damageBySource.spray).toBe(before.spray + 0.2)
  })

  it('a later plant in the same tick does not strike the dead, and the first keeps the kill', () => {
    // Two Coilvines with the burrow in their rings, both ready as the aphid appears: the first kills
    // it, the second finds nobody.
    const world = createWorld(lane([wave('1P')]))
    const events = run(world, 1, [place('coilvine', 0, 1), place('coilvine', 1, 1), CALL])
    expect(only(events, 'attack')).toMatchObject([{ plant: 0 }])
    expect(only(events, 'died')).toMatchObject([{ source: 'plant' }])
    expect(world.stats.damageBySource.plant).toBe(8)
    expect(world.plants[1]).toMatchObject({ cooldown: 0, lastAttackTick: -1 })
  })

  it('after any step no listed insect carries one: the dead are cleared in the deaths step', () => {
    const world = createWorld(lane([wave('8P@0.2', '4A@0.5', '2S+1')]))
    step(world, [place('coilvine', 4, 1), place('lancegrass', 6, 1), CALL])
    let deaths = 0
    for (let t = 0; t < 2000 && world.phase === 'wave'; t++) {
      world.events.length = 0
      step(world, t === 120 ? [SPRAY(3, 0)] : t === 260 ? [FIRE(4, 0)] : [])
      deaths += only(world.events, 'died').length
      for (const insect of world.insects) {
        expect(insect.hp).toBeGreaterThan(0)
        expect(insect.deathBy).toBeNull()
      }
    }
    expect(deaths).toBeGreaterThan(5)
  })
})

describe('hpLeaked: the hp an insect had when it bit (row 123)', () => {
  it('an unhurt insect leaks all of its hp', () => {
    const world = createWorld(lane([wave('1A', '1S')]))
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats.leaks).toBe(2)
    expect(world.stats.hpLeaked).toBe(27 + 120)
  })

  it('a hurt one leaks what it had left', () => {
    const world = createWorld(lane([wave('1S')]))
    step(world, [place('coilvine', 4, 1), CALL])
    let left = 0
    runUntil(world, (w) => {
      if (w.insects.length > 0) left = w.insects[0]!.hp
      return w.phase === 'won'
    })
    expect(world.stats.leaks).toBe(1)
    expect(left).toBeLessThan(120)
    expect(world.stats.hpLeaked).toBe(left)
    expect(world.stats.damageBySource.plant).toBe(120 - left)
  })

  it('on a scaled wave it is the scaled hp', () => {
    const world = createWorld(lane([{ ...wave('1A'), hpScale: 3 }]))
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats.hpLeaked).toBe(81)
  })

  it('a kill leaks nothing', () => {
    const world = createWorld(lane([wave('1P')]))
    step(world, [place('coilvine', 4, 1), CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats).toMatchObject({ kills: 1, leaks: 0, hpLeaked: 0 })
  })
})

describe('peakInsects: the most live insects on the field at one time', () => {
  it('follows the crowd up and never comes down', () => {
    const world = createWorld(lane([wave('5A@0.5'), wave('2A@0.5')]))
    step(world, [CALL])
    expect(world.stats.peakInsects).toBe(1)
    let most = 0
    runUntil(world, (w) => {
      most = Math.max(most, w.insects.length)
      expect(w.stats.peakInsects).toBe(most)
      return w.phase === 'calm'
    })
    expect(world.stats.peakInsects).toBe(5)
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats.peakInsects).toBe(5)
  })

  it('counts two waves fought at once', () => {
    const world = createWorld(lane([wave('3A@0.5'), wave('3R@0.2')]))
    step(world, [CALL])
    runUntil(world, (w) => w.spawningDone)
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'won')
    expect(world.stats.rushes).toBe(1)
    expect(world.stats.peakInsects).toBe(6)
  })

  it('is taken before the tick’s damage: an insect killed on the tick it appeared was counted', () => {
    // The Coilvine on (1,1) has the burrow in its ring and is ready as the aphid appears.
    const world = createWorld(lane([wave('1P')]))
    const events = run(world, 1, [place('coilvine', 1, 1), CALL])
    expect(events.map((event) => event.type)).toContain('died')
    expect(world.insects).toHaveLength(0)
    expect(world.stats.peakInsects).toBe(1)
  })

  it('is taken before the zones burn: an insect the cloud kills on a tick was counted on it', () => {
    // Two ants a second apart. The first walks alone for 60 ticks; on the tick the second appears the
    // cloud takes the first one's last hp. Both were alive when the crowd was counted.
    const world = createWorld(lane([wave('2A@1')]))
    run(world, 60, [CALL])
    expect(world.insects).toHaveLength(1)
    expect(world.stats.peakInsects).toBe(1)
    world.insects[0]!.hp = 0.2
    const events = run(world, 1, [SPRAY(under(world), 0)])
    expect(only(events, 'spawned')).toHaveLength(1)
    expect(only(events, 'died')).toMatchObject([{ insect: 0, source: 'spray' }])
    expect(world.insects).toHaveLength(1)
    expect(world.stats.peakInsects).toBe(2)
  })

  it('is not raised on the tick the losing bite ends', () => {
    // First find the tick on which a lone rove bites; then send three ants on exactly that tick.
    const short = (waves: WaveDef[]) => drawLevel(['E.A'], { appleBites: 1, waves })
    const probe = createWorld(short([wave('1R')]))
    step(probe, [CALL])
    const ticks = runUntil(probe, (w) => w.phase === 'lost')
    const world = createWorld(short([wave('1R', `3A@0+${ticks / 60}`)]))
    step(world, [CALL])
    expect(world.pending[0]!.tick).toBe(ticks)
    run(world, ticks - 1)
    expect(world.stats.peakInsects).toBe(1)
    const events = run(world, 1)
    expect(only(events, 'spawned')).toHaveLength(3)
    expect(only(events, 'lost')).toHaveLength(1)
    // The three are listed, and the tick ended before anything was counted.
    expect(world.insects).toHaveLength(3)
    expect(world.stats.peakInsects).toBe(1)
    expect(world.stats.spawned).toBe(4)
  })
})

describe('the counters of a fight', () => {
  it('an insect’s id is stats.spawned as it appears, so ids follow the order of appearance', () => {
    const world = createWorld(lane([wave('3P@0.2', '2A@0.5'), wave('2R@0.3')]))
    step(world, [place('coilvine', 4, 1)])
    const { events } = playOut(world)
    const spawned = only(events, 'spawned')
    expect(spawned.map((event) => event.insect)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(world.stats.spawned).toBe(7)
    // Killed or leaked, every one of them left: the count the ids come from only grows.
    expect(world.stats.kills + world.stats.leaks).toBe(7)
    expect(world.stats.kills).toBeGreaterThan(0)
  })

  it('wavesCleared counts the waveCleared events', () => {
    const world = createWorld(lane([wave('1A'), wave('1R'), wave('2P')]))
    const { events } = playOut(world)
    expect(only(events, 'waveCleared')).toHaveLength(3)
    expect(world.stats.wavesCleared).toBe(3)
  })

  it('rushes counts the calls made on top of a wave, and no call from calm', () => {
    const world = createWorld(lane([wave('1A'), wave('1A'), wave('1A'), wave('1A')]))
    step(world, [CALL])
    expect(world.stats.rushes).toBe(0)
    step(world, [CALL])
    step(world, [CALL])
    expect(world.stats.rushes).toBe(2)
    runUntil(world, (w) => w.phase === 'calm')
    step(world, [CALL])
    expect(world.stats.rushes).toBe(2)
  })

  it('bonusUses counts the drops of each kind under its place in the tray', () => {
    const level = lane([wave('3S@1')], {
      bonuses: [
        { id: 'fire', charges: 1 },
        { id: 'spray', charges: 2 },
      ],
    })
    const world = createWorld(level)
    step(world, [CALL])
    expect(world.stats.bonusUses).toEqual([0, 0])
    step(world, [SPRAY(1, 0)])
    expect(world.stats.bonusUses).toEqual([0, 1])
    run(world, COOLDOWN)
    step(world, [SPRAY(1, 0)])
    run(world, COOLDOWN)
    step(world, [FIRE(1, 0)])
    expect(world.stats.bonusUses).toEqual([1, 2])
    expect(world.stats.bonusesUsed).toBe(3)
  })

  it('a refused drop raises neither count', () => {
    const world = createWorld(lane([wave('3S@1')]))
    const events = run(world, 1, [SPRAY(1, 0)])
    expect(only(events, 'rejected')).toMatchObject([{ reason: 'calm' }])
    step(world, [CALL])
    step(world, [SPRAY(1, 0)])
    // The shared cooldown is running: the fire is refused.
    const again = run(world, 1, [FIRE(1, 0)])
    expect(only(again, 'rejected')).toMatchObject([{ reason: 'cooldown' }])
    expect(world.stats.bonusUses).toEqual([1, 0])
    expect(world.stats.bonusesUsed).toBe(1)
  })
})
