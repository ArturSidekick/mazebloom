/**
 * The balance gates. Every level is played by the bots of builds.ts and held to the rules below; a
 * change to the numbers in src/data or src/sim/constants.ts lands only when every gate still passes
 * (`npm run balance`, and gates.test.ts in the unit tests).
 *
 * G1  THE MAZE MUST MATTER. A no-maze build (attackers only, beside the default trails, never changing
 *     a route length) is judged on the hand-authored noMaze, the searched noMazeFound and every named
 *     exploit sample, and has two lines of defence and a margin, printed as three lines:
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
 * G2  A SENSIBLE MAZE WINS, WITH BITES TO SPARE BUT NOT UNTOUCHED. reasonable without bonuses lands
 *     in a window of bites. "NOT FOR FREE" IS A NOTE, NOT A GATE (the owner's ruling, December 2026):
 *     the cheapest maze found that keeps nearly every bite (frugal), and the cheap mazes an exploit
 *     hunt named, are played and printed with what they cost against what the reasonable build
 *     spends. The line reads `note` where a gate reads pass or FAIL, is never counted as a failure
 *     and never changes the exit code; a stale or missing frugal sample is a note as well. It
 *     compares a searched optimum with a hand-made build, and with fixed waves a build that kills
 *     everything keeps everything, so the number is worth watching and not worth failing on.
 * G3  FORGIVING. A player one calm behind, and one facing tougher insects, still wins.
 * G4  Builds that must not work do not (none, the hand-drawn, the searched and the hunted walls-only
 *     maze, lazy);
 *     Lancegrass alone is not the answer; a second layout wins; Gumweed earns its cell against every
 *     other plant; a level takes two to four minutes of fighting.
 * G5  No dead air: never a long empty field while a wave still has insects to send.
 * G6  Readable: never more insects on the field than a player can follow.
 * G7  The curve rises, by two first-timer measures: the slow learner keeps no more bites on a later
 *     level, and the reasonable build can leave no more of its starting purse unspent there.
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
 * a first-time player is not a forecasting machine.
 * "Loses by wave 3" means the apple is gone before wave 4 is called.
 *
 * WHAT THE GATES DO NOT PROVE. noMazeFound, wallsFound, lanceOnly and frugal are what a seeded search
 * found: lower bounds. Hand-timed drops are tied to the tick; after ANY change to src/data or
 * constants.ts they miss, and a sample that loses then proves nothing: the "as found" line is only as
 * strong as the last time its samples were timed. So after every data change,
 * on every level, search again (at least 5 seeds each, until a round from the best finds nothing):
 *
 *   # the no-maze adversary: from empty, from noMazeFound and from every exploit sample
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
 *        --apple 500 --slack 3 --iterations 8000 --seed <n> [--start lanceOnly]
 *   # what a nearly flawless game costs (the frugal sample of the "not for free" note)
 *   node src/bot/run.ts --search <level> --bonuses none --min-bites 19 --slack 2 --iterations 8000 \
 *        --seed <n> --start reasonable
 *
 * Register the strongest result of each in builds.ts (tactics and all) and run the gates. A registered
 * sample is re-timed without changing its list by adding --freeze-list --start <sample name>.
 */
import { PLANTS } from '../data/plants.ts'
import { TICK_RATE } from '../sim/constants.ts'
import type { LevelDef, PlantId } from '../sim/types.ts'
import { BUILDS, checkBuild, lateOf, lazyOf, wallBudget, type Build, type LevelBuilds } from './builds.ts'
import {
  play,
  type BonusPolicy,
  type BuildScript,
  type Outcome,
  type PlayOptions,
  type Tactics,
} from './play.ts'

/** The thresholds, in one place. Bites are out of the level's appleBites (20 on every level). */
export const GATES = {
  /** G1: every no-maze game, as found included, ends at least this many bites below reasonable without bonuses. */
  noMazeBitesBehind: 6,
  /** G1: a sample registered without a rush threshold tail-rushes with this many insects left. */
  tailRushBelow: 2,
  reasonableBitesWithBonuses: 16,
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
   * G2: reasonable without bonuses keeps at least, and at most, this many bites. The lower end is also
   * the line a no-maze build stays under with its own hand-timed drops (sensibleFloor).
   */
  reasonableBites: [number, number]
  /** G4: whether the level has to register a lanceOnly and an alternative build. */
  secondAnswer: boolean
}

export const LEVEL_GATES: Record<string, LevelGates> = {
  // The tutorial level: nothing but the maze works, and the maze works comfortably.
  // It has Bramblet and Lancegrass only, so "Lancegrass alone" is every build there.
  'first-furrow': { noMazeBites: -1, noMazeBehind: false, reasonableBites: [12, 20], secondAnswer: false },
  'twin-burrows': { noMazeBites: 6, noMazeBehind: true, reasonableBites: [12, 18], secondAnswer: true },
  rockery: { noMazeBites: 8, noMazeBehind: true, reasonableBites: [12, 18], secondAnswer: true },
}

/** A level without an entry is held to the strictest reading. */
const DEFAULT_LEVEL_GATES: LevelGates = {
  noMazeBites: -1,
  noMazeBehind: true,
  reasonableBites: [12, 18],
  secondAnswer: true,
}

/**
 * The least a sensible maze may keep on a level: the lower end of the G2 window. A no-maze build played
 * as found, with drops timed to the tick, has to keep fewer (where it does not have to lose outright).
 */
export function sensibleFloor(limits: LevelGates): number {
  return limits.reasonableBites[0]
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

function result(o: Outcome): string {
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
  const calms = script.calms.map((calm) =>
    calm.flatMap((p) => {
      if (p.type === 'place' && p.plant === 'gumweed') return [{ ...p, plant }]
      if (p.type === 'grow' && p.into === 'gumweed')
        return plant === 'bramblet' ? [] : [{ ...p, into: plant }]
      return [p]
    }),
  )
  return { name: `${PLANTS[plant].name} for Gumweed`, calms }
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

/** Plays every bot on `level` and judges every gate. Deterministic: the same numbers give the same report. */
export function evaluateLevel(
  level: LevelDef,
  builds: LevelBuilds | undefined = BUILDS[level.id],
): LevelReport {
  if (!builds) throw new Error(`no builds for level "${level.id}"`)
  const limits = LEVEL_GATES[level.id] ?? DEFAULT_LEVEL_GATES
  const rows: BotRow[] = []
  const gates: GateResult[] = []
  const gate = (name: string, ok: boolean, detail: string) => gates.push({ gate: name, ok, detail })
  const note = (name: string, detail: string) => gates.push({ gate: name, ok: true, note: true, detail })
  const run = (bot: string, script: BuildScript, options: PlayOptions = {}): Outcome => {
    const outcome = play(level, script, options)
    rows.push({ bot, outcome })
    return outcome
  }
  /** One game per bonus policy, for a build that should lose. */
  const runEvery = (bot: string, script: BuildScript, options: PlayOptions = {}): Outcome[] =>
    POLICIES.map((bonuses) =>
      run(bonuses === 'none' ? bot : `${bot} + ${bonuses}`, script, { ...options, bonuses }),
    )
  const greedy: PlayOptions = { bonuses: 'greedy' }
  const isRockery = level.plants.includes('gumweed')
  const noMazeSamples: Build[] = [builds.noMaze, builds.noMazeFound, ...(builds.exploits ?? [])]
  const wallSamples: Build[] = [builds.wallsOnly]
  if (builds.wallsFound) wallSamples.push(builds.wallsFound)
  wallSamples.push(...(builds.wallExploits ?? []))

  // --- the scripts are what they say they are
  const authored: Build[] = [builds.none, ...wallSamples, ...noMazeSamples, builds.reasonable]
  if (builds.lanceOnly) authored.push(builds.lanceOnly)
  if (builds.alternative) authored.push(builds.alternative)
  if (builds.frugal) authored.push(builds.frugal)
  authored.push(...(builds.cheapSamples ?? []))
  for (const t of builds.tutorial ?? []) authored.push(t)
  const problems = authored.flatMap((b) => checkBuild(level, b).map((p) => `${b.script.name}: ${p}`))
  gate(
    'every script is legal and bends the trail as intended',
    problems.length === 0,
    problems.join('; ') || 'ok',
  )
  // An unsound script would throw halfway through a game; there is nothing more to measure.
  if (problems.length > 0) return { level, rows, gates, slowLearner: null, purseSlack: -1 }

  /** Games of builds that are meant to win: G6 looks at all of them. */
  const meantToWin: Outcome[] = []
  const winner = (bot: string, script: BuildScript, options: PlayOptions = {}): Outcome => {
    const outcome = run(bot, script, options)
    meantToWin.push(outcome)
    return outcome
  }

  // --- G2: the reasonable build
  const [least, most] = limits.reasonableBites
  const reasonable = winner('reasonable', builds.reasonable.script)
  gate(
    most >= level.appleBites
      ? `G2 reasonable wins with at least ${least} bites left`
      : `G2 reasonable wins with ${least} to ${most} bites left`,
    reasonable.won && reasonable.bitesLeft >= least && reasonable.bitesLeft <= most,
    result(reasonable),
  )
  const reasonableBonus = winner('reasonable + greedy', builds.reasonable.script, greedy)
  gate(
    `G2 reasonable with greedy bonuses wins with at least ${GATES.reasonableBitesWithBonuses}`,
    reasonableBonus.won && reasonableBonus.bitesLeft >= GATES.reasonableBitesWithBonuses,
    result(reasonableBonus),
  )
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
  // against what the reasonable build spends. Asked only where reasonable is held under a ceiling.
  if (most < level.appleBites) {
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
  const noMazeGames: NoMazeGame[] = []
  const noMazeGame = (bot: string, build: Build, options: PlayOptions, asFound = false) => {
    noMazeGames.push({ bot, outcome: run(bot, build.script, options), asFound })
  }
  for (const build of noMazeSamples) {
    const name = build.script.name
    const hard = hardTactics(level, build)
    const hardName = `${name} [mid${hard.rushBelow === undefined ? '' : ', rush'}]`
    for (const bonuses of POLICIES) {
      const plus = bonuses === 'none' ? '' : ` + ${bonuses}`
      noMazeGame(`${name}${plus}`, build, { bonuses })
      noMazeGame(`${hardName}${plus}`, build, { ...hard, bonuses })
    }
    // Its own tactics, drops and all, exactly as it was found.
    if (build.tactics?.drops) noMazeGame(`${name} [as found]`, build, build.tactics, true)
  }
  gates.push(...judgeNoMaze(limits, noMazeGames, reasonable))

  // --- G4: builds that must not work
  const hopeless: [Build, PlayOptions][] = [
    [builds.none, {}],
    ...wallSamples.map((b): [Build, PlayOptions] => [b, { startDew: wallBudget(level) }]),
  ]
  for (const [build, options] of hopeless) {
    const name = build.script.name
    const outcomes = runEvery(name, build.script, options)
    if (build.tactics?.drops) {
      outcomes.push(run(`${name} [as found]`, build.script, { ...options, ...build.tactics }))
    }
    gate(
      `G4 ${name} loses by wave ${GATES.hopelessByWave} under every bonus policy`,
      outcomes.every((o) => lostBy(o, GATES.hopelessByWave)),
      `at best ${result(outcomes.reduce(furthest))}`,
    )
  }
  if (!builds.wallsFound) {
    gate(
      `G4 walls-only (search) loses by wave ${GATES.hopelessByWave} under every bonus policy`,
      false,
      'no wallsFound build is registered',
    )
  }
  const lazy = runEvery('lazy', lazyOf(builds.reasonable.script))
  gate(
    'G4 lazy (the first third of reasonable, then nothing) loses under every bonus policy',
    lazy.every((o) => !o.won),
    `at best ${result(lazy.reduce(furthest))}`,
  )

  // --- G4: more than one answer, and Lancegrass alone is not it
  const lanceGate = `G4 lanceOnly keeps ${GATES.lanceBitesBehind} bites fewer than reasonable, or costs ${GATES.lanceDewRatio}x the dew`
  if (builds.lanceOnly) {
    const lance = run('lanceOnly', builds.lanceOnly.script)
    const behind = reasonable.bitesLeft - bitesKept(lance)
    const ratio = lance.dewSpent / Math.max(1, reasonable.dewSpent)
    gate(
      lanceGate,
      behind >= GATES.lanceBitesBehind || ratio >= GATES.lanceDewRatio,
      `${result(lance)} for ${lance.dewSpent} dew; reasonable ${reasonable.bitesLeft} for ${reasonable.dewSpent}`,
    )
    // Shown, not gated: the comparison is made without bonuses, as it always was. With them the Shield
    // Bugs a Lancegrass maze cannot stop are exactly what one spray and one match are for.
    run('lanceOnly + greedy', builds.lanceOnly.script, greedy)
  } else if (limits.secondAnswer) {
    gate(lanceGate, false, 'no lanceOnly build is registered')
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
      `Bramblet ${bitesKept(bare)}, ${others.map((o) => `${PLANTS[o.plant].name} ${bitesKept(o.outcome)}`).join(', ')}; Gumweed ${reasonable.bitesLeft}`,
    )
  }
  const seconds = reasonable.fightTicks / TICK_RATE
  gate(
    `G4 fight time is ${GATES.fightSecondsMin} to ${GATES.fightSecondsMax} seconds`,
    reasonable.won && seconds >= GATES.fightSecondsMin && seconds <= GATES.fightSecondsMax,
    `${seconds.toFixed(0)} s`,
  )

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

  return { level, rows, gates, slowLearner: late, purseSlack: purseSlack(level, builds.reasonable.script) }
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
export function judgeNoMaze(limits: LevelGates, games: NoMazeGame[], reasonable: Outcome): GateResult[] {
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
 */
export function purseSlack(level: LevelDef, script: BuildScript): number {
  if (!play(level, script).won) return -1
  let slack = 0
  while (
    slack + GATES.purseStep <= level.startDew &&
    play(level, script, { startDew: level.startDew - slack - GATES.purseStep }).won
  ) {
    slack += GATES.purseStep
  }
  return slack
}

/** The outcome that got further: a win over a loss, then more bites, then the later wave. */
function furthest(a: Outcome, b: Outcome): Outcome {
  if (a.won !== b.won) return a.won ? a : b
  if (a.won) return a.bitesLeft >= b.bitesLeft ? a : b
  return a.lostInWave >= b.lostInWave ? a : b
}

/**
 * G7, the gates that look across levels: in campaign order a level is never kinder to a first-time
 * player than the one before it. Two measures, because one alone can be met by accident: the bites the
 * slow learner keeps (late with greedy bonuses), and the dew of the starting purse the reasonable build
 * can leave unspent and still win.
 */
export function evaluateCurve(reports: LevelReport[]): GateResult[] {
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
      gate: 'G7 the curve rises: late with greedy bonuses keeps no more bites on a later level',
      ok: neverRises(kept),
      detail: names(kept),
    },
    {
      gate: 'G7 the curve rises: reasonable can leave no more of its purse unspent on a later level',
      ok: neverRises(slack),
      detail: names(slack),
    },
  ]
}

// --- the table -------------------------------------------------------------------------------------------

function table(lines: string[][]): string {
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
