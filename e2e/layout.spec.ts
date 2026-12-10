import type { Page } from '@playwright/test'
import { DEFS } from '../src/data/defs.ts'
import { LEVELS } from '../src/data/levels.ts'
import { fitCamera } from '../src/render/camera.ts'
import type { LevelDef, PlantId } from '../src/sim/types.ts'
import { FIRST, TWIN } from './fixtures.ts'
import {
  cellPoint,
  boot,
  closeSelection,
  expect,
  plantList,
  practice,
  press,
  pressCell,
  send,
  start,
  state,
  test,
  type Point,
} from './helpers.ts'

/**
 * Layout of the real game (the HUD's own review page is checked in hud.spec.ts): at every size nothing
 * leaves the screen, the tray can be hit with a thumb, and every cell of every level can be seen and
 * pressed. The desktop project checks 1280 x 800; the mobile project checks a small phone, a common
 * phone, and phones on their side down to a 568 x 320 one.
 *
 * CAMPAIGN spec where it sweeps the shipping levels (their sizes and terrain, from LEVELS); the tests
 * about one situation (the tutorial's wall, a turned window) play a fixture as practice.
 */

/** The level the tutorial belongs to. */
const TUTORIAL_LEVEL = LEVELS[0]!

type Size = { width: number; height: number }

const DESKTOP: Size[] = [{ width: 1280, height: 800 }]
const PHONES: Size[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]
/** Small phones on their side, where the tutorial caption has the least room beside the bed. */
const SMALL_LANDSCAPE: Size[] = [
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
]
/** The same margin the shell fits the bed with (CAMERA_MARGIN in src/game/app.ts). */
const CAMERA_MARGIN = 0.6

const sizesFor = (project: string): Size[] => (project === 'mobile' ? PHONES : DESKTOP)
/** Every size the sweep of all levels looks at. */
const allSizesFor = (project: string): Size[] =>
  project === 'mobile' ? [...PHONES, ...SMALL_LANDSCAPE] : DESKTOP
const label = (size: Size): string => `${size.width}x${size.height}`

/** Resizes, then waits until the HUD and the camera have settled on the new size. */
async function resize(page: Page, size: Size): Promise<void> {
  await page.setViewportSize(size)
  await page.evaluate(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    // entrance pops (the caption, a panel) scale what they show: measure at rest
    const oneShots = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    await Promise.all(oneShots.map((a) => a.finished.catch(() => null)))
  })
  let last = ''
  await expect
    .poll(async () => {
      const now = await page.evaluate(() => {
        const stage = document.querySelector('.mb-stage')?.getBoundingClientRect()
        const canvas = document.querySelector<HTMLCanvasElement>('#field')!
        return JSON.stringify([
          stage?.width,
          stage?.height,
          window.__game.cellPoint(0, 0),
          canvas.width,
          canvas.height,
        ])
      })
      const settled = now === last
      last = now
      return settled
    })
    .toBe(true)
}

interface Seen {
  scrolls: boolean
  /** HUD parts that reach outside the viewport. */
  outside: string[]
  /** Tray buttons under 44 px. */
  small: string[]
  /** Cells whose centre is off screen, or whose square does not fit on it. */
  offScreen: string[]
  /** Cells whose centre is under an interactive part of the HUD. */
  underHud: string[]
  /** Cells whose centre is under the tutorial bubble (which lets presses through, but hides them). */
  underCaption: string[]
  cell: number
  transposed: boolean
  stage: { x: number; y: number; width: number; height: number }
  caption: string | null
}

/** Everything measurable about the layout of the level in play, gathered in the page in one go. */
function inspect(page: Page): Promise<Seen> {
  return page.evaluate(() => {
    const game = window.__game
    const ui = document.querySelector('#ui')!
    const vw = innerWidth
    const vh = innerHeight
    const shown = (node: Element): boolean => {
      const r = node.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility !== 'hidden'
    }
    const describe = (node: Element): string => {
      const r = node.getBoundingClientRect()
      const name = node.getAttribute('data-plant') ?? node.getAttribute('data-bonus') ?? node.className
      return `${name} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`
    }

    const outside: string[] = []
    for (const node of ui.querySelectorAll(
      '.mb-top, .mb-top *, .mb-tray, .mb-tray button, .mb-bubble, .mb-skip',
    )) {
      if (!shown(node)) continue
      const r = node.getBoundingClientRect()
      if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5)
        outside.push(describe(node))
    }
    const small: string[] = []
    for (const node of ui.querySelectorAll('.mb-tray button, .mb-top button, .mb-skip')) {
      if (!shown(node)) continue
      const r = node.getBoundingClientRect()
      if (r.width < 43.5 || r.height < 43.5) small.push(describe(node))
    }

    const a = game.cellPoint(0, 0)!
    const b = game.cellPoint(1, 0)!
    const cell = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
    const transposed = Math.abs(b.y - a.y) > Math.abs(b.x - a.x)
    const s = game.state()
    const bubbleNode = document.querySelector('.mb-bubble')
    const bubble = bubbleNode && shown(bubbleNode) ? bubbleNode.getBoundingClientRect() : null

    const offScreen: string[] = []
    const underHud: string[] = []
    const underCaption: string[] = []
    // the grid's size, found by walking until the hook's routes run out of field: ask the level data
    const cols = Number(document.documentElement.dataset.cols)
    const rows = Number(document.documentElement.dataset.rows)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const p = game.cellPoint(x, y)!
        const id = `${x},${y}`
        const half = cell / 2
        if (p.x - half < 0 || p.y - half < 0 || p.x + half > vw || p.y + half > vh) offScreen.push(id)
        const hit = document.elementFromPoint(p.x, p.y)
        if (hit !== null && hit !== ui && ui.contains(hit)) underHud.push(id)
        if (bubble && p.x > bubble.left && p.x < bubble.right && p.y > bubble.top && p.y < bubble.bottom) {
          underCaption.push(id)
        }
      }
    }
    const stage = document.querySelector('.mb-stage')!.getBoundingClientRect()
    return {
      scrolls:
        document.documentElement.scrollWidth > vw + 1 ||
        document.documentElement.scrollHeight > vh + 1 ||
        scrollX !== 0 ||
        scrollY !== 0,
      outside,
      small,
      offScreen,
      underHud,
      underCaption,
      cell,
      transposed,
      stage: { x: stage.left, y: stage.top, width: stage.width, height: stage.height },
      caption: s.caption,
    }
  })
}

/** Tells the page the grid size of the level in play (the hook has no need to know it). */
async function tellGrid(page: Page, levelId: string): Promise<void> {
  const level = LEVELS.find((l) => l.id === levelId)!
  await page.evaluate(
    ([cols, rows]) => {
      document.documentElement.dataset.cols = String(cols)
      document.documentElement.dataset.rows = String(rows)
    },
    [level.cols, level.rows],
  )
}

test('nothing overflows, the tray fits a thumb, and every cell of every level is free', async ({
  page,
}, testInfo) => {
  await boot(page)
  for (const size of allSizesFor(testInfo.project.name)) {
    for (const level of LEVELS) {
      // First Furrow is looked at twice: plain, and with the tutorial caption over the stage
      for (const tutorial of level.id === TUTORIAL_LEVEL.id ? [false, true] : [false]) {
        const at = `${label(size)} ${level.id}${tutorial ? ' with the tutorial' : ''}`
        await page.setViewportSize(size)
        await start(page, level.id, { tutorial })
        await tellGrid(page, level.id)
        await resize(page, size)
        const seen = await inspect(page)
        expect.soft(seen.scrolls, `${at}: the page scrolls`).toBe(false)
        expect.soft(seen.outside, `${at}: outside the viewport`).toEqual([])
        expect.soft(seen.small, `${at}: buttons under 44 px`).toEqual([])
        expect.soft(seen.offScreen, `${at}: cells off screen`).toEqual([])
        expect.soft(seen.underHud, `${at}: cells under the HUD`).toEqual([])
        expect.soft(seen.underCaption, `${at}: cells under the tutorial caption`).toEqual([])
        expect.soft(seen.caption === null, `${at}: caption`).toBe(!tutorial)
        // cells stay large enough to tell apart and to hit (the smallest is Rockery on a small phone)
        expect(seen.cell, `${at}: cell size`).toBeGreaterThanOrEqual(24)

        // the board is turned on its side exactly when that gives larger cells
        if (!tutorial) {
          const options = { margin: CAMERA_MARGIN }
          const upright = fitCamera(level.cols, level.rows, seen.stage, { ...options, transpose: false })
          const flipped = fitCamera(level.cols, level.rows, seen.stage, { ...options, transpose: true })
          expect(seen.transposed, `${at}: transposed`).toBe(flipped.cell > upright.cell)
          expect(seen.cell, `${at}: cell size`).toBe(Math.max(upright.cell, flipped.cell))
        }
      }
    }
  }
})

test('every tutorial caption leaves every cell free, down to a 568 x 320 phone on its side', async ({
  page,
}, testInfo) => {
  await boot(page)
  for (const size of [...allSizesFor(testInfo.project.name), { width: 740, height: 360 }]) {
    await page.setViewportSize(size)
    await start(page, TUTORIAL_LEVEL.id, { tutorial: true })
    await tellGrid(page, TUTORIAL_LEVEL.id)
    // Every caption a calm shows, each of its own length. The player does what the caption asks: the
    // pointed plant on the pulsing cell, else the wave is called and played out.
    const seenCaptions: string[] = []
    for (let i = 0; i < 12; i++) {
      await resize(page, size)
      const seen = await inspect(page)
      if (seen.caption === null) break
      const at = `${label(size)} "${seen.caption}"`
      seenCaptions.push(seen.caption)
      expect.soft(seen.underCaption, `${at}: cells under the caption`).toEqual([])
      expect.soft(seen.underHud, `${at}: cells under the HUD`).toEqual([])
      expect.soft(seen.outside, `${at}: outside the viewport`).toEqual([])
      expect.soft(seen.small, `${at}: buttons under 44 px`).toEqual([])
      expect(seen.cell, `${at}: cell size`).toBeGreaterThanOrEqual(24)
      const pointed = await page
        .locator('.mb-plant.is-pointed')
        .getAttribute('data-plant', { timeout: 100 })
        .catch(() => null)
      await page.evaluate(
        (plant) => {
          const game = window.__game
          const s = game.state()
          const hint = s.hints[0]
          const free = hint && !s.plants.some((p) => p.x === hint.x && p.y === hint.y)
          game.command(plant && free ? { type: 'place', plant, x: hint.x, y: hint.y } : { type: 'call' })
          game.advance(1)
          while (game.state().phase === 'wave') game.advance(20)
        },
        pointed as PlantId | null,
      )
    }
    // the opening alone has three captions
    expect(new Set(seenCaptions).size, label(size)).toBeGreaterThanOrEqual(3)
  }
})

/** Can a plant ever stand on (x, y)? Soil, and neither a burrow nor the apple. */
function buildable(level: LevelDef, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= level.cols || y >= level.rows) return false
  if (level.terrain[y]![x] !== '.') return false
  if (level.apple.x === x && level.apple.y === y) return false
  return !level.entrances.some((e) => e.x === x && e.y === y)
}

/** Buildable cells of a level, nearest to (x, y) first. */
function nearest(level: LevelDef, x: number, y: number): [number, number][] {
  const cells: [number, number][] = []
  for (let cy = 0; cy < level.rows; cy++) {
    for (let cx = 0; cx < level.cols; cx++) if (buildable(level, cx, cy)) cells.push([cx, cy])
  }
  const d = ([cx, cy]: [number, number]): number => (cx - x) ** 2 + (cy - y) ** 2
  return cells.sort((a, b) => d(a) - d(b))
}

/**
 * Where walls go to be selected: around the middle of the bed, where the panel has the least room, and
 * one cell in from each corner; on the buildable cell nearest each spot.
 */
function wallSpots(level: LevelDef): [number, number][] {
  const mx = Math.floor(level.cols / 2)
  const my = Math.floor(level.rows / 2)
  return [
    [mx, my],
    [mx - 2, my - 1],
    [mx + 1, my + 1],
    [1, 1],
    [level.cols - 2, 1],
    [1, level.rows - 2],
    [level.cols - 2, level.rows - 2],
  ]
}

test('the selection stays on screen and off the top bar and the plant, wherever the plant stands', async ({
  page,
  hasTouch,
}, testInfo) => {
  await boot(page)
  for (const size of sizesFor(testInfo.project.name)) {
    for (const level of LEVELS) {
      await page.setViewportSize(size)
      // the shipping level as practice, with the purse topped up so every wall can be paid for whatever
      // the balance: what is looked at here is its shape
      const purse = level.startDew + wallSpots(level).length * DEFS.plants.bramblet.tiers[0]!.cost
      await start(page, { ...level, startDew: purse })
      await resize(page, size)
      // each wall on the buildable cell nearest its spot that the maze rule lets it have
      const cells = await page.evaluate(
        (spots) => {
          const placed: [number, number][] = []
          for (const options of spots) {
            for (const [x, y] of options) {
              if (placed.some(([px, py]) => px === x && py === y)) continue
              const before = window.__game.state().plants.length
              window.__game.command({ type: 'place', plant: 'bramblet', x, y })
              window.__game.advance(1)
              if (window.__game.state().plants.length > before) {
                placed.push([x, y])
                break
              }
            }
          }
          return placed
        },
        wallSpots(level).map(([x, y]) => nearest(level, x, y).slice(0, 12)),
      )
      expect(cells, `${label(size)} ${level.id}: a wall at every spot`).toHaveLength(wallSpots(level).length)
      expect((await state(page)).plants, `${label(size)} ${level.id}`).toHaveLength(cells.length)

      for (const [i, [x, y]] of cells.entries()) {
        const at = `${label(size)} ${level.id} wall at ${x},${y}`
        await pressCell(page, x, y, hasTouch)
        await expect.poll(async () => (await state(page)).selected, at).toBe(i)
        await expect(page.locator('.mb-sel')).toBeVisible()
        const seen = await page.evaluate(
          async ([px, py]) => {
            // the panel pops in: measure it at rest
            const pops = document
              .getAnimations()
              .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            await Promise.all(pops.map((a) => a.finished.catch(() => null)))
            const sel = document.querySelector<HTMLElement>('.mb-sel')!
            const panel = sel.getBoundingClientRect()
            const plantRows = document.querySelector('.mb-tray__plants')!.getBoundingClientRect()
            const free = (selector: string): boolean => {
              const node = document.querySelector(selector)!
              const r = node.getBoundingClientRect()
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
              return hit !== null && node.contains(hit)
            }
            const point = window.__game.cellPoint(px!, py!)!
            return {
              mode: sel.dataset.mode,
              // the docked sheet lies exactly over the tray's plant rows: the same box, never taller
              dockBox: [panel.left, panel.top, panel.width, panel.height].map((v, i) =>
                Math.abs(v - [plantRows.left, plantRows.top, plantRows.width, plantRows.height][i]!),
              ),
              onScreen:
                panel.left >= 0 && panel.top >= 0 && panel.right <= innerWidth && panel.bottom <= innerHeight,
              pause: free('.mb-pause'),
              speed: free('.mb-speed'),
              dew: free('.mb-stat--dew'),
              bites: free('.mb-stat--bites'),
              coversPlant:
                point.x > panel.left &&
                point.x < panel.right &&
                point.y > panel.top &&
                point.y < panel.bottom,
              // how far the panel stands from the plant it belongs to
              gap: Math.max(
                panel.left - point.x,
                point.x - panel.right,
                panel.top - point.y,
                point.y - panel.bottom,
              ),
            }
          },
          [x, y],
        )
        expect(seen, at).toMatchObject({
          onScreen: true,
          pause: true,
          speed: true,
          dew: true,
          bites: true,
          coversPlant: false,
        })
        if (seen.mode === 'dock') {
          // a narrow screen: the sheet takes the plant rows' own box, so it never reaches the field
          for (const off of seen.dockBox) expect(off, `${at}: the docked sheet's box`).toBeLessThanOrEqual(1)
        } else {
          // beside its plant: clear of the cell, and no farther than the tail reaches
          expect(seen.gap, at).toBeGreaterThanOrEqual(20)
          expect(seen.gap, at).toBeLessThanOrEqual(80)
        }
        // closed again, so the next wall is not under the panel
        await closeSelection(page, hasTouch)
        await expect(page.locator('.mb-sel')).toBeHidden()
      }
    }
  }
})

test('the panel of the wall the tutorial points at leaves the caption readable', async ({
  page,
  hasTouch,
}, testInfo) => {
  await boot(page)
  for (const size of sizesFor(testInfo.project.name)) {
    await page.setViewportSize(size)
    // the fixture First Furrow (the tutorial is keyed to its id, its bed is the shipping one), where
    // the Grow step is sure to come up after wave 1
    await practice(page, FIRST, { tutorial: true })
    // the tutorial's first three steps, by command: a wall, a Lancegrass, wave 1
    await page.evaluate(() => {
      const game = window.__game
      game.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
      game.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
      game.command({ type: 'call' })
      game.advance(1)
      while (game.state().phase === 'wave') game.advance(20)
    })
    await expect(page.locator('.mb-bubble__text')).toHaveText('Walls can grow. Tap it, then Grow.')
    await resize(page, size)
    await pressCell(page, 4, 4, hasTouch)
    await expect(page.locator('.mb-sel')).toBeVisible()
    const overlap = await page.evaluate(async () => {
      const pops = document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
      await Promise.all(pops.map((a) => a.finished.catch(() => null)))
      const panel = document.querySelector('.mb-sel')!.getBoundingClientRect()
      const bubble = document.querySelector('.mb-bubble')!.getBoundingClientRect()
      const wide = Math.min(panel.right, bubble.right) - Math.max(panel.left, bubble.left)
      const high = Math.min(panel.bottom, bubble.bottom) - Math.max(panel.top, bubble.top)
      return wide > 0 && high > 0 ? Math.round(wide * high) : 0
    })
    expect(overlap, `${label(size)}: area of the caption under the panel`).toBe(0)
    // and Grow, which the caption asks for, is there to press
    await press(page, '.mb-grow[data-grow="lancegrass"]', hasTouch)
    await expect.poll(async () => plantList(await state(page))).toContain('lancegrass@4,4')
  }
})

test('after the window changes shape mid-level, cells are where the hook says and take a plant', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  await practice(page, TWIN)
  const before = page.viewportSize()!
  // portrait to landscape (a phone turned on its side), or the other way for a desktop window
  const turned: Size =
    before.height > before.width
      ? { width: before.height, height: before.width }
      : { width: 600, height: 1000 }

  await press(page, '[data-plant="bramblet"]', hasTouch)
  await pressCell(page, 2, 3, hasTouch)
  await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@2,3'])
  const first: Point = await cellPoint(page, 8, 6)
  const uprightBefore = Math.abs((await cellPoint(page, 1, 0)).x - (await cellPoint(page, 0, 0)).x) > 1

  await resize(page, turned)
  const second = await cellPoint(page, 8, 6)
  expect(second).not.toEqual(first)
  const uprightAfter = Math.abs((await cellPoint(page, 1, 0)).x - (await cellPoint(page, 0, 0)).x) > 1
  // an 11 x 9 level stands upright in a wide window and lies on its side in a tall one
  expect(uprightBefore).toBe(before.width > before.height)
  expect(uprightAfter).toBe(turned.width > turned.height)

  // the canvas follows the window
  const canvas = await page.evaluate(() => {
    const node = document.querySelector<HTMLCanvasElement>('#field')!
    const ratio = Math.min(devicePixelRatio, 3)
    return {
      width: node.width,
      height: node.height,
      wantWidth: Math.round(innerWidth * ratio),
      wantHeight: Math.round(innerHeight * ratio),
    }
  })
  expect(Math.abs(canvas.width - canvas.wantWidth)).toBeLessThanOrEqual(1)
  expect(Math.abs(canvas.height - canvas.wantHeight)).toBeLessThanOrEqual(1)

  // the item is still in hand, and a press on the new place of a cell plants on that cell
  expect((await state(page)).armed).toBe('bramblet')
  await pressCell(page, 8, 6, hasTouch)
  await expect.poll(async () => plantList(await state(page))).toEqual(['bramblet@2,3', 'bramblet@8,6'])
  // every cell answers to its own point: the corners and the pond's neighbours
  for (const [x, y] of [
    [0, 0],
    [9, 0],
    [0, 8],
    [9, 8],
    [4, 4],
  ] as const) {
    await pressCell(page, x, y, hasTouch)
    await expect
      .poll(async () => plantList(await state(page)).at(-1), `cell ${x},${y}`)
      .toBe(`bramblet@${x},${y}`)
  }
  // the tray and the top bar still work, and the selection panel finds the plant
  await press(page, '[data-plant="bramblet"]', hasTouch)
  await expect.poll(async () => (await state(page)).armed).toBeNull()
  await pressCell(page, 8, 6, hasTouch)
  await expect.poll(async () => (await state(page)).selected).toBe(1)
  await expect(page.locator('.mb-sel')).toBeVisible()
  await closeSelection(page, hasTouch)

  // and back again
  await resize(page, before)
  expect(await cellPoint(page, 8, 6)).toEqual(first)
  await send(page, { type: 'sell', x: 4, y: 4 })
  await press(page, '[data-plant="bramblet"]', hasTouch)
  await pressCell(page, 4, 4, hasTouch)
  await expect.poll(async () => plantList(await state(page)).at(-1)).toBe('bramblet@4,4')
})
