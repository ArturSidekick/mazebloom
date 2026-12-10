import { describe, expect, it, vi } from 'vitest'
import { LEVELS, wave } from '../data/levels.ts'
import { PLANTS } from '../data/plants.ts'
import {
  BUILDS,
  checkBuild,
  dropNotation,
  drops,
  lateOf,
  lazyOf,
  notation,
  purchase,
  samplesOf,
  script,
  wallBudget,
  type Build,
} from './builds.ts'
import {
  evaluateCurve,
  evaluateLevel,
  failures,
  formatGates,
  formatReport,
  GATES,
  hardTactics,
  isFailure,
  judgeNoMaze,
  LEVEL_GATES,
  notes,
  POLICIES,
  purseSlack,
  sensibleFloor,
  type LevelGates,
  type LevelReport,
  type NoMazeGame,
} from './gates.ts'
import { createWorld, step } from '../sim/index.ts'
import { TICK_RATE } from '../sim/constants.ts'
import type { LevelDef } from '../sim/types.ts'
import { greedyBonus, play, totalDew, type Outcome } from './play.ts'
import { asCalms, search } from './search.ts'
import { createSmartBonus } from './smart.ts'

// Whichever test first asks for a level's report plays the whole level: every registered build under
// every policy and tactic. That is a few seconds on a laptop and three times that on a CI runner, so
// the default of 5 s is too short here; a test that truly hangs still fails.
vi.setConfig({ testTimeout: 120_000 })

/**
 * The report of a shipping level on its registered builds, played once: every game is deterministic
 * (a test below holds play to that) and nothing here changes a report it was handed.
 */
const REPORTS = new Map<string, LevelReport>()
function reportOf(level: LevelDef): LevelReport {
  let report = REPORTS.get(level.id)
  if (!report) REPORTS.set(level.id, (report = evaluateLevel(level)))
  return report
}

describe('balance gates', () => {
  it.each(LEVELS)('$name passes every gate', (level) => {
    const report = reportOf(level)
    // On a failure the whole table is the message: which bot did what, and which gate it broke.
    if (failures(report).length > 0) throw new Error(`balance gates violated\n\n${formatReport(report)}\n`)
  })

  it('the campaign gets no easier for a first-time player, by either measure', () => {
    const curve = evaluateCurve(LEVELS.map(reportOf))
    expect(curve.length).toBe(2)
    if (curve.some((g) => !g.ok)) throw new Error(`balance gates violated\n\n${formatGates(curve)}\n`)
  })

  it('the curve gates fail when a later level is kinder, or when a level was not played', () => {
    const reports = LEVELS.map(reportOf)
    const keeping = (bites: number[], slack: number[]) =>
      reports.map((r, i) => ({
        ...r,
        slowLearner: { ...r.slowLearner!, won: true, bitesLeft: bites[i]! },
        purseSlack: slack[i]!,
      }))
    const verdicts = (rs: typeof reports) => evaluateCurve(rs).map((g) => g.ok)
    expect(verdicts(keeping([9, 9, 5], [40, 40, 10]))).toEqual([true, true])
    expect(verdicts(keeping([9, 5, 6], [40, 40, 10]))).toEqual([false, true])
    expect(verdicts(keeping([9, 9, 5], [40, 45, 10]))).toEqual([true, false])
    // A reasonable build that loses has no purse to spare at all: -1, which fails the gate.
    expect(verdicts(keeping([9, 9, 5], [40, -1, -1]))).toEqual([true, false])
    expect(verdicts([reports[0]!, { ...reports[1]!, slowLearner: null }])[0]).toBe(false)
  })

  it('purse slack is the dew the reasonable build can start without and still win', () => {
    for (const level of LEVELS) {
      const build = BUILDS[level.id]!.reasonable.script
      const slack = purseSlack(level, build)
      expect(slack % GATES.purseStep).toBe(0)
      expect(play(level, build, { startDew: level.startDew - slack }).won).toBe(true)
      if (slack + GATES.purseStep <= level.startDew) {
        expect(play(level, build, { startDew: level.startDew - slack - GATES.purseStep }).won).toBe(false)
      }
    }
    expect(purseSlack(LEVELS[0]!, script('none', []))).toBe(-1)
  })

  it('a level that owes a second answer fails without a lanceOnly or an alternative build', () => {
    const level = LEVELS[1]!
    const { lanceOnly: _lance, alternative: _other, ...rest } = BUILDS[level.id]!
    const missing = failures(evaluateLevel(level, rest)).map((g) => g.detail)
    expect(missing).toContain('no lanceOnly build is registered')
    expect(missing).toContain('no alternative build is registered')
  })

  it('a level fails without a searched walls-only maze', () => {
    const level = LEVELS[1]!
    const { wallsFound: _walls, ...rest } = BUILDS[level.id]!
    const missing = failures(evaluateLevel(level, rest)).map((g) => g.detail)
    expect(missing).toContain('no wallsFound build is registered')
  })

  it('a build that should lose is played under every bonus policy', () => {
    const report = reportOf(LEVELS[0]!)
    const bots = report.rows.map((r) => r.bot)
    for (const name of ['none', 'wallsOnly', 'lazy', 'noMaze', 'noMaze (search)']) {
      expect(bots).toContain(name)
      for (const policy of POLICIES.slice(1)) expect(bots).toContain(`${name} + ${policy}`)
    }
  })

  it.each(LEVELS)('$name: every no-maze sample is also played with the tactics of a veteran', (level) => {
    const builds = BUILDS[level.id]!
    const bots = reportOf(level).rows.map((r) => r.bot)
    const hard = level.allowRush ? '[mid, rush]' : '[mid]'
    for (const build of [builds.noMaze, builds.noMazeFound, ...(builds.exploits ?? [])]) {
      const name = build.script.name
      expect(hardTactics(level, build).midWave).toBe(true)
      expect(hardTactics(level, build).rushBelow !== undefined).toBe(level.allowRush)
      for (const policy of POLICIES) {
        expect(bots).toContain(policy === 'none' ? `${name} ${hard}` : `${name} ${hard} + ${policy}`)
      }
      if (build.tactics?.drops) expect(bots).toContain(`${name} [as found]`)
    }
  })

  it.each(LEVELS)('$name: every registered sample has a name of its own', (level) => {
    const names = samplesOf(BUILDS[level.id]!).map((b) => b.script.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it.each(LEVELS)('$name plays the same game every time', (level) => {
    const builds = BUILDS[level.id]!
    for (const bonuses of POLICIES) {
      const first = play(level, builds.reasonable.script, { bonuses })
      const second = play(level, builds.reasonable.script, { bonuses })
      expect(second).toEqual(first)
      expect(second.hash).toBe(first.hash)
    }
  })

  it('scaling insect hp for one game leaves the data as it was', () => {
    const level = LEVELS[0]!
    const before = play(level, BUILDS[level.id]!.reasonable.script)
    play(level, BUILDS[level.id]!.reasonable.script, { hpScale: 1.5 })
    expect(play(level, BUILDS[level.id]!.reasonable.script)).toEqual(before)
  })
})

describe('G1, the maze must matter: by policy, as found, and the margin', () => {
  // Limits unlike any shipping level's, and outcomes made up: this is the judge, not the data.
  const limits: LevelGates = {
    noMazeBites: 5,
    noMazeBehind: true,
    reasonableBites: [11, 17],
    secondAnswer: false,
  }
  const mustLose: LevelGates = { ...limits, noMazeBites: -1 }
  const any = play(LEVELS[0]!, script('none', []))
  const won = (bitesLeft: number): Outcome => ({ ...any, won: true, lostInWave: -1, bitesLeft })
  const lost = (wave: number): Outcome => ({ ...any, won: false, lostInWave: wave, bitesLeft: 0 })
  const policy = (bot: string, outcome: Outcome): NoMazeGame => ({ bot, outcome, asFound: false })
  const found = (bot: string, outcome: Outcome): NoMazeGame => ({ bot, outcome, asFound: true })
  /** A reasonable game far enough ahead that the margin never decides the case in hand. */
  const ahead = won(limits.reasonableBites[1])
  const verdicts = (l: LevelGates, games: NoMazeGame[], reasonable = ahead) =>
    judgeNoMaze(l, games, reasonable).map((g) => g.ok)

  it('the sensible floor is the lower end of the G2 window, and the as-found line says it', () => {
    expect(sensibleFloor(limits)).toBe(limits.reasonableBites[0])
    for (const level of LEVELS) {
      expect(sensibleFloor(LEVEL_GATES[level.id]!)).toBe(LEVEL_GATES[level.id]!.reasonableBites[0])
    }
    const [, asFound] = judgeNoMaze(limits, [found('x [as found]', lost(1))], ahead)
    expect(asFound!.gate).toContain(`fewer than ${limits.reasonableBites[0]} bites`)
  })

  it('play by policy is held to noMazeBites, on its own rows only', () => {
    expect(verdicts(limits, [policy('a', lost(2)), policy('b', won(5))])).toEqual([true, true, true])
    expect(verdicts(limits, [policy('a', lost(2)), policy('b', won(6))])).toEqual([false, true, true])
    // A tick-exact game above noMazeBites and below the band is no failure of the policy line.
    expect(verdicts(limits, [policy('a', won(5)), found('a [as found]', won(10))])).toEqual([
      true,
      true,
      true,
    ])
  })

  it('play as found is held under the sensible band: fewer than its lower end', () => {
    const games = (bites: number) => [policy('a', lost(3)), found('a [as found]', won(bites))]
    expect(verdicts(limits, games(10))).toEqual([true, true, true])
    expect(verdicts(limits, games(11))).toEqual([true, false, true])
    expect(verdicts(limits, games(12), won(20))).toEqual([true, false, true])
  })

  it('where play by policy has to lose, play as found has to lose as well', () => {
    expect(verdicts(mustLose, [policy('a', lost(1)), found('a [as found]', lost(4))])).toEqual([
      true,
      true,
      true,
    ])
    expect(verdicts(mustLose, [policy('a', lost(1)), found('a [as found]', won(1))])).toEqual([
      true,
      false,
      true,
    ])
    expect(verdicts(mustLose, [policy('a', won(1)), found('a [as found]', lost(4))])).toEqual([
      false,
      true,
      true,
    ])
  })

  it('the margin below reasonable counts every row, as found included, and is asked only where the level asks', () => {
    const behind = GATES.noMazeBitesBehind
    const games = [policy('a', won(2)), found('a [as found]', won(4))]
    expect(verdicts(limits, games, won(4 + behind))).toEqual([true, true, true])
    expect(verdicts(limits, games, won(4 + behind - 1))).toEqual([true, true, false])
    // A reasonable build that loses is behind nothing.
    expect(verdicts(limits, games, lost(3))).toEqual([true, true, false])
    // When every game loses the margin is all the reasonable build keeps.
    expect(verdicts(limits, [policy('a', lost(2))], won(behind))).toEqual([true, true, true])
    expect(verdicts(limits, [policy('a', lost(2))], won(behind - 1))).toEqual([true, true, false])
    expect(judgeNoMaze({ ...limits, noMazeBehind: false }, games, won(4)).length).toBe(2)
  })

  it('each line names its strongest row and what it did', () => {
    const games = [
      policy('weak', lost(1)),
      policy('strong', lost(4)),
      found('timed [as found]', won(3)),
      found('best timed [as found]', won(7)),
    ]
    const [byPolicy, asFound, behind] = judgeNoMaze(limits, games, ahead).map((g) => g.detail)
    expect(byPolicy).toBe('all 2 games lose; the furthest, strong: lost in wave 5')
    expect(asFound).toBe('best timed [as found]: won, 7 bites left')
    expect(behind).toContain(`${limits.reasonableBites[1] - 7} below`)
    expect(behind).toContain('best timed [as found]: won, 7 bites left')
  })

  it('a level with no hand-timed sample says that nothing was judged as found', () => {
    const [, asFound] = judgeNoMaze(limits, [policy('a', lost(1))], ahead)
    expect(asFound).toMatchObject({ ok: true, detail: expect.stringMatching(/nothing was judged/) })
  })

  it.each(LEVELS)('$name: the table prints the lines of G1 apart, each naming one of its rows', (level) => {
    const report = reportOf(level)
    const lines = report.gates.filter((g) => g.gate.startsWith('G1 '))
    const kinds = ['G1 by policy', 'G1 as found', 'G1 behind'].slice(0, lines.length)
    expect(lines.length).toBe(LEVEL_GATES[level.id]!.noMazeBehind ? 3 : 2)
    lines.forEach((line, i) => {
      expect(line.gate.startsWith(kinds[i]!)).toBe(true)
      expect(report.rows.some((r) => line.detail.includes(`${r.bot}: `))).toBe(true)
    })
    expect(lines[0]!.detail).not.toContain('[as found]')
    expect(lines[1]!.detail).toContain('[as found]')
  })

  it('a registered exploit whose [as found] row reaches the sensible band fails G1', () => {
    // The hand-timed samples of a level take some number of bites whatever the apple holds (found here
    // on an apple too big to lose). On an apple that leaves the best of them exactly the lower end of
    // the band the as-found line fails; with one bite fewer it holds. No shipping number is assumed,
    // nor that the samples still win on the real apple.
    const level = LEVELS.find((l) => LEVEL_GATES[l.id]!.noMazeBites >= 0)!
    const builds = BUILDS[level.id]!
    const floor = sensibleFloor(LEVEL_GATES[level.id]!)
    const timed = [builds.noMazeFound, ...(builds.exploits ?? [])].filter((b) => b.tactics?.drops)
    expect(timed.length).toBeGreaterThan(0)
    const huge = 1000
    const taken = timed.map((b) => {
      const outcome = play({ ...level, appleBites: huge }, b.script, b.tactics)
      expect(outcome.won).toBe(true)
      return huge - outcome.bitesLeft
    })
    const least = Math.min(...taken)
    const asFound = (appleBites: number) =>
      evaluateLevel({ ...level, appleBites }).gates.find((g) => g.gate.startsWith('G1 as found'))!
    const inBand = asFound(least + floor)
    expect(inBand.ok).toBe(false)
    expect(isFailure(inBand)).toBe(true)
    expect(inBand.detail).toMatch(new RegExp(`\\[as found\\]: won, ${floor} bites left$`))
    expect(asFound(least + floor - 1)).toMatchObject({
      ok: true,
      detail: expect.stringMatching(new RegExp(`\\[as found\\]: won, ${floor - 1} bites left$`)),
    })
  })

  // Hand-timed drops go stale with any data change, and a stale sample quietly proves nothing. A sample
  // registered with what it did when found (Build.found) is held to that here. The numbers live in the
  // registry next to the drops they describe, so a retune costs no repair in this file: whoever re-times
  // the drops (header of gates.ts) records the new game in the same edit.
  it.each(LEVELS)('$name: every sample with a recorded game still plays it as found', (level) => {
    const report = reportOf(level)
    for (const build of recordedSamples(level)) {
      const row = report.rows.find((r) => r.bot === `${build.script.name} [as found]`)
      expect(row, `${build.script.name} has no [as found] row`).toBeDefined()
      expect(staleness(build, row!.outcome)).toBeNull()
    }
  })

  it('a recorded sample is stale once a drop misses, it loses, or it plays another game', () => {
    // Made up on the spot, so that no shipping record has to exist: a retune may leave none.
    const base = play(LEVELS[0]!, script('none', []))
    const game = { ...base, won: true, bitesLeft: 5, hash: 1, dropsMissed: 0 }
    const sample: Build = {
      kind: 'noMaze',
      script: script('sample', []),
      routes: [],
      found: { bitesLeft: 5, hash: 1 },
    }
    expect(staleness(sample, game)).toBeNull()
    expect(staleness(sample, { ...game, dropsMissed: 1 })).toMatch(/1 of its drops missed/)
    expect(staleness(sample, { ...game, bitesLeft: 4 })).toMatch(/won, 4 bites left, registered with 5/)
    expect(staleness(sample, { ...game, won: false, bitesLeft: 0, lostInWave: 2 })).toMatch(/lost in wave 3/)
    expect(staleness(sample, { ...game, hash: 2 })).toMatch(/another game/)
  })
})

/** The registered samples of a level that carry a record of the game they were found with. */
function recordedSamples(level: LevelDef): Build[] {
  const builds = BUILDS[level.id]!
  return [builds.noMaze, builds.noMazeFound, ...samplesOf(builds)].filter((b) => b.found)
}

/** Why a sample no longer plays the game it was registered with, or null while it does. */
function staleness(build: Build, outcome: Outcome): string | null {
  const found = build.found!
  const why: string[] = []
  if (outcome.dropsMissed > 0) why.push(`${outcome.dropsMissed} of its drops missed`)
  if (!outcome.won || outcome.bitesLeft !== found.bitesLeft) {
    const now = outcome.won
      ? `won, ${outcome.bitesLeft} bites left`
      : `lost in wave ${outcome.lostInWave + 1}`
    why.push(`${now}, registered with ${found.bitesLeft} bites left`)
  } else if (outcome.hash !== found.hash)
    why.push(`another game (hash ${outcome.hash}, registered ${found.hash})`)
  return why.length > 0 ? `${build.script.name}: ${why.join('; ')}: re-time its drops` : null
}

describe('notes of the gate table', () => {
  it('a note is printed as a note and is never a failure, whatever it says', () => {
    const lines = formatGates([
      { gate: 'a gate that holds', ok: true, detail: 'd' },
      { gate: 'a gate that does not', ok: false, detail: 'd' },
      { gate: 'a note', ok: true, note: true, detail: 'd' },
    ]).split('\n')
    expect(lines.map((line) => line.split(' ')[0])).toEqual(['pass', 'FAIL', 'note'])
    expect(isFailure({ gate: 'a gate', ok: false, detail: '' })).toBe(true)
    expect(isFailure({ gate: 'a gate', ok: true, detail: '' })).toBe(false)
    expect(isFailure({ gate: 'a note', ok: true, note: true, detail: '' })).toBe(false)
    expect(isFailure({ gate: 'a note', ok: false, note: true, detail: '' })).toBe(false)
  })

  it.each(LEVELS)(
    '$name: "not for free" is a note wherever reasonable has a ceiling, and no gate',
    (level) => {
      const report = reportOf(level)
      const windowed = LEVEL_GATES[level.id]!.reasonableBites[1] < level.appleBites
      const lines = report.gates.filter((g) => g.gate.includes('not for free'))
      expect(lines.length > 0).toBe(windowed)
      expect(lines.every((g) => g.note === true && g.ok)).toBe(true)
      expect(notes(report)).toEqual(report.gates.filter((g) => g.note))
      for (const line of notes(report)) expect(failures(report)).not.toContain(line)
      const printed = formatReport(report).split('\n')
      for (const line of lines) expect(printed.find((p) => p.includes(line.gate))).toMatch(/^note /)
    },
  )

  it('the frugal note says what the flawless game costs against what reasonable spends', () => {
    const level = LEVELS.find((l) => BUILDS[l.id]!.frugal)!
    const builds = BUILDS[level.id]!
    const frugal = play(level, builds.frugal!.script)
    const reasonable = play(level, builds.reasonable.script)
    const line = notes(reportOf(level)).find((g) => g.gate.includes(`${GATES.frugalBites} or more bites`))!
    expect(line.detail).toContain(`reasonable spends ${reasonable.dewSpent} for ${reasonable.bitesLeft}`)
    if (frugal.won && frugal.bitesLeft >= GATES.frugalBites) {
      expect(line.detail).toContain(`${frugal.dewSpent} dew for ${frugal.bitesLeft}`)
    } else {
      expect(line.detail).toMatch(/search it again/)
    }
  })

  it('a stale frugal sample, and a missing one, are notes as well: neither fails the level', () => {
    const level = LEVELS.find((l) => BUILDS[l.id]!.frugal)!
    const builds = BUILDS[level.id]!
    const before = failures(reportOf(level)).map((g) => g.gate)
    // The reasonable build is held to a window below the frugal bar, so it can stand in for a stale sample.
    const stale = evaluateLevel(level, { ...builds, frugal: builds.reasonable })
    expect(
      notes(stale)
        .map((g) => g.detail)
        .join(),
    ).toMatch(/search it again/)
    expect(failures(stale).map((g) => g.gate)).toEqual(before)
    const { frugal: _frugal, ...rest } = builds
    const missing = evaluateLevel(level, rest)
    expect(notes(missing).map((g) => g.detail)).toContain('no frugal build is registered')
    expect(failures(missing).map((g) => g.gate)).toEqual(before)
  })
})

describe('build scripts', () => {
  it('reads the purchase notation', () => {
    expect(purchase('L3,5')).toEqual({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    expect(purchase('B10,0')).toEqual({ type: 'place', plant: 'bramblet', x: 10, y: 0 })
    expect(purchase('4,4>C')).toEqual({ type: 'grow', x: 4, y: 4, into: 'coilvine' })
    expect(purchase('-4,4')).toEqual({ type: 'sell', x: 4, y: 4 })
    expect(() => purchase('X1,1')).toThrow()
    expect(() => purchase('L1,1>C')).toThrow()
    expect(() => purchase('4,4')).toThrow()
    expect(script('s', ['B1,1 L2,2', '', '1,1>G']).calms.map((c) => c.length)).toEqual([2, 0, 1])
  })

  it('reads the drop notation, and writes it back', () => {
    const text = 'F2@430:12,2 S1@0:3,4'
    expect(drops(text)).toEqual([
      { wave: 1, t: 430, bonus: 'fire', x: 12, y: 2 },
      { wave: 0, t: 0, bonus: 'spray', x: 3, y: 4 },
    ])
    expect(dropNotation(drops(text))).toBe(text)
    expect(drops('')).toEqual([])
    expect(() => drops('X1@1:1,1')).toThrow()
    expect(() => drops('F1@1')).toThrow()
  })

  it('lazy keeps the first third of the purchases, late moves every calm one on', () => {
    const full = script('full', ['B1,1 L2,2', 'L3,3 L4,4', 'L5,5', 'L6,6 L7,7'])
    expect(lazyOf(full).calms).toEqual([[purchase('B1,1'), purchase('L2,2')], [], [], []])
    expect(lazyOf(script('one', ['L1,1 L2,2'])).calms).toEqual([[purchase('L1,1')]])
    expect(lateOf(full, 4).calms).toEqual([[], full.calms[0], full.calms[1], full.calms[2]])
    expect(lateOf(full, 6).calms).toEqual([[], ...full.calms])
  })

  it('checkBuild names an illegal purchase, a wrong route and a broken promise', () => {
    const level = LEVELS[0]!
    const sound = BUILDS[level.id]!.reasonable
    expect(checkBuild(level, sound)).toEqual([])
    expect(checkBuild(level, { ...sound, routes: [8] })[0]).toMatch(/routes are 14 steps, meant 8/)
    const onRock = { ...sound, script: script('bad', ['L4,0']) }
    expect(checkBuild(level, onRock)[0]).toMatch(/cannot place lancegrass at \(4, 0\) before wave 1: terrain/)
    const onTrail = { kind: 'noMaze' as const, routes: [14], script: script('bad', ['L4,4']) }
    expect(checkBuild(level, onTrail).join('\n')).toMatch(/on the default trail/)
    expect(checkBuild(level, onTrail).join('\n')).toMatch(/changes the route to 14/)
    const mixed = { kind: 'lanceOnly' as const, routes: [13, 13], script: script('bad', ['C3,3']) }
    expect(checkBuild(LEVELS[1]!, mixed)[0]).toMatch(/neither Lancegrass nor Bramblet/)
  })

  it('the walls-only budget is one and a half times all the dew of the level', () => {
    for (const level of LEVELS) expect(wallBudget(level)).toBe(Math.floor(totalDew(level) * 1.5))
  })
})

describe('play', () => {
  const level = LEVELS[0]!

  it('counts the most insects on the field at once', () => {
    const one = { ...level, waves: [wave('4A@0.5')] }
    expect(play(one, script('none', [])).peakInsects).toBe(4)
    // Far enough apart that the first has bitten before the second is out.
    const apart = { ...level, waves: [wave('1A', '1A+40')] }
    expect(play(apart, script('none', [])).peakInsects).toBe(1)
  })

  it('counts dead air: an empty field while the wave still has insects to send', () => {
    const steady = play({ ...level, waves: [wave('4A@0.5')] }, script('none', []))
    expect(steady.deadAirTicks).toBe(0)
    const gap = play({ ...level, waves: [wave('1A', '1A+40')] }, script('none', []))
    expect(gap.deadAirTicks).toBeGreaterThan(20 * TICK_RATE)
    expect(gap.deadAirTicks).toBeLessThan(40 * TICK_RATE)
    expect(gap.waves[0]!.deadAirTicks).toBe(gap.deadAirTicks)
    expect(gap.deadAirTicks / TICK_RATE).toBeGreaterThan(GATES.deadAirSeconds)
  })

  it('retries a purchase it cannot afford in later calms, in order, and reports it', () => {
    // 110 dew: the first Lancegrass is bought, the second and the third wait for income.
    const outcome = play(level, script('greedy shopper', ['B4,4 L3,5 L8,5 L2,1']))
    expect(outcome.retries.length).toBe(2)
    expect(outcome.retries[0]).toMatchObject({ purchase: purchase('L8,5'), intended: 0 })
    expect(outcome.retries[0]!.bought).toBeGreaterThan(0)
    expect(outcome.retries[1]!.bought).toBeGreaterThanOrEqual(outcome.retries[0]!.bought)
  })

  it('throws on an illegal script', () => {
    expect(() => play(level, script('cut', ['B4,1 B4,4 B4,8']))).toThrow(
      /cannot place bramblet at \(4, 8\).*blocks/,
    )
    expect(() => play(level, script('ghost', ['2,2>L']))).toThrow(/empty/)
  })

  it('greedy bonuses wait for the fight and for a threat worth a charge', () => {
    const world = createWorld(level)
    expect(greedyBonus(world)).toBeNull()
    // Wave 1 is six ants 1.2 s apart: never more than a few in one cloud, far under the floor.
    step(world, [{ type: 'call' }])
    for (let t = 0; t < 600 && world.phase === 'wave'; t++) {
      expect(greedyBonus(world)).toBeNull()
      world.events.length = 0
      step(world)
    }
  })

  it('with no plants every insect leaks until the apple is gone', () => {
    const outcome = play(level, script('none', []))
    expect(outcome.won).toBe(false)
    expect(outcome.bitesLeft).toBe(0)
    expect(outcome.kills).toBe(0)
    expect(outcome.dewSpent).toBe(0)
    expect(outcome.waves[0]).toMatchObject({ dewBanked: level.startDew, kills: 0 })
  })
})

describe('tactics', () => {
  const first = LEVELS[0]!
  const rushLevel = LEVELS.find((l) => l.allowRush)!
  const lance = PLANTS.lancegrass.cost

  it('by default nothing is bought during a fight and no wave is called early', () => {
    const outcome = play(rushLevel, BUILDS[rushLevel.id]!.reasonable.script)
    expect(outcome.rushes).toBe(0)
    expect(outcome.dropsMissed).toBe(0)
    expect(outcome.drops).toEqual([])
  })

  it('mid-wave buying buys the next purchase the moment a bounty pays for it', () => {
    // One wave, the tutorial opening, and a purse one dew short of a second Lancegrass: only a kill
    // can pay for it, and a bot that shops in calm never gets another calm.
    const opening = PLANTS.bramblet.cost + lance
    const one = { ...first, startDew: opening + lance - 1, waves: [wave('12A@1.2')] }
    const list = script('list', ['B4,4 L3,5 L8,5'])
    const calm = play(one, list)
    const mid = play(one, list, { midWave: true })
    expect(calm.kills).toBeGreaterThan(0)
    expect(calm.dewSpent).toBe(opening)
    expect(calm.retries).toMatchObject([{ intended: 0, bought: -1 }])
    expect(mid.dewSpent).toBe(opening + lance)
    expect(mid.retries).toMatchObject([{ intended: 0, bought: 1 }])
  })

  it('a tail rush calls the next wave during the fight, only where the level allows a rush', () => {
    const build = BUILDS[rushLevel.id]!.reasonable.script
    const rushed = play(rushLevel, build, { rushBelow: Infinity })
    expect(rushed.rushes).toBeGreaterThan(0)
    expect(rushed.rushes).toBeLessThan(rushLevel.waves.length)
    expect(rushed.ticks).toBeLessThan(play(rushLevel, build).ticks)
    const still = { ...rushLevel, allowRush: false }
    expect(play(still, build, { rushBelow: Infinity }).rushes).toBe(0)
  })

  it('the drops of a game, replayed as a hand-timed schedule, give the same game', () => {
    for (const level of LEVELS) {
      const late = lateOf(BUILDS[level.id]!.reasonable.script, level.waves.length)
      const greedy = play(level, late, { bonuses: 'greedy' })
      expect(greedy.drops.length).toBe(greedy.bonusesUsed)
      const replay = play(level, late, { drops: greedy.drops })
      expect(replay.hash).toBe(greedy.hash)
      expect(replay.dropsMissed).toBe(0)
    }
  })

  it('a drop whose wave never comes, or that the sim refuses, is counted as missed', () => {
    const outcome = play(first, BUILDS[first.id]!.reasonable.script, {
      drops: [
        { wave: first.waves.length, t: 0, bonus: 'spray', x: 0, y: 0 },
        { wave: 0, t: 30, bonus: 'spray', x: -1, y: 0 },
      ],
    })
    expect(outcome.bonusesUsed).toBe(0)
    expect(outcome.dropsMissed).toBe(2)
  })

  it('hand-timed drops replace the bonus policy', () => {
    const late = lateOf(BUILDS[first.id]!.reasonable.script, first.waves.length)
    const outcome = play(first, late, { bonuses: 'greedy', drops: [] })
    expect(outcome.bonusesUsed).toBe(0)
  })
})

describe('the smart bonus policy', () => {
  it('holds every charge in a calm and while nothing is going to leak', () => {
    const level = LEVELS[0]!
    const world = createWorld(level)
    const smart = createSmartBonus()
    expect(smart(world)).toBeNull()
    for (const p of BUILDS[level.id]!.reasonable.script.calms[0]!) step(world, [p])
    step(world, [{ type: 'call' }])
    // Wave 1 never reaches the apple of the reasonable build.
    for (let t = 0; t < 600 && world.phase === 'wave'; t++) {
      expect(smart(world)).toBeNull()
      world.events.length = 0
      step(world)
    }
  })

  it.each(LEVELS)('$name: saves a slow learner at least as many bites as the greedy policy', (level) => {
    const late = lateOf(BUILDS[level.id]!.reasonable.script, level.waves.length)
    const greedy = play(level, late, { bonuses: 'greedy' })
    const smart = play(level, late, { bonuses: 'smart' })
    expect(smart.won).toBe(true)
    expect(smart.bitesLeft).toBeGreaterThanOrEqual(greedy.bitesLeft)
  })

  it('never keeps a hopeless build alive for less long than no bonuses do', () => {
    for (const level of LEVELS) {
      const bare = play(level, script('none', []))
      const smart = play(level, script('none', []), { bonuses: 'smart' })
      expect(smart.lostInWave).toBeGreaterThanOrEqual(bare.lostInWave)
      expect(smart.bonusesUsed).toBeGreaterThan(0)
    }
  })
})

describe('search', () => {
  const level = LEVELS[1]!

  it('is seeded: the same options find the same build', () => {
    const options = { iterations: 40, seed: 3, noMaze: true, minBites: Infinity }
    expect(notation(search(level, options).script)).toEqual(notation(search(level, options).script))
  })

  it('a joint search finds tactics that replay the game it scored', () => {
    const options = {
      iterations: 40,
      seed: 5,
      noMaze: true,
      minBites: Infinity,
      slack: 3,
      midWave: true,
      rush: true,
      hand: true,
      bonuses: 'greedy' as const,
    }
    const found = search(level, options)
    expect(found.tactics.midWave).toBe(true)
    expect(play(level, found.script, found.tactics).hash).toBe(found.outcome.hash)
    expect(search(level, options).outcome.hash).toBe(found.outcome.hash)
  })

  it('a frozen list is left alone: only the drops are searched', () => {
    const start = BUILDS[level.id]!.noMaze.script.calms.flat()
    const found = search(level, {
      iterations: 30,
      seed: 2,
      noMaze: true,
      minBites: Infinity,
      hand: true,
      freezeList: true,
      bonuses: 'greedy',
      start,
    })
    // What the bot could never pay for is trimmed from the result; the rest is the list as given.
    const kept = found.script.calms.flat()
    expect(kept.length).toBeGreaterThan(0)
    expect(kept).toEqual(start.slice(0, kept.length))
  })

  it('a no-maze search only finds builds the no-maze gate accepts', () => {
    const found = search(level, { iterations: 60, seed: 1, noMaze: true, minBites: Infinity, slack: 3 })
    const calms = asCalms(level, found)
    const routes = createWorld(level).routes.map((r) => r.length - 1)
    expect(checkBuild(level, { kind: 'noMaze', routes, script: calms })).toEqual([])
    expect(calms.calms.flat().length).toBeGreaterThan(0)
  })
})
