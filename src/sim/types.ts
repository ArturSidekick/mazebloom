/**
 * The simulation contract: content definitions, world state, commands and events.
 *
 * Rules of the road
 * - The sim is deterministic: same level + seed + defs + commands on the same ticks = same result, on any
 *   machine.
 * - The sim is headless: nothing in src/sim, src/data or src/bot may touch the DOM, Node or the clock.
 * - Presentation (render, audio, UI) READS the world and LISTENS to events. It never mutates the world;
 *   the only way to change it is a Command passed to step().
 * - Data files use human units (seconds, cells, cells per second). The sim converts to ticks.
 * - The sim never branches on an id. Every behaviour comes from the numbers and kinds in world.defs, so
 *   rule tests can run on fixture defs and shipping numbers can change freely.
 *
 * Coordinates: cell (x, y) covers [x, x+1) x [y, y+1); its centre is (x + 0.5, y + 0.5). Cell index =
 * y * cols + x. Insect positions are the fractional grid coordinates of their centre.
 *
 * NEW and CHANGED in a comment say what the full game added to the MVP or moved in it. The rules
 * themselves (tick order, geometry, tie-breaks, the interaction table) are the header comment of
 * index.ts. Where a comment here is short, that comment is the law.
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

/** CHANGED: four more plants. */
export type PlantId =
  'bramblet' | 'lancegrass' | 'coilvine' | 'gumweed' | 'scatterpod' | 'hitchburr' | 'arrowleaf' | 'duskbloom'
/** CHANGED: seven more insects (four in slice 2, two in slice 4, one in slice 5). */
export type InsectId = 'ant' | 'rove' | 'shield' | 'aphid' | 'leafcutter' | 'nurse' | 'stink' | 'rhino'
/** CHANGED: three more bonuses. */
export type BonusId = 'spray' | 'fire' | 'can' | 'tea' | 'whistle'

/**
 * NEW. How an attack picks among the insects it could hit. "Distance left" is the walking distance to
 * the apple, flow[to] + 1 - progress. Every order ends with "then the lower insect id".
 * - toughest: highest maximum hp (Insect.maxHp, not the hp it has left), then the smallest distance left.
 *   This is the order Coilvine has always used: without a wave hpScale, maxHp is the species' hp.
 * - weakest: lowest hp left, then the smallest distance left.
 */
export type InsectOrder = 'toughest' | 'weakest'

/**
 * NEW. How a strike picks its one target among the insects inside its radius.
 * - nearest: the insect whose centre is nearest the centre of the drop cell (squared distance); ties go
 *   by 'toughest' (highest maximum hp, then the smallest distance left, then the lower id). The player
 *   aims it.
 * It is not an InsectOrder on purpose: plants have no drop point to be near to.
 */
export type StrikeOrder = InsectOrder | 'nearest'

/**
 * NEW. A shot may also aim at a CELL rather than an insect:
 * - fullest: the covered cell holding the most live insects; ties go to the cell that holds the insect
 *   with the smallest distance left, then to the lower cell index. The shot lands on the cell's centre.
 */
export type ShotOrder = InsectOrder | 'fullest'

/**
 * How a plant fights. The shape of the attack IS the plant's identity, so each kind is a shape.
 * CHANGED in the MVP kinds: paving lets a line's arm through, as water does; the ring's order reads
 * Insect.maxHp where it read the species' hp (the same order on every wave without an hpScale).
 * CHANGED: 'shot' and 'burr' are new kinds.
 * - none: a wall. Blocks, never attacks.
 * - line: four arms along the plant's row and column, each up to `range` cells long. An arm stops before
 *   the first cell that holds a plant or a rock (water and paving do not stop it). When ready, the plant
 *   thrusts down the arm that currently holds the most insects (ties: N, E, S, W) and hits the
 *   `maxTargets` insects in that arm nearest the plant.
 * - ring: the 8 cells around the plant. When ready, hits `targets` insects there: toughest first (the
 *   highest maximum hp, Insect.maxHp), then the one nearest the apple.
 * - slow: a constant aura. Insects whose centre is within `radius` cells of the plant's centre move at
 *   `factor` times their speed. Slows never stack; the strongest applies.
 * - shot (NEW): a band. A cell is covered when the distance d between its centre and the plant's centre
 *   satisfies minRange <= d <= maxRange and, if `wallsBlock`, no plant or rock stands on the straight
 *   line between the two cells (index.ts, "Line of sight"). With minRange 0 the plant's own cell is
 *   covered too (only a flyer can ever be there). When ready and some covered cell holds an insect, the
 *   plant picks by `target` and shoots.
 *     splash: radius in cells around the impact point; every insect whose centre is inside is hit.
 *             Absent or 0 = only the targeted insect is hit. Required (> 0) with target 'fullest' and
 *             with a travel time.
 *     maxTargets: optional, only with a splash. A burst hits at most this many insects: the aimed
 *             insect if the shot has one, then those nearest the impact point (squared centre distance,
 *             then the lower id). Absent = everyone inside.
 *             It keeps what one pod can do from growing with how tightly a slow packs the crowd.
 *     travel: seconds the shot is in the air. The impact point is fixed at launch (it does not home).
 *             Absent or 0 = it lands on the tick it is fired.
 *     limp:   damage multiplier against limping insects (hp below rules.limpShare of their maximum).
 *             Absent = 1.
 * - burr (NEW): when ready, sticks one burr each on up to `targets` insects that carry none, chosen by
 *   `target` among the insects standing in a cell whose centre is within `range` cells of the plant's
 *   centre, the plant's own cell included (walls do not block). A burred insect loses `perCell` hp for
 *   every cell of distance it travels, ignoring armour. `hops` is how many times the burr may jump to a
 *   neighbour when its host dies. (`targets: 1` = one burr per interval; a large number = every unburred
 *   insect in reach.)
 *     cells:  optional. The burr wears off after its host has travelled this many cells, so one burr
 *             deals at most perCell * cells, and an insect whose burr has worn off can be burred again.
 *             Absent = it never wears off (raw trail length pays without limit). The shipping data
 *             sets it (owner's decision: "raw trail length pays, up to a limit"); the field stays
 *             optional so that fixture defs can exercise both.
 */
export type PlantAttack =
  | { kind: 'none' }
  | { kind: 'line'; damage: number; range: number; interval: number; maxTargets: number }
  | { kind: 'ring'; damage: number; interval: number; targets: number }
  | { kind: 'slow'; radius: number; factor: number }
  | {
      kind: 'shot'
      minRange: number
      maxRange: number
      damage: number
      interval: number
      target: ShotOrder
      wallsBlock: boolean
      splash?: number
      maxTargets?: number
      travel?: number
      limp?: number
    }
  | {
      kind: 'burr'
      range: number
      interval: number
      perCell: number
      targets: number
      target: InsectOrder
      hops: number
      cells?: number
    }

/**
 * NEW. One tier of a plant. A perk is simply different attack numbers.
 */
export interface PlantTier {
  /**
   * Dew to reach this tier: for the first tier the price of planting it on an empty cell, for a later
   * tier the price of the upgrade from the tier below.
   */
  cost: number
  attack: PlantAttack
  /** One short line saying what this tier adds ("Reaches 6 cells"), for the upgrade button. '' for tier 1. */
  note: string
}

/**
 * CHANGED: `cost` and `attack` moved into `tiers`. validateDefs refuses an attacker whose first tier
 * does not cost MORE than the wall's, so a grow costs at least 1 dew and can always be undone (an equal
 * price would leave spentNow at 0, and the undo keys on spentNow > 0).
 */
export interface PlantDef {
  id: PlantId
  name: string
  /** One or two words for the tray: "Wall", "Piercer"... */
  role: string
  /** One short sentence for tooltips and the selection panel. */
  blurb: string
  /**
   * True for the wall plant: it can be grown into the first tier of any attacker for the price
   * difference of the two first tiers. CHANGED: said in tiers; a wall has exactly one, of kind 'none'.
   */
  wall: boolean
  /**
   * NEW. One to three tiers, lowest first. tiers[0] is the plant as planted; Plant.tier is 1-based, so a
   * plant of tier t fights with tiers[t - 1].attack. Every tier of one plant has the same attack kind.
   */
  tiers: PlantTier[]
}

/**
 * NEW. What an insect can do besides walk and bite. Abilities are data: the sim has one mechanism per
 * kind and never asks which species it is looking at. An insect has at most one ability of each kind.
 * - unslowable: sap and mud do not slow it.
 * - snip: whenever it is ready and an attacker stands in one of the 4 cells next to the cell it is in
 *   (first of N, E, S, W), it wilts that plant for `duration` seconds (a plant already wilted has its
 *   wilt renewed) and is ready again once it has entered `every` more cells. Walls are never snipped.
 *   Because it counts cells and not seconds, the plants a snipper will cut are a function of its route:
 *   snipTargets (index.ts) previews them exactly.
 * - stench: when it is killed (not when it bites the apple) every attacker whose cell centre is within
 *   `radius` cells of its centre wilts for `duration` seconds.
 * - heal: it mends up to `maxTargets` other insects whose centre is within `radius` cells of its centre:
 *   the most hurt first (most hp missing, then the lower id). Each regains `perSecond` hp per second, up
 *   to its maximum. Healers never stack on one insect: they act strongest first, and an insect mended
 *   by one healer in a tick is left alone by the others (index.ts, step d).
 * - dash: standing at a cell centre with at least `minCells - 1` steps of its way dead ahead (a straight
 *   of `minCells` cells counting the one it is on), it starts to dash: it moves at `speed` cells per
 *   second instead of its own until the first cell where it has to turn. The route never changes.
 */
export type InsectAbility =
  | { kind: 'unslowable' }
  | { kind: 'snip'; duration: number; every: number }
  | { kind: 'stench'; radius: number; duration: number }
  | { kind: 'heal'; radius: number; perSecond: number; maxTargets: number }
  | { kind: 'dash'; minCells: number; speed: number }

export interface InsectDef {
  id: InsectId
  name: string
  blurb: string
  /** Its hp as authored. CHANGED: an insect on the field has Insect.maxHp = hp * its wave's hpScale. */
  hp: number
  /** Cells per second. */
  speed: number
  /** Dew paid when it dies. */
  bounty: number
  /** Bites it takes out of the apple if it arrives. */
  bites: number
  /**
   * Subtracted from every plant hit (minimum damage 1). Spray and fire ignore it. CHANGED: so does a
   * burr; a shot's limp multiplier is applied before it.
   * CHANGED: a strike ignores it too.
   */
  armour: number
  /** Body length in cells; drawing only. */
  size: number
  /** NEW. See InsectAbility. Empty for the plain species. */
  abilities: InsectAbility[]
  /**
   * NEW. A boss gets a health bar in the HUD, its own music and a hit-stop when it falls. The sim does
   * not treat it differently in any way.
   */
  boss: boolean
}

/**
 * CHANGED: 'mud', 'haste' and 'strike' are new kinds.
 * - cloud: a circle of `radius` cells centred on the drop cell's centre, ignoring walls. Every insect
 *   whose centre is inside takes `dps` per second for `duration` seconds. Ignores armour.
 * - burn: sets fire to the `cells` walkable cells nearest the drop cell by walking distance (breadth
 *   first from the drop cell, neighbours in N, E, S, W order, the drop cell first). Insects in a burning
 *   cell take `dps`; after leaving they stay ablaze for `ablazeDuration` seconds at `ablazeDps`.
 *   Ignores armour. Never harms plants.
 * - mud (NEW): the walkable cells of the `size` x `size` square centred on the drop cell (size is odd)
 *   turn to mud for `duration` seconds. Walking insects in a mud cell move at `factor` times their speed.
 *   Mud is a slow like sap: the strongest slow applies, they never stack.
 * - haste (NEW): dropped on a plant. It and every plant in the 8 cells around it attack `rate` times as
 *   fast for `duration` seconds: their cooldown runs down `rate` per tick. `rate` is any number above 1
 *   (1.5 is fine: the cooldown is only ever subtracted from). It also ENDS THE WILT of every plant it
 *   touches, a wilted slow plant included (that one is cured, not hasted). Does nothing for walls and
 *   for slow auras that are not wilted. Rooting is not wilt and is not ended.
 * - strike (NEW): one blow of `damage`, ignoring armour, on one insect whose centre is within `radius`
 *   cells of the drop cell's centre, picked by `target`. Lands at once. `damage` is a flat number (no
 *   share of the target's hp).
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
  | { kind: 'mud'; size: number; duration: number; factor: number }
  | { kind: 'haste'; duration: number; rate: number }
  | { kind: 'strike'; radius: number; damage: number; target: StrikeOrder }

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
  /**
   * NEW. Multiplies the hp of every insect of this wave: an insect appears with
   * hp = maxHp = InsectDef.hp * hpScale and keeps that maximum for life. Absent = 1.
   * Nothing else is scaled (bounty, bites, armour, speed). The balance harness uses it to play "every
   * insect at 1.1 x hp" without editing the defs. A campaign level never sets it (validateCampaign).
   */
  hpScale?: number
}

export interface EntranceDef extends Cell {
  /** Heading an insect has when it appears. Defaults to "into the field" (see defaultEntranceHeading). */
  heading?: Heading
}

/**
 * NEW. A rule or terrain that gets a "new arrival" card without being a plant, an insect or a bonus. The
 * shell words the card of each (the HUD shows only worded text). 'rush', 'paving', 'tier2' and 'tier3' are owed by any level that uses
 * them (index.ts, "Arrival cards"); 'stars' belongs to the shell (after the first win) and
 * may not be listed by a level.
 */
export type FeatureId = 'rush' | 'paving' | 'tier2' | 'tier3' | 'stars'

/**
 * NEW. Something the player can meet for the first time. Which cards a level owes is DERIVED from what
 * the level contains (its tray, its waves, its terrain and rules) less what the save has seen, so no
 * order of play can skip an introduction. LevelDef.arrivals only says which of them this level is the
 * intended first meeting for.
 */
export type Arrival =
  | { kind: 'plant'; id: PlantId }
  | { kind: 'insect'; id: InsectId }
  | { kind: 'bonus'; id: BonusId }
  | { kind: 'feature'; id: FeatureId }

/**
 * NEW. The Dare: the third star of a level. Each kind reads world.stats in the final world (see
 * evaluateStars in index.ts). What is done in a calm and undone in the same calm never counts: a plant
 * placed and sold, and also a grow or an upgrade taken back (the sale of such a plant is an Undo of
 * this calm's spending first, see SellCheck).
 * - maxPlants:  stats.peakPlants <= count: the most plants standing while a wave was being fought.
 *               With `attackersOnly` it reads stats.peakAttackers instead: walls are free, so the Dare
 *               asks for more maze and fewer guns (a wall grown into an attacker counts from then on).
 * - maxBonuses: at most `count` bonus drops; of kind `bonus` when given, otherwise of any kind.
 *               count 0 = "no bonus" / "no Fire".
 * - neverSell:  stats.plantsUprooted === 0. Neither kind of undo is an uprooting: not a plant sold in
 *               the calm it was planted, and not this calm's spending taken back from a plant that
 *               stood before (the plant stays).
 * - maxDew:     stats.dewCommitted <= amount. Dew spent and not undone in the same calm; refunds of
 *               later sales do not lower it.
 * - minRushes:  stats.rushes >= count: at least that many waves were called on top of the one before.
 *               Only on levels with allowRush; count is 1..waves.length - 1 (the top value is "rush
 *               every wave"). It is judged at the end, so one missed window does not break it while
 *               enough waves remain.
 * ("Never rush" is not a kind: the plain winning build never rushes, so the star would be free on
 * every level.)
 */
export type Dare =
  | { kind: 'maxPlants'; count: number; attackersOnly?: boolean }
  | { kind: 'maxBonuses'; count: number; bonus?: BonusId }
  | { kind: 'neverSell' }
  | { kind: 'maxDew'; amount: number }
  | { kind: 'minRushes'; count: number }

export interface LevelDef {
  id: string
  name: string
  /** One line shown on the level card. */
  blurb: string
  /** NEW. 1-based area this level belongs to (AreaDef.number). Campaign order is the order in LEVELS. */
  area: number
  cols: number
  rows: number
  /**
   * One string per row, one character per cell:
   *   '.' soil   - walkable, buildable
   *   '#' rock   - neither; stops line attacks
   *   '~' water  - neither; line attacks pass over it
   *   '=' paving - NEW. walkable, not buildable; line attacks pass over it
   * Entrances and the apple sit on soil or paving cells and are never buildable.
   * A rock blocks a shot's line of sight; water and paving do not.
   */
  terrain: string[]
  entrances: EntranceDef[]
  apple: Cell
  startDew: number
  /** Bites the apple can take before the level is lost. */
  appleBites: number
  /**
   * Plants offered in the tray, in tray order. CHANGED: tray order is now also the index of
   * stats.damageByPlant. A campaign level offers at most 6 (validateCampaign); the sim itself sets no
   * limit, so a test level may offer every plant.
   */
  plants: PlantId[]
  /**
   * Bonus kinds offered and how many charges of each the level starts with (also the cap). CHANGED: the
   * order is now also the index of stats.bonusUses. A campaign level offers at most 3
   * (validateCampaign).
   */
  bonuses: { id: BonusId; charges: number }[]
  /**
   * NEW. The highest tier any plant may reach on this level: 1 (no upgrades), 2 or 3. Absent = no cap
   * (every plant may reach its own top tier). Every campaign level states it.
   */
  maxTier?: 1 | 2 | 3
  /** Whether the next wave may be called while the current one is still being fought. */
  allowRush: boolean
  waves: WaveDef[]
  /**
   * NEW. What this level is the intended first meeting for: their cards come first, in this order, and
   * the level select draws their icons on the level's card. Absent = nothing. The sim never reads it.
   * It does NOT decide which cards are shown (that is derived from the level's contents, see Arrival),
   * and it does NOT decide what wears a "new" mark (that is read from the save: a thing is new while
   * its key was unseen when the attempt started).
   */
  arrivals?: Arrival[]
  /**
   * NEW. The Crisp star: win with at least this many bites left (17 of 20 unless the level says
   * otherwise). A whole number >= 1. The sim does not hold it to appleBites: on a level whose apple has
   * fewer bites the star simply cannot be earned, so a test level with a small apple need not state
   * it. A campaign level keeps it within 1..appleBites (validateCampaign).
   */
  crispBites: number
  /**
   * NEW. The Dare star. Absent = the level has no third star (a test level). Every campaign level has
   * one (validateCampaign).
   */
  dare?: Dare
}

/**
 * The rule numbers every level shares. They are balance, not engine: the shipping values live in
 * src/data/rules.ts, and the sim reads them from world.defs.rules.
 */
export interface RulesDef {
  /**
   * Share of earlier spending returned when a plant is sold (rounded down). Spending in the current calm
   * is returned in full. CHANGED: "spending" now includes upgrades (planting, growing and every tier
   * bought), and on a plant that has both sorts the first sell is an Undo that returns only this calm's
   * (SellCheck.undo).
   */
  sellRefund: number
  /** Dew for clearing wave n (1-based): waveClearBase + waveClearPerWave * n. */
  waveClearBase: number
  waveClearPerWave: number
  /** Dew paid at once for calling the next wave while the current one is still being fought. */
  rushBonus: number
  /**
   * Seconds a plant placed or grown during a wave needs before it attacks or slows. It blocks at once.
   * CHANGED: a plant upgraded during a wave roots for the same time.
   */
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
  /** NEW. An insect limps while its hp is below this share of its maximum (0.5 = under half). */
  limpShare: number
  /** NEW. How far, centre to centre, a burr can hop from a host that died. */
  burrHopRadius: number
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

// --- Campaign structure (NEW; the sim never reads these, the shell, the HUD and the bots do) ---------

/** NEW. One of the four areas. Stars are counted, never spent. */
export interface AreaDef {
  /** 1-based; LevelDef.area points here. */
  number: number
  name: string
  blurb: string
  /**
   * The area opens when BOTH hold: the stars earned over the whole campaign reach `starsToOpen`, and at
   * least `winsToOpen` levels of the area before it are won. Both are 0 for the first area. Stars alone
   * cannot open an area whose predecessor is unplayed.
   */
  starsToOpen: number
  winsToOpen: number
}

/**
 * NEW. The limits validateCampaign (src/data) holds every campaign level to. They are authoring policy,
 * not sim rules: createWorld accepts levels that break them (src/data/campaign.ts).
 */
export interface CampaignRules {
  /** Most plants and most bonus kinds a tray may offer. */
  trayPlants: number
  trayBonuses: number
  /** Most burrows a level may have (one trail style each). */
  entrances: number
  /**
   * The largest bed: the longer side may have at most `longSide` cells and the shorter at most
   * `shortSide`, so that cells stay at least 24 CSS pixels on a 360 x 640 phone with that level's tray
   * (the e2e layout test is the proof; these two numbers are the fast first check).
   */
  longSide: number
  shortSide: number
  /**
   * Most levels an area may hold (5). While the campaign is being built an area may hold fewer; the
   * release check (`npm run release:check`: validateRelease) asks for exactly this many in each.
   */
  areaLevels: number
  /** At most this many of an area's Dares may be abstentions (maxBonuses, neverSell). */
  abstentionsPerArea: number
}

// ---------------------------------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------------------------------

/**
 * Terrain bit flags stored per cell in World.terrain. CHANGED: paving is TERRAIN_WALK | TERRAIN_OPEN, a
 * combination no MVP cell had.
 */
export const TERRAIN_WALK = 1
export const TERRAIN_BUILD = 2
/** Line attacks may pass over the cell. CHANGED: so may line of sight (shots with wallsBlock). */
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
  /** NEW. 1-based tier; it fights with defs.plants[kind].tiers[tier - 1].attack. */
  tier: number
  cell: number
  x: number
  y: number
  /**
   * Ticks until it may attack again; 0 = ready. CHANGED: it runs down `hasteRate` per tick while
   * hasted, so it may hold a fraction while a haste whose rate is not whole runs (never below 0).
   */
  cooldown: number
  /**
   * Ticks of rooting left. While above 0 the plant blocks but does not attack or slow. CHANGED: set by
   * an upgrade made during a wave too (as by a placement or a grow), and cleared with the field when a
   * calm begins.
   */
  rooting: number
  /** Total ticks of rooting it started with (0 if it never rooted); for drawing a timer. */
  rootingTotal: number
  /**
   * NEW. Ticks of wilt left. While above 0 the plant blocks but does not attack or slow. Walls are
   * never wilted. A new wilt never adds: the longer of the two remains.
   */
  wilt: number
  /** NEW. Ticks of wilt it had when it was last wilted; for drawing a timer. */
  wiltTotal: number
  /** NEW. Ticks of haste left (Compost Tea), and the rate its cooldown runs down at meanwhile (1 = none). */
  haste: number
  hasteRate: number
  /** NEW. Ticks of haste it had when it was last hasted; for drawing a timer. */
  hasteTotal: number
  /**
   * Dew spent on this plant during the current calm: refunded in full if sold before the next call.
   * CHANGED: upgrades count (planting, growing, upgrading), and on a plant that also has earlier
   * spending the refund comes as an Undo that leaves the plant standing (SellCheck.undo).
   */
  spentNow: number
  /** Dew spent on it earlier: refunded at rules.sellRefund. */
  spentBefore: number
  /**
   * NEW. The kind and tier `spentBefore` paid for: what the plant was at the last call, moved along by
   * every grow or upgrade made during a wave (that spending goes straight to spentBefore). In calm,
   * selling a plant with spentNow > 0 and spentBefore > 0 returns it to exactly this (SellCheck.undo).
   * For a plant placed in this calm they equal kind and 1 and are not used.
   */
  kindBefore: PlantId
  tierBefore: number
  /** World tick of its last attack (-1 if never) and, for line attackers, the arm it used. */
  lastAttackTick: number
  lastArm: Heading | -1
  /** World tick it was planted or last grown; for the placement pop. CHANGED: an upgrade or an Undo sets it too. */
  bornTick: number
}

export interface Insect {
  /** Unique within a world, never reused. */
  id: number
  kind: InsectId
  hp: number
  /**
   * CHANGED in meaning: its own maximum, fixed when it appears: InsectDef.hp * its wave's hpScale (so
   * simply the species' hp on a wave without one). Every rule that speaks of an insect's maximum
   * ('toughest', and later limping, the heal cap and the boss bar) reads this number, never InsectDef.hp.
   */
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
  /**
   * Speed multiplier applied this tick (1 = not slowed). CHANGED: the strongest of sap and mud; always 1
   * on an unslowable insect.
   */
  slow: number
  /** Ticks of ablaze damage left after leaving a burning cell. */
  ablaze: number
  /** True if it took spray / fire damage this tick; for drawing. */
  inSpray: boolean
  inFire: boolean
  /**
   * NEW. Id of the healer that restored some of its hp this tick, or -1 for none; for drawing (the plus
   * marks, and the thread from that healer: each healer's threads are exactly the insects it mended, so
   * its cap is seen). Reset to -1 at the start of step d of every battle tick. Nothing reads it across a
   * tick and hashWorld leaves it out. The healer named may have died later in the same tick:
   * presentation draws the thread only while that healer is listed alive.
   */
  healedBy: number
  /** NEW. True while it dashes (see the dash ability). */
  dashing: boolean
  /** NEW. Hp it loses per cell travelled because of the burr it carries; 0 = no burr. */
  burr: number
  /** NEW. Times its burr may still hop when a host dies. */
  burrHops: number
  /**
   * NEW. Cells its burr still lasts before it wears off; -1 = it never wears off (the attack has no
   * `cells`). 0 when it carries no burr.
   */
  burrLeft: number
  /** NEW. Cells its burr lasted when it was stuck (-1 = for ever, 0 = no burr); for drawing it shrink. */
  burrTotal: number
  /**
   * NEW. Kind of the plant its burr came from, or null without a burr. Copied with the burr (and
   * carried along by a hop) so that burr damage is credited to that kind in stats.damageByPlant.
   */
  burrKind: PlantId | null
  /**
   * NEW. Cells a snipper must still enter before it may snip again; 0 = ready. 0 and unused for an
   * insect without the snip ability.
   */
  snipWait: number
  /**
   * NEW. What brought it to 0 hp, or null while it lives. It is removed in the deaths step of that tick;
   * the one exception is a tick ended by the losing bite (index.ts, step c), after which a lost world
   * may still list insects at hp <= 0. Presentation skips insects at hp <= 0.
   */
  deathBy: DamageSource | null
  /** Index of the wave that spawned it, and of the entrance it came from. */
  wave: number
  entrance: number
  /** Cosmetic sideways offset in [-1, 1], fixed at spawn. Game logic never reads it. */
  lane: number
  /** Total cells walked so far; drives the leg animation. */
  walked: number
}

/** An active bonus effect on the field. CHANGED: mud is a third kind; haste and strikes leave none. */
export interface Zone {
  id: number
  bonus: BonusId
  /** Centre of the drop cell, in grid coordinates. */
  x: number
  y: number
  /** Cloud radius in cells; 0 for burns. CHANGED: 0 for mud too. */
  radius: number
  /** Burning cells in the order the fire spread; empty for clouds. CHANGED: for mud, its cells row by row. */
  cells: number[]
  /** Ticks left, and ticks it started with. */
  ttl: number
  duration: number
}

/**
 * NEW. A shot in the air (a 'shot' attack with a travel time). Its numbers are fixed at launch, so an
 * upgrade, a wilt or a sale never changes a shot already flying.
 */
export interface Shot {
  /** Unique within a world, never reused (stats.shotsFired at launch). */
  id: number
  /** Id, kind and tier of the plant that fired it. */
  plant: number
  kind: PlantId
  tier: number
  /** Where it was fired from (the plant's centre) and where it lands, in grid coordinates. */
  x0: number
  y0: number
  x: number
  y: number
  /** World tick it was fired on and the one it lands on. */
  launchTick: number
  landTick: number
  damage: number
  splash: number
  /** NEW. The splash's target cap, or 0 when the attack has none. */
  maxTargets: number
  limp: number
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
  /**
   * CHANGED: upgrades count. Placements, grows and upgrades minus refunds (an Undo's refund included),
   * so dew === startDew + dewEarned - dewSpent always.
   */
  dewSpent: number
  plantsPlaced: number
  /**
   * Every sale that removed a plant, free undos included. CHANGED: a `sell` command no longer always
   * removes one. An Undo of this calm's spending on a plant that stays (SellCheck.undo) is not a sale
   * and is not counted.
   */
  plantsSold: number
  bonusesUsed: number
  /** NEW. Insects that ever appeared. The next insect's id. */
  spawned: number
  /** NEW. Shots ever fired with a travel time. The next shot's id. */
  shotsFired: number
  /** NEW. Upgrade commands carried out (an Undo does not lower it). */
  upgrades: number
  /** NEW. Waves called as a rush. */
  rushes: number
  /** NEW. Waves cleared so far ('waveCleared' events). */
  wavesCleared: number
  /**
   * NEW. Plants removed that had stood through a call: sales with spentBefore > 0 (and so, by the Undo
   * rule, with spentNow === 0). Neither kind of undo counts. The 'neverSell' Dare.
   */
  plantsUprooted: number
  /**
   * NEW. The most plants standing while a wave was being fought: raised to the number of plants at every
   * call and after every placement made during a wave. The 'maxPlants' Dare.
   */
  peakPlants: number
  /**
   * NEW. The same for attackers only (plants that are not walls): raised at every call and after every
   * placement of an attacker or grow made during a wave. The 'maxPlants' Dare with attackersOnly.
   */
  peakAttackers: number
  /**
   * NEW. Dew spent and not undone in the same calm: every plant's spentNow at each call, plus everything
   * spent during a wave. Never goes down. The 'maxDew' Dare.
   */
  dewCommitted: number
  /**
   * NEW. Drops per bonus kind, indexed like level.bonuses (tray order); one entry per offered kind
   * (bonusesUsed above is every drop, of any kind). A
   * flat array on purpose: cloneWorld copies it with slice(), hashWorld mixes it in order. The
   * 'maxBonuses' Dare.
   */
  bonusUses: number[]

  // --- NEW: what tuning needs. None of these is read by a rule; hashWorld covers them all. -----------

  /**
   * NEW. Hp taken from insects, by what took it. Only hp that was there counts: a hit for 28 on an
   * insect with 5 left adds 5. Every key of DamageSource is always present. cloneWorld copies the
   * object; hashWorld mixes the numbers in the order of the DamageSource union, each read by name.
   */
  damageBySource: Record<DamageSource, number>
  /**
   * NEW. The same hp, for the source 'plant', by the kind of plant that dealt it: indexed like
   * level.plants (tray order), one entry per offered plant. A flat array for the reasons given at
   * bonusUses.
   * A shot is credited to the kind that fired it, a burr (source 'burr') to Insect.burrKind.
   */
  damageByPlant: number[]
  /** NEW. Hp healers actually restored (after the cap at maxHp). */
  healed: number
  /** NEW. Hp the insects that bit the apple still had, summed. A finer measure of a leak than bites. */
  hpLeaked: number
  /**
   * NEW. Shots that hit nobody: a burst (instant or landed) with no insect in it, and a shot still in
   * the air when the field went calm.
   */
  shotsWasted: number
  /** NEW. The most live insects on the field at one time (taken at the end of step d of every battle tick). */
  peakInsects: number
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
  /**
   * NEW. Shots in the air, in the order they were fired. Emptied without an event when the field goes
   * calm (there is nothing left to hit; each counts in stats.shotsWasted); a shot that leaves this list
   * without a 'burst' is a dud, and the renderer lets it finish its arc as a puff.
   */
  shots: Shot[]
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

/** CHANGED: 'upgrade' is new, and 'sell' may leave the plant standing. */
export type Command =
  /** Plant `plant` on cell (x, y). CHANGED: at tier 1. */
  | { type: 'place'; plant: PlantId; x: number; y: number }
  /** Grow the wall on cell (x, y) into attacker `into` for the price difference. CHANGED: into its tier 1. */
  | { type: 'grow'; x: number; y: number; into: PlantId }
  /** NEW. Raise the plant on cell (x, y) by one tier. Any time; during a wave it roots like a grow. */
  | { type: 'upgrade'; x: number; y: number }
  /**
   * Sell the plant on cell (x, y). Calm only. CHANGED: on a plant that stood before this calm and has
   * been grown or upgraded in it, the command first takes that spending back and leaves the plant
   * standing (SellCheck.undo); sent again, it sells the plant.
   */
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
 * - terrain:  rock, water, paving (CHANGED), an entrance or the apple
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

/**
 * NEW. upgrade: 'top' = the plant has no higher tier (walls never do); 'cap' = it has one, but this
 * level's maxTier does not allow it.
 */
export type UpgradeReason = 'over' | 'bounds' | 'empty' | 'top' | 'cap' | 'dew'

/** NEW. */
export interface UpgradeCheck {
  ok: boolean
  reason: UpgradeReason | null
  /** Dew it would cost (0 for every reason but 'cap' and 'dew'). */
  cost: number
  /**
   * The tier it would reach: tier + 1 for ok, 'cap' and 'dew'; the current tier for 'top' (there is
   * none above it); 0 for 'over', 'bounds' and 'empty' (they are refused before a plant is looked at).
   */
  tier: number
}

/** sell: 'wave' = insects are on the field or still to spawn; nothing may be sold. */
export type SellReason = 'over' | 'bounds' | 'empty' | 'wave'

export interface SellCheck {
  ok: boolean
  reason: SellReason | null
  /**
   * Dew it would return (also filled in when the reason is 'wave', so the UI can show it; 0 for 'over',
   * 'bounds' and 'empty'). CHANGED: for an undo it is exactly this calm's spending on the plant
   * (spentNow), in full.
   */
  refund: number
  /**
   * NEW. True when the command would not remove the plant but return it to the kind and tier it had at
   * the last call: the plant has spending from this calm AND from before (spentNow > 0 and
   * spentBefore > 0). The button reads "Undo". It is not an uprooting, commits nothing and counts for
   * no Dare. False for a real sale and for the free undo of a plant placed in this calm (that one is
   * removed, with everything refunded, as before). False for every refusal: 'over', 'bounds', 'empty',
   * and 'wave' (mid-wave spending is never "this calm's").
   */
  undo: boolean
  /**
   * NEW. What an undo would leave standing (Plant.kindBefore, tierBefore); null when `undo` is false,
   * and so for every refusal.
   */
  becomes: { kind: PlantId; tier: number } | null
}

/**
 * CHANGED in meaning, not in members: in the MVP 'target' could only mean "no walkable cell to burn",
 * which no connected level can produce; the three new effects make it an everyday refusal.
 * bonus: 'calm' = no wave is under way (bonuses are for bugs); 'cooldown' = the shared cooldown is still
 * running; 'target' = nothing there for it to work on: no walkable cell to burn or to turn to mud; no
 * plant on the drop cell, or no plant there or around it that would gain: none that attacks on an
 * interval and none that is wilted (haste); no insect within the radius (strike).
 */
export type BonusReason = 'over' | 'tray' | 'bounds' | 'calm' | 'charges' | 'cooldown' | 'target'

/**
 * CHANGED: `plants`, `cured` and `insect` are new. The shape (radius, cells, plants, cured, insect) is
 * worked out after the reasons 'over', 'tray' and 'bounds' and before the others, so it is filled in
 * for 'calm', 'charges', 'cooldown' and 'target' as for ok. For 'over', 'tray' and 'bounds' it is empty:
 * radius 0, cells [], plants [], cured [], insect -1 (x and y are still the numbers asked about, plus
 * 0.5, as today).
 */
export interface BonusCheck {
  ok: boolean
  reason: BonusReason | null
  /** Centre of the effect in grid coordinates (the drop cell's centre). */
  x: number
  y: number
  /** Cloud radius in cells (0 for burns). CHANGED: also a strike's radius; 0 for mud and haste. */
  radius: number
  /**
   * CHANGED: more than burning cells now.
   * Cells it would affect: the cells that would burn, in spreading order; the cells that would turn to
   * mud, row by row; the cells of the plants a haste would help, the plant on the drop cell first when
   * it is one of them (the drop cell itself is not listed when its plant gains nothing: the drop point
   * is x, y). Empty for clouds and strikes.
   */
  cells: number[]
  /**
   * NEW. Ids of the plants a haste would help, in the order of `cells` (empty for the other kinds):
   * every plant on the drop cell or around it that attacks on an interval (hasted, and cured if it is
   * wilted), and every other attacker there that is wilted (a slow plant: cured only).
   */
  plants: number[]
  /**
   * NEW. Haste only: the ids among `plants` that are wilted right now and would be cured, so the ghost
   * can show the wilt lifting. Empty otherwise.
   */
  cured: number[]
  /**
   * NEW. Id of the insect a strike would hit right now, or -1 (always -1 for the other kinds). The
   * shell rings it while the bonus is aimed, so the player sees who the bird will take.
   */
  insect: number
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

/** NEW. The three stars of a finished or running level (see evaluateStars in index.ts). */
export interface Stars {
  win: boolean
  crisp: boolean
  dare: boolean
}

/**
 * NEW. Where the Dare stands right now, for the HUD (see dareStatus in index.ts).
 * - open:   still earnable
 * - broken: it can no longer be earned in this run
 * - earned: the level is won and the Dare held
 * `value` and `limit` are the stat the Dare reads and the number it is held against (plants 6 of 8,
 * drops 1 of 0, dew 310 of 400, rushes 3 of 5); for neverSell the limit is 0.
 */
export interface DareStatus {
  state: 'open' | 'broken' | 'earned'
  value: number
  limit: number
}

// ---------------------------------------------------------------------------------------------------
// Events (what presentation hears)
// ---------------------------------------------------------------------------------------------------

/** CHANGED: 'burr' is new. The order of the members is the order hashWorld mixes stats.damageBySource in. */
export type DamageSource = 'plant' | 'spray' | 'fire' | 'burr' | 'strike'

/** CHANGED: new events, and 'attack', 'hit', 'spawned' and 'bonusUsed' gained fields (each says which). */
export type SimEvent =
  | { type: 'placed'; plant: number; kind: PlantId; cell: number; midWave: boolean }
  | { type: 'grown'; plant: number; from: PlantId; into: PlantId; cell: number; midWave: boolean }
  /** NEW. A plant went up to `tier` for `cost` dew. */
  | {
      type: 'upgraded'
      plant: number
      kind: PlantId
      cell: number
      tier: number
      cost: number
      midWave: boolean
    }
  | { type: 'sold'; kind: PlantId; cell: number; refund: number }
  /**
   * NEW. This calm's spending on `plant` was taken back (a 'sell' command that was an undo): it was
   * `from` at tier `fromTier` and is `kind` at tier `tier` again; `refund` dew was returned. The plant
   * stays where it is.
   */
  | {
      type: 'reverted'
      plant: number
      cell: number
      from: PlantId
      fromTier: number
      kind: PlantId
      tier: number
      refund: number
    }
  /**
   * A plant attacked. `targets` are insect ids it hit. For line attacks `arm` is the direction and
   * `reach` the number of cells from the plant to the furthest insect hit.
   * CHANGED: `tier` is new: the tier the plant attacked at.
   * CHANGED: `x`, `y`, `shot` and `travel` are new.
   * - line: `arm` is the direction, `reach` the number of cells from the plant to the furthest insect
   *   hit, `targets` the insects hit. (x, y) is the plant's centre.
   * - ring: arm -1, reach 0, `targets` the insects hit. (x, y) is the plant's centre.
   * - shot: arm -1, reach 0. (x, y) is the impact point. With a travel time `shot` is the id of the
   *   Shot now in the air, `travel` its flight in ticks and `targets` is empty (nothing is hit yet);
   *   otherwise shot -1, travel 0 and `targets` are the insects hit: the aimed insect first (a shot
   *   aimed at a cell, 'fullest', has none), then nearest the impact point, then the lower id.
   * - burr: arm -1, reach 0, `targets` the insects burred, (x, y) the centre of the first of them.
   */
  | {
      type: 'attack'
      plant: number
      kind: PlantId
      tier: number
      cell: number
      arm: Heading | -1
      reach: number
      targets: number[]
      x: number
      y: number
      shot: number
      travel: number
    }
  /**
   * NEW. A shot with a splash went off at (x, y): on the tick it was fired (shot -1) or when it landed
   * (`shot` is its id; it is gone from World.shots). `targets` are the insects hit, in the order they
   * were hit (the aimed insect of an instant shot, then nearest the impact point; at most the splash's
   * maxTargets); each also gets a 'hit'.
   */
  | {
      type: 'burst'
      plant: number
      kind: PlantId
      shot: number
      x: number
      y: number
      radius: number
      targets: number[]
    }
  /**
   * A plant hit landed. `blocked` is the damage armour absorbed. (Spray and fire tick silently;
   * stats.damageBySource has their totals.) CHANGED: `plant` is new: the id of the plant that dealt it.
   * CHANGED: `limp` is new and true when the limp multiplier was applied. For a landed shot `plant` is
   * the plant that fired it. Burrs tick silently too.
   */
  | {
      type: 'hit'
      insect: number
      plant: number
      x: number
      y: number
      damage: number
      blocked: number
      limp: boolean
    }
  /** NEW. `insect` now carries a burr from `plant`. `cells` = how long it lasts, -1 = it never wears off. */
  | { type: 'burred'; insect: number; plant: number; perCell: number; hops: number; cells: number }
  /** NEW. The burr of `insect` wore off at (x, y) (only burrs whose attack has `cells`). */
  | { type: 'burrDropped'; insect: number; x: number; y: number }
  /** NEW. The burr of dead insect `from` (at x0, y0) jumped to `to` (at x1, y1); `hops` are left. */
  | {
      type: 'burrHopped'
      from: number
      to: number
      x0: number
      y0: number
      x1: number
      y1: number
      perCell: number
      hops: number
    }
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
  /** NEW. `plant` wilted for `ticks` (snipped by `insect`, or caught in the stench of dead `insect`). */
  | { type: 'wilted'; plant: number; cell: number; ticks: number; cause: 'snip' | 'stench'; insect: number }
  /** NEW. A dying insect let off its stench at (x, y). `plants` are the ones it wilted (may be empty). */
  | { type: 'stench'; insect: number; x: number; y: number; radius: number; plants: number[] }
  /** NEW. An insect began to dash from (x, y) down a straight of `cells` cells. */
  | { type: 'dashStarted'; insect: number; x: number; y: number; heading: Heading; cells: number }
  /**
   * NEW. Its dash ended at (x, y): it has to turn. No event when it dies or bites while dashing, and none
   * when the level ends: presentation ends a dash effect on 'died', 'bite', 'won' and 'lost' as well.
   */
  | { type: 'dashEnded'; insect: number; x: number; y: number }
  | { type: 'waveStarted'; wave: number; rush: boolean; bonus: number }
  /** The last insect of `wave` is gone. `bonus` dew was paid, `jar` was added to the jar. */
  | { type: 'waveCleared'; wave: number; bonus: number; jar: number }
  /**
   * CHANGED: `zone` is -1 for a bonus that leaves no zone (haste, strike); `cells` also lists mud cells
   * and the cells of the plants a haste helped (as BonusCheck.cells); `plants` and `cured` are new (as
   * BonusCheck.plants and BonusCheck.cured: the plants helped, and those among them whose wilt ended).
   */
  | {
      type: 'bonusUsed'
      bonus: BonusId
      zone: number
      x: number
      y: number
      radius: number
      cells: number[]
      plants: number[]
      cured: number[]
    }
  /**
   * NEW. A strike bonus hit `insect` at (x, y) for `damage`. Follows its 'bonusUsed'. `damage` is the
   * effect's damage as written (250): like `hit.damage` it is what the blow dealt, not capped by the hp
   * the insect had left (stats.damageBySource counts only that).
   */
  | { type: 'strike'; bonus: BonusId; insect: number; kind: InsectId; x: number; y: number; damage: number }
  /** The jar filled and became one charge of `bonus`. */
  | { type: 'chargeGained'; bonus: BonusId }
  /** A command was refused. `reason` is one of the *Reason strings above. */
  | { type: 'rejected'; command: Command['type']; reason: string; x: number; y: number }
  | { type: 'won'; bitesLeft: number }
  | { type: 'lost'; wave: number }
