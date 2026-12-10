/**
 * The balance gates. Every level is played by the bots of builds.ts and held to the rules below; a
 * change to the numbers in src/data or src/sim/constants.ts lands only when every gate still passes
 * (`npm run balance`, and gates.test.ts in the unit tests).
 *
 * G1  THE MAZE MUST MATTER. The best no-maze build (attackers only, beside the default trails, never
 *     changing a route length) loses, or keeps few bites, and ends well below the reasonable build.
 *     Judged on the hand-authored noMaze and the searched noMazeFound, each under every bonus policy.
 * G2  A SENSIBLE MAZE WINS, BUT NOT FOR FREE. reasonable without bonuses lands in a window of bites.
 * G3  FORGIVING. A player one calm behind, and one facing tougher insects, still wins.
 * G4  Builds that must not work do not; Lancegrass alone is not the answer; a second layout wins;
 *     Gumweed earns its cell; a level takes two to four minutes of fighting.
 * G5  No dead air: never a long empty field while a wave still has insects to send.
 * G6  Readable: never more insects on the field than a player can follow.
 * G7  The curve rises: a slow learner keeps no more bites on a later level than on an earlier one.
 *
 * Builds that should LOSE (none, wallsOnly, lazy, both noMaze builds) are judged with the best of no
 * bonuses, the greedy policy and the smart policy. Builds that should WIN are judged without bonuses
 * and with the greedy policy only: a first-time player is not a forecasting machine.
 * "Loses by wave 3" means the apple is gone before wave 4 is called.
 *
 * What the gates do not prove: noMazeFound is what a seeded search found, a lower bound on the best
 * no-maze build. After every data change it has to be searched again, on every level:
 *
 *   node src/bot/run.ts --search <level> --no-maze --bonuses smart --min-bites 99 --apple 500 \
 *        --slack 3 --iterations 4000 --seed <1..>      (a dozen seeds; also --bonuses greedy and none)
 *
 * Register the strongest result in builds.ts, then climb on from it (--start noMazeFound --iterations
 * 8000, a dozen new seeds) and register again, until a round no longer finds more than a bite or two:
 * from an empty list one run lands far from the best. The gates then judge it under every policy.
 * lanceOnly is searched the same way (mazes allowed, no bonuses) and registered the same way:
 *
 *   node src/bot/run.ts --search <level> --plants bramblet,lancegrass --bonuses none --min-bites 99 \
 *        --apple 500 --slack 3 --iterations 4000 --seed <1..>      (then --start lanceOnly, as above)
 *
 * It is the build that spends every drop of dew the moment it has it, so the starting purse of a
 * level decides how far it gets.
 * G7's measure is late with greedy bonuses; the greedy policy drops at the first crowd it sees, so one
 * charge more or less can move that number by several bites.
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { LevelDef } from '../sim/types.ts'
import { BUILDS, checkBuild, lateOf, lazyOf, wallBudget, type Build, type LevelBuilds } from './builds.ts'
import { play, type BonusPolicy, type BuildScript, type Outcome, type PlayOptions } from './play.ts'

/** The thresholds, in one place. Bites are out of the level's appleBites (20 on every level). */
export const GATES = {
  /** G1: the best no-maze build ends at least this many bites below reasonable without bonuses. */
  noMazeBitesBehind: 6,
  reasonableBitesWithBonuses: 16,
  tutorialBites: 12,
  lateBitesWithBonuses: 4,
  toughHpScale: 1.1,
  toughBites: 8,
  /** Latest wave (1-based) by which a hopeless build must have lost. */
  hopelessByWave: 3,
  /** Lancegrass alone must trail the reasonable build by this many bites, or cost this much more. */
  lanceBitesBehind: 4,
  lanceDewRatio: 1.25,
  /** Without its Gumweed the Rockery build must keep at least this many bites fewer. */
  gumweedBites: 3,
  fightSecondsMin: 100,
  fightSecondsMax: 260,
  /** G5: longest empty field (seconds) while spawns are still due. */
  deadAirSeconds: 6,
  /** G6: most insects on the field at once, in any game a build is meant to win. */
  peakInsects: 45,
} as const

/** What differs from level to level. */
export interface LevelGates {
  /** G1: most bites the best no-maze build may keep; -1 means it has to lose. */
  noMazeBites: number
  /** G1: whether it also has to end noMazeBitesBehind below reasonable. */
  noMazeBehind: boolean
  /** G2: reasonable without bonuses keeps at least, and at most, this many bites. */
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

/** Every bonus policy: what a build that should lose is judged with. */
export const POLICIES: readonly BonusPolicy[] = ['none', 'greedy', 'smart']

export interface BotRow {
  bot: string
  outcome: Outcome
}

export interface GateResult {
  gate: string
  ok: boolean
  /** What was measured, for the table. */
  detail: string
}

export interface LevelReport {
  level: LevelDef
  rows: BotRow[]
  gates: GateResult[]
  /** late with greedy bonuses: the slow learner G7 compares across levels. */
  slowLearner: Outcome | null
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

/** The Rockery question "does Gumweed earn its cell": the same script with a Bramblet for every Gumweed. */
function withoutGumweed(script: BuildScript): BuildScript {
  const calms = script.calms.map((calm) =>
    calm.flatMap((p) => {
      if (p.type === 'place' && p.plant === 'gumweed') return [{ ...p, plant: 'bramblet' as const }]
      if (p.type === 'grow' && p.into === 'gumweed') return []
      return [p]
    }),
  )
  return { name: 'no gumweed', calms }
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

  // --- the scripts are what they say they are
  const authored: Build[] = [
    builds.none,
    builds.wallsOnly,
    builds.noMaze,
    builds.noMazeFound,
    builds.reasonable,
  ]
  if (builds.lanceOnly) authored.push(builds.lanceOnly)
  if (builds.alternative) authored.push(builds.alternative)
  for (const t of builds.tutorial ?? []) authored.push(t)
  const problems = authored.flatMap((b) => checkBuild(level, b).map((p) => `${b.script.name}: ${p}`))
  gate(
    'every script is legal and bends the trail as intended',
    problems.length === 0,
    problems.join('; ') || 'ok',
  )
  // An unsound script would throw halfway through a game; there is nothing more to measure.
  if (problems.length > 0) return { level, rows, gates, slowLearner: null }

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
  let bestNoMaze = -1
  let bestNoMazeBot = ''
  for (const build of [builds.noMaze, builds.noMazeFound]) {
    for (const [i, outcome] of runEvery(build.script.name, build.script).entries()) {
      if (outcome.won && outcome.bitesLeft > bestNoMaze) {
        bestNoMaze = outcome.bitesLeft
        bestNoMazeBot = `${build.script.name} + ${POLICIES[i]}`
      }
    }
  }
  const noMazeDetail =
    bestNoMaze < 0 ? 'both lose under every policy' : `${bestNoMazeBot} won, ${bestNoMaze} bites left`
  gate(
    limits.noMazeBites < 0
      ? 'G1 no-maze loses under every bonus policy'
      : `G1 no-maze loses, or keeps at most ${limits.noMazeBites} bites, under every bonus policy`,
    bestNoMaze <= limits.noMazeBites,
    noMazeDetail,
  )
  if (limits.noMazeBehind) {
    const behind = bitesKept(reasonable) - Math.max(0, bestNoMaze)
    gate(
      `G1 no-maze ends at least ${GATES.noMazeBitesBehind} bites below reasonable without bonuses`,
      reasonable.won && behind >= GATES.noMazeBitesBehind,
      `${behind} below`,
    )
  }

  // --- G4: builds that must not work
  const hopeless: [string, BuildScript, PlayOptions][] = [
    ['none', builds.none.script, {}],
    ['wallsOnly', builds.wallsOnly.script, { startDew: wallBudget(level) }],
  ]
  for (const [name, script, options] of hopeless) {
    const outcomes = runEvery(name, script, options)
    gate(
      `G4 ${name} loses by wave ${GATES.hopelessByWave} under every bonus policy`,
      outcomes.every((o) => lostBy(o, GATES.hopelessByWave)),
      `at best ${result(outcomes.reduce(furthest))}`,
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
    const bare = run('reasonable, no gumweed', withoutGumweed(builds.reasonable.script))
    gate(
      `G4 Gumweed earns its cell: without it reasonable keeps at least ${GATES.gumweedBites} bites fewer`,
      reasonable.bitesLeft - bitesKept(bare) >= GATES.gumweedBites,
      result(bare),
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

  return { level, rows, gates, slowLearner: late }
}

/** The outcome that got further: a win over a loss, then more bites, then the later wave. */
function furthest(a: Outcome, b: Outcome): Outcome {
  if (a.won !== b.won) return a.won ? a : b
  if (a.won) return a.bitesLeft >= b.bitesLeft ? a : b
  return a.lostInWave >= b.lostInWave ? a : b
}

/**
 * G7, the one gate that looks across levels: in campaign order the slow learner (late with greedy
 * bonuses) keeps no more bites on a level than on the one before it.
 */
export function evaluateCurve(reports: LevelReport[]): GateResult {
  const kept = reports.map((r) => (r.slowLearner ? bitesKept(r.slowLearner) : -1))
  let rises = kept.every((bites) => bites >= 0)
  for (let i = 1; i < kept.length; i++) if (kept[i]! > kept[i - 1]!) rises = false
  return {
    gate: 'G7 the curve rises: late with greedy bonuses keeps no more bites on a later level',
    ok: rises,
    detail: reports.map((r, i) => `${r.level.name} ${kept[i]! < 0 ? 'not played' : kept[i]}`).join(', '),
  }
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
  return table(gates.map((g) => [g.ok ? 'pass' : 'FAIL', g.gate, g.detail]))
}

export function failures(report: LevelReport): GateResult[] {
  return report.gates.filter((g) => !g.ok)
}
