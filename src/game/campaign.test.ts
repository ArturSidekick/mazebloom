/**
 * CAMPAIGN tests: the shell on the shipping game itself (src/data). Every expectation is derived from the
 * data, so a retune never breaks them; only First Furrow's cells are literal, because its terrain is
 * frozen (the tutorial points at fixed cells, and the first test below holds it to that).
 * The mechanics behind these are tested on fixtures in the other files.
 */
import { describe, expect, it } from 'vitest'
import { BUILDS } from '../bot/builds.ts'
import { DEFS } from '../data/defs.ts'
import { LEVELS } from '../data/levels.ts'
import { checkPlace, createWorld, step } from '../sim/index.ts'
import type { Command, World } from '../sim/types.ts'
import { defaultSave, recordWin } from './save.ts'
import { levelCards, menuScreen, resultInfo, waveNumber } from './screen.ts'
import { createSession, type Session } from './session.ts'
import { FIRST } from './testkit.ts'
import { FIRST_FURROW_TUTORIAL } from './tutorial.ts'

const IDS = LEVELS.map((l) => l.id)
const TUTORIAL_LEVEL = LEVELS[0]!

describe('the shipping First Furrow still suits its tutorial', () => {
  it('is the first level, on the terrain the tutorial (and its fixture) were written for', () => {
    expect(TUTORIAL_LEVEL.id).toBe('first-furrow')
    expect({ ...TUTORIAL_LEVEL, terrain: [...TUTORIAL_LEVEL.terrain] }).toMatchObject({
      cols: FIRST.cols,
      rows: FIRST.rows,
      terrain: [...FIRST.terrain],
      entrances: FIRST.entrances,
      apple: FIRST.apple,
    })
  })

  it('every hint is a buildable cell, every control pointed at is in the level, and the opening is affordable', () => {
    const world = createWorld(TUTORIAL_LEVEL, 1, DEFS)
    let cost = 0
    for (const s of FIRST_FURROW_TUTORIAL) {
      if (s.target?.kind === 'plant') {
        expect(TUTORIAL_LEVEL.plants, s.id).toContain(s.target.plant)
        // the opening steps each ask for one of the plant pointed at, on the hinted cell
        if (s.hint) {
          for (const cell of s.hint) {
            expect(checkPlace(world, s.target.plant, cell.x, cell.y), `${s.id} hint`).toMatchObject({
              ok: true,
            })
          }
          cost += DEFS.plants[s.target.plant].cost
        }
      }
      for (const cell of s.hint ?? [])
        expect(TUTORIAL_LEVEL.terrain[cell.y]![cell.x], `${s.id} hint`).toBe('.')
      if (s.target?.kind === 'bonus') expect(world.charges[s.target.bonus], s.id).toBeGreaterThan(0)
    }
    expect(cost).toBeGreaterThan(0)
    expect(TUTORIAL_LEVEL.startDew).toBeGreaterThanOrEqual(cost)
  })
})

describe('the menu of the shipping campaign', () => {
  it('a new player sees the first level open and the rest locked, in campaign order', () => {
    const screen = menuScreen(LEVELS, defaultSave())
    expect(screen.screen).toBe('menu')
    expect(levelCards(LEVELS, defaultSave()).map((c) => [c.id, c.number, c.unlocked, c.bestBites])).toEqual(
      LEVELS.map((level, i) => [level.id, i + 1, i === 0, null]),
    )
  })

  it('shows wins, what they unlocked, and the sound setting', () => {
    const best = TUTORIAL_LEVEL.appleBites - 3
    const save = { ...recordWin(defaultSave(), IDS, TUTORIAL_LEVEL.id, best).save, muted: true }
    const screen = menuScreen(LEVELS, save)
    if (screen.screen !== 'menu') throw new Error('not a menu')
    expect(screen.muted).toBe(true)
    expect(screen.levels.map((c) => [c.unlocked, c.bestBites, c.maxBites])).toEqual(
      LEVELS.map((level, i) => [i <= 1, i === 0 ? best : null, level.appleBites]),
    )
    expect(screen.levels[0]).toMatchObject({ name: TUTORIAL_LEVEL.name, blurb: TUTORIAL_LEVEL.blurb })
  })
})

function quietSession(level: (typeof LEVELS)[number], seed: number): Session {
  return createSession(
    level,
    { seed, tutorial: false, defs: DEFS },
    {
      renderer: { reset: () => {}, onEvents: () => {}, takeHitStop: () => 0 },
      audio: { onEvents: () => {}, play: () => {} },
    },
  )
}

describe('the shipping levels played through a session', () => {
  // The sensible build of the balance gates, played through command() and advance() the way the
  // end-to-end specs do. Whether it wins is the gates' business (src/bot); this only asks that the
  // session adds nothing to the rules: the same commands on the same ticks of a bare world end alike.
  // A level with no registered build yet (the gates fail it: 'no builds for level') is played unbuilt,
  // calling every wave, so the comparison still covers it.
  for (const level of LEVELS) {
    const build = BUILDS[level.id]?.reasonable
    const played = build ? 'the sensible build' : 'calling every wave unbuilt (no registered build)'
    it(`${level.name}: ${played} ends as it does on a bare world`, () => {
      const calms: Command[][] = build?.script.calms ?? []
      const session = quietSession(level, 1)
      for (let wave = 0; wave < level.waves.length && !session.outcome; wave++) {
        for (const purchase of calms[wave] ?? []) session.command(purchase)
        session.command({ type: 'call' })
        session.advance(1)
        while (session.world.phase === 'wave') session.advance(600)
      }

      const bare: World = createWorld(level, 1, DEFS)
      for (let wave = 0; wave < level.waves.length && bare.phase !== 'won' && bare.phase !== 'lost'; wave++) {
        step(bare, [...(calms[wave] ?? []), { type: 'call' }])
        while (bare.phase === 'wave') step(bare, [])
      }

      const world = session.world
      expect(world.phase === 'won' || world.phase === 'lost').toBe(true)
      expect(world.phase).toBe(bare.phase)
      expect(session.outcome).toEqual({ won: bare.phase === 'won', bitesLeft: bare.bites })
      expect(world.stats).toEqual(bare.stats)
      expect(world.dew).toBe(bare.dew)
      expect(world.wave).toBe(bare.wave)
      expect(session.resultShown).toBe(true)
      // a won level leaves wave = waves.length behind; the screen never shows a wave past the last
      if (world.phase === 'won') expect(world.wave).toBe(level.waves.length)
      expect(waveNumber(world)).toBe(world.phase === 'won' ? level.waves.length : world.wave + 1)
      expect(resultInfo(world, { newBest: true, nextLevelId: 'next' })).toMatchObject({
        won: bare.phase === 'won',
        bitesLeft: bare.bites,
        waveCount: level.waves.length,
      })
    })
  }
})
