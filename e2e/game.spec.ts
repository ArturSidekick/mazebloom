import { BUILDS } from '../src/bot/builds.ts'
import type { Command } from '../src/sim/types.ts'
import { boot, expect, press, pressCell, state, test } from './helpers.ts'

/**
 * The spine of the game, end to end, on the desktop (mouse) and mobile (touch) projects: boot, start a
 * level, plant with real input, call a wave, win, unlock the next level. Everything is read through the
 * test hook, window.__game; the field is pressed at the coordinates the hook gives for a cell. The other
 * specs in this folder go through the rules one by one; helpers.ts fails any test that logs an error.
 */

test('the menu appears, with the first level open and no errors', async ({ page }) => {
  await boot(page)
  await expect(page.locator('.mb-title')).toBeVisible()
  await expect(page.locator('[data-level="first-furrow"]')).toBeVisible()
  await expect(page.locator('[data-level="twin-burrows"]')).toHaveAttribute('aria-disabled', 'true')
  const s = await state(page)
  expect(s.screen).toBe('menu')
  expect(s.level).toBeNull()
  expect(await page.evaluate(() => window.__game.save())).toEqual({
    version: 1,
    best: {},
    unlocked: [],
    muted: false,
    tutorialDone: false,
  })
})

test('level 1: the tutorial shows, a Bramblet is planted with real input, a called wave brings insects', async ({
  page,
  hasTouch,
}) => {
  await boot(page)

  // start from the menu, as a player does
  await press(page, '[data-level="first-furrow"]', hasTouch)
  await expect(page.locator('.mb-top')).toBeVisible()
  await expect(page.locator('.mb-tray')).toBeVisible()
  await expect(page.locator('.mb-call')).toHaveAttribute('data-kind', 'call')
  await expect(page.locator('.mb-bubble__text')).toHaveText('Bugs take the shortest way. Block it.')
  let s = await state(page)
  expect(s).toMatchObject({
    screen: 'playing',
    level: 'first-furrow',
    phase: 'calm',
    dew: 110,
    bites: 20,
    wave: 0,
    plants: [],
    routes: [8],
    armed: null,
    caption: 'Bugs take the shortest way. Block it.',
    hints: [{ x: 4, y: 4 }],
  })

  // arm the Bramblet from the tray, then press the hinted cell
  await press(page, '[data-plant="bramblet"]', hasTouch)
  await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
  await expect(page.locator('[data-plant="bramblet"]')).toHaveAttribute('aria-pressed', 'true')
  await pressCell(page, 4, 4, hasTouch)
  await expect
    .poll(async () => (await state(page)).plants)
    .toEqual([{ id: 0, kind: 'bramblet', x: 4, y: 4, rooting: 0 }])
  s = await state(page)
  expect(s.routes).toEqual([14])
  expect(s.dew).toBe(100)
  // exactly one plant from one press, and the Bramblet stays in hand for the next
  expect(s.armed).toBe('bramblet')
  await expect(page.locator('.mb-bubble__text')).toHaveText('Lancegrass stabs along its row and column.')

  // calling the wave brings the insects out
  await press(page, '.mb-call', hasTouch)
  await expect.poll(async () => (await state(page)).phase).toBe('wave')
  await expect.poll(async () => (await state(page)).insects).toBeGreaterThan(0)
  await expect(page.locator('.mb-call')).toHaveAttribute('data-kind', 'fighting')
  s = await state(page)
  expect(s.plants).toHaveLength(1)
  expect(s.screen).toBe('playing')
})

test('a scripted winning build reaches the result screen and unlocks level 2', async ({ page, hasTouch }) => {
  await boot(page)
  const calms: Command[][] = BUILDS['first-furrow']!.reasonable.script.calms

  const end = await page.evaluate((script) => {
    const game = window.__game
    game.startLevel('first-furrow', { seed: 1, tutorial: false })
    // each calm: buy what the script says, call, and step until the field is empty again
    for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
      for (const purchase of script[wave] ?? []) game.command(purchase)
      game.command({ type: 'call' })
      game.advance(1)
      while (game.state().phase === 'wave') game.advance(600)
    }
    return { state: game.state(), save: game.save() }
  }, calms)

  expect(end.state.phase).toBe('won')
  expect(end.state.screen).toBe('result')
  expect(end.state.result).toMatchObject({ won: true, newBest: true, nextLevelId: 'twin-burrows' })
  expect(end.state.bites).toBeGreaterThan(0)
  expect(end.state.toast).toBeNull()
  expect(end.save.best['first-furrow']).toBe(end.state.bites)
  expect(end.save.unlocked).toContain('twin-burrows')
  expect(end.save.tutorialDone).toBe(true)
  await expect(page.locator('.mb-result[data-outcome="won"]')).toBeVisible()

  // back on the menu the second level is open, and it stays open after a reload
  await press(page, '.mb-result .mb-btn:has-text("Menu")', hasTouch)
  await expect(page.locator('.mb-title')).toBeVisible()
  await expect(page.locator('[data-level="twin-burrows"]')).not.toHaveAttribute('aria-disabled', 'true')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  await expect(page.locator('[data-level="twin-burrows"]')).not.toHaveAttribute('aria-disabled', 'true')
  await press(page, '[data-level="twin-burrows"]', hasTouch)
  await expect.poll(async () => (await state(page)).level).toBe('twin-burrows')
})
