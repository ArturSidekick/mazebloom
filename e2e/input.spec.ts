import { FIRST, TWIN } from './fixtures.ts'
import {
  advance,
  bootPractice,
  cellPoint,
  centreOf,
  drag,
  expect,
  expectToast,
  plantList,
  pointer,
  press,
  pressAt,
  pressCell,
  send,
  state,
  test,
} from './helpers.ts'

/**
 * Placing, the maze rule, roots hold, the economy and the bonuses, with real input: a mouse on the
 * desktop project, a finger on the mobile one. MECHANIC spec: the levels are fixtures started as
 * practice (fixtures.ts), so every number below is a fixture's and no retune moves it.
 */

const BRAMBLET = '[data-plant="bramblet"]'
const LANCEGRASS = '[data-plant="lancegrass"]'
const SPRAY = '[data-bonus="spray"]'
const FIRE = '[data-bonus="fire"]'

test.describe('placing', () => {
  test('arm from the tray, then press cells: one plant per press, and the item stays in hand', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    await press(page, BRAMBLET, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
    await expect(page.locator(BRAMBLET)).toHaveAttribute('aria-pressed', 'true')
    expect((await state(page)).plants).toEqual([])

    const cells = [
      [4, 4],
      [2, 2],
      [6, 7],
    ] as const
    for (const [i, [x, y]] of cells.entries()) {
      await pressCell(page, x, y, hasTouch)
      await expect.poll(async () => (await state(page)).plants.length).toBe(i + 1)
      const s = await state(page)
      expect(s.plants[i]).toMatchObject({ kind: 'bramblet', x, y })
      expect(s.dew).toBe(110 - 10 * (i + 1))
      expect(s.armed).toBe('bramblet')
    }
    // a second press on a planted cell plants nothing more
    await pressCell(page, 4, 4, hasTouch)
    await expectToast(page, 'Already planted')
    expect((await state(page)).plants).toHaveLength(3)
  })

  test('a drag from the tray plants on release, not on press', async ({ page, hasTouch }) => {
    await bootPractice(page, FIRST)
    const hand = await pointer(page, hasTouch)
    const tray = await centreOf(page, BRAMBLET)

    await hand.down(tray)
    await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
    expect((await state(page)).plants).toEqual([])

    // over the field the ghost follows the pointer and still nothing is planted
    await hand.move(await cellPoint(page, 4, 4))
    await expect.poll(async () => (await state(page)).ghost).toMatchObject({ x: 4, y: 4, ok: true })
    await hand.move(await cellPoint(page, 4, 3))
    await expect
      .poll(async () => (await state(page)).ghost)
      .toMatchObject({ x: 4, y: 3, ok: false, reason: 'terrain' })
    await hand.move(await cellPoint(page, 4, 4))
    await expect.poll(async () => (await state(page)).ghost).toMatchObject({ x: 4, y: 4, ok: true })
    expect((await state(page)).plants).toEqual([])

    await hand.up()
    await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@4,4'])
    let s = await state(page)
    expect(s.dew).toBe(100)
    expect(s.armed).toBe('bramblet')

    // a second drag starts on the item already in hand and still plants exactly one
    await drag(page, tray, await cellPoint(page, 4, 1), hasTouch)
    await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@4,4', 'bramblet@4,1'])
    s = await state(page)
    expect(s.dew).toBe(90)
    expect(s.armed).toBe('bramblet')
    expect(s.routes).toEqual([16])
  })

  test('a release over the HUD or off the bed cancels and keeps the item in hand', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    const hand = await pointer(page, hasTouch)
    const tray = await centreOf(page, LANCEGRASS)
    const bar = await centreOf(page, '.mb-top__name')

    // out of the tray, across the field, and let go on the top bar
    await hand.down(tray)
    await hand.move(await cellPoint(page, 3, 5))
    await expect.poll(async () => (await state(page)).ghost).toMatchObject({ x: 3, y: 5 })
    await hand.move(bar)
    await hand.up()
    await expect.poll(async () => (await state(page)).ghost).toBeNull()
    let s = await state(page)
    expect(s.plants).toEqual([])
    expect(s.armed).toBe('lancegrass')
    expect(s.dew).toBe(110)

    // a press that starts on the field and ends on the tray plants nothing either
    await hand.down(await cellPoint(page, 3, 5))
    await hand.move(await centreOf(page, '.mb-call'))
    await hand.up()
    s = await state(page)
    expect(s.plants).toEqual([])
    expect(s.armed).toBe('lancegrass')
    // and the Call button under the release was not pressed by it
    expect(s.phase).toBe('calm')

    // let go on the lawn beside the bed: no cell there
    const corner = await cellPoint(page, 0, 0)
    const next = await cellPoint(page, 1, 1)
    const cell = Math.abs(next.x - corner.x)
    await hand.down(await cellPoint(page, 3, 5))
    await hand.move({ x: corner.x - cell * 1.2, y: corner.y })
    await hand.up()
    s = await state(page)
    expect(s.plants).toEqual([])
    expect(s.armed).toBe('lancegrass')

    // the item is still usable after all that
    await pressCell(page, 3, 5, hasTouch)
    await expect.poll(async () => plantList(await state(page))).toEqual(['lancegrass@3,5'])
  })

  test('pressing the item in hand again puts it down', async ({ page, hasTouch }) => {
    await bootPractice(page, FIRST)
    await press(page, BRAMBLET, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
    await press(page, BRAMBLET, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBeNull()
    await expect(page.locator(BRAMBLET)).toHaveAttribute('aria-pressed', 'false')
    // with nothing in hand a press on the field plants nothing
    await pressCell(page, 4, 4, hasTouch)
    await page.evaluate(() => window.__game.advance(2))
    expect((await state(page)).plants).toEqual([])

    // picking another item swaps, it does not stack
    await press(page, BRAMBLET, hasTouch)
    await press(page, LANCEGRASS, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBe('lancegrass')
    await expect(page.locator(BRAMBLET)).toHaveAttribute('aria-pressed', 'false')
  })

  test('Escape and a right click put the item down (mouse)', async ({ page, hasTouch }) => {
    test.skip(hasTouch, 'keyboard and right click are desktop input')
    await bootPractice(page, FIRST)
    await page.locator(BRAMBLET).click()
    await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).armed).toBeNull()

    await page.locator(BRAMBLET).click()
    await expect.poll(async () => (await state(page)).armed).toBe('bramblet')
    const point = await cellPoint(page, 4, 4)
    await page.mouse.click(point.x, point.y, { button: 'right' })
    await expect.poll(async () => (await state(page)).armed).toBeNull()
    expect((await state(page)).plants).toEqual([])
    // the browser's own menu stays away from the field
    const prevented = await page.evaluate(
      ([x, y]) => {
        const event = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
        })
        document.querySelector('#field')!.dispatchEvent(event)
        return event.defaultPrevented
      },
      [point.x, point.y],
    )
    expect(prevented).toBe(true)

    // Escape also closes the selection panel
    await send(page, { type: 'place', plant: 'bramblet', x: 4, y: 4 })
    await page.mouse.click(point.x, point.y)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).selected).toBeNull()
  })

  test('the ghost follows a hovering mouse and shows the verdict (mouse)', async ({ page, hasTouch }) => {
    test.skip(hasTouch, 'a finger does not hover')
    await bootPractice(page, FIRST)
    await page.locator(BRAMBLET).click()
    for (const [x, y, ok, reason] of [
      [4, 4, true, null],
      [4, 3, false, 'terrain'],
      [0, 4, false, 'terrain'],
      [8, 8, true, null],
    ] as const) {
      const point = await cellPoint(page, x, y)
      await page.mouse.move(point.x, point.y)
      await expect.poll(async () => (await state(page)).ghost).toEqual({ x, y, ok, reason, grow: false })
    }
    // over the tray there is no ghost
    const tray = await centreOf(page, '.mb-call')
    await page.mouse.move(tray.x, tray.y)
    await expect.poll(async () => (await state(page)).ghost).toBeNull()
  })
})

test.describe('the maze rule', () => {
  test('two plugs bend the trail, the third is refused with a toast', async ({ page, hasTouch }) => {
    await bootPractice(page, FIRST)
    expect((await state(page)).routes).toEqual([8])
    await press(page, BRAMBLET, hasTouch)

    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).routes).toEqual([14])
    await pressCell(page, 4, 1, hasTouch)
    await expect.poll(async () => (await state(page)).routes).toEqual([16])

    await pressCell(page, 4, 8, hasTouch)
    await expectToast(page, 'Bugs need a way through')
    await expect(page.locator('.mb-toast')).toHaveAttribute('data-tone', 'warn')
    const s = await state(page)
    expect(plantList(s)).toEqual(['bramblet@4,4', 'bramblet@4,1'])
    expect(s.routes).toEqual([16])
    expect(s.dew).toBe(90)
    expect(s.armed).toBe('bramblet')
  })
})

test.describe('roots hold', () => {
  test('mid-wave: no selling, no longer way round, but a plant off the route takes root', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    // one wall on the trail, then the wave: the ants now go round through the gap at (4, 1)
    await send(page, { type: 'place', plant: 'bramblet', x: 4, y: 4 }, { type: 'call' })
    let s = await advance(page, 30)
    expect(s.phase).toBe('wave')
    expect(s.insects).toBeGreaterThan(0)
    expect(s.routes).toEqual([14])

    // selling: the panel's button is off and says why, and the sim refuses the command with a toast
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    await expect(page.locator('.mb-sell')).toBeDisabled()
    await expect(page.locator('.mb-sel__note')).toHaveText('Roots hold while bugs are about')
    await page.evaluate(() => window.__game.command({ type: 'sell', x: 4, y: 4 }))
    await expectToast(page, 'Roots hold while bugs are about')
    expect(plantList(await state(page))).toEqual(['bramblet@4,4'])
    await press(page, '.mb-sel__close', hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBeNull()

    // a wall in the gap would send the walking ants the long way round: refused
    await press(page, BRAMBLET, hasTouch)
    await pressCell(page, 4, 1, hasTouch)
    await expectToast(page, 'No re-routing mid-wave')
    s = await state(page)
    expect(plantList(s)).toEqual(['bramblet@4,4'])
    expect(s.routes).toEqual([14])

    // off the route it is planted, and it roots before it works
    await pressCell(page, 7, 7, hasTouch)
    await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@4,4', 'bramblet@7,7'])
    s = await state(page)
    expect(s.phase).toBe('wave')
    expect(s.plants[0]!.rooting).toBe(0)
    expect(s.plants[1]!.rooting).toBeGreaterThan(0)
    expect(s.routes).toEqual([14])
    // two seconds later it has taken root
    s = await advance(page, 125)
    expect(s.plants[1]!.rooting).toBe(0)
  })
})

test.describe('economy', () => {
  test('dew drops by the cost; selling refunds all in the same calm, three quarters after a wave', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    await press(page, BRAMBLET, hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).dew).toBe(100)
    await press(page, LANCEGRASS, hasTouch)
    await pressCell(page, 3, 5, hasTouch)
    await expect.poll(async () => (await state(page)).dew).toBe(40)
    await expect(page.locator('.mb-stat--dew')).toHaveAttribute('aria-label', 'Dew: 40')

    // put the Lancegrass down, tap the planted one, sell it: all 60 come back
    await press(page, LANCEGRASS, hasTouch)
    await pressCell(page, 3, 5, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(1)
    await expect(page.locator('.mb-sel__name')).toHaveText('Lancegrass')
    await expect(page.locator('.mb-sel__note')).toHaveText('Full refund until you call the wave')
    await expect(page.locator('.mb-sell')).toHaveAttribute('aria-label', 'Sell for 60 dew')
    await press(page, '.mb-sell', hasTouch)
    await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@4,4'])
    let s = await state(page)
    expect(s.dew).toBe(100)
    expect(s.selected).toBeNull()
    await expect(page.locator('.mb-sel')).toBeHidden()

    // Grow on the wall costs the difference (60 - 10) and keeps the plant's cell and id
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    await expect(page.locator('.mb-sel__name')).toHaveText('Bramblet')
    await expect(page.locator('.mb-grow[data-grow="lancegrass"]')).toHaveAttribute(
      'aria-label',
      'Grow into Lancegrass for 50 dew',
    )
    await press(page, '.mb-grow[data-grow="lancegrass"]', hasTouch)
    await expect
      .poll(async () => (await state(page)).plants)
      .toEqual([{ id: 0, kind: 'lancegrass', x: 4, y: 4, rooting: 0 }])
    s = await state(page)
    expect(s.dew).toBe(50)
    expect(s.routes).toEqual([14])
    expect(s.selected).toBeNull()

    // fight wave 1, then sell in the next calm: 75 % of the 60 spent, rounded down
    const after = await page.evaluate(() => {
      const game = window.__game
      game.command({ type: 'call' })
      game.advance(1)
      while (game.state().phase === 'wave') game.advance(20)
      return game.state()
    })
    expect(after.phase).toBe('calm')
    expect(after.wave).toBe(1)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    await expect(page.locator('.mb-sell')).toHaveAttribute('aria-label', 'Sell for 45 dew')
    await expect(page.locator('.mb-sel__note')).toBeHidden()
    await press(page, '.mb-sell', hasTouch)
    await expect.poll(async () => (await state(page)).plants).toEqual([])
    expect((await state(page)).dew).toBe(after.dew + 45)
  })

  test('an attacker dropped on a Bramblet grows it; too little dew is refused', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    await send(
      page,
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'bramblet', x: 4, y: 1 },
    )
    await press(page, LANCEGRASS, hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => plantList(await state(page))).toEqual(['lancegrass@4,4', 'bramblet@4,1'])
    expect((await state(page)).dew).toBe(40)
    // 40 dew left: neither a second grow (50) nor a new Lancegrass (60) can be paid
    await pressCell(page, 4, 1, hasTouch)
    await expectToast(page, 'Not enough dew')
    await pressCell(page, 6, 6, hasTouch)
    await expectToast(page, 'Not enough dew')
    const s = await state(page)
    expect(plantList(s)).toEqual(['lancegrass@4,4', 'bramblet@4,1'])
    expect(s.dew).toBe(40)
  })
})

test.describe('bonuses', () => {
  test('the spray is refused in calm, used on the trail in a wave, and then cools down', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, FIRST)
    const tray = await centreOf(page, SPRAY)
    const trail = await cellPoint(page, 1, 4)

    // in calm: it can be picked up and looked at, but the drop is refused and nothing is spent
    await press(page, SPRAY, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBe('spray')
    await pressAt(page, trail, hasTouch)
    await expectToast(page, 'Save it for the bugs')
    let s = await state(page)
    expect(s.charges).toEqual({ spray: 2 })
    expect(s.armed).toBe('spray')
    await press(page, SPRAY, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBeNull()

    // in a wave: dragged from the tray onto the trail it is used at once
    await send(page, { type: 'call' })
    await advance(page, 60)
    await drag(page, tray, trail, hasTouch)
    await expect.poll(async () => (await state(page)).charges).toEqual({ spray: 1 })
    s = await state(page)
    expect(s.phase).toBe('wave')
    // one drop per pick-up
    expect(s.armed).toBeNull()
    await expect(page.locator(SPRAY)).toHaveAttribute('aria-label', /1 of 2/)

    // a second drop straight after is refused: the bonuses share a two second cooldown
    await press(page, SPRAY, hasTouch)
    await pressAt(page, trail, hasTouch)
    await expectToast(page, 'Still cooling down')
    s = await state(page)
    expect(s.charges).toEqual({ spray: 1 })
    expect(s.armed).toBe('spray')
  })

  test('the cooldown lasts two seconds of game time', async ({ page }) => {
    await bootPractice(page, FIRST)
    const seen = await page.evaluate(() => {
      const game = window.__game
      // paused, so only advance() moves time
      game.setPaused(true)
      const drop = (): number => {
        game.command({ type: 'bonus', bonus: 'spray', x: 1, y: 4 })
        game.advance(1)
        return game.state().charges.spray ?? -1
      }
      game.command({ type: 'call' })
      game.advance(60)
      const first = drop()
      game.advance(58)
      const afterOneSecond = drop()
      const toast = game.state().toast
      game.advance(64)
      const afterTwoSeconds = drop()
      return { first, afterOneSecond, toast, afterTwoSeconds, phase: game.state().phase }
    })
    expect(seen).toEqual({
      first: 1,
      afterOneSecond: 1,
      toast: 'Still cooling down',
      afterTwoSeconds: 0,
      phase: 'wave',
    })
    // and with none left it cannot even be picked up
    await page.evaluate(() => window.__game.setPaused(false))
    await page.locator(SPRAY).dispatchEvent('click', { detail: 0 })
    await expectToast(page, 'No charges left')
    expect((await state(page)).armed).toBeNull()
  })

  test('fire is dragged onto the trail on Twin Burrows and shares the cooldown with the spray', async ({
    page,
    hasTouch,
  }) => {
    await bootPractice(page, TWIN)
    expect((await state(page)).charges).toEqual({ spray: 2, fire: 1 })
    await send(page, { type: 'call' })
    await advance(page, 90)
    await drag(page, await centreOf(page, FIRE), await cellPoint(page, 2, 1), hasTouch)
    await expect.poll(async () => (await state(page)).charges).toEqual({ spray: 2, fire: 0 })
    expect((await state(page)).armed).toBeNull()

    await press(page, SPRAY, hasTouch)
    await pressCell(page, 2, 1, hasTouch)
    await expectToast(page, 'Still cooling down')
    expect((await state(page)).charges).toEqual({ spray: 2, fire: 0 })

    // an empty bonus cannot be picked up
    await press(page, FIRE, hasTouch)
    await expectToast(page, 'No charges left')
    expect((await state(page)).armed).toBe('spray')
  })
})
