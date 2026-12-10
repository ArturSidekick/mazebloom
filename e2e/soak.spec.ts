import type { Page } from '@playwright/test'
import { BUILDS, type LevelBuilds } from '../src/bot/builds.ts'
import { play, type BuildScript, type Outcome, type Purchase, type Retry } from '../src/bot/play.ts'
import { LEVELS } from '../src/data/levels.ts'
import type { GameState } from '../src/game/hook.ts'
import type { SaveData } from '../src/game/save.ts'
import type { Command, LevelDef } from '../src/sim/types.ts'
import { FIRST, TEST_DEFS } from './fixtures.ts'
import { boot, expect, press, state, test } from './helpers.ts'

/**
 * Soak: on every level the balance bots' sensible build is replayed in the real shell, start to result
 * screen, and has to end exactly as the headless bot's game does. The shell runs the same simulation
 * through its own session, event handling, renderer and audio, so agreement here means the shell adds
 * nothing to the rules and loses nothing on the way.
 *
 * Everything that needs a WIN on a shipping level lives here too (the save, the unlocks, Next level, the
 * tutorial retiring): a win needs a build that wins, and whether the sensible build still wins is the
 * balance gates' question. These tests may fail only when it no longer does, and then each says so first.
 */

const SEED = 1
const FRESH: SaveData = { version: 1, best: {}, unlocked: [], muted: false, tutorialDone: false }

/** What the shell's replay reports. */
interface Replay {
  refused: number
  routes: number[] | undefined
  state: GameState
  save: SaveData
}

/**
 * Plays `calms` on a shipping level through the hook as the bot plays it (src/bot/play.ts): one tick per
 * purchase, then the call, then the wave fought out.
 */
function replay(page: Page, id: string, calms: Command[][], tutorial = false, speed = 1): Promise<Replay> {
  return page.evaluate(
    ([level, seed, script, withTutorial, gameSpeed]) => {
      const game = window.__game
      game.startLevel(level, { seed, tutorial: withTutorial })
      game.setSpeed(gameSpeed)
      const routesAfterShopping: number[][] = []
      let refused = 0
      for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
        for (const purchase of script[wave] ?? []) {
          const dew = game.state().dew
          game.command(purchase)
          game.advance(1)
          if (game.state().dew === dew) refused += 1
        }
        routesAfterShopping.push(game.state().routes)
        game.command({ type: 'call' })
        game.advance(1)
        // in steps of one tick near the end of a wave is not needed: calm ticks change nothing
        while (game.state().phase === 'wave') game.advance(20)
      }
      return { refused, routes: routesAfterShopping.at(-1), state: game.state(), save: game.save() }
    },
    [id, SEED, calms, tutorial, speed] as const,
  )
}

/**
 * What the bot actually bought in each calm. It buys strictly in order and holds back what it cannot
 * pay for yet (src/bot/play.ts), reporting every purchase it made late, or never (bought -1), as a retry:
 * in a calm it first buys what was held back (in order), then that calm's own purchases.
 */
function boughtCalms(script: BuildScript, retries: Retry[]): Command[][] {
  const late = new Set<Purchase>(retries.map((r) => r.purchase))
  return script.calms.map((own, calm) => [
    ...retries.filter((r) => r.bought === calm).map((r) => r.purchase),
    ...own.filter((p) => !late.has(p)),
  ])
}

/**
 * The calms of the sensible build of a shipping level, as the headless bot bought them, once it has
 * shown that the build wins there. A failure here is the balance gates' failure, seen from the shell.
 */
function winningCalms(level: LevelDef): Command[][] {
  const { build, bot } = botGame(level)
  expect(bot.won, `the sensible build of ${level.name} wins (a balance gate)`).toBe(true)
  return boughtCalms(build.script, bot.retries)
}

/**
 * The sensible build of a shipping level and the headless bot's game with it. A level with no registered
 * build, or a build that no longer fits the bed (a cell moved or gone), fails here as the balance gate it is.
 */
function botGame(level: LevelDef): { build: LevelBuilds['reasonable']; bot: Outcome } {
  const builds = BUILDS[level.id]
  expect(builds, `a registered build for ${level.name} (a balance gate)`).toBeDefined()
  const build = builds!.reasonable
  try {
    return { build, bot: play(level, build.script, { seed: SEED }) }
  } catch (error) {
    throw new Error(
      `the sensible build of ${level.name} is legal there (a balance gate): ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

for (const level of LEVELS) {
  test(`soak: ${level.name} played through the shell ends as the headless bot's game`, async ({ page }) => {
    const { build, bot } = botGame(level)
    // the replay buys in each calm what the bot bought there, so it matches a bot that had to wait
    const calms = boughtCalms(build.script, bot.retries)

    await boot(page)
    const shell = await replay(page, level.id, calms, false, 3)
    const s = shell.state

    expect(shell.refused, 'purchases the shell refused').toBe(0)
    expect(s.screen).toBe('result')
    expect(s.phase).toBe(bot.won ? 'won' : 'lost')
    expect(s.result).toMatchObject({ won: bot.won, bitesLeft: bot.bitesLeft })
    expect(s.bites).toBe(bot.bitesLeft)
    expect(s.kills).toBe(bot.kills)
    expect(s.wave).toBe(bot.won ? level.waves.length : bot.lostInWave)
    expect(s.dew).toBe(level.startDew + bot.dewEarned - bot.dewSpent)
    expect(s.speed).toBe(3)
    // the sensible build wins (that is its balance gate), and the win is recorded
    expect(bot.won, `the sensible build of ${level.name} wins (a balance gate)`).toBe(true)
    // the routes the build is drawn for, once all of it stands
    if (bot.retries.every((r) => r.bought >= 0)) expect(shell.routes).toEqual(build.routes)
    expect(shell.save.best[level.id]).toBe(bot.bitesLeft)
    await expect(page.locator('.mb-result[data-outcome="won"] .mb-sheet')).toBeVisible()
    await expect(page.locator('.mb-result__num')).toHaveText(String(bot.bitesLeft))
    // "Next level" is offered on every level but the last
    const last = level.id === LEVELS.at(-1)!.id
    await expect(page.locator('.mb-result .mb-btn:has-text("Next level")')).toBeVisible({ visible: !last })
    await expect(page.locator('.mb-result .mb-btn:has-text("Replay")')).toBeVisible()
  })
}

test.describe('a win on the shipping campaign', () => {
  const FIRST_LEVEL = LEVELS[0]!
  const SECOND = LEVELS[1]!
  const THIRD = LEVELS[2]

  test('a win shows the result, unlocks level 2, survives a reload, and Next level starts it', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(FIRST_LEVEL)
    await boot(page)
    const end = (await replay(page, FIRST_LEVEL.id, calms)).state
    expect(end).toMatchObject({ phase: 'won', screen: 'result', toast: null, armed: null, practice: false })
    expect(end.result).toMatchObject({ won: true, newBest: true, nextLevelId: SECOND.id })
    const sheet = page.locator('.mb-result[data-outcome="won"]')
    await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is safe')
    await expect(sheet.locator('.mb-ribbon')).toBeVisible()
    await expect(sheet.locator('.mb-result__num')).toHaveText(String(end.bites))
    expect(await page.evaluate(() => window.__game.save())).toEqual({
      ...FRESH,
      best: { [FIRST_LEVEL.id]: end.bites },
      unlocked: [FIRST_LEVEL.id, SECOND.id],
      tutorialDone: true,
    })

    // the level under the sheet is dead: no input reaches it and Pause does nothing
    await page.keyboard.press('p')
    expect((await state(page)).screen).toBe('result')

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect((await page.evaluate(() => window.__game.save())).best).toEqual({ [FIRST_LEVEL.id]: end.bites })
    await expect(page.locator(`[data-level="${SECOND.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    if (THIRD)
      await expect(page.locator(`[data-level="${THIRD.id}"]`)).toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator(`[data-level="${FIRST_LEVEL.id}"]`)).toContainText(
      `${end.bites} / ${FIRST_LEVEL.appleBites}`,
    )

    // win again with the same result: no new best this time, and Next level goes on
    const again = (await replay(page, FIRST_LEVEL.id, calms)).state
    expect(again.result).toMatchObject({ won: true, newBest: false, nextLevelId: SECOND.id })
    await expect(sheet.locator('.mb-ribbon')).toBeHidden()
    await press(page, '.mb-result .mb-btn:has-text("Next level")', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(SECOND.id)
    const s = await state(page)
    expect(s).toMatchObject({
      screen: 'playing',
      practice: false,
      phase: 'calm',
      wave: 0,
      dew: SECOND.startDew,
      bites: SECOND.appleBites,
      plants: [],
      result: null,
    })
    await expect(page.locator('.mb-result')).toBeHidden()
    await expect(page.locator('.mb-top__name')).toHaveText(SECOND.name)
  })

  test('a scripted winning build reaches the result screen and unlocks level 2', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(FIRST_LEVEL)
    await boot(page)
    // each calm: buy what the script says, call, and step until the field is empty again
    const end = await replay(page, FIRST_LEVEL.id, calms)

    expect(end.state.phase).toBe('won')
    expect(end.state.screen).toBe('result')
    expect(end.state.result).toMatchObject({ won: true, newBest: true, nextLevelId: SECOND.id })
    expect(end.state.bites).toBeGreaterThan(0)
    expect(end.state.toast).toBeNull()
    expect(end.save.best[FIRST_LEVEL.id]).toBe(end.state.bites)
    expect(end.save.unlocked).toContain(SECOND.id)
    expect(end.save.tutorialDone).toBe(true)
    await expect(page.locator('.mb-result[data-outcome="won"]')).toBeVisible()

    // back on the menu the second level is open, and it stays open after a reload
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await expect(page.locator('.mb-title')).toBeVisible()
    await expect(page.locator(`[data-level="${SECOND.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    await expect(page.locator(`[data-level="${SECOND.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    await press(page, `[data-level="${SECOND.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(SECOND.id)
  })

  test('the tutorial does not come back once the level has been won, and other levels have none', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(FIRST_LEVEL)
    await boot(page)
    const end = (await replay(page, FIRST_LEVEL.id, calms, true)).state
    expect(end.phase).toBe('won')
    expect(end.caption).toBeNull()
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await press(page, `[data-level="${FIRST_LEVEL.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(FIRST_LEVEL.id)
    expect((await state(page)).caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()

    await page.evaluate(() => window.__game.toMenu())
    await press(page, `[data-level="${SECOND.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(SECOND.id)
    expect((await state(page)).caption).toBeNull()
  })
})

interface Tally {
  dew: number
  bites: number
  kills: number
  jar: number
  wave: number
}

test('the frame loop at 3x fights two waves to the same end as stepping them by hand', async ({ page }) => {
  // Fake time: Playwright's clock drives the frames, so what is checked is ticks per second of game
  // time, however fast the machine runs the test.
  await page.clock.install()
  await boot(page)
  await page.clock.pauseAt(Date.now() + 1000)
  // The tutorial's build (a wall and one Lancegrass) on the fixture First Furrow: wave 1 is stopped,
  // wave 2 leaks. A bite freezes the frame loop for a moment and frames vary in length; neither may
  // change what happens.
  const setUp = ([level, defs]: readonly [LevelDef, typeof TEST_DEFS]): void => {
    const game = window.__game
    game.startLevel(level, { seed: 5, tutorial: false, defs })
    game.setSpeed(3)
    game.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    game.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    game.advance(1)
  }
  const fixture = [FIRST, TEST_DEFS] as const
  const tally = (): Tally => {
    const s = window.__game.state()
    return { dew: s.dew, bites: s.bites, kills: s.kills, jar: s.jar, wave: s.wave }
  }

  // by hand: one tick at a time, paused so that only advance() moves time
  await page.evaluate(setUp, fixture)
  const byHand = await page.evaluate(() => {
    const game = window.__game
    game.setPaused(true)
    const waves: Tally[] = []
    let ticks = 0
    for (let wave = 0; wave < 2; wave++) {
      game.command({ type: 'call' })
      ticks += game.advance(1)
      while (game.state().phase === 'wave') ticks += game.advance(1)
      const s = game.state()
      waves.push({ dew: s.dew, bites: s.bites, kills: s.kills, jar: s.jar, wave: s.wave })
    }
    return { waves, ticks }
  })
  expect(byHand.waves.map((w) => w.wave)).toEqual([1, 2])
  expect(byHand.waves[0]!.kills).toBeGreaterThan(0)
  expect(byHand.waves[1]!.bites).toBeLessThan(20)

  // the same again, left to requestAnimationFrame: 60 Hz frames, with now and then a long one (a jump
  // of the clock fires a single frame that stands for all of it)
  await page.evaluate(setUp, fixture)
  const byLoop: Tally[] = []
  let fakeMs = 0
  for (let wave = 0; wave < 2; wave++) {
    await page.evaluate(() => window.__game.command({ type: 'call' }))
    for (let step = 0; (await page.evaluate(tally)).wave < wave + 1; step++) {
      expect(fakeMs, 'fake time for two waves').toBeLessThan(120_000)
      if (step % 3 === 2) {
        await page.clock.fastForward(70)
        fakeMs += 70
      } else {
        await page.clock.runFor(100)
        fakeMs += 100
      }
    }
    byLoop.push(await page.evaluate(tally))
  }
  expect(byLoop).toEqual(byHand.waves)
  // and it ran at three times game speed: the fight is byHand.ticks at 180 a second, plus the bites'
  // short freezes and the 100 ms steps this loop looks in
  const ideal = (byHand.ticks / 60 / 3) * 1000
  expect(fakeMs).toBeGreaterThanOrEqual(ideal - 100)
  expect(fakeMs).toBeLessThan(ideal * 1.15 + 1000)
})
