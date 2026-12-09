/**
 * Plays a whole level headlessly from a build script: a list of purchases per calm, a policy for
 * bonuses and a policy for calling. The balance gates (gates.ts) are built on this.
 *
 * The bot only shops in calm. "Roots hold" keeps mazes from changing mid-wave anyway, and a bot that
 * never reinforces during a fight is a little weaker than a player, which is the safe side to err on.
 */
import { BONUSES } from '../data/bonuses.ts'
import { INSECTS } from '../data/insects.ts'
import { WAVE_CLEAR_BASE, WAVE_CLEAR_PER_WAVE, secondsToTicks } from '../sim/constants.ts'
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
import type { Command, InsectId, LevelDef, PlantId, World } from '../sim/types.ts'

export type Purchase =
  | { type: 'place'; plant: PlantId; x: number; y: number }
  | { type: 'grow'; x: number; y: number; into: PlantId }
  | { type: 'sell'; x: number; y: number }

export interface BuildScript {
  name: string
  /** calms[n] holds what is bought, in order, in the calm before wave n (0-based). */
  calms: Purchase[][]
}

export type BonusPolicy = 'none' | 'greedy'

export interface PlayOptions {
  bonuses?: BonusPolicy
  /** Call the next wave as soon as the sim allows a rush. Default false: always call from calm. */
  rush?: boolean
  seed?: number
  /** Play with this much starting dew instead of the level's (for the walls-only budget). */
  startDew?: number
  /** Multiplies every insect's hp for this game only. */
  hpScale?: number
}

export interface WaveReport {
  /** Dew left in the bank when the wave was called, after that calm's shopping. */
  dewBanked: number
  /** Ticks from its call until its last insect was gone. */
  ticks: number
  kills: number
  leaks: number
  /**
   * False when the wave "trickled": at the tick its latest-starting group began, nothing was alive and
   * no earlier group was still spawning. True for waves whose groups all start together.
   */
  overlapped: boolean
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

interface WaveTrack {
  callTick: number
  /** Tick on which the latest-starting group begins, or -1 when every group starts together. */
  lastGroupTick: number
  /** Tick of the last spawn among the groups that start before the latest one. */
  earlierSpawnsUntil: number
  kills: number
  leaks: number
}

function trackWave(level: LevelDef, wave: number, callTick: number): WaveTrack {
  const groups = level.waves[wave]!.groups
  let lastDelay = 0
  for (const g of groups) lastDelay = Math.max(lastDelay, g.delay)
  let firstDelay = lastDelay
  for (const g of groups) firstDelay = Math.min(firstDelay, g.delay)
  let earlierSpawnsUntil = -1
  for (const g of groups) {
    if (g.delay === lastDelay) continue
    const delay = g.delay > 0 ? secondsToTicks(g.delay) : 0
    const spacing = g.spacing > 0 ? secondsToTicks(g.spacing) : 0
    earlierSpawnsUntil = Math.max(earlierSpawnsUntil, callTick + delay + (g.count - 1) * spacing)
  }
  return {
    callTick,
    lastGroupTick: lastDelay > firstDelay ? callTick + secondsToTicks(lastDelay) : -1,
    earlierSpawnsUntil,
    kills: 0,
    leaks: 0,
  }
}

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
  const greedy = options.bonuses === 'greedy'
  const rush = options.rush === true

  const queue: Queued[] = []
  const retries: Retry[] = []
  const tracks: (WaveTrack | undefined)[] = []
  const waves: WaveReport[] = []
  const insectWave = new Map<number, number>()
  let fightTicks = 0
  let wavesCleared = 0
  let lostInWave = -1
  let shopped = -1

  const shop = (calm: number) => {
    for (const purchase of script.calms[calm] ?? []) queue.push({ purchase, intended: calm })
    // Strictly in order: a purchase that cannot be paid for yet holds back everything after it, so a
    // grow never overtakes the plant it grows.
    while (queue.length > 0) {
      const next = queue[0]!
      const verdict = checkPurchase(world, next.purchase)
      if (verdict === 'dew') break
      if (verdict !== 'ok') {
        throw new Error(
          `${script.name} on ${level.id}: cannot ${describePurchase(next.purchase)} before wave ${calm + 1}: ${verdict}`,
        )
      }
      step(world, [next.purchase])
      world.events.length = 0
      if (next.intended !== calm)
        retries.push({ purchase: next.purchase, intended: next.intended, bought: calm })
      queue.shift()
    }
  }

  const startWave = (wave: number) => {
    tracks[wave] = trackWave(level, wave, world.tick)
    waves[wave] = { dewBanked: world.dew, ticks: 0, kills: 0, leaks: 0, overlapped: true }
  }

  while (world.phase !== 'won' && world.phase !== 'lost') {
    if (world.tick > MAX_TICKS)
      throw new Error(`${script.name} on ${level.id}: no end after ${MAX_TICKS} ticks`)
    const commands: Command[] = []
    if (world.phase === 'calm') {
      if (shopped !== world.wave) {
        shopped = world.wave
        shop(world.wave)
      }
      startWave(world.wave)
      commands.push({ type: 'call' })
    } else {
      if (rush && checkCall(world).ok) {
        startWave(world.wave + 1)
        commands.push({ type: 'call' })
      }
      if (greedy && world.tick % GREEDY_EVERY === 0) {
        const drop = greedyBonus(world)
        if (drop) commands.push(drop)
      }
      // The trickle check, taken just before the latest group's first insect appears.
      for (let w = 0; w < tracks.length; w++) {
        const track = tracks[w]
        if (!track || track.lastGroupTick !== world.tick) continue
        let alive = 0
        for (const insect of world.insects) if (insect.wave === w) alive += 1
        waves[w]!.overlapped = alive > 0 || track.earlierSpawnsUntil >= world.tick
      }
    }

    // Every pass of this loop is a battle tick: a call from calm already fights its first tick.
    step(world, commands)
    fightTicks += 1
    for (const event of world.events) {
      if (event.type === 'spawned') {
        // Remember its wave for the per-wave tallies (with rushes, two waves share the field).
        const insect = world.insects.find((i) => i.id === event.insect)
        insectWave.set(event.insect, insect ? insect.wave : world.wave)
      } else if (event.type === 'died' || event.type === 'bite') {
        const report = waves[insectWave.get(event.insect) ?? world.wave]
        if (report) {
          if (event.type === 'died') report.kills += 1
          else report.leaks += 1
        }
      } else if (event.type === 'waveCleared') {
        waves[event.wave]!.ticks = world.tick - tracks[event.wave]!.callTick
        wavesCleared += 1
      } else if (event.type === 'lost') {
        lostInWave = event.wave
      }
    }
    world.events.length = 0
  }

  for (const left of queue) retries.push({ purchase: left.purchase, intended: left.intended, bought: -1 })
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
    retries,
    hash: hashWorld(world),
  }
}
