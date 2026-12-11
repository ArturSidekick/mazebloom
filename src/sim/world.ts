/**
 * World construction, level validation, and the small helpers every other sim file shares
 * (grid recompute, lookups, events, snapshots).
 */
// The default of createWorld and validateLevel, and the only place the sim reaches into src/data.
import { DEFS } from '../data/defs.ts'
import { UNREACHABLE, computeFlow, tracePath, type Heading } from './grid.ts'
import { createRng } from './rng.ts'
import {
  TERRAIN_BUILD,
  TERRAIN_OPEN,
  TERRAIN_WALK,
  type BonusId,
  type Command,
  type Dare,
  type GameDefs,
  type InsectId,
  type LevelDef,
  type Phase,
  type Plant,
  type PlantId,
  type SimEvent,
  type World,
} from './types.ts'

/**
 * Heading for an entrance that does not name one: east on the left edge, west on the right edge, south
 * on the top edge, north on the bottom edge (tested in that order), east for an interior cell.
 */
export function defaultEntranceHeading(cols: number, rows: number, x: number, y: number): Heading {
  if (x === 0) return 1
  if (x === cols - 1) return 3
  if (y === 0) return 2
  if (y === rows - 1) return 0
  return 1
}

function isCount(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
}

function isAmount(n: unknown): n is number {
  return typeof n === 'number' && n >= 0 && n < Infinity
}

/**
 * What is wrong with the form of a Dare. Only the form: whether it can be earned is proven by play (the
 * balance gates), and what a campaign level may ask is validateCampaign's.
 */
function dareProblems(level: LevelDef, dare: Dare): string[] {
  const problems: string[] = []
  const limit = (name: string, value: number) => {
    if (!isCount(value)) problems.push(`the Dare's ${name} ${String(value)} is not a whole number >= 0`)
  }
  if (dare.kind === 'maxPlants' || dare.kind === 'minRushes') limit('count', dare.count)
  else if (dare.kind === 'maxDew') limit('amount', dare.amount)
  else if (dare.kind === 'maxBonuses') {
    limit('count', dare.count)
    // Its drops are counted under the bonus's place in the tray, so the tray must hold it.
    if (dare.bonus !== undefined && !level.bonuses.some((offered) => offered.id === dare.bonus)) {
      problems.push(`the Dare names the bonus "${String(dare.bonus)}", which the level does not offer`)
    }
  } else if (dare.kind !== 'neverSell') {
    problems.push(`the Dare has the unknown kind "${String((dare as { kind: unknown }).kind)}"`)
  }
  return problems
}

/**
 * Problems with a level definition, as human-readable strings. Empty when the level is sound. Plant,
 * bonus and insect names are checked against `defs`.
 *
 * It holds what createWorld and step cannot run without, and nothing else: authoring policy (tray
 * sizes, a Crisp threshold the apple can reach, a Dare on every level) is validateCampaign's, in src/data.
 */
export function validateLevel(level: LevelDef, defs: GameDefs = DEFS): string[] {
  const problems: string[] = []
  const { cols, rows, terrain } = level

  if (!isCount(cols) || !isCount(rows) || cols < 1 || rows < 1) {
    problems.push(`size ${cols} x ${rows} is not a positive whole number of cells`)
    return problems
  }
  // Distances are stored in a Uint16Array and UNREACHABLE is its largest value.
  if (cols * rows >= UNREACHABLE) problems.push(`${cols} x ${rows} is too large`)
  if (terrain.length !== rows) problems.push(`terrain has ${terrain.length} rows, expected ${rows}`)
  terrain.forEach((line, y) => {
    if (line.length !== cols) problems.push(`terrain row ${y} has ${line.length} cells, expected ${cols}`)
    for (const ch of line) {
      if (ch !== '.' && ch !== '#' && ch !== '~' && ch !== '=') {
        problems.push(`terrain row ${y} has unknown cell "${ch}"`)
      }
    }
  })
  // Nothing below can be judged on a malformed grid.
  if (problems.length > 0) return problems

  const onField = (x: number, y: number) => isCount(x) && isCount(y) && x < cols && y < rows
  // Soil and paving are the ground insects walk on; the apple and the burrows may stand on either.
  const isGround = (x: number, y: number) => terrain[y]![x] === '.' || terrain[y]![x] === '='

  const apple = level.apple
  const appleOk = onField(apple.x, apple.y)
  if (!appleOk) problems.push(`the apple (${apple.x}, ${apple.y}) is outside the field`)
  else if (!isGround(apple.x, apple.y)) {
    problems.push(`the apple (${apple.x}, ${apple.y}) is not on soil or paving`)
  }

  if (level.entrances.length === 0) problems.push('there is no entrance')
  const seen = new Set<number>()
  level.entrances.forEach((e, i) => {
    const label = `entrance ${i + 1} (${e.x}, ${e.y})`
    if (!onField(e.x, e.y)) {
      problems.push(`${label} is outside the field`)
      return
    }
    if (!isGround(e.x, e.y)) problems.push(`${label} is not on soil or paving`)
    if (appleOk && e.x === apple.x && e.y === apple.y) problems.push(`${label} is on the apple`)
    const cell = e.y * cols + e.x
    if (seen.has(cell)) problems.push(`${label} shares its cell with another entrance`)
    seen.add(cell)
    if (e.heading !== undefined && ![0, 1, 2, 3].includes(e.heading)) {
      problems.push(`${label} has heading ${String(e.heading)}, expected 0 to 3`)
    }
  })

  if (!isAmount(level.startDew)) problems.push(`startDew ${level.startDew} is not a number >= 0`)
  if (!isCount(level.appleBites) || level.appleBites < 1) {
    problems.push(`appleBites ${level.appleBites} is not a whole number >= 1`)
  }

  // Not held to appleBites: with more bites asked than the apple has, the star simply cannot be earned,
  // so a test level with a small apple need not restate it.
  if (!isCount(level.crispBites) || level.crispBites < 1) {
    problems.push(`crispBites ${String(level.crispBites)} is not a whole number >= 1`)
  }
  if (level.dare !== undefined) problems.push(...dareProblems(level, level.dare))

  level.plants.forEach((id, i) => {
    if (!Object.hasOwn(defs.plants, id)) problems.push(`unknown plant "${id}"`)
    if (level.plants.indexOf(id) !== i) problems.push(`plant "${id}" is offered twice`)
  })
  level.bonuses.forEach((b, i) => {
    if (!Object.hasOwn(defs.bonuses, b.id)) problems.push(`unknown bonus "${b.id}"`)
    if (level.bonuses.findIndex((o) => o.id === b.id) !== i) problems.push(`bonus "${b.id}" is offered twice`)
    if (!isCount(b.charges))
      problems.push(`bonus "${b.id}" has ${b.charges} charges, expected a whole number`)
  })

  // The cap is only ever compared with a plant's tier, but a level that states one must mean a tier.
  if (level.maxTier !== undefined && ![1, 2, 3].includes(level.maxTier)) {
    problems.push(`maxTier ${String(level.maxTier)} is not 1, 2 or 3`)
  }

  if (level.waves.length === 0) problems.push('there are no waves')
  level.waves.forEach((w, wi) => {
    // An insect appears with def.hp * hpScale: a scale of 0, below it or not a number spawns the dead.
    if (w.hpScale !== undefined && !(isAmount(w.hpScale) && w.hpScale > 0)) {
      problems.push(`wave ${wi + 1}: hpScale ${String(w.hpScale)} is not a number above 0`)
    }
    if (w.groups.length === 0) problems.push(`wave ${wi + 1} has no spawn groups`)
    w.groups.forEach((g, gi) => {
      const label = `wave ${wi + 1} group ${gi + 1}`
      if (!Object.hasOwn(defs.insects, g.insect)) problems.push(`${label}: unknown insect "${g.insect}"`)
      if (!isCount(g.count) || g.count < 1)
        problems.push(`${label}: count ${g.count} is not a whole number >= 1`)
      if (!isAmount(g.spacing)) problems.push(`${label}: spacing ${g.spacing} is not a number >= 0`)
      if (!isAmount(g.delay)) problems.push(`${label}: delay ${g.delay} is not a number >= 0`)
      if (!isCount(g.entrance) || g.entrance >= level.entrances.length) {
        problems.push(`${label}: there is no entrance ${g.entrance + 1}`)
      }
    })
  })

  if (appleOk && isGround(apple.x, apple.y)) {
    const walkable = new Uint8Array(cols * rows)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) walkable[y * cols + x] = isGround(x, y) ? 1 : 0
    }
    const flow = computeFlow(cols, rows, walkable, apple.y * cols + apple.x)
    level.entrances.forEach((e, i) => {
      if (onField(e.x, e.y) && isGround(e.x, e.y) && flow[e.y * cols + e.x] === UNREACHABLE) {
        problems.push(`entrance ${i + 1} (${e.x}, ${e.y}) cannot reach the apple`)
      }
    })
  }
  return problems
}

/**
 * The flags of one cell of LevelDef.terrain. Soil is walked, built on and seen over; water only seen
 * over; a rock nothing. Paving ('=') is ground nobody may plant on: walked and seen over, never built on.
 */
function terrainFlags(ch: string): number {
  if (ch === '.') return TERRAIN_WALK | TERRAIN_BUILD | TERRAIN_OPEN
  if (ch === '=') return TERRAIN_WALK | TERRAIN_OPEN
  if (ch === '~') return TERRAIN_OPEN
  return 0
}

/**
 * A fresh world in the 'calm' phase before wave 0, playing by `defs` (the shipping definitions unless
 * given). Throws if validateLevel finds problems.
 */
export function createWorld(level: LevelDef, seed = 1, defs: GameDefs = DEFS): World {
  const problems = validateLevel(level, defs)
  if (problems.length > 0) throw new Error(`level "${level.id}" is not sound: ${problems.join('; ')}`)

  const { cols, rows } = level
  const size = cols * rows
  const terrain = new Uint8Array(size)
  for (let y = 0; y < rows; y++) {
    const line = level.terrain[y]!
    for (let x = 0; x < cols; x++) {
      terrain[y * cols + x] = terrainFlags(line[x]!)
    }
  }
  const appleCell = level.apple.y * cols + level.apple.x
  terrain[appleCell] = terrain[appleCell]! & ~TERRAIN_BUILD
  const entranceCells = level.entrances.map((e) => e.y * cols + e.x)
  for (const cell of entranceCells) terrain[cell] = terrain[cell]! & ~TERRAIN_BUILD
  const entranceHeadings = level.entrances.map(
    (e) => e.heading ?? defaultEntranceHeading(cols, rows, e.x, e.y),
  )

  const walkable = new Uint8Array(size)
  for (let c = 0; c < size; c++) walkable[c] = terrain[c]! & TERRAIN_WALK ? 1 : 0

  const charges: Partial<Record<BonusId, number>> = {}
  for (const b of level.bonuses) charges[b.id] = b.charges

  const world: World = {
    level,
    defs,
    cols,
    rows,
    seed,
    rng: createRng(seed),
    tick: 0,
    phase: 'calm',
    dew: level.startDew,
    bites: level.appleBites,
    wave: 0,
    spawningDone: false,
    terrain,
    walkable,
    plantAt: new Int32Array(size).fill(-1),
    flow: new Uint16Array(size),
    appleCell,
    entranceCells,
    entranceHeadings,
    routes: [],
    gridVersion: 0,
    plants: [],
    insects: [],
    zones: [],
    shots: [],
    pending: [],
    waveRemaining: level.waves.map(() => 0),
    charges,
    jar: 0,
    bonusCooldown: 0,
    events: [],
    stats: {
      kills: 0,
      leaks: 0,
      dewEarned: 0,
      dewSpent: 0,
      plantsPlaced: 0,
      plantsSold: 0,
      bonusesUsed: 0,
      spawned: 0,
      shotsFired: 0,
      upgrades: 0,
      rushes: 0,
      wavesCleared: 0,
      plantsUprooted: 0,
      peakPlants: 0,
      peakAttackers: 0,
      dewCommitted: 0,
      // One entry per offered bonus and per offered plant, in tray order.
      bonusUses: level.bonuses.map(() => 0),
      // Every key of DamageSource, always.
      damageBySource: { plant: 0, spray: 0, fire: 0, burr: 0, strike: 0 },
      damageByPlant: level.plants.map(() => 0),
      healed: 0,
      hpLeaked: 0,
      shotsWasted: 0,
      peakInsects: 0,
    },
  }
  recomputeRoutes(world)
  return world
}

function recomputeRoutes(world: World): void {
  const { cols, rows } = world
  computeFlow(cols, rows, world.walkable, world.appleCell, world.flow)
  world.routes = world.entranceCells.map((cell, i) =>
    tracePath(world.flow, cols, rows, cell, world.entranceHeadings[i]!),
  )
}

/** Call after a plant appears or disappears: refreshes flow and routes and bumps gridVersion. */
export function gridChanged(world: World): void {
  recomputeRoutes(world)
  world.gridVersion += 1
}

export function isOver(world: World): boolean {
  return world.phase === 'won' || world.phase === 'lost'
}

/** True when (x, y) names a cell of the field. Fractions and NaN name no cell; -0 names cell 0. */
export function isCellOf(world: World, x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < world.cols && y < world.rows
}

/**
 * Index of the cell (x, y), which isCellOf must have accepted. The `+ 0` turns -0 into 0: -0 passes as
 * a whole number, and y * cols + x keeps the sign when both coordinates are -0.
 */
export function cellIndex(world: World, x: number, y: number): number {
  return y * world.cols + x + 0
}

export function emit(world: World, event: SimEvent): void {
  world.events.push(event)
}

/**
 * Emits 'rejected' for a refused command of this type. x and y are the command's own (-1 for a call),
 * except that -0 is written as 0: it names cell 0 and must not leak into events as a different number.
 */
export function reject(world: World, type: Command['type'], reason: string, x: number, y: number): void {
  world.events.push({ type: 'rejected', command: type, reason, x: x === 0 ? 0 : x, y: y === 0 ? 0 : y })
}

/** Index of the plant with this id in world.plants (kept in id order), or -1. */
export function plantIndex(world: World, id: number): number {
  const plants = world.plants
  let lo = 0
  let hi = plants.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const other = plants[mid]!.id
    if (other === id) return mid
    if (other < id) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

/** The plant with this id, or null. */
export function plantById(world: World, id: number): Plant | null {
  const i = plantIndex(world, id)
  return i < 0 ? null : world.plants[i]!
}

/** The plant on cell (x, y), or null. */
export function plantAtCell(world: World, x: number, y: number): Plant | null {
  if (!isCellOf(world, x, y)) return null
  const id = world.plantAt[cellIndex(world, x, y)]!
  return id < 0 ? null : plantById(world, id)
}

/**
 * A deep, independent copy that shares only the immutable level and defs. Stepping the copy and the
 * original with the same commands keeps them identical.
 */
export function cloneWorld(world: World): World {
  return {
    level: world.level,
    defs: world.defs,
    cols: world.cols,
    rows: world.rows,
    seed: world.seed,
    rng: { state: world.rng.state },
    tick: world.tick,
    phase: world.phase,
    dew: world.dew,
    bites: world.bites,
    wave: world.wave,
    spawningDone: world.spawningDone,
    terrain: world.terrain.slice(),
    walkable: world.walkable.slice(),
    plantAt: world.plantAt.slice(),
    flow: world.flow.slice(),
    appleCell: world.appleCell,
    entranceCells: world.entranceCells.slice(),
    entranceHeadings: world.entranceHeadings.slice(),
    routes: world.routes.map((r) => r.slice()),
    gridVersion: world.gridVersion,
    plants: world.plants.map((p) => ({ ...p })),
    insects: world.insects.map((i) => ({ ...i })),
    zones: world.zones.map((z) => ({ ...z, cells: z.cells.slice() })),
    shots: world.shots.map((s) => ({ ...s })),
    pending: world.pending.map((p) => ({ ...p })),
    waveRemaining: world.waveRemaining.slice(),
    charges: { ...world.charges },
    jar: world.jar,
    bonusCooldown: world.bonusCooldown,
    events: world.events.map(cloneEvent),
    // The per-tray arrays and the damage totals are copied too: a clone shares nothing it could change.
    stats: {
      ...world.stats,
      bonusUses: world.stats.bonusUses.slice(),
      damageBySource: { ...world.stats.damageBySource },
      damageByPlant: world.stats.damageByPlant.slice(),
    },
  }
}

function cloneEvent(event: SimEvent): SimEvent {
  if (event.type === 'attack' || event.type === 'burst') return { ...event, targets: event.targets.slice() }
  if (event.type === 'bonusUsed') {
    return { ...event, cells: event.cells.slice(), plants: event.plants.slice(), cured: event.cured.slice() }
  }
  if (event.type === 'stench') return { ...event, plants: event.plants.slice() }
  return { ...event }
}

// --- hashWorld ---------------------------------------------------------------------------------------

const PHASES: readonly Phase[] = ['calm', 'wave', 'won', 'lost']
// New kinds go at the end, so each older kind keeps the index it is hashed as. That keeps no hash: every
// field hashWorld adds (slice 1 added the shots, the burrs and their counters) moves every world's hash.
const PLANT_ORDER: readonly PlantId[] = [
  'bramblet',
  'lancegrass',
  'coilvine',
  'gumweed',
  'scatterpod',
  'hitchburr',
  'arrowleaf',
  'duskbloom',
]
const INSECT_ORDER: readonly InsectId[] = [
  'ant',
  'rove',
  'shield',
  'aphid',
  'leafcutter',
  'nurse',
  'stink',
  'rhino',
]
const BONUS_ORDER: readonly BonusId[] = ['spray', 'fire', 'can', 'tea', 'whistle']

const floatBits = new DataView(new ArrayBuffer(8))
let acc = 0

/** FNV-1a over the four bytes of a 32-bit value. */
function mixInt(n: number): void {
  let h = acc
  h = Math.imul(h ^ (n & 0xff), 0x01000193)
  h = Math.imul(h ^ ((n >>> 8) & 0xff), 0x01000193)
  h = Math.imul(h ^ ((n >>> 16) & 0xff), 0x01000193)
  h = Math.imul(h ^ (n >>> 24), 0x01000193)
  acc = h
}

/** Mixes the exact bits of a double, so the smallest drift between two runs changes the hash. */
function mixFloat(n: number): void {
  floatBits.setFloat64(0, n, true)
  mixInt(floatBits.getUint32(0, true))
  mixInt(floatBits.getUint32(4, true))
}

/**
 * A 32-bit hash of all gameplay state of one level, the grid the insects walk on included: the shots in
 * the air, every burr an insect carries, every plant's wilt and haste, and every insect's dash and snip
 * count too. Left out: the level itself (terrain, apple, entrances, seed), the defs, routes (they follow
 * from flow), events, the insect fields nothing reads across a tick (inSpray, inFire, healedBy, and
 * deathBy, which is null between ticks on every insect but the dead of a lost world), the drawing totals
 * (burrTotal, wiltTotal, hasteTotal), and the three money and sale tallies of stats (dewEarned, dewSpent,
 * plantsSold). The sight memo of shots.ts is not world state at all. Two worlds on the same level that
 * hash alike on every tick have played the same game, earn the same stars and report the same tuning
 * totals; this is how determinism is proven.
 */
export function hashWorld(world: World): number {
  acc = 0x811c9dc5
  mixInt(world.tick)
  mixInt(PHASES.indexOf(world.phase))
  mixFloat(world.dew)
  mixInt(world.bites)
  mixInt(world.wave)
  mixInt(world.spawningDone ? 1 : 0)
  mixInt(world.jar)
  mixInt(world.bonusCooldown)
  mixInt(world.rng.state)
  mixInt(world.gridVersion)
  const stats = world.stats
  // The counters the next plant, insect and zone id are derived from, and the two tallies of how
  // insects left the field.
  mixInt(stats.plantsPlaced)
  mixInt(stats.kills)
  mixInt(stats.leaks)
  mixInt(stats.bonusesUsed)
  mixInt(stats.spawned)
  mixInt(stats.shotsFired)
  mixInt(stats.upgrades)
  // What the stars and a score read, so that two runs with one hash earn the same stars.
  mixInt(stats.rushes)
  mixInt(stats.wavesCleared)
  mixInt(stats.plantsUprooted)
  mixInt(stats.peakPlants)
  mixInt(stats.peakAttackers)
  mixFloat(stats.dewCommitted)
  for (const n of stats.bonusUses) mixInt(n)
  // The tuning totals. They are sums of real numbers made in the fixed order of the tick, so they are
  // as reproducible as hp itself. Each source is read by name: the order of an object's keys is no
  // part of the hash.
  mixFloat(stats.damageBySource.plant)
  mixFloat(stats.damageBySource.spray)
  mixFloat(stats.damageBySource.fire)
  mixFloat(stats.damageBySource.burr)
  mixFloat(stats.damageBySource.strike)
  for (const n of stats.damageByPlant) mixFloat(n)
  mixFloat(stats.healed)
  mixFloat(stats.hpLeaked)
  mixInt(stats.shotsWasted)
  mixInt(stats.peakInsects)
  for (const b of world.level.bonuses) mixInt(world.charges[b.id] ?? 0)
  for (const n of world.waveRemaining) mixInt(n)

  mixInt(world.plants.length)
  for (const p of world.plants) {
    mixInt(p.id)
    mixInt(PLANT_ORDER.indexOf(p.kind))
    mixInt(p.tier)
    mixInt(p.cell)
    mixInt(p.x)
    mixInt(p.y)
    // A float: a haste whose rate is not whole leaves a fraction in it, which mixInt would cut off.
    mixFloat(p.cooldown)
    mixInt(p.rooting)
    mixInt(p.rootingTotal)
    mixInt(p.wilt)
    mixInt(p.haste)
    mixFloat(p.hasteRate)
    mixFloat(p.spentNow)
    mixFloat(p.spentBefore)
    mixInt(PLANT_ORDER.indexOf(p.kindBefore))
    mixInt(p.tierBefore)
    mixInt(p.lastAttackTick)
    mixInt(p.lastArm)
    mixInt(p.bornTick)
  }

  mixInt(world.insects.length)
  for (const i of world.insects) {
    mixInt(i.id)
    mixInt(INSECT_ORDER.indexOf(i.kind))
    mixFloat(i.hp)
    // With a wave's hpScale the maximum no longer follows from the kind, and the ring's order reads it.
    mixFloat(i.maxHp)
    mixFloat(i.x)
    mixFloat(i.y)
    mixInt(i.from)
    mixInt(i.to)
    mixFloat(i.progress)
    mixInt(i.heading)
    mixInt(i.cell)
    mixFloat(i.slow)
    mixInt(i.ablaze)
    mixInt(i.wave)
    mixInt(i.entrance)
    mixFloat(i.lane)
    mixFloat(i.walked)
    // Its burr: what it costs a cell, its hops, the wear left (-1 = for ever) and whose it is.
    mixFloat(i.burr)
    mixInt(i.burrHops)
    mixFloat(i.burrLeft)
    mixInt(i.burrKind === null ? -1 : PLANT_ORDER.indexOf(i.burrKind))
    // The dash test reads dashing at the next cell centre; a snipper's count runs across many ticks.
    mixInt(i.dashing ? 1 : 0)
    mixInt(i.snipWait)
  }

  mixInt(world.shots.length)
  for (const s of world.shots) {
    mixInt(s.id)
    mixInt(s.plant)
    mixInt(PLANT_ORDER.indexOf(s.kind))
    mixInt(s.tier)
    mixFloat(s.x0)
    mixFloat(s.y0)
    mixFloat(s.x)
    mixFloat(s.y)
    mixInt(s.launchTick)
    mixInt(s.landTick)
    mixFloat(s.damage)
    mixFloat(s.splash)
    mixInt(s.maxTargets)
    mixFloat(s.limp)
  }

  mixInt(world.zones.length)
  for (const z of world.zones) {
    mixInt(z.id)
    mixInt(BONUS_ORDER.indexOf(z.bonus))
    mixFloat(z.x)
    mixFloat(z.y)
    mixFloat(z.radius)
    mixInt(z.ttl)
    mixInt(z.duration)
    mixInt(z.cells.length)
    for (const c of z.cells) mixInt(c)
  }

  mixInt(world.pending.length)
  for (const p of world.pending) {
    mixInt(p.tick)
    mixInt(INSECT_ORDER.indexOf(p.insect))
    mixInt(p.entrance)
    mixInt(p.wave)
  }

  // The grid follows from the level and the plants in any world that only step() has changed. It is
  // hashed all the same, so that a check* that forgot to put a cell back cannot go unseen.
  const size = world.cols * world.rows
  for (let c = 0; c < size; c++) {
    mixInt(world.walkable[c]!)
    mixInt(world.plantAt[c]!)
    mixInt(world.flow[c]!)
  }
  return acc >>> 0
}
