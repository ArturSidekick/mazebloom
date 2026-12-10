import type { Page } from '@playwright/test'
import type { GameState } from '../src/game/hook.ts'
import type { Command } from '../src/sim/types.ts'
import { DARE_PLANTS } from './fixtures.ts'
import { boot, bootPractice, expect, practice, putSave, saved, send, state, test } from './helpers.ts'

/**
 * Stars and goals on a practice level. MECHANIC spec: the fixture DARE_PLANTS (Lone Ants with a Dare of
 * at most two plants) on TEST_DEFS. A practice level shows the goals only when the save has seen the
 * `stars` card, which putSave stands in with no level id; its result sheet shows the stars of the run
 * and records nothing.
 */

const STARS_SEEN = { seen: ['feature:stars'] }

/** A Lancegrass on the trail's one gap kills every lone ant; a Bramblet in a corner is a plant more. */
const LANCE: Command = { type: 'place', plant: 'lancegrass', x: 3, y: 4 }
const WALL: Command = { type: 'place', plant: 'bramblet', x: 7, y: 7 }
const ANOTHER_WALL: Command = { type: 'place', plant: 'bramblet', x: 7, y: 1 }

/**
 * Fights out the wave that is running, if one is, then calls every wave left and fights each out, inside
 * one task; then waits for the result sheet.
 */
async function playOut(page: Page): Promise<GameState> {
  await page.evaluate(() => {
    const game = window.__game
    for (let calls = 0; calls < 64; calls++) {
      while (game.state().phase === 'wave') game.advance(30)
      if (game.state().phase !== 'calm') return
      game.command({ type: 'call' })
      game.advance(1)
    }
    throw new Error('the level never ended')
  })
  await expect.poll(async () => (await state(page)).screen).toBe('result')
  return state(page)
}

const dareLook = (page: Page): Promise<string | null> =>
  page.locator('.mb-goal--dare .mb-star').getAttribute('data-look')

test('The goals appear only after the stars card: none on a fresh save, both once it has been seen', async ({
  page,
}) => {
  await bootPractice(page, DARE_PLANTS)
  await expect(page.locator('.mb-goals')).toBeHidden()
  await expect(page.locator('.mb-goal--crisp')).toBeHidden()
  await expect(page.locator('.mb-goal--dare')).toBeHidden()

  await putSave(page, STARS_SEEN)
  await practice(page, DARE_PLANTS)
  await expect(page.locator('.mb-goals')).toBeVisible()
  await expect(page.locator('.mb-goal--crisp')).toBeVisible()
  await expect(page.locator('.mb-goal--dare')).toBeVisible()
  // both open at the start: stencils, not yet earned and not lost
  await expect(page.locator('.mb-goal--crisp .mb-star')).toHaveAttribute('data-look', 'empty')
  expect(await dareLook(page)).toBe('empty')
})

test('Stars on the result sheet: a win with two plants fills all three; a third plant cracks the Dare from the call on; nothing is recorded', async ({
  page,
}) => {
  await boot(page)
  await putSave(page, STARS_SEEN)
  const before = await saved(page)
  const result = page.locator('.mb-result')

  // two plants: Win, Crisp and the Dare
  await practice(page, DARE_PLANTS)
  await send(page, LANCE, WALL)
  let end = await playOut(page)
  expect(end.phase).toBe('won')
  expect(end.result).toMatchObject({ won: true, stars: { win: true, crisp: true, dare: true } })
  await expect(page.locator('.mb-result[data-outcome="won"] .mb-sheet')).toBeVisible()
  await expect(result.locator('[aria-label*=": earned, new"]')).toHaveCount(3)
  await expect(result.locator('[aria-label*=": not earned"]')).toHaveCount(0)
  expect(await saved(page)).toEqual(before)

  // three plants: the Dare's counter is over its limit in calm, and its star cracks at the call
  await practice(page, DARE_PLANTS)
  await send(page, LANCE, WALL, ANOTHER_WALL)
  await expect(page.locator('.mb-goal--dare')).toHaveClass(/is-over/)
  expect(await dareLook(page)).not.toBe('cracked')
  await send(page, { type: 'call' })
  await expect.poll(() => dareLook(page)).toBe('cracked')
  expect((await state(page)).dare).toMatchObject({ state: 'broken' })
  end = await playOut(page)
  expect(end.result).toMatchObject({ won: true, stars: { win: true, crisp: true, dare: false } })
  await expect(result.locator('[aria-label*=": earned, new"]')).toHaveCount(2)
  await expect(result.locator('[aria-label*=": not earned"]')).toHaveCount(1)
  expect(await saved(page)).toEqual(before)
})
