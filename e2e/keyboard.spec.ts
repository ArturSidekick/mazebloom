import type { Locator, Page } from '@playwright/test'
import { defaultSave } from '../src/game/save.ts'
import { TEST_DEFS, TIERS } from './fixtures.ts'
import { boot, cellPoint, expect, practice, putSave, saved, send, state, test } from './helpers.ts'

/**
 * The keyboard reaches every control this slice adds. Each is a button or a native input in tab order
 * with a visible focus ring, and Enter or Space on it does what a click does. The field itself has no
 * keyboard cursor (a key picks an item up, the mouse plants it), so the plant is selected by a click.
 * MECHANIC spec, desktop only like the keyboard tests of flow.spec.ts: a fixture level as practice, a
 * save stood in with putSave, and the level select read without naming a level.
 */

test.beforeEach(({ hasTouch }) => {
  test.skip(hasTouch, 'the keyboard is desktop input')
})

const LANCE = TEST_DEFS.plants.lancegrass.tiers

/** Presses Tab until `target` has the focus, and checks that the focus shows. */
async function tabTo(page: Page, target: Locator, what: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((node) => node === document.activeElement).catch(() => false)) {
      await expectFocusRing(target, what)
      return
    }
  }
  throw new Error(`Tab never reached ${what}`)
}

/** The focused control shows it: :focus-visible, drawn as an outline or a ring of shadow. */
async function expectFocusRing(target: Locator, what: string): Promise<void> {
  const ring = await target.evaluate((node) => {
    const style = getComputedStyle(node)
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    return { visible: node.matches(':focus-visible'), drawn: outline || style.boxShadow !== 'none' }
  })
  expect(ring, `${what}: a visible focus ring`).toEqual({ visible: true, drawn: true })
}

async function expectFocused(target: Locator, what: string): Promise<void> {
  await expect.poll(() => target.evaluate((node) => node === document.activeElement), what).toBe(true)
}

const screenNow = async (page: Page): Promise<string> => (await state(page)).screen

test('The keyboard reaches every control this slice adds: Upgrade and Sell, Field guide and Settings, the settings and Reset progress, the level cards', async ({
  page,
}) => {
  await boot(page)
  await putSave(page, { seen: ['feature:tier2', 'feature:tier3'] })
  await practice(page, TIERS)
  await send(page, { type: 'place', plant: 'lancegrass', x: 2, y: 0 })
  const point = await cellPoint(page, 2, 0)
  await page.mouse.click(point.x, point.y)
  await expect.poll(async () => (await state(page)).selected).toBe(0)

  // the floating panel: Enter on Upgrade buys one tier with one press, Enter on Sell sells
  const upgrade = page.locator('.mb-upgrade')
  await tabTo(page, upgrade, 'Upgrade')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page)).plants[0]?.tier).toBe(2)
  await page.waitForTimeout(300)
  let s = await state(page)
  expect(s.plants).toEqual([expect.objectContaining({ id: 0, tier: 2 })])
  expect(s.dew).toBe(TIERS.startDew - LANCE[0]!.cost - LANCE[1]!.cost)
  if (s.selected === null) {
    await page.mouse.click(point.x, point.y)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
  }
  await tabTo(page, page.locator('.mb-sell'), 'Sell')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page)).plants).toEqual([])
  // placed and upgraded in this calm: all of it comes back
  expect((await state(page)).dew).toBe(TIERS.startDew)

  // P opens the pause sheet; Field guide and Settings are in its tab order
  await page.keyboard.press('p')
  await expect.poll(async () => (await state(page)).paused).toBe(true)
  const sheet = page.getByRole('dialog', { name: 'Paused' })
  const guideButton = sheet.getByRole('button', { name: 'Field guide' })
  await tabTo(page, guideButton, 'Field guide')
  await page.keyboard.press('Enter')
  await expect.poll(() => screenNow(page)).toBe('guide')

  // the guide's entry opens its card; Escape closes the card, then the guide, each back to its opener
  const entry = page.getByRole('dialog', { name: 'Field guide' }).locator('[data-key="feature:tier2"]')
  await tabTo(page, entry, 'an entry of the Field guide')
  await page.keyboard.press('Enter')
  await expect.poll(() => screenNow(page)).toBe('arrival')
  expect((await state(page)).card).toBe('feature:tier2')
  await page.keyboard.press('Escape')
  await expect.poll(() => screenNow(page)).toBe('guide')
  await expectFocused(entry, 'the focus is back on the entry')
  await page.keyboard.press('Escape')
  await expect.poll(() => screenNow(page)).toBe('paused')
  await expectFocused(guideButton, 'the focus is back on Field guide')

  // Settings: the arrow keys move the slider and choose motion and speed
  const settingsButton = sheet.getByRole('button', { name: 'Settings' })
  await tabTo(page, settingsButton, 'Settings')
  await page.keyboard.press('Enter')
  await expect.poll(() => screenNow(page)).toBe('settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const start = (await saved(page)).settings
  expect(start).toEqual(defaultSave().settings)

  const slider = settings.getByRole('slider')
  await tabTo(page, slider, 'the volume slider')
  const volume = Number(await slider.inputValue())
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(volume)
  await expect.poll(async () => (await saved(page)).settings.soundVolume).toBeLessThan(start.soundVolume)

  // a radio group is one stop in the tab order: the checked choice
  const motion = settings.getByRole('radio', { checked: true, name: /^System/ })
  await tabTo(page, motion, 'the motion choice')
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await saved(page)).settings.motion).not.toBe(start.motion)
  await expect(settings.getByRole('radio', { name: /^System/ })).not.toBeChecked()

  const speed = settings.getByRole('radio', { checked: true, name: new RegExp(`^${start.speed}`) })
  await tabTo(page, speed, 'the starting speed')
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await saved(page)).settings.speed).not.toBe(start.speed)

  await page.keyboard.press('Escape')
  await expect.poll(() => screenNow(page)).toBe('paused')
  await expectFocused(settingsButton, 'the focus is back on Settings')

  // Reset progress: Enter arms it, a second Enter clears the save
  await page.keyboard.press('Enter')
  await expect.poll(() => screenNow(page)).toBe('settings')
  const reset = settings.getByRole('button', { name: /Reset progress|Press again to erase everything/ })
  await tabTo(page, reset, 'Reset progress')
  await page.keyboard.press('Enter')
  await expect(reset).toHaveText(/Press again to erase everything/)
  expect((await saved(page)).seen).toEqual(['feature:tier2', 'feature:tier3'])
  await page.keyboard.press('Enter')
  await expect.poll(() => screenNow(page)).toBe('menu')
  expect(await saved(page)).toEqual(defaultSave())

  // the level select: Tab reaches every open level card; a locked one is aria-disabled and says why
  const cards = page.locator('[data-level]')
  const open = await page
    .locator('[data-level]:not([aria-disabled="true"])')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.level!))
  expect(open.length).toBeGreaterThan(0)
  const reached = new Set<string>()
  for (let i = 0; i < 60 && open.some((id) => !reached.has(id)); i++) {
    await page.keyboard.press('Tab')
    const id = await page.evaluate(
      () => (document.activeElement as HTMLElement | null)?.dataset.level ?? null,
    )
    if (id !== null) reached.add(id)
  }
  expect([...reached].filter((id) => open.includes(id)).sort()).toEqual(open.slice().sort())
  const locked = cards.and(page.locator('[aria-disabled="true"]'))
  expect(await locked.count()).toBeGreaterThan(0)
  for (const card of await locked.all()) {
    await expect(card).toHaveAccessibleName(/Locked\. (?!Locked\.)\S/)
  }
})
