/**
 * A simple hill-climbing search for strong builds, used by `npm run balance -- --search <level>` to look
 * for dominant strategies the gates miss. Seeded: the same options always find the same build.
 *
 * A candidate is an ordered shopping list. The bot buys it front to back as soon as each item can be
 * paid for (play.ts retries unaffordable purchases in order), so the list fixes the layout and the
 * priorities and the economy fixes the timing.
 */
import { PLANTS } from '../data/plants.ts'
import { checkPlace, createWorld, plantCoverage, step } from '../sim/index.ts'
import { createRng, nextInt, type Rng } from '../sim/rng.ts'
import { TERRAIN_BUILD, type LevelDef, type PlantId, type World } from '../sim/types.ts'
import { play, type BonusPolicy, type BuildScript, type Outcome, type Purchase } from './play.ts'

export interface SearchOptions {
  iterations: number
  seed?: number
  /** Plants the search may use. Default: everything the level offers. */
  plants?: PlantId[]
  /** Only attackers, never on a cell of the default routes and never changing a route length. */
  noMaze?: boolean
  /** The bonus policy every candidate is played with. Default 'none'. */
  bonuses?: BonusPolicy
  /** A win with at least this many bites left counts as good enough; below it, bites come first. */
  minBites?: number
  /** Shopping list to start from. Default: empty. */
  start?: Purchase[]
  /**
   * Threshold accepting: early on a candidate may be up to this many bites worse than the list it came
   * from and still be taken, shrinking to none by the last iteration. The best list seen is what counts.
   * Default 0, a plain hill climb. A few bites of slack get the climb out of the pits a tight economy
   * digs (one purchase a wave late is a cliff).
   */
  slack?: number
}

export interface SearchResult {
  script: BuildScript
  outcome: Outcome
  score: number
  /** Candidates played. */
  games: number
}

type Placement = Extract<Purchase, { type: 'place' }>

/** Higher is better: first win, then enough bites, then the cheapest build. Losers are ranked by progress. */
function scoreOf(outcome: Outcome, minBites: number): number {
  // Fight ticks give a losing list a slope to climb: every extra tick survived is something killed late.
  if (!outcome.won) return outcome.wavesCleared * 100_000 + outcome.kills * 100 + outcome.fightTicks / 100
  if (outcome.bitesLeft < minBites) return 10_000_000 + outcome.bitesLeft * 1000 - outcome.dewSpent
  return 100_000_000 - outcome.dewSpent + outcome.bitesLeft
}

type Cell = { x: number; y: number }

function buildable(level: LevelDef): Cell[] {
  const world = createWorld(level)
  const cells: Cell[] = []
  for (let c = 0; c < world.cols * world.rows; c++) {
    if (world.terrain[c]! & TERRAIN_BUILD) cells.push({ x: c % world.cols, y: Math.floor(c / world.cols) })
  }
  return cells
}

/**
 * Per plant, the cells where it can do anything for a no-maze build: off the default trails, with a
 * trail cell in its coverage. Everywhere else it would stand idle, so the search does not look there.
 */
function besideTheTrail(level: LevelDef, kinds: PlantId[], trail: Set<number>): Map<PlantId, Cell[]> {
  const world = createWorld(level)
  const cells = buildable(level).filter((cell) => !trail.has(cell.y * level.cols + cell.x))
  const useful = new Map<PlantId, Cell[]>()
  for (const kind of kinds) {
    useful.set(
      kind,
      cells.filter((cell) => plantCoverage(world, kind, cell.x, cell.y).some((c) => trail.has(c))),
    )
  }
  return useful
}

/** Cells of the level's default routes, as a set of cell indices. */
export function defaultRouteCells(level: LevelDef): Set<number> {
  const cells = new Set<number>()
  for (const route of createWorld(level).routes) for (const cell of route) cells.add(cell)
  return cells
}

function mutate(rng: Rng, list: Placement[], cells: Map<PlantId, Cell[]>, kinds: PlantId[]): Placement[] {
  const next = list.slice()
  const roll = next.length === 0 ? 0 : nextInt(rng, 7)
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
    // Change what stands there.
    const i = nextInt(rng, next.length)
    next[i] = { ...next[i]!, plant: kinds[nextInt(rng, kinds.length)]! }
  } else if (roll === 5) {
    // Move it anywhere, keeping its place in the order.
    const i = nextInt(rng, next.length)
    const where = cells.get(next[i]!.plant)!
    const cell = where[nextInt(rng, where.length)]!
    next[i] = { ...next[i]!, x: cell.x, y: cell.y }
  } else {
    // Nudge it one cell over.
    const i = nextInt(rng, next.length)
    const dx = [0, 1, 0, -1][nextInt(rng, 4)]!
    const dy = dx === 0 ? (nextInt(rng, 2) === 0 ? -1 : 1) : 0
    next[i] = { ...next[i]!, x: next[i]!.x + dx, y: next[i]!.y + dy }
  }
  return next
}

/** The whole list in the first calm: play() buys it in order as the dew comes in. */
function asScript(list: Placement[]): BuildScript {
  return { name: 'search', calms: [list] }
}

export function search(level: LevelDef, options: SearchOptions): SearchResult {
  const rng = createRng(options.seed ?? 1)
  const minBites = options.minBites ?? 1
  const offered = options.plants ?? level.plants
  const trail = options.noMaze ? defaultRouteCells(level) : new Set<number>()
  const everywhere = buildable(level)
  const beside = options.noMaze ? besideTheTrail(level, offered, trail) : new Map<PlantId, Cell[]>()
  // A plant with no useful cell at all (a level whose trails hug rock and water) is left out.
  const kinds = options.noMaze
    ? offered.filter((id) => !PLANTS[id].wall && beside.get(id)!.length > 0)
    : offered
  const cells = new Map<PlantId, Cell[]>(kinds.map((id) => [id, beside.get(id) ?? everywhere]))
  const routeLengths = (list: Placement[]): string => {
    const world = createWorld({ ...level, startDew: 1_000_000 })
    return JSON.stringify(routesAfter(world, list))
  }
  const defaultLengths = options.noMaze ? routeLengths([]) : ''

  const tryPlay = (list: Placement[]): Outcome | null => {
    const seen = new Set<number>()
    for (const p of list) {
      const cell = p.y * level.cols + p.x
      // A nudge can push a plant onto the trail, which a no-maze build may not touch.
      if (seen.has(cell) || trail.has(cell)) return null
      seen.add(cell)
    }
    try {
      if (options.noMaze && routeLengths(list) !== defaultLengths) return null
      return play(level, asScript(list), { bonuses: options.bonuses ?? 'none' })
    } catch {
      // An illegal list (off the field, on a rock, cutting the trail): not a candidate.
      return null
    }
  }

  let best = (options.start ?? []).filter((p): p is Placement => p.type === 'place')
  let bestOutcome = tryPlay(best)
  if (!bestOutcome) throw new Error('the starting list is not legal')
  let bestScore = scoreOf(bestOutcome, minBites)
  let current = best
  let currentScore = bestScore
  let games = 1
  for (let i = 0; i < options.iterations; i++) {
    const candidate = mutate(rng, current, cells, kinds)
    const outcome = tryPlay(candidate)
    if (!outcome) continue
    games += 1
    const score = scoreOf(outcome, minBites)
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
  // Drop what was never bought: it only confuses whoever reads the result.
  const unbought = new Set(bestOutcome.retries.filter((r) => r.bought < 0).map((r) => r.purchase))
  const trimmed = best.filter((p) => !unbought.has(p))
  const finalOutcome = trimmed.length === best.length ? bestOutcome : (tryPlay(trimmed) ?? bestOutcome)
  return { script: asScript(trimmed), outcome: finalOutcome, score: bestScore, games }
}

/**
 * A searched shopping list as a script with one entry per calm: every purchase in the calm the bot
 * could first pay for it. This is the form builds.ts registers.
 */
export function asCalms(level: LevelDef, found: SearchResult): BuildScript {
  const calms: Purchase[][] = level.waves.map(() => [])
  const waited = new Map(found.outcome.retries.map((r) => [r.purchase, r.bought]))
  for (const p of found.script.calms[0] ?? []) {
    const calm = waited.get(p) ?? 0
    if (calm >= 0) calms[calm]!.push(p)
  }
  while (calms.length > 0 && calms[calms.length - 1]!.length === 0) calms.pop()
  return { name: found.script.name, calms }
}

/** Route step counts after placing the whole list on a world with dew to spare. Throws on an illegal one. */
function routesAfter(world: World, list: Placement[]): number[] {
  for (const p of list) {
    const check = checkPlace(world, p.plant, p.x, p.y)
    if (!check.ok) throw new Error(`cannot place: ${check.reason}`)
    step(world, [p])
    world.events.length = 0
  }
  return world.routes.map((route) => route.length - 1)
}
