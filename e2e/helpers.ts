import { expect, test as base, type CDPSession, type Locator, type Page } from '@playwright/test'
import type { GameState, StartOptions } from '../src/game/hook.ts'
import type { SaveData } from '../src/game/save.ts'
import type { Command, LevelDef } from '../src/sim/types.ts'
import { TEST_DEFS } from './fixtures.ts'

/**
 * Shared by the game specs. The `test` exported here fails any test whose page logged a console error
 * or a console warning, or threw, so "no errors and no warnings anywhere" is checked by the whole suite
 * and not by one test. A warning the game logs is fixed, not filtered here.
 *
 * Everything is read through the test hook (window.__game) and done with real input: a mouse on the
 * desktop project, a finger on the mobile one. Finger drags go through the DevTools protocol, because
 * Playwright's touchscreen can only tap.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`)
        if (m.type() === 'warning') errors.push(`console.warn: ${m.text()}`)
      })
      await use(errors)
      expect(errors, 'console errors, console warnings and page errors during the test').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export interface Point {
  x: number
  y: number
}

export async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
}

export function state(page: Page): Promise<GameState> {
  return page.evaluate(() => window.__game.state())
}

/**
 * Starts a level through the hook: seed 1, no tutorial and no arrival cards unless asked, so runs
 * repeat exactly and an attempt shows no level card and no `stars` card (Replay and Restart keep that
 * choice). `level` is a campaign id (the shipping level) or a whole LevelDef (practice). CAMPAIGN specs
 * only: mechanic specs use practice(), which never plays on the shipping numbers.
 */
export async function start(page: Page, level: string | LevelDef, options: StartOptions = {}): Promise<void> {
  const ok = await page.evaluate(([from, opts]) => window.__game.startLevel(from, opts), [
    level,
    { seed: 1, tutorial: false, cards: false, ...options },
  ] as const)
  expect(ok, `level ${typeof level === 'string' ? level : level.id} exists`).toBe(true)
}

/** Boots the page and starts a level in one go (campaign specs). */
export async function bootLevel(
  page: Page,
  level: string | LevelDef,
  options: StartOptions = {},
): Promise<void> {
  await boot(page)
  await start(page, level, options)
}

/**
 * Starts a fixture level as practice, on the frozen TEST_DEFS unless other defs are given: the way every
 * MECHANIC spec starts a level, so the numbers it pins are the fixture's and no retune can move them.
 */
export async function practice(page: Page, level: LevelDef, options: StartOptions = {}): Promise<void> {
  await start(page, level, { defs: TEST_DEFS, ...options })
  expect((await state(page)).practice, 'a practice level').toBe(true)
}

/** Boots the page and starts a fixture level as practice in one go. */
export async function bootPractice(page: Page, level: LevelDef, options: StartOptions = {}): Promise<void> {
  await boot(page)
  await practice(page, level, options)
}

/** Queues commands and runs one tick for each, all inside one task, so no frame slips in between. */
export function send(page: Page, ...commands: Command[]): Promise<GameState> {
  return page.evaluate((list) => {
    for (const command of list) {
      window.__game.command(command)
      window.__game.advance(1)
    }
    return window.__game.state()
  }, commands)
}

export function advance(page: Page, ticks: number): Promise<GameState> {
  return page.evaluate((n) => {
    window.__game.advance(n)
    return window.__game.state()
  }, ticks)
}

export async function cellPoint(page: Page, x: number, y: number): Promise<Point> {
  const point = await page.evaluate(([cx, cy]) => window.__game.cellPoint(cx!, cy!), [x, y])
  if (!point) throw new Error('no field on screen')
  return point
}

export async function centreOf(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).boundingBox()
  if (!box) throw new Error(`${selector} is not on screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Presses a HUD control the way the device does: a tap on a touch screen, a click with a mouse. */
export async function press(page: Page, selector: string, touch: boolean): Promise<void> {
  if (touch) await page.locator(selector).tap()
  else await page.locator(selector).click()
}

export async function pressAt(page: Page, point: Point, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
}

/** Presses the middle of cell (x, y) on the field with real input. */
export async function pressCell(page: Page, x: number, y: number, touch: boolean): Promise<void> {
  await pressAt(page, await cellPoint(page, x, y), touch)
}

/** One pointer held down and moved about: a mouse button, or a finger through the DevTools protocol. */
export interface Pointer {
  down(point: Point): Promise<void>
  /** Travels to `point` in a few steps, as a hand would. */
  move(point: Point): Promise<void>
  up(): Promise<void>
}

const STEPS = 6

export async function pointer(page: Page, touch: boolean): Promise<Pointer> {
  let at: Point = { x: 0, y: 0 }
  if (!touch) {
    return {
      async down(point) {
        at = point
        await page.mouse.move(point.x, point.y)
        await page.mouse.down()
      },
      async move(point) {
        at = point
        await page.mouse.move(point.x, point.y, { steps: STEPS })
      },
      async up() {
        await page.mouse.up()
      },
    }
  }
  const cdp: CDPSession = await page.context().newCDPSession(page)
  const touchAt = (type: 'touchStart' | 'touchMove', point: Point) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x: Math.round(point.x), y: Math.round(point.y), id: 1 }],
    })
  return {
    async down(point) {
      at = point
      await touchAt('touchStart', point)
    },
    async move(point) {
      for (let i = 1; i <= STEPS; i++) {
        await touchAt('touchMove', {
          x: at.x + ((point.x - at.x) * i) / STEPS,
          y: at.y + ((point.y - at.y) * i) / STEPS,
        })
      }
      at = point
    },
    async up() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
  }
}

/** Presses on `from`, travels to `to` and lets go there. */
export async function drag(page: Page, from: Point, to: Point, touch: boolean): Promise<void> {
  const hand = await pointer(page, touch)
  await hand.down(from)
  await hand.move(to)
  await hand.up()
}

/** Waits until the toast reads `text`. */
export async function expectToast(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await state(page)).toast).toBe(text)
  await expect(page.locator('.mb-toast__text')).toHaveText(text)
}

/** The plants standing, as 'kind@x,y', in id order. */
export function plantList(s: GameState): string[] {
  return s.plants.map((p) => `${p.kind}@${p.x},${p.y}`)
}

/** A copy of the saved progress. */
export function saved(page: Page): Promise<SaveData> {
  return page.evaluate(() => window.__game.save())
}

/**
 * Stands in a save (read as stored text is read) and returns to the menu. A mechanic spec writes no
 * campaign level id into it: `{ seen: ['feature:stars'] }`, settings, things it has met.
 */
export async function putSave(page: Page, raw: unknown): Promise<void> {
  await page.evaluate((value) => window.__game.putSave(value), raw)
  await expect.poll(async () => (await state(page)).screen).not.toBe('playing')
}

/**
 * The one button of the arrival card on screen: "Next" while more cards of the stop follow, "Got it"
 * on the last, "Back" on a card the player asked for. The last match, because a card lies over what
 * opened it.
 */
export function cardButton(page: Page): Locator {
  return page.getByRole('button', { name: /^(Next|Got it|Back)$/ }).last()
}

/** Presses through whatever arrival cards are up, one real press each, until none is. */
export async function closeCards(page: Page): Promise<void> {
  for (let i = 0; i < 32; i++) {
    const before = await state(page)
    if (before.screen !== 'arrival') return
    await cardButton(page).click()
    await expect
      .poll(async () => {
        const now = await state(page)
        return now.screen !== 'arrival' || now.card !== before.card
      }, 'the card on screen was closed')
      .toBe(true)
  }
  throw new Error('arrival cards kept coming')
}

/**
 * Closes the selection as the device does: the floating panel's close button, or, on the docked sheet
 * (which has none), a second press on the selected plant.
 */
export async function closeSelection(page: Page, touch: boolean): Promise<void> {
  const close = page.locator('.mb-sel__close')
  if (await close.isVisible()) {
    await press(page, '.mb-sel__close', touch)
  } else {
    const s = await state(page)
    const plant = s.plants.find((p) => p.id === s.selected)
    if (!plant) throw new Error('nothing is selected')
    await pressCell(page, plant.x, plant.y, touch)
  }
  await expect.poll(async () => (await state(page)).selected).toBeNull()
}
