/**
 * CAMPAIGN tests: the shell on the shipping game itself (src/data). Every expectation is derived from the
 * data, so a retune never breaks them; only First Furrow's cells are literal, because its terrain is
 * frozen (the tutorial points at fixed cells, and the first test below holds it to that).
 * The mechanics behind these are tested on fixtures in the other files.
 */
import { describe, expect, it } from 'vitest'
import { DEFS } from '../data/defs.ts'
import { AREAS, LEVELS, TAUGHT } from '../data/levels.ts'
import {
  arrivalKey,
  checkPlace,
  createWorld,
  dareStatus,
  evaluateStars,
  levelContents,
  step,
} from '../sim/index.ts'
import type { Command, LevelDef, World } from '../sim/types.ts'
import { starsOwed, STARS_KEY } from './cards.ts'
import {
  defaultSave,
  isLevelOpen,
  isV1Shape,
  menuFocus,
  migrateV1,
  nextLevel,
  readSave,
  recordWin,
  V1_TUTORIAL_ID,
  type SaveData,
} from './save.ts'
import { levelCards, menuScreen, menuView, NO_STARS, resultInfo, waveNumber } from './screen.ts'
import { createSession, type Session } from './session.ts'
import { FIRST } from './testkit.ts'
import { FIRST_FURROW_TUTORIAL, TUTORIALS } from './tutorial.ts'

const TUTORIAL_LEVEL = LEVELS[0]!
const WIN = { win: true, crisp: false, dare: false }

/** A level's place in its area, from 1: the second number of its "1-2" label. */
function placeInArea(level: LevelDef): number {
  return LEVELS.filter((other) => other.area === level.area).indexOf(level) + 1
}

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
          cost += DEFS.plants[s.target.plant].tiers[0]!.cost
        }
      }
      for (const cell of s.hint ?? [])
        expect(TUTORIAL_LEVEL.terrain[cell.y]![cell.x], `${s.id} hint`).toBe('.')
      if (s.target?.kind === 'bonus') expect(world.charges[s.target.bonus], s.id).toBeGreaterThan(0)
    }
    expect(cost).toBeGreaterThan(0)
    expect(TUTORIAL_LEVEL.startDew).toBeGreaterThanOrEqual(cost)
  })

  it('what the campaign says a tutorial teaches is in its level, and names what the tutorial points at', () => {
    // one list, one set of tutorials: a level teaches by tutorial exactly when it has one
    expect(Object.keys(TAUGHT).sort()).toEqual(Object.keys(TUTORIALS).sort())
    for (const [id, keys] of Object.entries(TAUGHT)) {
      const level = LEVELS.find((other) => other.id === id)!
      expect(level, id).toBeDefined()
      const contents = levelContents(level, DEFS).map(arrivalKey)
      for (const key of keys) expect(contents, `${id} teaches ${key}`).toContain(key)
    }
    for (const s of FIRST_FURROW_TUTORIAL) {
      if (s.target?.kind === 'plant')
        expect(TAUGHT[TUTORIAL_LEVEL.id], s.id).toContain(`plant:${s.target.plant}`)
      if (s.target?.kind === 'bonus')
        expect(TAUGHT[TUTORIAL_LEVEL.id], s.id).toContain(`bonus:${s.target.bonus}`)
    }
  })

  it('TAUGHT agrees with the tutorial: a step has the player use each plant and bonus, each insect walks in the first wave, and each is an arrival of the level', () => {
    for (const [id, keys] of Object.entries(TAUGHT)) {
      const level = LEVELS.find((other) => other.id === id)!
      const used = new Set<string>()
      for (const s of TUTORIALS[id] ?? []) {
        if (s.target?.kind === 'plant') used.add(`plant:${s.target.plant}`)
        if (s.target?.kind === 'bonus') used.add(`bonus:${s.target.bonus}`)
      }
      const firstWave = (level.waves[0]?.groups ?? []).map((group) => `insect:${group.insect}`)
      const own = (level.arrivals ?? []).map(arrivalKey)
      for (const key of keys) {
        if (key.startsWith('insect:')) expect(firstWave, `${id} teaches ${key}`).toContain(key)
        else expect([...used], `${id} teaches ${key}`).toContain(key)
        expect(own, `${id} teaches ${key}`).toContain(key)
      }
    }
  })
})

describe('the menu of the shipping campaign', () => {
  it('a new player sees the first two levels of the first area open and the rest locked, labelled by area', () => {
    const first = AREAS[0]!
    expect(first.starsToOpen).toBe(0)
    expect(first.winsToOpen).toBe(0)
    const cards = levelCards(LEVELS, AREAS, DEFS, defaultSave())
    expect(cards.map((c) => [c.id, c.number, c.label, c.unlocked, c.bestBites, c.stars])).toEqual(
      LEVELS.map((level, i) => [
        level.id,
        i + 1,
        `${level.area}-${placeInArea(level)}`,
        level.area === first.number && placeInArea(level) <= 2,
        null,
        NO_STARS,
      ]),
    )
    // every locked level of an open area says what opens it
    for (const card of cards) {
      const level = LEVELS.find((other) => other.id === card.id)!
      if (!card.unlocked && level.area === first.number) expect(card.lockNote, card.id).not.toBe('')
      if (card.unlocked) expect(card.lockNote, card.id).toBe('')
    }
    const screen = menuScreen(LEVELS, AREAS, DEFS, defaultSave())
    if (screen.screen !== 'menu') throw new Error('not a menu')
    expect(screen.areas.map((area) => area.name)).toEqual(AREAS.map((area) => area.name))
    expect(screen.areas[0]!.unlocked).toBe(true)
    expect(screen).toMatchObject({ stars: 0, starsMax: LEVELS.length * 3, focus: TUTORIAL_LEVEL.id })
  })

  it('shows wins, their stars, what they unlocked, and the sound setting', () => {
    // a win below the Crisp threshold: the Win star alone
    const bites = TUTORIAL_LEVEL.crispBites - 1
    const won = recordWin(defaultSave(), TUTORIAL_LEVEL, WIN, bites).save
    const save: SaveData = { ...won, settings: { ...won.settings, muted: true } }
    const view = menuView(LEVELS, AREAS, DEFS, save, null)
    expect(view.muted).toBe(true)
    expect(view.stars).toBe(1)
    const cards = view.areas.flatMap((area) => area.levels)
    expect(cards.map((c) => [c.id, c.bestBites, c.maxBites, c.stars.win])).toEqual(
      LEVELS.map((level, i) => [level.id, i === 0 ? bites : null, level.appleBites, i === 0]),
    )
    // one more level of the first area opens behind the win
    const open = cards.filter((c) => c.unlocked).map((c) => c.id)
    const inFirst = LEVELS.filter((level) => level.area === AREAS[0]!.number).map((level) => level.id)
    expect(open).toEqual(inFirst.slice(0, 3))
    expect(cards[0]).toMatchObject({ name: TUTORIAL_LEVEL.name, blurb: TUTORIAL_LEVEL.blurb })
  })

  it('two levels of an area are open at once: a win of the second opens the third', () => {
    const [first, second, third] = LEVELS as [LevelDef, LevelDef, LevelDef]
    const fresh = defaultSave()
    expect(isLevelOpen(fresh, LEVELS, AREAS, first.id)).toBe(true)
    expect(isLevelOpen(fresh, LEVELS, AREAS, second.id)).toBe(true)
    expect(isLevelOpen(fresh, LEVELS, AREAS, third.id)).toBe(false)
    const won = recordWin(fresh, second, WIN, second.appleBites).save
    expect(isLevelOpen(won, LEVELS, AREAS, third.id)).toBe(true)
  })

  it('Next and the focus of the level select over the shipping levels', () => {
    const [first, second, third] = LEVELS as [LevelDef, LevelDef, LevelDef]
    const win = (save: SaveData, level: LevelDef) => recordWin(save, level, WIN, level.appleBites).save
    // a fresh save starts at the first level
    expect(menuFocus(defaultSave(), LEVELS, AREAS, null).level).toBe(first.id)
    // the first and the third won, the second not: Next after the third is the second
    const gap = win(win(defaultSave(), first), third)
    expect(nextLevel(gap, LEVELS, AREAS, third.id)).toBe(second.id)
    // a loss on an unwon level keeps the focus on it
    expect(menuFocus(gap, LEVELS, AREAS, second.id).level).toBe(second.id)
    // every level won: nothing is next and nothing is focused
    const all = LEVELS.reduce(win, defaultSave())
    for (const level of LEVELS) expect(nextLevel(all, LEVELS, AREAS, level.id), level.id).toBeNull()
    expect(menuFocus(all, LEVELS, AREAS, null)).toEqual({ level: null, area: null })
  })

  it('after a win the next level is the following one, and the menu focuses it', () => {
    const save = recordWin(defaultSave(), TUTORIAL_LEVEL, WIN, TUTORIAL_LEVEL.appleBites).save
    const second = LEVELS[1]!.id
    expect(nextLevel(save, LEVELS, AREAS, TUTORIAL_LEVEL.id)).toBe(second)
    expect(menuFocus(save, LEVELS, AREAS, TUTORIAL_LEVEL.id)).toEqual({ level: second, area: null })
    // a level left unwon keeps the focus
    expect(menuFocus(save, LEVELS, AREAS, second)).toEqual({ level: second, area: null })
  })
})

describe('a v1 save of the shipping campaign', () => {
  const V1 = {
    version: 1,
    unlocked: [TUTORIAL_LEVEL.id, LEVELS[1]!.id],
    best: { [TUTORIAL_LEVEL.id]: TUTORIAL_LEVEL.appleBites },
    muted: true,
    tutorialDone: true,
  }

  it('keeps its wins as stars, its sound setting and its finished tutorial', () => {
    expect(isV1Shape(V1)).toBe(true)
    const save = readSave(V1, LEVELS, DEFS, TAUGHT)
    expect(save.levels[TUTORIAL_LEVEL.id]).toEqual({
      crisp: true,
      dare: false,
      bestBites: TUTORIAL_LEVEL.appleBites,
    })
    expect(save.settings.muted).toBe(true)
    expect(save.tutorial[TUTORIAL_LEVEL.id]).toBe(true)
    // what the won level holds and what the tutorial taught are met: no card for them again
    for (const arrival of levelContents(TUTORIAL_LEVEL, DEFS))
      expect(save.seen).toContain(arrivalKey(arrival))
    for (const key of TAUGHT[TUTORIAL_LEVEL.id]!) expect(save.seen).toContain(key)
    expect(Object.keys(save.levels)).toEqual([TUTORIAL_LEVEL.id])
  })

  it('a full v1 save of every level migrates with nothing lost: Win stars, Crisp where the bites prove it, no Dare, everything met, the stars card owed', () => {
    // one level below its Crisp threshold, the others at it or above, so both answers are asked for
    const bites = (level: LevelDef, i: number): number =>
      i === 0 ? Math.max(1, level.crispBites - 1) : Math.min(level.appleBites, level.crispBites + i - 1)
    const v1 = {
      version: 1,
      unlocked: LEVELS.map((level) => level.id),
      best: Object.fromEntries(LEVELS.map((level, i) => [level.id, bites(level, i)])),
      muted: true,
      tutorialDone: true,
    }
    const save = migrateV1(v1, LEVELS, DEFS, TAUGHT)
    expect(save.levels).toEqual(
      Object.fromEntries(
        LEVELS.map((level, i) => [
          level.id,
          { crisp: bites(level, i) >= level.crispBites, dare: false, bestBites: bites(level, i) },
        ]),
      ),
    )
    expect(save.settings.muted).toBe(true)
    expect(save.tutorial[V1_TUTORIAL_ID]).toBe(true)
    const met = new Set([
      ...LEVELS.flatMap((level) => levelContents(level, DEFS).map(arrivalKey)),
      ...(TAUGHT[V1_TUTORIAL_ID] ?? []),
    ])
    expect(new Set(save.seen)).toEqual(met)
    expect(save.seen).not.toContain(STARS_KEY)
    expect(starsOwed(save)).toBe(true)
  })

  it('a v1 best of a level that is gone is dropped', () => {
    const save = readSave({ ...V1, best: { ...V1.best, 'no-such-level': 3 } }, LEVELS, DEFS, TAUGHT)
    expect(Object.keys(save.levels)).toEqual([TUTORIAL_LEVEL.id])
  })
})

function quietSession(level: LevelDef, seed: number): Session {
  return createSession(
    level,
    { seed, tutorial: false, defs: DEFS },
    {
      renderer: { reset: () => {}, onEvents: () => {}, takeHitStop: () => 0 },
      audio: { onEvents: () => {}, play: () => {} },
    },
  )
}

// Needs src/bot (the registered builds): imported on its own, so the rest of this file runs without it.
describe('the shipping levels played through a session', async () => {
  const { BUILDS } = await import('../bot/builds.ts')
  // The sensible build of the balance gates, played through command() and advance() the way the
  // end-to-end specs do. Whether it wins is the gates' business (src/bot); this only asks that the
  // session adds nothing to the rules: the same commands on the same ticks of a bare world end alike,
  // with the same bites and the same stars.
  it('every shipping level has a registered sensible build', () => {
    for (const level of LEVELS) expect(BUILDS[level.id]?.reasonable, level.id).toBeDefined()
  })
  for (const level of LEVELS) {
    it(`${level.name}: the sensible build ends as it does on a bare world, stars included`, () => {
      const calms: Command[][] = BUILDS[level.id]?.reasonable.script.calms ?? []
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
      expect(evaluateStars(world)).toEqual(evaluateStars(bare))
      expect(dareStatus(world)).toEqual(dareStatus(bare))
      expect(world.dew).toBe(bare.dew)
      expect(world.wave).toBe(bare.wave)
      expect(session.resultShown).toBe(true)
      // a won level leaves wave = waves.length behind; the screen never shows a wave past the last
      if (world.phase === 'won') expect(world.wave).toBe(level.waves.length)
      expect(waveNumber(world)).toBe(world.phase === 'won' ? level.waves.length : world.wave + 1)
      const meta = {
        newBest: true,
        nextLevelId: 'next',
        before: NO_STARS,
        starsTotal: 0,
        starsMax: LEVELS.length * 3,
        opened: null,
      }
      expect(resultInfo(world, meta)).toMatchObject({
        won: bare.phase === 'won',
        bitesLeft: bare.bites,
        waveCount: level.waves.length,
      })
    })
  }
})
