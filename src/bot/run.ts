/**
 * Command-line entry for `npm run balance` (Node runs TypeScript directly).
 *
 *   node src/bot/run.ts [--level <level>]   every level (or one): a table of bots, then the gates.
 *                                           Exit code 1 when a gate fails.
 *   node src/bot/run.ts --search <level>    hill-climb for the cheapest winning build on one level
 *        [--iterations 4000] [--seed 1] [--plants bramblet,lancegrass] [--no-maze]
 *        [--bonuses none|greedy|smart] [--min-bites 14] [--start <build>] [--apple 500] [--slack 3]
 *
 * The search wins first, then reaches --min-bites, then saves dew. To look for the STRONGEST build (the
 * no-maze adversary of gate G1) ask for more bites than the apple has: --min-bites 99. --start names a
 * registered build of the level to climb from (noMaze, noMazeFound, reasonable, ...).
 * --apple searches on an apple of that many bites, so that a build that would lose still has a slope
 * to climb (bites taken, instead of the cliff between winning and losing); the list found is then
 * played on the real level under every bonus policy. --slack lets the climb step down by that many
 * bites early on (see SearchOptions.slack). The adversary search of G1 uses both.
 *
 * This is the one file in src/bot that may use Node; everything it calls is headless.
 */
import { parseArgs } from 'node:util'
import { LEVELS, levelById } from '../data/levels.ts'
import type { LevelDef, PlantId } from '../sim/types.ts'
import { BUILDS, notation, type Build } from './builds.ts'
import { POLICIES, evaluateCurve, evaluateLevel, failures, formatGates, formatReport } from './gates.ts'
import { describePurchase, play, type BonusPolicy } from './play.ts'
import { asCalms, search } from './search.ts'

const { values } = parseArgs({
  options: {
    search: { type: 'string' },
    level: { type: 'string' },
    iterations: { type: 'string', default: '4000' },
    seed: { type: 'string', default: '1' },
    plants: { type: 'string' },
    'no-maze': { type: 'boolean', default: false },
    bonuses: { type: 'string', default: 'none' },
    'min-bites': { type: 'string', default: '14' },
    start: { type: 'string' },
    apple: { type: 'string' },
    slack: { type: 'string', default: '0' },
  },
})

function findLevel(name: string): LevelDef {
  const level = levelById(name) ?? LEVELS[Number(name) - 1]
  if (level) return level
  console.error(`no level "${name}" (use ${LEVELS.map((l) => l.id).join(', ')}, or 1 to ${LEVELS.length})`)
  process.exit(1)
}

function startBuild(level: LevelDef, name: string): Build {
  const builds = BUILDS[level.id] as unknown as Record<string, Build | Build[] | undefined>
  const build = builds[name]
  if (build && !Array.isArray(build)) return build
  console.error(`no build "${name}" on ${level.id}`)
  process.exit(1)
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
  const found = search(searched, {
    iterations: Number(values.iterations),
    seed: Number(values.seed),
    plants: values.plants ? (values.plants.split(',') as PlantId[]) : undefined,
    noMaze: values['no-maze'],
    bonuses: policy,
    // More bites than the real apple has means "bites first, always", whatever apple is searched on.
    minBites: Number(values['min-bites']) > level.appleBites ? Infinity : Number(values['min-bites']),
    start: from?.script.calms.flat(),
    slack: Number(values.slack),
  })
  const o = found.outcome
  console.log(
    `${level.name}: best of ${found.games} games in ${((performance.now() - started) / 1000).toFixed(1)} s`,
  )
  console.log(
    o.won
      ? `won with ${o.bitesLeft} of ${searched.appleBites} bites left for ${o.dewSpent} dew`
      : `lost in wave ${o.lostInWave + 1} after spending ${o.dewSpent} dew`,
  )
  if (searched !== level) {
    const real = POLICIES.map((bonuses) => {
      const r = play(level, found.script, { bonuses })
      return `${bonuses}: ${r.won ? `won with ${r.bitesLeft}` : `lost in wave ${r.lostInWave + 1}`}`
    })
    console.log(`on the real apple (${level.appleBites} bites): ${real.join('; ')}`)
  }
  console.log('shopping list, bought in this order as soon as each can be paid for:')
  for (const purchase of found.script.calms[0] ?? []) console.log(`  ${describePurchase(purchase)}`)
  console.log(`as a script, calm by calm: ${JSON.stringify(notation(asCalms(level, found)))}`)
} else {
  const started = performance.now()
  let failed = 0
  const reports = (values.level === undefined ? LEVELS : [findLevel(values.level)]).map((level) =>
    evaluateLevel(level),
  )
  for (const report of reports) {
    failed += failures(report).length
    console.log(`${formatReport(report)}\n`)
  }
  // G7 compares levels, so it is only judged when the whole campaign was played.
  if (values.level === undefined) {
    const curve = evaluateCurve(reports)
    if (!curve.ok) failed += 1
    console.log(`Campaign\n${formatGates([curve])}\n`)
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(2)
  console.log(failed === 0 ? `All gates pass (${seconds} s).` : `${failed} gate(s) FAILED (${seconds} s).`)
  if (failed > 0) process.exit(1)
}
