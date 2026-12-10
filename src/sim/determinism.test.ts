import { describe, expect, it } from 'vitest'
import { TEST_LEVELS } from './fixtures.ts'
import { cloneWorld, hashWorld, step } from './index.ts'
import { createRng } from './rng.ts'
import { createWorld, randomCommands } from './testkit.ts'
import type { Command, LevelDef, World } from './types.ts'

const TICKS = 4000

/**
 * The campaign with an apple that cannot be eaten in time. Careless play loses a real level within
 * a couple of thousand ticks and a finished world no longer changes, which would prove nothing.
 */
const ENDLESS = TEST_LEVELS.map((level): LevelDef => ({ ...level, appleBites: 1_000_000 }))
const live = (world: World) => world.phase === 'calm' || world.phase === 'wave'

/** Plays `ticks` of careless commands and returns the hash after every one. */
function play(
  level: LevelDef,
  seed: number,
  scriptSeed: number,
  ticks: number,
  each?: (w: World, c: Command[]) => void,
) {
  const world = createWorld(level, seed)
  const script = createRng(scriptSeed)
  const hashes: number[] = []
  for (let t = 0; t < ticks; t++) {
    const commands = randomCommands(script, world)
    each?.(world, commands)
    step(world, commands)
    world.events.length = 0
    hashes.push(hashWorld(world))
  }
  return { world, hashes }
}

describe('determinism', () => {
  it.each(ENDLESS)('$name: the same seed and commands give the same hash on every tick', (level) => {
    const first = play(level, 42, 7, TICKS)
    const second = play(level, 42, 7, TICKS)
    expect(second.hashes).toEqual(first.hashes)
    // The run must have been worth comparing: still going at the end, every tick different from the
    // last, waves fought, things built, bonuses dropped.
    expect(live(first.world)).toBe(true)
    expect(new Set(first.hashes).size).toBe(TICKS)
    expect(first.world.wave).toBeGreaterThanOrEqual(2)
    expect(first.world.stats.plantsPlaced).toBeGreaterThan(5)
    expect(first.world.stats.bonusesUsed).toBeGreaterThan(0)
    expect(first.world.stats.kills).toBeGreaterThan(0)
    expect(first.world.stats.leaks).toBeGreaterThan(10)
  })

  it.each(ENDLESS)('$name: worlds stepped side by side do not disturb each other', (level) => {
    const alone = play(level, 42, 7, TICKS).hashes
    // Every world shares the sim's scratch buffers; interleave two other games, one on another level.
    const other = ENDLESS[(ENDLESS.indexOf(level) + 1) % ENDLESS.length]!
    const noiseA = createWorld(other, 3)
    const noiseB = createWorld(level, 99)
    const scriptA = createRng(11)
    const scriptB = createRng(12)
    const together = play(level, 42, 7, TICKS, () => {
      for (const [noise, script] of [
        [noiseA, scriptA],
        [noiseB, scriptB],
      ] as const) {
        step(noise, randomCommands(script, noise))
        noise.events.length = 0
      }
    }).hashes
    expect(together).toEqual(alone)
    expect(live(noiseA) && live(noiseB)).toBe(true)
    expect(noiseA.stats.kills + noiseA.stats.leaks).toBeGreaterThan(10)
  })

  it.each(ENDLESS)('$name: a clone stays in lockstep with the original', (level) => {
    const clones: World[] = []
    let t = 0
    const original = play(level, 5, 21, TICKS, (world, commands) => {
      if (t === 300 || t === 900 || t === 1700 || t === 3100) {
        // Taken mid-fight, with insects, plants and usually a zone on the field.
        expect(live(world)).toBe(true)
        clones.push(cloneWorld(world))
      }
      for (const clone of clones) {
        expect(hashWorld(clone)).toBe(hashWorld(world))
        step(clone, commands)
        clone.events.length = 0
      }
      t += 1
    })
    expect(clones).toHaveLength(4)
    expect(live(original.world)).toBe(true)
    for (const clone of clones) {
      expect(hashWorld(clone)).toBe(hashWorld(original.world))
      expect({ ...clone, events: [] }).toEqual({ ...original.world, events: [] })
    }
  })

  it('a replay from the recorded commands reaches the same state', () => {
    const level = ENDLESS[1]!
    const record: Command[][] = []
    const first = play(level, 8, 33, TICKS, (_w, commands) => record.push(commands))
    const replay = createWorld(level, 8)
    for (const commands of record) step(replay, commands)
    expect(live(replay)).toBe(true)
    expect(hashWorld(replay)).toBe(hashWorld(first.world))
    // The replay never emptied its events; that must not matter.
    expect(replay.events.length).toBeGreaterThan(1000)
    expect({ ...replay, events: [] }).toEqual({ ...first.world, events: [] })
  })

  it('the seed only decides cosmetics: another seed changes the hash but not the outcome', () => {
    const level = ENDLESS[2]!
    const a = play(level, 1, 7, TICKS)
    const b = play(level, 2, 7, TICKS)
    expect(live(a.world)).toBe(true)
    expect(b.hashes).not.toEqual(a.hashes)
    expect(b.world.stats).toEqual(a.world.stats)
    expect([b.world.phase, b.world.dew, b.world.bites]).toEqual([a.world.phase, a.world.dew, a.world.bites])
  })
})
