import { DEFS } from '../src/data/defs.ts'
import { LEVELS } from '../src/data/levels.ts'
import { defaultSave } from '../src/game/save.ts'
import { FIRST_FURROW_TUTORIAL as STEPS } from '../src/game/tutorial.ts'
import { checkPlace, createWorld } from '../src/sim/index.ts'
import { boot, expect, press, pressCell, state, test } from './helpers.ts'

/**
 * The spine of the game, end to end, on the desktop (mouse) and mobile (touch) projects: boot, start the
 * first level from the menu, plant with real input, call a wave. Everything is read through the test
 * hook, window.__game; the field is pressed at the coordinates the hook gives for a cell. CAMPAIGN spec:
 * the shipping game, every number derived from src/data (only First Furrow's cells are literal, its
 * terrain is frozen). Winning it is in soak.spec.ts; the rules one by one, on fixtures, in the others;
 * helpers.ts fails any test that logs an error.
 */

const FIRST = LEVELS[0]!
const SECOND = LEVELS[1]!
const THIRD = LEVELS[2]!
const BRAMBLET_COST = DEFS.plants.bramblet.tiers[0]!.cost
const LANCEGRASS_COST = DEFS.plants.lancegrass.tiers[0]!.cost

test('the menu appears, with the first two levels open and no errors', async ({ page }) => {
  await boot(page)
  await expect(page.locator('.mb-title')).toBeVisible()
  await expect(page.locator('.mb-level')).toHaveCount(LEVELS.length)
  // two levels of an area are open at once: the third waits for a win of one of them
  for (const open of [FIRST, SECOND]) {
    await expect(page.locator(`[data-level="${open.id}"]`)).toBeVisible()
    await expect(page.locator(`[data-level="${open.id}"]`)).not.toHaveAttribute('aria-disabled', 'true')
  }
  await expect(page.locator(`[data-level="${THIRD.id}"]`)).toHaveAttribute('aria-disabled', 'true')
  const s = await state(page)
  expect(s.screen).toBe('menu')
  expect(s.level).toBeNull()
  expect(await page.evaluate(() => window.__game.save())).toEqual(defaultSave())
})

test('level 1: the tutorial shows, a Bramblet is planted with real input, a called wave brings insects', async ({
  page,
  hasTouch,
}) => {
  await boot(page)

  // the routes to expect, from the sim: the bare bed, and with a wall on the hinted cell
  const bare = createWorld(FIRST, 1, DEFS)
  const routeBefore = bare.routes[0]!.length - 1
  const routeAfter = checkPlace(bare, 'bramblet', 4, 4).routes![0]!.length - 1
  expect(routeAfter).toBeGreaterThan(routeBefore)

  // start from the menu, as a player does
  await press(page, `[data-level="${FIRST.id}"]`, hasTouch)
  await expect(page.locator('.mb-top')).toBeVisible()
  await expect(page.locator('.mb-tray')).toBeVisible()
  await expect(page.locator('.mb-call')).toHaveAttribute('data-kind', 'call')
  await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[0]!.caption)
  let s = await state(page)
  expect(s).toMatchObject({
    screen: 'playing',
    level: FIRST.id,
    practice: false,
    phase: 'calm',
    dew: FIRST.startDew,
    bites: FIRST.appleBites,
    wave: 0,
    plants: [],
    routes: [routeBefore],
    armed: null,
    caption: STEPS[0]!.caption,
    hints: [{ x: 4, y: 4 }],
  })

  // arm the Bramblet from the tray, then press the hinted cell
  await press(page, '[data-plant="bramblet"]', hasTouch)
  await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
  await expect(page.locator('[data-plant="bramblet"]')).toHaveAttribute('aria-pressed', 'true')
  await pressCell(page, 4, 4, hasTouch)
  await expect
    .poll(async () => (await state(page)).plants)
    .toEqual([{ id: 0, kind: 'bramblet', tier: 1, x: 4, y: 4, rooting: 0, spentNow: BRAMBLET_COST }])
  s = await state(page)
  expect(s.routes).toEqual([routeAfter])
  expect(s.dew).toBe(FIRST.startDew - BRAMBLET_COST)
  // exactly one plant from one press, and the Bramblet stays in hand for the next
  expect(s.armed).toBe('bramblet')
  await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[1]!.caption)
  expect((await state(page)).hints).toEqual([{ x: 3, y: 5 }])

  // the Lancegrass on its hinted cell, and the caption asks for the call
  await press(page, '[data-plant="lancegrass"]', hasTouch)
  await pressCell(page, 3, 5, hasTouch)
  await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[2]!.caption)
  s = await state(page)
  expect(s.dew).toBe(FIRST.startDew - BRAMBLET_COST - LANCEGRASS_COST)
  await expect(page.locator('.mb-call')).toHaveClass(/is-pointed/)

  // calling the wave brings the insects out
  await press(page, '.mb-call', hasTouch)
  await expect.poll(async () => (await state(page)).phase).toBe('wave')
  await expect.poll(async () => (await state(page)).insects).toBeGreaterThan(0)
  await expect(page.locator('.mb-call')).toHaveAttribute('data-kind', 'fighting')
  s = await state(page)
  expect(s.plants).toHaveLength(2)
  expect(s.screen).toBe('playing')
  expect(s.caption).toBeNull()
})
