import type { Page } from '@playwright/test'
import { DEFS } from '../src/data/defs.ts'
import { LEVELS } from '../src/data/levels.ts'
import type { GameState } from '../src/game/hook.ts'
import type { SaveData } from '../src/game/save.ts'
import {
  activeStep,
  createTutorial,
  FIRST_FURROW_TUTORIAL as STEPS,
  NO_UI,
  updateTutorial,
} from '../src/game/tutorial.ts'
import { TICK_DT } from '../src/sim/constants.ts'
import { createWorld, step } from '../src/sim/index.ts'
import type { Command, LevelDef } from '../src/sim/types.ts'
import { boot, expect, press, pressCell, state, test } from './helpers.ts'

/**
 * CAMPAIGN spec: the shipping game itself, from the menu, as a new player meets it: losing the first
 * level, its tutorial, and saved progress. Every expectation is derived from src/data (only First
 * Furrow's cells are literal: its terrain is frozen). A win needs a build that wins, so everything that
 * follows a win on a shipping level is in soak.spec.ts. The mechanics are in flow.spec.ts, on fixtures.
 */

const SAVE_KEY = 'mazebloom.save.v1'
const FRESH: SaveData = { version: 1, best: {}, unlocked: [], muted: false, tutorialDone: false }
const FIRST_LEVEL = LEVELS[0]!
const FIRST_ID = FIRST_LEVEL.id
const SECOND_ID = LEVELS[1]!.id
/** A best result to put in a save: any number of bites the first level allows. */
const BEST = Math.max(1, FIRST_LEVEL.appleBites - 3)

const save = (page: Page): Promise<SaveData> => page.evaluate(() => window.__game.save())

/** Bites every insect of a level takes when nothing stops it: a bare bed loses when they reach appleBites. */
function bareBites(level: LevelDef): number {
  let bites = 0
  for (const w of level.waves) for (const g of w.groups) bites += g.count * DEFS.insects[g.insect].bites
  return bites
}

/** Starts a shipping level through the hook and fights every wave with no plants. */
function playOut(page: Page, id: string): Promise<GameState> {
  return page.evaluate((level) => {
    const game = window.__game
    game.startLevel(level, { seed: 1, tutorial: false })
    for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
      game.command({ type: 'call' })
      game.advance(1)
      while (game.state().phase === 'wave') game.advance(600)
    }
    return game.state()
  }, id)
}

test.describe('losing', () => {
  test('with no plants the apple is lost, nothing is unlocked, and Replay starts over', async ({
    page,
    hasTouch,
  }) => {
    expect(bareBites(FIRST_LEVEL), 'a bare bed loses the first level').toBeGreaterThanOrEqual(
      FIRST_LEVEL.appleBites,
    )
    await boot(page)
    const end = await playOut(page, FIRST_ID)
    expect(end).toMatchObject({ phase: 'lost', screen: 'result', bites: 0 })
    expect(end.result).toEqual({ won: false, bitesLeft: 0, newBest: false, nextLevelId: null })
    const sheet = page.locator('.mb-result[data-outcome="lost"]')
    await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is gone')
    await expect(sheet.locator('.mb-btn:has-text("Next level")')).toBeHidden()
    await expect(sheet.locator('.mb-ribbon')).toBeHidden()
    expect(await save(page)).toEqual(FRESH)

    await press(page, '.mb-result .mb-btn:has-text("Replay")', hasTouch)
    await expect.poll(async () => (await state(page)).phase).toBe('calm')
    const s = await state(page)
    expect(s).toMatchObject({
      screen: 'playing',
      level: FIRST_ID,
      practice: false,
      seed: 1,
      wave: 0,
      bites: FIRST_LEVEL.appleBites,
      dew: FIRST_LEVEL.startDew,
      plants: [],
      result: null,
    })
    await expect(page.locator('.mb-result')).toBeHidden()
    // the replayed level takes input again
    await press(page, '[data-plant="bramblet"]', hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).plants.length).toBe(1)
    expect((await state(page)).dew).toBe(FIRST_LEVEL.startDew - DEFS.plants.bramblet.cost)

    // back on the menu the second level is still locked
    await page.evaluate(() => window.__game.toMenu())
    await expect(page.locator('.mb-title')).toBeVisible()
    await expect(page.locator(`[data-level="${SECOND_ID}"]`)).toHaveAttribute('aria-disabled', 'true')
    if (hasTouch) await page.locator(`[data-level="${SECOND_ID}"]`).tap({ force: true })
    else await page.locator(`[data-level="${SECOND_ID}"]`).click({ force: true })
    expect((await state(page)).screen).toBe('menu')
  })
})

/** What a walk sees each tick, and how it acts. */
interface WalkIo {
  look(): { caption: string | null; phase: string; wave: number }
  /** Queues `command` (if any) and runs one tick. */
  act(command: Command | null): void
}

/**
 * A player who does what each caption asks: the pointed plant on the pulsing cell, Grow on the wall,
 * the spray dropped, the closing remark waited out, and otherwise the wave called. Returns every change
 * of caption as "wave/phase: caption". Self-contained: it also runs in the page, from its source.
 */
function walkTutorial(io: WalkIo, captions: Record<string, string>, waves: number): string[] {
  const seen: string[] = []
  let last: string | null | undefined
  for (let i = 0; i < 60000; i++) {
    const s = io.look()
    if (s.phase === 'won' || s.phase === 'lost' || s.wave >= waves) break
    if (s.caption !== last) {
      seen.push(`${s.wave}/${s.phase}: ${s.caption}`)
      last = s.caption
    }
    let command: Command | null = null
    if (s.phase === 'calm') {
      if (s.caption === captions.block) command = { type: 'place', plant: 'bramblet', x: 4, y: 4 }
      else if (s.caption === captions.lance) command = { type: 'place', plant: 'lancegrass', x: 3, y: 5 }
      else if (s.caption === captions.grow) command = { type: 'grow', x: 4, y: 4, into: 'lancegrass' }
      else if (s.caption !== captions.cover) command = { type: 'call' }
    } else if (s.caption === captions.spray) {
      command = { type: 'bonus', bonus: 'spray', x: 2, y: 4 }
    }
    io.act(command)
  }
  return seen
}

/** The same walk on a bare world with the tutorial engine, ticked the way Session.advance ticks it. */
function walkHeadless(
  level: LevelDef,
  seed: number,
  idle: number,
  captions: Record<string, string>,
  waves: number,
): string[] {
  const world = createWorld(level, seed, DEFS)
  const tutorial = createTutorial(STEPS)
  updateTutorial(tutorial, STEPS, world, NO_UI, 0)
  // the calm ticks the game ran before the walk began
  for (let i = 0; i < idle; i++) step(world, [])
  world.events.length = 0
  return walkTutorial(
    {
      look: () => ({
        caption: activeStep(tutorial, STEPS)?.caption ?? null,
        phase: world.phase,
        wave: world.wave,
      }),
      act: (command) => {
        step(world, command ? [command] : [])
        world.events.length = 0
        updateTutorial(tutorial, STEPS, world, NO_UI, TICK_DT)
      },
    },
    captions,
    waves,
  )
}

test.describe('tutorial', () => {
  test('Skip hides it for good', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toBeVisible()
    await press(page, '.mb-skip', hasTouch)
    await expect(page.locator('.mb-caption')).toBeHidden()
    let s = await state(page)
    expect(s).toMatchObject({ caption: null, hints: [], plants: [], phase: 'calm' })
    expect((await save(page)).tutorialDone).toBe(true)
    await expect(page.locator('.is-pointed')).toHaveCount(0)

    // not on a restart, and not after coming back another day
    await press(page, '.mb-pause', hasTouch)
    await press(page, '.mb-paused .mb-btn:has-text("Restart")', hasTouch)
    await expect.poll(async () => (await state(page)).paused).toBe(false)
    expect((await state(page)).caption).toBeNull()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(FIRST_ID)
    s = await state(page)
    expect(s.caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()
  })

  test('a lost first game keeps the tutorial for the replay', async ({ page, hasTouch }) => {
    expect(bareBites(FIRST_LEVEL), 'a bare bed loses the first level').toBeGreaterThanOrEqual(
      FIRST_LEVEL.appleBites,
    )
    await boot(page)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toBeVisible()
    const end = await page.evaluate(() => {
      const game = window.__game
      while (game.state().result === null) {
        game.command({ type: 'call' })
        game.advance(600)
      }
      return game.state()
    })
    expect(end).toMatchObject({ phase: 'lost', caption: null })
    await expect(page.locator('.mb-caption')).toBeHidden()
    await press(page, '.mb-result .mb-btn:has-text("Replay")', hasTouch)
    await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[0]!.caption)
  })

  test('on the shipping First Furrow every caption comes when the tutorial engine says it does', async ({
    page,
    hasTouch,
  }) => {
    // Whether a step comes up at all (a Grow the purse can pay for, a crowd worth a spray) depends on the
    // balance: the walk is computed headlessly on the shipping data and the game must show the same.
    const captions = Object.fromEntries(STEPS.map((s) => [s.id, s.caption]))
    await boot(page)
    // as a new player: from the menu, where the tutorial is on by itself
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[0]!.caption)
    const { seed } = await state(page)
    const { seen, idle } = await page.evaluate(
      ([source, names]) => {
        const game = window.__game
        game.setPaused(true)
        const walk = new Function(`return (${source})`)() as typeof walkTutorial
        let now = game.state()
        const ticks = now.tick
        const walked = walk(
          {
            look: () => ({ caption: now.caption, phase: now.phase ?? '', wave: now.wave }),
            act: (command) => {
              if (command) game.command(command)
              game.advance(1)
              now = game.state()
            },
          },
          names,
          3,
        )
        return { seen: walked, idle: ticks }
      },
      [walkTutorial.toString(), captions] as const,
    )
    const expected = walkHeadless(FIRST_LEVEL, seed!, idle, captions, 3)
    expect(seen, `the captions seen, seed ${seed}`).toEqual(expected)
    // the opening is the same whatever the balance: the three steps of the first calm, in order
    expect(expected.slice(0, 3)).toEqual(STEPS.slice(0, 3).map((s) => `0/calm: ${s.caption}`))
  })
})

test.describe('saves', () => {
  for (const [name, stored] of [
    ['text that is not JSON', '{not json'],
    ['an empty string', ''],
    ['JSON of the wrong shape', '[1,2,3]'],
    ['null', 'null'],
    [
      'fields of the wrong type',
      '{"version":"x","best":"lots","unlocked":7,"muted":"yes","tutorialDone":[]}',
    ],
    [
      'levels that do not exist',
      JSON.stringify({ best: { moon: 3, [FIRST_ID]: -4 }, unlocked: ['moon', null] }),
    ],
  ] as const) {
    test(`a corrupted save does not break boot: ${name}`, async ({ page, hasTouch }) => {
      await page.addInitScript(
        ([key, value]) => {
          // once: the reload further down must find what the game itself wrote
          if (sessionStorage.getItem('seeded')) return
          sessionStorage.setItem('seeded', '1')
          localStorage.setItem(key, value)
        },
        [SAVE_KEY, stored] as const,
      )
      await boot(page)
      await expect(page.locator('.mb-title')).toBeVisible()
      expect(await save(page)).toEqual(FRESH)
      await expect(page.locator(`[data-level="${SECOND_ID}"]`)).toHaveAttribute('aria-disabled', 'true')
      // and the game is playable and saves over the rubbish
      await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
      await expect.poll(async () => (await state(page)).level).toBe(FIRST_ID)
      await press(page, '.mb-skip', hasTouch)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
      expect(await save(page)).toEqual({ ...FRESH, tutorialDone: true })
    })
  }

  test('a good save is read: wins, unlocked levels, mute', async ({ page }) => {
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        best: { [FIRST_ID]: BEST },
        unlocked: [],
        muted: true,
        tutorialDone: true,
      }),
    ] as const)
    await boot(page)
    expect(await save(page)).toEqual({
      version: 1,
      best: { [FIRST_ID]: BEST },
      unlocked: [FIRST_ID, SECOND_ID],
      muted: true,
      tutorialDone: true,
    })
    await expect(page.locator(`[data-level="${FIRST_ID}"]`)).toContainText(
      `${BEST} / ${FIRST_LEVEL.appleBites}`,
    )
    await expect(page.locator(`[data-level="${SECOND_ID}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator('.mb-menu .mb-sound')).toHaveAttribute('aria-pressed', 'true')
    expect((await state(page)).muted).toBe(true)
  })

  test('storage that throws does not break the game', async ({ page, hasTouch }) => {
    await page.addInitScript(() => {
      const refuse = (): never => {
        throw new DOMException('denied', 'SecurityError')
      }
      Storage.prototype.getItem = refuse
      Storage.prototype.setItem = refuse
      Storage.prototype.removeItem = refuse
    })
    await boot(page)
    expect(await save(page)).toEqual(FRESH)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await press(page, '.mb-skip', hasTouch)
    await press(page, '.mb-top .mb-sound', hasTouch)
    await expect.poll(async () => (await state(page)).muted).toBe(true)
    expect((await state(page)).caption).toBeNull()
  })

  test('mute is saved and survives a reload', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, '.mb-menu .mb-sound', hasTouch)
    await expect.poll(async () => (await save(page)).muted).toBe(true)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect((await state(page)).muted).toBe(true)
    await expect(page.locator('.mb-menu .mb-sound')).toHaveAttribute('aria-pressed', 'true')
    await press(page, '.mb-menu .mb-sound', hasTouch)
    await expect.poll(async () => (await save(page)).muted).toBe(false)
  })
})
