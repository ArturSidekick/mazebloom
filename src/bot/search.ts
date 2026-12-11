/**
 * A simple hill-climbing search for strong builds, used by `npm run balance -- --search <level>` to look
 * for dominant strategies the gates miss. Seeded: the same options always find the same build.
 *
 * A candidate is an ordered shopping list. The bot buys it front to back as soon as each item can be
 * paid for (play.ts retries unaffordable purchases in order), so the list fixes the layout and the
 * priorities and the economy fixes the timing. An item plants (`place`) or raises a plant an earlier item
 * planted by one tier (`upgrade`), up to the level's cap; on a level capped at tier 1 the search never
 * proposes an upgrade and draws exactly the random numbers it drew before upgrades existed.
 *
 * The adversary of gate G1 is searched with everything an experienced player does (play.ts, Tactics):
 * the list is bought during fights too, the tail-rush threshold is part of the candidate, and so is a
 * schedule of hand-timed bonus drops. A bonus policy only ever plays the fight in front of it; a
 * searched schedule also finds the drop that lets bites through now to buy a plant a wave earlier.
 */
import { checkPlace, checkUpgrade, createWorld, plantCoverage, step, topTier } from '../sim/index.ts'
import { createRng, nextInt, type Rng } from '../sim/rng.ts'
import { TERRAIN_BUILD, type GameDefs, type LevelDef, type PlantId } from '../sim/types.ts'
import {
  play,
  type BonusPolicy,
  type BuildScript,
  type Drop,
  type Outcome,
  type Purchase,
  type Tactics,
} from './play.ts'

export interface SearchOptions {
  iterations: number
  seed?: number
  /** Plants the search may use, any of the tray's (another throws). Default: everything the level offers. */
  plants?: PlantId[]
  /** Only attackers, never on a cell of the default routes and never changing a route length. */
  noMaze?: boolean
  /** The bonus policy every candidate is played with. Default 'none'. Ignored with `hand`. */
  bonuses?: BonusPolicy
  /** A win with at least this many bites left counts as good enough; below it, bites come first. */
  minBites?: number
  /** Shopping list to start from. Default: empty. */
  start?: Purchase[]
  /** Tactics to start from (with `rush`, its rushBelow; with `hand`, its drops). */
  startTactics?: Tactics
  /**
   * Threshold accepting: early on a candidate may be up to this many bites worse than the list it came
   * from and still be taken, shrinking to none by the last iteration. The best list seen is what counts.
   * Default 0, a plain hill climb. A few bites of slack get the climb out of the pits a tight economy
   * digs (one purchase a wave late is a cliff).
   */
  slack?: number
  /** Every candidate buys during fights too (Tactics.midWave). */
  midWave?: boolean
  /** The tail-rush threshold (Tactics.rushBelow, or no rush at all) is searched with the list. */
  rush?: boolean
  /**
   * Hand-timed bonuses: a schedule of drops (wave, tick, cell) is searched together with the list. It
   * starts from startTactics.drops, or else from the drops the `bonuses` policy makes on the start list.
   */
  hand?: boolean
  /** With `hand`: the share of mutations that change the drops instead of the list. Default 0.6. */
  dropShare?: number
  /** With `hand`: leave the list alone and search the drops only (to re-time them after a data change). */
  freezeList?: boolean
  /** Every candidate is played with this much starting dew (the walls-only budget). */
  startDew?: number
  /** Every candidate is played for this many waves only: the opening is what is scored. */
  untilWave?: number
  /** Play by these definitions instead of the shipping DEFS. */
  defs?: GameDefs
}

export interface SearchResult {
  script: BuildScript
  /** How the script is played: what the search was told (midWave) and what it found (rushBelow, drops). */
  tactics: Tactics
  outcome: Outcome
  score: number
  /** Candidates played. */
  games: number
}

type Placement = Extract<Purchase, { type: 'place' }>
type Upgrade = Extract<Purchase, { type: 'upgrade' }>
/** What a searched list may hold. */
type Item = Placement | Upgrade

interface Candidate {
  list: Item[]
  /** -1: never rush. */
  rushBelow: number
  drops: Drop[]
}

/**
 * Higher is better. Asked for the strongest build (minBites beyond any apple): bites first, then a
 * little for dew saved and for kills, which is the slope between two bites. Otherwise: first win, then
 * enough bites, then the cheapest build. Losers are ranked by progress.
 */
function scoreOf(outcome: Outcome, minBites: number, opening: boolean): number {
  // An opening that was survived counts like a win: the game was stopped, not lost.
  const finished = outcome.won || (opening && outcome.lostInWave < 0)
  // Fight ticks give a losing list a slope to climb: every extra tick survived is something killed late.
  if (!finished) return outcome.wavesCleared * 100_000 + outcome.kills * 100 + outcome.fightTicks / 100
  if (minBites === Infinity)
    return 10_000_000 + outcome.bitesLeft * 1000 - outcome.dewSpent / 10 + outcome.kills / 100
  if (outcome.bitesLeft < minBites) return 10_000_000 + outcome.bitesLeft * 1000 - outcome.dewSpent
  return 100_000_000 - outcome.dewSpent + outcome.bitesLeft
}

type Cell = { x: number; y: number }

function buildable(level: LevelDef, defs?: GameDefs): Cell[] {
  const world = createWorld(level, 1, defs)
  const cells: Cell[] = []
  for (let c = 0; c < world.cols * world.rows; c++) {
    if (world.terrain[c]! & TERRAIN_BUILD) cells.push({ x: c % world.cols, y: Math.floor(c / world.cols) })
  }
  return cells
}

/**
 * Per plant, the cells where it can do anything for a no-maze build: off the default trails, with a
 * trail cell in its coverage at some tier the level allows. Everywhere else it would stand idle, so the
 * search does not look there.
 */
function besideTheTrail(
  level: LevelDef,
  kinds: PlantId[],
  trail: Set<number>,
  defs?: GameDefs,
): Map<PlantId, Cell[]> {
  const world = createWorld(level, 1, defs)
  const cells = buildable(level, defs).filter((cell) => !trail.has(cell.y * level.cols + cell.x))
  const useful = new Map<PlantId, Cell[]>()
  for (const kind of kinds) {
    const reaches = (cell: Cell) => {
      for (let tier = 1; tier <= topTier(world, kind); tier++) {
        if (plantCoverage(world, kind, cell.x, cell.y, tier).some((c) => trail.has(c))) return true
      }
      return false
    }
    useful.set(kind, cells.filter(reaches))
  }
  return useful
}

/** Cells of the level's default routes, as a set of cell indices. */
export function defaultRouteCells(level: LevelDef, defs?: GameDefs): Set<number> {
  const cells = new Set<number>()
  for (const route of createWorld(level, 1, defs).routes) for (const cell of route) cells.add(cell)
  return cells
}

const RUSH_BELOW = [-1, 0, 1, 2, 3, 5, 8]

/**
 * One change to a list. Rolls 8 and 9 (raise a planted attacker by a tier, take a tier off again) are only
 * drawn where some kind can be upgraded (`tops`: the highest tier of each kind on the level), so a search
 * on a level capped at tier 1 draws the random numbers it always drew.
 */
function mutateList(
  rng: Rng,
  list: Item[],
  cells: Map<PlantId, Cell[]>,
  kinds: PlantId[],
  tops: Map<PlantId, number>,
): Item[] {
  const next = list.slice()
  const upgrades = kinds.some((kind) => (tops.get(kind) ?? 1) > 1)
  const roll = next.length === 0 ? 0 : nextInt(rng, upgrades ? 10 : 8)
  const randomPlacement = (): Placement => {
    const plant = kinds[nextInt(rng, kinds.length)]!
    const where = cells.get(plant)!
    const cell = where[nextInt(rng, where.length)]!
    return { type: 'place', plant, x: cell.x, y: cell.y }
  }
  if (roll === 0 || roll === 1) {
    // Add: a new plant anywhere in the order.
    next.splice(nextInt(rng, next.length + 1), 0, randomPlacement())
  } else if (roll === 2) {
    next.splice(nextInt(rng, next.length), 1)
  } else if (roll === 3) {
    // Reorder: buy one item earlier or later.
    const from = nextInt(rng, next.length)
    const [item] = next.splice(from, 1)
    next.splice(nextInt(rng, next.length + 1), 0, item!)
  } else if (roll === 4) {
    // Change what stands there (an upgrade names a cell, not a kind: it stays).
    const i = nextInt(rng, next.length)
    const item = next[i]!
    const plant = kinds[nextInt(rng, kinds.length)]!
    if (item.type === 'place') next[i] = { ...item, plant }
  } else if (roll === 5) {
    // Move it anywhere, keeping its place in the order.
    const i = nextInt(rng, next.length)
    const item = next[i]!
    if (item.type === 'place') {
      const where = cells.get(item.plant)!
      const cell = where[nextInt(rng, where.length)]!
      next[i] = { ...item, x: cell.x, y: cell.y }
    }
  } else if (roll === 6) {
    // Nudge it one cell over.
    const i = nextInt(rng, next.length)
    const dx = [0, 1, 0, -1][nextInt(rng, 4)]!
    const dy = dx === 0 ? (nextInt(rng, 2) === 0 ? -1 : 1) : 0
    next[i] = { ...next[i]!, x: next[i]!.x + dx, y: next[i]!.y + dy }
  } else if (roll === 8) {
    // Raise a planted attacker by one tier, somewhere after it in the order.
    const raisable = next.flatMap((item, i) => {
      if (item.type !== 'place' || (tops.get(item.plant) ?? 1) <= 1) return []
      const raised = next.filter((u) => u.type === 'upgrade' && u.x === item.x && u.y === item.y).length
      return raised + 1 < tops.get(item.plant)! ? [i] : []
    })
    if (raisable.length > 0) {
      const i = raisable[nextInt(rng, raisable.length)]!
      const { x, y } = next[i]!
      next.splice(i + 1 + nextInt(rng, next.length - i), 0, { type: 'upgrade', x, y })
    }
  } else if (roll === 9) {
    // Take a tier off again.
    const raised = next.flatMap((item, i) => (item.type === 'upgrade' ? [i] : []))
    if (raised.length > 0) next.splice(raised[nextInt(rng, raised.length)]!, 1)
  } else if (next.length >= 2) {
    // Swap two neighbours in the buying order.
    const i = nextInt(rng, next.length - 1)
    const first = next[i]!
    next[i] = next[i + 1]!
    next[i + 1] = first
  }
  return next
}

/** Ticks a drop is moved by: from a tenth of a second to five seconds. */
const SHIFTS = [6, 12, 30, 60, 120, 300]
/** A new drop lands somewhere in the first forty seconds of its wave. */
const DROP_WINDOW = 2400

function mutateDrops(rng: Rng, drops: Drop[], level: LevelDef): Drop[] {
  const next = drops.map((d) => ({ ...d }))
  const offered = level.bonuses.map((b) => b.id)
  if (offered.length === 0) return next
  const roll = next.length === 0 ? 5 : nextInt(rng, 8)
  const pick = () => next[nextInt(rng, next.length)]!
  if (roll === 0 || roll === 1) {
    // Earlier or later.
    const d = pick()
    const by = SHIFTS[nextInt(rng, SHIFTS.length)]!
    d.t = Math.max(1, d.t + (nextInt(rng, 2) === 0 ? -by : by))
  } else if (roll === 2) {
    // One cell over.
    const d = pick()
    const dx = [0, 1, 0, -1][nextInt(rng, 4)]!
    const dy = dx === 0 ? (nextInt(rng, 2) === 0 ? -1 : 1) : 0
    d.x = Math.min(level.cols - 1, Math.max(0, d.x + dx))
    d.y = Math.min(level.rows - 1, Math.max(0, d.y + dy))
  } else if (roll === 3) {
    const d = pick()
    d.x = nextInt(rng, level.cols)
    d.y = nextInt(rng, level.rows)
  } else if (roll === 4) {
    pick().bonus = offered[nextInt(rng, offered.length)]!
  } else if (roll === 5) {
    next.push({
      wave: nextInt(rng, level.waves.length),
      t: 1 + nextInt(rng, DROP_WINDOW),
      bonus: offered[nextInt(rng, offered.length)]!,
      x: nextInt(rng, level.cols),
      y: nextInt(rng, level.rows),
    })
  } else if (roll === 6) {
    next.splice(nextInt(rng, next.length), 1)
  } else {
    // Another wave.
    const d = pick()
    d.wave = Math.min(level.waves.length - 1, Math.max(0, d.wave + (nextInt(rng, 2) === 0 ? -1 : 1)))
    d.t = 1 + nextInt(rng, DROP_WINDOW)
  }
  return next
}

/** The whole list in the first calm: play() buys it in order as the dew comes in. */
function asScript(list: Item[]): BuildScript {
  return { name: 'search', calms: [list] }
}

export function search(level: LevelDef, options: SearchOptions): SearchResult {
  const rng = createRng(options.seed ?? 1)
  const minBites = options.minBites ?? 1
  const offered = options.plants ?? level.plants
  // Any plant of the tray may be listed, and only those: the sim refuses the rest, so a search told to
  // use one would play nothing but refusals and report the empty list as its best.
  const outside = offered.filter((id) => !level.plants.includes(id))
  if (outside.length > 0) {
    throw new Error(
      `search: ${outside.join(', ')} not in the tray of ${level.id} (${level.plants.join(', ')})`,
    )
  }
  const { defs } = options
  const plain = createWorld(level, 1, defs)
  const trail = options.noMaze ? defaultRouteCells(level, defs) : new Set<number>()
  const everywhere = buildable(level, defs)
  const beside = options.noMaze ? besideTheTrail(level, offered, trail, defs) : new Map<PlantId, Cell[]>()
  // A plant with no useful cell at all (a level whose trails hug rock and water) is left out.
  const kinds = options.noMaze
    ? offered.filter((id) => !plain.defs.plants[id].wall && beside.get(id)!.length > 0)
    : offered
  const cells = new Map<PlantId, Cell[]>(kinds.map((id) => [id, beside.get(id) ?? everywhere]))
  const tops = new Map<PlantId, number>(kinds.map((id) => [id, topTier(plain, id)]))
  // A placement the search may not make has no cells to move to: refuse it here, by name, rather than
  // fail on the first mutation that picks it.
  const foreign = (options.start ?? []).find((p) => p.type === 'place' && !cells.has(p.plant))
  if (foreign?.type === 'place') {
    throw new Error(
      `search: the start list places ${foreign.plant}, which this search does not place (see --plants; ` +
        'a no-maze search also leaves out walls and plants with no useful cell)',
    )
  }
  const defaultLengths = JSON.stringify(plain.routes.map((route) => route.length - 1))
  const hand = options.hand === true
  const dropShare = options.dropShare ?? 0.6

  /**
   * Legal in order on a world with dew to spare; a no-maze list never changes a route on the way. An
   * upgrade names a cell an earlier item planted.
   */
  const legal = (list: Item[]): boolean => {
    const seen = new Set<number>()
    for (const p of list) {
      const cell = p.y * level.cols + p.x
      if (p.type === 'upgrade') {
        if (!seen.has(cell)) return false
        continue
      }
      // A nudge can push a plant onto the trail, which a no-maze build may not touch.
      if (seen.has(cell) || trail.has(cell)) return false
      seen.add(cell)
    }
    const world = createWorld({ ...level, startDew: 1_000_000 }, 1, defs)
    for (const p of list) {
      const ok =
        p.type === 'place' ? checkPlace(world, p.plant, p.x, p.y).ok : checkUpgrade(world, p.x, p.y).ok
      if (!ok) return false
      step(world, [p])
      world.events.length = 0
      // Purchases arrive one at a time, so every state on the way has to keep the lengths too.
      if (options.noMaze && JSON.stringify(world.routes.map((r) => r.length - 1)) !== defaultLengths)
        return false
    }
    return true
  }

  const tacticsOf = (c: Candidate): Tactics => {
    const tactics: Tactics = {}
    if (options.midWave) tactics.midWave = true
    if (c.rushBelow >= 0) tactics.rushBelow = c.rushBelow
    if (hand) tactics.drops = c.drops
    return tactics
  }

  const tryPlay = (c: Candidate): Outcome | null => {
    if (!legal(c.list)) return null
    try {
      return play(level, asScript(c.list), {
        bonuses: options.bonuses ?? 'none',
        startDew: options.startDew,
        untilWave: options.untilWave,
        defs,
        ...tacticsOf(c),
      })
    } catch {
      // A list the sim refuses halfway (a plant that cuts the trail once others stand): not a candidate.
      return null
    }
  }

  const mutate = (c: Candidate): Candidate => {
    if (hand && (options.freezeList || nextInt(rng, 1000) < dropShare * 1000)) {
      return { ...c, drops: mutateDrops(rng, c.drops, level) }
    }
    // One mutation in ten of a rushing search moves the rush threshold instead of the list.
    if (options.rush && nextInt(rng, 10) === 0) {
      return { ...c, rushBelow: RUSH_BELOW[nextInt(rng, RUSH_BELOW.length)]! }
    }
    return { ...c, list: mutateList(rng, c.list, cells, kinds, tops) }
  }

  const from = options.startTactics ?? {}
  let best: Candidate = {
    list: (options.start ?? []).filter((p): p is Item => p.type === 'place' || p.type === 'upgrade'),
    rushBelow: options.rush ? (from.rushBelow ?? -1) : -1,
    drops: from.drops ?? [],
  }
  if (hand && !from.drops && legal(best.list)) {
    // No schedule to start from: take the drops the bonus policy makes on the start list.
    const policy = play(level, asScript(best.list), {
      bonuses: options.bonuses ?? 'none',
      startDew: options.startDew,
      untilWave: options.untilWave,
      defs,
      ...tacticsOf({ ...best, drops: [] }),
      drops: undefined,
    })
    best = { ...best, drops: policy.drops }
  }
  let bestOutcome = tryPlay(best)
  if (!bestOutcome) throw new Error('the starting list is not legal')
  const opening = options.untilWave !== undefined
  let bestScore = scoreOf(bestOutcome, minBites, opening)
  let current = best
  let currentScore = bestScore
  let games = 1
  for (let i = 0; i < options.iterations; i++) {
    const candidate = mutate(current)
    const outcome = tryPlay(candidate)
    if (!outcome) continue
    games += 1
    const score = scoreOf(outcome, minBites, opening)
    // Sideways moves are accepted too: they let the climb drift off plateaus. scoreOf counts a bite
    // as 1000, which is what turns the slack into a score.
    const allowed = (options.slack ?? 0) * 1000 * (1 - i / options.iterations)
    if (score >= currentScore - allowed) {
      current = candidate
      currentScore = score
    }
    if (score >= bestScore) {
      best = candidate
      bestOutcome = outcome
      bestScore = score
    }
  }
  // Drop what was never bought and keep only the drops that were made: the rest only confuses whoever
  // reads the result.
  const unbought = new Set(bestOutcome.retries.filter((r) => r.bought === null).map((r) => r.purchase))
  const trimmed: Candidate = {
    ...best,
    list: best.list.filter((p) => !unbought.has(p)),
    drops: hand ? bestOutcome.drops : best.drops,
  }
  const replayed = tryPlay(trimmed)
  const kept = replayed && scoreOf(replayed, minBites, opening) >= bestScore ? trimmed : best
  return {
    script: asScript(kept.list),
    tactics: tacticsOf(kept),
    outcome: kept === trimmed ? replayed! : bestOutcome,
    score: bestScore,
    games,
  }
}

/**
 * A searched shopping list as a script with one entry per calm: every purchase in the calm the bot
 * could first pay for it. This is the form builds.ts registers for a build that shops in calm only; a
 * build with tactics is registered as the flat list it was searched as.
 */
export function asCalms(level: LevelDef, found: SearchResult): BuildScript {
  const calms: Purchase[][] = level.waves.map(() => [])
  const waited = new Map(found.outcome.retries.map((r) => [r.purchase, r.bought]))
  for (const p of found.script.calms[0] ?? []) {
    // Bought during wave n: too late for the calm before it, so it belongs to the calm after. A purchase
    // made during the last wave has no calm after it; it is listed with the last calm. Never: left out.
    const slot = waited.get(p)
    const bought =
      slot === undefined ? 0 : slot === null ? -1 : slot.at === 'calm' ? slot.wave : slot.wave + 1
    const calm = Math.min(bought, calms.length - 1)
    if (calm >= 0) calms[calm]!.push(p)
  }
  while (calms.length > 0 && calms[calms.length - 1]!.length === 0) calms.pop()
  return { name: found.script.name, calms }
}
