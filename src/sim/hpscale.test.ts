/**
 * A wave's hp scale: an insect appears with hp = maxHp = def.hp * hpScale of its wave, and nothing else
 * about it is scaled. Rows 115, 116, 118 and 119 of the interaction table, as far as slice 0 goes.
 *
 * Numbers are those of TEST_DEFS (fixtures.ts): ant 27 hp, shield 120 hp with armour 6 and 3 bites,
 * aphid 8 hp; coilvine 28 damage every 84 ticks; lancegrass 10 damage; spray 15 a second.
 */
import { describe, expect, it } from 'vitest'
import { TEST_LEVELS, wave } from './fixtures.ts'
import { hashWorld, step } from './index.ts'
import { createRng } from './rng.ts'
import { createWorld, drawLevel, only, randomCommands, runUntil, validateLevel } from './testkit.ts'
import type { Command, LevelDef, PlantId, SimEvent, WaveDef, World } from './types.ts'

const CALL: Command = { type: 'call' }
const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })
const scaled = (hpScale: number, ...groups: string[]): WaveDef => ({ ...wave(...groups), hpScale })

/** A straight walk along row 0 with row 1 to build on: a plant on (4,1) has (3,0), (4,0), (5,0) in its ring. */
const lane = (...waves: WaveDef[]) => drawLevel(['E.......A', '.........'], { waves })

/** Steps to the end of the level or `limit` ticks, returning every event. */
function record(world: World, commands: Command[], limit = 3000): SimEvent[] {
  const events: SimEvent[] = []
  for (let i = 0; i < limit; i++) {
    world.events.length = 0
    step(world, i === 0 ? commands : [])
    events.push(...world.events)
    if (world.phase === 'won' || world.phase === 'lost') break
  }
  return events
}

describe('hp scale: maximum hp (row 115)', () => {
  it('an insect appears with hp = maxHp = def.hp * hpScale of its wave', () => {
    const world = createWorld(lane(scaled(2, '1A', '1S', '1P')))
    step(world, [CALL])
    expect(world.insects.map((i) => [i.kind, i.hp, i.maxHp])).toEqual([
      ['ant', 54, 54],
      ['shield', 240, 240],
      ['aphid', 16, 16],
    ])
  })

  it('the scale may be any number above 0: one multiplication, nothing rounded', () => {
    for (const scale of [0.5, 1.1, 1.05, 3]) {
      const world = createWorld(lane(scaled(scale, '1A')))
      step(world, [CALL])
      expect(world.insects[0]!.hp).toBe(27 * scale)
      expect(world.insects[0]!.maxHp).toBe(27 * scale)
    }
  })

  it('it keeps that maximum for life, whatever it loses', () => {
    const world = createWorld(lane(scaled(2, '1S')))
    step(world, [place('coilvine', 4, 1), CALL])
    runUntil(world, (w) => w.insects[0]!.hp < 240)
    expect(world.insects[0]).toMatchObject({ hp: 240 - 22, maxHp: 240 })
    runUntil(world, (w) => w.insects[0]!.hp < 240 - 22)
    expect(world.insects[0]).toMatchObject({ hp: 240 - 44, maxHp: 240 })
  })

  it('a wave without the field spawns exactly the species’ hp', () => {
    const world = createWorld(lane(wave('1A', '1S')))
    step(world, [CALL])
    expect(world.insects.map((i) => [i.hp, i.maxHp])).toEqual([
      [27, 27],
      [120, 120],
    ])
  })

  it('a wave with hpScale 1 and the same wave without the field give the same hash on every tick', () => {
    for (const level of TEST_LEVELS) {
      const plain: LevelDef = { ...level, appleBites: 1_000_000 }
      const ones: LevelDef = { ...plain, waves: plain.waves.map((w) => ({ ...w, hpScale: 1 })) }
      const a = createWorld(plain, 3)
      const b = createWorld(ones, 3)
      // Careless play, the same for both: the script reads the world, and the worlds stay alike.
      const scriptA = createRng(19)
      const scriptB = createRng(19)
      for (let t = 0; t < 3000; t++) {
        step(a, randomCommands(scriptA, a))
        step(b, randomCommands(scriptB, b))
        a.events.length = 0
        b.events.length = 0
        if (hashWorld(b) !== hashWorld(a)) throw new Error(`${level.id}: the hashes part on tick ${t}`)
      }
      // The run was worth comparing: insects fought and fell in both, to the same numbers.
      expect(a.stats.kills + a.stats.leaks).toBeGreaterThan(10)
      expect(b.insects.map((i) => [i.id, i.hp, i.maxHp])).toEqual(a.insects.map((i) => [i.id, i.hp, i.maxHp]))
      expect(b.stats).toEqual(a.stats)
    }
  })

  it('a scale that is not a number above 0 is refused: such a wave would spawn the dead', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      const level = lane(scaled(bad, '1A'))
      expect(validateLevel(level).join('\n')).toMatch(/wave 1: hpScale/)
      expect(() => createWorld(level)).toThrow(/hpScale/)
    }
    expect(validateLevel(lane(scaled(0.25, '1A')))).toEqual([])
    expect(validateLevel(lane(wave('1A'), scaled(4, '1A')))).toEqual([])
  })
})

describe('hp scale: everything else on the insect is as authored (row 116)', () => {
  it('speed and bites: a scaled Shield Bug reaches the apple on the same tick and takes the same bites', () => {
    const walk = (first: WaveDef) => {
      const world = createWorld(lane(first))
      const events = record(world, [CALL])
      return { tick: world.tick, bites: only(events, 'bite') }
    }
    const plain = walk(wave('1S'))
    const heavy = walk(scaled(3, '1S'))
    expect(heavy.tick).toBe(plain.tick)
    expect(heavy.bites).toEqual(plain.bites)
    expect(heavy.bites).toEqual([{ type: 'bite', insect: 0, kind: 'shield', bites: 3, bitesLeft: 17 }])
  })

  it('armour: a blow on a scaled Shield Bug is blocked by 6, as on any other', () => {
    const world = createWorld(lane(scaled(2, '1S')))
    const events = record(world, [place('coilvine', 4, 1), CALL], 300)
    expect(only(events, 'hit')[0]).toMatchObject({ damage: 22, blocked: 6 })
  })

  it('what hurts it: spray and fire take the same hp a tick from a scaled insect', () => {
    const burnt = (first: WaveDef) => {
      const world = createWorld(lane(first))
      step(world, [CALL])
      const full = world.insects[0]!.hp
      step(world, [{ type: 'bonus', bonus: 'spray', x: 0, y: 0 }])
      const afterSpray = world.insects[0]!.hp
      // The shared cooldown of the bonuses is 2 seconds.
      for (let t = 0; t < 120; t++) step(world)
      const before = world.insects[0]!.hp
      step(world, [{ type: 'bonus', bonus: 'fire', x: world.insects[0]!.cell, y: 0 }])
      return { spray: full - afterSpray, both: before - world.insects[0]!.hp }
    }
    const plain = burnt(wave('1S'))
    const heavy = burnt(scaled(4, '1S'))
    // Spray: 15 a second, a quarter of a point a tick. Then spray and fire together: three quarters.
    expect(plain).toEqual({ spray: 0.25, both: 0.75 })
    expect(heavy).toEqual(plain)
  })
})

describe('hp scale: two waves on the field (row 118)', () => {
  /** A Shield Bug, then by a rush one Ant of a scaled wave, past a Coilvine on (4,1). */
  const rushed = (antScale: number) => {
    const world = createWorld(lane(wave('1S'), scaled(antScale, '1A')))
    step(world, [place('coilvine', 4, 1), CALL])
    // The first wave has finished spawning, so the second may be rushed on top of it.
    step(world, [CALL])
    expect(only(world.events, 'waveStarted').map((e) => e.rush)).toEqual([false, true])
    return world
  }

  it('each insect keeps the scale of its own wave', () => {
    const world = rushed(5)
    expect(world.insects.map((i) => [i.kind, i.wave, i.hp, i.maxHp])).toEqual([
      ['shield', 0, 120, 120],
      ['ant', 1, 135, 135],
    ])
  })

  it('toughest compares maxHp: an Ant of a heavily scaled wave ranks above a plain Shield Bug', () => {
    /** The lashes of the Coilvine while both insects are in its ring: whom it took, by id. */
    const picked = (antScale: number) => {
      const world = rushed(antScale)
      const together: number[] = []
      for (let t = 0; t < 600 && world.phase === 'wave'; t++) {
        world.events.length = 0
        const inRing = world.insects.filter((i) => i.cell >= 3 && i.cell <= 5).length
        step(world)
        const attack = only(world.events, 'attack')[0]
        if (attack && inRing === 2) together.push(...attack.targets)
      }
      return together
    }
    // 27 * 5 = 135 is above the bug's 120: the ant is the toughest, even after it has been hurt.
    const heavy = picked(5)
    expect(heavy.length).toBeGreaterThan(0)
    expect(new Set(heavy)).toEqual(new Set([1]))
    // 27 * 4 = 108 is below it: the bug comes first, as it does when nothing is scaled.
    const lighter = picked(4)
    expect(lighter.length).toBeGreaterThan(0)
    expect(new Set(lighter)).toEqual(new Set([0]))
  })
})

describe('hp scale: bounty and the jar (row 119)', () => {
  it('dew per kill and per wave, and the jar, do not grow with it', () => {
    const income = (first: WaveDef) => {
      const world = createWorld(lane(first, wave('1A')))
      // Four Coilvines along the walk: enough to kill a scaled ant before the apple.
      const events = record(
        world,
        [
          place('coilvine', 1, 1),
          place('coilvine', 3, 1),
          place('coilvine', 5, 1),
          place('coilvine', 7, 1),
          CALL,
        ],
        1500,
      )
      return {
        died: only(events, 'died').map((e) => [e.kind, e.bounty]),
        cleared: only(events, 'waveCleared').slice(0, 1),
        jar: world.jar,
        earned: world.stats.dewEarned,
      }
    }
    const plain = income(wave('1A'))
    const heavy = income(scaled(3, '1A'))
    expect(plain.died[0]).toEqual(['ant', 2])
    expect(plain.cleared).toEqual([{ type: 'waveCleared', wave: 0, bonus: 12, jar: 40 }])
    expect(heavy).toEqual(plain)
  })
})
