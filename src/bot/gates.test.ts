import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { BUILDS, checkBuild, lateOf, lazyOf, purchase, script, wallBudget } from './builds.ts'
import { evaluateLevel, failures, formatReport } from './gates.ts'
import { createWorld, step } from '../sim/index.ts'
import { greedyBonus, play, totalDew } from './play.ts'

describe('balance gates', () => {
  it.each(LEVELS)('$name passes every gate', (level) => {
    const report = evaluateLevel(level)
    // On a failure the whole table is the message: which bot did what, and which gate it broke.
    if (failures(report).length > 0) throw new Error(`balance gates violated\n\n${formatReport(report)}\n`)
  })

  it('says out loud what the search found against the noMaze gate', () => {
    // The noMaze gate judges a hand-authored build. Where the strongest no-maze build the search found
    // would not pass it, the report has to say so. When tuning closes a gap this test fails: then drop
    // the note's level from the list (and its noMazeFound build, if it no longer teaches anything).
    const noted = LEVELS.filter((level) => evaluateLevel(level).notes.some((n) => n.startsWith('KNOWN GAP')))
    expect(noted.map((level) => level.id)).toEqual(['twin-burrows', 'rockery'])
  })

  it.each(LEVELS)('$name plays the same game every time', (level) => {
    const builds = BUILDS[level.id]!
    for (const bonuses of ['none', 'greedy'] as const) {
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
