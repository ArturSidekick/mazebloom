/**
 * Plays a whole level headlessly from a build script: a list of purchases per calm, a policy for
 * bonuses and a policy for calling. The balance gates (gates.ts) are built on this.
 *
 * By default the bot shops in calm only, calls from calm and leaves the bonuses to a policy: a careful
 * first-time player. Tactics (below) add what an experienced player does on top: buying during a fight
 * the moment the bounties allow it, calling the next wave while the last insects of this one are still
 * walking (for the rush bonus), and dropping every bonus on a chosen tick and cell. An exploit hunt
 * showed that these three moves are worth more than the build itself to a player who refuses to build a
 * maze, so every build that should LOSE is also judged with them.
 */
import { BONUSES } from '../data/bonuses.ts'
import { INSECTS } from '../data/insects.ts'
import { WAVE_CLEAR_BASE, WAVE_CLEAR_PER_WAVE } from '../sim/constants.ts'
import {
  checkBonus,
  checkCall,
  checkGrow,
  checkPlace,
  checkSell,
  createWorld,
  hashWorld,
  step,
} from '../sim/index.ts'
import type { BonusId, Command, InsectId, LevelDef, PlantId, World } from '../sim/types.ts'
import { SMART_EVERY, createSmartBonus, type Pilot } from './smart.ts'

export type Purchase =
  | { type: 'place'; plant: PlantId; x: number; y: number }
  | { type: 'grow'; x: number; y: number; into: PlantId }
  | { type: 'sell'; x: number; y: number }

export interface BuildScript {
  name: string
  /** calms[n] holds what is bought, in order, in the calm before wave n (0-based). */
  calms: Purchase[][]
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
   * Keep buying during fights: the purchases still waiting are bought front to back, one a tick, as
   * soon as each can be paid for and the sim allows it (a plant that would re-route waits).
   */
  midWave?: boolean
  /**
   * Tail rush: call the next wave during a fight as soon as the sim allows it (spawning done) and at
   * most this many insects are left on the field. Infinity rushes at the first chance. The purchases
   * meant for the calm that never comes join the waiting list at the call.
   */
  rushBelow?: number
  /**
   * Hand-timed bonuses, used INSTEAD of the bonus policy. A drop whose wave is over, or that the sim
   * refuses, is skipped and counted in Outcome.dropsMissed. Timings are only as good as the data they
   * were found on: after a data change they have to be searched again (run.ts --search --hand).
   */
  drops?: Drop[]
}

export interface PlayOptions extends Tactics {
  bonuses?: BonusPolicy
  seed?: number
  /** Play with this much starting dew instead of the level's (for the walls-only budget). */
  startDew?: number
  /** Multiplies every insect's hp for this game only. */
  hpScale?: number
  /** Stop once this many waves are cleared and the field is calm (to score an opening only). */
  untilWave?: number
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

export interface Retry {
  purchase: Purchase
  /** The calm the script meant it for, and the calm it was finally bought in (-1: never). */
  intended: number
  bought: number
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
  /** Most insects on the field at once. */
  peakInsects: number
  /** Longest stretch (ticks) of any fight with an empty field while spawns were still due. */
  deadAirTicks: number
  /** Purchases that could not be afforded in the calm the script meant them for. */
  retries: Retry[]
  /** hashWorld of the final world: two runs of one script must agree on it. */
  hash: number
}

/**
 * A greedy drop is only made when it would catch at least this much threat: insect hit points (each
 * insect counted up to what the bonus can take off it) times the bites that insect would take. Without
 * a floor the bot would spend every charge on the first ant of wave 1 and the bonus gates would measure
 * nothing; weighing by bites keeps the charges for what hurts most, as a player would. A lone Shield
 * Bug is worth 3 x 90 = 270 to a spray, seven ants in one cloud 189, six ants 162.
 */
export const GREEDY_MIN_THREAT = 180

/** The greedy policy looks at the field this often (ticks); a drop within 0.1 s is as good as instant. */
const GREEDY_EVERY = 6

/** Safety net: no level comes near this many ticks. */
const MAX_TICKS = 200_000

export function describePurchase(p: Purchase): string {
  if (p.type === 'place') return `place ${p.plant} at (${p.x}, ${p.y})`
  if (p.type === 'grow') return `grow (${p.x}, ${p.y}) into ${p.into}`
  return `sell (${p.x}, ${p.y})`
}

/** 'ok', 'dew' (cannot be afforded yet) or the reason the sim refuses it for good. */
export function checkPurchase(world: World, p: Purchase): string {
  if (p.type === 'place') {
    const check = checkPlace(world, p.plant, p.x, p.y)
    return check.ok ? 'ok' : check.reason!
  }
  if (p.type === 'grow') {
    const check = checkGrow(world, p.x, p.y, p.into)
    return check.ok ? 'ok' : check.reason!
  }
  const check = checkSell(world, p.x, p.y)
  return check.ok ? 'ok' : check.reason!
}

/** Dew a level can ever pay out: the start, every bounty and every wave-clear bonus. */
export function totalDew(level: LevelDef): number {
  let dew = level.startDew
  level.waves.forEach((wave, index) => {
    for (const group of wave.groups) dew += group.count * INSECTS[group.insect].bounty
    dew += WAVE_CLEAR_BASE + WAVE_CLEAR_PER_WAVE * (index + 1)
  })
  return dew
}

// --- greedy bonuses ------------------------------------------------------------------------------------

let burnMark = new Uint8Array(0)
let threat = new Float64Array(64)

/**
 * The best drop available right now, or null when no charge is ready or nothing is worth one.
 * Spray goes on the cell whose cloud holds the most insect hit points; fire on the trail cell whose
 * flames catch the most (insects standing in the cells that would burn or stepping into them). Each
 * hit point is weighed by the bites its insect would take, see GREEDY_MIN_THREAT. Insects already in a
 * cloud or a fire are not counted twice.
 *
 * The policy is deliberately simple: it drops as soon as a charge, the cooldown and the floor allow,
 * wherever the threat is densest, also on bugs the plants were about to kill. A player who keeps the
 * charges for what has got through does better with them.
 */
export function greedyBonus(world: World): Command | null {
  if (world.phase !== 'wave' || world.bonusCooldown > 0 || world.insects.length === 0) return null
  const { cols, rows, insects } = world
  if (threat.length < insects.length) threat = new Float64Array(insects.length * 2)
  let any = false
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    threat[i] = insect.inSpray || insect.inFire ? 0 : INSECTS[insect.kind].bites
    if (threat[i]! > 0) any = true
  }
  if (!any) return null

  let best: Command | null = null
  // Strictly more than this wins, so the first drop has to reach the floor itself.
  let bestValue = GREEDY_MIN_THREAT - 1
  for (const offered of world.level.bonuses) {
    if ((world.charges[offered.id] ?? 0) <= 0) continue
    const effect = BONUSES[offered.id].effect
    if (effect.kind === 'cloud') {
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
          if (value > bestValue) {
            bestValue = value
            best = { type: 'bonus', bonus: offered.id, x, y }
          }
        }
      }
    } else {
      const cap = effect.dps * effect.duration + effect.ablazeDps * effect.ablazeDuration
      if (burnMark.length < cols * rows) burnMark = new Uint8Array(cols * rows)
      const tried = new Set<number>()
      for (const route of world.routes) {
        for (const cell of route) {
          if (tried.has(cell)) continue
          tried.add(cell)
          const x = cell % cols
          const y = (cell - x) / cols
          const burning = checkBonus(world, offered.id, x, y).cells
          for (const c of burning) burnMark[c] = 1
          let value = 0
          for (let i = 0; i < insects.length; i++) {
            if (threat[i] === 0) continue
            const insect = insects[i]!
            if (burnMark[insect.cell] || burnMark[insect.to]) value += threat[i]! * Math.min(insect.hp, cap)
          }
          for (const c of burning) burnMark[c] = 0
          if (value > bestValue) {
            bestValue = value
            best = { type: 'bonus', bonus: offered.id, x, y }
          }
        }
      }
    }
  }
  return best
}

// --- the game ------------------------------------------------------------------------------------------

interface Queued {
  purchase: Purchase
  intended: number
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
  queue: Queued[] = []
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
    copy.retries = null
    return copy
  }

  private enqueue(calm: number): void {
    for (const purchase of this.script.calms[calm] ?? []) this.queue.push({ purchase, intended: calm })
  }

  /**
   * Shops for the calm before wave `calm`: applies every purchase that can be paid for, strictly in
   * order (one that cannot be paid for yet holds back everything after it, so a grow never overtakes
   * the plant it grows). Steps the world once per purchase.
   */
  shop(world: World, calm: number): void {
    this.enqueue(calm)
    while (this.queue.length > 0) {
      const next = this.queue[0]!
      const verdict = checkPurchase(world, next.purchase)
      if (verdict === 'dew') break
      if (verdict !== 'ok') {
        throw new Error(
          `${this.script.name} on ${this.level.id}: cannot ${describePurchase(next.purchase)} before wave ${calm + 1}: ${verdict}`,
        )
      }
      step(world, [next.purchase])
      world.events.length = 0
      if (next.intended !== calm)
        this.retries?.push({ purchase: next.purchase, intended: next.intended, bought: calm })
      this.queue.shift()
    }
  }

  /** The commands of one battle tick: a tail rush, or else one purchase from the waiting list. */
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
      this.rushes += 1
      this.called?.(next, world)
      return [{ type: 'call' }]
    }
    if (this.midWave && this.queue.length > 0) {
      const head = this.queue[0]!
      // Nothing is sold during a fight; anything else the sim refuses for now simply waits.
      if (head.purchase.type !== 'sell' && checkPurchase(world, head.purchase) === 'ok') {
        this.queue.shift()
        // Bought during wave n: too late for the calm before it, so it counts as the calm after.
        this.retries?.push({ purchase: head.purchase, intended: head.intended, bought: world.wave + 1 })
        return [head.purchase]
      }
    }
    return NO_COMMANDS
  }
}

const NO_COMMANDS: Command[] = []

/** Plays `level` with `script` to the end. Throws when the script asks for something illegal. */
export function play(level: LevelDef, script: BuildScript, options: PlayOptions = {}): Outcome {
  const hpScale = options.hpScale ?? 1
  if (hpScale === 1) return playGame(level, script, options)
  // The sim reads insect numbers live, so scaling them between games is allowed; put them back after.
  const ids = Object.keys(INSECTS) as InsectId[]
  const before = ids.map((id) => INSECTS[id].hp)
  try {
    for (const id of ids) INSECTS[id].hp *= hpScale
    return playGame(level, script, options)
  } finally {
    ids.forEach((id, i) => (INSECTS[id].hp = before[i]!))
  }
}

function playGame(level: LevelDef, script: BuildScript, options: PlayOptions): Outcome {
  const played = options.startDew === undefined ? level : { ...level, startDew: options.startDew }
  const world = createWorld(played, options.seed ?? 1)
  const scripted = options.drops ? options.drops.slice().sort((a, b) => a.wave - b.wave || a.t - b.t) : null
  const greedy = !scripted && options.bonuses === 'greedy'
  const smart = !scripted && options.bonuses === 'smart' ? createSmartBonus() : null
  const shopper = new Shopper(played, script, options)

  const callTicks: number[] = []
  const waves: WaveReport[] = []
  const insectWave = new Map<number, number>()
  const drops: Drop[] = []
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
        shopper.shop(world, world.wave)
      }
      startWave(world.wave)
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
        drop = greedyBonus(world)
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
    step(world, commands)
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
  for (const left of shopper.queue)
    retries.push({ purchase: left.purchase, intended: left.intended, bought: -1 })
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
  }
}
