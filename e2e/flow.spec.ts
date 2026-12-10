import type { Page } from '@playwright/test'
import { BUILDS } from '../src/bot/builds.ts'
import type { GameState } from '../src/game/hook.ts'
import type { SaveData } from '../src/game/save.ts'
import type { Command } from '../src/sim/types.ts'
import {
  advance,
  boot,
  bootLevel,
  cellPoint,
  centreOf,
  drag,
  expect,
  press,
  pressCell,
  send,
  start,
  state,
  test,
} from './helpers.ts'

/**
 * The flow of a game: waves, pause, speed, restart, winning and losing, the tutorial, saved progress and
 * the keyboard.
 */

const SAVE_KEY = 'mazebloom.save.v1'
const FRESH: SaveData = { version: 1, best: {}, unlocked: [], muted: false, tutorialDone: false }

/** The balance bots' sensible build for First Furrow, calm by calm: it wins. */
const WINNING: Command[][] = BUILDS['first-furrow']!.reasonable.script.calms

const save = (page: Page): Promise<SaveData> => page.evaluate(() => window.__game.save())

/** Runs the level to its end: each calm buys what `calms` says, then the wave is fought out. */
function playOut(page: Page, level: string, calms: Command[][], tutorial = false): Promise<GameState> {
  return page.evaluate(
    ([id, script, withTutorial]) => {
      const game = window.__game
      game.startLevel(id, { seed: 1, tutorial: withTutorial })
      for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
        for (const purchase of script[wave] ?? []) game.command(purchase)
        game.command({ type: 'call' })
        game.advance(1)
        while (game.state().phase === 'wave') game.advance(600)
      }
      return game.state()
    },
    [level, calms, tutorial] as const,
  )
}

/** Steps until `done` holds, at most `limit` ticks. Returns the state it stopped on. */
function advanceUntil(page: Page, what: 'calm' | 'caption' | 'spawned', limit = 6000): Promise<GameState> {
  return page.evaluate(
    ([goal, max]) => {
      const game = window.__game
      const reached = (): boolean => {
        const s = game.state()
        if (goal === 'calm') return s.phase !== 'wave'
        if (goal === 'caption') return s.caption !== null || s.phase !== 'wave'
        return s.spawningDone || s.phase !== 'wave'
      }
      for (let run = 0; run < max && !reached(); run += 10) game.advance(10)
      return game.state()
    },
    [what, limit] as const,
  )
}

test.describe('waves', () => {
  test('Call starts the wave, the button counts the bugs left, a cleared wave fills the jar', async ({
    page,
    hasTouch,
  }) => {
    await bootLevel(page, 'first-furrow')
    const call = page.locator('.mb-call')
    await expect(call).toHaveAttribute('data-kind', 'call')
    await expect(call.locator('.mb-call__title')).toHaveText('Call wave 1')
    await expect(page.locator('.mb-jar')).toHaveAttribute('aria-valuenow', '0')

    await press(page, '.mb-call', hasTouch)
    await expect.poll(async () => (await state(page)).phase).toBe('wave')
    await expect(call).toHaveAttribute('data-kind', 'fighting')
    await expect(call).toBeDisabled()
    await expect(call.locator('.mb-call__title')).toHaveText('6 bugs left')
    await expect.poll(async () => (await state(page)).insects).toBeGreaterThan(0)
    expect((await state(page)).bugsLeft).toBe(6)

    // First Furrow has no rush: the button stays off once every ant is out
    let s = await advanceUntil(page, 'spawned')
    expect(s).toMatchObject({ phase: 'wave', spawningDone: true })
    await expect(call).toHaveAttribute('data-kind', 'fighting')

    // nothing stops the six ants: each takes a bite, the wave is cleared all the same
    s = await advanceUntil(page, 'calm')
    expect(s).toMatchObject({ phase: 'calm', wave: 1, bites: 14, bugsLeft: 0, insects: 0, jar: 40 })
    // the clear pays 10 + 2 x 1; bugs that got through pay nothing
    expect(s.dew).toBe(122)
    await expect(page.locator('.mb-jar')).toHaveAttribute('aria-valuenow', '40')
    await expect(call).toHaveAttribute('data-kind', 'call')
    await expect(call.locator('.mb-call__title')).toHaveText('Call wave 2')
    await expect(page.locator('.mb-stat--bites')).toHaveAttribute('aria-label', 'Apple: 14 of 20 bites left')
    await expect(page.locator('.mb-top__wave')).toHaveText('Wave 2 / 6')
  })

  test('the jar turns into a charge when it is full and a bonus has room', async ({ page }) => {
    await boot(page)
    const seen = await page.evaluate((script) => {
      const game = window.__game
      game.startLevel('first-furrow', { seed: 1, tutorial: false })
      // paused, so only advance() moves time
      game.setPaused(true)
      const jars: number[] = []
      const charges: number[] = []
      for (let wave = 0; wave < 3; wave++) {
        for (const purchase of script[wave] ?? []) game.command(purchase)
        game.command({ type: 'call' })
        game.advance(60)
        // one spray in wave 1, so that there is room for the charge the jar will give
        if (wave === 0) game.command({ type: 'bonus', bonus: 'spray', x: 1, y: 4 })
        while (game.state().phase === 'wave') game.advance(10)
        jars.push(game.state().jar)
        charges.push(game.state().charges.spray ?? -1)
      }
      return { jars, charges, toast: game.state().toast }
    }, WINNING)
    // 40 a wave; the third clear fills it to the brim (100), and it pours into one spray charge
    expect(seen).toEqual({ jars: [40, 80, 0], charges: [1, 1, 2], toast: 'Jar full: Bug Spray +1' })
    await expect(page.locator('.mb-toast')).toHaveAttribute('data-tone', 'info')
    await expect(page.locator('.mb-jar')).toHaveAttribute('aria-valuenow', '0')
  })

  test('Rush appears once the wave has finished spawning, and pays its bonus', async ({ page, hasTouch }) => {
    await bootLevel(page, 'twin-burrows')
    const call = page.locator('.mb-call')
    await send(page, { type: 'call' })
    let s = await advance(page, 120)
    expect(s).toMatchObject({ phase: 'wave', spawningDone: false, wave: 0 })
    await expect(call).toHaveAttribute('data-kind', 'fighting')
    await expect(call).toBeDisabled()

    // eight ants a second apart: all are out after seven seconds, none has reached the apple yet
    s = await advanceUntil(page, 'spawned')
    expect(s).toMatchObject({ phase: 'wave', spawningDone: true, wave: 0, dew: 180, bites: 20 })
    await expect(call).toHaveAttribute('data-kind', 'rush')
    await expect(call).toBeEnabled()
    await expect(call.locator('.mb-call__title')).toHaveText('Rush +15')

    await press(page, '.mb-call', hasTouch)
    await expect.poll(async () => (await state(page)).wave).toBe(1)
    s = await state(page)
    expect(s.phase).toBe('wave')
    expect(s.dew).toBe(195)
    // both waves are on the field now, and the next rush waits for this one to finish spawning
    expect(s.bugsLeft).toBe(8 + 12)
    await expect(call).toHaveAttribute('data-kind', 'fighting')
    await expect(page.locator('.mb-top__wave')).toHaveText('Wave 2 / 7')
  })
})

test.describe('pause, speed, restart', () => {
  test('pause stops the tick and Resume continues it', async ({ page, hasTouch }) => {
    await bootLevel(page, 'first-furrow')
    await send(page, { type: 'call' })
    await expect.poll(async () => (await state(page)).insects).toBeGreaterThan(0)

    await press(page, '.mb-pause', hasTouch)
    await expect.poll(async () => (await state(page)).paused).toBe(true)
    await expect(page.locator('.mb-paused .mb-sheet')).toBeVisible()
    await expect(page.locator('.mb-paused .mb-sheet__sub')).toHaveText('First Furrow, wave 1 / 6')
    const frozen = await state(page)
    expect(frozen.screen).toBe('paused')
    await page.waitForTimeout(350)
    const later = await state(page)
    expect(later.tick).toBe(frozen.tick)
    expect(later.insects).toBe(frozen.insects)

    // nothing on the field or in the tray answers while the sheet is up
    await page.evaluate(() => {
      const point = window.__game.cellPoint(6, 6)!
      const target = document.elementFromPoint(point.x, point.y)!
      for (const type of ['pointerdown', 'pointerup']) {
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, clientX: point.x, clientY: point.y, pointerId: 1 }),
        )
      }
    })
    expect((await state(page)).selected).toBeNull()

    await press(page, '.mb-paused .mb-btn--go', hasTouch)
    await expect.poll(async () => (await state(page)).paused).toBe(false)
    await expect(page.locator('.mb-paused')).toBeHidden()
    await expect.poll(async () => (await state(page)).tick).toBeGreaterThan(frozen.tick + 5)
    expect((await state(page)).screen).toBe('playing')
  })

  test('the selection panel is put away while the game is paused', async ({ page, hasTouch }) => {
    await bootLevel(page, 'first-furrow')
    await send(page, { type: 'place', plant: 'bramblet', x: 4, y: 4 })
    await pressCell(page, 4, 4, hasTouch)
    await expect(page.locator('.mb-sel')).toBeVisible()
    await press(page, '.mb-pause', hasTouch)
    await expect(page.locator('.mb-paused .mb-sheet')).toBeVisible()
    await expect(page.locator('.mb-sel')).toBeHidden()
    // and it is back, on the same plant, after Resume
    await press(page, '.mb-paused .mb-btn--go', hasTouch)
    await expect(page.locator('.mb-sel')).toBeVisible()
    expect((await state(page)).selected).toBe(0)
  })

  test('2x and 3x run the simulation two and three times as fast', async ({ page, hasTouch }) => {
    // Fake time: the frame loop is driven by Playwright's clock, so a fake second of frames is exactly
    // one second however busy the machine is, and the rates can be checked to the tick.
    await page.clock.install()
    await bootLevel(page, 'first-furrow')
    await page.clock.pauseAt(Date.now() + 1000)
    /** Ticks per second over two fake seconds of 60 Hz frames (the clock runs in calm too). */
    const rate = async (): Promise<number> => {
      const k0 = (await state(page)).tick
      await page.clock.runFor(2000)
      return ((await state(page)).tick - k0) / 2
    }
    /** Presses the speed button and lets one frame show the new label. */
    const faster = async (label: string): Promise<void> => {
      await press(page, '.mb-speed', hasTouch)
      await page.clock.runFor(50)
      await expect(speed).toHaveText(label)
    }
    const speed = page.locator('.mb-speed')
    await page.clock.runFor(50)
    await expect(speed).toHaveText('1×')
    const one = await rate()
    await faster('2×')
    expect((await state(page)).speed).toBe(2)
    const two = await rate()
    await faster('3×')
    const three = await rate()
    await faster('1×')
    expect((await state(page)).speed).toBe(1)

    // 60 ticks a second at 1x; a tick may fall on either side of the window's edges
    expect(Math.abs(one - 60)).toBeLessThanOrEqual(1)
    expect(Math.abs(two - 120)).toBeLessThanOrEqual(1)
    expect(Math.abs(three - 180)).toBeLessThanOrEqual(1)
  })

  test('two quick presses on the speed button step twice, even within one frame', async ({
    page,
    hasTouch,
  }) => {
    // Found in a playthrough: a fast double click landed on 2x, because the button stepped from the
    // speed the last frame showed. With the clock paused no frame runs between the presses.
    await page.clock.install()
    await bootLevel(page, 'first-furrow')
    await page.clock.pauseAt(Date.now() + 1000)
    await page.clock.runFor(50)
    await press(page, '.mb-speed', hasTouch)
    await press(page, '.mb-speed', hasTouch)
    expect((await state(page)).speed).toBe(3)
    await page.clock.runFor(50)
    await expect(page.locator('.mb-speed')).toHaveText('3×')
  })

  test('the speed is kept across a restart and the next level', async ({ page }) => {
    await bootLevel(page, 'first-furrow')
    await page.evaluate(() => window.__game.setSpeed(3))
    await start(page, 'twin-burrows')
    expect((await state(page)).speed).toBe(3)
    await expect(page.locator('.mb-speed')).toHaveText('3×')
  })

  test('hiding the page pauses the game', async ({ page, hasTouch }) => {
    await bootLevel(page, 'first-furrow')
    await send(page, { type: 'call' })
    const setHidden = (hidden: boolean): Promise<void> =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (value ? 'hidden' : 'visible'),
        })
        document.dispatchEvent(new Event('visibilitychange'))
      }, hidden)

    await setHidden(true)
    const hidden = await state(page)
    expect(hidden).toMatchObject({ paused: true, screen: 'paused', phase: 'wave' })
    // coming back does not resume by itself: the player does
    await setHidden(false)
    await page.waitForTimeout(200)
    const back = await state(page)
    expect(back.paused).toBe(true)
    expect(back.tick).toBe(hidden.tick)
    await expect(page.locator('.mb-paused .mb-sheet')).toBeVisible()
    await press(page, '.mb-paused .mb-btn--go', hasTouch)
    await expect.poll(async () => (await state(page)).tick).toBeGreaterThan(hidden.tick)
  })

  test('a window out of focus for a while pauses too', async ({ page }) => {
    await bootLevel(page, 'first-furrow')
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForTimeout(300)
    expect((await state(page)).paused).toBe(false)
    await expect.poll(async () => (await state(page)).paused, { timeout: 4000 }).toBe(true)
    // on the menu there is nothing to pause
    await page.evaluate(() => {
      window.__game.toMenu()
      window.dispatchEvent(new Event('blur'))
    })
    await page.waitForTimeout(1700)
    expect(await state(page)).toMatchObject({ screen: 'menu', paused: false })
  })

  test('a window left out of focus on the menu does not pause the level started from it', async ({
    page,
  }) => {
    // fake time: the blur timer is measured with performance.now, which the clock controls
    await page.clock.install()
    await boot(page)
    await page.clock.pauseAt(Date.now() + 1000)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    // far longer than the pause delay, and no focus event comes back
    await page.clock.runFor(5000)
    expect(await state(page)).toMatchObject({ screen: 'menu', paused: false })
    await start(page, 'first-furrow')
    await page.clock.runFor(3000)
    const s = await state(page)
    expect(s).toMatchObject({ screen: 'playing', paused: false })
    expect(s.tick).toBeGreaterThan(150)
    // a blur during the level still counts, from its own moment
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.clock.runFor(1000)
    expect((await state(page)).paused).toBe(false)
    await page.clock.runFor(1000)
    expect((await state(page)).paused).toBe(true)
  })

  test('after Restart the counters show the fresh level at once, without counting', async ({ page }) => {
    await bootLevel(page, 'first-furrow')
    const seen = await page.evaluate(async () => {
      const game = window.__game
      const text = (): string => document.querySelector('.mb-stat--dew .mb-num')!.textContent ?? ''
      const frames = (n: number): Promise<void> =>
        new Promise((done) => {
          const next = (left: number): void => {
            if (left === 0) done()
            else requestAnimationFrame(() => next(left - 1))
          }
          next(n)
        })
      // spend some dew and let the counter finish rolling down to what is left
      game.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
      game.advance(1)
      const spent = game.state().dew
      await new Promise((done) => setTimeout(done, 600))
      await frames(2)
      const before = text()
      // the same level again (what Restart and Replay do): the counter is right on its first frame
      game.startLevel('first-furrow', { seed: 1, tutorial: false })
      const fresh = game.state().dew
      const shown: string[] = [text()]
      for (let i = 0; i < 4; i++) {
        await frames(1)
        shown.push(text())
      }
      return { spent, before, fresh, shown }
    })
    expect(seen.fresh).toBeGreaterThan(seen.spent)
    expect(seen.before).toBe(String(seen.spent))
    expect(seen.shown).toEqual(Array(5).fill(String(seen.fresh)))
  })

  test('Restart from the paused sheet resets the level', async ({ page, hasTouch }) => {
    await bootLevel(page, 'first-furrow', { seed: 7 })
    await send(
      page,
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    )
    const before = await advance(page, 420)
    expect(before.phase).toBe('wave')
    expect(before.plants).toHaveLength(2)
    expect(before.kills).toBeGreaterThan(0)

    await press(page, '.mb-pause', hasTouch)
    await expect(page.locator('.mb-paused .mb-sheet')).toBeVisible()
    await press(page, '.mb-paused .mb-btn:has-text("Restart")', hasTouch)
    await expect.poll(async () => (await state(page)).plants.length).toBe(0)
    const s = await state(page)
    expect(s).toMatchObject({
      screen: 'playing',
      level: 'first-furrow',
      seed: 7,
      phase: 'calm',
      wave: 0,
      dew: 110,
      bites: 20,
      insects: 0,
      kills: 0,
      jar: 0,
      charges: { spray: 2 },
      routes: [8],
      paused: false,
      armed: null,
      selected: null,
    })
    expect(s.tick).toBeLessThan(before.tick)
    await expect(page.locator('.mb-paused')).toBeHidden()
    await expect(page.locator('.mb-call')).toHaveAttribute('data-kind', 'call')
    await expect(page.locator('.mb-stat--dew')).toHaveAttribute('aria-label', 'Dew: 110')
  })

  test('Menu from the paused sheet leaves the level', async ({ page, hasTouch }) => {
    await bootLevel(page, 'first-furrow')
    await press(page, '.mb-pause', hasTouch)
    await press(page, '.mb-paused .mb-btn:has-text("Menu")', hasTouch)
    await expect(page.locator('.mb-title')).toBeVisible()
    expect(await state(page)).toMatchObject({ screen: 'menu', level: null, paused: false })
    // and a level started afterwards is not paused
    await press(page, '[data-level="first-furrow"]', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe('first-furrow')
    const first = (await state(page)).tick
    await expect.poll(async () => (await state(page)).tick).toBeGreaterThan(first)
  })
})

test.describe('winning and losing', () => {
  test('a win shows the result, unlocks level 2, survives a reload, and Next level starts it', async ({
    page,
    hasTouch,
  }) => {
    await boot(page)
    const end = await playOut(page, 'first-furrow', WINNING)
    expect(end).toMatchObject({ phase: 'won', screen: 'result', toast: null, armed: null })
    expect(end.result).toMatchObject({ won: true, newBest: true, nextLevelId: 'twin-burrows' })
    const sheet = page.locator('.mb-result[data-outcome="won"]')
    await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is safe')
    await expect(sheet.locator('.mb-ribbon')).toBeVisible()
    await expect(sheet.locator('.mb-result__num')).toHaveText(String(end.bites))
    expect(await save(page)).toEqual({
      version: 1,
      best: { 'first-furrow': end.bites },
      unlocked: ['first-furrow', 'twin-burrows'],
      muted: false,
      tutorialDone: true,
    })

    // the level under the sheet is dead: no input reaches it and Pause does nothing
    await page.keyboard.press('p')
    expect((await state(page)).screen).toBe('result')

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect((await save(page)).best).toEqual({ 'first-furrow': end.bites })
    await expect(page.locator('[data-level="twin-burrows"]')).not.toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator('[data-level="rockery"]')).toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator('[data-level="first-furrow"]')).toContainText(`${end.bites} / 20`)

    // win again with the same result: no new best this time, and Next level goes on
    const again = await playOut(page, 'first-furrow', WINNING)
    expect(again.result).toMatchObject({ won: true, newBest: false, nextLevelId: 'twin-burrows' })
    await expect(sheet.locator('.mb-ribbon')).toBeHidden()
    await press(page, '.mb-result .mb-btn:has-text("Next level")', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe('twin-burrows')
    const s = await state(page)
    expect(s).toMatchObject({ screen: 'playing', phase: 'calm', wave: 0, dew: 180, plants: [], result: null })
    await expect(page.locator('.mb-result')).toBeHidden()
    await expect(page.locator('.mb-top__name')).toHaveText('Twin Burrows')
  })

  test('with no plants the apple is lost, nothing is unlocked, and Replay starts over', async ({
    page,
    hasTouch,
  }) => {
    await boot(page)
    const end = await playOut(page, 'first-furrow', [])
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
      level: 'first-furrow',
      seed: 1,
      wave: 0,
      bites: 20,
      dew: 110,
      plants: [],
      result: null,
    })
    await expect(page.locator('.mb-result')).toBeHidden()
    // the replayed level takes input again
    await press(page, '[data-plant="bramblet"]', hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).plants.length).toBe(1)

    // back on the menu the second level is still locked
    await page.evaluate(() => window.__game.toMenu())
    await expect(page.locator('.mb-title')).toBeVisible()
    await expect(page.locator('[data-level="twin-burrows"]')).toHaveAttribute('aria-disabled', 'true')
    if (hasTouch) await page.locator('[data-level="twin-burrows"]').tap({ force: true })
    else await page.locator('[data-level="twin-burrows"]').click({ force: true })
    expect((await state(page)).screen).toBe('menu')
  })

  test('under the result sheet the level reads as over and takes no input', async ({ page, hasTouch }) => {
    await boot(page)
    for (const [calms, title] of [
      [WINNING, 'Level won'],
      [[], 'Level lost'],
    ] as const) {
      const end = await playOut(page, 'first-furrow', calms as Command[][])
      expect(end.screen, title).toBe('result')
      const call = page.locator('.mb-call')
      await expect(call, title).toHaveAttribute('data-kind', 'over')
      await expect(call.locator('.mb-call__title'), title).toHaveText(title)
      await expect(call, title).toBeDisabled()
      await expect(page.locator('.mb-call__chips'), title).toBeHidden()
      await expect(page.locator('.mb-play'), title).toHaveAttribute('inert', '')
      await expect(page.locator('.mb-call__title', { hasText: 'No waves left' })).toHaveCount(0)
      // a press on the tray where a plant card is lands on the sheet's backdrop, not on the card
      const card = await page.locator('[data-plant="bramblet"]').boundingBox()
      await (hasTouch
        ? page.touchscreen.tap(card!.x + card!.width / 2, card!.y + card!.height / 2)
        : page.mouse.click(card!.x + card!.width / 2, card!.y + card!.height / 2))
      expect((await state(page)).armed, title).toBeNull()
    }
  })

  test('the result sheet waits a moment in real time, so the last bite is seen', async ({ page }) => {
    await boot(page)
    // stop one tick-batch short of the end, then let the frame loop finish the level
    const near = await page.evaluate(() => {
      const game = window.__game
      game.startLevel('first-furrow', { seed: 1, tutorial: false })
      game.setSpeed(3)
      for (let wave = 0; wave < 6; wave++) {
        game.command({ type: 'call' })
        game.advance(1)
        while (game.state().phase === 'wave' && game.state().bites > 1) game.advance(5)
        if (game.state().bites <= 1) break
      }
      return game.state()
    })
    expect(near).toMatchObject({ phase: 'wave', bites: 1, screen: 'playing' })
    // the frame the level is lost on, and how long the sheet then takes
    const seen = await page.evaluate(
      () =>
        new Promise<{ screenWhenLost: string; callWhenLost: string; inertWhenLost: boolean; wait: number }>(
          (resolve) => {
            const game = window.__game
            let lostAt = -1
            let screenWhenLost = ''
            let callWhenLost = ''
            let inertWhenLost = false
            const look = (): void => {
              const s = game.state()
              if (lostAt < 0 && s.phase === 'lost') {
                lostAt = performance.now()
                screenWhenLost = s.screen
                callWhenLost = document.querySelector('.mb-call')!.textContent ?? ''
                inertWhenLost = document.querySelector<HTMLElement>('.mb-play')!.inert
              }
              if (lostAt >= 0 && s.screen === 'result')
                resolve({ screenWhenLost, callWhenLost, inertWhenLost, wait: performance.now() - lostAt })
              else requestAnimationFrame(look)
            }
            look()
          },
        ),
    )
    expect(seen.screenWhenLost).toBe('playing')
    // in that moment the level already reads as over and takes no input
    expect(seen.callWhenLost).toBe('Level lost')
    expect(seen.inertWhenLost).toBe(true)
    expect(seen.wait).toBeGreaterThan(600)
    expect(seen.wait).toBeLessThan(2500)
    await expect(page.locator('.mb-result[data-outcome="lost"] .mb-sheet')).toBeVisible()
  })
})

test.describe('tutorial', () => {
  test('its steps follow the player through First Furrow', async ({ page, hasTouch }) => {
    // a known seed, so the crowd of wave 2 is the same every run (the menu would pick one at random)
    await bootLevel(page, 'first-furrow', { tutorial: true })
    const caption = page.locator('.mb-bubble__text')
    const captionNow = async (): Promise<string | null> => (await state(page)).caption

    await expect(caption).toHaveText('Bugs take the shortest way. Block it.')
    expect((await state(page)).hints).toEqual([{ x: 4, y: 4 }])
    await expect(page.locator('[data-plant="bramblet"]')).toHaveClass(/is-pointed/)

    await press(page, '[data-plant="bramblet"]', hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect(caption).toHaveText('Lancegrass stabs along its row and column.')
    expect((await state(page)).hints).toEqual([{ x: 3, y: 5 }])
    await expect(page.locator('[data-plant="lancegrass"]')).toHaveClass(/is-pointed/)

    await press(page, '[data-plant="lancegrass"]', hasTouch)
    await pressCell(page, 3, 5, hasTouch)
    await expect(caption).toHaveText('Ready? Call the wave.')
    expect((await state(page)).hints).toEqual([])
    await expect(page.locator('.mb-call')).toHaveClass(/is-pointed/)
    await expect(page.locator('.is-pointed')).toHaveCount(1)

    // the fight: no caption in wave 1
    await press(page, '.mb-call', hasTouch)
    await expect.poll(captionNow).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()
    await expect(page.locator('.is-pointed')).toHaveCount(0)

    let s = await advanceUntil(page, 'calm')
    expect(s).toMatchObject({ phase: 'calm', wave: 1 })
    await expect(caption).toHaveText('Walls can grow. Tap it, then Grow.')
    expect((await state(page)).hints).toEqual([{ x: 4, y: 4 }])

    // tap it, then Grow (the Lancegrass is still in hand from before: put it down first)
    await press(page, '[data-plant="lancegrass"]', hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBeNull()
    await pressCell(page, 4, 4, hasTouch)
    await expect(page.locator('.mb-sel__name')).toHaveText('Bramblet')
    await press(page, '.mb-grow[data-grow="lancegrass"]', hasTouch)
    await expect.poll(async () => (await state(page)).plants[0]!.kind).toBe('lancegrass')
    await expect.poll(captionNow).toBeNull()

    // wave 2: once a crowd is out, the spray step comes up; using the spray ends it
    await press(page, '.mb-call', hasTouch)
    await expect.poll(async () => (await state(page)).phase).toBe('wave')
    s = await advanceUntil(page, 'caption')
    expect(s.phase).toBe('wave')
    await expect(caption).toHaveText('Drag the spray onto a crowd.')
    await expect(page.locator('[data-bonus="spray"]')).toHaveClass(/is-pointed/)
    await drag(page, await centreOf(page, '[data-bonus="spray"]'), await cellPoint(page, 2, 4), hasTouch)
    await expect.poll(async () => (await state(page)).charges).toEqual({ spray: 1 })
    await expect.poll(captionNow).toBeNull()

    // the calm before wave 3: one closing remark, which leaves by itself
    s = await advanceUntil(page, 'calm')
    expect(s).toMatchObject({ phase: 'calm', wave: 2 })
    await expect(caption).toHaveText('Cover the trail. Longer is not always better.')
    await advance(page, 6 * 60 + 5)
    await expect.poll(captionNow).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()
  })

  test('Skip hides it for good', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, '[data-level="first-furrow"]', hasTouch)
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
    await press(page, '[data-level="first-furrow"]', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe('first-furrow')
    s = await state(page)
    expect(s.caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()
  })

  test('it does not come back once the level has been won, and other levels have none', async ({
    page,
    hasTouch,
  }) => {
    await boot(page)
    const end = await playOut(page, 'first-furrow', WINNING, true)
    expect(end.phase).toBe('won')
    expect(end.caption).toBeNull()
    await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
    await press(page, '[data-level="first-furrow"]', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe('first-furrow')
    expect((await state(page)).caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()

    await page.evaluate(() => window.__game.toMenu())
    await press(page, '[data-level="twin-burrows"]', hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe('twin-burrows')
    expect((await state(page)).caption).toBeNull()
  })

  test('a lost first game keeps the tutorial for the replay', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, '[data-level="first-furrow"]', hasTouch)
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
    await expect(page.locator('.mb-bubble__text')).toHaveText('Bugs take the shortest way. Block it.')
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
    ['levels that do not exist', '{"best":{"moon":3,"first-furrow":-4},"unlocked":["moon",null]}'],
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
      await expect(page.locator('[data-level="twin-burrows"]')).toHaveAttribute('aria-disabled', 'true')
      // and the game is playable and saves over the rubbish
      await press(page, '[data-level="first-furrow"]', hasTouch)
      await expect.poll(async () => (await state(page)).level).toBe('first-furrow')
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
        best: { 'first-furrow': 17 },
        unlocked: [],
        muted: true,
        tutorialDone: true,
      }),
    ] as const)
    await boot(page)
    expect(await save(page)).toEqual({
      version: 1,
      best: { 'first-furrow': 17 },
      unlocked: ['first-furrow', 'twin-burrows'],
      muted: true,
      tutorialDone: true,
    })
    await expect(page.locator('[data-level="first-furrow"]')).toContainText('17 / 20')
    await expect(page.locator('[data-level="twin-burrows"]')).not.toHaveAttribute('aria-disabled', 'true')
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
    await press(page, '[data-level="first-furrow"]', hasTouch)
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

test.describe('keyboard', () => {
  test.beforeEach(({ hasTouch }) => {
    test.skip(hasTouch, 'the keyboard is desktop input')
  })

  test('1 and 2 arm plants, Q arms the spray, Space calls, P pauses, F changes speed, M mutes', async ({
    page,
  }) => {
    await bootLevel(page, 'first-furrow')
    const armed = async (): Promise<string | null> => (await state(page)).armed

    await page.keyboard.press('1')
    await expect.poll(armed).toBe('bramblet')
    await page.keyboard.press('2')
    await expect.poll(armed).toBe('lancegrass')
    await page.keyboard.press('2')
    await expect.poll(armed).toBeNull()
    // First Furrow has two plants: 3 and 4 pick up nothing
    await page.keyboard.press('3')
    await page.keyboard.press('4')
    expect(await armed()).toBeNull()
    await page.keyboard.press('q')
    await expect.poll(armed).toBe('spray')
    await page.keyboard.press('Escape')
    await expect.poll(armed).toBeNull()

    // a key picks up, the mouse plants
    await page.keyboard.press('1')
    const point = await cellPoint(page, 4, 4)
    await page.mouse.click(point.x, point.y)
    await expect.poll(async () => (await state(page)).plants.length).toBe(1)

    await page.keyboard.press('f')
    await expect.poll(async () => (await state(page)).speed).toBe(2)
    await page.keyboard.press('f')
    await expect.poll(async () => (await state(page)).speed).toBe(3)
    await page.keyboard.press('f')
    await expect.poll(async () => (await state(page)).speed).toBe(1)

    await page.keyboard.press('m')
    await expect.poll(async () => (await state(page)).muted).toBe(true)
    expect((await save(page)).muted).toBe(true)
    await page.keyboard.press('m')
    await expect.poll(async () => (await state(page)).muted).toBe(false)

    await page.keyboard.press('p')
    await expect.poll(async () => (await state(page)).paused).toBe(true)
    await expect(page.locator('.mb-paused .mb-sheet')).toBeVisible()
    // paused: the other keys wait
    await page.keyboard.press('2')
    expect(await armed()).toBe('bramblet')
    await page.keyboard.press('p')
    await expect.poll(async () => (await state(page)).paused).toBe(false)
    await expect(page.locator('.mb-paused')).toBeHidden()

    // after the paused sheet (which took the focus for its Resume button), Space still calls the wave
    await page.keyboard.press('Space')
    await expect.poll(async () => (await state(page)).phase).toBe('wave')
    // and during the fight it does nothing more than say so
    await page.keyboard.press('Space')
    await expect.poll(async () => (await state(page)).toast).toBe('Bugs are still coming')
    expect((await state(page)).wave).toBe(0)
  })

  test('Escape resumes a paused game; Space after a clicked button still calls the wave', async ({
    page,
  }) => {
    await bootLevel(page, 'first-furrow')
    await page.keyboard.press('p')
    await expect.poll(async () => (await state(page)).paused).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).paused).toBe(false)

    // a HUD button clicked with the mouse does not keep the keyboard
    await page.locator('.mb-speed').click()
    await expect.poll(async () => (await state(page)).speed).toBe(2)
    await page.locator('[data-plant="bramblet"]').click()
    await page.keyboard.press('Space')
    await expect.poll(async () => (await state(page)).phase).toBe('wave')
    const s = await state(page)
    expect(s.speed).toBe(2)
    expect(s.armed).toBe('bramblet')
  })

  test('on the menu and on the result sheet the game keys do nothing', async ({ page }) => {
    await boot(page)
    for (const key of ['1', 'q', 'Space', 'p', 'f', 'Escape']) await page.keyboard.press(key)
    expect(await state(page)).toMatchObject({ screen: 'menu', level: null, speed: 1 })
    await playOut(page, 'first-furrow', [])
    for (const key of ['1', 'q', 'p', 'f', 'Escape']) await page.keyboard.press(key)
    expect(await state(page)).toMatchObject({ screen: 'result', phase: 'lost', armed: null, paused: false })
  })
})
