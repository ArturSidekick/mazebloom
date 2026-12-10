import type { Locator, Page } from '@playwright/test'
import { defaultSave } from '../src/game/save.ts'
import { FIRST } from './fixtures.ts'
import { boot, expect, practice, putSave, saved, state, test } from './helpers.ts'

/**
 * The settings sheet and its "Reset progress" button. MECHANIC spec: the settings live in the save, which
 * is stood in with putSave and read back with the hook; no campaign level is named, and the one level
 * started is a fixture as practice.
 */

/** A real press on a control: a tap on the phone, a click with the mouse. */
function hit(locator: Locator, touch: boolean): Promise<void> {
  return touch ? locator.tap() : locator.click()
}

/** Opens the settings from the level select. */
async function openSettings(page: Page, touch: boolean): Promise<Locator> {
  await hit(page.getByRole('button', { name: 'Settings' }), touch)
  await expect.poll(async () => (await state(page)).screen).toBe('settings')
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  await expect(sheet).toBeVisible()
  return sheet
}

async function reload(page: Page): Promise<void> {
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
}

test('Settings: the volume slider, the motion choice and the starting speed survive a reload', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  let sheet = await openSettings(page, hasTouch)
  await sheet.getByRole('slider').fill('40')
  await hit(sheet.getByRole('radio', { name: /^Reduced/ }), hasTouch)
  await hit(sheet.getByRole('radio', { name: /^2/ }), hasTouch)
  await expect
    .poll(async () => (await saved(page)).settings)
    .toEqual({ ...defaultSave().settings, soundVolume: 0.4, motion: 'reduced', speed: 2 })
  // the choice is on the page root, where the HUD and its CSS read it (src/ui/dom.ts)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')

  await reload(page)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  expect((await saved(page)).settings).toEqual({
    ...defaultSave().settings,
    soundVolume: 0.4,
    motion: 'reduced',
    speed: 2,
  })
  sheet = await openSettings(page, hasTouch)
  await expect(sheet.getByRole('slider')).toHaveValue('40')
  await expect(sheet.getByRole('radio', { name: /^Reduced/ })).toBeChecked()
  await expect(sheet.getByRole('radio', { name: /^2/ })).toBeChecked()
  // 'System' leaves the choice to the system again: the root carries none
  await hit(sheet.getByRole('radio', { name: /^System/ }), hasTouch)
  await expect(page.locator('html')).not.toHaveAttribute('data-motion', /.*/)
  await hit(sheet.getByRole('radio', { name: /^Reduced/ }), hasTouch)

  // a level starts at the starting speed
  await practice(page, FIRST)
  expect((await state(page)).speed).toBe(2)
})

test('Reset progress, the button: one press changes its words and keeps the save, five seconds disarm it, two presses erase everything', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  await putSave(page, { seen: ['feature:stars'], settings: { muted: true, speed: 2 } })
  const stood = await saved(page)
  expect(stood).toMatchObject({ seen: ['feature:stars'], settings: { muted: true, speed: 2 } })

  const sheet = await openSettings(page, hasTouch)
  const reset = sheet.getByRole('button', { name: /Reset progress|Press again to erase everything/ })
  await expect(reset).toHaveText(/Reset progress/)

  // one press arms it: other words, and nothing erased yet
  await hit(reset, hasTouch)
  const armedAt = Date.now()
  await expect(reset).toHaveText(/Press again to erase everything/)
  expect(await saved(page)).toEqual(stood)
  // still armed a little before five seconds, disarmed after them
  await page.waitForTimeout(Math.max(0, 4000 - (Date.now() - armedAt)))
  await expect(reset).toHaveText(/Press again to erase everything/)
  await expect(reset).toHaveText(/Reset progress/, { timeout: 10_000 })
  expect(await saved(page)).toEqual(stood)

  // two presses: the save is a new player's, and the level select is back
  await hit(reset, hasTouch)
  await expect(reset).toHaveText(/Press again to erase everything/)
  await hit(reset, hasTouch)
  await expect.poll(async () => (await state(page)).screen).toBe('menu')
  expect(await saved(page)).toEqual(defaultSave())
  await reload(page)
  expect(await saved(page)).toEqual(defaultSave())
  expect((await state(page)).screen).toBe('menu')
})

test('resetSave() during a level ends the attempt and opens the level select of a fresh game', async ({
  page,
}) => {
  await boot(page)
  await putSave(page, { seen: ['feature:stars'], settings: { muted: true } })
  await practice(page, FIRST)
  await page.evaluate(() => window.__game.setPaused(true))
  expect(await state(page)).toMatchObject({ screen: 'paused', muted: true })

  await page.evaluate(() => window.__game.resetSave())
  await expect.poll(async () => (await state(page)).screen).toBe('menu')
  expect(await state(page)).toMatchObject({ level: null, practice: false, muted: false })
  expect(await saved(page)).toEqual(defaultSave())
  await expect(page.locator('.mb-menu')).toBeVisible()
})
