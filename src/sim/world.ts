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
 * Problems with a level definition, as human-readable strings. Empty when the level is sound. Plant,
 * bonus and insect names are checked against `defs`.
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
      if (ch !== '.' && ch !== '#' && ch !== '~') problems.push(`terrain row ${y} has unknown cell "${ch}"`)
    }
  })
  // Nothing below can be judged on a malformed grid.
  if (problems.length > 0) return problems

  const onField = (x: number, y: number) => isCount(x) && isCount(y) && x < cols && y < rows
  const isSoil = (x: number, y: number) => terrain[y]![x] === '.'

  const apple = level.apple
  const appleOk = onField(apple.x, apple.y)
  if (!appleOk) problems.push(`the apple (${apple.x}, ${apple.y}) is outside the field`)
  else if (!isSoil(apple.x, apple.y)) problems.push(`the apple (${apple.x}, ${apple.y}) is not on soil`)

  if (level.entrances.length === 0) problems.push('there is no entrance')
  const seen = new Set<number>()
  level.entrances.forEach((e, i) => {
    const label = `entrance ${i + 1} (${e.x}, ${e.y})`
    if (!onField(e.x, e.y)) {
      problems.push(`${label} is outside the field`)
      return
    }
    if (!isSoil(e.x, e.y)) problems.push(`${label} is not on soil`)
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

  if (level.waves.length === 0) problems.push('there are no waves')
  level.waves.forEach((w, wi) => {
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

  if (appleOk && isSoil(apple.x, apple.y)) {
    const walkable = new Uint8Array(cols * rows)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) walkable[y * cols + x] = isSoil(x, y) ? 1 : 0
    }
    const flow = computeFlow(cols, rows, walkable, apple.y * cols + apple.x)
    level.entrances.forEach((e, i) => {
      if (onField(e.x, e.y) && isSoil(e.x, e.y) && flow[e.y * cols + e.x] === UNREACHABLE) {
        problems.push(`entrance ${i + 1} (${e.x}, ${e.y}) cannot reach the apple`)
      }
    })
  }
  return problems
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
      const ch = line[x]
      terrain[y * cols + x] =
        ch === '.' ? TERRAIN_WALK | TERRAIN_BUILD | TERRAIN_OPEN : ch === '~' ? TERRAIN_OPEN : 0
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
    pending: world.pending.map((p) => ({ ...p })),
    waveRemaining: world.waveRemaining.slice(),
    charges: { ...world.charges },
    jar: world.jar,
    bonusCooldown: world.bonusCooldown,
    events: world.events.map(cloneEvent),
    stats: { ...world.stats },
  }
}

function cloneEvent(event: SimEvent): SimEvent {
  if (event.type === 'attack') return { ...event, targets: event.targets.slice() }
  if (event.type === 'bonusUsed') return { ...event, cells: event.cells.slice() }
  return { ...event }
}

// --- hashWorld ---------------------------------------------------------------------------------------

const PHASES: readonly Phase[] = ['calm', 'wave', 'won', 'lost']
const PLANT_ORDER: readonly PlantId[] = ['bramblet', 'lancegrass', 'coilvine', 'gumweed']
const INSECT_ORDER: readonly InsectId[] = ['ant', 'rove', 'shield', 'aphid']
const BONUS_ORDER: readonly BonusId[] = ['spray', 'fire']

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
 * A 32-bit hash of all gameplay state of one level, the grid the insects walk on included. Left out:
 * the level itself (terrain, apple, entrances, seed), the defs, routes (they follow from flow), events, the
 * presentation-only insect fields (maxHp, inSpray, inFire) and stats apart from the counters that ids
 * are derived from. Two worlds on the same level that hash alike on every tick have played the same
 * game; this is how determinism is proven.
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
  // The four counters that the next plant, insect and zone id are derived from. The rest of stats is
  // bookkeeping and stays out.
  mixInt(world.stats.plantsPlaced)
  mixInt(world.stats.kills)
  mixInt(world.stats.leaks)
  mixInt(world.stats.bonusesUsed)
  for (const b of world.level.bonuses) mixInt(world.charges[b.id] ?? 0)
  for (const n of world.waveRemaining) mixInt(n)

  mixInt(world.plants.length)
  for (const p of world.plants) {
    mixInt(p.id)
    mixInt(PLANT_ORDER.indexOf(p.kind))
    mixInt(p.cell)
    mixInt(p.x)
    mixInt(p.y)
    mixInt(p.cooldown)
    mixInt(p.rooting)
    mixInt(p.rootingTotal)
    mixFloat(p.spentNow)
    mixFloat(p.spentBefore)
    mixInt(p.lastAttackTick)
    mixInt(p.lastArm)
    mixInt(p.bornTick)
  }

  mixInt(world.insects.length)
  for (const i of world.insects) {
    mixInt(i.id)
    mixInt(INSECT_ORDER.indexOf(i.kind))
    mixFloat(i.hp)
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
