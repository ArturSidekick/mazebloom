import { describe, expect, it, vi } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { BUILDS, script } from './builds.ts'
import { GATES } from './gates.ts'
import { play, type Outcome } from './play.ts'
import {
  RESEARCH_ROUND,
  bitesBetter,
  compareLine,
  research,
  researchSearches,
  strongestExploit,
} from './research.ts'

// The smoke round below plays every registered sample of a level once, under every policy.
vi.setConfig({ testTimeout: 120_000 })

const ANY: Outcome = play(LEVELS[0]!, script('none', []))
const wonWith = (bitesLeft: number): Outcome => ({ ...ANY, won: true, lostInWave: -1, bitesLeft })
const lostIn = (wave: number): Outcome => ({ ...ANY, won: false, lostInWave: wave, bitesLeft: 0 })

describe('balance:search judges a result line by line against the registry', () => {
  it('a win over a loss, then more bites; a loss is never better by bites', () => {
    expect(bitesBetter(lostIn(7), wonWith(3))).toBe(0)
    expect(bitesBetter(lostIn(7), lostIn(2))).toBe(0)
    expect(bitesBetter(wonWith(1), lostIn(7))).toBe(Infinity)
    expect(bitesBetter(wonWith(1), null)).toBe(Infinity)
    expect(bitesBetter(wonWith(9), wonWith(7))).toBe(2)
    expect(bitesBetter(wonWith(6), wonWith(7))).toBe(-1)
  })

  it(`a line holds up to ${GATES.searchSlackBites} bite better than its strongest registered game`, () => {
    const registered = [
      { bot: 'old', outcome: wonWith(7) },
      { bot: 'older', outcome: lostIn(3) },
    ]
    const by = (outcome: Outcome) => compareLine('line', [{ bot: 'found', outcome }], registered)
    expect(by(wonWith(7 + GATES.searchSlackBites)).ok).toBe(true)
    const over = by(wonWith(8 + GATES.searchSlackBites))
    expect(over.ok).toBe(false)
    expect(over.detail).toContain(`${1 + GATES.searchSlackBites} bites better`)
    expect(over.detail).toContain('registered best old: won, 7 bites left')
    expect(by(lostIn(7)).ok).toBe(true)
  })

  it('a win where every registered game of the line loses is more than the slack', () => {
    const verdict = compareLine(
      'line',
      [{ bot: 'found', outcome: wonWith(1) }],
      [{ bot: 'old', outcome: lostIn(6) }],
    )
    expect(verdict.ok).toBe(false)
    expect(verdict.detail).toMatch(/a win where every registered game loses/)
    expect(compareLine('line', [], [{ bot: 'old', outcome: lostIn(6) }]).ok).toBe(true)
  })
})

describe('the fixed round', () => {
  it.each(LEVELS)('$name: every search of the round, from the registered starts', (level) => {
    const builds = BUILDS[level.id]!
    const searches = researchSearches(level, builds)
    const seeds = RESEARCH_ROUND.seeds.length
    const exploit = strongestExploit(level, builds)
    const lance = builds.oneKind?.lancegrass !== undefined && level.maxTier !== 3
    const joint = searches.filter((s) => s.label.startsWith('joint'))
    expect(joint.length).toBe(seeds * (exploit ? 2 : 1))
    expect(searches.filter((s) => s.label.startsWith('calm-only')).length).toBe(seeds)
    expect(searches.filter((s) => s.entry === 'wallsFound').length).toBe(builds.wallsFound ? seeds : 0)
    expect(searches.filter((s) => s.entry === 'oneKind.lancegrass').length).toBe(lance ? seeds : 0)
    for (const s of joint) {
      expect(s.options).toMatchObject({ noMaze: true, midWave: true, hand: true, bonuses: 'smart' })
      expect(s.options.rush).toBe(level.allowRush)
      expect(s.options.iterations).toBe(RESEARCH_ROUND.noMazeIterations)
      expect(s.options.minBites).toBe(Infinity)
    }
    for (const s of searches.filter((x) => x.entry === 'wallsFound')) {
      expect(s.options).toMatchObject({ plants: ['bramblet'], bonuses: 'greedy', hand: true })
      expect(s.options.untilWave).toBe(GATES.hopelessByWave)
    }
    expect(new Set(searches.map((s) => s.options.seed))).toEqual(new Set(RESEARCH_ROUND.seeds))
  })

  it('a smaller round plays, judges every result and is deterministic', () => {
    const level = LEVELS[0]!
    const tiny = { seeds: [1], noMazeIterations: 1, wallsIterations: 1, lanceIterations: 1 }
    const first = research(level, BUILDS[level.id]!, tiny)
    const again = research(level, BUILDS[level.id]!, tiny)
    expect(first.length).toBe(researchSearches(level, BUILDS[level.id]!, tiny).length)
    for (const verdict of first) {
      expect(verdict.lines.length).toBeGreaterThan(0)
      expect(verdict.gates.length).toBeGreaterThan(0)
    }
    expect(again.map((v) => [v.ok, v.found.outcome.hash])).toEqual(
      first.map((v) => [v.ok, v.found.outcome.hash]),
    )
  })
})
