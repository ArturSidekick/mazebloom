/**
 * The balance gates. Every level is played by the bots of builds.ts and held to the rules below; a
 * change to the numbers in src/data or src/sim/constants.ts lands only when every gate still passes
 * (`npm run balance`, and gates.test.ts in the unit tests).
 *
 * G1  THE MAZE MUST MATTER. A no-maze build (attackers only, beside the default trails, never changing
 *     a route length; it may upgrade a plant it planted, up to the level's tier cap) is judged on the
 *     hand-authored noMaze, the searched noMazeFound and every named exploit sample, and has two lines
 *     of defence and a margin, printed as three lines:
 *       by policy  Every sample, shopping in calm and also buying mid-wave with a tail rush, under no
 *                  bonuses, the greedy policy and the smart policy, loses or keeps at most
 *                  LEVEL_GATES[id].noMazeBites (First Furrow: it has to lose).
 *       as found   Every sample registered with hand-timed drops, played with them. On a level that
 *                  has to lose by policy it still has to lose; on every other level it keeps FEWER
 *                  than the least a sensible maze may keep (sensibleFloor: the lower end of the G2
 *                  window).
 *       behind     Every one of those games, as found included, ends at least GATES.noMazeBitesBehind
 *                  bites below the reasonable build without bonuses. (Not asked, and not printed,
 *                  where LEVEL_GATES[id].noMazeBehind is off: on First Furrow every game has to lose.)
 *     TICK-EXACT ADVERSARIES ARE JUDGED AGAINST THE SENSIBLE BAND, NOT AGAINST noMazeBites. A script
 *     that drops every bonus on the exact tick and cell a search chose for it is the harshest reading
 *     of an adversary, so it is held to the line that matters: it must never do as well as a sensible
 *     maze may. The tighter line, noMazeBites, is for play by policy. (The second exploit hunt,
 *     December 2026: its lists keep 7 on Twin Burrows and 9 to 10 on the Rockery with their own
 *     drops, and lose in waves 3 to 5 when the drops are left to any of the three policies.)
 *     The gate is also the contract's gate C: one gate, these three lines.
 * G2  A SENSIBLE MAZE WINS, WITH BITES TO SPARE BUT NOT UNTOUCHED, AND CRISP IS EARNED ABOVE IT.
 *       (a) reasonable without bonuses wins with 12 to crispBites - 1 bites left (the window; a level's
 *           LEVEL_GATES[id].reasonableBites may narrow it and never widens it). So the plain build never
 *           earns Crisp.
 *       (b) Crisp can be earned: the level's `crisp` build with its own options, or without one
 *           reasonable under every bonus policy, the best counting, wins with crispBites or more. The
 *           forecasting policy may prove it; the line names the game that got there.
 *       (c) reasonable affords every purchase in the calm it is meant for (no retries).
 *       (d) every tutorial script wins with at least GATES.tutorialBites.
 *     "NOT FOR FREE" IS A NOTE, NOT A GATE, on every level (the owner's ruling, December 2026): the
 *     cheapest maze found that keeps nearly every bite (frugal), and the cheap mazes an exploit hunt
 *     named, are played and printed with what they cost against what the reasonable build spends. The
 *     line reads `note` where a gate reads pass or FAIL, is never counted as a failure and never changes
 *     the exit code; a stale or missing frugal sample is a note as well. It compares a searched optimum
 *     with a hand-made build, and with fixed waves a build that kills everything keeps everything, so
 *     the number is worth watching and not worth failing on.
 * G3  FORGIVING. A player one calm behind (late, with greedy bonuses), and one facing tougher insects
 *     (every wave of a copy of the level at GATES.toughHpScale x hp), still wins.
 * G4  Builds that must not work do not (none, the hand-drawn, the searched and the hunted walls-only
 *     maze, lazy);
 *     Lancegrass alone (oneKind.lancegrass) is not the answer; a second layout wins; Gumweed earns its
 *     cell against every other plant; a level takes two to four minutes of fighting.
 * G5  No dead air: never a long empty field while a wave still has insects to send.
 * G6  Readable: never more insects on the field than a player can follow (Outcome.peakInsects, in every
 *     game of a build meant to win, played without bonuses or with the greedy policy).
 * G7  The curve rises inside each area, by two first-timer measures: the slow learner keeps no more
 *     bites on a later level, and the reasonable build can leave no more of its starting purse unspent
 *     there. Across an area border neither is judged: the first level of an area may be gentler.
 * D3  THE DARE CAN BE EARNED. The level's `dare` build, with its own options (no bonuses or greedy,
 *     never smart: a star a person is meant to earn is not proven by a forecast), wins holding the
 *     Dare, and still does with every insect at GATES.dareHpScale x hp. A level with a Dare and no
 *     dare build fails.
 * D4a THE DARE IS NOT FREE (maxPlants, maxDew). Neither the reasonable run nor the late build with
 *     greedy bonuses wins holding it. (minRushes is judged from slice 5, the abstentions by D4b from
 *     slice 4: until then a level with such a Dare fails here.)
 * L   TIER LINT. No tier step of a plant of the tray pays more per dew than tier 1 (lintTiers of
 *     src/data/tiers.ts, tier-lint.md). A function of the definitions; run.ts prints the whole table.
 * T   WORK. The balance run plays at most LEVEL_GATES[id].games games on the level and makes at most
 *     LEVEL_GATES[id].steps calls of step() (the sum of Outcome.stepped: the games' own ticks and the
 *     smart policy's forecasts on copies). Counted by play() and judged here, with no clock: a slow
 *     machine must not fail a balance gate. A budget is the first measured run plus half again; a
 *     level without one fails, so a new level cannot join the balance run unmeasured.
 *
 * HOW A BUILD THAT SHOULD LOSE IS JUDGED. An exploit hunt (December 2026) beat the first version of
 * these gates with three moves the bot did not have: buying during fights, calling the next wave while
 * the last insects of this one still walk (the rush bonus), and bonuses dropped on a chosen tick and
 * cell. They are Tactics in play.ts now, and every no-maze sample is played
 *   - shopping in calm only, under no bonuses, the greedy policy and the smart policy;
 *   - buying mid-wave and tail-rushing, under the same three;
 *   - with its own hand-timed drops, when it is registered with some ("as found").
 * The first two are play by policy and the strongest of those games is held to noMazeBites; the
 * strongest game as found is held to the sensible band; the strongest of them all to the margin below
 * reasonable (G1 above). The other builds that should lose (none, walls-only, lazy) are judged under
 * the three policies, walls-only also with its own drops.
 * Builds that should WIN are judged shopping in calm, without bonuses and with the greedy policy only:
 * a first-time player is not a forecasting machine. (Crisp alone may be shown by any policy.)
 * "Loses by wave 3" means the apple is gone before wave 4 is called.
 *
 * WHAT THE GATES DO NOT PROVE. noMazeFound, wallsFound, oneKind.lancegrass and frugal are what a seeded search
 * found: lower bounds. Hand-timed drops are tied to the tick; after ANY change to src/data or
 * constants.ts they miss, and a sample that loses then proves nothing: the "as found" line is only as
 * strong as the last time its samples were timed. Every sample with drops carries the game it played
 * (Build.found, won or lost) and gates.test.ts holds it to that game. So after every data change,
 * on every level, search again (at least 5 seeds each, until a round from the best finds nothing):
 *
 *   # the no-maze adversary: from empty, from noMazeFound and from every exploit sample (--rush only
 *   # where the level allows a rush; on a level whose cap allows tiers the list may upgrade, ^x,y)
 *   node src/bot/run.ts --search <level> --no-maze --mid --rush --hand --bonuses smart --min-bites 99 \
 *        --apple 500 --slack 3 --iterations 40000 --seed <n> [--start noMazeFound|<sample name>]
 *   # the same, shopping in calm only (a different optimum: no bounty arrives in time to matter)
 *   node src/bot/run.ts --search <level> --no-maze --hand --bonuses smart --min-bites 99 --apple 500 \
 *        --slack 3 --iterations 40000 --seed <n>
 *   # walls only: the opening it has to lose, with the walls-only budget
 *   node src/bot/run.ts --search <level> --walls --hand --bonuses greedy --min-bites 99 --apple 500 \
 *        --slack 3 --iterations 20000 --seed <n> [--start wallsFound]
 *   # Lancegrass and Bramblets only, mazes allowed, no bonuses
 *   node src/bot/run.ts --search <level> --plants bramblet,lancegrass --bonuses none --min-bites 99 \
 *        --apple 500 --slack 3 --iterations 8000 --seed <n> [--start oneKind.lancegrass]
 *   # what a nearly flawless game costs (the frugal sample of the "not for free" note)
 *   node src/bot/run.ts --search <level> --bonuses none --min-bites 19 --slack 2 --iterations 8000 \
 *        --seed <n> --start reasonable
 *
 * Register the strongest result of each in builds.ts (tactics and the found record and all) and run the
 * gates. A registered sample is re-timed without changing its list by adding
 * --freeze-list --start <sample name>.
 *
 * THE SMALLER ROUND THAT KEEPS THE REGISTRY HONEST: `npm run balance:search` (run.ts --research
 * [--level <id>]; research.ts). One fixed, seeded round per searched entry: for noMazeFound the joint
 * search above from noMazeFound and from the strongest exploit sample as found, and the calm-only one
 * from empty (seeds 1 to 5, 10,000 iterations each); for wallsFound the walls search from it (seeds 1 to
 * 5, 20,000); for oneKind.lancegrass the Lancegrass search from it (seeds 1 to 5, 8,000). Each result is
 * played as its gate plays the entry and compared line by line with the strongest registered game of
 * the line: the round fails when a result would fail the gate, or does better on a line by more than
 * GATES.searchSlackBites bites (a win where every registered game loses is more than the slack; a loss
 * is never better). Then register what it found and judge the gates again. Run it for the levels a
 * change touched, and for every level before a release tag; it is not part of gate T.
 */
import { DEFS } from '../data/defs.ts'
import { lintTiers, minStepCost, tierWorth } from '../data/tiers.ts'
import { TICK_RATE } from '../sim/constants.ts'
import type { Dare, GameDefs, LevelDef, PlantId } from '../sim/types.ts'
import {
  BUILDS,
  checkBuild,
  lateOf,
  lazyOf,
  wallBudget,
  type Build,
  type BuildEntry,
  type LevelBuilds,
  type Played,
} from './builds.ts'
import {
  play,
  type BonusPolicy,
  type BuildScript,
  type Outcome,
  type PlayOptions,
  type Purchase,
  type Tactics,
} from './play.ts'

/** The thresholds, in one place. Bites are out of the level's appleBites (20 on every level). */
export const GATES = {
  /** G1: every no-maze game, as found included, ends at least this many bites below reasonable without bonuses. */
  noMazeBitesBehind: 6,
  /** G1: a sample registered without a rush threshold tail-rushes with this many insects left. */
  tailRushBelow: 2,
  /** G2, a note and not a gate: a game that keeps this many bites without bonuses counts as flawless. */
  frugalBites: 19,
  tutorialBites: 12,
  lateBitesWithBonuses: 4,
  toughHpScale: 1.1,
  toughBites: 8,
  /** Latest wave (1-based) by which a hopeless build must have lost. */
  hopelessByWave: 3,
  /** Lancegrass alone must trail the reasonable build by this many bites, or cost this much more. */
  lanceBitesBehind: 4,
  lanceDewRatio: 1.25,
  /** With a Bramblet in the Gumweed's cell the Rockery build must keep at least this many bites fewer. */
  gumweedBites: 3,
  fightSecondsMin: 100,
  fightSecondsMax: 260,
  /** G5: longest empty field (seconds) while spawns are still due. */
  deadAirSeconds: 6,
  /** G6: most insects on the field at once, in any game a build is meant to win. */
  peakInsects: 45,
  /** G7: the starting purse is cut in steps of this much dew to find what can be left unspent. */
  purseStep: 5,
  /** D3: the dare build still earns the Dare with every insect at this hp scale. */
  dareHpScale: 1.05,
  /**
   * balance:search: a result of its fixed round may win with at most this many bites more than the
   * strongest registered game of the same gate line, on every line; more, and the registry is stale.
   */
  searchSlackBites: 1,
} as const

/** What differs from level to level. */
export interface LevelGates {
  /**
   * G1: most bites a no-maze build may keep when it is played by policy; -1 means it has to lose, and
   * then it has to lose with its own hand-timed drops as well.
   */
  noMazeBites: number
  /** G1: whether every no-maze game also has to end noMazeBitesBehind below reasonable. */
  noMazeBehind: boolean
  /**
   * G2: reasonable without bonuses keeps at least, and at most, this many bites; the window it gives is
   * cut at crispBites - 1 and never starts under 12 (g2Window). The lower end is also the line a
   * no-maze build stays under with its own hand-timed drops (sensibleFloor).
   */
  reasonableBites: [number, number]
  /** G4: whether the level has to register a oneKind.lancegrass and an alternative build. */
  secondAnswer: boolean
  /**
   * T: the most games the balance run may play on this level, and the most step() calls: the first
   * measured run plus half again (workBudget). No default: a level without an entry has none
   * (LevelLimits), and gate T fails there and prints what it measured.
   */
  games: number
  steps: number
}

/**
 * What a level is held to: its own LEVEL_GATES entry, or the strictest reading, which has no budget for
 * gate T (so that a new level cannot join the balance run unmeasured).
 */
export type LevelLimits = Omit<LevelGates, 'games' | 'steps'> & Partial<Pick<LevelGates, 'games' | 'steps'>>

// The windows are the owner's, 12 to crispBites - 1, which is 16 on all three levels (Crisp 17); no level
// narrows it. The budgets of gate T: games and step() calls of the balance pass of slice 0 (the dare
// builds registered), plus half again.
export const LEVEL_GATES: Record<string, LevelGates> = {
  // The tutorial level: nothing but the maze works, and the maze works comfortably.
  // It has Bramblet and Lancegrass only, so "Lancegrass alone" is every build there.
  'first-furrow': {
    noMazeBites: -1,
    noMazeBehind: false,
    reasonableBites: [12, 16],
    secondAnswer: false,
    games: 95,
    steps: 493_062,
  },
  'twin-burrows': {
    noMazeBites: 6,
    noMazeBehind: true,
    reasonableBites: [12, 16],
    secondAnswer: true,
    games: 116,
    steps: 1_654_808,
  },
  rockery: {
    noMazeBites: 8,
    noMazeBehind: true,
    reasonableBites: [12, 16],
    secondAnswer: true,
    games: 153,
    steps: 2_048_726,
  },
}

/**
 * A level without an entry is held to the strictest reading: every no-maze game has to lose, the
 * window is 12 to crispBites - 1, a second answer is asked for, and gate T has no budget.
 */
const DEFAULT_LEVEL_GATES: LevelLimits = {
  noMazeBites: -1,
  noMazeBehind: true,
  reasonableBites: [12, Infinity],
  secondAnswer: true,
}

/** The gates of a level: its own entry, or the strictest reading. */
export function limitsOf(level: LevelDef): LevelLimits {
  return LEVEL_GATES[level.id] ?? DEFAULT_LEVEL_GATES
}

/**
 * The least a sensible maze may keep on a level: the lower end of the G2 window. A no-maze build played
 * as found, with drops timed to the tick, has to keep fewer (where it does not have to lose outright).
 */
export function sensibleFloor(limits: LevelLimits): number {
  return limits.reasonableBites[0]
}

/**
 * G2 (a): the bites the reasonable build may end with. 12 to crispBites - 1, so that the plain build
 * never earns Crisp; a level's reasonableBites may narrow it and never widens it.
 */
export function g2Window(level: LevelDef, limits: LevelLimits): [number, number] {
  return [
    Math.max(limits.reasonableBites[0], DEFAULT_LEVEL_GATES.reasonableBites[0]),
    Math.min(limits.reasonableBites[1], level.crispBites - 1),
  ]
}

/** Every bonus policy: what a build that should lose is judged with. */
export const POLICIES: readonly BonusPolicy[] = ['none', 'greedy', 'smart']

export interface BotRow {
  bot: string
  outcome: Outcome
}

export interface GateResult {
  gate: string
  /** Whether the gate holds. Always true for a note: a note measures and does not judge. */
  ok: boolean
  /**
   * A note is a line of the table that is no gate: printed with `note` where a gate prints pass or FAIL,
   * never a failure and never part of the exit code.
   */
  note?: boolean
  /** What was measured, for the table. */
  detail: string
}

/** One game of a no-maze sample, as G1 looks at it. */
export interface NoMazeGame {
  bot: string
  outcome: Outcome
  /** Played with the sample's own hand-timed drops (true), or with a bonus policy (false). */
  asFound: boolean
}

export interface LevelReport {
  level: LevelDef
  rows: BotRow[]
  gates: GateResult[]
  /** late with greedy bonuses: the slow learner G7 compares across levels. */
  slowLearner: Outcome | null
  /** Dew of the starting purse the reasonable build can leave unspent and still win; -1 if it loses. */
  purseSlack: number
}

/** How a game of a row ended, for the table. */
export function result(o: Outcome): string {
  return o.won ? `won, ${o.bitesLeft} bites left` : `lost in wave ${o.lostInWave + 1}`
}

/** Bites a game ended with: a lost apple has none. */
function bitesKept(o: Outcome): number {
  return o.won ? o.bitesLeft : 0
}

function lostBy(o: Outcome, wave: number): boolean {
  return !o.won && o.lostInWave < wave
}

/** The same script with `plant` wherever a Gumweed is bought (a Gumweed grown from a Bramblet stays one). */
function gumweedAs(script: BuildScript, plant: PlantId): BuildScript {
  const swap = (list: Purchase[]): Purchase[] =>
    list.flatMap((p) => {
      if (p.type === 'place' && p.plant === 'gumweed') return [{ ...p, plant }]
      if (p.type === 'grow' && p.into === 'gumweed')
        return plant === 'bramblet' ? [] : [{ ...p, into: plant }]
      return [p]
    })
  const swapped: BuildScript = {
    name: `${DEFS.plants[plant].name} for Gumweed`,
    calms: script.calms.map(swap),
  }
  if (script.waves) {
    swapped.waves = script.waves.map((w) => ({ onCall: swap(w.onCall), onSpawned: swap(w.onSpawned) }))
  }
  return swapped
}

/**
 * The tactics of an experienced player for `build`: buying mid-wave, and a tail rush where the level
 * has one, at the build's own threshold if it was registered with one.
 */
export function hardTactics(level: LevelDef, build: Build): Tactics {
  const tactics: Tactics = { midWave: true }
  if (level.allowRush) tactics.rushBelow = build.tactics?.rushBelow ?? GATES.tailRushBelow
  return tactics
}

/** Plays one game of a level under a row name: what evaluateLevel and the research round both hand in. */
export type Player = (bot: string, script: BuildScript, options?: PlayOptions) => Outcome

/**
 * The games G1 plays of one no-maze sample: under every policy shopping in calm, under every policy
 * with the tactics of a veteran, and as found when it carries drops of its own.
 */
export function noMazeGamesOf(level: LevelDef, build: Build, player: Player): NoMazeGame[] {
  const games: NoMazeGame[] = []
  const name = build.script.name
  const hard = hardTactics(level, build)
  const hardName = `${name} [mid${hard.rushBelow === undefined ? '' : ', rush'}]`
  for (const bonuses of POLICIES) {
    const plus = bonuses === 'none' ? '' : ` + ${bonuses}`
    games.push({
      bot: `${name}${plus}`,
      outcome: player(`${name}${plus}`, build.script, { bonuses }),
      asFound: false,
    })
    games.push({
      bot: `${hardName}${plus}`,
      outcome: player(`${hardName}${plus}`, build.script, { ...hard, bonuses }),
      asFound: false,
    })
  }
  // Its own tactics, drops and all, exactly as it was found.
  if (build.tactics?.drops) {
    games.push({
      bot: `${name} [as found]`,
      outcome: player(`${name} [as found]`, build.script, build.tactics),
      asFound: true,
    })
  }
  return games
}

/**
 * The games G4 plays of a build that has to lose by wave 3: under every policy, and as found when it
 * carries drops of its own. `options` is how the entry is played (the walls-only budget).
 */
export function hopelessGamesOf(build: Build, options: PlayOptions, player: Player): BotRow[] {
  const name = build.script.name
  const games = POLICIES.map((bonuses) => {
    const bot = bonuses === 'none' ? name : `${name} + ${bonuses}`
    return { bot, outcome: player(bot, build.script, { ...options, bonuses }) }
  })
  if (build.tactics?.drops) {
    const bot = `${name} [as found]`
    games.push({ bot, outcome: player(bot, build.script, { ...options, ...build.tactics }) })
  }
  return games
}

/** The line G4 holds a build that has to lose by wave 3 to, on its games. */
export function judgeHopeless(name: string, games: BotRow[]): GateResult {
  return {
    gate: `G4 ${name} loses by wave ${GATES.hopelessByWave} under every bonus policy`,
    ok: games.every((g) => lostBy(g.outcome, GATES.hopelessByWave)),
    detail: `at best ${result(games.map((g) => g.outcome).reduce(furthest))}`,
  }
}

/** G4's line on Lancegrass alone, against the reasonable game without bonuses. */
export function judgeLance(lance: Outcome, reasonable: Outcome): GateResult {
  const behind = reasonable.bitesLeft - bitesKept(lance)
  const ratio = lance.dewSpent / Math.max(1, reasonable.dewSpent)
  return {
    gate: LANCE_GATE,
    ok: behind >= GATES.lanceBitesBehind || ratio >= GATES.lanceDewRatio,
    detail: `${result(lance)} for ${lance.dewSpent} dew; reasonable ${reasonable.bitesLeft} for ${reasonable.dewSpent}`,
  }
}

const LANCE_GATE = `G4 oneKind.lancegrass keeps ${GATES.lanceBitesBehind} bites fewer than reasonable, or costs ${GATES.lanceDewRatio}x the dew`

/**
 * Every build a level registers, with the entry it is registered under, in the order the scripts were
 * always checked: none, the walls-only samples, the no-maze samples, reasonable, then the rest.
 */
export function registered(builds: LevelBuilds): [BuildEntry, Build][] {
  const out: [BuildEntry, Build][] = [
    ['none', builds.none],
    ['wallsOnly', builds.wallsOnly],
  ]
  if (builds.wallsFound) out.push(['wallsFound', builds.wallsFound])
  for (const b of builds.wallExploits ?? []) out.push(['wallExploits', b])
  if (builds.noMaze) out.push(['noMaze', builds.noMaze])
  out.push(['noMazeFound', builds.noMazeFound])
  for (const b of builds.exploits ?? []) out.push(['exploits', b])
  out.push(['reasonable', builds.reasonable])
  for (const [plant, b] of Object.entries(builds.oneKind ?? {})) {
    if (b) out.push([`oneKind.${plant as PlantId}`, b])
  }
  if (builds.alternative) out.push(['alternative', builds.alternative])
  if (builds.frugal) out.push(['frugal', builds.frugal])
  for (const b of builds.cheapSamples ?? []) out.push(['cheapSamples', b])
  for (const b of builds.tutorial ?? []) out.push(['tutorial', b])
  if (builds.dare) out.push(['dare', builds.dare])
  if (builds.crisp) out.push(['crisp', builds.crisp])
  return out
}

/** The no-maze samples G1 judges: the hand-authored one, the searched one, every exploit. */
export function noMazeSamplesOf(builds: LevelBuilds): Build[] {
  return [...(builds.noMaze ? [builds.noMaze] : []), builds.noMazeFound, ...(builds.exploits ?? [])]
}

/** The walls-only samples G4 judges with the walls-only budget. */
export function wallSamplesOf(builds: LevelBuilds): Build[] {
  return [builds.wallsOnly, ...(builds.wallsFound ? [builds.wallsFound] : []), ...(builds.wallExploits ?? [])]
}

/** The row name of a Played build: its script's name, and the policy it plays when that is not none. */
function playedName(build: Played): string {
  const bonuses = build.options.bonuses ?? 'none'
  return bonuses === 'none' ? build.script.name : `${build.script.name} + ${bonuses}`
}

/** Plays every bot on `level` and judges every gate. Deterministic: the same numbers give the same report. */
export function evaluateLevel(
  level: LevelDef,
  builds: LevelBuilds | undefined = BUILDS[level.id],
): LevelReport {
  if (!builds) throw new Error(`no builds for level "${level.id}"`)
  const limits = limitsOf(level)
  const rows: BotRow[] = []
  const gates: GateResult[] = []
  const gate = (name: string, ok: boolean, detail: string) => gates.push({ gate: name, ok, detail })
  const note = (name: string, detail: string) => gates.push({ gate: name, ok: true, note: true, detail })
  /** Gate T: every game this evaluation plays, and the step() calls they cost. */
  const work = { games: 0, steps: 0 }
  const count = (outcome: Outcome) => {
    work.games += 1
    work.steps += outcome.stepped
  }
  const run: Player = (bot, script, options = {}) => {
    const outcome = play(level, script, options)
    count(outcome)
    rows.push({ bot, outcome })
    return outcome
  }
  const greedy: PlayOptions = { bonuses: 'greedy' }
  const isRockery = level.plants.includes('gumweed')
  const lanceOnly = builds.oneKind?.lancegrass

  // --- the scripts are what they say they are, each held to the entry it is registered under
  const problems = registered(builds).flatMap(([entry, b]) =>
    checkBuild(level, b, entry).map((p) => `${b.script.name}: ${p}`),
  )
  gate(
    'every script is legal and bends the trail as intended',
    problems.length === 0,
    problems.join('; ') || 'ok',
  )
  // An unsound script would throw halfway through a game; there is nothing more to measure.
  if (problems.length > 0) return { level, rows, gates, slowLearner: null, purseSlack: -1 }

  /** Games of builds that are meant to win, without bonuses or with greedy: G6 looks at all of them. */
  const meantToWin: Outcome[] = []
  const winner: Player = (bot, script, options = {}) => {
    const outcome = run(bot, script, options)
    meantToWin.push(outcome)
    return outcome
  }

  // --- G2: the reasonable build, and Crisp above it
  const reasonable = winner('reasonable', builds.reasonable.script)
  const reasonableBonus = winner('reasonable + greedy', builds.reasonable.script, greedy)
  gates.push(judgeWindow(level, limits, reasonable))
  // Crisp may be shown by any policy, the forecast included: the smart run is not a game G6 judges.
  const crispGames: BotRow[] = []
  if (builds.crisp) {
    const crisp = builds.crisp
    const bot = playedName(crisp)
    const player = crisp.options.bonuses === 'smart' ? run : winner
    crispGames.push({ bot, outcome: player(bot, crisp.script, crisp.options) })
  } else {
    crispGames.push(
      { bot: 'reasonable', outcome: reasonable },
      { bot: 'reasonable + greedy', outcome: reasonableBonus },
    )
    const bot = 'reasonable + smart'
    crispGames.push({ bot, outcome: run(bot, builds.reasonable.script, { bonuses: 'smart' }) })
  }
  gates.push(judgeCrisp(level, builds.crisp ? builds.crisp.script.name : 'reasonable', crispGames))
  gate(
    'G2 reasonable affords every purchase in the calm it is meant for',
    reasonable.retries.length === 0,
    reasonable.retries.length === 0 ? 'no retries' : `${reasonable.retries.length} purchases had to wait`,
  )
  for (const tutorial of builds.tutorial ?? []) {
    const outcome = winner(tutorial.script.name, tutorial.script)
    gate(
      `G2 ${tutorial.script.name} wins with at least ${GATES.tutorialBites} bites left`,
      outcome.won && outcome.bitesLeft >= GATES.tutorialBites,
      result(outcome),
    )
  }
  // "Not for free" is a note, not a gate (see the header): what the cheapest known flawless game costs,
  // against what the reasonable build spends. On every level: the window always has a ceiling now.
  const spends = `reasonable spends ${reasonable.dewSpent} for ${bitesKept(reasonable)}`
  const frugalNote = `G2 not for free: the cheapest known game that keeps ${GATES.frugalBites} or more bites without bonuses`
  if (builds.frugal) {
    const frugal = winner(builds.frugal.script.name, builds.frugal.script)
    const flawless = frugal.won && frugal.bitesLeft >= GATES.frugalBites
    note(
      frugalNote,
      flawless
        ? `${frugal.dewSpent} dew for ${frugal.bitesLeft}; ${spends}`
        : `the frugal sample no longer keeps ${GATES.frugalBites} (${result(frugal)}): search it again`,
    )
  } else {
    note(frugalNote, 'no frugal build is registered')
  }
  // Cheap mazes an exploit hunt once named, played on the data as it stands.
  for (const sample of builds.cheapSamples ?? []) {
    const outcome = run(sample.script.name, sample.script)
    note(
      `G2 not for free: ${sample.script.name}, a cheap maze an exploit hunt named`,
      `${outcome.dewSpent} dew, ${result(outcome)}; ${spends}`,
    )
  }

  // --- G3: a slow learner and a tougher swarm
  const late = winner('late + greedy', lateOf(builds.reasonable.script, level.waves.length), greedy)
  gate(
    `G3 late (every purchase one calm later) with greedy bonuses wins with at least ${GATES.lateBitesWithBonuses}`,
    late.won && late.bitesLeft >= GATES.lateBitesWithBonuses,
    result(late),
  )
  const tough = winner(`reasonable, hp x${GATES.toughHpScale}`, builds.reasonable.script, {
    hpScale: GATES.toughHpScale,
  })
  gate(
    `G3 reasonable wins with at least ${GATES.toughBites} when every insect has ${GATES.toughHpScale}x hp`,
    tough.won && tough.bitesLeft >= GATES.toughBites,
    result(tough),
  )

  // --- G1: the maze must matter
  const noMazeGames = noMazeSamplesOf(builds).flatMap((build) => noMazeGamesOf(level, build, run))
  gates.push(...judgeNoMaze(limits, noMazeGames, reasonable))

  // --- G4: builds that must not work
  const hopeless: [Build, PlayOptions][] = [
    [builds.none, {}],
    ...wallSamplesOf(builds).map((b): [Build, PlayOptions] => [b, { startDew: wallBudget(level) }]),
  ]
  for (const [build, options] of hopeless) {
    gates.push(judgeHopeless(build.script.name, hopelessGamesOf(build, options, run)))
  }
  if (!builds.wallsFound) {
    gate(
      `G4 walls-only (search) loses by wave ${GATES.hopelessByWave} under every bonus policy`,
      false,
      'no wallsFound build is registered',
    )
  }
  const lazy = POLICIES.map((bonuses) =>
    run(bonuses === 'none' ? 'lazy' : `lazy + ${bonuses}`, lazyOf(builds.reasonable.script), { bonuses }),
  )
  gate(
    'G4 lazy (the first third of reasonable, then nothing) loses under every bonus policy',
    lazy.every((o) => !o.won),
    `at best ${result(lazy.reduce(furthest))}`,
  )

  // --- G4: more than one answer, and Lancegrass alone is not it
  if (lanceOnly) {
    gates.push(judgeLance(run('oneKind.lancegrass', lanceOnly.script), reasonable))
    // Shown, not gated: the comparison is made without bonuses, as it always was. With them the Shield
    // Bugs a Lancegrass maze cannot stop are exactly what one spray and one match are for.
    run('oneKind.lancegrass + greedy', lanceOnly.script, greedy)
  } else if (limits.secondAnswer) {
    gate(LANCE_GATE, false, 'no oneKind.lancegrass build is registered')
  }
  if (builds.alternative) {
    const alternative = winner('alternative', builds.alternative.script)
    gate('G4 the alternative layout wins', alternative.won, result(alternative))
  } else if (limits.secondAnswer) {
    gate('G4 the alternative layout wins', false, 'no alternative build is registered')
  }
  if (isRockery) {
    // A wall in its cell must cost bites, and no attacker standing there instead may do better: both
    // cost more than the Gumweed does.
    const bare = run('reasonable, Bramblet for Gumweed', gumweedAs(builds.reasonable.script, 'bramblet'))
    const others = (['lancegrass', 'coilvine'] as const)
      .filter((plant) => level.plants.includes(plant))
      .map((plant) => {
        const swapped = gumweedAs(builds.reasonable.script, plant)
        return { plant, outcome: run(`reasonable, ${swapped.name}`, swapped) }
      })
    const beaten = others.filter((o) => bitesKept(o.outcome) > reasonable.bitesLeft)
    gate(
      `G4 Gumweed earns its cell: a Bramblet there keeps at least ${GATES.gumweedBites} bites fewer, and no other plant there keeps more`,
      reasonable.bitesLeft - bitesKept(bare) >= GATES.gumweedBites && beaten.length === 0,
      `Bramblet ${bitesKept(bare)}, ${others.map((o) => `${DEFS.plants[o.plant].name} ${bitesKept(o.outcome)}`).join(', ')}; Gumweed ${reasonable.bitesLeft}`,
    )
  }
  const seconds = reasonable.fightTicks / TICK_RATE
  gate(
    `G4 fight time is ${GATES.fightSecondsMin} to ${GATES.fightSecondsMax} seconds`,
    reasonable.won && seconds >= GATES.fightSecondsMin && seconds <= GATES.fightSecondsMax,
    `${seconds.toFixed(0)} s`,
  )

  // --- D3 and D4a: the Dare can be earned, and is not free
  if (level.dare) {
    let dareGames: DareGames['dare'] = null
    if (builds.dare) {
      const build = builds.dare
      const bot = playedName(build)
      const toughBot = `${bot}, hp x${GATES.dareHpScale}`
      const hpScale = (build.options.hpScale ?? 1) * GATES.dareHpScale
      const plain = { bot, outcome: winner(bot, build.script, build.options) }
      const tough = { bot: toughBot, outcome: winner(toughBot, build.script, { ...build.options, hpScale }) }
      dareGames = { plain, tough }
    }
    gates.push(...judgeDare(level.dare, { dare: dareGames, reasonable, late }))
  }

  // --- G5 and G6: what a fight looks like
  const deadAir = Math.max(reasonable.deadAirTicks, reasonableBonus.deadAirTicks) / TICK_RATE
  gate(
    `G5 no dead air: never more than ${GATES.deadAirSeconds} s of empty field while spawns are due (reasonable)`,
    deadAir <= GATES.deadAirSeconds,
    `${deadAir.toFixed(1)} s`,
  )
  const peak = meantToWin.reduce((n, o) => Math.max(n, o.peakInsects), 0)
  gate(
    `G6 readable: at most ${GATES.peakInsects} insects on the field at once (every build meant to win)`,
    peak <= GATES.peakInsects,
    `${peak}`,
  )

  // --- L: the tiers of the tray
  gates.push(judgeTiers(level.plants, DEFS))

  // --- T: the work this level costs, its last games (the purse slack of G7) included
  const slack = purseSlack(level, builds.reasonable.script, count)
  gates.push(judgeWork(limits, work.games, work.steps))

  return { level, rows, gates, slowLearner: late, purseSlack: slack }
}

/** G2 (a): the reasonable game without bonuses ends inside the window, under Crisp. */
export function judgeWindow(level: LevelDef, limits: LevelLimits, reasonable: Outcome): GateResult {
  const [least, most] = g2Window(level, limits)
  return {
    gate: `G2 reasonable wins with ${least} to ${most} bites left, under Crisp (${level.crispBites})`,
    ok: reasonable.won && reasonable.bitesLeft >= least && reasonable.bitesLeft <= most,
    detail: result(reasonable),
  }
}

/**
 * G2 (b): Crisp can be earned. `games` are the crisp build's games (reasonable under every policy where
 * the level registers no crisp build); the best of them has to win with crispBites or more, and the
 * line names it, so the policy that got there can be read.
 */
export function judgeCrisp(level: LevelDef, build: string, games: BotRow[]): GateResult {
  let best: BotRow | null = null
  for (const game of games) {
    if (best === null || furthest(best.outcome, game.outcome) !== best.outcome) best = game
  }
  const ok = best !== null && best.outcome.won && best.outcome.bitesLeft >= level.crispBites
  return {
    gate: `G2 Crisp can be earned: ${build} wins with at least ${level.crispBites} bites left under some bonus policy`,
    ok,
    detail:
      best === null
        ? 'no game was played'
        : ok
          ? `${best.bot}: ${result(best.outcome)}`
          : `at best ${best.bot}: ${result(best.outcome)}`,
  }
}

/** What D3 and D4a read: the dare build's games (null when none is registered) and the plain games. */
export interface DareGames {
  dare: { plain: BotRow; tough: BotRow } | null
  /** reasonable without bonuses, and late with greedy bonuses: the plain builds D4a holds. */
  reasonable: Outcome
  late: Outcome
}

/** A Dare in the words of the table. */
export function dareWords(dare: Dare): string {
  switch (dare.kind) {
    case 'maxPlants':
      return `at most ${dare.count} ${dare.attackersOnly ? 'attackers' : 'plants'}`
    case 'maxDew':
      return `at most ${dare.amount} dew`
    case 'maxBonuses':
      return `at most ${dare.count} ${dare.bonus ?? 'bonus'} drops`
    case 'neverSell':
      return 'never dig up a plant'
    case 'minRushes':
      return `at least ${dare.count} rushes`
  }
}

/** Won with the Dare held: the Dare star of the run. */
function holds(o: Outcome): boolean {
  return o.won && o.stars.dare
}

/** A game and where its Dare stood at the end. */
function dareDetail(bot: string, o: Outcome): string {
  const status = o.dare ? `, Dare ${o.dare.state} (${o.dare.value} of ${o.dare.limit})` : ''
  return `${bot}: ${result(o)}${status}`
}

/**
 * D3 and D4a on the games of one level. D3: the dare build wins holding the Dare, at its own hp and at
 * GATES.dareHpScale x. D4a (maxPlants, maxDew): neither the reasonable game nor the late game with
 * greedy bonuses wins holding it. A Dare whose "not free" gate lands in a later slice fails here.
 */
export function judgeDare(dare: Dare, games: DareGames): GateResult[] {
  const words = dareWords(dare)
  const d3 = `D3 the Dare (${words}) can be earned: the dare build wins holding it, also at ${GATES.dareHpScale}x hp`
  const out: GateResult[] = []
  if (games.dare === null) {
    out.push({ gate: d3, ok: false, detail: 'no dare build is registered' })
  } else {
    const { plain, tough } = games.dare
    out.push({
      gate: d3,
      ok: holds(plain.outcome) && holds(tough.outcome),
      detail: `${dareDetail(plain.bot, plain.outcome)}; ${dareDetail(tough.bot, tough.outcome)}`,
    })
  }
  const d4 = `D4a the Dare (${words}) is not free: neither reasonable nor late + greedy wins holding it`
  if (dare.kind === 'maxPlants' || dare.kind === 'maxDew') {
    out.push({
      gate: d4,
      ok: !holds(games.reasonable) && !holds(games.late),
      detail: `${dareDetail('reasonable', games.reasonable)}; ${dareDetail('late + greedy', games.late)}`,
    })
  } else {
    // minRushes has its half of D4a from slice 5 on, the abstentions gate D4b from slice 4 on.
    const by = dare.kind === 'minRushes' ? 'D4a with rush windows (slice 5)' : 'D4b (slice 4)'
    out.push({
      gate: `D4 the Dare (${words}) is not free`,
      ok: false,
      detail: `a ${dare.kind} Dare is judged by ${by}, which this harness does not have yet`,
    })
  }
  return out
}

/** Every step above tier 1 of the plants named, with the lint's least price for it. */
function tierSteps(plants: readonly PlantId[], defs: GameDefs) {
  return plants.flatMap((id) => {
    const tiers = defs.plants[id].tiers
    return tiers.slice(1).map((tier, i) => ({
      plant: defs.plants[id].name,
      tier: i + 2,
      cost: tier.cost,
      gain: tierWorth(tier.attack) - tierWorth(tiers[i]!.attack),
      least: minStepCost(tiers[0]!, tiers[i]!.attack, tier.attack),
    }))
  })
}

/** L: no tier step of the plants named pays more per dew than their tier 1 (lintTiers). */
export function judgeTiers(plants: readonly PlantId[], defs: GameDefs): GateResult {
  const problems = plants.flatMap((id) => lintTiers(defs.plants[id].name, defs.plants[id].tiers))
  const steps = tierSteps(plants, defs)
  let detail = problems.join('; ')
  if (problems.length === 0) {
    const tightest = steps.reduce<(typeof steps)[number] | null>(
      (a, s) => (a === null || s.cost - s.least < a.cost - a.least ? s : a),
      null,
    )
    detail =
      tightest === null
        ? 'no plant of the tray has a tier above the first'
        : `${steps.length} steps hold; the tightest, ${tightest.plant} tier ${tightest.tier}, costs ${tightest.cost} for a least of ${tightest.least}`
  }
  return {
    gate: 'L tier lint: no tier step of the tray pays more per dew than tier 1',
    ok: problems.length === 0,
    detail,
  }
}

const round2 = (n: number) => String(Math.round(n * 100) / 100)

/** The lint's table for every plant of the definitions (tier-lint.md, section 2): what run.ts prints. */
export function tierTable(defs: GameDefs): string {
  const lines = [
    ['plant', 'tier 1: price, worth, per dew', 'tier 2: gain, least, price', 'tier 3: gain, least, price'],
  ]
  for (const id of Object.keys(defs.plants) as PlantId[]) {
    const plant = defs.plants[id]
    const first = plant.tiers[0]!
    const worth = tierWorth(first.attack)
    const steps = tierSteps([id], defs)
    const step = (tier: number) => {
      const s = steps.find((x) => x.tier === tier)
      return s ? `+${round2(s.gain)}, ${s.least}, ${s.cost}` : `no tier ${tier}`
    }
    lines.push([
      plant.name,
      `${first.cost}, ${round2(worth)}, ${round2(worth / first.cost)}`,
      step(2),
      step(3),
    ])
  }
  return table(lines)
}

/** A gate T budget: the first measured run plus half again (levels.md, gate T). */
export function workBudget(measured: number): number {
  return Math.ceil(measured * 1.5)
}

/** T: the games and step() calls of a level's balance run against its budgets. */
export function judgeWork(limits: LevelLimits, games: number, steps: number): GateResult {
  const measured = `${games} games, ${steps} step() calls`
  if (limits.games === undefined || limits.steps === undefined) {
    return {
      gate: 'T work: the balance run stays inside the budgets of LEVEL_GATES (games, steps)',
      ok: false,
      detail: `no budget is set; measured ${measured} (the first run plus half again: ${workBudget(games)} and ${workBudget(steps)})`,
    }
  }
  return {
    gate: `T work: at most ${limits.games} games and ${limits.steps} step() calls`,
    ok: games <= limits.games && steps <= limits.steps,
    detail: measured,
  }
}

/** The game that got furthest (the first of equals), or null when there is none. */
function strongest(games: NoMazeGame[]): NoMazeGame | null {
  let best: NoMazeGame | null = null
  for (const game of games) {
    if (best === null || furthest(best.outcome, game.outcome) !== best.outcome) best = game
  }
  return best
}

/**
 * G1 on the games of the no-maze samples of one level: play by policy against limits.noMazeBites, play
 * as found against the sensible band, and (where the level asks for it) every game against the margin
 * below `reasonable`, the reasonable build's game without bonuses. Each line names its strongest row.
 */
export function judgeNoMaze(limits: LevelLimits, games: NoMazeGame[], reasonable: Outcome): GateResult[] {
  /** Bites of the strongest game: -1 when every one of them loses. */
  const kept = (game: NoMazeGame | null) => (game !== null && game.outcome.won ? game.outcome.bitesLeft : -1)
  const row = (game: NoMazeGame, among: NoMazeGame[]) =>
    game.outcome.won
      ? `${game.bot}: ${result(game.outcome)}`
      : `all ${among.length} games lose; the furthest, ${game.bot}: ${result(game.outcome)}`
  const mustLose = limits.noMazeBites < 0
  const floor = sensibleFloor(limits)
  const policyGames = games.filter((g) => !g.asFound)
  const foundGames = games.filter((g) => g.asFound)
  const byPolicy = strongest(policyGames)
  const asFound = strongest(foundGames)
  const overall = strongest(games)

  const gates: GateResult[] = [
    {
      gate: mustLose
        ? 'G1 by policy: no-maze loses under every bonus policy, shopping in calm and buying mid-wave'
        : `G1 by policy: no-maze loses, or keeps at most ${limits.noMazeBites} bites, under every bonus policy, shopping in calm and buying mid-wave`,
      ok: kept(byPolicy) <= limits.noMazeBites,
      detail: byPolicy === null ? 'no game was played' : row(byPolicy, policyGames),
    },
    {
      gate: mustLose
        ? 'G1 as found: no-maze loses with its own hand-timed drops as well'
        : `G1 as found: with its own hand-timed drops no-maze keeps fewer than ${floor} bites, the least a sensible maze may keep`,
      ok: mustLose ? kept(asFound) < 0 : kept(asFound) < floor,
      detail:
        asFound === null
          ? 'no sample is registered with drops of its own: nothing was judged'
          : row(asFound, foundGames),
    },
  ]
  if (limits.noMazeBehind) {
    const behind = bitesKept(reasonable) - Math.max(0, kept(overall))
    gates.push({
      gate: `G1 behind: every no-maze game, as found included, ends at least ${GATES.noMazeBitesBehind} bites below reasonable without bonuses`,
      ok: reasonable.won && behind >= GATES.noMazeBitesBehind,
      detail:
        overall === null
          ? 'no game was played'
          : `${behind} below (reasonable: ${result(reasonable)}); ${row(overall, games)}`,
    })
  }
  return gates
}

/**
 * How much of the starting purse the reasonable build can do without: the purse is cut in steps of
 * GATES.purseStep until the build (no bonuses, buying each purchase as soon as it can) first loses.
 * A first-time player wastes dew before anything else; this is how much the level lets them waste.
 * `count` hears every game it plays (gate T).
 */
export function purseSlack(level: LevelDef, script: BuildScript, count?: (o: Outcome) => void): number {
  const game = (options: PlayOptions = {}): boolean => {
    const outcome = play(level, script, options)
    count?.(outcome)
    return outcome.won
  }
  if (!game()) return -1
  let slack = 0
  while (
    slack + GATES.purseStep <= level.startDew &&
    game({ startDew: level.startDew - slack - GATES.purseStep })
  ) {
    slack += GATES.purseStep
  }
  return slack
}

/** The outcome that got further: a win over a loss, then more bites, then the later wave. */
export function furthest(a: Outcome, b: Outcome): Outcome {
  if (a.won !== b.won) return a.won ? a : b
  if (a.won) return a.bitesLeft >= b.bitesLeft ? a : b
  return a.lostInWave >= b.lostInWave ? a : b
}

/**
 * G7, the gates that look across levels: in campaign order, inside each area, a level is never kinder
 * to a first-time player than the one before it. Two measures, because one alone can be met by
 * accident: the bites the slow learner keeps (late with greedy bonuses), and the dew of the starting
 * purse the reasonable build can leave unspent and still win. Across an area border neither is judged:
 * the first level of an area introduces something and may be gentler than the last level before it.
 */
export function evaluateCurve(reports: LevelReport[]): GateResult[] {
  const areas: number[] = []
  for (const r of reports) if (!areas.includes(r.level.area)) areas.push(r.level.area)
  return areas.flatMap((area) =>
    curveOf(
      area,
      reports.filter((r) => r.level.area === area),
    ),
  )
}

/** The two lines of G7 on the levels of one area, in campaign order. */
function curveOf(area: number, reports: LevelReport[]): GateResult[] {
  const names = (values: number[]) =>
    reports.map((r, i) => `${r.level.name} ${values[i]! < 0 ? 'not played' : values[i]}`).join(', ')
  const neverRises = (values: number[]) => {
    let ok = values.every((v) => v >= 0)
    for (let i = 1; i < values.length; i++) if (values[i]! > values[i - 1]!) ok = false
    return ok
  }
  const kept = reports.map((r) => (r.slowLearner ? bitesKept(r.slowLearner) : -1))
  const slack = reports.map((r) => r.purseSlack)
  return [
    {
      gate: `G7 the curve rises inside area ${area}: late with greedy bonuses keeps no more bites on a later level`,
      ok: neverRises(kept),
      detail: names(kept),
    },
    {
      gate: `G7 the curve rises inside area ${area}: reasonable can leave no more of its purse unspent on a later level`,
      ok: neverRises(slack),
      detail: names(slack),
    },
  ]
}

// --- the table -------------------------------------------------------------------------------------------

export function table(lines: string[][]): string {
  const widths: number[] = []
  for (const line of lines) line.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)))
  return lines
    .map((line) =>
      line
        .map((cell, i) => cell.padEnd(widths[i]!))
        .join('  ')
        .trimEnd(),
    )
    .join('\n')
}

/** One level as text: a row per bot, then a line per gate. */
export function formatReport(report: LevelReport): string {
  const bots = [['bot', 'result', 'bites', 'waves', 'dew spent', 'fight s', 'bonuses', 'peak']]
  for (const { bot, outcome: o } of report.rows) {
    bots.push([
      bot,
      o.won ? 'won' : `lost w${o.lostInWave + 1}`,
      String(o.bitesLeft),
      `${o.wavesCleared}/${report.level.waves.length}`,
      String(o.dewSpent),
      (o.fightTicks / TICK_RATE).toFixed(0),
      String(o.bonusesUsed),
      String(o.peakInsects),
    ])
  }
  return `${report.level.name}\n${table(bots)}\n\n${formatGates(report.gates)}`
}

export function formatGates(gates: GateResult[]): string {
  return table(gates.map((g) => [g.note ? 'note' : g.ok ? 'pass' : 'FAIL', g.gate, g.detail]))
}

/** Whether a line of the table is a gate that does not hold. A note never is. */
export function isFailure(gate: GateResult): boolean {
  return !gate.note && !gate.ok
}

export function failures(report: LevelReport): GateResult[] {
  return report.gates.filter(isFailure)
}

/** The lines of a report that measure without judging. */
export function notes(report: LevelReport): GateResult[] {
  return report.gates.filter((g) => g.note === true)
}
