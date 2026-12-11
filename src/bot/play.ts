/**
 * Plays a whole level headlessly from a build script: a list of purchases per calm (and, optionally, per
 * wave), a policy for bonuses and a policy for calling. The balance gates (gates.ts) are built on this.
 *
 * By default the bot shops in calm only, calls from calm and leaves the bonuses to a policy: a careful
 * first-time player. Tactics (below) add what an experienced player does on top: buying during a fight
 * the moment the bounties allow it, calling the next wave while the last insects of this one are still
 * walking (for the rush bonus), and dropping every bonus on a chosen tick and cell. An exploit hunt
 * showed that these three moves are worth more than the build itself to a player who refuses to build a
 * maze, so every build that should LOSE is also judged with them.
 *
 * HOW A SCRIPT IS PLAYED (levels.md, "How a script is played"; the rule numbers below are its):
 *  1. In the calm before wave n the calm queue is what earlier lists left unbought, in order, then
 *     calms[n]. It is bought front to back: dew stops it, any other refusal throws.
 *  2. During wave n its wave lists are live: waves[n].onCall from the tick after the call, and
 *     waves[n].onSpawned from the first tick on which world.pending holds no spawn of wave n.
 *  3. One command of its own per battle tick: the tail rush when it is due; else the head of onCall if
 *     the sim takes it; else the head of onSpawned, if live and taken; else, under midWave, the head of
 *     the calm queue unless it is a sale (a sale holds everything behind it until a calm).
 *  4. A wave-list head the sim refuses waits or throws by the table of midWave() below.
 *  5. The tick's own command goes before its drop; a drop the sim refuses after the purchase throws.
 *  6. At a rush, calms[n + 1] joins the back of the calm queue.
 *  7. At a rush, what both wave lists still hold moves to the front of the new wave's onCall.
 *  8. When the field goes calm, what the wave lists still hold goes to the front of the calm queue.
 *  9. A purchase bought in a later slot than its own, or never, is a Retry.
 * A script without wave lists is played exactly as before they existed, tick for tick.
 *
 * Numbers are read from world.defs (the shipping DEFS unless PlayOptions.defs says otherwise), never
 * from src/data: this file imports none of it.
 */
import {
  abilityOf,
  checkBonus,
  checkCall,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  coverageOf,
  createWorld,
  dareStatus,
  evaluateStars,
  hashWorld,
  plantAtCell,
  plantById,
  step,
} from '../sim/index.ts'
import type {
  BonusEffect,
  BonusId,
  Command,
  DareStatus,
  GameDefs,
  GrowReason,
  Insect,
  LevelDef,
  PlaceCheck,
  PlaceReason,
  PlantAttack,
  PlantId,
  SellReason,
  SimEvent,
  Stars,
  UpgradeReason,
  World,
  WorldStats,
} from '../sim/types.ts'
import { SMART_EVERY, createSmartBonus, type Pilot } from './smart.ts'

/** A purchase names a cell; the plant there is found when it is played. */
export type Purchase =
  | { type: 'place'; plant: PlantId; x: number; y: number }
  | { type: 'grow'; x: number; y: number; into: PlantId }
  | { type: 'upgrade'; x: number; y: number }
  | { type: 'sell'; x: number; y: number }

export interface BuildScript {
  name: string
  /** calms[n] holds what is bought, in order, in the calm before wave n (0-based). */
  calms: Purchase[][]
  /**
   * What is bought during wave n: `onCall` is live from the tick after call n, `onSpawned` from the
   * first tick on which no spawn of wave n is still pending; one purchase a tick, each as soon as the
   * sim takes it (rules 2 to 4 of the header). Absent = no wave lists. Not the tactic `midWave`, which
   * buys the calm queue during fights.
   */
  waves?: { onCall: Purchase[]; onSpawned: Purchase[] }[]
}

/** 'smart' is the forecasting policy of smart.ts: what builds that should lose are also judged with. */
export type BonusPolicy = 'none' | 'greedy' | 'smart'

/** A bonus dropped by hand: `t` ticks after wave `wave` (0-based) was called, on cell (x, y). */
export interface Drop {
  wave: number
  t: number
  bonus: BonusId
  x: number
  y: number
}

/** The moves of an experienced player, on top of a script. All off by default. */
export interface Tactics {
  /**
   * Keep buying the calm queue during fights: its head, one a tick, when the sim takes it (a plant that
   * would re-route waits); a sale waits for a calm, and so does everything behind it.
   */
  midWave?: boolean
  /**
   * Tail rush: call the next wave during a fight as soon as the sim allows it (spawning done) and at
   * most this many insects are left on the field. Infinity rushes at the first chance. The purchases
   * meant for the calm that never comes join the calm queue at the call.
   */
  rushBelow?: number
  /**
   * Hand-timed bonuses, used INSTEAD of the bonus policy. A drop whose wave is over, or that the sim
   * would refuse on the world before the step, is missed (Outcome.dropsMissed); one the sim refuses
   * after the tick's own command throws. Timings are only as good as the data they were found on: after
   * a data change they have to be searched again (run.ts --search --hand).
   */
  drops?: Drop[]
}

export interface PlayOptions extends Tactics {
  bonuses?: BonusPolicy
  /**
   * The most drops the policy may make: of all kinds together (`total`) and of one kind (`kinds`).
   * Absent = as many as it has. A limit on a policy: play() refuses it beside `drops`.
   */
  maxDrops?: { total?: number; kinds?: Partial<Record<BonusId, number>> }
  seed?: number
  /** Play with this much starting dew instead of the level's (for the walls-only budget). */
  startDew?: number
  /** Every wave of a copy of the level gets its hpScale times this. The definitions are not touched. */
  hpScale?: number
  /** Stop once this many waves are cleared and the field is calm (to score an opening only). */
  untilWave?: number
  /** Play by these definitions instead of the shipping DEFS. */
  defs?: GameDefs
  /**
   * The event sink: handed the events of every step() the game makes, the steps of calm shopping
   * included, with the world after that step, before the events are cleared. It changes no game.
   */
  onEvents?: (events: readonly SimEvent[], world: World) => void
}

/** Where in a script a purchase stands, or where it was bought. */
export interface Slot {
  wave: number
  at: 'calm' | 'onCall' | 'onSpawned'
}

/** A purchase bought later than its slot, or never (`bought` null). */
export interface Retry {
  purchase: Purchase
  intended: Slot
  bought: Slot | null
}

export interface WaveReport {
  /** Dew left in the bank when the wave was called, after that calm's shopping. */
  dewBanked: number
  /** Ticks from its call until its last insect was gone. */
  ticks: number
  kills: number
  leaks: number
  /** Bites its insects took out of the apple (a leaked Shield Bug takes three). */
  bites: number
  /** Longest stretch (ticks) with an empty field while spawns of this fight were still due. */
  deadAirTicks: number
}

export interface Outcome {
  won: boolean
  /** 0-based index of the wave the apple was lost in, or -1. */
  lostInWave: number
  bitesLeft: number
  wavesCleared: number
  waves: WaveReport[]
  dewSpent: number
  dewEarned: number
  /** All ticks stepped, and the ticks spent in the 'wave' phase. */
  ticks: number
  fightTicks: number
  kills: number
  leaks: number
  bonusesUsed: number
  /** Every bonus dropped, as a hand-timed schedule that replays this game (Tactics.drops). */
  drops: Drop[]
  /** Scripted drops that were not made: their wave was over, or the sim refused them. */
  dropsMissed: number
  /** Waves called as a rush. */
  rushes: number
  /** Most insects on the field at once, counted after each battle tick (not stats.peakInsects). */
  peakInsects: number
  /** Longest stretch (ticks) of any fight with an empty field while spawns were still due. */
  deadAirTicks: number
  /** Purchases bought later than their slot, or never. */
  retries: Retry[]
  /** hashWorld of the final world: two runs of one script must agree on it. */
  hash: number
  /** evaluateStars and dareStatus of the final world. */
  stars: Stars
  dare: DareStatus | null
  /** The world's own counters at the end, tuning counters included. */
  stats: WorldStats
  /**
   * Dew this run paid for each plant kind, in tray order like stats.damageByPlant: what each purchase
   * added to stats.dewSpent, booked to the kind planted, grown into or upgraded. Refunds are not taken
   * off: it is what the kind cost, not what it is worth at a sale.
   */
  dewByPlant: number[]
  /** Every step() call this game cost: its own ticks and calm purchases, and the forecasts on copies. */
  stepped: number
}

/**
 * A greedy drop is only made when it would catch at least this much threat: insect hit points (each
 * insect counted up to what the bonus can take off it) times the bites that insect would take. Without
 * a floor the bot would spend every charge on the first ant of wave 1 and the bonus gates would measure
 * nothing; weighing by bites keeps the charges for what hurts most, as a player would. A lone Shield
 * Bug is worth 3 x 90 = 270 to a spray, seven ants in one cloud 189, six ants 162. It is one floor for
 * every kind: a mud, a haste and a strike are valued in the same unit (mudValue, hasteValue, strikeValue).
 */
export const GREEDY_MIN_THREAT = 180

/** The greedy policy looks at the field this often (ticks); a drop within 0.1 s is as good as instant. */
const GREEDY_EVERY = 6

/** Safety net: no level comes near this many ticks. */
const MAX_TICKS = 200_000

export function describePurchase(p: Purchase): string {
  if (p.type === 'place') return `place ${p.plant} at (${p.x}, ${p.y})`
  if (p.type === 'grow') return `grow (${p.x}, ${p.y}) into ${p.into}`
  if (p.type === 'upgrade') return `upgrade (${p.x}, ${p.y})`
  return `sell (${p.x}, ${p.y})`
}

/** Every reason the sim may give for refusing a purchase. */
export type Refusal = PlaceReason | GrowReason | UpgradeReason | SellReason

/** The sim's verdict on a purchase, and for a placement the routes it would leave (PlaceCheck.routes). */
export function judgePurchase(
  world: World,
  p: Purchase,
): { reason: Refusal | null; routes: PlaceCheck['routes'] } {
  if (p.type === 'place') {
    const check = checkPlace(world, p.plant, p.x, p.y)
    return { reason: check.reason, routes: check.routes }
  }
  const reason =
    p.type === 'grow'
      ? checkGrow(world, p.x, p.y, p.into).reason
      : p.type === 'upgrade'
        ? checkUpgrade(world, p.x, p.y).reason
        : checkSell(world, p.x, p.y).reason
  return { reason, routes: null }
}

/** 'ok', 'dew' (cannot be afforded yet) or the reason the sim refuses it for good. */
export function checkPurchase(world: World, p: Purchase): string {
  return judgePurchase(world, p).reason ?? 'ok'
}

/**
 * Rule 4: what a wave list does with a head the sim refuses during a fight. `routes` is PlaceCheck.routes
 * for a placement, else null. (The calm queue under the tactic midWave waits on every refusal.)
 */
export function midWave(reason: Refusal | null, routes: PlaceCheck['routes']): 'send' | 'wait' | 'throw' {
  if (reason === null) return 'send'
  if (reason === 'dew' || reason === 'insect' || reason === 'reroutes') return 'wait'
  // Only a walker would be cut off: it moves on. With an entrance cut off it never passes.
  if (reason === 'blocks' && routes !== null && routes.every((route) => route !== null)) return 'wait'
  return 'throw'
}

/** Rule 1: in calm nothing is passing, so only dew waits. */
export function inCalm(reason: Refusal | null): 'send' | 'wait' | 'throw' {
  return reason === null ? 'send' : reason === 'dew' ? 'wait' : 'throw'
}

/** Dew a level can ever pay out by these definitions: the start, every bounty and every wave-clear bonus. */
export function totalDew(level: LevelDef, defs: GameDefs): number {
  let dew = level.startDew
  level.waves.forEach((wave, index) => {
    for (const group of wave.groups) dew += group.count * defs.insects[group.insect].bounty
    dew += defs.rules.waveClearBase + defs.rules.waveClearPerWave * (index + 1)
  })
  return dew
}

/** The level with every wave's hpScale multiplied by `scale`; the level itself when the scale is 1. */
export function scaledLevel(level: LevelDef, scale: number): LevelDef {
  if (scale === 1) return level
  return { ...level, waves: level.waves.map((wave) => ({ ...wave, hpScale: (wave.hpScale ?? 1) * scale })) }
}

/** Whether a drop of `bonus` stays inside `max` after the drops already made. */
export type DropAllowance = (bonus: BonusId) => boolean

const ANY_DROP: DropAllowance = () => true

function allowance(max: PlayOptions['maxDrops'], made: readonly Drop[]): DropAllowance {
  if (max === undefined) return ANY_DROP
  return (bonus) => {
    if (max.total !== undefined && made.length >= max.total) return false
    const cap = max.kinds?.[bonus]
    if (cap === undefined) return true
    let used = 0
    for (const drop of made) if (drop.bonus === bonus) used += 1
    return used < cap
  }
}

// --- the greedy policy's values of the drops of slice 2 (threat units: hit points times bites) ----------

/** What a value counts of one insect. */
export interface Threat {
  hp: number
  bites: number
  /** Insect.slow: 1 = not slowed. */
  slow: number
  /** False for a flyer and for an unslowable insect. */
  slowable: boolean
}

type Mud = Extract<BonusEffect, { kind: 'mud' }>
type Haste = Extract<BonusEffect, { kind: 'haste' }>
type Strike = Extract<BonusEffect, { kind: 'strike' }>

/**
 * Mud over `inSquare`, the live insects standing in one of the drop's cells. No cap on hp: mud takes
 * none, what it buys is time under the plants, and that grows with the hp still to be taken. An insect
 * already slowed as hard gains nothing (the strongest slow applies, they never stack).
 */
export function mudValue(effect: Mud, inSquare: readonly Threat[]): number {
  let value = 0
  for (const bug of inSquare) {
    if (bug.slowable && effect.factor < bug.slow) value += bug.bites * bug.hp * (1 - effect.factor / bug.slow)
  }
  return value
}

/** What one attack of a plant can take off one insect, and how many insects it can reach at once. */
export function hitAndCap(
  attack: PlantAttack,
  inCoverage: number,
): { hit: number; cap: number; interval: number } {
  switch (attack.kind) {
    case 'line':
      return { hit: attack.damage, cap: attack.maxTargets, interval: attack.interval }
    case 'ring':
      return { hit: attack.damage, cap: attack.targets, interval: attack.interval }
    case 'shot':
      return {
        hit: attack.damage,
        cap: (attack.splash ?? 0) > 0 ? (attack.maxTargets ?? inCoverage) : 1,
        interval: attack.interval,
      }
    case 'burr':
      return { hit: attack.perCell * (attack.cells ?? 30), cap: attack.targets, interval: attack.interval }
    case 'slow':
    case 'none':
      return { hit: 0, cap: 0, interval: 0 }
  }
}

/** A plant a haste would help, as hasteValue weighs it. */
export interface Helped {
  attack: PlantAttack
  /** Plant.haste > 0 right now. */
  hasted: boolean
  /** In BonusCheck.cured. */
  cured: boolean
  /** The live insects whose cell is in its coverage. */
  inCoverage: readonly Threat[]
}

/**
 * Haste over `plants`, the plants of BonusCheck.plants: the attacks it adds while it lasts (none for a
 * plant already hasted: two hastes do not stack), and one more for a plant it cures. A plant with nobody
 * in reach adds nothing, and neither does a slow plant (it has no hit), cured or not. Armour is not
 * taken off, as cloud and burn do not know it either.
 */
export function hasteValue(effect: Haste, plants: readonly Helped[]): number {
  let value = 0
  for (const plant of plants) {
    const n = plant.inCoverage.length
    if (n === 0) continue
    const { hit, cap, interval } = hitAndCap(plant.attack, n)
    if (interval === 0) continue
    let bites = 0
    for (const bug of plant.inCoverage) bites = Math.max(bites, bug.bites)
    const once = hit * Math.min(n, cap) * bites
    if (!plant.hasted) value += (((effect.rate - 1) * effect.duration) / interval) * once
    if (plant.cured) value += once
  }
  return value
}

/** A strike on `taken`, the insect checkBonus names. A boss is worth most by its bites, not by a rule. */
export function strikeValue(effect: Strike, taken: Threat): number {
  return taken.bites * Math.min(effect.damage, taken.hp)
}

// --- greedy bonuses ------------------------------------------------------------------------------------

let burnMark = new Uint8Array(0)
let threat = new Float64Array(64)

/** The best drop found so far in one look of the greedy policy. */
interface Pick {
  command: Command | null
  value: number
}

/** A later candidate wins only with a strictly higher value, so a tie goes to the one tried first. */
function consider(best: Pick, value: number, bonus: BonusId, x: number, y: number): void {
  if (value > best.value) {
    best.value = value
    best.command = { type: 'bonus', bonus, x, y }
  }
}

/**
 * The best drop available right now, or null when no charge is ready or nothing is worth one. Every
 * kind on offer is valued in one unit, hit points weighed by the bites their insect would take (see
 * GREEDY_MIN_THREAT), and the single best drop among all of them is made (all bonuses share one cooldown):
 *  - spray on the cell whose cloud holds the most insect hit points;
 *  - fire on the trail cell whose flames catch the most (insects standing in the cells that would burn
 *    or stepping into them); insects already in a cloud or a fire count nothing for either;
 *  - a Watering Can, a Compost Tea and a Bird Whistle by mudValue, hasteValue and strikeValue.
 * Candidates are tried in one order (the kinds in the order of the level's bonuses; a cloud's cells, and
 * those of the kinds of slice 2, in cell-index order; a burn's in the order of world.routes). A kind
 * `may` refuses is not tried (PlayOptions.maxDrops).
 *
 * The policy is deliberately simple: it drops as soon as a charge, the cooldown and the floor allow,
 * wherever the threat is densest, also on bugs the plants were about to kill. A player who keeps the
 * charges for what has got through does better with them.
 */
export function greedyBonus(world: World, may: DropAllowance = ANY_DROP): Command | null {
  if (world.phase !== 'wave' || world.bonusCooldown > 0 || world.insects.length === 0) return null
  const { insects, defs } = world
  if (threat.length < insects.length) threat = new Float64Array(insects.length * 2)
  // Whether a cloud or a fire has anything to count: an insect not already in one of them.
  let any = false
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    threat[i] = insect.inSpray || insect.inFire ? 0 : defs.insects[insect.kind].bites
    if (threat[i]! > 0) any = true
  }

  // Strictly more than this wins, so the first drop has to reach the floor itself.
  const best: Pick = { command: null, value: GREEDY_MIN_THREAT - 1 }
  let threats: ThreatMap | null = null
  for (const offered of world.level.bonuses) {
    if ((world.charges[offered.id] ?? 0) <= 0 || !may(offered.id)) continue
    const effect = defs.bonuses[offered.id].effect
    switch (effect.kind) {
      case 'cloud':
        if (any) cloudDrops(world, offered.id, effect, best)
        break
      case 'burn':
        if (any) burnDrops(world, offered.id, effect, best)
        break
      case 'mud':
        mudDrops(world, offered.id, effect, (threats ??= threatMap(world)), best)
        break
      case 'haste':
        hasteDrops(world, offered.id, effect, (threats ??= threatMap(world)), best)
        break
      case 'strike':
        strikeDrops(world, offered.id, effect, (threats ??= threatMap(world)), best)
        break
    }
  }
  return best.command
}

function cloudDrops(
  world: World,
  bonus: BonusId,
  effect: Extract<BonusEffect, { kind: 'cloud' }>,
  best: Pick,
): void {
  const { cols, rows, insects } = world
  const cap = effect.dps * effect.duration
  const r2 = effect.radius * effect.radius
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let value = 0
      for (let i = 0; i < insects.length; i++) {
        if (threat[i] === 0) continue
        const dx = insects[i]!.x - (x + 0.5)
        const dy = insects[i]!.y - (y + 0.5)
        if (dx * dx + dy * dy <= r2) value += threat[i]! * Math.min(insects[i]!.hp, cap)
      }
      consider(best, value, bonus, x, y)
    }
  }
}

function burnDrops(
  world: World,
  bonus: BonusId,
  effect: Extract<BonusEffect, { kind: 'burn' }>,
  best: Pick,
): void {
  const { cols, rows, insects } = world
  const cap = effect.dps * effect.duration + effect.ablazeDps * effect.ablazeDuration
  if (burnMark.length < cols * rows) burnMark = new Uint8Array(cols * rows)
  const tried = new Set<number>()
  for (const route of world.routes) {
    for (const cell of route) {
      if (tried.has(cell)) continue
      tried.add(cell)
      const x = cell % cols
      const y = (cell - x) / cols
      const burning = checkBonus(world, bonus, x, y).cells
      for (const c of burning) burnMark[c] = 1
      let value = 0
      for (let i = 0; i < insects.length; i++) {
        if (threat[i] === 0) continue
        const insect = insects[i]!
        if (burnMark[insect.cell] || burnMark[insect.to]) value += threat[i]! * Math.min(insect.hp, cap)
      }
      for (const c of burning) burnMark[c] = 0
      consider(best, value, bonus, x, y)
    }
  }
}

/** The live insects by the cell holding their centre, each as the values count it, and by id. */
interface ThreatMap {
  inCell: Threat[][]
  byId: Map<number, Threat>
}

/** What the values of slice 2 count of an insect. A flyer is not slowable either (slice 5). */
export function threatOf(world: World, insect: Insect): Threat {
  const def = world.defs.insects[insect.kind]
  return {
    hp: insect.hp,
    bites: def.bites,
    slow: insect.slow,
    slowable: abilityOf(def, 'unslowable') === null,
  }
}

function threatMap(world: World): ThreatMap {
  const inCell: Threat[][] = Array.from({ length: world.cols * world.rows }, () => [])
  const byId = new Map<number, Threat>()
  for (const insect of world.insects) {
    if (insect.hp <= 0) continue
    const counted = threatOf(world, insect)
    inCell[insect.cell]!.push(counted)
    byId.set(insect.id, counted)
  }
  return { inCell, byId }
}

/** Every cell where the sim takes the drop, in cell-index order. */
function mudDrops(world: World, bonus: BonusId, effect: Mud, threats: ThreatMap, best: Pick): void {
  const { cols, rows } = world
  for (let cell = 0; cell < cols * rows; cell++) {
    const x = cell % cols
    const y = (cell - x) / cols
    const check = checkBonus(world, bonus, x, y)
    if (!check.ok) continue
    const inSquare: Threat[] = []
    for (const c of check.cells) inSquare.push(...threats.inCell[c]!)
    consider(best, mudValue(effect, inSquare), bonus, x, y)
  }
}

/** The cell of every plant where the sim takes the drop, in cell-index order. */
function hasteDrops(world: World, bonus: BonusId, effect: Haste, threats: ThreatMap, best: Pick): void {
  const { cols, rows, plantAt, defs } = world
  // A plant's coverage is asked for once a look, however many drops would help it.
  const reach = new Map<number, Threat[]>()
  const inCoverage = (id: number, cells: () => number[]): Threat[] => {
    let found = reach.get(id)
    if (!found) {
      found = []
      for (const c of cells()) found.push(...threats.inCell[c]!)
      reach.set(id, found)
    }
    return found
  }
  for (let cell = 0; cell < cols * rows; cell++) {
    if (plantAt[cell]! < 0) continue
    const x = cell % cols
    const y = (cell - x) / cols
    const check = checkBonus(world, bonus, x, y)
    // A refused tea still lists the plants it would help (the full shape): only a drop made is valued.
    if (!check.ok) continue
    const helped: Helped[] = []
    for (const id of check.plants) {
      const plant = plantById(world, id)!
      helped.push({
        attack: defs.plants[plant.kind].tiers[plant.tier - 1]!.attack,
        hasted: plant.haste > 0,
        cured: check.cured.includes(id),
        inCoverage: inCoverage(id, () => coverageOf(world, plant)),
      })
    }
    consider(best, hasteValue(effect, helped), bonus, x, y)
  }
}

/** The cell of every live insect where the sim takes the drop, in cell-index order. */
function strikeDrops(world: World, bonus: BonusId, effect: Strike, threats: ThreatMap, best: Pick): void {
  const { inCell, byId } = threats
  const cols = world.cols
  for (let cell = 0; cell < inCell.length; cell++) {
    if (inCell[cell]!.length === 0) continue
    const x = cell % cols
    const y = (cell - x) / cols
    const check = checkBonus(world, bonus, x, y)
    if (!check.ok) continue
    const taken = byId.get(check.insect)
    if (taken) consider(best, strikeValue(effect, taken), bonus, x, y)
  }
}

// --- the game ------------------------------------------------------------------------------------------

interface Queued {
  purchase: Purchase
  intended: Slot
}

/** The wave lists of the latest wave called, while it is fought. */
interface LiveLists {
  wave: number
  onCall: Queued[]
  onSpawned: Queued[]
}

const SLOT_ORDER = { calm: 0, onCall: 1, onSpawned: 2 } as const

/** Whether slot `a` comes after slot `b` in the order a script is played. */
function later(a: Slot, b: Slot): boolean {
  return a.wave !== b.wave ? a.wave > b.wave : SLOT_ORDER[a.at] > SLOT_ORDER[b.at]
}

function spawnsPending(world: World, wave: number): boolean {
  for (const spawn of world.pending) if (spawn.wave === wave) return true
  return false
}

/** Rule 9: a purchase bought during a fight is booked to the slot of the latest wave called. */
function fightSlot(world: World): Slot {
  return { wave: world.wave, at: spawnsPending(world, world.wave) ? 'onCall' : 'onSpawned' }
}

function queued(list: readonly Purchase[] | undefined, slot: Slot): Queued[] {
  return (list ?? []).map((purchase) => ({ purchase, intended: slot }))
}

/**
 * The bot's shopping and calling, apart from its bonuses: everything that has to be replayed on a copy
 * of the world to know how a fight ends (smart.ts forecasts with it). It only ever looks at the world
 * it is handed, so a clone plays a cloned world exactly as the original plays the real one.
 */
class Shopper implements Pilot {
  readonly script: BuildScript
  readonly level: LevelDef
  readonly midWave: boolean
  readonly rushBelow: number
  /** The calm queue (rule 1). */
  queue: Queued[] = []
  /** The wave lists of the latest wave called (rule 2); null in calm. */
  live: LiveLists | null = null
  /** Bookkeeping of the real game only; a clone does not report. */
  retries: Retry[] | null = []
  called: ((wave: number, world: World) => void) | null = null
  rushes = 0

  constructor(level: LevelDef, script: BuildScript, tactics: Tactics) {
    this.level = level
    this.script = script
    this.midWave = tactics.midWave === true
    this.rushBelow = tactics.rushBelow ?? -1
  }

  clone(): Shopper {
    const copy = new Shopper(this.level, this.script, { midWave: this.midWave, rushBelow: this.rushBelow })
    copy.queue = this.queue.slice()
    if (this.live) {
      copy.live = {
        wave: this.live.wave,
        onCall: this.live.onCall.slice(),
        onSpawned: this.live.onSpawned.slice(),
      }
    }
    copy.retries = null
    return copy
  }

  private enqueue(calm: number): void {
    this.queue.push(...queued(this.script.calms[calm], { wave: calm, at: 'calm' }))
  }

  /** Wave `wave` is called: its lists go live, behind what the lists of the wave before still hold (rule 7). */
  callWave(wave: number): void {
    const lists = this.script.waves?.[wave]
    const carried = this.live ? [...this.live.onCall, ...this.live.onSpawned] : []
    this.live = {
      wave,
      onCall: [...carried, ...queued(lists?.onCall, { wave, at: 'onCall' })],
      onSpawned: queued(lists?.onSpawned, { wave, at: 'onSpawned' }),
    }
  }

  private book(item: Queued, bought: Slot): void {
    if (later(bought, item.intended))
      this.retries?.push({ purchase: item.purchase, intended: item.intended, bought })
  }

  /** What was never bought: the wave lists' leftovers (they would have led the next calm), then the queue. */
  unbought(): Queued[] {
    return [...(this.live?.onCall ?? []), ...(this.live?.onSpawned ?? []), ...this.queue]
  }

  /**
   * Shops for the calm before wave `calm`: applies every purchase that can be paid for, strictly in
   * order (one that cannot be paid for yet holds back everything after it, so a grow never overtakes
   * the plant it grows). `send` steps the world once per purchase.
   */
  shop(world: World, calm: number, send: (commands: Command[]) => void): void {
    // Rule 8: what the wave lists did not buy leads this calm's queue.
    if (this.live) {
      this.queue.unshift(...this.live.onCall, ...this.live.onSpawned)
      this.live = null
    }
    this.enqueue(calm)
    while (this.queue.length > 0) {
      const next = this.queue[0]!
      const { reason } = judgePurchase(world, next.purchase)
      const verdict = inCalm(reason)
      if (verdict === 'wait') break
      if (verdict === 'throw') {
        throw new Error(
          `${this.script.name} on ${this.level.id}: cannot ${describePurchase(next.purchase)} before wave ${calm + 1}: ${reason}`,
        )
      }
      send([next.purchase])
      world.events.length = 0
      this.book(next, { wave: calm, at: 'calm' })
      this.queue.shift()
    }
  }

  /** The head of a wave list, if the sim takes it now (rule 4: a refusal waits or throws). */
  private listHead(world: World, list: Queued[]): Queued | null {
    const head = list[0]
    if (!head) return null
    const { reason, routes } = judgePurchase(world, head.purchase)
    const verdict = midWave(reason, routes)
    if (verdict === 'throw') {
      throw new Error(
        `${this.script.name} on ${this.level.id}: cannot ${describePurchase(head.purchase)} during wave ${world.wave + 1}: ${reason}`,
      )
    }
    return verdict === 'send' ? head : null
  }

  /** The commands of one battle tick (rule 3): a tail rush, or else one purchase. */
  fight(world: World): Command[] {
    const next = world.wave + 1
    if (
      this.rushBelow >= 0 &&
      next < this.level.waves.length &&
      world.spawningDone &&
      world.insects.length <= this.rushBelow &&
      checkCall(world).ok
    ) {
      this.enqueue(next)
      this.callWave(next)
      this.rushes += 1
      this.called?.(next, world)
      return [{ type: 'call' }]
    }
    const live = this.live
    if (live) {
      const onCall = this.listHead(world, live.onCall)
      if (onCall) {
        live.onCall.shift()
        this.book(onCall, fightSlot(world))
        return [onCall.purchase]
      }
      const onSpawned = spawnsPending(world, live.wave) ? null : this.listHead(world, live.onSpawned)
      if (onSpawned) {
        live.onSpawned.shift()
        this.book(onSpawned, fightSlot(world))
        return [onSpawned.purchase]
      }
    }
    if (this.midWave && this.queue.length > 0) {
      const head = this.queue[0]!
      // Nothing is sold during a fight; anything else the sim refuses for now simply waits.
      if (head.purchase.type !== 'sell' && checkPurchase(world, head.purchase) === 'ok') {
        this.queue.shift()
        this.book(head, fightSlot(world))
        return [head.purchase]
      }
    }
    return NO_COMMANDS
  }
}

const NO_COMMANDS: Command[] = []

/** The plant kind a command pays for: the kind planted, grown into or upgraded; null for anything else. */
function kindPaidFor(world: World, command: Command): PlantId | null {
  if (command.type === 'place') return command.plant
  if (command.type === 'grow') return command.into
  if (command.type === 'upgrade') return plantAtCell(world, command.x, command.y)?.kind ?? null
  return null
}

/** Plays `level` with `script` to the end. Throws when the script asks for something illegal. */
export function play(level: LevelDef, script: BuildScript, options: PlayOptions = {}): Outcome {
  if (options.drops !== undefined && options.maxDrops !== undefined) {
    throw new Error(
      `${script.name} on ${level.id}: maxDrops limits a bonus policy, and hand-timed drops play none`,
    )
  }
  return playGame(scaledLevel(level, options.hpScale ?? 1), script, options)
}

function playGame(level: LevelDef, script: BuildScript, options: PlayOptions): Outcome {
  const played = options.startDew === undefined ? level : { ...level, startDew: options.startDew }
  const world = createWorld(played, options.seed ?? 1, options.defs)
  const scripted = options.drops ? options.drops.slice().sort((a, b) => a.wave - b.wave || a.t - b.t) : null
  const drops: Drop[] = []
  const may = allowance(options.maxDrops, drops)
  const greedy = !scripted && options.bonuses === 'greedy'
  const counter = { stepped: 0 }
  const smart = !scripted && options.bonuses === 'smart' ? createSmartBonus({ counter, may }) : null
  const shopper = new Shopper(played, script, options)
  const dewByPlant = played.plants.map(() => 0)

  /** One step() of this game: the dew it paid for a plant is booked to its kind, and the sink hears it. */
  const send = (commands: Command[]) => {
    let kind: PlantId | null = null
    for (const command of commands) kind ??= kindPaidFor(world, command)
    const spent = world.stats.dewSpent
    step(world, commands)
    counter.stepped += 1
    if (kind !== null) {
      const index = played.plants.indexOf(kind)
      if (index >= 0) dewByPlant[index] = dewByPlant[index]! + world.stats.dewSpent - spent
    }
    options.onEvents?.(world.events, world)
  }

  const callTicks: number[] = []
  const waves: WaveReport[] = []
  const insectWave = new Map<number, number>()
  let dropIndex = 0
  let dropsMissed = 0
  let fightTicks = 0
  let wavesCleared = 0
  let lostInWave = -1
  let shopped = -1
  let peakInsects = 0
  let deadAir = 0
  let deadAirTicks = 0

  const startWave = (wave: number) => {
    callTicks[wave] = world.tick
    waves[wave] = {
      dewBanked: world.dew,
      ticks: 0,
      kills: 0,
      leaks: 0,
      bites: 0,
      deadAirTicks: 0,
    }
  }
  shopper.called = (wave) => startWave(wave)

  while (world.phase !== 'won' && world.phase !== 'lost') {
    if (world.tick > MAX_TICKS)
      throw new Error(`${script.name} on ${level.id}: no end after ${MAX_TICKS} ticks`)
    let commands: Command[]
    if (world.phase === 'calm') {
      if (options.untilWave !== undefined && wavesCleared >= options.untilWave) break
      if (shopped !== world.wave) {
        shopped = world.wave
        shopper.shop(world, world.wave, send)
      }
      startWave(world.wave)
      shopper.callWave(world.wave)
      commands = [{ type: 'call' }]
    } else {
      const own = shopper.fight(world)
      commands = own
      // A rush on this tick only takes effect in step(): until then the drops belong to the wave before.
      const since = world.tick - (callTicks[world.wave] ?? 0)
      let drop: Command | null = null
      if (scripted) {
        while (dropIndex < scripted.length) {
          const d = scripted[dropIndex]!
          if (d.wave < world.wave) {
            dropsMissed += 1
            dropIndex += 1
          } else if (d.wave === world.wave && d.t <= since) {
            dropIndex += 1
            if (checkBonus(world, d.bonus, d.x, d.y).ok) {
              drop = { type: 'bonus', bonus: d.bonus, x: d.x, y: d.y }
              break
            }
            dropsMissed += 1
          } else break
        }
      } else if (greedy && world.tick % GREEDY_EVERY === 0) {
        drop = greedyBonus(world, may)
      } else if (smart && world.tick % SMART_EVERY === 0) {
        drop = smart(world, shopper, own)
      }
      if (drop) {
        commands = [...own, drop]
        if (drop.type === 'bonus')
          drops.push({ wave: world.wave, t: since, bonus: drop.bonus, x: drop.x, y: drop.y })
      }
    }

    // Every pass of this loop is a battle tick: a call from calm already fights its first tick.
    send(commands)
    fightTicks += 1
    if (world.insects.length > peakInsects) peakInsects = world.insects.length
    // Dead air: nothing to watch, yet the wave is not over. Counted per fight, booked to its latest wave.
    deadAir =
      world.phase === 'wave' && world.insects.length === 0 && world.pending.length > 0 ? deadAir + 1 : 0
    if (deadAir > deadAirTicks) deadAirTicks = deadAir
    const fought = waves[Math.min(world.wave, waves.length - 1)]
    if (fought && deadAir > fought.deadAirTicks) fought.deadAirTicks = deadAir
    for (const event of world.events) {
      if (event.type === 'spawned') {
        // Remember its wave for the per-wave tallies (with rushes, two waves share the field).
        const insect = world.insects.find((i) => i.id === event.insect)
        insectWave.set(event.insect, insect ? insect.wave : world.wave)
      } else if (event.type === 'died' || event.type === 'bite') {
        const report = waves[insectWave.get(event.insect) ?? world.wave]
        if (report) {
          if (event.type === 'died') report.kills += 1
          else {
            report.leaks += 1
            report.bites += event.bites
          }
        }
      } else if (event.type === 'waveCleared') {
        waves[event.wave]!.ticks = world.tick - callTicks[event.wave]!
        wavesCleared += 1
      } else if (event.type === 'lost') {
        lostInWave = event.wave
      } else if (event.type === 'rejected') {
        // The bot checks everything before it asks; a refusal means the harness is wrong, not the build.
        throw new Error(
          `${script.name} on ${level.id}: ${event.command} rejected at tick ${world.tick}: ${event.reason}`,
        )
      }
    }
    world.events.length = 0
  }

  const retries = shopper.retries!
  for (const left of shopper.unbought())
    retries.push({ purchase: left.purchase, intended: left.intended, bought: null })
  if (scripted) dropsMissed += scripted.length - dropIndex
  return {
    won: world.phase === 'won',
    lostInWave,
    bitesLeft: world.bites,
    wavesCleared,
    waves,
    dewSpent: world.stats.dewSpent,
    dewEarned: world.stats.dewEarned,
    ticks: world.tick,
    fightTicks,
    kills: world.stats.kills,
    leaks: world.stats.leaks,
    bonusesUsed: world.stats.bonusesUsed,
    drops,
    dropsMissed,
    rushes: shopper.rushes,
    peakInsects,
    deadAirTicks,
    retries,
    hash: hashWorld(world),
    stars: evaluateStars(world),
    dare: dareStatus(world),
    stats: world.stats,
    dewByPlant,
    stepped: counter.stepped,
  }
}
