import type { Page } from '@playwright/test'
import { LEVELS } from '../src/data/levels.ts'
import { reasonText } from '../src/game/reasons.ts'
import type { LogEntry, StateId } from '../src/ui/fixtures.ts'
import { expect, test } from './helpers.ts'

/**
 * The DOM HUD, driven through its review page (dev/hud.html). The desktop project checks 1280 x 800 with
 * a mouse; the mobile project checks its own phone size plus a small 360 x 640 phone, a common 390 x 844
 * one and a low 844 x 390 landscape window.
 */
const STATES: StateId[] = [
  'menu',
  'calm',
  'wave',
  'rush',
  'selection',
  'selection-wall',
  'toast',
  'caption',
  'paused',
  'won',
  'lost',
  'selection-many',
  'crowded-calm',
  'crowded-wave',
]

/** One element per state that must be on screen. */
const KEY: Record<StateId, string> = {
  menu: '.mb-title',
  calm: '.mb-call[data-kind="call"]',
  wave: '.mb-call[data-kind="fighting"]',
  rush: '.mb-call[data-kind="rush"]',
  selection: '.mb-sel',
  'selection-wall': '.mb-grow[data-grow="lancegrass"]',
  toast: '.mb-toast[data-tone="warn"]',
  caption: '.mb-bubble',
  paused: '.mb-paused .mb-sheet',
  won: '.mb-result[data-outcome="won"] .mb-ribbon',
  lost: '.mb-result[data-outcome="lost"] .mb-sheet',
  'selection-many': '.mb-grow:nth-child(7)',
  'crowded-calm': '.mb-plant:nth-child(8)',
  'crowded-wave': '.mb-bonus:nth-child(5)',
}

type Size = { width: number; height: number }
const EXTRA_MOBILE: Size[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]

/** Narrower than any phone the layout is made for; used where a line of fixed parts must still hold. */
const NARROW: Size = { width: 320, height: 568 }

function sizesFor(project: string): (Size | null)[] {
  return project === 'mobile' ? [null, ...EXTRA_MOBILE] : [null]
}

function watch(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return errors
}

async function open(page: Page, state: StateId, size: Size | null = null, query = ''): Promise<void> {
  if (size) await page.setViewportSize(size)
  await page.goto(`/dev/hud.html?state=${state}${query}`)
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  // two more frames and the end of any entrance pop, so that sizes are measured at rest
  await page.evaluate(async () => {
    await window.mazebloomHud!.frame()
    await window.mazebloomHud!.frame()
    const oneShots = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    await Promise.all(oneShots.map((a) => a.finished))
  })
}

const log = (page: Page): Promise<LogEntry[]> => page.evaluate(() => window.mazebloomHud!.log.slice())
const names = async (page: Page): Promise<string[]> => (await log(page)).map((e) => e.name)

/** Everything measurable about the layout, gathered in the page in one go. */
function inspect(page: Page) {
  return page.evaluate(() => {
    const vw = innerWidth
    const vh = innerHeight
    const hud = window.mazebloomHud!.hud
    const describe = (node: Element): string => {
      const r = node.getBoundingClientRect()
      const cls = typeof node.className === 'string' ? node.className : ''
      return `${node.tagName.toLowerCase()}.${cls} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`
    }
    const shown = (node: Element): boolean => {
      const r = node.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && node.checkVisibility({ visibilityProperty: true })
    }

    const outside: string[] = []
    for (const node of document.querySelectorAll('#ui *')) {
      if (!shown(node)) continue
      const r = node.getBoundingClientRect()
      // the menu is a vertical scroller: its content may run below the fold, never off the sides
      const scrolls = node.closest('.mb-menu') !== null
      const off = r.left < -0.5 || r.right > vw + 0.5 || (!scrolls && (r.top < -0.5 || r.bottom > vh + 0.5))
      if (off) outside.push(describe(node))
    }

    // clipped: anything cut off, by a pixel or more. cut: a line pushed out at the bottom, which is
    // counted from half a line on, because glyphs of a font taller than its line-height overhang their
    // line box (and scrollHeight counts that) without anything going missing.
    const clipped: string[] = []
    const cut: string[] = []
    const texts = '#ui button, #ui .mb-card__name, #ui .mb-grow__name, #ui .mb-top__name, #ui .mb-call__title'
    for (const node of document.querySelectorAll(`${texts}, #ui .mb-toast, #ui .mb-tray, #ui .mb-sheet`)) {
      // the tutorial ring is drawn outside its control on purpose
      if (!shown(node) || node.clientWidth === 0 || node.classList.contains('is-pointed')) continue
      const over = node.scrollHeight - node.clientHeight
      if (node.scrollWidth > node.clientWidth + 1 || over > 1) clipped.push(describe(node))
      const line = parseFloat(getComputedStyle(node).lineHeight) || 0
      if (over > Math.max(1, line / 2)) cut.push(describe(node))
    }

    // spilled: a tray card whose content runs out of it sideways (a cost too long for the line it shares
    // with the icon). Unlike a label, a card has no ellipsis to run into, in any font.
    const spilled: string[] = []
    for (const node of document.querySelectorAll('#ui .mb-card')) {
      // (the tutorial ring is drawn outside its card on purpose)
      if (!shown(node) || node.classList.contains('is-pointed')) continue
      if (node.scrollWidth > node.clientWidth + 1) spilled.push(describe(node))
    }

    const small: string[] = []
    for (const node of document.querySelectorAll('#ui button')) {
      if (!shown(node)) continue
      const r = node.getBoundingClientRect()
      if (r.width < 43.5 || r.height < 43.5) small.push(describe(node))
    }

    const box = (selector: string) => {
      const node = document.querySelector(selector)
      if (!node || !shown(node)) return null
      const r = node.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    const field = hud.fieldRect()
    return {
      vw,
      vh,
      outside,
      clipped,
      cut,
      spilled,
      small,
      field,
      top: box('.mb-top'),
      tray: box('.mb-tray'),
      dew: hud.dewAnchor(),
      overFieldCentre: hud.isOverUi(field.x + field.width / 2, field.y + field.height / 2),
    }
  })
}

/**
 * The checks every screen must pass: on screen, whole, thumb-sized, and the field big enough to play on.
 * `ellipsis` lets a one-line label run out sideways into its ellipsis (in a font far wider than the
 * platform's); nothing may ever be cut off at the top or bottom.
 */
function expectFits(
  seen: Awaited<ReturnType<typeof inspect>>,
  state: StateId,
  at: string,
  { ellipsis = false } = {},
): void {
  expect(seen.outside, `${at}: parts outside the viewport`).toEqual([])
  expect(ellipsis ? seen.cut : seen.clipped, `${at}: clipped content`).toEqual([])
  expect(seen.spilled, `${at}: tray cards whose content runs out sideways`).toEqual([])
  expect(seen.small, `${at}: controls under 44 px`).toEqual([])

  if (state === 'menu') {
    // no bars on the menu: the whole window is free, and there is no dew counter
    expect(seen.field).toEqual({ x: 0, y: 0, width: seen.vw, height: seen.vh })
    expect(seen.dew).toBeNull()
    expect(seen.overFieldCentre).toBe(true)
    return
  }

  const { field, top, tray } = seen
  expect(top && tray, `${at}: bars`).toBeTruthy()
  // the field is the room between the bars: inside the window, big enough to play on
  expect(field.x, at).toBeGreaterThanOrEqual(0)
  expect(field.y, at).toBeGreaterThanOrEqual(top!.y + top!.height - 0.5)
  expect(field.x + field.width, at).toBeLessThanOrEqual(seen.vw + 0.5)
  expect(field.y + field.height, at).toBeLessThanOrEqual(seen.vh + 0.5)
  expect(field.width, at).toBeGreaterThanOrEqual(340)
  expect(field.height, at).toBeGreaterThanOrEqual(300)
  const below = tray!.y >= field.y + field.height - 0.5
  const beside = tray!.x >= field.x + field.width - 0.5
  expect(below || beside, `${at}: the tray does not overlap the field`).toBe(true)
  // a low landscape window puts the tray beside the field; every other shape puts it below
  expect(beside, at).toBe(seen.vh <= 520 && seen.vw > seen.vh)

  // the dew counter sits in the top bar
  expect(seen.dew, at).not.toBeNull()
  expect(seen.dew!.y, at).toBeLessThan(top!.y + top!.height)
  expect(seen.dew!.x, at).toBeGreaterThan(0)

  const sheet = state === 'paused' || state === 'won' || state === 'lost'
  if (state === 'calm' || state === 'wave' || state === 'rush' || sheet) {
    expect(seen.overFieldCentre, `${at}: isOverUi at the middle of the field`).toBe(sheet)
  }
}

for (const state of STATES) {
  test(`${state}: fits the screen, with sane sizes`, async ({ page }, testInfo) => {
    const errors = watch(page)
    for (const size of sizesFor(testInfo.project.name)) {
      await open(page, state, size)
      const at = size ? `${size.width}x${size.height}` : 'project size'
      await expect(page.locator(KEY[state]), at).toBeVisible()
      expectFits(await inspect(page), state, at)
    }
    expect(errors).toEqual([])
  })
}

/**
 * Faces that are no platform's own UI font, built from fonts the OS already has (found by local(), so the
 * repo ships no font file), each drawn larger than its font-size and with a far taller ascent and descent.
 * CI's Linux draws the HUD in a wider sans than the Mac's SF (DejaVu Sans in CI's recipe): a tray name
 * wrapped there and not here, and the field lost a line of height. The bars must not care which font the
 * platform has, so they are measured in the platform's font and again in each of these.
 *
 * Neither face is an upper bound on every font; each is wide in its own way, which is why there are two:
 *  - mono: every letter as wide as an m. Long words and words of narrow letters (i, l, t) run far wider
 *    than in any UI font, but m, w, capitals and digits come out narrower than in a wide sans, so on its
 *    own it missed a short name that CI's font wrapped.
 *  - wide: the bold of a wide proportional sans, 6% larger again: Verdana Bold where there is one,
 *    DejaVu Sans Bold elsewhere. Measured on plant names and on digits, Verdana Bold on a Mac is within
 *    a percent or two of DejaVu Sans Bold, so with the 6% either runs wider than the Linux font does,
 *    on any OS. No narrower font may be added as a fallback: a machine with neither must fail on 'the
 *    probe face is loaded', loudly, not pass on a face that proves nothing.
 *
 * What the two do not cover is said where it lies: the Call button's chips still break by text width
 * (hud.css, .mb-chip). The wave shown here is not near breaking in either face; some of the campaign's
 * waves are, and they are not shown here.
 */
interface Probe {
  family: string
  /** Full and PostScript names for local(), first match wins. */
  sources: string[]
  sizeAdjust: number
}
const PROBES: Probe[] = [
  {
    family: 'MbProbeMono',
    sources: [
      'Menlo',
      'Menlo-Regular',
      'DejaVu Sans Mono',
      'Liberation Mono',
      'Courier New',
      'CourierNewPSMT',
      'Consolas',
    ],
    sizeAdjust: 112,
  },
  {
    family: 'MbProbeWide',
    sources: ['Verdana Bold', 'Verdana-Bold', 'DejaVu Sans Bold', 'DejaVuSans-Bold'],
    sizeAdjust: 106,
  },
]

const probeCss = (probe: Probe): string => `
@font-face {
  font-family: '${probe.family}';
  src: ${probe.sources.map((name) => `local('${name}')`).join(', ')};
  font-weight: 100 900;
  size-adjust: ${probe.sizeAdjust}%;
  ascent-override: 115%;
  descent-override: 45%;
}
.mb { font-family: '${probe.family}' !important; }
`

/** The outer size of each bar, which is all the field depends on. */
function bars(seen: Awaited<ReturnType<typeof inspect>>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, box] of [
    ['top', seen.top],
    ['tray', seen.tray],
  ] as const) {
    if (box) Object.assign(out, { [`${name} width`]: box.width, [`${name} height`]: box.height })
  }
  return out
}

for (const state of STATES.filter((s) => s !== 'menu')) {
  test(`${state}: the bars keep their size in a wider, taller font`, async ({ page }, testInfo) => {
    for (const size of sizesFor(testInfo.project.name)) {
      for (const face of PROBES) {
        // a fresh page for each face: the platform's font again, and no face left over from the last
        await open(page, state, size)
        const at = `${size ? `${size.width}x${size.height}` : 'project size'} in ${face.family}`
        const plain = await inspect(page)
        // the width of the level name's text itself (its box is as wide as the room it is given)
        const nameWidth = (): Promise<number> =>
          page.evaluate(() => {
            const range = document.createRange()
            range.selectNodeContents(document.querySelector('.mb-top__name')!)
            return range.getBoundingClientRect().width
          })
        const before = await nameWidth()

        await page.addStyleTag({ content: probeCss(face) })
        const probe = await page.evaluate(async (family) => {
          await document.fonts.load(`900 15px ${family}`)
          await window.mazebloomHud!.frame()
          await window.mazebloomHud!.frame()
          return {
            loaded: [...document.fonts].some((f) => f.family === family && f.status === 'loaded'),
            family: getComputedStyle(document.querySelector('.mb-top__name')!).fontFamily,
          }
        }, face.family)
        // the guard must bite: a local font was found for the face on this OS, and the HUD is set in it
        expect(
          probe,
          `${at}: the probe face is loaded and in use (this OS has none of: ${face.sources.join(', ')}?)`,
        ).toEqual({ loaded: true, family: face.family })
        expect(await nameWidth(), `${at}: the level name is set in another face`).not.toBeCloseTo(before, 0)

        const probed = await inspect(page)
        expect(bars(probed), `${at}: the bars are the same size as in the platform's font`).toEqual(
          bars(plain),
        )
        expectFits(probed, state, at, { ellipsis: true })
      }
    }
  })
}

test('a crowded card narrows its icon for a long cost, and neither leaves the card', async ({
  page,
}, testInfo) => {
  // The cost shares a line with the icon. Three digits fit with a pixel or two to spare at 360 px; a
  // dearer plant, or a narrower window, must cost the icon some width, not push the number out.
  const sizes = [...sizesFor(testInfo.project.name), ...(testInfo.project.name === 'mobile' ? [NARROW] : [])]
  for (const size of sizes) {
    await open(page, 'crowded-calm', size)
    const at = size ? `${size.width}x${size.height}` : 'project size'
    const plain = await inspect(page)
    const icons = (): Promise<{ width: number; height: number }[]> =>
      page.evaluate(() =>
        [...document.querySelectorAll('.mb-plant .mb-card__icon')].map((node) => {
          const r = node.getBoundingClientRect()
          return { width: r.width, height: r.height }
        }),
      )
    const before = await icons()
    expect(before).toHaveLength(8)

    await page.evaluate(async () => {
      const hud = window.mazebloomHud!
      // the tray as it stands, every plant four digits dear
      const cards = [...document.querySelectorAll<HTMLElement>('.mb-plant')]
      hud.tweak({
        plants: cards.map((card, i) => ({
          plant: card.dataset.plant as never,
          name: card.querySelector('.mb-card__name')!.textContent ?? '',
          role: '',
          blurb: '',
          cost: 1400 + i,
          affordable: true,
          armed: false,
          hotkey: String(i + 1),
        })),
      })
      await hud.frame()
      await hud.frame()
      // the card that was in hand settles back into the row: sizes are measured at rest
      const oneShots = document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
      await Promise.all(oneShots.map((a) => a.finished))
    })
    await expect(page.locator('.mb-plant .mb-cost').first(), at).toHaveText('1400')
    const dear = await inspect(page)
    expect(dear.spilled, `${at}: tray cards whose content runs out sideways`).toEqual([])
    expect(bars(dear), `${at}: the bars are the same size as with three-digit costs`).toEqual(bars(plain))
    const after = await icons()
    after.forEach((icon, i) => {
      // narrower where the line is full, never taller or shorter: the card keeps its height
      // (to a hundredth of a pixel: a box read through a transform is not exact)
      expect(icon.height, `${at}: icon ${i + 1} height`).toBeCloseTo(before[i]!.height, 2)
      expect(icon.width, `${at}: icon ${i + 1} width`).toBeLessThanOrEqual(before[i]!.width + 0.01)
      // still a picture at the sizes the layout is made for; below them it may shrink to a sliver
      expect(icon.width, `${at}: icon ${i + 1} is still there`).toBeGreaterThan(size === NARROW ? 0 : 12)
    })
    if (size && size.width <= 360) {
      expect(Math.max(...after.map((icon) => icon.width)), `${at}: the icons gave way`).toBeLessThan(
        before[0]!.height,
      )
    }
  }
})

test('a wave chip draws its insect by the body size the HUD is told', async ({ page }) => {
  // The size comes from the definitions the level plays by (screen.ts), not from the shipping roster:
  // it sets the weight of the icon's lines.
  await open(page, 'calm')
  const drawn = (size: number): Promise<string> =>
    page.evaluate(async (size) => {
      const hud = window.mazebloomHud!
      hud.tweak({ nextWave: [{ insect: 'aphid', name: 'Aphid', size, count: 3, entrance: 1 }] })
      await hud.frame()
      await hud.frame()
      return document.querySelector<HTMLCanvasElement>('.mb-chip canvas')!.toDataURL()
    }, size)
  const small = await drawn(0.3)
  const broad = await drawn(0.6)
  expect(broad).not.toBe(small)
  // and the same size again is the same picture
  expect(await drawn(0.3)).toBe(small)
})

test('isOverUi is true on the bars and the tray, false on the open field', async ({ page }) => {
  await open(page, 'calm')
  const hits = await page.evaluate(() => {
    const hud = window.mazebloomHud!.hud
    const mid = (selector: string) => {
      const r = document.querySelector(selector)!.getBoundingClientRect()
      return hud.isOverUi(r.left + r.width / 2, r.top + r.height / 2)
    }
    const field = hud.fieldRect()
    return {
      top: mid('.mb-top'),
      plant: mid('.mb-plant'),
      call: mid('.mb-call'),
      fieldCorner: hud.isOverUi(field.x + 12, field.y + 12),
      fieldEdge: hud.isOverUi(field.x + field.width - 12, field.y + field.height - 12),
    }
  })
  expect(hits).toEqual({ top: true, plant: true, call: true, fieldCorner: false, fieldEdge: false })
})

test('a tray item reports the press on pointerdown, once, and not again on the click', async ({
  page,
}, testInfo) => {
  await open(page, 'wave')
  const plant = page.locator('.mb-plant[data-plant="lancegrass"]')
  const bonus = page.locator('.mb-bonus[data-bonus="fire"]')
  if (testInfo.project.name === 'mobile') {
    await plant.tap()
    await bonus.tap()
  } else {
    const box = (await plant.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    // reported while the button is still held: the shell can start a drag from here
    expect(await log(page)).toEqual([{ name: 'pressPlant', args: ['lancegrass', '[pointerdown]'] }])
    await page.mouse.up()
    await bonus.click()
  }
  // dimmed items (too dear, cooling down) still report: the shell decides what to say about it
  expect(await log(page)).toEqual([
    { name: 'pressPlant', args: ['lancegrass', '[pointerdown]'] },
    { name: 'pressBonus', args: ['fire', '[pointerdown]'] },
  ])
  // a pointer press does not leave keyboard focus behind on the item
  expect(await page.evaluate(() => document.activeElement?.className ?? '')).not.toContain('mb-card')
})

test('tray items can be pressed from the keyboard and never start a drag or a scroll', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  await open(page, 'calm')
  const plant = page.locator('.mb-plant[data-plant="bramblet"]')
  await plant.focus()
  await page.keyboard.press('Enter')
  const entries = await log(page)
  expect(entries).toHaveLength(1)
  expect(entries[0]!.name).toBe('pressPlant')
  expect(entries[0]!.args[0]).toBe('bramblet')

  const styles = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.mb-card')].map((node) => ({
      touch: getComputedStyle(node).touchAction,
      select: getComputedStyle(node).userSelect,
      draggable: node.draggable,
    })),
  )
  expect(styles.length).toBeGreaterThan(0)
  for (const s of styles) expect(s).toEqual({ touch: 'none', select: 'none', draggable: false })
  // the hotkey hint shows with a mouse
  await expect(plant.locator('.mb-key')).toBeVisible()
  await expect(plant.locator('.mb-key')).toHaveText('1')
})

test('a finger pressed on a tray item can drag straight onto the field', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'touch only')
  await open(page, 'calm')
  // what the shell does: watch the field (and the window) for the pointer that pressed the tray item
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { seen: string[] }).seen = seen
    const field = document.querySelector('#field')!
    for (const type of ['pointermove', 'pointerup'] as const) {
      field.addEventListener(type, (e) => seen.push(`field ${type} ${(e as PointerEvent).pointerId}`))
    }
    window.addEventListener('pointerdown', (e) =>
      seen.push(`down ${e.pointerId} on ${(e.target as Element).className}`),
    )
    window.addEventListener('pointercancel', (e) => seen.push(`cancel ${e.pointerId}`))
  })
  const from = (await page.locator('.mb-plant[data-plant="lancegrass"]').boundingBox())!
  const to = await page.evaluate(() => {
    const f = window.mazebloomHud!.hud.fieldRect()
    return { x: Math.round(f.x + f.width / 2), y: Math.round(f.y + f.height / 2) }
  })
  const start = { x: Math.round(from.x + from.width / 2), y: Math.round(from.y + from.height / 2) }
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ ...p, id: 1 })) })
  await touch('touchStart', [start])
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', [
      { x: start.x + ((to.x - start.x) * i) / 6, y: start.y + ((to.y - start.y) * i) / 6 },
    ])
  }
  await touch('touchEnd', [])

  expect(await log(page)).toEqual([{ name: 'pressPlant', args: ['lancegrass', '[pointerdown]'] }])
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  const down = seen.find((line) => line.startsWith('down '))
  expect(down, seen.join('; ')).toContain('mb-plant')
  const id = down!.split(' ')[1]
  // the item let go of the pointer, so the same finger is now moving over the field and lifts there,
  // and the browser never took the gesture away for a scroll
  expect(seen, seen.join('; ')).toContain(`field pointermove ${id}`)
  expect(seen, seen.join('; ')).toContain(`field pointerup ${id}`)
  expect(seen.filter((line) => line.startsWith('cancel'))).toEqual([])
})

test('hotkey hints are hidden on a touch device', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'touch only')
  await open(page, 'calm')
  await expect(page.locator('.mb-plant[data-plant="bramblet"]')).toBeVisible()
  await expect(page.locator('.mb-plant[data-plant="bramblet"] .mb-key')).toBeHidden()
})

test('the top bar and the Call button report clicks', async ({ page }) => {
  await open(page, 'calm')
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: /^Speed 1x/ }).click()
  await page.getByRole('button', { name: 'Mute sound' }).click()
  await page.getByRole('button', { name: /^Call wave 10/ }).click()
  expect(await log(page)).toEqual([
    { name: 'togglePause', args: [] },
    { name: 'setSpeed', args: [2] },
    { name: 'toggleMute', args: [] },
    { name: 'call', args: [] },
  ])
  // what the next wave brings: one chip per burrow
  await expect(page.locator('.mb-chip')).toHaveCount(2)
  await expect(page.locator('.mb-chip').first()).toContainText('1')
})

test('the Call button is disabled while fighting and shows the bugs left', async ({ page }) => {
  await open(page, 'wave')
  const call = page.locator('.mb-call')
  await expect(call).toBeDisabled()
  await expect(call).toHaveText('23 bugs left')
  await call.click({ force: true })
  expect(await names(page)).toEqual([])
  // speed 2 cycles on to 3
  await page.getByRole('button', { name: /^Speed 2x/ }).click()
  expect(await log(page)).toEqual([{ name: 'setSpeed', args: [3] }])
})

test('rush shows the bonus in its own style and calls', async ({ page }) => {
  await open(page, 'rush')
  const call = page.locator('.mb-call')
  await expect(call).toHaveAttribute('data-kind', 'rush')
  await expect(call.locator('.mb-call__title')).toHaveText('Rush +15')
  await expect(call).toBeEnabled()
  await call.click()
  expect(await names(page)).toEqual(['call'])
  await expect(page.locator('.mb-bonus[data-bonus="spray"]')).toHaveClass(/is-armed/)
  await expect(page.locator('.mb-bonus[data-bonus="fire"]')).toHaveClass(/is-dim/)
})

test('the menu starts unlocked levels only', async ({ page }) => {
  await open(page, 'menu')
  await expect(page.locator('.mb-hook')).toHaveText('Your plants are your walls.')
  // the review page's menu is the campaign's (src/ui/fixtures.ts): the first two open, a best of 17 on
  // the first
  await expect(page.locator('.mb-level')).toHaveCount(LEVELS.length)
  await expect(page.locator(`.mb-level[data-level="${LEVELS[0]!.id}"] .mb-level__best`)).toHaveText(
    `17 / ${LEVELS[0]!.appleBites}`,
  )
  const locked = page.locator(`.mb-level[data-level="${LEVELS[2]!.id}"]`)
  await expect(locked).toHaveClass(/is-locked/)
  await expect(locked).toHaveAttribute('aria-disabled', 'true')
  // a locked card is aria-disabled (still focusable, so its reason can be read) and does nothing
  await locked.click({ force: true })
  expect(await names(page)).toEqual([])
  await page.locator(`.mb-level[data-level="${LEVELS[1]!.id}"]`).click()
  await page.getByRole('button', { name: 'Mute sound' }).click()
  expect(await log(page)).toEqual([
    { name: 'startLevel', args: [LEVELS[1]!.id] },
    { name: 'toggleMute', args: [] },
  ])
})

test('the selection panel grows, sells and closes, and keeps clear of the plant', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    // the plant in the middle, and near each corner of the field
    for (const [ax, ay] of [
      [0.5, 0.42],
      [0.06, 0.08],
      [0.94, 0.08],
      [0.06, 0.92],
      [0.94, 0.92],
    ]) {
      await open(page, 'selection-wall', size, `&ax=${ax}&ay=${ay}`)
      const at = `${size ? `${size.width}x${size.height}` : 'project size'} plant at ${ax},${ay}`
      const seen = await page.evaluate(() => {
        const r = document.querySelector('.mb-sel')!.getBoundingClientRect()
        const field = window.mazebloomHud!.hud.fieldRect()
        const params = new URLSearchParams(location.search)
        const anchor = {
          x: Math.round(field.x + field.width * Number(params.get('ax'))),
          y: Math.round(field.y + field.height * Number(params.get('ay'))),
        }
        // the plant's cell as the backdrop draws it: the largest cell a real level gets on this screen
        const half = window.mazebloomHud!.cell() / 2
        const tail = document.querySelector('.mb-sel__tail')!.getBoundingClientRect()
        // `shadow` is the hard shadow under the panel
        const hits = (box: DOMRect, shadow: number): boolean =>
          box.left < anchor.x + half &&
          box.right > anchor.x - half &&
          box.top < anchor.y + half &&
          box.bottom + shadow > anchor.y - half
        const dx = Math.max(r.left - anchor.x, 0, anchor.x - r.right)
        const dy = Math.max(r.top - anchor.y, 0, anchor.y - r.bottom)
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          gap: Math.max(dx, dy),
          coversCell: hits(r, 5) || hits(tail, 0),
          vw: innerWidth,
          vh: innerHeight,
        }
      })
      expect(seen.left, at).toBeGreaterThanOrEqual(0)
      expect(seen.top, at).toBeGreaterThanOrEqual(0)
      expect(seen.right, at).toBeLessThanOrEqual(seen.vw)
      expect(seen.bottom, at).toBeLessThanOrEqual(seen.vh)
      // neither the panel, nor its shadow, nor its tail lies on the plant's cell
      expect(seen.coversCell, at).toBe(false)
      expect(seen.gap, at).toBeGreaterThanOrEqual(30)
    }
  }

  await open(page, 'selection-wall', null)
  await expect(page.locator('.mb-sel__name')).toHaveText('Bramblet')
  await expect(page.locator('.mb-sel__role')).toHaveText('Wall')
  await expect(page.locator('.mb-sel__note')).toHaveText('Full refund until you call the wave')
  await expect(page.locator('.mb-grow')).toHaveCount(3)
  await expect(page.locator('.mb-grow[data-grow="gumweed"]')).toBeDisabled()
  await page.locator('.mb-grow[data-grow="gumweed"]').click({ force: true })
  await page.locator('.mb-grow[data-grow="lancegrass"]').click()
  await page.getByRole('button', { name: 'Sell for 10 dew' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  expect(await log(page)).toEqual([
    { name: 'grow', args: [7, 'lancegrass'] },
    { name: 'sell', args: [7] },
    { name: 'deselect', args: [] },
  ])

  // Grow and Sell sit apart: a dashed fold and at least 20 px between them
  const apart = await page.evaluate(() => {
    const grow = document.querySelector('.mb-grow')!.getBoundingClientRect()
    const sell = document.querySelector('.mb-sell')!.getBoundingClientRect()
    return sell.top - grow.bottom
  })
  expect(apart).toBeGreaterThanOrEqual(20)
})

test('a plant that cannot be sold shows why', async ({ page }) => {
  await open(page, 'selection')
  await expect(page.locator('.mb-sel__name')).toHaveText('Coilvine')
  await expect(page.locator('.mb-sell')).toBeDisabled()
  // the very words the toast uses when the sim refuses the sale (src/game/reasons.ts)
  await expect(page.locator('.mb-sel__note')).toHaveText(reasonText('sell', 'wave')!)
  await expect(page.locator('.mb-sel__grow')).toBeHidden()
  await page.locator('.mb-sell').click({ force: true })
  expect(await names(page)).toEqual([])
})

test('the caption points at its control and can be skipped', async ({ page }, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'caption', size)
    await expect(page.locator('.mb-bubble__text')).toHaveText(
      'Pick up a Lancegrass and plant it by the trail.',
    )
    await expect(page.locator('.mb-bubble__text')).toHaveAttribute('aria-live', 'polite')
    await expect(page.locator('.mb-plant[data-plant="lancegrass"]')).toHaveClass(/is-pointed/)
    await expect(page.locator('.is-pointed')).toHaveCount(1)
    // the arrow is on the edge that faces the tray: sideways in a low landscape window, else down
    const low = size !== null && size.height <= 520
    await expect(page.locator('.mb-bubble')).toHaveAttribute('data-arrow', low ? 'right' : 'bottom')
  }
  await page.getByRole('button', { name: 'Skip the tutorial' }).click()
  expect(await names(page)).toEqual(['skipTutorial'])

  // when the caption goes, so does the ring
  await page.evaluate(async () => {
    window.mazebloomHud!.tweak({ caption: null })
    await window.mazebloomHud!.frame()
  })
  await expect(page.locator('.mb-caption')).toBeHidden()
  await expect(page.locator('.is-pointed')).toHaveCount(0)
})

test('the ring of a pointed control leaves its hotkey badge readable', async ({ page }, testInfo) => {
  // Found in a playthrough: the ring was painted over the "2" and "Q" badges. Badges show for a mouse.
  test.skip(testInfo.project.name !== 'desktop', 'hotkey badges show only for a fine pointer')
  await open(page, 'caption', null)
  const card = page.locator('.mb-plant[data-plant="lancegrass"]')
  await expect(card).toHaveClass(/is-pointed/)
  const badge = card.locator('.mb-key')
  await expect(badge).toBeVisible()
  // inside the rounded corners, where whatever is behind the badge rightly shows
  const box = (await badge.boundingBox())!
  const inner = { x: box.x + 4, y: box.y + 3, width: box.width - 8, height: box.height - 6 }
  const shot = (): Promise<Buffer> => page.screenshot({ clip: inner, animations: 'disabled' })
  const ringed = await shot()
  await card.evaluate((node) => node.classList.remove('is-pointed'))
  const plain = await shot()
  expect(ringed.equals(plain), 'the badge looks the same with and without the ring').toBe(true)
})

test('the paused sheet resumes, restarts and leaves', async ({ page }) => {
  await open(page, 'paused')
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible()
  // Resume has the focus, and the level underneath is out of reach
  await expect(page.getByRole('button', { name: 'Resume' }).last()).toBeFocused()
  await expect(page.locator('.mb-play')).toHaveAttribute('inert', '')
  await page.locator('.mb-paused').getByRole('button', { name: 'Resume' }).click()
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.getByRole('button', { name: 'Menu' }).click()
  expect(await names(page)).toEqual(['togglePause', 'restart', 'toMenu'])
})

test('the result sheet tells a win from a loss', async ({ page }) => {
  await open(page, 'won')
  const sheet = page.locator('.mb-result')
  await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is safe')
  await expect(sheet.locator('.mb-ribbon')).toHaveText('New best')
  await expect(sheet.locator('.mb-result__num')).toHaveText('14')
  await expect(sheet.locator('.mb-result__apple canvas')).toBeVisible()
  await expect(sheet.locator('.mb-result__stats')).toContainText('212 bugs stopped')
  await expect(sheet.locator('.mb-result__stats')).toContainText('All 7 waves cleared')
  await expect(page.getByRole('button', { name: 'Next level' })).toBeFocused()
  await page.getByRole('button', { name: 'Next level' }).click()
  await page.getByRole('button', { name: 'Replay' }).click()
  await page.getByRole('button', { name: 'Menu' }).click()
  expect(await names(page)).toEqual(['nextLevel', 'restart', 'toMenu'])

  await page.evaluate(async () => {
    window.mazebloomHud!.show('lost')
    await window.mazebloomHud!.frame()
  })
  await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is gone')
  await expect(sheet.locator('.mb-ribbon')).toBeHidden()
  await expect(sheet.locator('.mb-result__num')).toHaveText('0')
  await expect(sheet.locator('.mb-result__stats')).toContainText('Lost on wave 5 of 7')
  await expect(page.getByRole('button', { name: 'Next level' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible()
})

test('under a result sheet the level reads as over and nothing can be pressed', async ({ page }) => {
  for (const [state, title] of [
    ['won', 'Level won'],
    ['lost', 'Level lost'],
  ] as const) {
    await open(page, state)
    const call = page.locator('.mb-call')
    await expect(call, state).toHaveAttribute('data-kind', 'over')
    await expect(call.locator('.mb-call__title'), state).toHaveText(title)
    await expect(call, state).toBeDisabled()
    await expect(page.locator('.mb-call__chips'), state).toBeHidden()
    await expect(page.locator('.mb-play'), state).toHaveAttribute('inert', '')
    // and the sheet is on top of every part of the tray and the top bar
    const hits = await page.evaluate(() =>
      [...document.querySelectorAll('.mb-tray button, .mb-top button')].map((node) => {
        const r = node.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return hit?.closest('.mb-overlay') ? '' : node.className
      }),
    )
    expect(hits.filter(Boolean), state).toEqual([])
  }
  // while the level is over but the sheet is not up yet, it is already out of reach
  await page.evaluate(async () => {
    window.mazebloomHud!.show('calm')
    window.mazebloomHud!.tweak({ phase: 'lost', call: { kind: 'over', enabled: false, bonus: 0 } })
    await window.mazebloomHud!.frame()
  })
  await expect(page.locator('.mb-call .mb-call__title')).toHaveText('Level lost')
  await expect(page.locator('.mb-play')).toHaveAttribute('inert', '')
})

test('the selection panel keeps clear of the cell size the shell gives it', async ({ page }, testInfo) => {
  // a cell far larger than any estimate from the free field would allow for
  for (const size of sizesFor(testInfo.project.name)) {
    const cell = 140
    await open(page, 'selection-wall', size, `&ax=0.5&ay=0.5&cell=${cell}`)
    const at = size ? `${size.width}x${size.height}` : 'project size'
    const seen = await page.evaluate((side) => {
      const r = document.querySelector('.mb-sel')!.getBoundingClientRect()
      const tail = document.querySelector('.mb-sel__tail')!.getBoundingClientRect()
      const field = window.mazebloomHud!.hud.fieldRect()
      const anchor = { x: Math.round(field.x + field.width / 2), y: Math.round(field.y + field.height / 2) }
      const half = side / 2
      const hits = (box: DOMRect, shadow: number): boolean =>
        box.left < anchor.x + half &&
        box.right > anchor.x - half &&
        box.top < anchor.y + half &&
        box.bottom + shadow > anchor.y - half
      return { panel: hits(r, 5), tail: hits(tail, 0), drawn: window.mazebloomHud!.cell() }
    }, cell)
    expect(seen.drawn, `${at}: the backdrop draws the cell it was given`).toBe(cell)
    expect(seen.panel, `${at}: the panel covers the cell`).toBe(false)
    expect(seen.tail, `${at}: the tail covers the cell`).toBe(false)
  }
})

test('a switched-off Grow option says why', async ({ page }) => {
  await open(page, 'selection-wall')
  const off = page.locator('.mb-grow[data-grow="gumweed"]')
  await expect(off).toBeDisabled()
  await expect(off.locator('.mb-grow__note')).toBeVisible()
  await expect(off.locator('.mb-grow__note')).toHaveText('Need 15 more dew')
  await expect(off).toHaveAccessibleName(/Need 15 more dew/)
  // the options that can be bought carry no note
  await expect(page.locator('.mb-grow[data-grow="lancegrass"] .mb-grow__note')).toBeHidden()
})

test('rendering the same screen again touches nothing in the DOM', async ({ page }) => {
  for (const state of STATES) {
    await open(page, state)
    const records = await page.evaluate(async () => {
      const seen: string[] = []
      const observer = new MutationObserver((list) => {
        for (const m of list) {
          const target = m.target instanceof Element ? m.target : m.target.parentElement
          seen.push(`${m.type} ${m.attributeName ?? ''} on ${target?.className ?? '?'}`)
        }
      })
      observer.observe(document.querySelector('#ui')!, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      })
      // the fixture builds a fresh Screen object every frame, as the shell does
      for (let i = 0; i < 6; i++) await window.mazebloomHud!.frame()
      seen.push(...observer.takeRecords().map((m) => m.type))
      observer.disconnect()
      return seen
    })
    expect(records, state).toEqual([])
  }
})

/** Records every one-shot animation the HUD starts, as "parent class > own class or tag". */
async function recordAnimations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const played: string[] = []
    ;(window as unknown as { played: string[] }).played = played
    const original = Element.prototype.animate
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      const own =
        typeof this.className === 'string' && this.className ? this.className : this.tagName.toLowerCase()
      played.push(`${this.parentElement?.className ?? ''} > ${own}`)
      return original.apply(this, args)
    }
  })
}
const played = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { played: string[] }).played.splice(0))

test('dew counts up to a new value, the apple reacts to a bite, a new toast id replays', async ({ page }) => {
  await recordAnimations(page)
  await open(page, 'calm')
  const dew = page.locator('.mb-stat--dew .mb-num')
  await expect(dew).toHaveText('185')
  // nothing animates on the first frame of a level
  expect(await played(page)).toEqual([])

  const rolled = await page.evaluate(async () => {
    const text = document.querySelector('.mb-stat--dew .mb-num')!
    const seen = new Set<number>()
    window.mazebloomHud!.tweak({ dew: 400 })
    for (let i = 0; i < 40; i++) {
      await window.mazebloomHud!.frame()
      seen.add(Number(text.textContent))
    }
    return [...seen]
  })
  expect(rolled.at(-1)).toBe(400)
  expect(rolled.some((n) => n > 185 && n < 400)).toBe(true)
  expect(await played(page)).toEqual(['mb-stat mb-stat--dew > canvas'])
  // the fly-to point stays on the dew icon
  const anchor = await page.evaluate(() => {
    const r = document.querySelector('.mb-stat--dew canvas')!.getBoundingClientRect()
    const a = window.mazebloomHud!.hud.dewAnchor()!
    return { dx: Math.abs(a.x - (r.left + r.width / 2)), dy: Math.abs(a.y - (r.top + r.height / 2)) }
  })
  expect(anchor.dx).toBeLessThan(1)
  expect(anchor.dy).toBeLessThan(1)

  // a bite pulses the apple; getting bites back (a restart) does not
  await page.evaluate(async () => {
    window.mazebloomHud!.tweak({ bites: 16 })
    await window.mazebloomHud!.frame()
  })
  await expect(page.locator('.mb-stat--bites .mb-num')).toHaveText('16 / 20')
  expect(await played(page)).toEqual([
    'mb-stat mb-stat--bites > canvas',
    'mb-stat mb-stat--bites > mb-stat__flash',
  ])
  await page.evaluate(async () => {
    window.mazebloomHud!.tweak({ bites: 20 })
    await window.mazebloomHud!.frame()
  })
  expect(await played(page)).toEqual([])

  const toast = page.locator('.mb-toast')
  await expect(toast).toHaveClass(/is-empty/)
  await expect(toast).toHaveAttribute('aria-live', 'polite')
  // the same id again is the same toast; a new id pops again even with the same words
  const pops: number[] = []
  for (const id of [1, 1, 2]) {
    await page.evaluate(async (toastId) => {
      window.mazebloomHud!.tweak({ toast: { id: toastId, text: 'Roots hold', tone: 'info' } })
      await window.mazebloomHud!.frame()
      await window.mazebloomHud!.frame()
    }, id)
    pops.push((await played(page)).filter((p) => p.includes('mb-toast')).length)
  }
  expect(pops).toEqual([1, 0, 1])
  await expect(toast).toBeVisible()
  await expect(toast).toHaveText('Roots hold')
  // an info toast carries no cross; a warning does
  await expect(toast.locator('.mb-toast__mark')).toBeHidden()
  await page.evaluate(() =>
    window.mazebloomHud!.tweak({ toast: { id: 3, text: 'Not enough dew', tone: 'warn' } }),
  )
  await expect(toast.locator('.mb-toast__mark')).toBeVisible()
})

test('reduced motion: values snap and nothing pulses', async ({ page }) => {
  await recordAnimations(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 'caption')
  const result = await page.evaluate(async () => {
    const hud = window.mazebloomHud!
    hud.tweak({ dew: 400, bites: 12, toast: { id: 9, text: 'Planted', tone: 'info' } })
    await hud.frame()
    const running = document.getAnimations().filter((a) => a.playState === 'running').length
    return { dew: document.querySelector('.mb-stat--dew .mb-num')!.textContent, running }
  })
  expect(result).toEqual({ dew: '400', running: 0 })
  expect(await played(page)).toEqual([])
  // the pointed control still has its ring, it just holds still
  await expect(page.locator('.mb-plant[data-plant="lancegrass"]')).toHaveClass(/is-pointed/)
})

test('a crowded tray holds eight plants and five bonuses, each one whole and pressable', async ({
  page,
}, testInfo) => {
  for (const state of ['crowded-calm', 'crowded-wave'] as const) {
    for (const size of sizesFor(testInfo.project.name)) {
      await open(page, state, size)
      const at = `${state} ${size ? `${size.width}x${size.height}` : 'project size'}`
      await expect(page.locator('.mb-plant'), at).toHaveCount(8)
      await expect(page.locator('.mb-bonus'), at).toHaveCount(5)
      const seen = await page.evaluate(() => {
        const tray = document.querySelector('.mb-tray')!
        const items = [...document.querySelectorAll<HTMLElement>('.mb-tray button')]
        // a control is pressable where its middle is: nothing else lies on top of it there
        const covered = items
          .filter((node) => {
            const r = node.getBoundingClientRect()
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            return hit === null || !node.contains(hit)
          })
          .map((node) => node.dataset.plant ?? node.dataset.bonus ?? node.className)
        // no two controls share any of their area (the lifted, armed card included)
        const boxes = items.map((node) => ({ node, r: node.getBoundingClientRect() }))
        const overlapping: string[] = []
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!.r
            const b = boxes[j]!.r
            const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left)
            const high = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (wide > 0.5 && high > 0.5) {
              const name = (n: HTMLElement): string => n.dataset.plant ?? n.dataset.bonus ?? n.className
              overlapping.push(`${name(boxes[i]!.node)} / ${name(boxes[j]!.node)}`)
            }
          }
        }
        return {
          covered,
          overlapping,
          scrolls: tray.scrollHeight > tray.clientHeight + 1 || tray.scrollWidth > tray.clientWidth + 1,
        }
      })
      expect(seen.covered, `${at}: controls with something on top`).toEqual([])
      expect(seen.overlapping, `${at}: controls on top of each other`).toEqual([])
      expect(seen.scrolls, `${at}: the tray scrolls`).toBe(false)
    }
  }
})
