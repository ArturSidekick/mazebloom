import type { Page } from '@playwright/test'
import { FIRST, FOUR_SPECIES, ONE_ANT, ROCKERY, TEST_DEFS } from './fixtures.ts'
import {
  boot,
  bootPractice,
  cellPoint,
  centreOf,
  expect,
  pointer,
  practice,
  press,
  pressAt,
  state,
  test,
} from './helpers.ts'

/**
 * The bars around the field in the game: the description strip above the tray, the tray's cards and
 * the Call slab. The layout budget (ui/types.ts) says no bar grows with what it shows; the HUD's own
 * review page holds it to that in every state and font (hud.spec.ts), and these tests hold the game
 * to it. MECHANIC spec: fixture levels on TEST_DEFS, started as practice.
 */

interface Box {
  x: number
  y: number
  width: number
  height: number
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) throw new Error(`${selector} is not on screen`)
  return box
}

/** Where the field is: the stage's rectangle and the point of its first cell. */
function fieldPlace(page: Page): Promise<string> {
  return page.evaluate(() => {
    const r = document.querySelector('.mb-stage')!.getBoundingClientRect()
    return JSON.stringify([r.left, r.top, r.width, r.height, window.__game.cellPoint(0, 0)])
  })
}

/** Waits for two frames and for every one-shot animation (a pop, a pulse) to end. */
function settle(page: Page): Promise<void> {
  return page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const oneShots = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    await Promise.all(oneShots.map((a) => a.finished.catch(() => null)))
  })
}

test('Description strip: a tray plant in hand shows its name, role and blurb above the tray, gone while its ghost is on the field, and the field stays put', async ({
  page,
  hasTouch,
}) => {
  await bootPractice(page, FIRST)
  await settle(page)
  const def = TEST_DEFS.plants.lancegrass
  const strip = page.locator('.mb-strip')
  const field = await fieldPlace(page)
  await expect(strip).toBeHidden()
  expect((await state(page)).hint).toBeNull()

  // picked up: the pointer is still over the tray, so the strip tells what is in hand
  const hand = await pointer(page, hasTouch)
  const card = await centreOf(page, '[data-plant="lancegrass"]')
  await hand.down(card)
  await expect.poll(async () => (await state(page)).armed).toBe('lancegrass')
  await expect(strip).toBeVisible()
  await expect(strip).toHaveAttribute('data-kind', 'hint')
  await expect(strip.locator('.mb-strip__title')).toHaveText(`${def.name}, ${def.role}`)
  await expect(strip.locator('.mb-strip__text')).toHaveText(def.blurb)
  expect((await state(page)).hint).toBe(`${def.name}, ${def.role}: ${def.blurb}`)
  // above the tray, over the field's bottom edge, and it takes no pointer
  const shown = await boxOf(page, '.mb-strip')
  const tray = await boxOf(page, '.mb-tray')
  const stage = await boxOf(page, '.mb-stage')
  expect(shown.y + shown.height).toBeLessThanOrEqual(tray.y + 0.5)
  expect(shown.y).toBeGreaterThanOrEqual(stage.y - 0.5)
  expect(await strip.evaluate((node) => getComputedStyle(node).pointerEvents)).toBe('none')
  expect(await fieldPlace(page), 'the field moved when the strip came').toBe(field)

  // over the field: the ghost is there, and the strip is gone
  await hand.move(await cellPoint(page, 3, 5))
  await expect.poll(async () => (await state(page)).ghost).toMatchObject({ x: 3, y: 5 })
  await expect(strip).toBeHidden()
  expect((await state(page)).hint).toBeNull()
  expect(await fieldPlace(page), 'the field moved when the strip went').toBe(field)

  // back over the tray, let go: still in hand, and the strip says so again
  await hand.move(card)
  await hand.up()
  await expect.poll(async () => (await state(page)).ghost).toBeNull()
  expect((await state(page)).armed).toBe('lancegrass')
  await expect(strip).toBeVisible()
  expect((await state(page)).plants).toEqual([])
})

test('No tray card holds a second tap target: no info mark, and a press anywhere on a card picks it up', async ({
  page,
  hasTouch,
}) => {
  await bootPractice(page, ROCKERY)
  const cards = page.locator('.mb-tray .mb-card')
  await expect(cards).toHaveCount(ROCKERY.plants.length + ROCKERY.bonuses.length)
  // a card is one button: nothing inside it can be pressed or focused on its own
  await expect(
    cards.locator('button, a, input, select, textarea, [role="button"], [role="link"], [tabindex]'),
  ).toHaveCount(0)
  // the corner where an info mark would sit picks the item up like the middle does
  const items = [
    ...ROCKERY.plants.map((id) => ({ selector: `[data-plant="${id}"]`, id: id as string })),
    ...ROCKERY.bonuses.map((b) => ({ selector: `[data-bonus="${b.id}"]`, id: b.id as string })),
  ]
  for (const item of items) {
    const box = await boxOf(page, item.selector)
    const corner = { x: box.x + box.width - 8, y: box.y + 8 }
    await pressAt(page, corner, hasTouch)
    await expect.poll(async () => (await state(page)).armed, item.id).toBe(item.id)
    await pressAt(page, corner, hasTouch)
    await expect.poll(async () => (await state(page)).armed, item.id).toBeNull()
  }
})

test('The Call slab in the game: four species from each of two burrows keep the slab as tall as one ant does, one line a chip ending in "+N", and the field at least 340 x 300', async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await boot(page)

  await practice(page, ONE_ANT)
  await settle(page)
  const plain = await boxOf(page, '.mb-call')
  await expect(page.locator('.mb-chip:not(.is-out)')).toHaveCount(1)

  await practice(page, FOUR_SPECIES)
  await settle(page)
  const slab = await boxOf(page, '.mb-call')
  expect(slab.height, "the slab's height").toBeCloseTo(plain.height, 0)
  const line = await page.evaluate(() => {
    const out = (node: Element | null): boolean => !node || node.classList.contains('is-out')
    const box = (node: Element) => {
      const r = node.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
    }
    return [...document.querySelectorAll('.mb-chip')]
      .filter((chip) => !out(chip))
      .map((chip) => {
        const more = chip.querySelector('.mb-chip__more')
        const drawn = [...chip.querySelectorAll('.mb-chip__bugs')].filter((bug) => !out(bug))
        return {
          box: box(chip),
          species: chip.querySelectorAll('.mb-chip__bugs').length,
          drawn: drawn.length,
          tops: drawn.map((bug) => box(bug).top),
          more: out(more) ? null : (more!.textContent ?? ''),
        }
      })
  })
  // one chip per burrow; each names its four species, drawn or counted in its own "+N"
  expect(line).toHaveLength(2)
  for (const [i, chip] of line.entries()) {
    const at = `burrow ${i + 1}`
    expect(chip.species, at).toBe(4)
    expect(chip.drawn, at).toBeGreaterThanOrEqual(1)
    expect(chip.more, `${at}: ends in "+N"`).toMatch(/^\+[1-3]$/)
    expect(chip.drawn + Number(chip.more!.slice(1)), `${at}: drawn and counted`).toBe(chip.species)
    // one line, inside the slab
    for (const top of chip.tops) expect(top, `${at}: one line`).toBeCloseTo(chip.tops[0]!, 0)
    expect(chip.box.left, at).toBeGreaterThanOrEqual(slab.x - 0.5)
    expect(chip.box.right, at).toBeLessThanOrEqual(slab.x + slab.width + 0.5)
    expect(chip.box.bottom, at).toBeLessThanOrEqual(slab.y + slab.height + 0.5)
  }
  expect(line[1]!.box.top, 'the two chips on one line').toBeCloseTo(line[0]!.box.top, 0)
  const stage = await boxOf(page, '.mb-stage')
  expect(stage.width, "the field's width").toBeGreaterThanOrEqual(340)
  expect(stage.height, "the field's height").toBeGreaterThanOrEqual(300)

  // what the slab leaves out is on the pause sheet: every group, one row each
  await press(page, '.mb-pause', hasTouch)
  const sheet = page.getByRole('dialog', { name: 'Paused' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('listitem')).toHaveCount(FOUR_SPECIES.waves[0]!.groups.length)
})
