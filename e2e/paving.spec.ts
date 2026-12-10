import type { Page } from '@playwright/test'
import { PALETTE } from '../src/render/palette.ts'
import { PAVED } from './fixtures.ts'
import {
  bootPractice,
  cellPoint,
  centreOf,
  expect,
  expectToast,
  plantList,
  pointer,
  pressCell,
  state,
  test,
} from './helpers.ts'

/**
 * Paving: flagstones are walkable and not buildable. MECHANIC spec: the fixture PAVED (a 7 x 3 bed whose
 * straight trail crosses three flagstones) on TEST_DEFS, as practice. The cross the ghost wears over a
 * flagstone is drawn on the canvas: the renderer's own tests look at its shape, this one at the verdict
 * the ghost carries, the words the player gets, and the badge's colours in the corner of the cell.
 */

const rgbOf = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/**
 * Pixels of the danger red and of the cream in the top right quarter of cell (x, y) as drawn, the
 * corner where a ghost's verdict badge stands: a refused ghost's badge is a red disc crossed in cream
 * (an accepted one is teal with a cream tick).
 */
function cornerColours(page: Page, x: number, y: number): Promise<{ danger: number; cream: number }> {
  return page.evaluate(
    async ([cx, cy, danger, cream]) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const game = window.__game
      const at = game.cellPoint(cx, cy)!
      const a = game.cellPoint(0, 0)!
      const b = game.cellPoint(1, 0)!
      const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      const canvas = document.querySelector<HTMLCanvasElement>('#field')!
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const size = Math.round((side / 2) * ratio)
      // a copy made for reading: reading the drawn canvas again and again makes Chrome warn
      const copy = document.createElement('canvas')
      copy.width = size
      copy.height = size
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      const left = Math.round((at.x - box.left) * ratio)
      const top = Math.round((at.y - side / 2 - box.top) * ratio)
      reader.drawImage(canvas, left, top, size, size, 0, 0, size, size)
      const data = reader.getImageData(0, 0, size, size).data
      const near = (i: number, colour: readonly number[]): boolean =>
        [0, 1, 2].every((c) => Math.abs(data[i + c]! - colour[c]!) <= 12)
      const seen = { danger: 0, cream: 0 }
      for (let i = 0; i < data.length; i += 4) {
        if (near(i, danger)) seen.danger++
        if (near(i, cream)) seen.cream++
      }
      return seen
    },
    [x, y, rgbOf(PALETTE.danger), rgbOf(PALETTE.cream)] as const,
  )
}

test('Paving: a ghost over a flagstone wears the cross and is refused with "Can\'t plant there", and the trail crosses the flagstones', async ({
  page,
  hasTouch,
}) => {
  await bootPractice(page, PAVED)
  // the burrow and the apple face each other across the flagstones: the trail goes straight over them
  expect((await state(page)).routes).toEqual([PAVED.cols - 1])

  const bare = await cornerColours(page, 3, 1)
  const hand = await pointer(page, hasTouch)
  await hand.down(await centreOf(page, '[data-plant="bramblet"]'))
  await hand.move(await cellPoint(page, 3, 1))
  await expect
    .poll(async () => (await state(page)).ghost)
    .toEqual({ x: 3, y: 1, ok: false, reason: 'terrain', grow: false })
  // the ghost wears the refusal's red badge with its cream cross in the corner of the flagstone
  const refused = await cornerColours(page, 3, 1)
  expect(refused.danger, 'a red badge on the flagstone').toBeGreaterThan(bare.danger + 20)
  expect(refused.cream, 'a cream cross in it').toBeGreaterThan(bare.cream + 5)
  await hand.up()
  await expectToast(page, "Can't plant there")
  expect((await state(page)).plants).toEqual([])

  // the soil beside a flagstone takes the plant, and the trail still runs over the stones
  await pressCell(page, 3, 0, hasTouch)
  await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@3,0'])
  expect((await state(page)).routes).toEqual([PAVED.cols - 1])
})
