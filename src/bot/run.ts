/**
 * Command-line entry for `npm run balance` (Node runs TypeScript directly).
 *
 *   node src/bot/run.ts [--level <level>]   every level (or one): a table of bots, then the gates.
 *                                           Exit code 1 when a gate fails. A line that reads `note` is
 *                                           no gate: it is counted apart and never fails the run.
 *   node src/bot/run.ts --search <level>    hill-climb for the cheapest winning build on one level
 *        [--iterations 4000] [--seed 1] [--plants bramblet,lancegrass] [--no-maze]
 *        [--bonuses none|greedy|smart] [--min-bites 14] [--start <build>] [--apple 500] [--slack 3]
 *        [--mid] [--rush] [--hand] [--drop-share 0.6] [--freeze-list]
 *        [--walls] [--start-dew <n>] [--until-wave <n>] [--json]
 *   node src/bot/run.ts --research [--level <level>]
 *                                           `npm run balance:search`: the fixed, seeded round of
 *                                           searches of research.ts on every level (or one), each result
 *                                           judged against the registry line by line. Exit code 1 when
 *                                           the registry is stale. Hours on one core: see research.ts.
 *        [--iterations <n>] [--seeds <k>]   a smaller round (seeds 1 to k), for a smoke test only: it is
 *                                           never a verdict on the registry, and says so.
 *
 * Before the balance gates are played the campaign itself is checked (validateCampaign, with the
 * levels, areas, defs, campaign rules and taught keys); an unsound campaign prints its problems and
 * exits with code 1 before any game. The balance run also prints the table of the tier lint (gate L,
 * whose verdict is a line of every level).
 *
 * The search wins first, then reaches --min-bites, then saves dew. To look for the STRONGEST build (the
 * no-maze adversary of gate G1) ask for more bites than the apple has: --min-bites 99. --start names a
 * registered build of the level to climb from (noMaze, noMazeFound, reasonable, oneKind.lancegrass, ...,
 * or the name of a sample: an entry of exploits or frugal); its tactics come with it.
 * --apple searches on an apple of that many bites, so that a build that would lose still has a slope
 * to climb (bites taken, instead of the cliff between winning and losing); the list found is then
 * played on the real level under every bonus policy. --slack lets the climb step down by that many
 * bites early on (see SearchOptions.slack). The adversary search of G1 uses both.
 *
 * --mid buys during fights, --rush searches a tail-rush threshold with the list, --hand searches a
 * schedule of hand-timed bonus drops with it (play.ts, Tactics); --freeze-list searches the drops only,
 * which is how a registered sample is re-timed after a data change. --walls is the walls-only
 * adversary of G4: Bramblets only, the walls-only budget, and only the waves it has to lose by are
 * played (the same as --plants bramblet --start-dew <budget> --until-wave 3).
 * --json prints the result as one line of JSON as well (level, seed, outcome, notation, tactics).
 *
 * This is the one file in src/bot that may use Node; everything it calls is headless.
 */
import { parseArgs } from 'node:util'
import { validateCampaign } from '../data/campaign.ts'
import { DEFS } from '../data/defs.ts'
import { AREAS, LEVELS, TAUGHT, levelById } from '../data/levels.ts'
import { CAMPAIGN } from '../data/rules.ts'
import type { LevelDef, PlantId } from '../sim/types.ts'
import { BUILDS, dropNotation, notation, samplesOf, wallBudget, type Build } from './builds.ts'
import {
  GATES,
  POLICIES,
  evaluateCurve,
  evaluateLevel,
  failures,
  formatGates,
  formatReport,
  isFailure,
  notes,
  tierTable,
} from './gates.ts'
import { describePurchase, play, type BonusPolicy, type Outcome } from './play.ts'
import { RESEARCH_ROUND, research, type ResearchRound, type ResearchVerdict } from './research.ts'
import { asCalms, search } from './search.ts'

const { values } = parseArgs({
  options: {
    search: { type: 'string' },
    level: { type: 'string' },
    research: { type: 'boolean', default: false },
    seeds: { type: 'string' },
    iterations: { type: 'string' },
    seed: { type: 'string', default: '1' },
    plants: { type: 'string' },
    'no-maze': { type: 'boolean', default: false },
    bonuses: { type: 'string', default: 'none' },
    'min-bites': { type: 'string', default: '14' },
    start: { type: 'string' },
    apple: { type: 'string' },
    slack: { type: 'string', default: '0' },
    mid: { type: 'boolean', default: false },
    rush: { type: 'boolean', default: false },
    hand: { type: 'boolean', default: false },
    'drop-share': { type: 'string', default: '0.6' },
    'freeze-list': { type: 'boolean', default: false },
    walls: { type: 'boolean', default: false },
    'start-dew': { type: 'string' },
    'until-wave': { type: 'string' },
    json: { type: 'boolean', default: false },
  },
})

function findLevel(name: string): LevelDef {
  const level = levelById(name) ?? LEVELS[Number(name) - 1]
  if (level) return level
  console.error(`no level "${name}" (use ${LEVELS.map((l) => l.id).join(', ')}, or 1 to ${LEVELS.length})`)
  process.exit(1)
}

/** A registered build by its entry (a oneKind entry by its dotted name, oneKind.lancegrass) or its name. */
function startBuild(level: LevelDef, name: string): Build {
  const builds = BUILDS[level.id]!
  const [entry, kind] = name.split('.')
  const keyed = (builds as unknown as Record<string, unknown>)[entry!]
  const found = kind === undefined ? keyed : (keyed as Record<string, unknown> | undefined)?.[kind]
  const build =
    (found as Build | Build[] | undefined) ?? samplesOf(builds).find((b) => b.script.name === name)
  // A whole record (`--start oneKind`, no kind named) or a list is no build to climb from.
  if (build && !Array.isArray(build) && 'script' in build) return build
  console.error(`no build "${name}" on ${level.id}`)
  process.exit(1)
}

function brief(o: Outcome): string {
  return o.won ? `won with ${o.bitesLeft}` : `lost in wave ${o.lostInWave + 1}`
}

if (values.search !== undefined) {
  const level = findLevel(values.search)
  const policy = values.bonuses as BonusPolicy
  if (!['none', 'greedy', 'smart'].includes(policy)) {
    console.error(`no bonus policy "${policy}" (use none, greedy or smart)`)
    process.exit(1)
  }
  const from = values.start === undefined ? undefined : startBuild(level, values.start)
  const started = performance.now()
  const searched = values.apple === undefined ? level : { ...level, appleBites: Number(values.apple) }
  const startDew = values.walls
    ? wallBudget(level)
    : values['start-dew'] === undefined
      ? undefined
      : Number(values['start-dew'])
  const untilWave = values.walls
    ? GATES.hopelessByWave
    : values['until-wave'] === undefined
      ? undefined
      : Number(values['until-wave'])
  const found = search(searched, {
    iterations: Number(values.iterations ?? '4000'),
    seed: Number(values.seed),
    plants: values.walls ? ['bramblet'] : values.plants ? (values.plants.split(',') as PlantId[]) : undefined,
    noMaze: values['no-maze'],
    bonuses: policy,
    // More bites than the real apple has means "bites first, always", whatever apple is searched on.
    minBites: Number(values['min-bites']) > level.appleBites ? Infinity : Number(values['min-bites']),
    start: from?.script.calms.flat(),
    startTactics: from?.tactics,
    slack: Number(values.slack),
    midWave: values.mid,
    rush: values.rush,
    hand: values.hand,
    dropShare: Number(values['drop-share']),
    freezeList: values['freeze-list'],
    startDew,
    untilWave,
  })
  const o = found.outcome
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  const lines: string[] = []
  lines.push(`${level.name} seed ${values.seed}: best of ${found.games} games in ${seconds} s`)
  const opening = untilWave === undefined ? '' : ` after ${o.wavesCleared} waves`
  lines.push(
    o.won || (untilWave !== undefined && o.lostInWave < 0)
      ? `kept ${o.bitesLeft} of ${searched.appleBites} bites${opening} for ${o.dewSpent} dew (taken ${searched.appleBites - o.bitesLeft}: ${o.waves.map((w) => w.bites).join(' ')})`
      : `lost in wave ${o.lostInWave + 1} after spending ${o.dewSpent} dew`,
  )
  // The same list on the real level: as it was searched, and under every policy with the same tactics.
  const { drops: _drops, ...style } = found.tactics
  const real: string[] = []
  if (found.tactics.drops) {
    real.push(`as searched: ${brief(play(level, found.script, { startDew, ...found.tactics }))}`)
  }
  for (const bonuses of POLICIES) {
    real.push(`${bonuses}: ${brief(play(level, found.script, { startDew, bonuses, ...style }))}`)
  }
  lines.push(`on the real apple (${level.appleBites} bites): ${real.join('; ')}`)
  lines.push('shopping list, bought in this order as soon as each can be paid for:')
  for (const purchase of found.script.calms[0] ?? []) lines.push(`  ${describePurchase(purchase)}`)
  const style2 = Object.keys(style).length > 0
  lines.push(
    style2
      ? `as one list: ${JSON.stringify(notation(found.script))}`
      : `as a script, calm by calm: ${JSON.stringify(notation(asCalms(level, found)))}`,
  )
  lines.push(`tactics: ${JSON.stringify(found.tactics)}`)
  if (values.json) {
    const realGame = play(level, found.script, { startDew, bonuses: policy, ...found.tactics })
    lines.push(
      `JSON ${JSON.stringify({
        level: level.id,
        seed: Number(values.seed),
        iterations: Number(values.iterations ?? '4000'),
        taken: searched.appleBites - o.bitesLeft,
        perWave: o.waves.map((w) => w.bites),
        dew: o.dewSpent,
        real: brief(realGame),
        realBites: realGame.won ? realGame.bitesLeft : -1,
        list: notation(found.script),
        calms: notation(asCalms(level, found)),
        tactics: found.tactics,
      })}`,
    )
  }
  // One write, so that searches run in parallel do not interleave their output.
  console.log(lines.join('\n'))
} else if (values.research) {
  const started = performance.now()
  const round: ResearchRound =
    values.iterations === undefined && values.seeds === undefined
      ? RESEARCH_ROUND
      : {
          seeds: RESEARCH_ROUND.seeds.slice(0, Number(values.seeds ?? RESEARCH_ROUND.seeds.length)),
          noMazeIterations: Number(values.iterations ?? RESEARCH_ROUND.noMazeIterations),
          wallsIterations: Number(values.iterations ?? RESEARCH_ROUND.wallsIterations),
          lanceIterations: Number(values.iterations ?? RESEARCH_ROUND.lanceIterations),
        }
  const smoke = round !== RESEARCH_ROUND
  if (smoke)
    console.log('A SMALLER ROUND than the fixed one: a smoke test, never a verdict on the registry.\n')
  let stale = 0
  for (const level of values.level === undefined ? LEVELS : [findLevel(values.level)]) {
    console.log(level.name)
    research(level, BUILDS[level.id]!, round, (verdict) => {
      if (!verdict.ok) stale += 1
      console.log(formatVerdict(verdict))
    })
    console.log('')
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(0)
  const tail = `${seconds} s${smoke ? ', a smaller round' : ''}`
  console.log(
    stale === 0
      ? `The registry holds: no search of the round did better (${tail}).`
      : `${stale} search(es) found what the registry lacks (${tail}): register them and run the gates.`,
  )
  if (stale > 0) process.exit(1)
} else {
  const started = performance.now()
  const unsound = validateCampaign(LEVELS, AREAS, DEFS, CAMPAIGN, TAUGHT)
  if (unsound.length > 0) {
    console.error(`the campaign is not sound:\n${unsound.map((p) => `  ${p}`).join('\n')}`)
    process.exit(1)
  }
  let failed = 0
  let noted = 0
  const reports = (values.level === undefined ? LEVELS : [findLevel(values.level)]).map((level) =>
    evaluateLevel(level),
  )
  for (const report of reports) {
    failed += failures(report).length
    noted += notes(report).length
    console.log(`${formatReport(report)}\n`)
  }
  console.log(`Tiers (gate L: no step pays more per dew than tier 1)\n${tierTable(DEFS)}\n`)
  // G7 compares levels, so it is only judged when the whole campaign was played.
  if (values.level === undefined) {
    const curve = evaluateCurve(reports)
    failed += curve.filter(isFailure).length
    console.log(`Campaign\n${formatGates(curve)}\n`)
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(2)
  const tail = `${noted} note(s), ${seconds} s`
  console.log(failed === 0 ? `All gates pass (${tail}).` : `${failed} gate(s) FAILED (${tail}).`)
  if (failed > 0) process.exit(1)
}

/** One search of the research round: its verdict, its lines, and what to register when it is stale. */
function formatVerdict(v: ResearchVerdict): string {
  const lines = [`${v.ok ? 'pass' : 'FAIL'}  ${v.search.label}`]
  for (const gate of v.gates) if (!gate.ok) lines.push(`      would fail: ${gate.gate}: ${gate.detail}`)
  for (const line of v.lines) lines.push(`      ${line.ok ? 'ok  ' : 'MORE'}  ${line.line}: ${line.detail}`)
  if (!v.ok) {
    const { drops, ...style } = v.found.tactics
    lines.push(`      list: ${JSON.stringify(notation(v.found.script))}`)
    lines.push(`      tactics: ${JSON.stringify(style)}${drops ? `, drops: '${dropNotation(drops)}'` : ''}`)
  }
  return lines.join('\n')
}
