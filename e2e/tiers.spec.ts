import type { Page } from '@playwright/test'
import { PALETTE } from '../src/render/palette.ts'
import type { LevelDef } from '../src/sim/types.ts'
import { CAPPED, TEST_DEFS, TIERS, wave } from './fixtures.ts'
import {
  boot,
  cellPoint,
  closeSelection,
  expect,
  expectToast,
  practice,
  press,
  pressCell,
  putSave,
  send,
  state,
  test,
  type Point,
} from './helpers.ts'

/**
 * Tiers, the padlock and the undo, with real input: a mouse on the desktop project (the floating
 * panel), a finger on the mobile one (the docked sheet). MECHANIC spec: fixture levels on TEST_DEFS,
 * started as practice, so every price below is a fixture's.
 *
 * The Upgrade button shows only once the tiers have arrived in the save ('feature:tier2' and
 * 'feature:tier3' seen, ui/types.ts, SelectionInfo.upgrade), and a practice level reads the save: the
 * tests that look at it stand those two keys in first.
 */

const TIERS_MET = { seen: ['feature:tier2', 'feature:tier3'] }
const LANCE = TEST_DEFS.plants.lancegrass.tiers
const WALL = TEST_DEFS.plants.bramblet.tiers[0]!
const FINAL = 'Final until the wave ends'

/** Tiers with one long wave, so that a wave stands still long enough to be looked at in real time. */
const LONG_WAVE: LevelDef = { ...TIERS, id: 'long-wave', name: 'Long Wave', waves: [wave('30A@2')] }

/** Boots, stands in a save that has met the tiers, and starts `level` as practice. */
async function bootWithTiers(page: Page, level: LevelDef): Promise<void> {
  await boot(page)
  await putSave(page, TIERS_MET)
  await practice(page, level)
}

/** The field's pixels over cell (x, y), read two frames on. */
function cellPixels(page: Page, x: number, y: number): Promise<number[]> {
  return page.evaluate(
    async ([cx, cy]) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const game = window.__game
      const at = game.cellPoint(cx!, cy!)!
      const a = game.cellPoint(0, 0)!
      const b = game.cellPoint(1, 0)!
      const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      const canvas = document.querySelector<HTMLCanvasElement>('#field')!
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const size = Math.round(side * ratio)
      const left = Math.round((at.x - side / 2 - box.left) * ratio)
      const top = Math.round((at.y - side / 2 - box.top) * ratio)
      // Read a copy made for reading: repeated reads of the drawn canvas itself make Chrome warn, and
      // the suite fails on a console warning.
      const copy = document.createElement('canvas')
      copy.width = size
      copy.height = size
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      reader.drawImage(canvas, left, top, size, size, 0, 0, size, size)
      return Array.from(reader.getImageData(0, 0, size, size).data)
    },
    [x, y] as const,
  )
}

/**
 * How many pixels of cell (x, y) wear the pips' sprout green away from the plant's crown, read two
 * frames on. A tier's pips are filled with it at the foot of the cell (render/art/props.ts,
 * drawTierPips); a Lancegrass's crown, the only sprout of its body in calm, is a disc at the centre that
 * this leaves out. The idle sway moves leaves, never sprout, so this count is still where a plain
 * pixel difference is not (on the desktop a settled tier 1 plant differs from itself by about 150
 * pixels two frames apart, and by about 250 a second and a half later).
 */
function pipPixels(page: Page, x: number, y: number): Promise<number> {
  const hex = PALETTE.sprout
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return page.evaluate(
    async ([cx, cy, colour]) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const game = window.__game
      const at = game.cellPoint(cx, cy)!
      const a = game.cellPoint(0, 0)!
      const b = game.cellPoint(1, 0)!
      const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      const canvas = document.querySelector<HTMLCanvasElement>('#field')!
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const size = Math.round(side * ratio)
      const copy = document.createElement('canvas')
      copy.width = size
      copy.height = size
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      const left = Math.round((at.x - side / 2 - box.left) * ratio)
      const top = Math.round((at.y - side / 2 - box.top) * ratio)
      reader.drawImage(canvas, left, top, size, size, 0, 0, size, size)
      const data = reader.getImageData(0, 0, size, size).data
      // the crown has a radius of about a tenth of the cell; the pips sit four tenths from the centre
      const crown = 0.16 * size
      let count = 0
      for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
          const dx = px + 0.5 - size / 2
          const dy = py + 0.5 - size / 2
          if (dx * dx + dy * dy < crown * crown) continue
          const i = (py * size + px) * 4
          const near = [0, 1, 2].every((c) => Math.abs(data[i + c]! - colour[c]!) <= 12)
          if (near) count++
        }
      }
      return count
    },
    [x, y, rgb] as const,
  )
}

/** How many pixels of two equal readings differ by more than a shade. */
function changed(a: number[], b: number[]): number {
  let count = 0
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(
      Math.abs(a[i]! - b[i]!),
      Math.abs(a[i + 1]! - b[i + 1]!),
      Math.abs(a[i + 2]! - b[i + 2]!),
    )
    if (d > 24) count++
  }
  return count
}

const tierOf = async (page: Page, id: number): Promise<number | undefined> =>
  (await state(page)).plants.find((p) => p.id === id)?.tier

test.describe('Upgrade', () => {
  test('selecting a Lancegrass shows Upgrade with the next tier and its price; one tap buys it, the plant wears a pip, and the cells of the tier after are outlined', async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await bootWithTiers(page, TIERS)
    let s = await send(page, { type: 'place', plant: 'lancegrass', x: 2, y: 0 })
    expect(s.plants).toEqual([expect.objectContaining({ id: 0, kind: 'lancegrass', tier: 1 })])
    expect(s.dew).toBe(TIERS.startDew - LANCE[0]!.cost)
    // the plant as drawn at tier 1, after its placement pop (it runs on the game's ticks): no pip
    await page.waitForTimeout(700)
    const tier1Pip = await pipPixels(page, 2, 0)

    await pressCell(page, 2, 0, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    const upgrade = page.locator('.mb-upgrade')
    await expect(upgrade).toBeVisible()
    await expect(upgrade).toBeEnabled()
    // the pips of the tier on offer and its price
    await expect(upgrade.locator('.mb-upgrade__icon canvas')).toBeVisible()
    await expect(upgrade.locator('.mb-cost')).toHaveText(String(LANCE[1]!.cost))
    await expect(upgrade).toHaveAccessibleName(new RegExp(`^Upgrade to tier 2 for ${LANCE[1]!.cost} dew`))
    const headIcon = () =>
      page.locator('.mb-sel__plant canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL())
    const tier1Head = await headIcon()

    // one tap, one tier
    await press(page, '.mb-upgrade', hasTouch)
    await expect.poll(() => tierOf(page, 0)).toBe(2)
    await page.waitForTimeout(300)
    s = await state(page)
    expect(s.plants).toEqual([expect.objectContaining({ id: 0, kind: 'lancegrass', tier: 2 })])
    expect(s.dew).toBe(TIERS.startDew - LANCE[0]!.cost - LANCE[1]!.cost)

    // selected at tier 2: the header wears one full pip, and the cells tier 3 would add are outlined
    if ((await state(page)).selected === null) await pressCell(page, 2, 0, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    await expect(page.locator('.mb-sel__icon .mb-tier__pip.is-full')).toHaveCount(1)
    // the plant's own icon in the header is drawn at its tier, as on the field
    expect(await headIcon(), 'the header icon is the tier 2 sprite').not.toBe(tier1Head)
    await expect(upgrade).toHaveAccessibleName(new RegExp(`^Upgrade to tier 3 for ${LANCE[2]!.cost} dew`))
    // tier 3 reaches two cells further down its column: (2, 5) is one of the cells it would add
    const outlined = await cellPixels(page, 2, 5)
    await closeSelection(page, hasTouch)
    const plain = await cellPixels(page, 2, 5)
    const plainNoise = changed(plain, await cellPixels(page, 2, 5))
    expect(
      changed(outlined, plain),
      'the added cell is outlined while the plant is selected',
    ).toBeGreaterThan(plainNoise + 20)

    // and on the field the plant wears its pip, once the upgrade's pop has settled (measured: no sprout
    // pixel off the crown at tier 1; 14 device pixels of pip on the desktop and 56 on the phone at tier 2)
    await page.waitForTimeout(700)
    const tier2Pip = await pipPixels(page, 2, 0)
    expect(tier2Pip, 'the plant wears a pip at tier 2').toBeGreaterThan(tier1Pip + 6)
  })

  test('on a level capped at tier 2, the Upgrade of a tier 2 plant is off and says "Not on this level"', async ({
    page,
    hasTouch,
  }) => {
    await bootWithTiers(page, CAPPED)
    const s = await send(
      page,
      { type: 'place', plant: 'lancegrass', x: 2, y: 0 },
      { type: 'upgrade', x: 2, y: 0 },
    )
    expect(s.plants).toEqual([expect.objectContaining({ id: 0, tier: 2 })])
    await pressCell(page, 2, 0, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    const upgrade = page.locator('.mb-upgrade')
    await expect(upgrade).toBeVisible()
    await expect(upgrade).toBeDisabled()
    await expect(upgrade).toHaveAccessibleName(/Not on this level/)
    if ((await page.locator('.mb-sel').getAttribute('data-mode')) === 'dock') {
      // the docked sheet prints no note: the switched-off button still answers a press, with a toast.
      // It is aria-disabled, which Playwright's tap waits out as "not enabled"; a finger does not wait.
      await upgrade.tap({ force: true })
      await expectToast(page, 'Not on this level')
    } else {
      await expect(page.locator('.mb-sel__upnote')).toBeVisible()
      await expect(page.locator('.mb-sel__upnote')).toHaveText('Not on this level')
    }
    expect(await tierOf(page, 0)).toBe(2)
  })
})

test('Padlock: during a wave Upgrade and each grow option wear the padlock and its words stay in sight, off the plant; in calm neither shows; one tap still buys', async ({
  page,
  hasTouch,
}, testInfo) => {
  await bootWithTiers(page, LONG_WAVE)
  // the plants stand in the first and the last row of the field as it is drawn (the board may lie on
  // its side), off the trail
  const spots: [number, number][] = [
    [1, 0],
    [7, 0],
    [1, 8],
    [7, 8],
    [0, 1],
    [8, 1],
    [0, 7],
    [8, 7],
  ]
  const drawn: { cell: [number, number]; at: Point }[] = []
  for (const cell of spots) drawn.push({ cell, at: await cellPoint(page, cell[0], cell[1]) })
  drawn.sort((a, b) => a.at.y - b.at.y)
  const first = drawn[0]!.cell
  const last = drawn[drawn.length - 1]!.cell
  const wall = drawn[1]!.cell
  const s = await send(
    page,
    { type: 'place', plant: 'lancegrass', x: first[0], y: first[1] },
    { type: 'place', plant: 'lancegrass', x: last[0], y: last[1] },
    { type: 'place', plant: 'bramblet', x: wall[0], y: wall[1] },
  )
  expect(s.plants).toHaveLength(3)
  const idAt = ([x, y]: [number, number]): number => s.plants.find((p) => p.x === x && p.y === y)!.id

  const upgradeLock = page.locator('.mb-upgrade > .mb-lock')
  const growLocks = page.locator('.mb-grow > .mb-lock')
  const panelWords = page.locator('.mb-sel__final')
  const strip = page.locator('.mb-strip')
  const select = async (cell: [number, number]): Promise<void> => {
    await pressCell(page, cell[0], cell[1], hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(idAt(cell))
  }

  // calm: an upgrade and a grow can be taken back, so neither padlock nor words
  await select(first)
  await expect(page.locator('.mb-upgrade')).toBeVisible()
  await expect(upgradeLock).toBeHidden()
  await expect(panelWords).toBeHidden()
  await expect(strip).toBeHidden()
  await select(wall)
  await expect(page.locator('.mb-grow')).toHaveCount(1)
  await expect(growLocks).toBeHidden()
  await expect(panelWords).toBeHidden()
  await expect(strip).toBeHidden()
  await closeSelection(page, hasTouch)

  await send(page, { type: 'call' })
  await expect.poll(async () => (await state(page)).phase).toBe('wave')

  /** The padlock's words are in sight: under the floating panel's controls, or in the strip above the sheet. */
  const wordsInSight = async (cell: [number, number], what: string): Promise<void> => {
    const mode = await page.locator('.mb-sel').getAttribute('data-mode')
    expect(mode, `${what}: the selection's layout`).toBe(
      testInfo.project.name === 'mobile' ? 'dock' : 'float',
    )
    if (mode === 'float') {
      await expect(panelWords, what).toBeVisible()
      await expect(panelWords, what).toHaveText(FINAL)
      return
    }
    await expect(strip, what).toBeVisible()
    await expect(strip, what).toHaveAttribute('data-kind', 'final')
    await expect(strip.locator('.mb-strip__text'), what).toHaveText(FINAL)
    await expect(strip.locator('.mb-lock'), what).toBeVisible()
    // the strip never lies over the plant it is about
    const box = (await strip.boundingBox())!
    const plant = await cellPoint(page, cell[0], cell[1])
    const over =
      plant.x > box.x && plant.x < box.x + box.width && plant.y > box.y && plant.y < box.y + box.height
    expect(over, `${what}: the strip holds the plant's point`).toBe(false)
  }

  for (const [cell, row] of [
    [first, 'first'],
    [last, 'last'],
  ] as const) {
    const what = `the Lancegrass in the ${row} row as drawn`
    await select(cell)
    await expect(page.locator('.mb-upgrade'), what).toHaveAttribute('data-final', '')
    await expect(upgradeLock, what).toBeVisible()
    await expect(page.locator('.mb-upgrade'), what).toHaveAccessibleName(new RegExp(FINAL))
    await wordsInSight(cell, what)
  }
  await select(wall)
  await expect(growLocks).toHaveCount(1)
  for (const lock of await growLocks.all()) await expect(lock, 'a grow option').toBeVisible()
  await wordsInSight(wall, 'the Bramblet')

  // one tap still buys, and the tier roots like a mid-wave plant
  await select(first)
  const dew = (await state(page)).dew
  await press(page, '.mb-upgrade', hasTouch)
  await expect.poll(() => tierOf(page, idAt(first))).toBe(2)
  const after = await state(page)
  expect(after.phase).toBe('wave')
  expect(after.dew).toBe(dew - LANCE[1]!.cost)
  expect(after.plants.find((p) => p.id === idAt(first))!.rooting).toBeGreaterThan(0)
})

test('Undo: a wall grown in this calm shows Undo for the grow; one tap makes it a wall again, returns the dew, and the button reads Sell', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  await practice(page, TIERS)
  // a wall stands through a call
  const fought = await page.evaluate(() => {
    const game = window.__game
    game.command({ type: 'place', plant: 'bramblet', x: 7, y: 7 })
    game.command({ type: 'call' })
    game.advance(1)
    while (game.state().phase === 'wave') game.advance(20)
    return game.state()
  })
  expect(fought).toMatchObject({ phase: 'calm', wave: 1 })
  expect(fought.plants).toEqual([expect.objectContaining({ id: 0, kind: 'bramblet', tier: 1, spentNow: 0 })])

  // grown in the next calm
  await pressCell(page, 7, 7, hasTouch)
  await expect.poll(async () => (await state(page)).selected).toBe(0)
  await press(page, '.mb-grow[data-grow="lancegrass"]', hasTouch)
  await expect.poll(async () => (await state(page)).plants[0]?.kind).toBe('lancegrass')
  const grown = await state(page)
  const growPrice = LANCE[0]!.cost - WALL.cost
  expect(grown.dew).toBe(fought.dew - growPrice)
  expect(grown.plants[0]!.spentNow).toBe(growPrice)

  if ((await state(page)).selected === null) await pressCell(page, 7, 7, hasTouch)
  await expect.poll(async () => (await state(page)).selected).toBe(0)
  const sell = page.locator('.mb-sell')
  await expect(sell.locator('.mb-sell__word')).toHaveText('Undo')
  await expect(sell).toHaveAttribute('data-undo', '')
  await expect(sell).toHaveAccessibleName(`Undo for ${growPrice} dew`)

  // one tap: a wall again, the grow's dew back, and the plant stays
  await press(page, '.mb-sell', hasTouch)
  await expect.poll(async () => (await state(page)).plants[0]?.kind).toBe('bramblet')
  const undone = await state(page)
  expect(undone.plants).toEqual([expect.objectContaining({ id: 0, kind: 'bramblet', tier: 1, x: 7, y: 7 })])
  expect(undone.dew).toBe(fought.dew)
  expect(undone.selected).toBe(0)
  await expect(sell.locator('.mb-sell__word')).toHaveText('Sell')
  await expect(sell).not.toHaveAttribute('data-undo', '')
  await expect(sell).toHaveAccessibleName(
    `Sell for ${Math.floor(WALL.cost * TEST_DEFS.rules.sellRefund)} dew`,
  )
})
