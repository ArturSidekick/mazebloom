/**
 * Command-line entry for `npm run balance` (Node runs TypeScript directly).
 *
 *   node src/bot/run.ts [--level <level>]   every level (or one): a table of bots, then the gates.
 *                                           Exit code 1 when a gate fails.
 *   node src/bot/run.ts --search <level>    hill-climb for the cheapest winning build on one level
 *        [--iterations 4000] [--seed 1] [--plants bramblet,lancegrass] [--no-maze] [--bonuses]
 *        [--min-bites 14]
 *
 * This is the one file in src/bot that may use Node; everything it calls is headless.
 */
import { parseArgs } from 'node:util'
import { LEVELS, levelById } from '../data/levels.ts'
import type { LevelDef, PlantId } from '../sim/types.ts'
import { evaluateLevel, failures, formatReport } from './gates.ts'
import { describePurchase } from './play.ts'
import { search } from './search.ts'

const { values } = parseArgs({
  options: {
    search: { type: 'string' },
    level: { type: 'string' },
    iterations: { type: 'string', default: '4000' },
    seed: { type: 'string', default: '1' },
    plants: { type: 'string' },
    'no-maze': { type: 'boolean', default: false },
    bonuses: { type: 'boolean', default: false },
    'min-bites': { type: 'string', default: '14' },
  },
})

function findLevel(name: string): LevelDef {
  const level = levelById(name) ?? LEVELS[Number(name) - 1]
  if (level) return level
  console.error(`no level "${name}" (use ${LEVELS.map((l) => l.id).join(', ')}, or 1 to ${LEVELS.length})`)
  process.exit(1)
}

if (values.search !== undefined) {
  const level = findLevel(values.search)
  const started = performance.now()
  const found = search(level, {
    iterations: Number(values.iterations),
    seed: Number(values.seed),
    plants: values.plants ? (values.plants.split(',') as PlantId[]) : undefined,
    noMaze: values['no-maze'],
    bonuses: values.bonuses ? 'greedy' : 'none',
    minBites: Number(values['min-bites']),
  })
  const o = found.outcome
  console.log(
    `${level.name}: best of ${found.games} games in ${((performance.now() - started) / 1000).toFixed(1)} s`,
  )
  console.log(
    o.won
      ? `won with ${o.bitesLeft} bites left for ${o.dewSpent} dew`
      : `lost in wave ${o.lostInWave + 1} after spending ${o.dewSpent} dew`,
  )
  console.log('shopping list, bought in this order as soon as each can be paid for:')
  for (const purchase of found.script.calms[0] ?? []) console.log(`  ${describePurchase(purchase)}`)
} else {
  const started = performance.now()
  let failed = 0
  let notes = 0
  for (const level of values.level === undefined ? LEVELS : [findLevel(values.level)]) {
    const report = evaluateLevel(level)
    failed += failures(report).length
    notes += report.notes.length
    console.log(`${formatReport(report)}\n`)
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(2)
  const noted = notes === 0 ? '' : ` ${notes} note(s) above name what the gates do not judge.`
  console.log(
    failed === 0
      ? `All gates pass (${seconds} s).${noted}`
      : `${failed} gate(s) FAILED (${seconds} s).${noted}`,
  )
  if (failed > 0) process.exit(1)
}
