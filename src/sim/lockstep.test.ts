/**
 * The abilities and bonuses of slice 2 under the determinism rules: a game with every one of them in
 * play, cloned mid-fight and stepped side by side, keeps the same hash on every tick; and the previews
 * (walkerWay, under a ghost too, snipTargets and dashRuns) leave the world exactly as they found it.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { abilityOf, cloneWorld, dashRuns, hashWorld, snipTargets, step, walkerWay } from './index.ts'
import { createRng, nextInt } from './rng.ts'
import { createWorld, drawLevel, randomCommands } from './testkit.ts'
import type { BonusId, SimEvent, World } from './types.ts'

const TICKS = 4000
const live = (world: World) => world.phase === 'calm' || world.phase === 'wave'

describe('determinism with the abilities', () => {
  it('slice 2: with every ability and bonus in play, clones keep lockstep and the previews touch nothing', () => {
    // An open bed with the slice 2 species in every wave and the five bonuses in the tray.
    const level = drawLevel(['E...........', '............', '............', '...........A'], {
      plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'hitchburr'],
      bonuses: (['spray', 'fire', 'can', 'tea', 'whistle'] as BonusId[]).map((id) => ({ id, charges: 9 })),
      waves: Array.from({ length: 40 }, () => wave('3L@1', '2K@1.5', '2N@1', '1H+2', '6A@0.5+1', '3S@1+3')),
      appleBites: 1_000_000,
      startDew: 5000,
      maxTier: 3,
    })
    const world = createWorld(level, 4)
    const script = createRng(19)
    const drops = createRng(23)
    const clones: World[] = []
    const heard = new Set<SimEvent['type']>()
    const causes = new Set<string>()
    for (let t = 0; t < TICKS; t++) {
      const commands = randomCommands(script, world)
      if (world.phase === 'wave' && nextInt(drops, 40) === 0) {
        // Aimed where it can land: the whistle at a bug, the tea at a plant, the mud anywhere.
        const pick = nextInt(drops, 3)
        const bug = world.insects[nextInt(drops, world.insects.length + 1)]
        const plant = world.plants[nextInt(drops, world.plants.length + 1)]
        const x = nextInt(drops, world.cols)
        const y = nextInt(drops, world.rows)
        if (pick === 0 && bug)
          commands.push({ type: 'bonus', bonus: 'whistle', x: Math.floor(bug.x), y: Math.floor(bug.y) })
        else if (pick === 1 && plant) commands.push({ type: 'bonus', bonus: 'tea', x: plant.x, y: plant.y })
        else commands.push({ type: 'bonus', bonus: 'can', x, y })
      }
      if (t === 500 || t === 1500 || t === 2500) clones.push(cloneWorld(world))
      // The previews of every walker, under a ghost too, change nothing.
      const before = hashWorld(world)
      for (const insect of world.insects) {
        if (insect.hp <= 0) continue
        const def = world.defs.insects[insect.kind]
        const way = walkerWay(world, insect)
        walkerWay(world, insect, way[2] ?? -1)
        const snip = abilityOf(def, 'snip')
        if (snip) snipTargets(world, way, snip.every, way[1] ?? -1, insect.snipWait)
        const dash = abilityOf(def, 'dash')
        if (dash) dashRuns(way, world.cols, dash.minCells)
      }
      expect(hashWorld(world)).toBe(before)
      step(world, commands)
      for (const event of world.events) {
        heard.add(event.type)
        if (event.type === 'wilted') causes.add(event.cause)
      }
      world.events.length = 0
      for (const clone of clones) {
        step(clone, commands)
        clone.events.length = 0
        expect(hashWorld(clone)).toBe(hashWorld(world))
      }
    }
    expect(live(world)).toBe(true)
    expect(clones).toHaveLength(3)
    for (const clone of clones) expect({ ...clone, events: [] }).toEqual({ ...world, events: [] })
    // Every ability acted, and every slice 2 bonus landed.
    expect(world.stats.healed).toBeGreaterThan(0)
    expect(world.stats.damageBySource.strike).toBeGreaterThan(0)
    expect([...causes].sort()).toEqual(['snip', 'stench'])
    for (const type of ['stench', 'dashStarted', 'strike'] as const) expect(heard.has(type), type).toBe(true)
    expect(world.stats.bonusUses.slice(2).every((n) => n > 0)).toBe(true)
    expect(TEST_DEFS.insects.rhino.abilities.map((a) => a.kind)).toContain('unslowable')
  })
})
