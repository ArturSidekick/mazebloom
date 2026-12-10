/**
 * The simulation contract: content definitions, world state, commands and events.
 *
 * Rules of the road
 * - The sim is deterministic: same level + seed + commands on the same ticks = same result, on any machine.
 * - The sim is headless: nothing in src/sim, src/data or src/bot may touch the DOM, Node or the clock.
 * - Presentation (render, audio, UI) READS the world and LISTENS to events. It never mutates the world;
 *   the only way to change it is a Command passed to step().
 * - Data files use human units (seconds, cells, cells per second). The sim converts to ticks.
 *
 * Coordinates: cell (x, y) covers [x, x+1) x [y, y+1); its centre is (x + 0.5, y + 0.5). Cell index =
 * y * cols + x. Insect positions are the fractional grid coordinates of their centre.
 */
import type { Heading } from './grid.ts'
import type { Rng } from './rng.ts'

export type { Heading } from './grid.ts'

export interface Cell {
  x: number
  y: number
}

// ---------------------------------------------------------------------------------------------------
// Content definitions (plain data, see src/data)
// ---------------------------------------------------------------------------------------------------

export type PlantId = 'bramblet' | 'lancegrass' | 'coilvine' | 'gumweed'
export type InsectId = 'ant' | 'rove' | 'shield' | 'aphid'
export type BonusId = 'spray' | 'fire'

/**
 * How a plant fights. The shape of the attack IS the plant's identity, so each kind is a shape.
 * - none: a wall. Blocks, never attacks.
 * - line: four arms along the plant's row and column, each up to `range` cells long. An arm stops before
 *   the first cell that holds a plant or a rock (water does not stop it). When ready, the plant thrusts
 *   down the arm that currently holds the most insects (ties: N, E, S, W) and hits the `maxTargets`
 *   insects in that arm nearest the plant.
 * - ring: the 8 cells around the plant. When ready, hits `targets` insects there: toughest species first
 *   (highest base hp), then the one nearest the apple.
 * - slow: a constant aura. Insects whose centre is within `radius` cells of the plant's centre move at
 *   `factor` times their speed. Slows never stack; the strongest applies.
 */
export type PlantAttack =
  | { kind: 'none' }
  | { kind: 'line'; damage: number; range: number; interval: number; maxTargets: number }
  | { kind: 'ring'; damage: number; interval: number; targets: number }
  | { kind: 'slow'; radius: number; factor: number }

export interface PlantDef {
  id: PlantId
  name: string
  /** One or two words for the tray: "Wall", "Piercer"... */
  role: string
  /** One short sentence for tooltips and the selection panel. */
  blurb: string
  /** Dew to plant it on an empty cell. */
  cost: number
  /** True for the wall plant: it can be grown into any attacker for the price difference. */
  wall: boolean
  attack: PlantAttack
}

export interface InsectDef {
  id: InsectId
  name: string
  blurb: string
  hp: number
  /** Cells per second. */
  speed: number
  /** Dew paid when it dies. */
  bounty: number
  /** Bites it takes out of the apple if it arrives. */
  bites: number
  /** Subtracted from every plant hit (minimum damage 1). Spray and fire ignore it. */
  armour: number
  /** Body length in cells; drawing only. */
  size: number
}

/**
 * - cloud: a circle of `radius` cells centred on the drop cell's centre, ignoring walls. Every insect
 *   whose centre is inside takes `dps` per second for `duration` seconds. Ignores armour.
 * - burn: sets fire to the `cells` walkable cells nearest the drop cell by walking distance (breadth
 *   first from the drop cell, neighbours in N, E, S, W order, the drop cell first). Insects in a burning
 *   cell take `dps`; after leaving they stay ablaze for `ablazeDuration` seconds at `ablazeDps`.
 *   Ignores armour. Never harms plants.
 */
export type BonusEffect =
  | { kind: 'cloud'; radius: number; duration: number; dps: number }
  | {
      kind: 'burn'
      cells: number
      duration: number
      dps: number
      ablazeDuration: number
      ablazeDps: number
    }

export interface BonusDef {
  id: BonusId
  name: string
  blurb: string
  effect: BonusEffect
}

export interface SpawnGroup {
  insect: InsectId
  count: number
  /** Seconds between insects of this group. */
  spacing: number
  /** Seconds after the wave starts before the group's first insect appears. */
  delay: number
  /** Index into LevelDef.entrances. */
  entrance: number
}

export interface WaveDef {
  groups: SpawnGroup[]
}

export interface EntranceDef extends Cell {
  /** Heading an insect has when it appears. Defaults to "into the field" (see defaultEntranceHeading). */
  heading?: Heading
}

export interface LevelDef {
  id: string
  name: string
  /** One line shown on the level card. */
  blurb: string
  cols: number
  rows: number
  /**
   * One string per row, one character per cell:
   *   '.' soil  - walkable, buildable
   *   '#' rock  - neither; stops line attacks
   *   '~' water - neither; line attacks pass over it
   * Entrances and the apple sit on soil cells and are never buildable.
   */
  terrain: string[]
  entrances: EntranceDef[]
  apple: Cell
  startDew: number
  /** Bites the apple can take before the level is lost. */
  appleBites: number
  /** Plants offered in the tray, in tray order. */
  plants: PlantId[]
  /** Bonus kinds offered and how many charges of each the level starts with (also the cap). */
  bonuses: { id: BonusId; charges: number }[]
  /** Whether the next wave may be called while the current one is still being fought. */
  allowRush: boolean
  waves: WaveDef[]
}

/**
 * The rule numbers every level shares. They are balance, not engine: the shipping values live in
 * src/data/rules.ts, and the sim reads them from world.defs.rules.
 */
export interface RulesDef {
  /**
   * Share of earlier spending returned when a plant is sold (rounded down). Spending in the current calm
   * is returned in full.
   */
  sellRefund: number
  /** Dew for clearing wave n (1-based): waveClearBase + waveClearPerWave * n. */
  waveClearBase: number
  waveClearPerWave: number
  /** Dew paid at once for calling the next wave while the current one is still being fought. */
  rushBonus: number
  /** Seconds a plant placed or grown during a wave needs before it attacks or slows. It blocks at once. */
  rootingSeconds: number
  /**
   * The "roots hold" rule: while insects are on the field or due, a new plant may not lengthen the way
   * of any of them by more than this many steps. 0 = no re-routing at all mid-wave.
   */
  midWaveDetourCap: number
  /** The jar: each cleared wave adds jarPerWave; at jarFull it becomes one bonus charge. */
  jarFull: number
  jarPerWave: number
  /** Seconds after dropping a bonus before another may be dropped. */
  bonusCooldownSeconds: number
}

/**
 * Everything a world needs to know besides its level: the content and the shared rules. The shipping set
 * is DEFS in src/data/defs.ts; tests and harnesses may pass their own to createWorld.
 */
export interface GameDefs {
  plants: Record<PlantId, PlantDef>
  insects: Record<InsectId, InsectDef>
  bonuses: Record<BonusId, BonusDef>
  rules: RulesDef
}

// ---------------------------------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------------------------------

/** Terrain bit flags stored per cell in World.terrain. */
export const TERRAIN_WALK = 1
export const TERRAIN_BUILD = 2
/** Line attacks may pass over the cell. */
export const TERRAIN_OPEN = 4

/**
 * calm: no insects on the field. The player builds, sells and reads the next wave. Untimed.
 * wave: insects are spawning or alive. Building is restricted (see PlaceReason), selling is off.
 * won / lost: terminal.
 */
export type Phase = 'calm' | 'wave' | 'won' | 'lost'

export interface Plant {
  /** Unique within a world, never reused. */
  id: number
  kind: PlantId
  cell: number
  x: number
  y: number
  /** Ticks until it may attack again; 0 = ready. */
  cooldown: number
  /** Ticks of rooting left. While above 0 the plant blocks but does not attack or slow. */
  rooting: number
  /** Total ticks of rooting it started with (0 if it never rooted); for drawing a timer. */
  rootingTotal: number
  /** Dew spent on this plant during the current calm: refunded in full if sold before the next call. */
  spentNow: number
  /** Dew spent on it earlier: refunded at rules.sellRefund. */
  spentBefore: number
  /** World tick of its last attack (-1 if never) and, for line attackers, the arm it used. */
  lastAttackTick: number
  lastArm: Heading | -1
  /** World tick it was planted or last grown; for the placement pop. */
  bornTick: number
}

export interface Insect {
  /** Unique within a world, never reused. */
  id: number
  kind: InsectId
  hp: number
  maxHp: number
  /** Centre, in grid coordinates. */
  x: number
  y: number
  /** It walks from the centre of `from` to the centre of `to`; `progress` runs 0..1 along that step. */
  from: number
  to: number
  progress: number
  heading: Heading
  /** The cell holding its centre: `from` while progress < 0.5, otherwise `to`. */
  cell: number
  /** Speed multiplier applied this tick (1 = not slowed). */
  slow: number
  /** Ticks of ablaze damage left after leaving a burning cell. */
  ablaze: number
  /** True if it took spray / fire damage this tick; for drawing. */
  inSpray: boolean
  inFire: boolean
  /** Index of the wave that spawned it, and of the entrance it came from. */
  wave: number
  entrance: number
  /** Cosmetic sideways offset in [-1, 1], fixed at spawn. Game logic never reads it. */
  lane: number
  /** Total cells walked so far; drives the leg animation. */
  walked: number
}

/** An active bonus effect on the field. */
export interface Zone {
  id: number
  bonus: BonusId
  /** Centre of the drop cell, in grid coordinates. */
  x: number
  y: number
  /** Cloud radius in cells; 0 for burns. */
  radius: number
  /** Burning cells in the order the fire spread; empty for clouds. */
  cells: number[]
  /** Ticks left, and ticks it started with. */
  ttl: number
  duration: number
}

/** An insect that has been scheduled but has not appeared yet. */
export interface PendingSpawn {
  /** World tick on which it appears. */
  tick: number
  insect: InsectId
  entrance: number
  wave: number
}

export interface WorldStats {
  /** Insects killed, and insects that reached the apple. */
  kills: number
  leaks: number
  dewEarned: number
  dewSpent: number
  plantsPlaced: number
  plantsSold: number
  bonusesUsed: number
}

export interface World {
  level: LevelDef
  /**
   * The plant, insect and bonus definitions and the rule numbers this world plays by. Shared, never
   * copied: a clone points at the same object, and hashWorld leaves it out (like the level).
   */
  readonly defs: GameDefs
  cols: number
  rows: number
  seed: number
  rng: Rng
  /** Ticks simulated so far. */
  tick: number
  phase: Phase
  dew: number
  /** Bites the apple has left. */
  bites: number
  /**
   * In calm: index of the wave the next call will start. In wave: index of the latest wave started.
   * Equals level.waves.length only in the 'won' phase.
   */
  wave: number
  /** True once every group of the latest started wave has finished spawning. */
  spawningDone: boolean

  /** TERRAIN_* flags per cell. */
  terrain: Uint8Array
  /** 1 where an insect may walk right now (walkable terrain and no plant). */
  walkable: Uint8Array
  /** Plant id per cell, or -1. */
  plantAt: Int32Array
  /** Steps to the apple per cell (UNREACHABLE where there is no way). Recomputed on every grid change. */
  flow: Uint16Array
  appleCell: number
  entranceCells: number[]
  entranceHeadings: Heading[]
  /**
   * The exact route insects from each entrance will walk right now: cell indices, entrance first, apple
   * last. Recomputed on every grid change. routes[i].length - 1 is the step count.
   */
  routes: number[][]
  /** Bumped every time the grid (and so flow and routes) changes; lets the UI cache previews. */
  gridVersion: number

  plants: Plant[]
  insects: Insect[]
  zones: Zone[]
  /** Spawns still to come, soonest first. */
  pending: PendingSpawn[]
  /**
   * Per wave index: insects of that wave not yet spawned plus those alive. Entries exist for every wave
   * of the level (0 for waves not started or already cleared). A started wave is cleared when its entry
   * returns to 0.
   */
  waveRemaining: number[]

  /** Charges left per bonus kind offered by the level (absent kinds are not offered). */
  charges: Partial<Record<BonusId, number>>
  /** Jar fill, 0..rules.jarFull. A full jar becomes one charge as soon as a slot has room. */
  jar: number
  /** Ticks until another bonus may be dropped. */
  bonusCooldown: number

  /**
   * Everything that happened, in order, since the caller last emptied this array. The caller (game
   * loop, bot, test) reads it after step() and sets length = 0. The sim only appends.
   */
  events: SimEvent[]
  stats: WorldStats
}

// ---------------------------------------------------------------------------------------------------
// Commands (the only way to change the world)
// ---------------------------------------------------------------------------------------------------

export type Command =
  /** Plant `plant` on cell (x, y). */
  | { type: 'place'; plant: PlantId; x: number; y: number }
  /** Grow the wall on cell (x, y) into attacker `into` for the price difference. */
  | { type: 'grow'; x: number; y: number; into: PlantId }
  /** Sell the plant on cell (x, y). Calm only. */
  | { type: 'sell'; x: number; y: number }
  /** Drop a bonus on cell (x, y). */
  | { type: 'bonus'; bonus: BonusId; x: number; y: number }
  /** Start the next wave (from calm), or rush it (during a wave, if allowed). */
  | { type: 'call' }

/**
 * Why a placement is refused, most fundamental first:
 * - over:     the level is won or lost
 * - tray:     this level does not offer that plant
 * - bounds:   outside the field
 * - terrain:  rock, water, an entrance or the apple
 * - occupied: there is already a plant
 * - insect:   an insect occupies the cell or is stepping into it
 * - blocks:   it would cut every way from some entrance (or some insect) to the apple
 * - reroutes: mid-wave only: it would lengthen the way of an insect already walking or still to spawn
 * - dew:      not enough dew
 */
export type PlaceReason =
  'over' | 'tray' | 'bounds' | 'terrain' | 'occupied' | 'insect' | 'blocks' | 'reroutes' | 'dew'

export interface PlaceCheck {
  ok: boolean
  /** null when ok. */
  reason: PlaceReason | null
  /**
   * The routes as they would be after the placement, one per entrance (same shape as World.routes), with
   * null for an entrance that would be cut off. null when the cell cannot hold a plant at all
   * (reasons over, tray, bounds, terrain, occupied, insect). Present for blocks, reroutes, dew and ok,
   * so the UI can always preview the new trail and its length.
   */
  routes: (number[] | null)[] | null
}

/** grow: 'notWall' = the cell does not hold a wall plant; 'notAttacker' = `into` is a wall or not in the tray. */
export type GrowReason = 'over' | 'bounds' | 'empty' | 'notWall' | 'notAttacker' | 'dew'

export interface GrowCheck {
  ok: boolean
  reason: GrowReason | null
  /** Dew it would cost (0 when not applicable). */
  cost: number
}

/** sell: 'wave' = insects are on the field or still to spawn; nothing may be sold. */
export type SellReason = 'over' | 'bounds' | 'empty' | 'wave'

export interface SellCheck {
  ok: boolean
  reason: SellReason | null
  /** Dew it would return (also filled in when the reason is 'wave', so the UI can show it). */
  refund: number
}

/**
 * bonus: 'calm' = no wave is under way (bonuses are for bugs); 'cooldown' = the shared cooldown is still
 * running; 'target' = no walkable cell to burn.
 */
export type BonusReason = 'over' | 'tray' | 'bounds' | 'calm' | 'charges' | 'cooldown' | 'target'

export interface BonusCheck {
  ok: boolean
  reason: BonusReason | null
  /** Centre of the effect in grid coordinates (the drop cell's centre). */
  x: number
  y: number
  /** Cloud radius in cells (0 for burns). */
  radius: number
  /** Cells that would burn, in spreading order (empty for clouds). */
  cells: number[]
}

/** call: 'fighting' = a wave is under way and rushing is not possible (not allowed, still spawning, or no wave left). */
export type CallReason = 'over' | 'fighting'

export interface CallCheck {
  ok: boolean
  reason: CallReason | null
  /** True when this call would start the next wave on top of the current one. */
  rush: boolean
  /** Dew paid immediately for calling (rules.rushBonus for a rush, otherwise 0). */
  bonus: number
}

// ---------------------------------------------------------------------------------------------------
// Events (what presentation hears)
// ---------------------------------------------------------------------------------------------------

export type DamageSource = 'plant' | 'spray' | 'fire'

export type SimEvent =
  | { type: 'placed'; plant: number; kind: PlantId; cell: number; midWave: boolean }
  | { type: 'grown'; plant: number; from: PlantId; into: PlantId; cell: number; midWave: boolean }
  | { type: 'sold'; kind: PlantId; cell: number; refund: number }
  /**
   * A plant attacked. `targets` are insect ids it hit. For line attacks `arm` is the direction and
   * `reach` the number of cells from the plant to the furthest insect hit.
   */
  | {
      type: 'attack'
      plant: number
      kind: PlantId
      cell: number
      arm: Heading | -1
      reach: number
      targets: number[]
    }
  /** A plant hit landed. `blocked` is the damage armour absorbed. (Spray and fire tick silently.) */
  | { type: 'hit'; insect: number; x: number; y: number; damage: number; blocked: number }
  | { type: 'spawned'; insect: number; kind: InsectId; entrance: number }
  | {
      type: 'died'
      insect: number
      kind: InsectId
      x: number
      y: number
      bounty: number
      source: DamageSource
    }
  | { type: 'bite'; insect: number; kind: InsectId; bites: number; bitesLeft: number }
  | { type: 'waveStarted'; wave: number; rush: boolean; bonus: number }
  /** The last insect of `wave` is gone. `bonus` dew was paid, `jar` was added to the jar. */
  | { type: 'waveCleared'; wave: number; bonus: number; jar: number }
  | { type: 'bonusUsed'; bonus: BonusId; zone: number; x: number; y: number; radius: number; cells: number[] }
  /** The jar filled and became one charge of `bonus`. */
  | { type: 'chargeGained'; bonus: BonusId }
  /** A command was refused. `reason` is one of the *Reason strings above. */
  | { type: 'rejected'; command: Command['type']; reason: string; x: number; y: number }
  | { type: 'won'; bitesLeft: number }
  | { type: 'lost'; wave: number }
