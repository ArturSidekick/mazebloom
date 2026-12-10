/**
 * `npm run balance:search` (run.ts --research): the smaller, fixed round of searches that keeps the
 * registry of builds.ts honest (levels.md, "Searched builds"). `npm run balance` never searches; this
 * job does, one seeded round per searched entry, so it is deterministic:
 *
 *   noMazeFound (G1)           the joint search of the header of gates.ts (list, mid-wave buying, a
 *                              tail-rush threshold where the level allows a rush, hand-timed drops;
 *                              smart policy, the 500-bite apple, slack 3) from noMazeFound and from the
 *                              level's strongest exploit sample as found, and the calm-only search
 *                              from an empty list: seeds 1 to 5, 10,000 iterations each
 *   wallsFound (G4)            the walls search (--walls --hand --bonuses greedy) from wallsFound:
 *                              seeds 1 to 5, 20,000 iterations
 *   oneKind.lancegrass (G4)    the Lancegrass search (no bonuses) from it, where gate M does not
 *                              apply (a level whose cap is under 3): seeds 1 to 5, 8,000 iterations
 *
 * Each result is played as its gate plays the entry (a no-maze list by policy and as found, a walls
 * list under every policy with the walls-only budget and as found, a Lancegrass list without bonuses)
 * and compared, line by line of that gate, with the strongest registered game of the same line, by the
 * order "a win over a loss, then more bites". The round fails when a result would fail the gate if it
 * were registered, or does better on some line than the strongest registered game by more than
 * GATES.searchSlackBites; a win where every registered game of the line loses counts as more than the
 * slack, and a loss is never better by bites. Then what it found is registered (builds.ts) and the gates
 * are judged again. It is not part of `npm run check` and not counted by gate T.
 */
import type { LevelDef } from '../sim/types.ts'
import { wallBudget, type Build, type LevelBuilds } from './builds.ts'
import {
  GATES,
  furthest,
  hopelessGamesOf,
  judgeHopeless,
  judgeLance,
  judgeNoMaze,
  limitsOf,
  noMazeGamesOf,
  noMazeSamplesOf,
  result,
  wallSamplesOf,
  type BotRow,
  type GateResult,
  type NoMazeGame,
  type Player,
} from './gates.ts'
import { play, type Outcome } from './play.ts'
import { search, type SearchOptions, type SearchResult } from './search.ts'

/** The fixed round. A smaller one is for a smoke test only and is never a verdict on the registry. */
export interface ResearchRound {
  seeds: readonly number[]
  noMazeIterations: number
  wallsIterations: number
  lanceIterations: number
}

export const RESEARCH_ROUND: ResearchRound = {
  seeds: [1, 2, 3, 4, 5],
  noMazeIterations: 10_000,
  wallsIterations: 20_000,
  lanceIterations: 8_000,
}

/** The searched apple and the climb's slack of every adversary search of the header of gates.ts. */
const SEARCHED_APPLE = 500
const CLIMB_SLACK = 3

/** The entries the round searches. */
export type Searched = 'noMazeFound' | 'wallsFound' | 'oneKind.lancegrass'

export interface ResearchSearch {
  entry: Searched
  /** What it is, for the report: the search, where it starts, its seed. */
  label: string
  options: SearchOptions
}

/** The exploit sample whose game as found got furthest; null where no sample carries drops. */
export function strongestExploit(level: LevelDef, builds: LevelBuilds): Build | null {
  let best: { build: Build; outcome: Outcome } | null = null
  for (const build of builds.exploits ?? []) {
    if (!build.tactics?.drops) continue
    const outcome = play(level, build.script, build.tactics)
    if (best === null || furthest(best.outcome, outcome) !== best.outcome) best = { build, outcome }
  }
  return best?.build ?? null
}

/** Every search of the round on one level, in the order they are run. */
export function researchSearches(
  level: LevelDef,
  builds: LevelBuilds,
  round: ResearchRound = RESEARCH_ROUND,
): ResearchSearch[] {
  const out: ResearchSearch[] = []
  const adversary = { minBites: Infinity, slack: CLIMB_SLACK }
  const from = (build: Build) => ({ start: build.script.calms.flat(), startTactics: build.tactics })

  const exploit = strongestExploit(level, builds)
  const starts: [string, Build][] = [['noMazeFound', builds.noMazeFound]]
  if (exploit) starts.push([exploit.script.name, exploit])
  for (const [name, build] of starts) {
    for (const seed of round.seeds) {
      out.push({
        entry: 'noMazeFound',
        label: `joint no-maze search from ${name}, seed ${seed}`,
        options: {
          ...adversary,
          ...from(build),
          iterations: round.noMazeIterations,
          seed,
          noMaze: true,
          bonuses: 'smart',
          midWave: true,
          rush: level.allowRush,
          hand: true,
        },
      })
    }
  }
  for (const seed of round.seeds) {
    out.push({
      entry: 'noMazeFound',
      label: `calm-only no-maze search from an empty list, seed ${seed}`,
      options: {
        ...adversary,
        iterations: round.noMazeIterations,
        seed,
        noMaze: true,
        bonuses: 'smart',
        hand: true,
      },
    })
  }
  if (builds.wallsFound) {
    for (const seed of round.seeds) {
      out.push({
        entry: 'wallsFound',
        label: `walls search from wallsFound, seed ${seed}`,
        options: {
          ...adversary,
          ...from(builds.wallsFound),
          iterations: round.wallsIterations,
          seed,
          plants: ['bramblet'],
          bonuses: 'greedy',
          hand: true,
          startDew: wallBudget(level),
          untilWave: GATES.hopelessByWave,
        },
      })
    }
  }
  const lance = builds.oneKind?.lancegrass
  // Where the cap reaches tier 3, gate M judges every kind alone (slice 3) and takes this search's place.
  if (lance && level.maxTier !== 3) {
    for (const seed of round.seeds) {
      out.push({
        entry: 'oneKind.lancegrass',
        label: `Lancegrass search from oneKind.lancegrass, seed ${seed}`,
        options: {
          ...adversary,
          ...from(lance),
          iterations: round.lanceIterations,
          seed,
          plants: ['bramblet', 'lancegrass'],
          bonuses: 'none',
        },
      })
    }
  }
  return out
}

/**
 * How many bites `found` keeps over `best`, the strongest registered game of its line: Infinity for a
 * win where the registered game loses (or where there is none), and 0 for a loss, which is never better
 * by bites.
 */
export function bitesBetter(found: Outcome, best: Outcome | null): number {
  if (!found.won) return 0
  if (best === null || !best.won) return Infinity
  return found.bitesLeft - best.bitesLeft
}

/** One line of a gate: the result's games on it against the registered games on it. */
export interface LineVerdict {
  line: string
  ok: boolean
  detail: string
}

function strongestRow(rows: BotRow[]): BotRow | null {
  let best: BotRow | null = null
  for (const row of rows)
    if (best === null || furthest(best.outcome, row.outcome) !== best.outcome) best = row
  return best
}

/** The result's strongest game of a line may beat the registered one by GATES.searchSlackBites at most. */
export function compareLine(line: string, found: BotRow[], registered: BotRow[]): LineVerdict {
  const mine = strongestRow(found)
  const theirs = strongestRow(registered)
  if (mine === null) return { line, ok: true, detail: 'the result played no game on this line' }
  const better = bitesBetter(mine.outcome, theirs?.outcome ?? null)
  const was =
    theirs === null ? 'no registered game' : `registered best ${theirs.bot}: ${result(theirs.outcome)}`
  return {
    line,
    ok: better <= GATES.searchSlackBites,
    detail: `${mine.bot}: ${result(mine.outcome)}; ${was}${
      better > GATES.searchSlackBites
        ? better === Infinity
          ? ' (a win where every registered game loses)'
          : ` (${better} bites better, more than ${GATES.searchSlackBites})`
        : ''
    }`,
  }
}

/** What one search found and how it fares against the registry: its gate lines and its comparisons. */
export interface ResearchVerdict {
  search: ResearchSearch
  found: SearchResult
  /** The gate's lines with the result registered beside the registry. */
  gates: GateResult[]
  lines: LineVerdict[]
  ok: boolean
}

/** The registered games and the reasonable game a level's round compares with, played once. */
export interface Registry {
  reasonable: Outcome
  noMaze: NoMazeGame[]
  walls: BotRow[]
  lance: BotRow[]
}

/** A player that keeps no rows: the research round's games are not a balance report. */
const quiet =
  (level: LevelDef): Player =>
  (_bot, script, options) =>
    play(level, script, options)

export function registryOf(level: LevelDef, builds: LevelBuilds): Registry {
  const player = quiet(level)
  const startDew = wallBudget(level)
  const lance = builds.oneKind?.lancegrass
  return {
    reasonable: play(level, builds.reasonable.script),
    noMaze: noMazeSamplesOf(builds).flatMap((b) => noMazeGamesOf(level, b, player)),
    walls: wallSamplesOf(builds).flatMap((b) => hopelessGamesOf(b, { startDew }, player)),
    lance: lance ? [{ bot: lance.script.name, outcome: play(level, lance.script) }] : [],
  }
}

/** Judges one search's result as its gate plays the entry, line by line against the registry. */
export function judgeFound(
  level: LevelDef,
  registry: Registry,
  searched: ResearchSearch,
  found: SearchResult,
): ResearchVerdict {
  const player = quiet(level)
  const script = { ...found.script, name: 'found' }
  const build: Build = {
    kind:
      searched.entry === 'noMazeFound' ? 'noMaze' : searched.entry === 'wallsFound' ? 'wallsOnly' : 'oneKind',
    script,
    routes: [],
    tactics: found.tactics,
  }
  let gates: GateResult[]
  let lines: LineVerdict[]
  if (searched.entry === 'noMazeFound') {
    const limits = limitsOf(level)
    const mine = noMazeGamesOf(level, build, player)
    gates = judgeNoMaze(limits, [...registry.noMaze, ...mine], registry.reasonable)
    const by = (games: NoMazeGame[], asFound: boolean | null) =>
      games.filter((g) => asFound === null || g.asFound === asFound)
    lines = [
      compareLine('G1 by policy', by(mine, false), by(registry.noMaze, false)),
      compareLine('G1 as found', by(mine, true), by(registry.noMaze, true)),
    ]
    if (limits.noMazeBehind) lines.push(compareLine('G1 behind', mine, registry.noMaze))
  } else if (searched.entry === 'wallsFound') {
    const mine = hopelessGamesOf(build, { startDew: wallBudget(level) }, player)
    gates = [judgeHopeless('found', mine)]
    lines = [compareLine(`G4 walls-only loses by wave ${GATES.hopelessByWave}`, mine, registry.walls)]
  } else {
    const mine = [{ bot: 'found', outcome: play(level, script) }]
    gates = [judgeLance(mine[0]!.outcome, registry.reasonable)]
    lines = [compareLine('G4 oneKind.lancegrass', mine, registry.lance)]
  }
  const ok = gates.every((g) => g.ok) && lines.every((l) => l.ok)
  return { search: searched, found, gates, lines, ok }
}

/** Runs the round on one level; `heard` is told each verdict as it comes (the round takes long). */
export function research(
  level: LevelDef,
  builds: LevelBuilds,
  round: ResearchRound = RESEARCH_ROUND,
  heard?: (verdict: ResearchVerdict) => void,
): ResearchVerdict[] {
  const registry = registryOf(level, builds)
  const searched = { ...level, appleBites: SEARCHED_APPLE }
  return researchSearches(level, builds, round).map((s) => {
    const verdict = judgeFound(level, registry, s, search(searched, s.options))
    heard?.(verdict)
    return verdict
  })
}
