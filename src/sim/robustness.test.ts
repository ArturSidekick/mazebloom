/**
 * Robustness and determinism of the simulation. Written as an adversarial review and kept as the
 * regression suite: the tests marked "Was a finding" failed when the review was handed over.
 *
 * Everything here drives the sim through its public surface (index.ts) as a hostile caller or a fuzzer
 * would. A test that fails is a finding against THE RULES in index.ts, not a broken test.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { UNREACHABLE, computeFlow, neighbour, tracePath } from './grid.ts'
import {
  checkBonus,
  checkCall,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  cloneWorld,
  coverageOf,
  createWorld as publicCreateWorld,
  dareStatus,
  evaluateStars,
  hashWorld,
  nextWavePreview,
  plantAtCell,
  plantById,
  plantCoverage,
  step,
  wouldBreakDare,
} from './index.ts'
import { createRng, nextFloat, nextInt, type Rng } from './rng.ts'
import {
  TERRAIN_BUILD,
  TERRAIN_WALK,
  type BonusId,
  type Cell,
  type Command,
  type Dare,
  type Insect,
  type LevelDef,
  type PlantId,
  type SimEvent,
  type World,
} from './types.ts'

// ---------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------

/** The public createWorld, always on the frozen test definitions (fixtures.ts), never the shipping ones. */
const createWorld = (level: LevelDef, seed?: number): World => publicCreateWorld(level, seed, TEST_DEFS)

/** A command built from anything at all, the way a careless or hostile caller would. */
const loose = (fields: Record<string, unknown>) => fields as unknown as Command

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const inner of Object.values(value)) deepFreeze(inner)
  }
  return value
}

/** A frozen private copy, so any write to the level by the sim throws. */
const frozen = (level: LevelDef, over: Partial<LevelDef> = {}): LevelDef =>
  deepFreeze({ ...structuredClone(level), ...over })

const REAL = TEST_LEVELS.map((level) => frozen(level))
/** Careless play is eaten within a few waves; an apple that lasts lets the late waves and 'won' happen. */
const ENDLESS = TEST_LEVELS.map((level) => frozen(level, { appleBites: 1_000_000 }))

/** A level drawn as text: terrain characters plus 'E' (entrances, in reading order) and 'A' (the apple). */
function field(rows: string[], over: Partial<LevelDef> = {}): LevelDef {
  const entrances: Cell[] = []
  let apple: Cell = { x: -1, y: -1 }
  rows.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === 'E') entrances.push({ x, y })
      if (line[x] === 'A') apple = { x, y }
    }
  })
  return deepFreeze({
    id: 'review',
    name: 'Review',
    blurb: '',
    area: 1,
    cols: rows[0]!.length,
    rows: rows.length,
    terrain: rows.map((line) => line.replace(/[EA]/g, '.')),
    entrances,
    apple,
    startDew: 1000,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'] as PlantId[],
    bonuses: [
      { id: 'spray' as BonusId, charges: 2 },
      { id: 'fire' as BonusId, charges: 1 },
    ],
    allowRush: true,
    waves: [wave('1A')],
    crispBites: 17,
    ...over,
  })
}

/** Steps once and returns the events of that step (world.events is emptied first). */
function tick(world: World, commands: readonly Command[] = []): SimEvent[] {
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

/** Steps until `done`, returning the events of the last step. */
function until(world: World, done: (world: World) => boolean, limit = 50_000): SimEvent[] {
  for (let i = 0; i < limit; i++) {
    const events = tick(world)
    if (done(world)) return events
  }
  throw new Error(`condition not reached within ${limit} ticks`)
}

const types = (events: readonly SimEvent[]) => events.map((e) => e.type)
const rejections = (events: readonly SimEvent[]) =>
  events.filter((e) => e.type === 'rejected').map((e) => `${e.command}:${e.reason}`)
const label = (event: SimEvent) => (event.type === 'rejected' ? `rejected:${event.reason}` : event.type)

/** Everything in the world, typed arrays, level and events included, as one comparable string. */
const snapshot = (world: World) => JSON.stringify(world)
/** The same without the events. */
const stateOf = (world: World) => JSON.stringify({ ...world, events: null })

// --- the hostile command generator --------------------------------------------------------------------

/** Values no cell coordinate should ever be. */
const WEIRD: readonly unknown[] = [
  NaN,
  Infinity,
  -Infinity,
  0.5,
  -0.5,
  2.999999999,
  3.0000000001,
  1e308,
  -1e308,
  2 ** 31,
  2 ** 32,
  2 ** 32 + 1,
  2 ** 53,
  -(2 ** 31),
  Number.MIN_VALUE,
  Number.MAX_SAFE_INTEGER,
  -1,
  -7,
  '3',
  '',
  null,
  undefined,
  true,
  [2],
  {},
]
const PLANT_CHOICES: readonly unknown[] = [
  'bramblet',
  'bramblet',
  'bramblet',
  'bramblet',
  'lancegrass',
  'lancegrass',
  'coilvine',
  'coilvine',
  'gumweed',
  'gumweed',
  'nope',
  'toString',
  '__proto__',
  'constructor',
  '',
  undefined,
  null,
  42,
]
/**
 * On a level that offers a plant of slice 1 the hostile player buys those too. Only there: on the other
 * levels the script draws exactly what it always drew.
 */
const PLANT_CHOICES_S1: readonly unknown[] = [
  ...PLANT_CHOICES,
  'scatterpod',
  'scatterpod',
  'hitchburr',
  'hitchburr',
  'hitchburr',
  'arrowleaf',
  'arrowleaf',
  'duskbloom',
  'duskbloom',
]
const NEW_PLANTS: readonly PlantId[] = ['scatterpod', 'hitchburr', 'arrowleaf', 'duskbloom']
const plantChoices = (world: World) =>
  world.level.plants.some((plant) => NEW_PLANTS.includes(plant)) ? PLANT_CHOICES_S1 : PLANT_CHOICES
const BONUS_CHOICES: readonly unknown[] = [
  'spray',
  'spray',
  'spray',
  'fire',
  'fire',
  'fire',
  'nope',
  '__proto__',
  'hasOwnProperty',
  undefined,
  7,
]
const KNOWN_TYPES = new Set(['place', 'grow', 'upgrade', 'sell', 'bonus', 'call'])
const OUTCOMES = new Set([
  'placed',
  'grown',
  'upgraded',
  'sold',
  'reverted',
  'bonusUsed',
  'waveStarted',
  'rejected',
])

const pick = <T>(rng: Rng, from: readonly T[]): T => from[nextInt(rng, from.length)]!

function coordinate(rng: Rng, size: number): unknown {
  return nextInt(rng, 9) === 0 ? pick(rng, WEIRD) : nextInt(rng, size + 2) - 1
}

function oneHostile(rng: Rng, world: World): Command {
  let x = coordinate(rng, world.cols)
  let y = coordinate(rng, world.rows)
  const kind = nextInt(rng, 20)
  if (kind < 9) {
    // One time in three aim at the trail: that is where the maze rule has something to say.
    const route = world.routes[nextInt(rng, world.routes.length)]
    if (route && route.length > 0 && nextInt(rng, 3) === 0) {
      const cell = pick(rng, route)
      x = cell % world.cols
      y = Math.floor(cell / world.cols)
    }
    return loose({ type: 'place', plant: pick(rng, plantChoices(world)), x, y })
  }
  if (kind < 14) {
    const plant = world.plants[nextInt(rng, world.plants.length + 1)]
    if (plant && nextInt(rng, 5) !== 0) {
      x = plant.x
      y = plant.y
    }
    if (kind < 12) {
      // One grow in three is an upgrade instead. The plant is drawn all the same, so the script draws
      // as many numbers as it did before upgrades existed.
      const into = pick(rng, plantChoices(world))
      return kind === 11 ? loose({ type: 'upgrade', x, y }) : loose({ type: 'grow', x, y, into })
    }
    return loose({ type: 'sell', x, y })
  }
  if (kind < 17) return loose({ type: 'bonus', bonus: pick(rng, BONUS_CHOICES), x, y })
  if (kind < 19) return world.phase === 'calm' ? loose({ type: 'sell', x, y }) : { type: 'call' }
  return loose({ type: 'dance', x, y, plant: 'bramblet' })
}

/**
 * A step's worth of commands from a hostile player: mostly nothing, otherwise anything at all, with wild
 * coordinates and ids, now and then a burst of dozens, and calls mixed with placements on the same tick.
 * Driven by its own rng, never the world's.
 */
function hostileCommands(rng: Rng, world: World): Command[] {
  const roll = nextFloat(rng)
  const commands: Command[] = []
  if (world.phase === 'calm' && roll < 0.02) {
    const shape = nextInt(rng, 4)
    if (shape === 1) commands.push(oneHostile(rng, world))
    commands.push({ type: 'call' })
    if (shape === 2) commands.push(oneHostile(rng, world))
    if (shape === 3) commands.push({ type: 'call' }, oneHostile(rng, world), { type: 'call' })
    return commands
  }
  if (roll > 0.25) return commands
  const count = nextInt(rng, 60) === 0 ? 20 + nextInt(rng, 40) : 1 + (nextInt(rng, 6) === 0 ? 1 : 0)
  for (let i = 0; i < count; i++) commands.push(oneHostile(rng, world))
  // Buyer's remorse: on every other tick of a calm, a grow or an upgrade is followed at once by the sale
  // of its own cell, which is how an undo of this calm's spending comes about. Nothing is drawn for it,
  // so the script draws what it always drew.
  const first = commands[0]!
  if (world.phase === 'calm' && world.tick % 2 === 0 && (first.type === 'grow' || first.type === 'upgrade')) {
    commands.splice(1, 0, loose({ type: 'sell', x: first.x, y: first.y }))
  }
  return commands
}

const isKnown = (command: Command) => KNOWN_TYPES.has(command.type)

/** What the matching check* function says this command will do, as an outcome label. */
function predict(world: World, c: Command): string {
  if (c.type === 'place') {
    const check = checkPlace(world, c.plant, c.x, c.y)
    return check.ok ? 'placed' : `rejected:${check.reason}`
  }
  if (c.type === 'grow') {
    const check = checkGrow(world, c.x, c.y, c.into)
    return check.ok ? 'grown' : `rejected:${check.reason}`
  }
  if (c.type === 'upgrade') {
    const check = checkUpgrade(world, c.x, c.y)
    return check.ok ? 'upgraded' : `rejected:${check.reason}`
  }
  if (c.type === 'sell') {
    const check = checkSell(world, c.x, c.y)
    // One command, two outcomes: the check says before the press whether the plant goes or stays.
    return check.ok ? (check.undo ? 'reverted' : 'sold') : `rejected:${check.reason}`
  }
  if (c.type === 'bonus') {
    const check = checkBonus(world, c.bonus, c.x, c.y)
    return check.ok ? 'bonusUsed' : `rejected:${check.reason}`
  }
  const check = checkCall(world)
  return check.ok ? 'waveStarted' : `rejected:${check.reason}`
}

// --- the audit: everything that must hold after any step ----------------------------------------------

const ROOT_TICKS = secondsToTicks(TEST_RULES.rootingSeconds)
const SLOW_FACTORS = new Set<number>([1])
for (const def of Object.values(TEST_DEFS.plants)) {
  for (const { attack } of def.tiers) if (attack.kind === 'slow') SLOW_FACTORS.add(attack.factor)
}

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)
const within = (n: unknown, lo: number, hi: number) => whole(n) && n >= lo && n <= hi

/** The first number that is not finite anywhere in `value`, as a path; null when all are. */
function notFinite(value: unknown, path: string): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : `${path} = ${value}`
  if (typeof value !== 'object' || value === null) return null
  for (const [key, inner] of Object.entries(value)) {
    const found = notFinite(inner, `${path}.${key}`)
    if (found) return found
  }
  return null
}

function audit(world: World): string | null {
  const { level, cols, rows, flow } = world
  const size = cols * rows
  const over = world.phase === 'won' || world.phase === 'lost'

  // No NaN or Infinity anywhere a number lives.
  const bad =
    notFinite(world.plants, 'plants') ??
    notFinite(world.insects, 'insects') ??
    notFinite(world.zones, 'zones') ??
    notFinite(world.pending, 'pending') ??
    notFinite(world.stats, 'stats') ??
    notFinite(world.waveRemaining, 'waveRemaining') ??
    notFinite(world.charges, 'charges') ??
    notFinite(
      { tick: world.tick, dew: world.dew, bites: world.bites, wave: world.wave, jar: world.jar },
      'world',
    ) ??
    notFinite({ bonusCooldown: world.bonusCooldown, gridVersion: world.gridVersion }, 'world')
  if (bad) return bad

  // Money, apple, jar, charges, cooldowns: never negative, never above their caps.
  if (world.dew < 0) return `dew ${world.dew}`
  if (world.dew !== level.startDew + world.stats.dewEarned - world.stats.dewSpent)
    return 'dew does not add up'
  if (!within(world.bites, 0, level.appleBites)) return `bites ${world.bites}`
  if ((world.bites === 0) !== (world.phase === 'lost')) return `bites ${world.bites} in phase ${world.phase}`
  if (!within(world.jar, 0, TEST_RULES.jarFull)) return `jar ${world.jar}`
  if (!within(world.bonusCooldown, 0, secondsToTicks(TEST_RULES.bonusCooldownSeconds)))
    return `bonusCooldown ${world.bonusCooldown}`
  if (Object.keys(world.charges).length !== level.bonuses.length) return 'charges of a bonus not offered'
  let room = false
  for (const offered of level.bonuses) {
    const charges = world.charges[offered.id]
    if (!within(charges, 0, offered.charges)) return `charges of ${offered.id}: ${charges}`
    if (charges! < offered.charges) room = true
  }
  if (world.jar === TEST_RULES.jarFull && room && world.phase !== 'lost') return 'a full jar was not poured'
  // Every counter is a whole number; the damage totals and the hp that leaked are sums of real hp.
  const { bonusUses, damageBySource, damageByPlant, hpLeaked, healed, ...counters } = world.stats
  for (const value of [...Object.values(counters), ...bonusUses]) {
    if (!whole(value) || value < 0) return 'stats'
  }
  for (const value of [...Object.values(damageBySource), ...damageByPlant, hpLeaked, healed]) {
    if (!(value >= 0)) return 'stats'
  }
  if (bonusUses.length !== level.bonuses.length || damageByPlant.length !== level.plants.length)
    return 'stats per tray slot'
  const problem = auditCounters(world)
  if (problem) return problem

  // The grid agrees with the terrain and the plants; flow and routes are fresh.
  let plantCells = 0
  for (let c = 0; c < size; c++) {
    const id = world.plantAt[c]!
    if (id >= 0) plantCells += 1
    if (world.walkable[c] !== (world.terrain[c]! & TERRAIN_WALK && id < 0 ? 1 : 0)) return `walkable[${c}]`
  }
  if (plantCells !== world.plants.length) return 'plantAt and plants disagree'
  const fresh = computeFlow(cols, rows, world.walkable, world.appleCell)
  for (let c = 0; c < size; c++) if (fresh[c] !== flow[c]) return `flow[${c}] is stale`
  for (let i = 0; i < world.entranceCells.length; i++) {
    const cell = world.entranceCells[i]!
    if (flow[cell] === UNREACHABLE) return `entrance ${i} is cut off`
    const route = tracePath(flow, cols, rows, cell, world.entranceHeadings[i]!)
    if (route.length - 1 !== flow[cell] || route.at(-1) !== world.appleCell) return `route ${i} is wrong`
    if (route.join() !== world.routes[i]!.join()) return `routes[${i}] is stale`
    for (const c of route) if (world.plantAt[c]! >= 0) return `route ${i} runs through a plant`
  }

  // Plants.
  for (let i = 0; i < world.plants.length; i++) {
    const plant = world.plants[i]!
    const def = world.defs.plants[plant.kind]
    if (!def || !level.plants.includes(plant.kind)) return `a "${plant.kind}" on a level without it`
    if (!whole(plant.id) || plant.id < 0 || plant.id >= world.stats.plantsPlaced)
      return `plant id ${plant.id}`
    if (i > 0 && plant.id <= world.plants[i - 1]!.id) return 'plants out of id order'
    if (!within(plant.x, 0, cols - 1) || !within(plant.y, 0, rows - 1)) return 'plant off the field'
    if (plant.cell !== plant.y * cols + plant.x || world.plantAt[plant.cell] !== plant.id)
      return 'plant off its cell'
    if (!(world.terrain[plant.cell]! & TERRAIN_BUILD)) return 'plant on unbuildable ground'
    const tier = def.tiers[plant.tier - 1]
    if (!tier) return `a ${plant.kind} of tier ${plant.tier}`
    const attack = tier.attack
    const interval = 'interval' in attack ? secondsToTicks(attack.interval) : 0
    if (!within(plant.cooldown, 0, interval)) return `cooldown ${plant.cooldown} of a ${plant.kind}`
    if (!within(plant.rooting, 0, ROOT_TICKS)) return `rooting ${plant.rooting}`
    if (plant.rootingTotal !== 0 && plant.rootingTotal !== ROOT_TICKS)
      return `rootingTotal ${plant.rootingTotal}`
    if (plant.rooting > plant.rootingTotal) return 'rooting above rootingTotal'
    if (world.phase === 'calm' && (plant.cooldown !== 0 || plant.rooting !== 0)) return 'plant timers in calm'
    if (plant.spentNow < 0 || plant.spentBefore < 0) return 'plant spending'
    // Planting or growing pays the first tier in full (a grow tops the wall's price up to it), and every
    // upgrade pays its own tier: the two sums hold the prices of every tier the plant has.
    let price = 0
    for (let t = 0; t < plant.tier; t++) price += def.tiers[t]!.cost
    if (plant.spentNow + plant.spentBefore !== price) return `a ${plant.kind} that cost something else`
    // What an undo would return to: a kind of the tray at a tier it has, and the plant as it stands
    // when nothing was spent on it in this calm.
    const before = world.defs.plants[plant.kindBefore]
    if (!before || !level.plants.includes(plant.kindBefore) || !before.tiers[plant.tierBefore - 1])
      return `a ${plant.kind} that was a ${plant.kindBefore} of tier ${plant.tierBefore}`
    if (plant.spentNow === 0 && (plant.kindBefore !== plant.kind || plant.tierBefore !== plant.tier))
      return `a ${plant.kind} with nothing to undo that remembers a ${plant.kindBefore}`
    if (world.phase === 'wave' && plant.spentNow !== 0) return 'spentNow during a wave'
    if (!within(plant.lastAttackTick, -1, world.tick - 1)) return `lastAttackTick ${plant.lastAttackTick}`
    if (!within(plant.lastArm, -1, 3)) return `lastArm ${plant.lastArm}`
    if (!within(plant.bornTick, 0, world.tick - 1)) return `bornTick ${plant.bornTick}`
  }

  // Insects.
  const perWave = level.waves.map(() => 0)
  for (let i = 0; i < world.insects.length; i++) {
    const insect = world.insects[i]!
    const def = world.defs.insects[insect.kind]
    if (!def) return `unknown insect "${insect.kind}"`
    if (!whole(insect.id) || insect.id < 0 || insect.id >= world.stats.spawned)
      return `insect id ${insect.id}`
    // The one exception to "the dead leave in step h": a level lost on a tick in which a burr killed an
    // insect earlier in step c (row 97). It stays listed as it was.
    const fallen = world.phase === 'lost' && insect.hp <= 0
    if (insect.deathBy !== null && !fallen) return `a walking insect with deathBy "${insect.deathBy}"`
    if (fallen && insect.deathBy !== 'burr') return `listed dead by ${insect.deathBy} in a lost world`
    if (i > 0 && insect.id <= world.insects[i - 1]!.id) return 'insects out of id order'
    const scale = level.waves[insect.wave]?.hpScale
    if (insect.maxHp !== (scale === undefined ? def.hp : def.hp * scale) || insect.hp > insect.maxHp)
      return `hp ${insect.hp} of ${insect.maxHp}`
    if (insect.hp <= 0 && !fallen) return 'a dead insect was left on the field'
    if (insect.progress < 0 || insect.progress >= 1) return `progress ${insect.progress}`
    if (!within(insect.from, 0, size - 1) || !within(insect.to, 0, size - 1)) return 'insect off the field'
    if (!within(insect.heading, 0, 3) || neighbour(cols, rows, insect.from, insect.heading) !== insect.to)
      return 'an insect off the grid lines'
    if (insect.cell !== (insect.progress < 0.5 ? insect.from : insect.to)) return 'insect.cell'
    for (const c of [insect.from, insect.to, insect.cell]) {
      if (world.plantAt[c]! >= 0 || !world.walkable[c]) return `insect ${insect.id} is in a plant's cell`
    }
    if (flow[insect.to] === UNREACHABLE || flow[insect.from] === UNREACHABLE) return 'an insect is cut off'
    if (insect.to !== world.appleCell && flow[insect.to]! >= flow[insect.from]!)
      return 'an insect walks away from the apple'
    const fx = insect.from % cols
    const fy = Math.floor(insect.from / cols)
    const tx = insect.to % cols
    const ty = Math.floor(insect.to / cols)
    if (insect.x !== fx + (tx - fx) * insect.progress + 0.5) return 'insect.x'
    if (insect.y !== fy + (ty - fy) * insect.progress + 0.5) return 'insect.y'
    if (!SLOW_FACTORS.has(insect.slow)) return `slow ${insect.slow}`
    let ablazeCap = 0
    for (const offered of level.bonuses) {
      const effect = world.defs.bonuses[offered.id].effect
      if (effect.kind === 'burn') ablazeCap = Math.max(ablazeCap, secondsToTicks(effect.ablazeDuration))
    }
    if (!within(insect.ablaze, 0, ablazeCap)) return `ablaze ${insect.ablaze}`
    if (insect.lane < -1 || insect.lane > 1) return `lane ${insect.lane}`
    if (insect.walked < 0) return `walked ${insect.walked}`
    if (!within(insect.wave, 0, Math.min(world.wave, level.waves.length - 1))) return `wave ${insect.wave}`
    if (!within(insect.entrance, 0, world.entranceCells.length - 1)) return `entrance ${insect.entrance}`
    if (typeof insect.inSpray !== 'boolean' || typeof insect.inFire !== 'boolean') return 'spray / fire flags'
    const burrProblem = auditBurr(world, insect)
    if (burrProblem) return burrProblem
    perWave[insect.wave]! += 1
  }

  // Shots in the air: in id order, each still to land, fired by a plant of the tray with its numbers.
  if (world.phase === 'calm' && world.shots.length > 0) return 'shots in the air in calm'
  for (let i = 0; i < world.shots.length; i++) {
    const shot = world.shots[i]!
    if (!whole(shot.id) || shot.id < 0 || shot.id >= world.stats.shotsFired) return `shot id ${shot.id}`
    if (i > 0 && shot.id <= world.shots[i - 1]!.id) return 'shots out of id order'
    if (!level.plants.includes(shot.kind)) return `a shot of a ${shot.kind}`
    if (!within(shot.plant, 0, world.stats.plantsPlaced - 1)) return `a shot of plant ${shot.plant}`
    const attack = world.defs.plants[shot.kind].tiers[shot.tier - 1]?.attack
    if (attack?.kind !== 'shot' || attack.travel === undefined) return `a shot of tier ${shot.tier}`
    if (shot.landTick !== shot.launchTick + secondsToTicks(attack.travel)) return 'a shot off its flight time'
    if (!within(shot.launchTick, 0, world.tick - 1) || shot.landTick < world.tick)
      return 'a shot off its ticks'
    if (shot.splash <= 0 || shot.maxTargets < 0) return 'a shot without its splash'
  }

  // Zones.
  for (let i = 0; i < world.zones.length; i++) {
    const zone = world.zones[i]!
    const offered = Object.hasOwn(world.charges, zone.bonus)
    if (!offered) return `a zone of "${zone.bonus}"`
    const effect = world.defs.bonuses[zone.bonus].effect
    // A haste and a strike leave no zone.
    if (effect.kind === 'haste' || effect.kind === 'strike') return `a zone of ${effect.kind}`
    if (!whole(zone.id) || zone.id < 0 || zone.id >= world.stats.bonusesUsed) return `zone id ${zone.id}`
    if (i > 0 && zone.id <= world.zones[i - 1]!.id) return 'zones out of id order'
    if (zone.duration !== secondsToTicks(effect.duration)) return `zone duration ${zone.duration}`
    if (!within(zone.ttl, 1, zone.duration)) return `zone ttl ${zone.ttl}`
    if (zone.radius !== (effect.kind === 'cloud' ? effect.radius : 0)) return `zone radius ${zone.radius}`
    if (effect.kind === 'burn' && (zone.cells.length < 1 || zone.cells.length > effect.cells))
      return `a fire of ${zone.cells.length} cells`
    if (effect.kind === 'cloud' && zone.cells.length > 0) return 'a cloud with cells'
    for (const c of zone.cells) if (!within(c, 0, size - 1)) return `zone cell ${c}`
    if (new Set(zone.cells).size !== zone.cells.length) return 'a fire burning one cell twice'
    if (!within(zone.x - 0.5, 0, cols - 1) || !within(zone.y - 0.5, 0, rows - 1)) return 'zone centre'
  }

  // Pending spawns and the per-wave counts.
  for (let i = 0; i < world.pending.length; i++) {
    const spawn = world.pending[i]!
    if (i > 0 && spawn.tick < world.pending[i - 1]!.tick) return 'pending out of order'
    if (!over && spawn.tick < world.tick) return 'a spawn was missed'
    if (!within(spawn.wave, 0, level.waves.length - 1)) return `pending wave ${spawn.wave}`
    perWave[spawn.wave]! += 1
  }
  for (let w = 0; w < perWave.length; w++) {
    if (!within(world.waveRemaining[w], 0, Infinity)) return `waveRemaining[${w}] = ${world.waveRemaining[w]}`
    if (world.waveRemaining[w] !== perWave[w]) return `waveRemaining[${w}] is off`
  }
  if (world.waveRemaining.length !== level.waves.length) return 'waveRemaining length'

  // Phases.
  if (world.phase === 'calm') {
    if (world.insects.length + world.pending.length + world.zones.length > 0) return 'calm is not calm'
    if (world.bonusCooldown !== 0 || world.spawningDone) return 'calm kept a cooldown or spawningDone'
  }
  if (world.phase === 'wave' && world.insects.length + world.pending.length === 0)
    return 'a wave with nothing in it'
  if ((world.wave === level.waves.length) !== (world.phase === 'won')) return `wave ${world.wave}`
  if (!within(world.wave, 0, level.waves.length)) return `wave ${world.wave}`
  if (world.phase === 'won' && world.insects.length + world.pending.length > 0) return 'won with insects left'
  return null
}

/** A burr is all there or all gone, and what is there is what a burr plant of the tray sticks. */
function auditBurr(world: World, insect: Insect): string | null {
  if (insect.burr === 0) {
    const { burrHops, burrLeft, burrTotal, burrKind } = insect
    if (burrHops !== 0 || burrLeft !== 0 || burrTotal !== 0 || burrKind !== null) return 'half a burr'
    return null
  }
  if (!(insect.burr > 0) || insect.burrKind === null) return `burr ${insect.burr}`
  if (!world.level.plants.includes(insect.burrKind)) return `a burr of a ${insect.burrKind}`
  const tiers = world.defs.plants[insect.burrKind].tiers
  const from = tiers.flatMap((tier) => (tier.attack.kind === 'burr' ? [tier.attack] : []))
  if (!from.some((attack) => attack.perCell === insect.burr)) return `a burr of ${insect.burr} a cell`
  if (!whole(insect.burrHops) || !from.some((attack) => insect.burrHops <= attack.hops))
    return `burrHops ${insect.burrHops}`
  if (insect.burrTotal === -1) return insect.burrLeft === -1 ? null : 'a burr for ever that wears off'
  if (!(insect.burrLeft > 0 && insect.burrLeft <= insect.burrTotal)) return `burrLeft ${insect.burrLeft}`
  return null
}

/** Two sums of real numbers taken in different orders: equal but for the rounding. */
const about = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * (1 + Math.abs(a) + Math.abs(b))

/**
 * The counters of world.stats that follow from the world itself, on any tick: what the stars read
 * (peaks, dew committed, uprootings, rushes, drops per bonus) and what tuning reads (damage, crowd).
 */
function auditCounters(world: World): string | null {
  const { level, stats } = world
  const over = world.phase === 'won' || world.phase === 'lost'
  const alive = world.insects.length

  // Insect ids are handed out by stats.spawned, and every insect either walks, was killed or bit.
  if (stats.spawned !== stats.kills + stats.leaks + alive) return `spawned ${stats.spawned}`
  if (stats.peakInsects > stats.spawned || (stats.spawned > 0 && stats.peakInsects < 1)) return 'peakInsects'
  if (!over && stats.peakInsects < alive) return `peakInsects ${stats.peakInsects} with ${alive} walking`
  if (stats.leaks === 0 ? stats.hpLeaked !== 0 : !(stats.hpLeaked > 0)) return `hpLeaked ${stats.hpLeaked}`

  // Drops: one per zone id, each booked under its own bonus.
  let drops = 0
  for (const uses of stats.bonusUses) drops += uses
  if (drops !== stats.bonusesUsed) return `bonusUses add up to ${drops}, bonusesUsed is ${stats.bonusesUsed}`
  for (let i = 0; i < level.bonuses.length; i++) {
    const offered = level.bonuses[i]!
    // A charge is spent per drop and the jar only ever tops up to what the level gives.
    if (stats.bonusUses[i]! < offered.charges - world.charges[offered.id]!) return `bonusUses[${i}]`
  }

  // Damage: what the plants dealt, by their hits and their burrs, is what the tray's plants dealt
  // between them.
  let byPlants = 0
  for (const dealt of stats.damageByPlant) byPlants += dealt
  const { plant: hits, burr: burrs } = stats.damageBySource
  if (!about(byPlants, hits + burrs)) return `damageByPlant adds up to ${byPlants}`
  for (let i = 0; i < level.plants.length; i++) {
    const kind = world.defs.plants[level.plants[i]!].tiers[0]!.attack.kind
    const strikes = kind === 'line' || kind === 'ring' || kind === 'shot' || kind === 'burr'
    if (!strikes && stats.damageByPlant[i] !== 0) return `damage by ${level.plants[i]}, which cannot strike`
  }
  // Every key of DamageSource, always, and no other.
  const sources = Object.keys(stats.damageBySource).sort().join()
  if (sources !== 'burr,fire,plant,spray,strike') return `damageBySource has the sources ${sources}`

  // Waves.
  if (stats.wavesCleared > world.wave || stats.wavesCleared > level.waves.length) return 'wavesCleared'
  if ((world.phase === 'calm' || world.phase === 'won') && stats.wavesCleared !== world.wave)
    return `wavesCleared ${stats.wavesCleared} with wave ${world.wave} next`
  // The first wave is never a rush, and a wave is rushed at most once.
  if (stats.rushes > Math.max(0, Math.min(world.wave, level.waves.length - 1)))
    return `rushes ${stats.rushes}`
  if (!level.allowRush && stats.rushes !== 0) return 'a rush where the level forbids it'

  // Plants: the peaks, the uprootings, the dew committed, the upgrades.
  let attackers = 0
  let committed = 0
  let tiersBought = 0
  for (const plant of world.plants) {
    if (!world.defs.plants[plant.kind].wall) attackers += 1
    committed += plant.spentBefore
    tiersBought += plant.tier - 1
  }
  if (stats.peakAttackers > stats.peakPlants || stats.peakPlants > stats.plantsPlaced) return 'peaks'
  // What stands in a fight was counted: at the call, or when it was put in.
  if (world.phase !== 'calm' && (stats.peakPlants < world.plants.length || stats.peakAttackers < attackers))
    return `peaks ${stats.peakPlants}/${stats.peakAttackers} under what stands`
  if (stats.plantsUprooted > stats.plantsSold) return 'plantsUprooted'
  // Every dew a plant holds from before this calm was committed, by a call or by a purchase in a fight.
  if (stats.dewCommitted < committed) return `dewCommitted ${stats.dewCommitted} under ${committed}`
  if (stats.upgrades < tiersBought) return `upgrades ${stats.upgrades} under the tiers that stand`

  // The stars read the same world, and say the same thing however often they are asked.
  const stars = evaluateStars(world)
  const dare = dareStatus(world)
  if (stars.win !== (world.phase === 'won')) return 'the Win star'
  if (stars.crisp !== (world.phase === 'won' && world.bites >= level.crispBites)) return 'the Crisp star'
  if ((dare === null) !== (level.dare === undefined)) return 'a Dare status without a Dare'
  if (stars.dare !== (dare !== null && dare.state === 'earned')) return 'the Dare star'
  if (dare) {
    if (!whole(dare.value) || dare.value < 0 || !whole(dare.limit) || dare.limit < 0) return 'Dare numbers'
    if ((dare.state === 'earned') !== (world.phase === 'won' && dare.state !== 'broken')) return 'Dare earned'
    if (world.phase === 'lost' && dare.state !== 'broken') return 'an unbroken Dare on a lost level'
    if (dare.state === 'open' && over) return 'an open Dare on a finished level'
  }
  return null
}

/** The hp of every insect that has left its burrow: the waves that were started, less what is still due. */
function hpSpawned(world: World, started: ReadonlySet<number>): number {
  const { level, defs } = world
  const hpOf = (insect: keyof typeof defs.insects, wave: number) =>
    defs.insects[insect].hp * (level.waves[wave]!.hpScale ?? 1)
  let hp = 0
  for (const w of started)
    for (const group of level.waves[w]!.groups) hp += group.count * hpOf(group.insect, w)
  for (const spawn of world.pending) hp -= hpOf(spawn.insect, spawn.wave)
  return hp
}

/** Remembers every id ever handed out and every insect's way to the apple, across a whole game. */
interface Ledger {
  plants: Set<number>
  insects: Set<number>
  zones: Set<number>
  gone: Set<number>
  died: number
  bit: number
  /** Per live insect: walking distance left to the apple after the previous step. */
  left: Map<number, number>
  /** Waves that have been called. */
  started: Set<number>
  /** The Dare was seen broken: it must stay so. */
  dareBroken: boolean
  /** world.stats after the previous step: no counter ever goes down. */
  stats: World['stats'] | null
}

const newLedger = (): Ledger => ({
  plants: new Set(),
  insects: new Set(),
  zones: new Set(),
  gone: new Set(),
  died: 0,
  bit: 0,
  left: new Map(),
  started: new Set(),
  dareBroken: false,
  stats: null,
})

/**
 * The first counter of `now` that is below what it was in `then`; null when none is. dewSpent is the
 * one tally a refund lowers, so that dew = startDew + dewEarned - dewSpent holds.
 */
function wentDown(now: World['stats'], then: World['stats']): string | null {
  const { bonusUses, damageBySource, damageByPlant, dewSpent: _net, ...counters } = now
  const before = then as unknown as Record<string, number>
  for (const [key, value] of Object.entries(counters)) if (value < before[key]!) return key
  for (let i = 0; i < bonusUses.length; i++) if (bonusUses[i]! < then.bonusUses[i]!) return `bonusUses[${i}]`
  for (let i = 0; i < damageByPlant.length; i++)
    if (damageByPlant[i]! < then.damageByPlant[i]!) return `damageByPlant[${i}]`
  for (const source of ['plant', 'spray', 'fire', 'strike'] as const)
    if (damageBySource[source] < then.damageBySource[source]) return `damageBySource.${source}`
  return null
}

/** Books one step's events and checks them against the world. Returns the first thing that is off. */
function book(ledger: Ledger, world: World, events: readonly SimEvent[]): string | null {
  const struck = new Set<number>()
  const then = ledger.stats
  for (const event of events) {
    if (event.type !== 'rejected') {
      const bad = notFinite(event, event.type)
      if (bad) return bad
    }
    if (event.type === 'waveStarted') {
      if (ledger.started.has(event.wave)) return `wave ${event.wave} was started twice`
      ledger.started.add(event.wave)
    } else if (event.type === 'upgraded' || event.type === 'reverted') {
      if (!ledger.plants.has(event.plant)) return `an unknown plant ${event.plant} was ${event.type}`
      const cap = world.level.maxTier ?? 3
      if (!within(event.tier, 1, cap)) return `${event.type} to tier ${event.tier} under a cap of ${cap}`
      if (event.type === 'upgraded' && event.cost < 1) return `an upgrade for ${event.cost} dew`
      if (event.type === 'reverted' && event.refund < 1) return `an undo that returned ${event.refund} dew`
    }
    if (event.type === 'placed') {
      if (ledger.plants.has(event.plant)) return `plant id ${event.plant} was used twice`
      ledger.plants.add(event.plant)
    } else if (event.type === 'grown') {
      if (!ledger.plants.has(event.plant)) return `an unknown plant ${event.plant} grew`
    } else if (event.type === 'spawned') {
      if (ledger.insects.has(event.insect)) return `insect id ${event.insect} was used twice`
      ledger.insects.add(event.insect)
    } else if (event.type === 'bonusUsed') {
      if (ledger.zones.has(event.zone)) return `zone id ${event.zone} was used twice`
      ledger.zones.add(event.zone)
    } else if (event.type === 'died' || event.type === 'bite') {
      if (!ledger.insects.has(event.insect) || ledger.gone.has(event.insect))
        return `insect ${event.insect} left the field twice or was never spawned`
      ledger.gone.add(event.insect)
      if (event.type === 'died') ledger.died += 1
      else ledger.bit += 1
      // The dead are named by their last blow. Zones burn before plants strike and a plant never
      // strikes the dead, so an insect a plant hit on its last tick was killed by a plant, and one
      // that no plant hit was not.
      if (event.type === 'died' && (event.source === 'plant') !== struck.has(event.insect))
        return `insect ${event.insect} died by "${event.source}"${struck.has(event.insect) ? ' after a hit' : ' without a hit'}`
    } else if (event.type === 'hit') {
      if (!ledger.insects.has(event.insect) || ledger.gone.has(event.insect))
        return `a hit on insect ${event.insect}, which is not on the field`
      if (event.damage < 1 || event.blocked < 0) return `a hit of ${event.damage}`
      if (!ledger.plants.has(event.plant)) return `a hit by unknown plant ${event.plant}`
      struck.add(event.insect)
    } else if (event.type === 'attack') {
      if (!ledger.plants.has(event.plant)) return `an attack by unknown plant ${event.plant}`
      // A pod put in the air has hit nobody yet; every other attack hits or burrs someone.
      if (event.targets.length === 0 && event.shot < 0) return 'an attack on nobody'
      if (event.targets.length > 0 && event.shot >= 0) return 'a pod in the air that hit someone'
      if (new Set(event.targets).size !== event.targets.length) return 'an attack hit one insect twice'
      for (const id of event.targets) {
        if (!ledger.insects.has(id) || ledger.gone.has(id)) return `an attack on insect ${id}, which is gone`
      }
    } else if (event.type === 'burst') {
      if (!ledger.plants.has(event.plant)) return `a burst of unknown plant ${event.plant}`
      if (new Set(event.targets).size !== event.targets.length) return 'a burst hit one insect twice'
      for (const id of event.targets) {
        if (!ledger.insects.has(id) || ledger.gone.has(id)) return `a burst on insect ${id}, which is gone`
      }
    } else if (event.type === 'burred' || event.type === 'burrDropped') {
      if (!ledger.insects.has(event.insect) || ledger.gone.has(event.insect))
        return `a burr on insect ${event.insect}, which is not on the field`
      if (event.type === 'burred' && !ledger.plants.has(event.plant)) return `a burr of plant ${event.plant}`
    } else if (event.type === 'burrHopped') {
      // From an insect that has just died to one still on the field.
      if (!ledger.gone.has(event.from)) return `a hop from insect ${event.from}, which is not dead`
      if (!ledger.insects.has(event.to) || ledger.gone.has(event.to)) return `a hop to insect ${event.to}`
    }
  }
  // spawned = kills + leaks + alive, on every tick and so at the end.
  if (world.stats.kills !== ledger.died) return `kills ${world.stats.kills} but ${ledger.died} died`
  if (world.stats.leaks !== ledger.bit) return `leaks ${world.stats.leaks} but ${ledger.bit} bit`
  if (ledger.insects.size !== ledger.died + ledger.bit + world.insects.length)
    return `spawned ${ledger.insects.size} != kills + leaks + alive`
  if (world.stats.plantsPlaced !== ledger.plants.size) return 'plantsPlaced'
  if (world.stats.bonusesUsed !== ledger.zones.size) return 'bonusesUsed'
  if (world.plants.length !== world.stats.plantsPlaced - world.stats.plantsSold) return 'plantsSold'
  for (const plant of world.plants) if (!ledger.plants.has(plant.id)) return `plant ${plant.id} from nowhere`
  for (const zone of world.zones) if (!ledger.zones.has(zone.id)) return `zone ${zone.id} from nowhere`

  // The counters against the events of the whole game.
  const stats = world.stats
  if (stats.spawned !== ledger.insects.size) return `stats.spawned ${stats.spawned}`
  if (stats.rushes > ledger.started.size) return 'more rushes than waves started'
  // The Damage rule: every hp that left a burrow was taken by a source, carried into the apple, or is
  // still walking. Overkill is in none of them.
  let walking = 0
  // A lost world may list the dead (a burr kill before the losing bite): they hold no hp any more.
  for (const insect of world.insects) walking += Math.max(0, insect.hp)
  const { plant, spray, fire, burr, strike } = stats.damageBySource
  const dealt = plant + spray + fire + burr + strike
  // Hp a healer restored came out of no burrow, and can be taken again (row 122).
  const out = hpSpawned(world, ledger.started) + stats.healed
  if (!about(out, dealt + stats.hpLeaked + walking))
    return `hp: ${out} came out, ${dealt} was dealt, ${stats.hpLeaked} leaked, ${walking} walks`
  // No counter is ever lowered (a sale, an undo and a refusal leave them be), and a broken Dare stays broken.
  if (then) {
    const lowered = wentDown(stats, then)
    if (lowered) return `stats.${lowered} went down`
  }
  ledger.stats = structuredClone(stats)
  const dare = dareStatus(world)
  if (ledger.dareBroken && dare?.state !== 'broken') return 'a broken Dare mended'
  if (dare?.state === 'broken') ledger.dareBroken = true

  // Roots hold: nothing that happens mid-wave may lengthen the way of an insect already walking.
  const left = new Map<number, number>()
  for (const insect of world.insects) {
    if (!ledger.insects.has(insect.id) || ledger.gone.has(insect.id))
      return `insect ${insect.id} from nowhere`
    const now = world.flow[insect.to]! + 1 - insect.progress
    const before = ledger.left.get(insect.id)
    if (before !== undefined && now > before + 1e-9)
      return `insect ${insect.id}: way to the apple grew from ${before} to ${now}`
    left.set(insect.id, now)
  }
  ledger.left = left
  return null
}

/** Plays hostile commands until `ready` holds; for tests that need a busy world to poke at. */
function playUntil(level: LevelDef, scriptSeed: number, ready: (world: World) => boolean): World {
  const world = createWorld(level, scriptSeed)
  const script = createRng(scriptSeed)
  for (let t = 0; t < 60_000; t++) {
    step(world, hostileCommands(script, world))
    world.events.length = 0
    if (ready(world)) return world
  }
  throw new Error('the world never got busy')
}

/** Mid-battle: insects walking, plants standing (one still rooting), a zone burning, spawns to come. */
const fighting = (world: World) => world.phase === 'wave' && world.insects.length >= 3

const busy = (world: World) =>
  world.phase === 'wave' &&
  world.insects.length >= 6 &&
  world.plants.length >= 6 &&
  world.zones.length >= 1 &&
  world.pending.length >= 2 &&
  world.plants.some((p) => p.rooting > 0)

// ---------------------------------------------------------------------------------------------------
// Fuzz: invariants under long hostile command streams
// ---------------------------------------------------------------------------------------------------

const FUZZ_TICKS = 7000
/** A whole game of careless play on a level whose apple lasts takes some 15000 ticks. */
const FUZZ_TICKS_ENDLESS = 24_000
const FUZZ_SEEDS = [1, 77, 4242]

interface FuzzResult {
  seen: Set<string>
  games: number
  wins: number
  losses: number
  crowd: number
}

/**
 * One long hostile game after another on `level`. World A takes every command and is audited after every
 * step; world B takes only the commands A accepted and must stay hash-identical (a refused command
 * changes nothing). B never empties its events, which must only ever be appended to.
 */
function fuzz(level: LevelDef, scriptSeed: number, ticks: number, into: FuzzResult): void {
  const script = createRng(scriptSeed)
  let a = createWorld(level, scriptSeed)
  let b = createWorld(level, scriptSeed)
  let ledger = newLedger()
  let kept: SimEvent[] = []
  let bEvents = b.events
  const fail = (what: string, commands: readonly Command[]): never => {
    throw new Error(
      `${level.id} seed ${scriptSeed} game ${into.games} tick ${a.tick}: ${what}\nafter ${JSON.stringify(commands)}`,
    )
  }

  for (let t = 0; t < ticks; t++) {
    const commands = deepFreeze(hostileCommands(script, a))
    const known = commands.filter(isKnown)
    const promised = known.length > 0 ? predict(a, known[0]!) : null
    // The mark the HUD would put on each of them: a yes or a no for anything at all, and asking changes
    // nothing (world B is never asked, and must stay hash-identical).
    for (const command of commands) {
      if (typeof wouldBreakDare(a, command) !== 'boolean') fail('wouldBreakDare gave no yes or no', commands)
    }
    const before = a.tick

    step(a, commands)
    const events = a.events
    if (a.tick !== before + 1) fail(`tick went from ${before} to ${a.tick}`, commands)

    // Exactly one outcome per command, in command order, and the first is what check* promised.
    const outcomes = events.filter((e) => OUTCOMES.has(e.type))
    if (outcomes.length !== known.length)
      fail(`${known.length} commands but ${outcomes.length} outcomes`, commands)
    for (let i = 0; i < known.length; i++) {
      const outcome = outcomes[i]!
      if (outcome.type === 'rejected' && outcome.command !== known[i]!.type)
        fail('a rejection of the wrong command', commands)
    }
    if (promised !== null && label(outcomes[0]!) !== promised)
      fail(`check* promised ${promised}, step did ${label(outcomes[0]!)}`, commands)
    for (const event of events) into.seen.add(label(event))

    const problem = book(ledger, a, events) ?? audit(a)
    if (problem) fail(problem, commands)
    into.crowd = Math.max(into.crowd, a.insects.length + a.pending.length)

    // B: only what was accepted. Its events are frozen as they come, so a later write to one throws.
    const accepted = known.filter((_, i) => outcomes[i]!.type !== 'rejected')
    const had = b.events.length
    step(b, accepted)
    if (hashWorld(b) !== hashWorld(a)) fail('a refused command changed the world', commands)
    if (b.events !== bEvents || b.events.length < had) fail('world.events was replaced or cut', commands)
    for (let i = had; i < b.events.length; i++) kept.push(deepFreeze(b.events[i]!))
    if (b.events.some((e) => e.type === 'rejected'))
      fail('an accepted command was refused on replay', commands)
    a.events.length = 0

    if (a.phase === 'won' || a.phase === 'lost') {
      if (a.phase === 'won') into.wins += 1
      else into.losses += 1
      if (stateOf(b) !== stateOf(a)) fail('the replay of accepted commands ended elsewhere', commands)
      for (let i = 0; i < kept.length; i++) {
        if (b.events[i] !== kept[i]) fail(`world.events[${i}] was replaced`, commands)
      }
      // Over: whatever comes now is refused and nothing moves.
      const hash = hashWorld(a)
      const state = stateOf(a)
      for (let k = 0; k < 5; k++) {
        const late = hostileCommands(script, a).filter(isKnown)
        late.push({ type: 'call' })
        step(a, deepFreeze(late))
        if (a.events.length !== late.length || a.events.some((e) => label(e) !== 'rejected:over'))
          fail('a finished world did not refuse everything with "over"', late)
        a.events.length = 0
        if (hashWorld(a) !== hash || stateOf(a) !== state) fail('a finished world changed', late)
      }
      into.games += 1
      a = createWorld(level, scriptSeed + into.games)
      b = createWorld(level, scriptSeed + into.games)
      ledger = newLedger()
      kept = []
      bEvents = b.events
    }
  }
}

/**
 * A small rich bed with many short waves and a cap at the second tier: little room, so the hostile
 * player soon stands on attackers with dew to spare, and a calm after every wave to take purchases
 * back in.
 */
const CAPPED = 'a small rich bed capped at the second tier'
const CAPPED_BED = field(['E....A', '......', '......'], {
  maxTier: 2,
  // A hostile player rushes nearly every wave, and a rushed wave ends in no calm. Without the rush each
  // of the ten waves is followed by one: that is where sales and undos happen.
  allowRush: false,
  appleBites: 1_000_000,
  waves: Array.from({ length: 10 }, () => wave('2A@0.5')),
  dare: { kind: 'neverSell' },
})

describe('fuzz: hostile command streams', () => {
  const totals = new Map<string, FuzzResult>()
  const run = (level: LevelDef, key: string, ticks: number) => {
    const result: FuzzResult = { seen: new Set(), games: 0, wins: 0, losses: 0, crowd: 0 }
    for (const seed of FUZZ_SEEDS) fuzz(level, seed, ticks, result)
    totals.set(key, result)
    return result
  }

  it.each(REAL)(
    '$name: every invariant holds on every tick, refused commands change nothing',
    (level) => {
      const result = run(level, `real ${level.id}`, FUZZ_TICKS)
      // Careless play loses the real levels, several times over.
      expect(result.losses).toBeGreaterThan(2)
      expect(result.seen).toContain('lost')
    },
    120_000,
  )

  it.each(ENDLESS)(
    '$name with an apple that lasts: the same through the late waves, rushes and wins',
    (level) => {
      const result = run(level, `endless ${level.id}`, FUZZ_TICKS_ENDLESS)
      expect(result.wins).toBeGreaterThan(0)
      // Bigger than the 64 slots the sim's scratch buffers start with.
      if (level.id !== 'first-furrow') expect(result.crowd).toBeGreaterThan(64)
    },
    120_000,
  )

  /**
   * Levels built to sit on the edges: nowhere to build, no bonuses, crowds on one tick, tight mazes, a
   * tier cap. The fixture levels carry no Dare, so each of these carries one, of every kind between them.
   */
  const ODD: [string, LevelDef][] = [
    [
      'an entrance right beside the apple',
      field(['EA'], { waves: [wave('5A@0.1'), wave('3R@0')], dare: { kind: 'minRushes', count: 1 } }),
    ],
    [
      'a corridor with nothing to build on and no bonuses',
      field(['E...A'], {
        bonuses: [],
        plants: ['bramblet'],
        waves: [wave('4A'), wave('2S@2', '6P@0.1+1')],
        dare: { kind: 'maxBonuses', count: 0 },
      }),
    ],
    [
      'four burrows around the apple, a hundred insects a wave, a bonus with no charges',
      field(['..E..', '.....', 'E.A.E', '.....', '..E..'], {
        appleBites: 1_000_000,
        bonuses: [
          { id: 'fire', charges: 0 },
          { id: 'spray', charges: 3 },
        ],
        waves: [
          wave('25P@0/E1', '25P@0/E2', '25P@0/E3', '25P@0/E4'),
          wave('40R@0.05/E1', '40A@0.05/E3', '10S@0.5+1/E2', '10S@0.5+1/E4'),
          wave('120P@0.02/E2', '1S+3/E4'),
        ],
        dare: { kind: 'maxBonuses', count: 1, bonus: 'spray' },
      }),
    ],
    [
      'rock and water with one-cell gaps',
      field(['E.~...#', '..~.#..', '....#.A', '#.~...#'], {
        appleBites: 1_000_000,
        startDew: 400,
        waves: [wave('6A@0.5'), wave('10P@0.1', '4R@0.3+2'), wave('3S@1', '20A@0.2+1')],
        dare: { kind: 'maxDew', amount: 250 },
      }),
    ],
    [
      'two burrows side by side, an apple that falls to the first crowd',
      field(['E....', 'E...A', '.....'], {
        appleBites: 3,
        allowRush: false,
        waves: [wave('4R@0/E1', '4R@0/E2'), wave('1A')],
        dare: { kind: 'maxPlants', count: 3, attackersOnly: true },
      }),
    ],
    [CAPPED, CAPPED_BED],
    [
      'the same bed without a cap, its waves scaled, a limit on plants',
      frozen(CAPPED_BED, {
        maxTier: 3,
        allowRush: true,
        waves: CAPPED_BED.waves.map((w, i) => ({ ...w, hpScale: 1 + i / 4 })),
        dare: { kind: 'maxPlants', count: 6 },
      }),
    ],
    [
      // Every plant of slice 1 in the tray, and crowds for pods and burrs to work on. A walk of 22 steps:
      // longer than a burr lasts.
      'eight plants, rock and water, crowds of every kind',
      field(
        [
          'E..................',
          '...................',
          '.....#.......~.....',
          '...~.......#.......',
          '..................A',
        ],
        {
          plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed', ...NEW_PLANTS],
          appleBites: 1_000_000,
          startDew: 1500,
          waves: [
            wave('8A@0.3', '6S@1+1'),
            wave('20P@0.1', '3S@0.8'),
            wave('12A@0.2', '6R@0.3+2'),
            wave('30P@0.05', '4S@0.5+1'),
          ],
          dare: { kind: 'neverSell' },
        },
      ),
    ],
    [
      'eight plants on a tight bed, a crowd that falls on the apple',
      field(['E.#....', '..#.~..', '.....#A'], {
        plants: ['bramblet', ...NEW_PLANTS],
        appleBites: 12,
        waves: [wave('10A@0.2'), wave('6S@0.5', '20P@0.05+1')],
        dare: { kind: 'maxDew', amount: 600 },
      }),
    ],
  ]

  it.each(ODD)(
    '%s: the same invariants hold',
    (name, level) => {
      const result = run(level, `odd ${name}`, 5000)
      expect(result.games).toBeGreaterThan(0)
      if (name !== CAPPED) return
      // The fixture levels have no tier cap. Here the second tier is the last: the run bought it, took
      // purchases back in the calm they were made in, and was refused the third.
      for (const what of ['upgraded', 'reverted', 'rejected:top', 'rejected:cap']) {
        expect(result.seen, what).toContain(what)
      }
    },
    60_000,
  )

  it('between them the runs went everywhere: every event and nearly every refusal was seen', () => {
    const seen = new Set<string>()
    for (const result of totals.values()) for (const what of result.seen) seen.add(what)
    // Only meaningful after the runs above (it reads what they saw).
    if (totals.size < REAL.length + ENDLESS.length + ODD.length) return
    const expected = [
      'placed grown upgraded sold reverted attack hit spawned died bite waveStarted waveCleared',
      'bonusUsed chargeGained lost won',
      'rejected:tray rejected:bounds rejected:terrain rejected:occupied rejected:insect rejected:blocks',
      'rejected:reroutes rejected:dew rejected:empty rejected:notWall rejected:notAttacker rejected:wave',
      'rejected:calm rejected:charges rejected:cooldown rejected:fighting rejected:top rejected:cap',
      'burst burred burrDropped burrHopped',
    ]
      .join(' ')
      .split(' ')
    expect(expected.filter((what) => !seen.has(what))).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------------------------------

const LOCK_TICKS = 5000
/** One Dare per fixture level, for the tests that ask about Dares on a level that has none. */
const DARES: Dare[] = [
  { kind: 'maxPlants', count: 6 },
  { kind: 'maxDew', amount: 400 },
  { kind: 'maxBonuses', count: 1, bonus: 'spray' },
]

/** Plays hostile commands and records the hash and the events of every tick. */
function record(
  level: LevelDef,
  seed: number,
  scriptSeed: number,
  ticks: number,
  around?: (world: World) => void,
): { world: World; hashes: number[]; events: string[] } {
  const world = createWorld(level, seed)
  const script = createRng(scriptSeed)
  const hashes: number[] = []
  const events: string[] = []
  for (let t = 0; t < ticks; t++) {
    around?.(world)
    const commands = hostileCommands(script, world)
    step(world, commands)
    events.push(JSON.stringify(world.events))
    hashes.push(hashWorld(world))
    world.events.length = 0
  }
  return { world, hashes, events }
}

/** Every read-only call the UI or a bot might make, with good and bad arguments, results scribbled on. */
function barrage(world: World, rng: Rng): void {
  for (let i = 0; i < 6; i++) {
    const x = coordinate(rng, world.cols) as number
    const y = coordinate(rng, world.rows) as number
    const plant = pick(rng, PLANT_CHOICES) as PlantId
    const place = checkPlace(world, plant, x, y)
    if (place.routes) {
      for (const route of place.routes) route?.reverse()
      place.routes.length = 0
    }
    checkGrow(world, x, y, plant)
    checkUpgrade(world, x, y)
    checkSell(world, x, y)
    const bonusId = pick(rng, BONUS_CHOICES) as BonusId
    const bonus = checkBonus(world, bonusId, x, y)
    bonus.cells.reverse()
    bonus.cells.push(-1)
    plantAtCell(world, x, y)
    if (Object.hasOwn(TEST_DEFS.plants, plant ?? '')) plantCoverage(world, plant, x, y, 1 + (i % 3)).push(-1)
    for (const command of [
      loose({ type: 'place', plant, x, y }),
      loose({ type: 'grow', x, y, into: plant }),
      loose({ type: 'upgrade', x, y }),
      loose({ type: 'sell', x, y }),
      loose({ type: 'bonus', bonus: bonusId, x, y }),
    ]) {
      wouldBreakDare(world, command)
    }
  }
  for (const plant of world.plants) coverageOf(world, plant).push(-1)
  checkCall(world)
  wouldBreakDare(world, { type: 'call' })
  const status = dareStatus(world)
  if (status) status.value = status.limit = -1
  evaluateStars(world).win = true
  nextWavePreview(world)
  plantById(world, nextInt(rng, 50))
  hashWorld(world)
  // Scribble on what the last step reported: events are for the caller and must not be read back.
  for (const event of world.events) {
    if (event.type === 'attack') event.targets.length = 0
    if (event.type === 'bonusUsed') event.cells.fill(0)
  }
}

describe('determinism', () => {
  it.each([...REAL, ...ENDLESS])(
    '$name ($appleBites bites): same seed and commands give the same hash and events on every tick',
    (level) => {
      const first = record(level, 9, 31, LOCK_TICKS)
      const second = record(level, 9, 31, LOCK_TICKS)
      for (let t = 0; t < LOCK_TICKS; t++) {
        if (second.hashes[t] !== first.hashes[t]) throw new Error(`hashes part at tick ${t}`)
        if (second.events[t] !== first.events[t]) throw new Error(`events part at tick ${t}`)
      }
      expect(stateOf(second.world)).toBe(stateOf(first.world))
      expect(first.world.stats.plantsPlaced).toBeGreaterThan(5)
      expect(first.world.stats.kills + first.world.stats.leaks).toBeGreaterThan(10)
    },
    60_000,
  )

  it.each(ENDLESS)(
    '$name: previews, clones, other worlds and scribbling on results between steps change nothing',
    (level) => {
      // A Dare changes no game; with one, the questions about it have something to read.
      const dared = frozen(level, { dare: DARES[ENDLESS.indexOf(level)]! })
      const alone = record(level, 3, 17, LOCK_TICKS)
      const other = ENDLESS[(ENDLESS.indexOf(level) + 1) % ENDLESS.length]!
      const noise = [createWorld(other, 5), createWorld(level, 6), createWorld(field(['E.A']), 7)]
      const noiseScript = createRng(99)
      const poke = createRng(100)
      const disturbed = record(dared, 3, 17, LOCK_TICKS, (world) => {
        barrage(world, poke)
        for (const n of noise) {
          barrage(n, poke)
          step(n, hostileCommands(noiseScript, n))
          n.events.length = 0
        }
        // A clone that is thrown away after being stepped must leave no trace either.
        const scratch = cloneWorld(world)
        step(scratch, [{ type: 'call' }, loose({ type: 'bonus', bonus: 'fire', x: 1, y: 1 })])
        step(scratch)
        barrage(world, poke)
      })
      for (let t = 0; t < LOCK_TICKS; t++) {
        if (disturbed.hashes[t] !== alone.hashes[t]) throw new Error(`hashes part at tick ${t}`)
        if (disturbed.events[t] !== alone.events[t]) throw new Error(`events part at tick ${t}`)
      }
      expect(stateOf({ ...disturbed.world, level })).toBe(stateOf(alone.world))
      expect(dareStatus(disturbed.world)).not.toBeNull()
      expect(alone.world.stats.bonusesUsed).toBeGreaterThan(0)
    },
    120_000,
  )

  it.each(ENDLESS)(
    '$name: clones taken mid-battle stay in lockstep for thousands of ticks',
    (level) => {
      const world = createWorld(level, 12)
      const script = createRng(55)
      const clones: World[] = []
      let taken = 0
      for (let t = 0; t < 9000; t++) {
        // Every 1500 ticks, wait for the thick of a fight and clone there, events and all.
        if (t >= taken * 1500 && clones.length < 5 && world.phase === 'wave' && world.insects.length >= 4) {
          const clone = cloneWorld(world)
          expect(hashWorld(clone)).toBe(hashWorld(world))
          expect(snapshot(clone)).toBe(snapshot(world))
          clones.push(clone)
          taken += 1
        }
        const commands = hostileCommands(script, world)
        const from = world.events.length
        step(world, commands)
        const mine = JSON.stringify(world.events.slice(from))
        const hash = hashWorld(world)
        for (const clone of clones) {
          const cloneFrom = clone.events.length
          step(clone, commands)
          if (hashWorld(clone) !== hash) throw new Error(`a clone fell out of step at tick ${world.tick}`)
          if (JSON.stringify(clone.events.slice(cloneFrom)) !== mine)
            throw new Error(`a clone reported other events at tick ${world.tick}`)
        }
        if (t % 400 === 0) {
          world.events.length = 0
          for (const clone of clones) clone.events.length = 0
        }
      }
      expect(clones).toHaveLength(5)
      for (const clone of clones) expect(stateOf(clone)).toBe(stateOf(world))
    },
    120_000,
  )

  it('a clone shares nothing with the original: wrecking one leaves the other untouched', () => {
    const world = playUntil(ENDLESS[2]!, 8, busy)
    world.events.push({ type: 'won', bitesLeft: 1 })
    step(world, [loose({ type: 'place', plant: 'bramblet', x: -1, y: 0 })])
    const clone = cloneWorld(world)
    const twin = cloneWorld(clone)
    const before = snapshot(clone)
    expect(before).toBe(snapshot(world))

    // Wreck every mutable thing in the original.
    world.terrain.fill(0)
    world.walkable.fill(0)
    world.plantAt.fill(7)
    world.flow.fill(1)
    world.entranceCells.length = 0
    world.entranceHeadings.length = 0
    for (const route of world.routes) route.length = 0
    world.routes.length = 0
    for (const plant of world.plants) plant.cell = -1
    for (const insect of world.insects) insect.hp = -5
    for (const zone of world.zones) zone.cells.push(3)
    for (const spawn of world.pending) spawn.tick = 0
    world.waveRemaining.fill(99)
    world.charges.spray = 50
    world.rng.state = 1
    world.stats.kills = 1000
    world.stats.bonusUses.fill(9)
    world.stats.damageByPlant.fill(9)
    world.stats.damageBySource.fire = -9
    for (const event of world.events) (event as { type: string }).type = 'wrecked'
    world.plants.length = 0
    world.insects.length = 0
    world.zones.length = 0
    world.pending.length = 0
    world.events.length = 0

    expect(snapshot(clone)).toBe(before)
    // And the clone still plays exactly like a clone of itself.
    const script = createRng(4)
    for (let t = 0; t < 2000; t++) {
      const commands = hostileCommands(script, clone)
      step(clone, commands)
      step(twin, commands)
      if (hashWorld(clone) !== hashWorld(twin)) throw new Error(`parted at tick ${clone.tick}`)
    }
    expect(snapshot(clone)).toBe(snapshot(twin))
  })

  it('two worlds on one level share nothing but the level', () => {
    const level = ENDLESS[1]!
    const a = createWorld(level, 1)
    const b = createWorld(level, 1)
    const untouched = snapshot(b)
    const script = createRng(21)
    for (let t = 0; t < 1500; t++) step(a, hostileCommands(script, a))
    expect(a.stats.plantsPlaced).toBeGreaterThan(0)
    expect(snapshot(b)).toBe(untouched)
    expect(hashWorld(b)).toBe(hashWorld(createWorld(level, 1)))
  })

  it.each([NaN, Infinity, -Infinity, -1, 1.5, 2 ** 32 + 1, 2 ** 53, 0, -0, '7', null])(
    'a world seeded with %s still plays: nothing but finite numbers, and the same game twice',
    (seed) => {
      const hashes: number[][] = [[], []]
      for (const run of hashes) {
        const world = createWorld(ENDLESS[1]!, seed as number)
        const script = createRng(15)
        for (let t = 0; t < 1500; t++) {
          step(world, hostileCommands(script, world))
          world.events.length = 0
          const problem = audit(world)
          if (problem) throw new Error(`tick ${world.tick}: ${problem}`)
          run.push(hashWorld(world))
        }
        expect(world.stats.kills + world.stats.leaks).toBeGreaterThan(5)
      }
      expect(hashes[1]).toEqual(hashes[0])
    },
  )

  describe('hashWorld sees every difference in gameplay state', () => {
    let base: World
    let baseHash = 0
    beforeAll(() => {
      base = playUntil(ENDLESS[2]!, 8, busy)
      baseHash = hashWorld(base)
    })
    const edits: [string, (w: World) => void][] = [
      ['tick', (w) => (w.tick += 1)],
      ['phase', (w) => (w.phase = 'calm')],
      ['dew', (w) => (w.dew += 1)],
      ['dew by a fraction', (w) => (w.dew += 1e-9)],
      ['bites', (w) => (w.bites -= 1)],
      ['wave', (w) => (w.wave += 1)],
      ['spawningDone', (w) => (w.spawningDone = !w.spawningDone)],
      ['jar', (w) => (w.jar += 1)],
      ['bonusCooldown', (w) => (w.bonusCooldown += 1)],
      ['rng', (w) => (w.rng.state += 1)],
      ['gridVersion', (w) => (w.gridVersion += 1)],
      ['stats.plantsPlaced', (w) => (w.stats.plantsPlaced += 1)],
      ['stats.kills', (w) => (w.stats.kills += 1)],
      ['stats.leaks', (w) => (w.stats.leaks += 1)],
      ['stats.bonusesUsed', (w) => (w.stats.bonusesUsed += 1)],
      ['stats.spawned', (w) => (w.stats.spawned += 1)],
      ['stats.shotsFired', (w) => (w.stats.shotsFired += 1)],
      ['stats.shotsWasted', (w) => (w.stats.shotsWasted += 1)],
      ['stats.upgrades', (w) => (w.stats.upgrades += 1)],
      ['stats.rushes', (w) => (w.stats.rushes += 1)],
      ['stats.wavesCleared', (w) => (w.stats.wavesCleared += 1)],
      ['stats.plantsUprooted', (w) => (w.stats.plantsUprooted += 1)],
      ['stats.peakPlants', (w) => (w.stats.peakPlants += 1)],
      ['stats.peakAttackers', (w) => (w.stats.peakAttackers += 1)],
      ['stats.dewCommitted', (w) => (w.stats.dewCommitted += 1)],
      ['stats.bonusUses of the first bonus', (w) => (w.stats.bonusUses[0]! += 1)],
      ['stats.bonusUses of the second', (w) => (w.stats.bonusUses[1]! += 1)],
      ['stats.bonusUses moved from one bonus to the other', (w) => w.stats.bonusUses.reverse()],
      ['stats.damageBySource.plant by a hair', (w) => (w.stats.damageBySource.plant += 1e-9)],
      ['stats.damageBySource.spray by a hair', (w) => (w.stats.damageBySource.spray += 1e-9)],
      ['stats.damageBySource.fire by a hair', (w) => (w.stats.damageBySource.fire += 1e-9)],
      ['stats.damageBySource.burr by a hair', (w) => (w.stats.damageBySource.burr += 1e-9)],
      ['stats.damageBySource.strike by a hair', (w) => (w.stats.damageBySource.strike += 1e-9)],
      ['stats.healed by a hair', (w) => (w.stats.healed += 1e-9)],
      ['stats.damageByPlant of the first plant', (w) => (w.stats.damageByPlant[0]! += 1e-9)],
      ['stats.damageByPlant of the last', (w) => (w.stats.damageByPlant[3]! += 1e-9)],
      ['stats.damageByPlant moved between plants', (w) => w.stats.damageByPlant.reverse()],
      ['stats.hpLeaked by a hair', (w) => (w.stats.hpLeaked += 1e-9)],
      ['stats.peakInsects', (w) => (w.stats.peakInsects += 1)],
      ['charges.spray', (w) => (w.charges.spray = (w.charges.spray ?? 0) + 1)],
      ['charges.fire', (w) => (w.charges.fire = (w.charges.fire ?? 0) + 1)],
      ['waveRemaining', (w) => (w.waveRemaining[w.wave]! += 1)],
      ['one plant fewer', (w) => w.plants.pop()],
      ['two plants swapped', (w) => w.plants.reverse()],
      ['plant.id', (w) => (w.plants[1]!.id += 1000)],
      ['plant.kind', (w) => (w.plants[1]!.kind = w.plants[1]!.kind === 'coilvine' ? 'gumweed' : 'coilvine')],
      ['plant.tier', (w) => (w.plants[1]!.tier += 1)],
      [
        'plant.kindBefore',
        (w) => (w.plants[1]!.kindBefore = w.plants[1]!.kindBefore === 'bramblet' ? 'gumweed' : 'bramblet'),
      ],
      ['plant.tierBefore', (w) => (w.plants[1]!.tierBefore += 1)],
      ['plant.cell', (w) => (w.plants[1]!.cell += 1)],
      ['plant.cooldown', (w) => (w.plants[1]!.cooldown += 1)],
      ['plant.cooldown by half a tick', (w) => (w.plants[1]!.cooldown += 0.5)],
      ['plant.wilt', (w) => (w.plants[1]!.wilt += 1)],
      ['plant.haste', (w) => (w.plants[1]!.haste += 1)],
      ['plant.hasteRate', (w) => (w.plants[1]!.hasteRate += 0.5)],
      ['plant.rooting', (w) => (w.plants[1]!.rooting += 1)],
      ['plant.rootingTotal', (w) => (w.plants[1]!.rootingTotal += 1)],
      ['plant.spentNow', (w) => (w.plants[1]!.spentNow += 1)],
      ['plant.spentBefore', (w) => (w.plants[1]!.spentBefore += 1)],
      ['plant.lastAttackTick', (w) => (w.plants[1]!.lastAttackTick += 1)],
      ['plant.lastArm', (w) => (w.plants[1]!.lastArm = w.plants[1]!.lastArm === 2 ? 3 : 2)],
      ['plant.bornTick', (w) => (w.plants[1]!.bornTick += 1)],
      ['one insect fewer', (w) => w.insects.pop()],
      ['two insects swapped', (w) => w.insects.reverse()],
      ['insect.id', (w) => (w.insects[2]!.id += 1000)],
      ['insect.kind', (w) => (w.insects[2]!.kind = w.insects[2]!.kind === 'ant' ? 'rove' : 'ant')],
      ['insect.hp by a hair', (w) => (w.insects[2]!.hp -= 1e-9)],
      ['insect.maxHp by a hair', (w) => (w.insects[2]!.maxHp += 1e-9)],
      ['insect.x by a hair', (w) => (w.insects[2]!.x += 1e-12)],
      ['insect.y by a hair', (w) => (w.insects[2]!.y += 1e-12)],
      ['insect.from', (w) => (w.insects[2]!.from += 1)],
      ['insect.to', (w) => (w.insects[2]!.to += 1)],
      ['insect.progress by a hair', (w) => (w.insects[2]!.progress += 1e-12)],
      ['insect.heading', (w) => (w.insects[2]!.heading = w.insects[2]!.heading === 0 ? 1 : 0)],
      ['insect.cell', (w) => (w.insects[2]!.cell += 1)],
      ['insect.slow', (w) => (w.insects[2]!.slow = w.insects[2]!.slow === 1 ? 0.5 : 1)],
      ['insect.ablaze', (w) => (w.insects[2]!.ablaze += 1)],
      ['insect.wave', (w) => (w.insects[2]!.wave += 1)],
      ['insect.entrance', (w) => (w.insects[2]!.entrance += 1)],
      ['insect.lane', (w) => (w.insects[2]!.lane += 1e-9)],
      ['insect.walked', (w) => (w.insects[2]!.walked += 1e-9)],
      ['insect.burr', (w) => (w.insects[2]!.burr += 1)],
      ['insect.burrHops', (w) => (w.insects[2]!.burrHops += 1)],
      ['insect.burrLeft', (w) => (w.insects[2]!.burrLeft -= 1)],
      ['insect.burrKind', (w) => (w.insects[2]!.burrKind = 'hitchburr')],
      ['insect.dashing', (w) => (w.insects[2]!.dashing = !w.insects[2]!.dashing)],
      ['insect.snipWait', (w) => (w.insects[2]!.snipWait += 1)],
      [
        'a shot in the air',
        (w) =>
          w.shots.push({
            id: 0,
            plant: 0,
            kind: 'scatterpod',
            tier: 1,
            x0: 0.5,
            y0: 0.5,
            x: 2.5,
            y: 0.5,
            launchTick: 0,
            landTick: 36,
            damage: 22,
            splash: 1,
            maxTargets: 4,
            limp: 1,
          }),
      ],
      ['one zone fewer', (w) => w.zones.pop()],
      ['zone.id', (w) => (w.zones[0]!.id += 1)],
      ['zone.bonus', (w) => (w.zones[0]!.bonus = w.zones[0]!.bonus === 'spray' ? 'fire' : 'spray')],
      ['zone.x', (w) => (w.zones[0]!.x += 1)],
      ['zone.y', (w) => (w.zones[0]!.y += 1)],
      ['zone.radius', (w) => (w.zones[0]!.radius += 0.25)],
      ['zone.ttl', (w) => (w.zones[0]!.ttl -= 1)],
      ['zone.duration', (w) => (w.zones[0]!.duration += 1)],
      ['zone.cells', (w) => w.zones[0]!.cells.push(4)],
      ['one spawn fewer', (w) => w.pending.pop()],
      ['pending.tick', (w) => (w.pending[1]!.tick += 1)],
      ['pending.insect', (w) => (w.pending[1]!.insect = w.pending[1]!.insect === 'ant' ? 'rove' : 'ant')],
      ['pending.entrance', (w) => (w.pending[1]!.entrance += 1)],
      ['pending.wave', (w) => (w.pending[1]!.wave += 1)],
    ]
    it.each(edits)('%s', (_name, edit) => {
      const copy = cloneWorld(base)
      expect(hashWorld(copy)).toBe(baseHash)
      edit(copy)
      expect(hashWorld(copy)).not.toBe(baseHash)
    })

    it('but not what the rules leave out: events, bookkeeping, and what is recomputed or cleared each tick', () => {
      const left: [string, (w: World) => void][] = [
        ['events', (w) => w.events.push({ type: 'won', bitesLeft: 3 })],
        ['stats.dewEarned', (w) => (w.stats.dewEarned += 1)],
        ['stats.dewSpent', (w) => (w.stats.dewSpent += 1)],
        ['stats.plantsSold', (w) => (w.stats.plantsSold += 1)],
        ['insect.inSpray', (w) => (w.insects[2]!.inSpray = !w.insects[2]!.inSpray)],
        ['insect.inFire', (w) => (w.insects[2]!.inFire = !w.insects[2]!.inFire)],
        ['insect.deathBy', (w) => (w.insects[2]!.deathBy = 'spray')],
        ['insect.burrTotal', (w) => (w.insects[2]!.burrTotal += 16)],
        ['plant.wiltTotal', (w) => (w.plants[1]!.wiltTotal += 60)],
        ['plant.hasteTotal', (w) => (w.plants[1]!.hasteTotal += 60)],
        ['insect.healedBy', (w) => (w.insects[2]!.healedBy = w.insects[1]!.id)],
      ]
      const seen = left.filter(([, edit]) => {
        const copy = cloneWorld(base)
        edit(copy)
        return hashWorld(copy) !== baseHash
      })
      expect(seen.map(([name]) => name)).toEqual([])
    })

    // Was a finding: these fields are read by the battle code and were not mixed in. In a world only
    // ever changed by step() they follow from what is hashed (plants and level), but a determinism or
    // purity test built on hashWorld alone could not see, for one, a preview that forgot to unblock a
    // cell. hashWorld now mixes them in.
    it('including the grid the insects walk on and where a plant stands', () => {
      const blind: [string, (w: World) => void][] = [
        ['plant.x', (w) => (w.plants[1]!.x += 1)],
        ['plant.y', (w) => (w.plants[1]!.y += 1)],
        ['walkable', (w) => (w.walkable[w.plants[1]!.cell] = 1)],
        ['plantAt', (w) => (w.plantAt[w.plants[1]!.cell] = -1)],
        ['flow', (w) => (w.flow[w.insects[2]!.to]! += 2)],
      ]
      const unseen = blind.filter(([, edit]) => {
        const copy = cloneWorld(base)
        edit(copy)
        return hashWorld(copy) === baseHash
      })
      expect(unseen.map(([name]) => name)).toEqual([])
    })

    it('and gives a different value on every tick of a fight', () => {
      const world = cloneWorld(base)
      const hashes = new Set<number>([baseHash])
      for (let t = 0; t < 600 && world.phase === 'wave'; t++) {
        step(world)
        hashes.add(hashWorld(world))
      }
      expect(hashes.size).toBe(world.tick - base.tick + 1)
    })
  })
})

// ---------------------------------------------------------------------------------------------------
// Purity
// ---------------------------------------------------------------------------------------------------

describe('purity: check* and plantCoverage never change the world', () => {
  /** Calls every read-only function on every cell with every id, and a ring of bad arguments. */
  function interrogate(world: World): Set<string> {
    const said = new Set<string>()
    const plants = ['bramblet', 'lancegrass', 'coilvine', 'gumweed', 'nope', '__proto__'] as PlantId[]
    const bonuses = ['spray', 'fire', 'nope', '__proto__'] as BonusId[]
    const TIERS = [1, 2, 3, 4, 0, -1, 1.5, NaN]
    const xs: unknown[] = [...WEIRD, world.cols, world.cols + 3]
    for (let x = 0; x < world.cols; x++) xs.push(x)
    const ys: unknown[] = [...WEIRD, world.rows, world.rows + 3]
    for (let y = 0; y < world.rows; y++) ys.push(y)
    for (const xv of xs) {
      for (const yv of ys) {
        const x = xv as number
        const y = yv as number
        for (const plant of plants) {
          said.add(`place:${checkPlace(world, plant, x, y).reason}`)
          said.add(`grow:${checkGrow(world, x, y, plant).reason}`)
          if (Object.hasOwn(TEST_DEFS.plants, plant))
            for (const tier of TIERS) plantCoverage(world, plant, x, y, tier)
          if (wouldBreakDare(world, loose({ type: 'place', plant, x, y }))) said.add('dare:place')
          if (wouldBreakDare(world, loose({ type: 'grow', x, y, into: plant }))) said.add('dare:grow')
        }
        said.add(`upgrade:${checkUpgrade(world, x, y).reason}`)
        said.add(`sell:${checkSell(world, x, y).reason}`)
        if (wouldBreakDare(world, loose({ type: 'upgrade', x, y }))) said.add('dare:upgrade')
        if (wouldBreakDare(world, loose({ type: 'sell', x, y }))) said.add('dare:sell')
        for (const bonus of bonuses) {
          said.add(`bonus:${checkBonus(world, bonus, x, y).reason}`)
          if (wouldBreakDare(world, loose({ type: 'bonus', bonus, x, y }))) said.add('dare:bonus')
        }
        plantAtCell(world, x, y)
      }
    }
    for (const plant of world.plants) coverageOf(world, plant)
    said.add(`call:${checkCall(world).reason}`)
    if (wouldBreakDare(world, { type: 'call' })) said.add('dare:call')
    wouldBreakDare(world, loose({ type: 'dance' }))
    said.add(`dare is ${dareStatus(world)?.state ?? 'absent'}`)
    evaluateStars(world)
    nextWavePreview(world)
    hashWorld(world)
    cloneWorld(world)
    return said
  }

  const LANCE: Command = { type: 'place', plant: 'lancegrass', x: 3, y: 0 }
  const WALL: Command = { type: 'place', plant: 'bramblet', x: 4, y: 0 }
  const CALL: Command = { type: 'call' }
  /** A small open bed with a Dare, two slow waves and a lasting apple, after one step of `commands`. */
  function dared(dare: Dare, commands: Command[]): World {
    const level = field(['.......', 'E.....A', '.......'], {
      dare,
      startDew: 200,
      appleBites: 100,
      waves: [wave('2S@3'), wave('1A')],
    })
    const world = createWorld(level, 1)
    step(world, commands)
    world.events.length = 0
    return world
  }
  const until2 = (world: World, done: (world: World) => boolean): World => {
    until(world, done)
    world.events.length = 0
    return world
  }

  const cases: [string, () => World, string[]][] = [
    [
      'a fresh calm world',
      () => createWorld(REAL[2]!, 1),
      ['place:null', 'bonus:calm', 'call:null', 'upgrade:empty', 'upgrade:bounds', 'dare is absent'],
    ],
    [
      'a calm garden',
      () => {
        const world = createWorld(ENDLESS[2]!, 3)
        step(world, [
          { type: 'place', plant: 'bramblet', x: 4, y: 4 },
          { type: 'place', plant: 'lancegrass', x: 6, y: 5 },
          { type: 'place', plant: 'gumweed', x: 8, y: 4 },
          { type: 'call' },
        ])
        until(world, (w) => w.phase === 'calm')
        step(world, [{ type: 'place', plant: 'bramblet', x: 2, y: 7 }])
        world.events.length = 0
        expect(world.plants).toHaveLength(4)
        return world
      },
      [
        'place:occupied',
        'sell:null',
        'grow:null',
        'grow:notWall',
        'place:null',
        'upgrade:null',
        'upgrade:top',
      ],
    ],
    [
      'the thick of a fight',
      // Script 23 is busy with 40 dew in hand, so a legal placement ('place:null') is among the answers.
      // Scripts 8 and 11 get there with 9 and 7 dew since the hostile player learned to upgrade: short
      // of a Bramblet, so every free cell answers 'dew'.
      () => playUntil(ENDLESS[2]!, 23, busy),
      ['place:insect', 'place:reroutes', 'sell:wave', 'place:null'],
    ],
    [
      'a fight with a bonus ready',
      () => playUntil(ENDLESS[1]!, 5, (w) => fighting(w) && w.bonusCooldown === 0 && w.charges.spray! > 0),
      ['bonus:null', 'place:insect'],
    ],
    [
      'a fight just after a bonus was dropped',
      () => playUntil(ENDLESS[1]!, 5, (w) => fighting(w) && w.bonusCooldown > 0 && w.charges.spray! > 0),
      ['bonus:cooldown', 'bonus:tray', 'place:insect'],
    ],
    [
      'a fight with no charge left',
      () => playUntil(ENDLESS[0]!, 6, (w) => fighting(w) && w.charges.spray === 0),
      ['bonus:charges', 'bonus:tray'],
    ],
    [
      'a lost world',
      () => playUntil(REAL[0]!, 2, (w) => w.phase === 'lost'),
      ['place:over', 'grow:over', 'upgrade:over', 'sell:over', 'bonus:over', 'call:over'],
    ],
    [
      'a won world',
      () => playUntil(ENDLESS[0]!, 2, (w) => w.phase === 'won'),
      ['place:over', 'grow:over', 'upgrade:over', 'sell:over', 'bonus:over', 'call:over'],
    ],
    // The fixture levels carry no Dare. A Dare changes no game, so the same worlds with one put on
    // them, and a few small beds, give the questions about Dares every answer they have.
    [
      'a fight at the limit of dew',
      () => dared({ kind: 'maxDew', amount: 70 }, [LANCE, WALL, CALL]),
      ['dare is open', 'dare:place', 'dare:grow', 'dare:upgrade', 'upgrade:null', 'upgrade:top'],
    ],
    [
      'a fight at the limit of attackers',
      () => dared({ kind: 'maxPlants', count: 1, attackersOnly: true }, [LANCE, WALL, CALL]),
      ['dare is open', 'dare:place', 'dare:grow'],
    ],
    ['a fight that allows no bonus', () => dared({ kind: 'maxBonuses', count: 0 }, [CALL]), ['dare:bonus']],
    [
      'a calm with a plant that stood through a call, which may not be sold',
      () => until2(dared({ kind: 'neverSell' }, [WALL, CALL]), (w) => w.phase === 'calm'),
      ['dare is open', 'dare:sell', 'sell:null'],
    ],
    [
      'a calm with more plants than the Dare allows',
      () => dared({ kind: 'maxPlants', count: 1 }, [LANCE, WALL]),
      ['dare is open', 'dare:call'],
    ],
    [
      'a fight with its Dare broken',
      () => dared({ kind: 'maxPlants', count: 1 }, [LANCE, WALL, CALL]),
      ['dare is broken', 'place:null'],
    ],
    [
      'a lost world with a Dare',
      () => playUntil(frozen(REAL[0]!, { dare: DARES[0]! }), 2, (w) => w.phase === 'lost'),
      ['dare is broken', 'place:over'],
    ],
    [
      'a won world with its Dare earned',
      () =>
        playUntil(
          frozen(ENDLESS[0]!, { dare: { kind: 'maxBonuses', count: 99 } }),
          2,
          (w) => w.phase === 'won',
        ),
      ['dare is earned', 'place:over'],
    ],
  ]

  it.each(cases)('%s', (_name, make, mustSay) => {
    const world = make()
    world.events.push({ type: 'chargeGained', bonus: 'spray' })
    const before = snapshot(world)
    const hash = hashWorld(world)
    const events = world.events
    const said = interrogate(world)
    expect(hashWorld(world)).toBe(hash)
    expect(snapshot(world)).toBe(before)
    expect(world.events).toBe(events)
    expect(world.events).toHaveLength(1)
    // The interrogation has to have reached the interesting answers, or it proved little.
    expect(mustSay.filter((what) => !said.has(what))).toEqual([])
  })

  it('a blocking placement is previewed without leaving the cell blocked', () => {
    // A corridor: every cell of it blocks. checkPlace works by blocking the cell for a moment.
    const world = createWorld(field(['E...A']), 1)
    const before = snapshot(world)
    for (let x = 1; x <= 3; x++) {
      const check = checkPlace(world, 'bramblet', x, 0)
      expect(check.reason).toBe('blocks')
      expect(check.routes).toEqual([null])
    }
    expect(snapshot(world)).toBe(before)
    expect(Array.from(world.walkable)).toEqual([1, 1, 1, 1, 1])
  })

  it('what check* hands back is the caller’s to keep: changing it does not reach the world', () => {
    const world = playUntil(
      ENDLESS[1]!,
      5,
      (w) => fighting(w) && w.bonusCooldown === 0 && w.charges.fire! > 0,
    )
    const twin = cloneWorld(world)
    const fire = checkBonus(world, 'fire', 3, 3)
    expect(fire.ok).toBe(true)
    step(world, [{ type: 'bonus', bonus: 'fire', x: 3, y: 3 }])
    step(twin, [{ type: 'bonus', bonus: 'fire', x: 3, y: 3 }])
    // Scribble on the check, on the event, and on a route preview.
    fire.cells.length = 0
    for (const event of world.events) if (event.type === 'bonusUsed') event.cells.length = 0
    const place = checkPlace(world, 'bramblet', 5, 1)
    place.routes?.forEach((route) => route?.splice(0))
    expect(world.zones.at(-1)!.cells.length).toBeGreaterThan(0)
    for (let t = 0; t < 600; t++) {
      step(world)
      step(twin)
      expect(hashWorld(world)).toBe(hashWorld(twin))
    }
  })

  it('the sim never writes to the level or to the commands it is given', () => {
    // Every level in this file is deep-frozen and the fuzz freezes its commands: a write would have thrown.
    for (const level of [...REAL, ...ENDLESS]) {
      expect(Object.isFrozen(level)).toBe(true)
      expect(Object.isFrozen(level.waves[0]!.groups[0])).toBe(true)
    }
    expect(JSON.stringify(REAL)).toBe(JSON.stringify(TEST_LEVELS))
  })

  it('the sim only appends to world.events', () => {
    const world = createWorld(ENDLESS[2]!, 4)
    const script = createRng(64)
    const mine: SimEvent[] = [
      { type: 'won', bitesLeft: 123 },
      { type: 'lost', wave: 456 },
    ]
    world.events.push(...mine)
    const array = world.events
    const kept: SimEvent[] = mine.map((event) => deepFreeze(event))
    for (let t = 0; t < 4000; t++) {
      const had = world.events.length
      step(world, hostileCommands(script, world))
      expect(world.events).toBe(array)
      expect(world.events.length).toBeGreaterThanOrEqual(had)
      for (let i = had; i < world.events.length; i++) kept.push(deepFreeze(world.events[i]!))
    }
    expect(world.events.length).toBe(kept.length)
    expect(world.events.length).toBeGreaterThan(2000)
    for (let i = 0; i < kept.length; i++) {
      if (world.events[i] !== kept[i]) throw new Error(`events[${i}] was replaced`)
    }
    expect(world.events.slice(0, 2)).toEqual([
      { type: 'won', bitesLeft: 123 },
      { type: 'lost', wave: 456 },
    ])
  })
})

// ---------------------------------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------------------------------

describe('hostile arguments', () => {
  const OPEN = ['.......', 'E.....A', '.......']

  /** A world in a wave with a wall at (3, 0), a spray ready and nothing near (3, 2). */
  function midWave(): World {
    const world = createWorld(field(OPEN, { waves: [wave('3S@5'), wave('1A')], appleBites: 100 }), 1)
    step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 0 }, { type: 'call' }])
    world.events.length = 0
    return world
  }

  it.each(WEIRD.map((value) => [String(JSON.stringify(value) ?? value), value] as const))(
    'a coordinate of %s names no cell: every command is refused with "bounds" and changes nothing',
    (_name, value) => {
      for (const make of [() => createWorld(field(OPEN), 1), midWave]) {
        const world = make()
        const control = cloneWorld(world)
        const calm = world.phase === 'calm'
        const commands = [
          loose({ type: 'place', plant: 'bramblet', x: value, y: 2 }),
          loose({ type: 'place', plant: 'bramblet', x: 3, y: value }),
          loose({ type: 'grow', into: 'lancegrass', x: value, y: 0 }),
          loose({ type: 'grow', into: 'lancegrass', x: 3, y: value }),
          loose({ type: 'upgrade', x: value, y: 0 }),
          loose({ type: 'upgrade', x: 3, y: value }),
          loose({ type: 'sell', x: value, y: 0 }),
          loose({ type: 'sell', x: 3, y: value }),
          loose({ type: 'bonus', bonus: 'spray', x: value, y: 2 }),
          loose({ type: 'bonus', bonus: 'fire', x: 3, y: value }),
          loose({ type: 'place', plant: 'bramblet', x: value, y: value }),
        ]
        const x = value as number
        expect(checkPlace(world, 'bramblet', x, 2).reason).toBe('bounds')
        expect(checkPlace(world, 'bramblet', 3, x).reason).toBe('bounds')
        expect(checkGrow(world, x, 0, 'lancegrass').reason).toBe('bounds')
        expect(checkUpgrade(world, x, 0).reason).toBe('bounds')
        expect(checkUpgrade(world, 3, x).reason).toBe('bounds')
        expect(checkSell(world, 3, x).reason).toBe('bounds')
        expect(checkBonus(world, 'spray', x, 2).reason).toBe('bounds')
        expect(checkBonus(world, 'fire', 3, x).reason).toBe('bounds')
        expect(plantCoverage(world, 'lancegrass', x, 1, 1)).toEqual([])
        expect(plantCoverage(world, 'gumweed', 1, x, 1)).toEqual([])
        expect(plantAtCell(world, x, 0)).toBeNull()
        expect(plantAtCell(world, 3, x)).toBeNull()

        const events = tick(world, commands)
        step(control)
        expect(rejections(events)).toEqual([
          'place:bounds',
          'place:bounds',
          'grow:bounds',
          'grow:bounds',
          'upgrade:bounds',
          'upgrade:bounds',
          'sell:bounds',
          'sell:bounds',
          'bonus:bounds',
          'bonus:bounds',
          'place:bounds',
        ])
        expect(hashWorld(world)).toBe(hashWorld(control))
        expect(stateOf(world)).toBe(stateOf(control))
        expect(world.phase).toBe(calm ? 'calm' : 'wave')
      }
    },
  )

  it('whole numbers off the field are refused even when y * cols + x lands on a real cell', () => {
    const world = midWave()
    const { cols, rows } = world
    const control = cloneWorld(world)
    // Each of these aliases a cell index inside the field if bounds are checked on the index alone.
    const off: [number, number][] = [
      [-1, 1],
      [cols, 0],
      [cols + 3, 0],
      [3 - cols, 1],
      [0, rows],
      [3, -1],
      [-cols, 1],
      [2 ** 32 + 3, 0],
      [3, 2 ** 32],
    ]
    const commands: Command[] = []
    for (const [x, y] of off) {
      expect(checkPlace(world, 'bramblet', x, y).reason).toBe('bounds')
      expect(checkGrow(world, x, y, 'lancegrass').reason).toBe('bounds')
      expect(checkUpgrade(world, x, y).reason).toBe('bounds')
      expect(checkSell(world, x, y).reason).toBe('bounds')
      expect(checkBonus(world, 'spray', x, y).reason).toBe('bounds')
      expect(plantCoverage(world, 'coilvine', x, y, 1)).toEqual([])
      commands.push(
        { type: 'place', plant: 'bramblet', x, y },
        { type: 'grow', into: 'lancegrass', x, y },
        { type: 'upgrade', x, y },
        { type: 'sell', x, y },
        { type: 'bonus', bonus: 'spray', x, y },
      )
    }
    const events = tick(world, commands)
    step(control)
    expect(rejections(events)).toHaveLength(commands.length)
    expect(new Set(events.filter((e) => e.type === 'rejected').map((e) => e.reason))).toEqual(
      new Set(['bounds']),
    )
    expect(stateOf(world)).toBe(stateOf(control))
  })

  it('unknown plant and bonus ids are refused, never looked up', () => {
    const ids = [
      'nope',
      'toString',
      '__proto__',
      'constructor',
      'hasOwnProperty',
      '',
      undefined,
      null,
      42,
      {},
    ]
    for (const make of [() => createWorld(field(OPEN), 1), midWave]) {
      for (const id of ids) {
        const world = make()
        if (world.phase === 'calm') step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 0 }])
        const control = cloneWorld(world)
        const plant = id as PlantId
        const bonus = id as BonusId
        expect(checkPlace(world, plant, 3, 2)).toEqual({ ok: false, reason: 'tray', routes: null })
        expect(checkGrow(world, 3, 0, plant)).toEqual({ ok: false, reason: 'notAttacker', cost: 0 })
        expect(checkBonus(world, bonus, 3, 2).reason).toBe('tray')
        const events = tick(world, [
          loose({ type: 'place', plant: id, x: 3, y: 2 }),
          loose({ type: 'grow', into: id, x: 3, y: 0 }),
          loose({ type: 'bonus', bonus: id, x: 3, y: 2 }),
        ])
        step(control)
        expect(rejections(events)).toEqual(['place:tray', 'grow:notAttacker', 'bonus:tray'])
        expect(stateOf(world)).toBe(stateOf(control))
        expect(world.plants[0]!.kind).toBe('bramblet')
      }
    }
  })

  it('a plant or bonus the level does not offer is refused even though the id is real', () => {
    const world = createWorld(REAL[0]!, 1)
    step(world, [{ type: 'place', plant: 'bramblet', x: 2, y: 2 }, { type: 'call' }])
    const events = tick(world, [
      { type: 'place', plant: 'coilvine', x: 3, y: 1 },
      { type: 'grow', into: 'gumweed', x: 2, y: 2 },
      { type: 'bonus', bonus: 'fire', x: 3, y: 4 },
    ])
    expect(rejections(events)).toEqual(['place:tray', 'grow:notAttacker', 'bonus:tray'])
    expect(world.zones).toHaveLength(0)
    expect(world.charges).toEqual({ spray: 2 })
  })

  // Was a finding: checkPlace, checkGrow and checkBonus all turn an unknown id into a refusal, while
  // plantCoverage indexed PLANTS[plant] unguarded and threw a TypeError.
  it.each(['nope', 'toString', '__proto__', undefined])(
    'plantCoverage with the unknown plant %s covers nothing instead of throwing',
    (id) => {
      const world = createWorld(field(OPEN), 1)
      expect(() => plantCoverage(world, id as PlantId, 3, 1, 1)).not.toThrow()
      expect(plantCoverage(world, id as PlantId, 3, 1, 1)).toEqual([])
    },
  )

  it('a command of an unknown type is ignored without an event, and the tick still runs', () => {
    const world = midWave()
    const control = cloneWorld(world)
    const events = tick(world, [
      loose({ type: 'dance', x: 1, y: 1 }),
      loose({ type: 'PLACE', plant: 'bramblet', x: 3, y: 2 }),
      loose({ type: undefined }),
      loose({}),
      loose({ type: 'toString' }),
    ])
    step(control)
    expect(events.filter((e) => OUTCOMES.has(e.type))).toEqual([])
    expect(stateOf(world)).toBe(stateOf(control))
    expect(world.tick).toBe(control.tick)
  })

  // Was a finding (the rules contradicted themselves). Rule 1 said every command of a finished level is
  // rejected with 'over'; DECISIONS said an unknown command type is ignored without an event. The sim
  // emitted a 'rejected' event whose `command` was not a Command type and whose x and y were undefined.
  // Rule 1 now reads "every command of a known type".
  it('after the level is over an unknown command type yields no malformed event', () => {
    const world = createWorld(field(['E.A'], { appleBites: 1 }), 1)
    step(world, [{ type: 'call' }])
    until(world, (w) => w.phase === 'lost')
    const events = tick(world, [loose({ type: 'dance' })])
    for (const event of events) {
      expect(event.type).toBe('rejected')
      if (event.type !== 'rejected') continue
      expect(KNOWN_TYPES.has(event.command)).toBe(true)
      expect(typeof event.x).toBe('number')
      expect(typeof event.y).toBe('number')
    }
  })

  it('after the level is over only the known commands are rejected, each with its own x and y', () => {
    const world = createWorld(field(['E.A'], { appleBites: 1 }), 1)
    step(world, [{ type: 'call' }])
    until(world, (w) => w.phase === 'lost')
    const before = world.tick
    const events = tick(world, [
      loose({ type: 'dance', x: 1, y: 0 }),
      { type: 'place', plant: 'bramblet', x: 1, y: 0 },
      loose({ type: 'toString' }),
      loose({ type: '__proto__' }),
      loose({ type: undefined }),
      loose({}),
      { type: 'call' },
      { type: 'sell', x: 2, y: 0 },
      { type: 'upgrade', x: 0, y: 7 },
    ])
    expect(events).toEqual([
      { type: 'rejected', command: 'place', reason: 'over', x: 1, y: 0 },
      { type: 'rejected', command: 'call', reason: 'over', x: -1, y: -1 },
      { type: 'rejected', command: 'sell', reason: 'over', x: 2, y: 0 },
      { type: 'rejected', command: 'upgrade', reason: 'over', x: 0, y: 7 },
    ])
    expect(world.tick).toBe(before)
  })

  // Was a finding: -0 passes Number.isInteger and the bounds test, and was stored as it came. The plant
  // got x or y of -0, which hashWorld cannot tell from 0 but toEqual, Object.is and a division can.
  it('a coordinate of -0 is the cell 0: the plant it places is the same plant', () => {
    const level = field(OPEN)
    const a = createWorld(level, 1)
    const b = createWorld(level, 1)
    step(a, [
      { type: 'place', plant: 'lancegrass', x: 3, y: -0 },
      { type: 'place', plant: 'bramblet', x: -0, y: 2 },
    ])
    step(b, [
      { type: 'place', plant: 'lancegrass', x: 3, y: 0 },
      { type: 'place', plant: 'bramblet', x: 0, y: 2 },
    ])
    expect(a.plants).toHaveLength(2)
    expect(hashWorld(a)).toBe(hashWorld(b))
    expect(a.plants).toEqual(b.plants)
    expect(Object.is(a.plants[0]!.y, 0)).toBe(true)
    expect(Object.is(a.plants[1]!.x, 0)).toBe(true)
  })

  // With both coordinates -0 the cell index y * cols + x is -0 as well, so the cell needs the same care.
  it('(-0, -0) is the cell (0, 0) in the world and in every event, accepted or refused', () => {
    const level = field(OPEN, { startDew: 15 })
    const worlds = [-0, 0].map((zero) => {
      const world = createWorld(level, 1)
      step(world, [
        { type: 'place', plant: 'bramblet', x: zero, y: zero },
        { type: 'place', plant: 'bramblet', x: zero, y: zero }, // occupied
        { type: 'grow', into: 'lancegrass', x: zero, y: zero }, // dew: 5 left, 50 needed
        { type: 'sell', x: zero, y: zero },
        { type: 'sell', x: zero, y: zero }, // empty
        { type: 'place', plant: 'bramblet', x: zero, y: zero },
        { type: 'call' },
        { type: 'bonus', bonus: 'fire', x: zero, y: zero },
        { type: 'bonus', bonus: 'spray', x: zero, y: zero }, // cooldown
      ])
      return world
    })
    const [a, b] = worlds as [World, World]
    expect(rejections(a.events)).toEqual(['place:occupied', 'grow:dew', 'sell:empty', 'bonus:cooldown'])
    expect(types(a.events).filter((t) => OUTCOMES.has(t))).toEqual([
      'placed',
      'rejected',
      'rejected',
      'sold',
      'rejected',
      'placed',
      'waveStarted',
      'bonusUsed',
      'rejected',
    ])
    // toEqual tells -0 from 0, in plants, zones and events alike.
    expect(a.events).toEqual(b.events)
    expect(a.plants).toEqual(b.plants)
    expect(a.zones).toEqual(b.zones)
    expect(snapshot(a)).toBe(snapshot(b))
    expect(hashWorld(a)).toBe(hashWorld(b))
    expect(Object.is(a.plants[0]!.cell, 0)).toBe(true)
    expect(Object.is(checkPlace(createWorld(level, 1), 'bramblet', -0, -0).ok, true)).toBe(true)
  })

  // Reported by the review without a test: a command whose x answered 5 when checked and 6 when planted
  // put a wall on the apple. Outside the Command type, but each field is now read exactly once.
  it('a command is read once: what was checked is what is done', () => {
    const world = createWorld(field(OPEN), 1)
    const control = createWorld(field(OPEN), 1)
    const shifty = (fields: Record<string, unknown>, first: number, later: number) => {
      let reads = 0
      return loose({
        ...fields,
        get x() {
          return reads++ === 0 ? first : later
        },
      })
    }
    // Checked at (5, 1), which is free; (6, 1) is the apple.
    step(world, [shifty({ type: 'place', plant: 'bramblet', y: 1 }, 5, 6)])
    step(control, [{ type: 'place', plant: 'bramblet', x: 5, y: 1 }])
    expect(world.plants).toEqual(control.plants)
    expect(world.routes).toEqual(control.routes)
    expect(world.routes[0]!.length).toBeGreaterThan(0)
    // Grown and sold where they were checked, (5, 1), not on the empty cell (4, 1).
    step(world, [shifty({ type: 'grow', into: 'lancegrass', y: 1 }, 5, 4)])
    step(control, [{ type: 'grow', into: 'lancegrass', x: 5, y: 1 }])
    expect(world.plants).toEqual(control.plants)
    step(world, [shifty({ type: 'sell', y: 1 }, 5, 4)])
    step(control, [{ type: 'sell', x: 5, y: 1 }])
    expect(world.plants).toEqual([])
    expect(stateOf(world)).toBe(stateOf(control))
    expect(hashWorld(world)).toBe(hashWorld(control))
    // A refusal reports the coordinates that were checked.
    const events = tick(world, [shifty({ type: 'sell', y: 1 }, 5, 4)])
    expect(events).toEqual([{ type: 'rejected', command: 'sell', reason: 'empty', x: 5, y: 1 }])
  })
})

describe('many commands in one step', () => {
  it('3000 placements and sales of one cell in one calm step: free undo, a new id every time', () => {
    const world = createWorld(REAL[2]!, 1)
    const commands: Command[] = []
    for (let i = 0; i < 3000; i++) {
      commands.push({ type: 'place', plant: i % 2 ? 'lancegrass' : 'bramblet', x: 5, y: 5 })
      commands.push({ type: 'sell', x: 5, y: 5 })
    }
    const events = tick(world, commands)
    expect(events).toHaveLength(6000)
    const ids = events.flatMap((e) => (e.type === 'placed' ? [e.plant] : []))
    expect(ids).toEqual(Array.from({ length: 3000 }, (_, i) => i))
    expect(world.dew).toBe(REAL[2]!.startDew)
    expect(world.plants).toHaveLength(0)
    expect(world.stats).toMatchObject({ plantsPlaced: 3000, plantsSold: 3000, dewSpent: 0 })
    expect(world.gridVersion).toBe(6000)
    expect(world.tick).toBe(1)
    expect(audit(world)).toBeNull()
    expect(hashWorld(world)).not.toBe(hashWorld(createWorld(REAL[2]!, 1)))
  })

  it('a burst of 20000 hostile commands in one step is taken in order, one outcome each', () => {
    const world = createWorld(ENDLESS[2]!, 1)
    const script = createRng(5)
    const commands: Command[] = []
    while (commands.length < 20_000) commands.push(oneHostile(script, world))
    commands.splice(10_000, 0, { type: 'call' })
    const events = tick(world, commands)
    const outcomes = events.filter((e) => OUTCOMES.has(e.type))
    expect(outcomes).toHaveLength(commands.filter(isKnown).length)
    expect(world.tick).toBe(1)
    expect(world.phase).toBe('wave')
    expect(world.plants.length).toBeGreaterThan(3)
    expect(audit(world)).toBeNull()
  })

  it('a hundred calls in one step start one wave; a hundred bonuses drop one', () => {
    const level = field(['.......', 'E.....A', '.......'], { waves: [wave('2A'), wave('2A'), wave('2A')] })
    const world = createWorld(level, 1)
    const calls: Command[] = Array.from({ length: 100 }, () => ({ type: 'call' }))
    const drops: Command[] = Array.from({ length: 100 }, () => ({
      type: 'bonus',
      bonus: 'spray',
      x: 5,
      y: 2,
    }))
    const events = tick(world, [...calls, ...drops])
    expect(events.filter((e) => e.type === 'waveStarted')).toEqual([
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
    ])
    expect(rejections(events).filter((r) => r === 'call:fighting')).toHaveLength(99)
    expect(rejections(events).filter((r) => r === 'bonus:cooldown')).toHaveLength(99)
    expect(world.zones).toHaveLength(1)
    expect(world.charges.spray).toBe(1)
    expect(world.wave).toBe(0)
    expect(world.dew).toBe(level.startDew)
    expect(world.pending.length + world.insects.length).toBe(2)
  })
})

describe('placing on the same tick as calling', () => {
  const OPEN = ['.......', 'E.....A', '.......']
  const level = field(OPEN, { waves: [wave('2A'), wave('1A')] })

  it('place then call: planted in calm (ready, no rooting), but the free undo ends with the call', () => {
    const world = createWorld(level, 1)
    const events = tick(world, [{ type: 'place', plant: 'lancegrass', x: 1, y: 0 }, { type: 'call' }])
    expect(types(events).slice(0, 2)).toEqual(['placed', 'waveStarted'])
    expect(events[0]).toMatchObject({ type: 'placed', midWave: false })
    expect(world.plants[0]).toMatchObject({ rooting: 0, rootingTotal: 0, spentNow: 0, spentBefore: 60 })
    expect(checkSell(world, 1, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
    // It is ready at once: the first ant walks under its arm and is struck without any rooting delay.
    const attacked = until(world, (w) => w.plants[0]!.lastAttackTick >= 0, 400)
    expect(types(attacked)).toContain('attack')
    expect(world.tick).toBeLessThan(ROOT_TICKS)
  })

  it('call then place: planted mid-wave (roots, pays 75% back), even with no insect out yet', () => {
    const world = createWorld(level, 1)
    const events = tick(world, [{ type: 'call' }, { type: 'place', plant: 'lancegrass', x: 3, y: 0 }])
    expect(types(events).slice(0, 2)).toEqual(['waveStarted', 'placed'])
    expect(events[1]).toMatchObject({ type: 'placed', midWave: true })
    // One battle tick has already run on it.
    expect(world.plants[0]).toMatchObject({
      rooting: ROOT_TICKS - 1,
      rootingTotal: ROOT_TICKS,
      spentNow: 0,
      spentBefore: 60,
    })
    expect(checkSell(world, 3, 0)).toEqual({
      ok: false,
      reason: 'wave',
      refund: 45,
      undo: false,
      becomes: null,
    })
  })

  it('call then place in the entrance’s way: refused, the insect that is due keeps its straight walk', () => {
    const world = createWorld(level, 1)
    const events = tick(world, [{ type: 'call' }, { type: 'place', plant: 'bramblet', x: 1, y: 1 }])
    expect(types(events)).toEqual(['waveStarted', 'rejected', 'spawned'])
    expect(rejections(events)).toEqual(['place:reroutes'])
    const insect = world.insects[0]!
    expect(insect.from).toBe(world.entranceCells[0])
    expect(insect.to).toBe(1 * world.cols + 1)
    expect(world.plants).toHaveLength(0)
    expect(world.routes[0]![1]).toBe(insect.to)
    expect(audit(world)).toBeNull()
  })

  it('call, then sell on the same tick: the calm is already over', () => {
    const world = createWorld(level, 1)
    step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 0 }])
    const events = tick(world, [{ type: 'call' }, { type: 'sell', x: 3, y: 0 }])
    expect(rejections(events)).toEqual(['sell:wave'])
    expect(world.plants).toHaveLength(1)
  })

  it('sell, call: the sale still counts as the calm’s and is refunded in full', () => {
    const world = createWorld(level, 1)
    step(world, [{ type: 'place', plant: 'coilvine', x: 3, y: 0 }])
    const events = tick(world, [{ type: 'sell', x: 3, y: 0 }, { type: 'call' }])
    expect(events[0]).toEqual({ type: 'sold', kind: 'coilvine', cell: 3, refund: 75 })
    expect(world.dew).toBe(level.startDew)
    expect(world.phase).toBe('wave')
  })
})

describe('selling a grown plant', () => {
  const level = field(['.......', 'E.....A', '.......'], {
    waves: [wave('1A'), wave('1A'), wave('1A')],
    startDew: 200,
  })
  const wallCost = TEST_DEFS.plants.bramblet.tiers[0]!.cost
  const lanceCost = TEST_DEFS.plants.lancegrass.tiers[0]!.cost
  const calm = (world: World) => world.phase === 'calm'

  it('in the calm it was planted and grown: everything comes back', () => {
    const world = createWorld(level, 1)
    step(world, [
      { type: 'place', plant: 'bramblet', x: 3, y: 2 },
      { type: 'grow', x: 3, y: 2, into: 'lancegrass' },
    ])
    expect(world.dew).toBe(200 - lanceCost)
    expect(checkSell(world, 3, 2)).toEqual({
      ok: true,
      reason: null,
      refund: lanceCost,
      undo: false,
      becomes: null,
    })
    const events = tick(world, [{ type: 'sell', x: 3, y: 2 }])
    expect(events).toEqual([{ type: 'sold', kind: 'lancegrass', cell: 2 * 7 + 3, refund: lanceCost }])
    expect(world.dew).toBe(200)
    expect(world.stats.dewSpent).toBe(0)
  })

  it('after the calm it was grown in: 75% of the whole price, rounded down', () => {
    const world = createWorld(level, 1)
    step(world, [
      { type: 'place', plant: 'bramblet', x: 3, y: 2 },
      { type: 'grow', x: 3, y: 2, into: 'lancegrass' },
      { type: 'call' },
    ])
    expect(checkSell(world, 3, 2)).toMatchObject({ ok: false, reason: 'wave' })
    until(world, calm)
    const refund = Math.floor(lanceCost * TEST_RULES.sellRefund)
    expect(checkSell(world, 3, 2)).toEqual({ ok: true, reason: null, refund, undo: false, becomes: null })
    const dew = world.dew
    step(world, [{ type: 'sell', x: 3, y: 2 }])
    expect(world.dew).toBe(dew + refund)
    expect(world.plants).toHaveLength(0)
  })

  it('a wall from an earlier calm grown in this one: the first sell is an undo, the second the sale', () => {
    const world = createWorld(level, 1)
    step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 2 }, { type: 'call' }])
    until(world, calm)
    step(world, [{ type: 'grow', x: 3, y: 2, into: 'lancegrass' }])
    // The growth comes back in full and the wall stays: nothing is sold yet.
    expect(checkSell(world, 3, 2)).toEqual({
      ok: true,
      reason: null,
      refund: lanceCost - wallCost,
      undo: true,
      becomes: { kind: 'bramblet', tier: 1 },
    })
    const dew = world.dew
    const undone = tick(world, [{ type: 'sell', x: 3, y: 2 }])
    expect(types(undone)).toEqual(['reverted'])
    expect(world.dew).toBe(dew + lanceCost - wallCost)
    expect(world.plants[0]).toMatchObject({ kind: 'bramblet', spentNow: 0, spentBefore: wallCost })
    // The same command again is the sale of the old wall, at its share.
    const wallRefund = Math.floor(wallCost * TEST_RULES.sellRefund)
    expect(checkSell(world, 3, 2)).toEqual({
      ok: true,
      reason: null,
      refund: wallRefund,
      undo: false,
      becomes: null,
    })
    step(world, [{ type: 'grow', x: 3, y: 2, into: 'lancegrass' }])
    // One more wave and the growth is old money too.
    step(world, [{ type: 'call' }])
    until(world, calm)
    expect(checkSell(world, 3, 2).refund).toBe(Math.floor(lanceCost * TEST_RULES.sellRefund))
  })

  it('grown during a wave: refused while it lasts, 75% after', () => {
    const world = createWorld(level, 1)
    step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 2 }, { type: 'call' }])
    const events = tick(world, [
      { type: 'grow', x: 3, y: 2, into: 'lancegrass' },
      { type: 'sell', x: 3, y: 2 },
    ])
    expect(types(events).slice(0, 2)).toEqual(['grown', 'rejected'])
    const refund = Math.floor(lanceCost * TEST_RULES.sellRefund)
    expect(checkSell(world, 3, 2)).toEqual({ ok: false, reason: 'wave', refund, undo: false, becomes: null })
    until(world, calm)
    expect(checkSell(world, 3, 2)).toEqual({ ok: true, reason: null, refund, undo: false, becomes: null })
    expect(world.plants[0]).toMatchObject({ rooting: 0, cooldown: 0 })
  })

  it('no sequence of buying, growing and selling makes dew', () => {
    const world = createWorld(level, 1)
    const script = createRng(3)
    let earned = 0
    for (let t = 0; t < 6000 && world.phase !== 'won' && world.phase !== 'lost'; t++) {
      const commands: Command[] = []
      const x = 1 + nextInt(script, 5)
      const y = nextInt(script, 2) * 2
      const roll = nextInt(script, 12)
      if (roll === 0) commands.push({ type: 'place', plant: 'bramblet', x, y })
      if (roll === 1) commands.push({ type: 'grow', x, y, into: 'gumweed' })
      if (roll === 2) commands.push({ type: 'sell', x, y })
      if (roll === 3 && nextInt(script, 20) === 0) commands.push({ type: 'call' })
      step(world, commands)
      earned = world.stats.dewEarned
      // Gumweed never kills, so all income is bounties of 0 and wave bonuses; trading plants adds none.
      expect(world.dew).toBeLessThanOrEqual(level.startDew + earned)
      expect(world.stats.dewSpent).toBeGreaterThanOrEqual(0)
    }
    expect(world.stats.plantsSold).toBeGreaterThan(3)
  })
})

describe('the end of a level', () => {
  const clearBonus = (index: number) => TEST_RULES.waveClearBase + TEST_RULES.waveClearPerWave * (index + 1)

  it('won on the very tick the last insect bites: bite, waveCleared, won', () => {
    const level = field(['E...A'], { appleBites: 2 })
    const world = createWorld(level, 1)
    step(world, [{ type: 'call' }])
    const before = { tick: 0 }
    const events = until(world, (w) => {
      const over = w.phase !== 'wave'
      if (!over) before.tick = w.tick
      return over
    })
    expect(types(events)).toEqual(['bite', 'waveCleared', 'won'])
    expect(events[0]).toMatchObject({ bites: 1, bitesLeft: 1 })
    expect(events[1]).toEqual({
      type: 'waveCleared',
      wave: 0,
      bonus: clearBonus(0),
      jar: TEST_RULES.jarPerWave,
    })
    expect(events[2]).toEqual({ type: 'won', bitesLeft: 1 })
    expect(world).toMatchObject({ phase: 'won', bites: 1, wave: 1, jar: TEST_RULES.jarPerWave })
    expect(world.dew).toBe(level.startDew + clearBonus(0))
    expect(world.stats).toMatchObject({ kills: 0, leaks: 1 })
    expect(world.tick).toBe(before.tick + 1)
    expect(audit(world)).toBeNull()
  })

  it('bites going exactly to 0 on the last insect of the last wave is a loss, not a win', () => {
    const level = field(['E...A'], { appleBites: 1 })
    const world = createWorld(level, 1)
    step(world, [{ type: 'call' }])
    let last = 0
    const events = until(world, (w) => {
      if (w.phase === 'wave') last = w.tick
      return w.phase !== 'wave'
    })
    expect(types(events)).toEqual(['bite', 'lost'])
    expect(events[0]).toMatchObject({ bites: 1, bitesLeft: 0 })
    expect(events[1]).toEqual({ type: 'lost', wave: 0 })
    expect(world).toMatchObject({ phase: 'lost', bites: 0, wave: 0, jar: 0 })
    // No wave bonus for the wave the losing bite emptied; the tick counter still advanced by one.
    expect(world.dew).toBe(level.startDew)
    expect(world.tick).toBe(last + 1)
    expect(world.insects).toHaveLength(0)
    expect(world.waveRemaining).toEqual([0])
    expect(audit(world)).toBeNull()
    // And then nothing moves any more.
    const hash = hashWorld(world)
    expect(tick(world)).toEqual([])
    expect(tick(world, [{ type: 'call' }])).toEqual([
      { type: 'rejected', command: 'call', reason: 'over', x: -1, y: -1 },
    ])
    expect(world.tick).toBe(last + 1)
    expect(hashWorld(world)).toBe(hash)
  })

  it('a bite bigger than what is left stops at 0', () => {
    const level = field(['E...A'], { appleBites: 2, waves: [wave('1S')] })
    const world = createWorld(level, 1)
    step(world, [{ type: 'call' }])
    const events = until(world, (w) => w.phase !== 'wave')
    expect(events[0]).toMatchObject({ type: 'bite', kind: 'shield', bites: 3, bitesLeft: 0 })
    expect(world.bites).toBe(0)
    expect(world.phase).toBe('lost')
  })

  it.each([
    [1, 'lost', 1, 1],
    [2, 'lost', 2, 0],
    [3, 'won', 2, 0],
  ] as const)(
    'two insects reach the apple on one tick with %i bites left: %s, %i leaked, %i still standing',
    (appleBites, phase, leaks, alive) => {
      const level = field(['E..A..E'], { appleBites, waves: [wave('1A/E1', '1A/E2')] })
      const world = createWorld(level, 1)
      step(world, [{ type: 'call' }])
      const events = until(world, (w) => w.phase !== 'wave')
      expect(world.phase).toBe(phase)
      expect(world.stats.leaks).toBe(leaks)
      expect(world.insects).toHaveLength(alive)
      expect(world.bites).toBe(Math.max(0, appleBites - 2))
      expect(types(events).filter((type) => type === 'bite')).toHaveLength(leaks)
      // spawned = kills + leaks + alive, also when the level ended in the middle of the move step.
      expect(world.stats.kills + world.stats.leaks + world.insects.length).toBe(2)
      expect(world.waveRemaining).toEqual([alive])
      expect(types(events).at(-1)).toBe(phase)
    },
  )

  it.each(['won', 'lost'] as const)(
    'after the level is %s every command is refused and nothing moves',
    (end) => {
      const level = field(['.......', 'E.....A', '.......'], { appleBites: end === 'won' ? 5 : 1 })
      const world = createWorld(level, 1)
      step(world, [{ type: 'place', plant: 'bramblet', x: 3, y: 0 }, { type: 'call' }])
      until(world, (w) => w.phase !== 'wave')
      expect(world.phase).toBe(end)
      const state = stateOf(world)
      const hash = hashWorld(world)
      const commands: Command[] = [
        { type: 'place', plant: 'bramblet', x: 3, y: 2 },
        { type: 'place', plant: 'nope' as PlantId, x: NaN, y: -4 },
        { type: 'grow', x: 3, y: 0, into: 'lancegrass' },
        { type: 'upgrade', x: 3, y: 0 },
        { type: 'sell', x: 3, y: 0 },
        { type: 'bonus', bonus: 'spray', x: 3, y: 1 },
        { type: 'call' },
      ]
      for (let i = 0; i < 3; i++) {
        const events = tick(world, commands)
        expect(rejections(events)).toEqual([
          'place:over',
          'place:over',
          'grow:over',
          'upgrade:over',
          'sell:over',
          'bonus:over',
          'call:over',
        ])
        expect(events).toHaveLength(commands.length)
      }
      expect(stateOf(world)).toBe(state)
      expect(hashWorld(world)).toBe(hash)
      expect(checkPlace(world, 'bramblet', 3, 2)).toEqual({ ok: false, reason: 'over', routes: null })
      expect(checkGrow(world, 3, 0, 'lancegrass')).toEqual({ ok: false, reason: 'over', cost: 0 })
      expect(checkUpgrade(world, 3, 0)).toMatchObject({ ok: false, reason: 'over', cost: 0 })
      expect(checkSell(world, 3, 0)).toEqual({
        ok: false,
        reason: 'over',
        refund: 0,
        undo: false,
        becomes: null,
      })
      expect(checkBonus(world, 'spray', 3, 1).reason).toBe('over')
      expect(checkCall(world)).toEqual({ ok: false, reason: 'over', rush: false, bonus: 0 })
      expect(nextWavePreview(world)).toBeNull()
      expect(plantCoverage(world, 'coilvine', 3, 1, 1).length).toBe(8)
    },
  )
})

describe('rushing', () => {
  const LANE = ['E.........A']

  it('the last wave cannot be rushed past: no wave is left to call', () => {
    const level = field(LANE, { waves: [wave('1S'), wave('1A')], appleBites: 50 })
    const world = createWorld(level, 1)
    step(world, [{ type: 'call' }])
    expect(world.spawningDone).toBe(true)
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: TEST_RULES.rushBonus })
    expect(nextWavePreview(world)?.groups).toBe(level.waves[1]!.groups)

    // Rush onto the last wave: allowed, paid at once.
    const rushed = tick(world, [{ type: 'call' }])
    expect(rushed[0]).toEqual({ type: 'waveStarted', wave: 1, rush: true, bonus: TEST_RULES.rushBonus })
    expect(world.dew).toBe(level.startDew + TEST_RULES.rushBonus)
    expect(world.wave).toBe(1)
    expect(world.spawningDone).toBe(true)
    expect(nextWavePreview(world)).toBeNull()

    // A rush on the last wave: refused, however often it is tried.
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
    for (let i = 0; i < 50; i++) {
      const events = tick(world, [{ type: 'call' }])
      expect(events[0]).toEqual({ type: 'rejected', command: 'call', reason: 'fighting', x: -1, y: -1 })
    }
    expect(world.dew).toBe(level.startDew + TEST_RULES.rushBonus)
    expect(world.wave).toBe(1)
    expect(world.waveRemaining).toEqual([1, 1])
  })

  it('a rushed last wave that empties before the wave under it: both are paid, then the level is won', () => {
    const level = field(LANE, { waves: [wave('1S'), wave('1A')], appleBites: 50 })
    const world = createWorld(level, 1)
    step(world, [{ type: 'call' }])
    step(world, [{ type: 'call' }])
    const seen: SimEvent[] = []
    for (let t = 0; t < 5000 && world.phase === 'wave'; t++) seen.push(...tick(world))
    // The ant (wave 1) overtakes the shield bug (wave 0) and bites first.
    const order = seen.filter((e) => e.type === 'waveCleared' || e.type === 'won' || e.type === 'bite')
    expect(order).toEqual([
      { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 49 },
      {
        type: 'waveCleared',
        wave: 1,
        bonus: TEST_RULES.waveClearBase + TEST_RULES.waveClearPerWave * 2,
        jar: TEST_RULES.jarPerWave,
      },
      { type: 'bite', insect: 0, kind: 'shield', bites: 3, bitesLeft: 46 },
      {
        type: 'waveCleared',
        wave: 0,
        bonus: TEST_RULES.waveClearBase + TEST_RULES.waveClearPerWave,
        jar: TEST_RULES.jarPerWave,
      },
      { type: 'won', bitesLeft: 46 },
    ])
    expect(world).toMatchObject({ phase: 'won', wave: 2, jar: 2 * TEST_RULES.jarPerWave })
    expect(world.dew).toBe(
      level.startDew + TEST_RULES.rushBonus + 2 * TEST_RULES.waveClearBase + 3 * TEST_RULES.waveClearPerWave,
    )
    expect(audit(world)).toBeNull()
  })

  it('every wave rushed as early as allowed: the stack is fought to the end with the books straight', () => {
    for (const level of ENDLESS.filter((l) => l.allowRush)) {
      const world = createWorld(level, 1)
      const ledger = newLedger()
      let rushes = 0
      let crowd = 0
      for (let t = 0; t < 60_000 && world.phase !== 'won'; t++) {
        const call = checkCall(world)
        const events = tick(world, call.ok ? [{ type: 'call' }] : [])
        if (call.rush) rushes += 1
        crowd = Math.max(crowd, world.insects.length)
        const problem = book(ledger, world, events) ?? audit(world)
        if (problem) throw new Error(`${level.id} tick ${world.tick}: ${problem}`)
      }
      expect(world.phase).toBe('won')
      expect(rushes).toBe(level.waves.length - 1)
      const total = level.waves.reduce((sum, w) => sum + w.groups.reduce((n, g) => n + g.count, 0), 0)
      expect(ledger.insects.size).toBe(total)
      expect(world.stats.leaks).toBe(total)
      expect(crowd).toBeGreaterThan(20)
      let dew = level.startDew + rushes * TEST_RULES.rushBonus
      for (let i = 0; i < level.waves.length; i++)
        dew += TEST_RULES.waveClearBase + TEST_RULES.waveClearPerWave * (i + 1)
      expect(world.dew).toBe(dew)
    }
  }, 60_000)

  it('rushing is refused where the level forbids it and while the wave is still spawning', () => {
    const noRush = createWorld(field(LANE, { waves: [wave('1A'), wave('1A')], allowRush: false }), 1)
    step(noRush, [{ type: 'call' }])
    expect(noRush.spawningDone).toBe(true)
    expect(checkCall(noRush).reason).toBe('fighting')

    const spawning = createWorld(field(LANE, { waves: [wave('3A@1'), wave('1A')] }), 1)
    step(spawning, [{ type: 'call' }])
    for (let t = 0; t < 2 * 60; t++) {
      expect(spawning.spawningDone).toBe(false)
      expect(rejections(tick(spawning, [{ type: 'call' }]))).toEqual(['call:fighting'])
    }
    step(spawning)
    expect(spawning.spawningDone).toBe(true)
    expect(checkCall(spawning)).toMatchObject({ ok: true, rush: true })
  })
})

// ---------------------------------------------------------------------------------------------------
// Performance
// ---------------------------------------------------------------------------------------------------

describe('performance', () => {
  /** A whole-level budget: at 60 ticks a second a level is tens of thousands of ticks. */
  const BUDGET_MS = 150

  /**
   * Plants `count` plants beside the trails (never on them), mixing every kind. The copy of Rockery
   * has the dew to afford them and an apple that lasts, so all eight waves are simulated whatever the
   * garden is worth.
   */
  function garden(count: number): World {
    const level = frozen(TEST_LEVELS[2]!, { startDew: 5000, appleBites: 1_000_000 })
    const world = createWorld(level, 1)
    const kinds: PlantId[] = ['lancegrass', 'coilvine', 'gumweed', 'lancegrass', 'bramblet']
    const { cols, rows } = world
    for (let round = 0; round < 4 && world.plants.length < count; round++) {
      const trail = new Set(world.routes.flat())
      for (const cell of trail) {
        const cx = cell % cols
        const cy = Math.floor(cell / cols)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const x = cx + dx
          const y = cy + dy
          if (x < 0 || y < 0 || x >= cols || y >= rows || trail.has(y * cols + x)) continue
          if (world.plants.length >= count) break
          // Every third cell, so the plants are spread along both trails.
          if ((x * 7 + y * 3 + round) % 3 !== 0) continue
          const plant = kinds[world.plants.length % kinds.length]!
          if (checkPlace(world, plant, x, y).ok) step(world, [{ type: 'place', plant, x, y }])
        }
      }
    }
    world.events.length = 0
    return world
  }

  /** Plays the level to the end, calling each wave from calm (or as early as allowed). Returns ticks and ms. */
  function playOut(world: World, rush: boolean): { ticks: number; ms: number; crowd: number } {
    const call: Command[] = [{ type: 'call' }]
    const none: Command[] = []
    const start = world.tick
    let crowd = 0
    const t0 = performance.now()
    while (world.phase !== 'won' && world.phase !== 'lost') {
      const calling = world.phase === 'calm' || (rush && world.spawningDone && checkCall(world).ok)
      step(world, calling ? call : none)
      world.events.length = 0
      if (world.insects.length > crowd) crowd = world.insects.length
      if (world.tick - start > 500_000) throw new Error('the level never ended')
    }
    return { ticks: world.tick - start, ms: performance.now() - t0, crowd }
  }

  it.each([
    ['each wave called from calm', false],
    ['every wave rushed', true],
  ] as const)(
    `a full Rockery game with about 25 plants, %s, simulates within ${BUDGET_MS} ms`,
    (name, rush) => {
      const template = garden(25)
      expect(template.plants.length).toBeGreaterThanOrEqual(23)
      const runs: { ticks: number; ms: number; crowd: number }[] = []
      let final = template
      for (let i = 0; i < 6; i++) {
        final = cloneWorld(template)
        runs.push(playOut(final, rush))
      }
      const best = runs.reduce((a, b) => (b.ms < a.ms ? b : a))
      const worst = runs.reduce((a, b) => (b.ms > a.ms ? b : a))
      expect(final.phase).toBe('won')
      expect(final.stats.kills).toBeGreaterThan(100)
      console.log(
        `[perf] Rockery, ${template.plants.length} plants, ${name}: ${best.ticks} ticks ` +
          `(${(best.ticks / 60).toFixed(0)} s of play), best ${best.ms.toFixed(1)} ms, ` +
          `worst ${worst.ms.toFixed(1)} ms, ${((best.ms * 1000) / best.ticks).toFixed(2)} us per tick, ` +
          `crowd up to ${best.crowd}, kills ${final.stats.kills}, leaks ${final.stats.leaks}`,
      )
      expect(best.ms).toBeLessThan(BUDGET_MS)
    },
    60_000,
  )
})
