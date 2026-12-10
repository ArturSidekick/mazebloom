import type { Page } from '@playwright/test'
import { BUILDS, type LevelBuilds } from '../src/bot/builds.ts'
import { play, type BuildScript, type Outcome, type Purchase, type Retry } from '../src/bot/play.ts'
import { DEFS } from '../src/data/defs.ts'
import { AREAS, LEVELS } from '../src/data/levels.ts'
import { STARS_KEY } from '../src/game/cards.ts'
import type { GameState } from '../src/game/hook.ts'
import { defaultSave, isLevelOpen, nextLevel, owedArrivals, type SaveData } from '../src/game/save.ts'
import { arrivalKey, createWorld, step, wouldBreakDare } from '../src/sim/index.ts'
import type { Command, LevelDef, Stars } from '../src/sim/types.ts'
import { FIRST, TEST_DEFS } from './fixtures.ts'
import { boot, closeCards, expect, press, putSave, saved as save, start, state, test } from './helpers.ts'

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
const FRESH: SaveData = defaultSave()

/** What the shell's replay reports. */
interface Replay {
  refused: number
  routes: number[] | undefined
  state: GameState
  save: SaveData
}

/**
 * Plays `calms` on a shipping level through the hook as the bot plays it (src/bot/play.ts): one tick per
 * purchase, then the call, then the wave fought out. No arrival cards (`cards: false`, as start() in
 * helpers.ts): the bot plays no cards, and an attempt started so shows none, the `stars` card included.
 */
function replay(page: Page, id: string, calms: Command[][], tutorial = false, speed = 1): Promise<Replay> {
  return page.evaluate(
    ([level, seed, script, withTutorial, gameSpeed]) => {
      const game = window.__game
      game.startLevel(level, { seed, tutorial: withTutorial, cards: false })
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
 * One calm and its wave as replay() plays them: each purchase on its own tick, then the call, then the
 * wave fought out inside one task. Fails on a purchase the shell refused.
 */
async function fightWave(page: Page, purchases: Command[]): Promise<void> {
  await buy(page, purchases)
  await page.evaluate(() => {
    const game = window.__game
    game.command({ type: 'call' })
    game.advance(1)
    while (game.state().phase === 'wave') game.advance(20)
  })
}

/** One calm's purchases, each on its own tick, and no call. Fails on a purchase the shell refused. */
async function buy(page: Page, purchases: Command[]): Promise<void> {
  const refused = await page.evaluate((list) => {
    const game = window.__game
    let refusedHere = 0
    for (const purchase of list) {
      const dew = game.state().dew
      game.command(purchase)
      game.advance(1)
      if (game.state().dew === dew) refusedHere += 1
    }
    return refusedHere
  }, purchases)
  expect(refused, 'purchases the shell refused').toBe(0)
}

/** Lets two frames run: whatever the HUD draws from the state is drawn by then. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

const STAR_NAMES = ['win', 'crisp', 'dare'] as const satisfies readonly (keyof Stars)[]
const STARS_CARD = STARS_KEY

/** The stars a level's card on the level select shows as held, in the order Win, Crisp, Dare. */
function levelStars(page: Page, id: string): Promise<boolean[]> {
  return page
    .locator(`[data-level="${id}"] .mb-lgoal .mb-star`)
    .evaluateAll((stars) => stars.map((star) => (star as HTMLElement).dataset.look === 'filled'))
}

/**
 * What the bot actually bought in each calm. It buys strictly in order and holds back what it cannot
 * pay for yet (src/bot/play.ts), reporting every purchase it made late, or never (bought null), as a
 * retry: in a calm it first buys what was held back (in order), then that calm's own purchases.
 *
 * The replay shops in calms only, so it can follow a build that shops in calms only: a purchase made
 * during a fight (a script's wave lists, or tactics) has no calm to stand in, and folding it into the
 * next one would replay another game than the bot's. Such a build fails here, by name.
 */
function boughtCalms(script: BuildScript, retries: Retry[]): Command[][] {
  for (const r of retries) {
    if (r.bought !== null && r.bought.at !== 'calm') {
      throw new Error(
        `${script.name} bought a purchase mid-fight (${r.bought.at}, wave ${r.bought.wave}): the soak replays calm shopping only`,
      )
    }
  }
  const late = new Set<Purchase>(retries.map((r) => r.purchase))
  return script.calms.map((own, calm) => [
    ...retries.filter((r) => r.bought?.wave === calm).map((r) => r.purchase),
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
  // the replay shops in calms, as boughtCalms says
  expect(build.tactics, `the sensible build of ${level.name} is played without tactics`).toBeUndefined()
  expect(build.script.waves, `the sensible build of ${level.name} shops in calms only`).toBeUndefined()
  try {
    return { build, bot: play(level, build.script, { seed: SEED }) }
  } catch (error) {
    throw new Error(
      `the sensible build of ${level.name} is legal there (a balance gate): ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/**
 * The sensible build's calms on `level` and the calm whose call first breaks its Dare (the sensible
 * build does not hold it: gate D4a), found on a bare world that buys the same plants on the same ticks;
 * in calm only the call wears the mark.
 */
function dareBreak(level: LevelDef): { bot: Outcome; calms: Command[][]; breaking: number } {
  const { build, bot } = botGame(level)
  const calms = boughtCalms(build.script, bot.retries)
  const world = createWorld(level, SEED, DEFS)
  let breaking = -1
  for (let wave = 0; wave < calms.length && breaking < 0; wave++) {
    for (const purchase of calms[wave] ?? []) step(world, [purchase])
    if (wouldBreakDare(world, { type: 'call' })) breaking = wave
    else {
      step(world, [{ type: 'call' }])
      while (world.phase === 'wave') step(world, [])
    }
  }
  expect(breaking, `a call of the sensible build breaks the Dare of ${level.name}`).toBeGreaterThanOrEqual(0)
  return { bot, calms, breaking }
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
    expect(s.result).toMatchObject({ won: bot.won, bitesLeft: bot.bitesLeft, stars: bot.stars })
    expect(s.bites).toBe(bot.bitesLeft)
    expect(s.kills).toBe(bot.kills)
    expect(s.wave).toBe(bot.won ? level.waves.length : bot.lostInWave)
    expect(s.dew).toBe(level.startDew + bot.dewEarned - bot.dewSpent)
    expect(s.speed).toBe(3)
    // the sensible build wins (that is its balance gate), and the win is recorded
    expect(bot.won, `the sensible build of ${level.name} wins (a balance gate)`).toBe(true)
    // the routes the build is drawn for, once all of it stands
    if (bot.retries.every((r) => r.bought !== null)) expect(shell.routes).toEqual(build.routes)
    // the win is recorded with the stars the headless game earned; a best run proves Crisp by itself
    expect(shell.save.levels[level.id]).toEqual({
      bestBites: bot.bitesLeft,
      crisp: bot.stars.crisp || bot.bitesLeft >= level.crispBites,
      dare: bot.stars.dare,
    })
    await expect(page.locator('.mb-result[data-outcome="won"] .mb-sheet')).toBeVisible()
    await expect(page.locator('.mb-result__num')).toHaveText(String(bot.bitesLeft))
    // "Next level" is offered exactly when there is one: on a save with one win, every level has one
    const next = nextLevel(shell.save, LEVELS, AREAS, level.id)
    expect(s.result?.nextLevelId).toBe(next)
    await expect(page.locator('.mb-result .mb-btn:has-text("Next level")')).toBeVisible({
      visible: next !== null,
    })
    await expect(page.locator('.mb-result .mb-btn:has-text("Replay")')).toBeVisible()
  })
}

test.describe('a win on the shipping campaign', () => {
  const FIRST_LEVEL = LEVELS[0]!
  const SECOND = LEVELS[1]!
  const THIRD = LEVELS[2]!

  /** Every level card is enabled exactly when the save opens its level (two unwon levels of an area at once). */
  async function expectOpenAsSaved(page: Page, save: SaveData): Promise<void> {
    for (const level of LEVELS) {
      const card = page.locator(`[data-level="${level.id}"]`)
      if (isLevelOpen(save, LEVELS, AREAS, level.id))
        await expect(card).not.toHaveAttribute('aria-disabled', 'true')
      else await expect(card).toHaveAttribute('aria-disabled', 'true')
    }
  }

  test('a win shows the result, opens the third level, survives a reload, and Next level goes on', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(FIRST_LEVEL)
    await boot(page)
    expect(isLevelOpen(FRESH, LEVELS, AREAS, THIRD.id), 'the third level waits for a win').toBe(false)
    const end = (await replay(page, FIRST_LEVEL.id, calms)).state
    expect(end).toMatchObject({ phase: 'won', screen: 'result', toast: null, armed: null, practice: false })
    const sheet = page.locator('.mb-result[data-outcome="won"]')
    await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is safe')
    await expect(sheet.locator('.mb-ribbon')).toBeVisible()
    await expect(sheet.locator('.mb-result__num')).toHaveText(String(end.bites))
    // the win is the only thing recorded: no tutorial ran and no card was shown, so nothing was seen
    const saved = await page.evaluate(() => window.__game.save())
    expect(saved).toEqual({
      ...FRESH,
      levels: {
        [FIRST_LEVEL.id]: {
          bestBites: end.bites,
          crisp: end.result!.stars.crisp || end.bites >= FIRST_LEVEL.crispBites,
          dare: end.result!.stars.dare,
        },
      },
    })
    expect(end.result).toMatchObject({
      won: true,
      newBest: true,
      nextLevelId: nextLevel(saved, LEVELS, AREAS, FIRST_LEVEL.id),
    })
    expect(isLevelOpen(saved, LEVELS, AREAS, THIRD.id), 'a win of the first level opens the third').toBe(true)

    // the level under the sheet is dead: no input reaches it and Pause does nothing
    await page.keyboard.press('p')
    expect((await state(page)).screen).toBe('result')

    // after a reload the `stars` card is up over the level select (the save holds a win and has not
    // seen it); the level cards beneath it read as the save says
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect(await page.evaluate(() => window.__game.save())).toEqual(saved)
    expect(await state(page)).toMatchObject({ screen: 'arrival', card: 'feature:stars' })
    await expectOpenAsSaved(page, saved)
    await expect(page.locator(`[data-level="${FIRST_LEVEL.id}"]`)).toContainText(
      `${end.bites} / ${FIRST_LEVEL.appleBites}`,
    )

    // win again with the same result: no new best this time, and Next level goes on
    const again = (await replay(page, FIRST_LEVEL.id, calms)).state
    const next = nextLevel(saved, LEVELS, AREAS, FIRST_LEVEL.id)
    expect(next, 'a level to go on to').not.toBeNull()
    expect(again.result).toMatchObject({ won: true, newBest: false, nextLevelId: next })
    await expect(sheet.locator('.mb-ribbon')).toBeHidden()
    const nextLevelDef = LEVELS.find((level) => level.id === next)!
    await press(page, '.mb-result .mb-btn:has-text("Next level")', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(nextLevelDef.id)
    // the shell starts it with cards on, on a save that has seen nothing: the cards of its first stop
    await closeCards(page)
    const s = await state(page)
    expect(s).toMatchObject({
      screen: 'playing',
      practice: false,
      phase: 'calm',
      wave: 0,
      dew: nextLevelDef.startDew,
      bites: nextLevelDef.appleBites,
      plants: [],
      result: null,
    })
    await expect(page.locator('.mb-result')).toBeHidden()
    await expect(page.locator('.mb-top__name')).toHaveText(nextLevelDef.name)
  })

  test('a scripted winning build reaches the result screen and opens the third level', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(FIRST_LEVEL)
    await boot(page)
    // each calm: buy what the script says, call, and step until the field is empty again
    const end = await replay(page, FIRST_LEVEL.id, calms)

    expect(end.state.phase).toBe('won')
    expect(end.state.screen).toBe('result')
    expect(end.state.result).toMatchObject({
      won: true,
      newBest: true,
      nextLevelId: nextLevel(end.save, LEVELS, AREAS, FIRST_LEVEL.id),
    })
    expect(end.state.bites).toBeGreaterThan(0)
    expect(end.state.toast).toBeNull()
    expect(end.save.levels[FIRST_LEVEL.id]?.bestBites).toBe(end.state.bites)
    expect(isLevelOpen(end.save, LEVELS, AREAS, THIRD.id)).toBe(true)
    await expect(page.locator('.mb-result[data-outcome="won"]')).toBeVisible()

    // back on the menu the `stars` card is up first (the win was played without cards); beneath it the
    // third level is open, and it stays open after a reload
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await expect(page.locator('.mb-title')).toBeVisible()
    await expectOpenAsSaved(page, end.save)
    await closeCards(page)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    await expectOpenAsSaved(page, end.save)
    await closeCards(page)
    await press(page, `[data-level="${THIRD.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(THIRD.id)
  })

  test('The stars card and the level select: a first win shows the stars card before the result sheet, the sheet shows the stars the game earned, and the level select shows them on the level', async ({
    page,
    hasTouch,
  }) => {
    const { build, bot } = botGame(FIRST_LEVEL)
    expect(bot.won, `the sensible build of ${FIRST_LEVEL.name} wins (a balance gate)`).toBe(true)
    const calms = boughtCalms(build.script, bot.retries)
    // a fresh save with no tutorial running owes every arrival of the level, each at its stop
    const owed = owedArrivals(FIRST_LEVEL, DEFS, FRESH.seen)
    await boot(page)
    await start(page, FIRST_LEVEL.id, { cards: true })
    for (let wave = 0; wave < FIRST_LEVEL.waves.length; wave++) {
      // the cards of a stop come up on a frame: wait for them where the level owes some, and close them
      const here = owed.filter((entry) => entry.stop === wave).map((entry) => arrivalKey(entry.arrival))
      if (here.length > 0) {
        await expect.poll(async () => (await state(page)).screen, `the cards of stop ${wave}`).toBe('arrival')
        await closeCards(page)
        expect((await save(page)).seen, `stop ${wave} marked seen`).toEqual(expect.arrayContaining(here))
      }
      expect((await state(page)).screen, `no card left at stop ${wave}`).toBe('playing')
      await fightWave(page, calms[wave] ?? [])
    }

    // the win: the `stars` card is up and the result waits behind it
    const won = await state(page)
    expect(won).toMatchObject({ phase: 'won', screen: 'arrival', card: STARS_CARD, result: null })
    expect(won.bites).toBe(bot.bitesLeft)
    await closeCards(page)
    const end = await state(page)
    expect(end).toMatchObject({
      screen: 'result',
      result: { won: true, bitesLeft: bot.bitesLeft, stars: bot.stars },
    })
    const earned = STAR_NAMES.filter((star) => bot.stars[star]).length
    const sheet = page.locator('.mb-result[data-outcome="won"]')
    await expect(sheet.locator('[aria-label*=": earned, new"]')).toHaveCount(earned)
    await expect(sheet.locator('[aria-label*=": not earned"]')).toHaveCount(STAR_NAMES.length - earned)
    const saved = await save(page)
    expect(saved.seen).toContain(STARS_CARD)
    expect(saved.levels[FIRST_LEVEL.id]).toEqual({
      bestBites: bot.bitesLeft,
      crisp: bot.stars.crisp || bot.bitesLeft >= FIRST_LEVEL.crispBites,
      dare: bot.stars.dare,
    })

    // the level select: the card wears the stars the game earned, and the stars card does not come again
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await expect(page.locator('.mb-title')).toBeVisible()
    expect(await state(page)).toMatchObject({ screen: 'menu', card: null })
    expect(await levelStars(page, FIRST_LEVEL.id)).toEqual(STAR_NAMES.map((star) => bot.stars[star]))
  })

  test('Two levels open: on a fresh save the first two levels are enabled and the third is not; a win of the second opens the third', async ({
    page,
    hasTouch,
  }) => {
    const calms = winningCalms(SECOND)
    await boot(page)
    await expect(page.locator(`[data-level="${FIRST_LEVEL.id}"]`)).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await expect(page.locator(`[data-level="${SECOND.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator(`[data-level="${THIRD.id}"]`)).toHaveAttribute('aria-disabled', 'true')
    expect(isLevelOpen(FRESH, LEVELS, AREAS, THIRD.id), 'the third level waits for a win').toBe(false)

    const end = await replay(page, SECOND.id, calms)
    expect(end.state).toMatchObject({ phase: 'won', screen: 'result' })
    expect(Object.keys(end.save.levels)).toEqual([SECOND.id])
    expect(isLevelOpen(end.save, LEVELS, AREAS, THIRD.id), 'a win of the second level opens the third').toBe(
      true,
    )
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await expect(page.locator('.mb-title')).toBeVisible()
    // the `stars` card is up over the level select (the win was played without cards); beneath it:
    await expectOpenAsSaved(page, end.save)
    await expect(page.locator(`[data-level="${THIRD.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
    await closeCards(page)
    await press(page, `[data-level="${THIRD.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(THIRD.id)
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
    // the `stars` card covers the level select until it is closed
    await closeCards(page)
    await press(page, `[data-level="${FIRST_LEVEL.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(FIRST_LEVEL.id)
    expect((await state(page)).caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()

    await page.evaluate(() => window.__game.toMenu())
    await press(page, `[data-level="${SECOND.id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(SECOND.id)
    expect((await state(page)).caption).toBeNull()
  })

  test("the cracked star waits for the stars card: on a fresh save the first level's tutorial shows none where its Dare breaks, a replay after the card does", async ({
    page,
  }) => {
    const { bot, calms, breaking } = dareBreak(FIRST_LEVEL)
    const crack = page.locator('.mb-call .mb-crack')

    // a new player in the tutorial: the stars have not been introduced, so nothing is marked
    await boot(page)
    await start(page, FIRST_LEVEL.id, { tutorial: true })
    expect((await state(page)).caption, 'the tutorial runs').not.toBeNull()
    for (let wave = 0; wave < breaking; wave++) await fightWave(page, calms[wave] ?? [])
    await buy(page, calms[breaking] ?? [])
    await expect.poll(async () => (await state(page)).dare).toMatchObject({ state: 'open' })
    await frames(page)
    await expect(page.locator('.mb-call')).toBeVisible()
    await expect(crack).toBeHidden()
    await expect(page.locator('.mb-goals')).toBeHidden()

    // after a win and the stars card, the same purchases on a replay put the cracked star on the call
    await putSave(page, {
      levels: { [FIRST_LEVEL.id]: { bestBites: bot.bitesLeft, crisp: false, dare: false } },
      tutorial: { [FIRST_LEVEL.id]: true },
      seen: [STARS_CARD],
    })
    await start(page, FIRST_LEVEL.id)
    for (let wave = 0; wave < breaking; wave++) await fightWave(page, calms[wave] ?? [])
    await buy(page, calms[breaking] ?? [])
    await expect(crack).toBeVisible()
    await expect(page.locator('.mb-goal--dare')).toBeVisible()
  })

  test("the cracked star waits for the tutorial: a save that won the second level and saw the stars card shows no goal and no crack in the first level's tutorial", async ({
    page,
  }) => {
    // the second level is open on a fresh save, so a player can win it (and see the stars card) before
    // the first: the first level's tutorial still breaks its Dare by its own build, and must not say so
    expect(isLevelOpen(FRESH, LEVELS, AREAS, SECOND.id), 'the second level is open on a fresh save').toBe(
      true,
    )
    const { calms, breaking } = dareBreak(FIRST_LEVEL)
    await boot(page)
    await putSave(page, {
      levels: { [SECOND.id]: { bestBites: 1, crisp: false, dare: false } },
      seen: [STARS_CARD],
    })
    // the tutorial as the menu decides it: the save has not finished it
    await start(page, FIRST_LEVEL.id, { tutorial: undefined })
    expect((await state(page)).caption, 'the tutorial runs').not.toBeNull()
    for (let wave = 0; wave < breaking; wave++) await fightWave(page, calms[wave] ?? [])
    await buy(page, calms[breaking] ?? [])
    await expect.poll(async () => (await state(page)).dare).toMatchObject({ state: 'open' })
    await frames(page)
    await expect(page.locator('.mb-call')).toBeVisible()
    await expect(page.locator('.mb-crack:visible')).toHaveCount(0)
    await expect(page.locator('.mb-goals')).toBeHidden()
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
