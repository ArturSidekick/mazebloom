import { describe, expect, it } from 'vitest'
import { TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { UNREACHABLE, neighbour } from './grid.ts'
import { checkPlace, checkUpgrade, dareStatus, evaluateStars, step } from './index.ts'
import { createRng, nextInt } from './rng.ts'
import { createWorld, drawLevel, randomCommands } from './testkit.ts'
import { TERRAIN_WALK, type World } from './types.ts'

const TICKS = 40000

/** Everything that must hold after any step, whatever the player did. Returns the first thing that does not. */
function broken(world: World): string | null {
  const { cols, rows, flow, level } = world
  const size = cols * rows
  const finite = Number.isFinite

  if (![world.dew, world.bites, world.jar, world.bonusCooldown, world.tick, world.wave].every(finite))
    return 'NaN'
  if (world.dew < 0) return `dew ${world.dew}`
  if (world.dew !== level.startDew + world.stats.dewEarned - world.stats.dewSpent)
    return 'dew does not add up'
  if (world.bites < 0 || (world.bites === 0) !== (world.phase === 'lost')) return `bites ${world.bites}`
  if (world.jar < 0 || world.jar > TEST_RULES.jarFull) return `jar ${world.jar}`
  if (world.bonusCooldown < 0) return 'bonus cooldown'
  for (const offered of level.bonuses) {
    const charges = world.charges[offered.id]
    if (charges === undefined || charges < 0 || charges > offered.charges) return `charges of ${offered.id}`
  }

  // The maze rule: every entrance has a route that ends on the apple.
  for (let i = 0; i < world.entranceCells.length; i++) {
    const cell = world.entranceCells[i]!
    const route = world.routes[i]!
    if (flow[cell] === UNREACHABLE) return `entrance ${i} is cut off`
    if (route[0] !== cell || route.at(-1) !== world.appleCell) return `route ${i} has the wrong ends`
    if (route.length - 1 !== flow[cell]) return `route ${i} is not a shortest way`
  }

  // Plants: in id order, one per cell, and the grid agrees with them.
  let plantCells = 0
  for (let c = 0; c < size; c++) {
    const id = world.plantAt[c]!
    if (id >= 0) plantCells += 1
    if (world.walkable[c] !== (world.terrain[c]! & TERRAIN_WALK && id < 0 ? 1 : 0)) return `walkable[${c}]`
  }
  if (plantCells !== world.plants.length) return 'plantAt and plants disagree'
  for (let i = 0; i < world.plants.length; i++) {
    const plant = world.plants[i]!
    if (i > 0 && plant.id <= world.plants[i - 1]!.id) return 'plants out of id order'
    if (world.plantAt[plant.cell] !== plant.id || plant.cell !== plant.y * cols + plant.x)
      return 'plant off its cell'
    if (plant.rooting < 0 || plant.cooldown < 0) return 'plant timers'
    if (plant.spentNow < 0 || plant.spentBefore < 0) return 'plant spending'
    if (world.phase === 'wave' && plant.spentNow !== 0) return 'spentNow during a wave'
    if (!level.plants.includes(plant.kind)) return `a ${plant.kind} on a level without it`
    // Tiers: one the plant has, never above the level's cap, and paid for tier by tier.
    const tiers = world.defs.plants[plant.kind].tiers
    if (!Number.isInteger(plant.tier) || plant.tier < 1 || plant.tier > tiers.length)
      return `tier ${plant.tier}`
    if (level.maxTier !== undefined && plant.tier > level.maxTier) return `tier ${plant.tier} above the cap`
    let price = 0
    for (let t = 0; t < plant.tier; t++) price += tiers[t]!.cost
    if (plant.spentNow + plant.spentBefore !== price) return `a ${plant.kind} that cost something else`
  }

  // Insects: in id order, on walkable ground, always able to reach the apple.
  const perWave = level.waves.map(() => 0)
  for (let i = 0; i < world.insects.length; i++) {
    const insect = world.insects[i]!
    if (i > 0 && insect.id <= world.insects[i - 1]!.id) return 'insects out of id order'
    const numbers = [insect.hp, insect.x, insect.y, insect.progress, insect.slow, insect.walked, insect.lane]
    if (!numbers.every(finite)) return 'NaN in an insect'
    if (insect.progress < 0 || insect.progress >= 1) return `progress ${insect.progress}`
    if (!world.walkable[insect.from] || !world.walkable[insect.to]) return 'an insect inside a wall'
    if (flow[insect.to] === UNREACHABLE) return 'an insect is cut off'
    if (neighbour(cols, rows, insect.from, insect.heading) !== insect.to)
      return 'an insect off the grid lines'
    if (insect.cell !== (insect.progress < 0.5 ? insect.from : insect.to)) return 'insect.cell'
    if (world.phase !== 'lost' && insect.hp <= 0) return 'a dead insect was left on the field'
    perWave[insect.wave]! += 1
  }
  for (let i = 0; i < world.pending.length; i++) {
    const spawn = world.pending[i]!
    if (i > 0 && spawn.tick < world.pending[i - 1]!.tick) return 'pending out of order'
    if (world.phase === 'wave' && spawn.tick < world.tick) return 'a spawn was missed'
    perWave[spawn.wave]! += 1
  }
  for (let w = 0; w < perWave.length; w++) {
    if (world.waveRemaining[w] !== perWave[w]) return `waveRemaining[${w}]`
  }

  if (world.phase === 'calm' && world.insects.length + world.pending.length + world.zones.length > 0) {
    return 'calm is not calm'
  }
  if (world.phase === 'wave' && world.insects.length + world.pending.length === 0)
    return 'a wave with nothing in it'
  if ((world.wave === level.waves.length) !== (world.phase === 'won')) return `wave ${world.wave}`
  if (world.zones.some((zone) => zone.ttl <= 0)) return 'an expired zone'

  // The counters: every insect that left a burrow walks, was killed or bit; every drop is booked under
  // its own bonus; the plants' damage is the tray's damage; the peaks cover what stands in a fight.
  const stats = world.stats
  if (stats.spawned !== stats.kills + stats.leaks + world.insects.length) return `spawned ${stats.spawned}`
  let drops = 0
  for (const uses of stats.bonusUses) drops += uses
  if (drops !== stats.bonusesUsed) return 'bonusUses'
  let byPlants = 0
  for (const dealt of stats.damageByPlant) byPlants += dealt
  if (Math.abs(byPlants - stats.damageBySource.plant) > 1e-6 * (1 + byPlants)) return 'damageByPlant'
  if (stats.wavesCleared > world.wave || stats.rushes > world.wave) return 'wavesCleared or rushes'
  if (world.phase !== 'calm' && stats.peakPlants < world.plants.length) return 'peakPlants'
  if (stats.peakAttackers > stats.peakPlants || stats.plantsUprooted > stats.plantsSold) return 'peaks'
  if (stats.peakInsects > stats.spawned) return 'peakInsects'
  // The stars are read off the same world.
  const stars = evaluateStars(world)
  if (stars.win !== (world.phase === 'won')) return 'the Win star'
  if (stars.dare !== (dareStatus(world)?.state === 'earned')) return 'the Dare star'
  return null
}

/** Every kind of event, and every refusal, seen by any of the runs below. */
const seen = new Set<string>()

describe('fuzz', () => {
  it.each(TEST_LEVELS)(
    `$name survives ${TICKS} ticks of careless commands with every invariant intact`,
    (level) => {
      const script = createRng(1234 + level.cols)
      let world = createWorld(level, 1)
      let games = 0
      for (let t = 0; t < TICKS; t++) {
        const commands = randomCommands(script, world)
        step(world, commands)
        for (const event of world.events) {
          seen.add(event.type === 'rejected' ? `${event.command}:${event.reason}` : event.type)
        }
        world.events.length = 0
        const problem = broken(world)
        if (problem)
          throw new Error(`tick ${world.tick} of game ${games}: ${problem} after ${JSON.stringify(commands)}`)

        // Now and then, make sure what checkPlace promises is what the next step delivers.
        if (t % 53 === 0 && world.phase !== 'won' && world.phase !== 'lost') {
          const x = nextInt(script, world.cols)
          const y = nextInt(script, world.rows)
          const check = checkPlace(world, 'bramblet', x, y)
          const plants = world.plants.length
          step(world, [{ type: 'place', plant: 'bramblet', x, y }])
          expect(world.plants.length).toBe(plants + (check.ok ? 1 : 0))
          if (check.ok) expect(world.routes).toEqual(check.routes)
          world.events.length = 0
          expect(broken(world)).toBeNull()
        }

        if (world.phase === 'won' || world.phase === 'lost') {
          seen.add(world.phase)
          games += 1
          world = createWorld(level, games + 1)
        }
      }
      // The run has to have gone somewhere.
      expect(games).toBeGreaterThan(1)
    },
    30000,
  )

  it.each(TEST_LEVELS)(
    '$name with an apple that lasts: careless play reaches the last wave and wins, invariants intact',
    (level) => {
      // On the real level careless play is eaten long before the late waves, the big crowds and 'won'.
      const endless = { ...level, appleBites: 1_000_000 }
      const script = createRng(4321 + level.cols)
      let world = createWorld(endless, 1)
      let wins = 0
      let crowd = 0
      for (let t = 0; t < 30000; t++) {
        const commands = randomCommands(script, world)
        step(world, commands)
        for (const event of world.events) seen.add(event.type)
        world.events.length = 0
        crowd = Math.max(crowd, world.insects.length + world.pending.length)
        const problem = broken(world)
        if (problem) throw new Error(`tick ${world.tick}: ${problem} after ${JSON.stringify(commands)}`)
        if (world.phase === 'won') {
          wins += 1
          world = createWorld(endless, wins + 1)
        }
      }
      expect(wins).toBeGreaterThanOrEqual(2)
      // More insects than the sim's scratch buffers start with, so they have had to grow.
      if (level.id !== 'first-furrow') expect(crowd).toBeGreaterThan(64)
    },
    30000,
  )

  it('a small rich bed capped at the second tier: upgrades, undos and the cap, invariants intact', () => {
    // The fixture levels have no tier cap, and careless play on them is too poor to take a purchase
    // back. Here dew is plenty, the bed is small, and with no rush every wave ends in a calm.
    const level = drawLevel(['E....A', '......', '......'], {
      maxTier: 2,
      allowRush: false,
      startDew: 2000,
      appleBites: 1_000_000,
      waves: Array.from({ length: 12 }, () => wave('2A@0.5')),
      dare: { kind: 'neverSell' },
    })
    const script = createRng(2468)
    let world = createWorld(level, 1)
    let wins = 0
    let checked = 0
    for (let t = 0; t < TICKS; t++) {
      const commands = randomCommands(script, world)
      // What checkUpgrade promises is what the step delivers, cap and all.
      const first = commands[0]
      const aimed = first?.type === 'upgrade' ? first : null
      const promised = aimed ? checkUpgrade(world, aimed.x, aimed.y) : null
      const plant = aimed ? world.plants.find((p) => p.x === aimed.x && p.y === aimed.y) : undefined
      const dew = world.dew
      step(world, commands)
      const outcome = world.events[0]
      if (promised) {
        checked += 1
        if (promised.ok) {
          expect(outcome).toMatchObject({
            type: 'upgraded',
            plant: plant?.id,
            tier: promised.tier,
            cost: promised.cost,
          })
          expect(promised.tier).toBeLessThanOrEqual(2)
        } else {
          expect(outcome).toMatchObject({ type: 'rejected', command: 'upgrade', reason: promised.reason })
          // Refused, it cost nothing: with no other command in the step, dew can only have been earned.
          if (commands.length === 1) expect(world.dew).toBeGreaterThanOrEqual(dew)
        }
      }
      for (const event of world.events) {
        seen.add(event.type === 'rejected' ? `${event.command}:${event.reason}` : event.type)
      }
      world.events.length = 0
      const problem = broken(world)
      if (problem) throw new Error(`tick ${world.tick}: ${problem} after ${JSON.stringify(commands)}`)
      if (world.phase === 'won') {
        wins += 1
        world = createWorld(level, wins + 1)
      }
    }
    expect(wins).toBeGreaterThan(1)
    expect(checked).toBeGreaterThan(100)
  }, 30000)

  it('between them, the runs saw every kind of event and nearly every refusal', () => {
    const events = [
      'placed grown upgraded sold reverted attack hit spawned died bite waveStarted waveCleared',
      'bonusUsed chargeGained lost won',
    ].join(' ')
    const refusals = [
      'place:tray place:bounds place:terrain place:occupied place:insect place:blocks place:reroutes place:dew',
      'grow:bounds grow:empty grow:notWall grow:notAttacker grow:dew',
      'upgrade:bounds upgrade:empty upgrade:top upgrade:cap upgrade:dew',
      'sell:bounds sell:empty sell:wave',
      'bonus:tray bonus:bounds bonus:calm bonus:charges bonus:cooldown',
      'call:fighting',
    ]
    const expected = [events, ...refusals].join(' ').split(' ')
    expect(expected.filter((type) => !seen.has(type))).toEqual([])
  })
})
