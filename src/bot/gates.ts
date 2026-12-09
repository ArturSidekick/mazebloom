/**
 * The balance gates. Every level is played by the bots of builds.ts and held to the rules below; a
 * change to the numbers in src/data or src/sim/constants.ts lands only when every gate still passes
 * (`npm run balance`, and gates.test.ts in the unit tests).
 *
 * Bonuses are off unless a gate says otherwise. "Loses by wave 3" means the apple is gone before
 * wave 4 is called.
 *
 * What the gates do not prove (measured with `node src/bot/run.ts --search`, see the notes the report
 * prints):
 *  - The noMaze gate judges a hand-authored build. A searched Coilvine cluster where the trails end
 *    still loses without bonuses on Twin Burrows and keeps 2 bites on Rockery, but with greedy bonuses
 *    it wins both (9 and 13 bites). Wave changes that floor it also sink the late bot, so the gap is
 *    open: it wants a design answer (terrain, or what bonuses may do), not more insects.
 *  - The greedy policy drops a charge as soon as it may. A policy that keeps charges for insects past
 *    the middle of their trail is worth far more (Rockery: late 14 bites, searched no-maze 16 to 18).
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { LevelDef } from '../sim/types.ts'
import { BUILDS, checkBuild, lateOf, lazyOf, wallBudget, type Build, type LevelBuilds } from './builds.ts'
import { play, type BuildScript, type Outcome, type PlayOptions } from './play.ts'

/** The thresholds, in one place. Bites are out of the level's appleBites (20 on every level). */
export const GATES = {
  reasonableBites: 14,
  reasonableBitesWithBonuses: 16,
  tutorialBites: 12,
  lateBitesWithBonuses: 5,
  toughHpScale: 1.1,
  toughBites: 8,
  /** Latest wave (1-based) by which a hopeless build must have lost. */
  hopelessByWave: 3,
  noMazeBitesOnRockery: 8,
  /** Lancegrass alone must trail the reasonable build by this many bites, or cost this much more. */
  lanceBitesBehind: 4,
  lanceDewRatio: 1.25,
  /** Without its Gumweed the Rockery build must keep at least this many bites fewer. */
  gumweedBites: 3,
  fightSecondsMin: 100,
  fightSecondsMax: 260,
} as const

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
  /** Findings the gates do not judge, printed under them. */
  notes: string[]
}

function result(o: Outcome): string {
  return o.won ? `won, ${o.bitesLeft} bites left` : `lost in wave ${o.lostInWave + 1}`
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
  const rows: BotRow[] = []
  const gates: GateResult[] = []
  const notes: string[] = []
  const gate = (name: string, ok: boolean, detail: string) => gates.push({ gate: name, ok, detail })
  const run = (bot: string, script: BuildScript, options: PlayOptions = {}): Outcome => {
    const outcome = play(level, script, options)
    rows.push({ bot, outcome })
    return outcome
  }
  const greedy: PlayOptions = { bonuses: 'greedy' }
  const isRockery = level.plants.includes('gumweed')

  // --- the scripts are what they say they are
  const authored: Build[] = [builds.none, builds.wallsOnly, builds.noMaze, builds.reasonable]
  if (builds.noMazeFound) authored.push(builds.noMazeFound)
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
  if (problems.length > 0) return { level, rows, gates, notes }

  // --- the reasonable build
  const reasonable = run('reasonable', builds.reasonable.script)
  gate(
    `reasonable wins with at least ${GATES.reasonableBites} bites left`,
    reasonable.won && reasonable.bitesLeft >= GATES.reasonableBites,
    result(reasonable),
  )
  const reasonableBonus = run('reasonable + bonuses', builds.reasonable.script, greedy)
  gate(
    `reasonable with greedy bonuses wins with at least ${GATES.reasonableBitesWithBonuses}`,
    reasonableBonus.won && reasonableBonus.bitesLeft >= GATES.reasonableBitesWithBonuses,
    result(reasonableBonus),
  )
  const tough = run(`reasonable, hp x${GATES.toughHpScale}`, builds.reasonable.script, {
    hpScale: GATES.toughHpScale,
  })
  gate(
    `reasonable wins with at least ${GATES.toughBites} when every insect has ${GATES.toughHpScale}x hp`,
    tough.won && tough.bitesLeft >= GATES.toughBites,
    result(tough),
  )
  gate(
    'reasonable affords every purchase in the calm it is meant for',
    reasonable.retries.length === 0,
    reasonable.retries.length === 0 ? 'no retries' : `${reasonable.retries.length} purchases had to wait`,
  )
  const seconds = reasonable.fightTicks / TICK_RATE
  gate(
    `fight time is ${GATES.fightSecondsMin} to ${GATES.fightSecondsMax} seconds`,
    reasonable.won && seconds >= GATES.fightSecondsMin && seconds <= GATES.fightSecondsMax,
    `${seconds.toFixed(0)} s`,
  )
  const trickled = reasonable.waves.flatMap((w, i) => (w.overlapped ? [] : [i + 1]))
  gate(
    'no wave is over before its last group has started (reasonable)',
    trickled.length === 0,
    trickled.length === 0 ? 'every wave overlaps' : `wave ${trickled.join(', ')} trickled`,
  )

  // --- a slow learner still gets there
  const late = run('late + bonuses', lateOf(builds.reasonable.script, level.waves.length), greedy)
  gate(
    `late (every purchase one calm later) with bonuses wins with at least ${GATES.lateBitesWithBonuses}`,
    late.won && late.bitesLeft >= GATES.lateBitesWithBonuses,
    result(late),
  )
  for (const tutorial of builds.tutorial ?? []) {
    const outcome = run(tutorial.script.name, tutorial.script)
    gate(
      `${tutorial.script.name} wins with at least ${GATES.tutorialBites} bites left`,
      outcome.won && outcome.bitesLeft >= GATES.tutorialBites,
      result(outcome),
    )
  }

  // --- builds that must not work
  const hopeless: [string, BuildScript, PlayOptions][] = [
    ['none', builds.none.script, {}],
    ['wallsOnly', builds.wallsOnly.script, { startDew: wallBudget(level) }],
  ]
  const losers: [string, Outcome, BuildScript, PlayOptions][] = []
  for (const [name, script, options] of hopeless) {
    const outcome = run(name, script, options)
    gate(
      `${name} loses by wave ${GATES.hopelessByWave}`,
      lostBy(outcome, GATES.hopelessByWave),
      result(outcome),
    )
    losers.push([name, outcome, script, options])
  }
  const lazyScript = lazyOf(builds.reasonable.script)
  const lazy = run('lazy', lazyScript)
  gate('lazy (the first third of reasonable, then nothing) loses', !lazy.won, result(lazy))
  losers.push(['lazy', lazy, lazyScript, {}])

  const noMaze = run('noMaze', builds.noMaze.script)
  const noMazeBonus = run('noMaze + bonuses', builds.noMaze.script, greedy)
  if (isRockery) {
    const most = Math.max(noMaze.won ? noMaze.bitesLeft : 0, noMazeBonus.won ? noMazeBonus.bitesLeft : 0)
    gate(
      `noMaze keeps at most ${GATES.noMazeBitesOnRockery} bites, even with bonuses`,
      most <= GATES.noMazeBitesOnRockery,
      `${result(noMaze)}; with bonuses ${result(noMazeBonus)}`,
    )
  } else {
    gate('noMaze loses', !noMaze.won, result(noMaze))
  }
  losers.push(['noMaze', noMaze, builds.noMaze.script, {}])
  if (builds.noMazeFound) {
    const found = run('noMaze (search)', builds.noMazeFound.script)
    const foundBonus = run('noMaze (search) + bonuses', builds.noMazeFound.script, greedy)
    // Not judged: the gate is about the hand-authored build. What the search found is said out loud
    // whenever it would not pass, so the table never claims more than was measured.
    const limit = isRockery ? GATES.noMazeBitesOnRockery : -1
    const most = Math.max(found.won ? found.bitesLeft : -1, foundBonus.won ? foundBonus.bitesLeft : -1)
    if (most > limit) {
      notes.push(
        `KNOWN GAP: the noMaze gate judges the hand-authored build. The strongest no-maze build the ` +
          `search found: ${result(found)}; with greedy bonuses ${result(foundBonus)}.`,
      )
    }
  }

  // --- bonuses rescue, they do not carry
  const carried: string[] = []
  let hopelessCount = 0
  for (const [name, outcome, script, options] of losers) {
    if (!lostBy(outcome, GATES.hopelessByWave)) continue
    hopelessCount += 1
    const withBonuses =
      name === 'noMaze' ? noMazeBonus : run(`${name} + bonuses`, script, { ...options, bonuses: 'greedy' })
    if (withBonuses.won) carried.push(name)
  }
  gate(
    `greedy bonuses never turn a loss by wave ${GATES.hopelessByWave} into a win`,
    carried.length === 0,
    carried.length === 0 ? `${hopelessCount} hopeless builds stay lost` : `carried: ${carried.join(', ')}`,
  )

  // --- more than one answer, and Lancegrass alone is not it
  if (builds.lanceOnly) {
    const lance = run('lanceOnly', builds.lanceOnly.script)
    const lanceBites = lance.won ? lance.bitesLeft : 0
    const behind = reasonable.bitesLeft - lanceBites
    const ratio = lance.dewSpent / Math.max(1, reasonable.dewSpent)
    gate(
      `lanceOnly keeps ${GATES.lanceBitesBehind} bites fewer than reasonable, or costs ${GATES.lanceDewRatio}x the dew`,
      behind >= GATES.lanceBitesBehind || ratio >= GATES.lanceDewRatio,
      `${result(lance)} for ${lance.dewSpent} dew; reasonable ${reasonable.bitesLeft} for ${reasonable.dewSpent}`,
    )
  }
  if (builds.alternative) {
    const alternative = run('alternative', builds.alternative.script)
    gate('the alternative layout wins', alternative.won, result(alternative))
  }
  if (isRockery) {
    const bare = run('reasonable, no gumweed', withoutGumweed(builds.reasonable.script))
    const bareBites = bare.won ? bare.bitesLeft : 0
    gate(
      `Gumweed earns its cell: without it reasonable keeps at least ${GATES.gumweedBites} bites fewer`,
      reasonable.bitesLeft - bareBites >= GATES.gumweedBites,
      result(bare),
    )
  }

  return { level, rows, gates, notes }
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
  const bots = [['bot', 'result', 'bites', 'waves', 'dew spent', 'fight s', 'bonuses']]
  for (const { bot, outcome: o } of report.rows) {
    bots.push([
      bot,
      o.won ? 'won' : `lost w${o.lostInWave + 1}`,
      String(o.bitesLeft),
      `${o.wavesCleared}/${report.level.waves.length}`,
      String(o.dewSpent),
      (o.fightTicks / TICK_RATE).toFixed(0),
      String(o.bonusesUsed),
    ])
  }
  const gates = report.gates.map((g) => [g.ok ? 'pass' : 'FAIL', g.gate, g.detail])
  const notes = report.notes.map((note) => `\nnote  ${note}`).join('')
  return `${report.level.name}\n${table(bots)}\n\n${table(gates)}${notes}`
}

export function failures(report: LevelReport): GateResult[] {
  return report.gates.filter((g) => !g.ok)
}
