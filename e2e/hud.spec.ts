import type { Page } from '@playwright/test'
import { BONUSES } from '../src/data/bonuses.ts'
import { INSECTS } from '../src/data/insects.ts'
import { LEVELS } from '../src/data/levels.ts'
import { PLANT_IDS, PLANTS } from '../src/data/plants.ts'
import { FINAL_NOTE, reasonText } from '../src/game/reasons.ts'
import { statLines } from '../src/game/screen.ts'
import type { LogEntry, StateId } from '../src/ui/fixtures.ts'
import {
  AIM_TEXT,
  BOSS_LEVEL_TEXT,
  bossBarTraits,
  GUIDE_EMPTY_TEXT,
  NO_WAVE_TEXT,
  RESET_ARMED_TEXT,
  RESET_TEXT,
  tierText,
  TRAIT_LABELS,
} from '../src/ui/format.ts'
import type { BonusId, InsectAbility, InsectId } from '../src/sim/types.ts'
import type { BossBar, Goals, InsectTrait, ResultInfo, StatLine, TrayBonus } from '../src/ui/types.ts'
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
  'goals',
  'goals-broken',
  'selection-upgrade',
  'selection-upgrade-wave',
  'selection-grow-wave',
  'selection-undo',
  'hint',
  'four-species',
  'arrival',
  'arrival-also',
  'arrival-stats',
  'arrival-stars',
  'guide',
  'guide-menu',
  'settings',
  'settings-reset-armed',
  'paused-wave-list',
  'menu-areas',
  'won-stars',
  'selection-dare-wave',
  'selection-dare-upgrade',
  'selection-capped',
  'goals-over',
  'lost-kept',
  'menu-area-next',
  'selection-scatterpod',
  'selection-hitchburr',
  'selection-arrowleaf',
  'selection-duskbloom',
  'boss-wave',
  'bosses-crowded',
  'boss-rush',
  'paused-bosses',
  'selection-wilted',
  'selection-hasted',
  'hint-tea',
  'hint-whistle',
  'arrival-boss',
  'wave-new-bugs',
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
  goals: '.mb-goals',
  'goals-broken': '.mb-goal--dare .mb-star[data-look="cracked"]',
  'selection-upgrade': '.mb-upgrade',
  'selection-upgrade-wave': '.mb-upgrade[data-final]',
  'selection-grow-wave': '.mb-grow[data-grow="lancegrass"][data-final]',
  'selection-undo': '.mb-sell[data-undo]',
  hint: '.mb-strip[data-kind="hint"]',
  'four-species': '.mb-chip[data-burrow="1"]',
  arrival: '.mb-arrival[data-over="field"] .mb-arrival__icon canvas',
  'arrival-also': '.mb-also__entry[data-key="plant:gumweed"]',
  'arrival-stats': '.mb-arrival .mb-stats',
  'arrival-stars': '.mb-arrival[data-over="menu"] .mb-arrival__icon canvas',
  guide: '.mb-guide__entry[data-key="insect:shield"]',
  'guide-menu': '.mb-guide__entry[data-key="insect:shield"]',
  settings: '.mb-settings input[type="range"]',
  'settings-reset-armed': '.mb-reset[data-armed]',
  'paused-wave-list': '.mb-wavelist li:nth-child(16)',
  'menu-areas': '.mb-area[data-area="2"][data-locked]',
  'won-stars': '.mb-starrow[data-star="dare"][data-state="new"]',
  'selection-dare-wave': '.mb-grow[data-grow="lancegrass"][data-final] .mb-crack',
  'selection-dare-upgrade': '.mb-upgrade[data-final].is-off .mb-crack',
  'selection-capped': '.mb-upgrade.is-off',
  'goals-over': '.mb-goal--dare.is-over',
  'lost-kept': '.mb-starrow[data-star="crisp"][data-state="kept"]',
  'menu-area-next': '.mb-area[data-area="2"].is-next',
  'selection-scatterpod': '.mb-sel .mb-upgrade',
  'selection-hitchburr': '.mb-sel .mb-upgrade',
  'selection-arrowleaf': '.mb-sel .mb-upgrade',
  'selection-duskbloom': '.mb-sel .mb-upgrade',
  'boss-wave': '.mb-bosses[data-place="slab"] .mb-boss',
  'bosses-crowded': '.mb-bosses[data-place="slab"] .mb-bosses__more',
  'boss-rush': '.mb-bosses[data-place="strip"] .mb-boss:first-child',
  'paused-bosses': '.mb-paused .mb-bossrow:first-child',
  'selection-wilted': '.mb-status[data-status="wilted"]',
  'selection-hasted': '.mb-status[data-status="hasted"]',
  'hint-tea': '.mb-strip[data-kind="hint"] .mb-strip__aim',
  'hint-whistle': '.mb-strip[data-kind="hint"] .mb-strip__aim',
  'arrival-boss': '.mb-arrival__traits .mb-trait:nth-child(4)',
  'wave-new-bugs': '.mb-chip[data-burrow="1"] .mb-chip__bugs >> nth=0',
}

/** The states with no field: the level select, and the sheets and cards that lie over it. */
const OVER_MENU: StateId[] = [
  'menu',
  'menu-areas',
  'menu-area-next',
  'guide-menu',
  'arrival-stars',
  'settings-reset-armed',
]
const hasField = (state: StateId): boolean => !OVER_MENU.includes(state)

/** The states with a sheet or a card over the field: the level beneath it is out of reach. */
const OVER_FIELD: StateId[] = [
  'paused',
  'won',
  'lost',
  'arrival',
  'arrival-also',
  'arrival-stats',
  'guide',
  'settings',
  'paused-wave-list',
  'won-stars',
  'lost-kept',
  'paused-bosses',
  'arrival-boss',
]

type Size = { width: number; height: number }
const EXTRA_MOBILE: Size[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]

/** The small phone the layout budget is written for (src/ui/types.ts). */
const SMALL: Size = { width: 360, height: 640 }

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

const atSize = (size: Size | null): string => (size ? `${size.width}x${size.height}` : 'project size')

/** Under 430 CSS pixels the selection is docked in the tray; from there on it floats beside the plant. */
const isNarrow = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 430

type Box = { x: number; y: number; width: number; height: number }
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }, selector)

/** Sets the HUD in a probe face (see PROBES) and waits until it is laid out in it. */
async function useFace(page: Page, face: Probe): Promise<void> {
  await page.addStyleTag({ content: probeCss(face) })
  const loaded = await page.evaluate(async (family) => {
    await document.fonts.load(`900 15px ${family}`)
    await window.mazebloomHud!.frame()
    await window.mazebloomHud!.frame()
    return [...document.fonts].some((f) => f.family === family && f.status === 'loaded')
  }, face.family)
  expect(loaded, `the probe face ${face.family} is loaded`).toBe(true)
}

/**
 * A finger on the middle of a control. Playwright's own click() and tap() wait for a control to be
 * enabled and count aria-disabled as disabled; a finger does not ask, and a switched-off control of the
 * docked sheet must answer it.
 */
async function tapMiddle(page: Page, selector: string): Promise<void> {
  const box = await boxOf(page, selector)
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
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
      // the menu is a vertical scroller, and so is the middle of a tall sheet (.mb-scroll): their
      // content may run past the fold, never off the sides. The scroller itself must be on screen.
      const scrolls = node.closest('.mb-menu') !== null || node.parentElement?.closest('.mb-scroll') != null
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

    // every control: buttons, the volume slider, and the choices of the settings (a native radio is
    // the box of its choice, so it is the tap target itself)
    const small: string[] = []
    for (const node of document.querySelectorAll('#ui button, #ui input')) {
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

  if (!hasField(state)) {
    // no bars on the menu, or under what lies over it: the whole window is free, and no dew counter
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

  const sheet = OVER_FIELD.includes(state)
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
 * The Call button's chips do not break by text width any more: they are one line, fitted by measured
 * widths (tray.ts, fitLine), and the four-species test below holds the fullest wave to that in each face.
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

for (const state of STATES.filter(hasField)) {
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
          fresh: false,
          breaksDare: false,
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
      hud.tweak({
        nextWave: [{ insect: 'aphid', name: 'Aphid', size, count: 3, entrance: 1, traits: [], fresh: false }],
      })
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
      const at = `${atSize(size)} plant at ${ax},${ay}`
      if (isNarrow(page)) {
        // docked in the tray: it cannot cover the plant, because it covers nothing of the field at all
        await expect(page.locator('.mb-sel'), at).toHaveAttribute('data-mode', 'dock')
        const sheet = await boxOf(page, '.mb-sel')
        const field = await page.evaluate(() => window.mazebloomHud!.hud.fieldRect())
        expect(sheet.y, at).toBeGreaterThanOrEqual(field.y + field.height - 0.5)
        continue
      }
      await expect(page.locator('.mb-sel'), at).toHaveAttribute('data-mode', 'float')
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

  // the floating panel (on the mobile project the window is still the low landscape one, which is wide)
  await open(page, 'selection-wall', testInfo.project.name === 'mobile' ? EXTRA_MOBILE[2]! : null)
  await expect(page.locator('.mb-sel')).toHaveAttribute('data-mode', 'float')
  await expect(page.locator('.mb-grow')).toHaveCount(3)
  await expect(page.locator('.mb-grow[data-grow="gumweed"]')).toBeDisabled()
  await expect(page.locator('.mb-sel__name')).toHaveText('Bramblet')
  await expect(page.locator('.mb-sel__role')).toHaveText('Wall')
  await expect(page.locator('.mb-sel__note')).toHaveText('Full refund until you call the wave')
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
  const sell = page.locator('.mb-sell')
  await expect(sell).toBeDisabled()
  // the very words the toast uses when the sim refuses the sale (src/game/reasons.ts)
  const why = reasonText('sell', 'wave')!
  // the reason is the button's description in both layouts, printed or not
  await expect(sell).toHaveAccessibleName('Sell for 45 dew')
  await expect(sell).toHaveAccessibleDescription(why)
  await expect(page.locator('.mb-grow')).toHaveCount(0)
  if (isNarrow(page)) {
    // The docked sheet holds no sentence. Its switched-off button looks and reads switched off, and
    // still reports the press: the shell answers with the reason in a toast.
    await expect(page.locator('.mb-sel__note')).toBeHidden()
    await expect(sell).toHaveAttribute('aria-disabled', 'true')
    await tapMiddle(page, '.mb-sell')
    expect(await names(page)).toEqual(['sell'])
    return
  }
  await expect(page.locator('.mb-sel__name')).toHaveText('Coilvine')
  await expect(page.locator('.mb-sel__note')).toHaveText(why)
  await expect(page.locator('.mb-sel__grow')).toBeHidden()
  await sell.click({ force: true })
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

test("the caption's narrowest band holds its longest word whole, in three fonts", async ({
  page,
}, testInfo) => {
  // Found by a review: on a 568 x 320 phone on its side, and on a 360 x 640 one with a crowded tray, the
  // band was so narrow that "Lancegrass" broke in two in a wide font
  test.skip(testInfo.project.name !== 'mobile', 'the phone sizes')
  const cases: [Size, string][] = [
    [{ width: 568, height: 320 }, ''],
    [{ width: 640, height: 360 }, ''],
    [SMALL, '&tray=crowded'],
    [{ width: 844, height: 390 }, '&tray=crowded'],
  ]
  for (const [size, query] of cases) {
    for (const face of FACES) {
      await open(page, 'caption', size, query)
      if (face) await useFace(page, face)
      const at = `${atSize(size)}${query} in ${faceName(face)}`
      const broken = await page.evaluate(() => {
        const text = document.querySelector('.mb-bubble__text')!.firstChild as Text
        const found: string[] = []
        let at = 0
        for (const word of text.data.split(' ')) {
          const range = document.createRange()
          range.setStart(text, at)
          range.setEnd(text, at + word.length)
          const tops = new Set(
            [...range.getClientRects()].filter((r) => r.width >= 1).map((r) => Math.round(r.top)),
          )
          if (tops.size > 1) found.push(word)
          at += word.length + 1
        }
        return found
      })
      expect(broken, `${at}: words broken across lines`).toEqual([])
      await expect(page.locator('.mb-skip'), at).toBeVisible()
      expect(await textOnText(page, '.mb-caption'), `${at}: text on text`).toEqual([])
    }
  }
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
    window.mazebloomHud!.tweak({
      phase: 'lost',
      call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
    })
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
    const at = atSize(size)
    // (the docked sheet of a narrow screen lies in the tray, whatever the cell: see the docked tests)
    if (isNarrow(page)) continue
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
  await expect(off).toHaveAccessibleName(/Need 15 more dew/)
  // the docked sheet of a narrow screen prints no reason: the shell toasts it when the option is pressed
  if (isNarrow(page)) {
    await expect(off.locator('.mb-grow__note')).toBeHidden()
    return
  }
  await expect(off.locator('.mb-grow__note')).toBeVisible()
  await expect(off.locator('.mb-grow__note')).toHaveText('Need 15 more dew')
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
      // the eight are the game's own plants, every one of them, in the order of its data
      await expect(page.locator('.mb-plant .mb-card__name'), at).toHaveText(
        PLANT_IDS.map((id) => PLANTS[id].name),
      )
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

// ---------------------------------------------------------------------------------------------------
// The playing screen of the full game: goals, marks, the strip, the selection's two layouts, the slab
// ---------------------------------------------------------------------------------------------------

/** The platform's font, then each probe face. */
const FACES: (Probe | null)[] = [null, ...PROBES]
const faceName = (face: Probe | null): string => face?.family ?? "the platform's font"

for (const state of STATES.filter(hasField)) {
  test(`${state}: with the fullest tray the field keeps its floor on a small phone, in three fonts`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the small phone is a touch screen')
    for (const face of FACES) {
      await open(page, state, SMALL, '&tray=crowded')
      if (face) await useFace(page, face)
      const at = `360x640, crowded tray, ${faceName(face)}`
      await expect(page.locator('.mb-plant'), at).toHaveCount(8)
      const seen = await inspect(page)
      expect(seen.field.width, at).toBeGreaterThanOrEqual(340)
      expect(seen.field.height, at).toBeGreaterThanOrEqual(300)
      expectFits(seen, state, at, { ellipsis: face !== null })
    }
  })
}

test('four-species: the Call slab keeps its height and its one line, whatever the wave and the font', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    // the measure: the same tray with a wave of one burrow and one species, in the platform's font
    await open(page, 'calm', size)
    const calm = { slab: await boxOf(page, '.mb-call'), seen: await inspect(page) }
    await page.evaluate(async () => {
      const hud = window.mazebloomHud!
      hud.tweak({
        nextWave: [
          { insect: 'ant', name: 'Garden Ant', size: 0.5, count: 6, entrance: 1, traits: [], fresh: false },
        ],
      })
      await hud.frame()
      await hud.frame()
    })
    await expect(page.locator('.mb-chip'), atSize(size)).toHaveCount(1)
    const plainSlab = await boxOf(page, '.mb-call')
    expect(calm.slab.height, `${atSize(size)}: the slab is as high with two burrows as with one`).toBe(
      plainSlab.height,
    )

    for (const face of FACES) {
      await open(page, 'four-species', size)
      if (face) await useFace(page, face)
      const at = `${atSize(size)} in ${faceName(face)}`
      const line = await page.evaluate(() => {
        const out = (node: Element | null): boolean => !node || node.classList.contains('is-out')
        const box = (node: Element) => {
          const r = node.getBoundingClientRect()
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        }
        const count = (node: Element | null): number => (out(node) ? 0 : Number(node!.textContent))
        const chips = [...document.querySelectorAll('.mb-chip')]
        const more = document.querySelector('.mb-burrows')
        return {
          slab: box(document.querySelector('.mb-call')!),
          burrows: chips.length,
          chips: chips
            .filter((chip) => !out(chip))
            .map((chip) => ({
              box: box(chip),
              species: chip.querySelectorAll('.mb-chip__bugs').length,
              drawn: chip.querySelectorAll('.mb-chip__bugs:not(.is-out)').length,
              leftOut: count(chip.querySelector('.mb-chip__more')),
            })),
          more: out(more) ? null : { box: box(more!), text: more!.textContent ?? '' },
          moreCount: count(more),
        }
      })
      // the fixture's fullest wave: four burrows of four species
      expect(line.burrows, at).toBe(4)
      // every burrow is on the line or counted in the one "+N" chip
      expect(line.chips.length, `${at}: at least the first burrow has a chip`).toBeGreaterThanOrEqual(1)
      expect(line.chips.length + line.moreCount, `${at}: burrows shown and counted`).toBe(line.burrows)
      if (line.more) expect(line.more.text, at).toBe(`+${line.burrows - line.chips.length}`)
      for (const chip of line.chips) {
        // every species is drawn or counted in the chip's own "+N"
        expect(chip.drawn, `${at}: a chip draws a species`).toBeGreaterThanOrEqual(1)
        expect(chip.drawn + chip.leftOut, `${at}: species drawn and counted`).toBe(chip.species)
      }
      // one line, inside the slab: nothing wraps, nothing is cut off at its edge
      const parts = [...line.chips.map((chip) => chip.box), ...(line.more ? [line.more.box] : [])]
      for (const part of parts) {
        expect(part.left, `${at}: a chip leaves the slab on the left`).toBeGreaterThanOrEqual(line.slab.left)
        expect(part.right, `${at}: a chip leaves the slab on the right`).toBeLessThanOrEqual(line.slab.right)
        expect(part.top, `${at}: the chips stand on one line`).toBeCloseTo(parts[0]!.top, 0)
        expect(part.bottom, `${at}: the chips stand on one line`).toBeCloseTo(parts[0]!.bottom, 0)
        expect(part.bottom, at).toBeLessThanOrEqual(line.slab.bottom)
      }
      for (let i = 1; i < parts.length; i++) {
        expect(parts[i]!.left, `${at}: chips overlap`).toBeGreaterThanOrEqual(parts[i - 1]!.right)
      }
      // the slab, the bars and so the field are what they are with the plainest wave
      const slab = await boxOf(page, '.mb-call')
      expect(slab.height, `${at}: the slab's height`).toBe(calm.slab.height)
      const seen = await inspect(page)
      expect(bars(seen), `${at}: the bars`).toEqual(bars(calm.seen))
      expect(seen.field, `${at}: the field`).toEqual(calm.seen.field)
      expectFits(seen, 'four-species', at, { ellipsis: face !== null })
      // on the small phone the line has no room for four burrows: the rest are one "+N" chip
      if (size === EXTRA_MOBILE[0]) {
        expect(line.more, `${at}: the burrows that do not fit are one chip`).not.toBeNull()
        await expect(page.locator('.mb-burrows:not(.is-out)'), at).toHaveCount(1)
      }
    }
  }
})

test('the chips of the Call slab are drawings on the button, never tap targets', async ({ page }) => {
  await open(page, 'four-species')
  const call = page.locator('.mb-call')
  // no control inside the control, and the button says the whole wave, the parts left out included
  await expect(call.locator('button, a, [role="button"], [tabindex]')).toHaveCount(0)
  await expect(call).toHaveAccessibleName(/from burrow 4/)
  const chip = (await page.locator('.mb-chip[data-burrow="1"]').boundingBox())!
  await page.mouse.click(chip.x + chip.width / 2, chip.y + chip.height / 2)
  expect(await names(page)).toEqual(['call'])
})

const DARE = 'Win with 9 plants or fewer'
const openGoals: Goals = {
  crisp: { bites: 17, holding: true },
  dare: { kind: 'maxPlants', text: DARE, state: 'open', progress: '6/9', over: false },
  have: { win: false, crisp: false, dare: false },
}
const looks = (page: Page): Promise<(string | undefined)[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.mb-goal .mb-star')].map((star) => star.dataset.look),
  )

test('the top bar shows both goals without growing, and each star says its state by its shape', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    const at = atSize(size)
    await open(page, 'calm', size)
    await expect(page.locator('.mb-goals'), at).toBeHidden()
    const plain = await inspect(page)
    await open(page, 'goals', size)
    await expect(page.locator('.mb-goals'), at).toBeVisible()
    const seen = await inspect(page)
    expect(bars(seen), `${at}: the bars are the same size with the goals`).toEqual(bars(plain))
    expect(seen.field, `${at}: the field`).toEqual(plain.field)
    // the wave counter reads as it always did, and the goals stand inside the bar
    await expect(page.locator('.mb-top__wave'), at).toHaveText('Wave 10 / 12')
    const goals = await boxOf(page, '.mb-goals')
    expect(goals.y, at).toBeGreaterThanOrEqual(seen.top!.y)
    expect(goals.y + goals.height, at).toBeLessThanOrEqual(seen.top!.y + seen.top!.height)
    await expect(page.locator('.mb-goal--crisp'), at).toContainText('17')
    await expect(page.locator('.mb-goal--dare .mb-goal__count'), at).toHaveText('6/9')
    await expect(page.locator('.mb-goal--dare .mb-goal__what canvas'), at).toBeVisible()
    expect(await looks(page), at).toEqual(['empty', 'empty'])
  }

  // empty, earned, lost: three drawings, so no state is told by a colour alone
  const drawing = (): Promise<string> =>
    page.evaluate(() =>
      document.querySelector<HTMLCanvasElement>('.mb-goal--dare .mb-star canvas')!.toDataURL(),
    )
  const setGoals = (goals: Goals): Promise<void> =>
    page.evaluate(async (next) => {
      window.mazebloomHud!.tweak({ goals: next })
      await window.mazebloomHud!.frame()
    }, goals)
  const empty = await drawing()
  await setGoals({ ...openGoals, dare: { ...openGoals.dare, state: 'earned' } })
  expect(await looks(page)).toEqual(['empty', 'filled'])
  const filled = await drawing()
  await setGoals({
    ...openGoals,
    crisp: { bites: 17, holding: false },
    dare: { ...openGoals.dare, state: 'broken', progress: '10/9' },
  })
  expect(await looks(page)).toEqual(['cracked', 'cracked'])
  const cracked = await drawing()
  expect(new Set([empty, filled, cracked]).size).toBe(3)
  // a star the save already holds stays gold whatever this run does
  await setGoals({
    ...openGoals,
    crisp: { bites: 17, holding: false },
    have: { win: true, crisp: true, dare: false },
  })
  expect(await looks(page)).toEqual(['filled', 'empty'])
  // over the limit while it can still be put right: the count is marked, by more than a colour
  await setGoals({ ...openGoals, dare: { ...openGoals.dare, progress: '10/9', over: true } })
  await expect(page.locator('.mb-goal--dare')).toHaveClass(/is-over/)
  const ring = await page.evaluate(
    () => getComputedStyle(document.querySelector('.mb-goal--dare .mb-goal__count')!).boxShadow,
  )
  expect(ring).not.toBe('none')
  await expect(page.locator('.mb-top__where')).toHaveAccessibleName(/10\/9, over the limit, open\./)
})

test('the wave counter is a second door to the pause sheet', async ({ page }, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'goals', size)
    const at = atSize(size)
    // one button of 44 px or more: where the player is, the goals in words, and what a press shows
    const where = page.getByRole('button', { name: /Twin Burrows, wave 10 of 12\./ })
    await expect(where, at).toHaveAccessibleName(
      `1-2 Twin Burrows, wave 10 of 12. Goals: 17 bites left, open; ${DARE}, 6/9, open. Show the next wave`,
    )
    const wave = (await page.locator('.mb-top__wave').boundingBox())!
    await page.mouse.click(wave.x + wave.width / 2, wave.y + wave.height / 2)
    expect(await names(page), at).toEqual(['togglePause'])
    // the round button keeps the word "Pause" to itself
    await expect(page.getByRole('button', { name: /pause/i }), at).toHaveCount(1)
    expect((await inspect(page)).small, `${at}: controls under 44 px`).toEqual([])
  }
})

test('a star that changes its shape jumps once, and holds still under reduced motion', async ({ page }) => {
  await recordAnimations(page)
  const crack = (): Promise<void> =>
    page.evaluate(async () => {
      const hud = window.mazebloomHud!
      hud.tweak({
        goals: {
          crisp: { bites: 17, holding: false },
          dare: {
            kind: 'maxPlants',
            text: 'Win with 9 plants or fewer',
            state: 'open',
            progress: '6/9',
            over: false,
          },
          have: { win: false, crisp: false, dare: false },
        },
      })
      await hud.frame()
      await hud.frame()
    })
  await open(page, 'goals')
  // nothing jumps when the goals first show
  expect(await played(page)).toEqual([])
  await crack()
  expect(await looks(page)).toEqual(['cracked', 'empty'])
  expect((await played(page)).filter((p) => p.includes('mb-star'))).toHaveLength(1)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 'goals')
  await crack()
  expect(await looks(page)).toEqual(['cracked', 'empty'])
  expect(await played(page)).toEqual([])
})

test('a new tray item wears a "new" tag, in words too, and stays one tap target', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'goals', size)
    const at = atSize(size)
    const fresh = page.locator('.mb-plant[data-plant="gumweed"]')
    await expect(fresh.locator('.mb-new'), at).toBeVisible()
    await expect(fresh, at).toHaveAccessibleName(/, new$/)
    await expect(page.locator('.mb-plant .mb-new:visible'), at).toHaveCount(1)
    await expect(page.locator('.mb-bonus[data-bonus="fire"] .mb-new'), at).toBeVisible()
    await expect(page.locator('.mb-bonus[data-bonus="fire"]'), at).toHaveAccessibleName(/, new$/)
    await expect(page.locator('.mb-bonus[data-bonus="spray"] .mb-new'), at).toBeHidden()
    // a species met for the first time is marked on its chip, and the button says so
    await expect(page.locator('.mb-chip[data-burrow="1"] .mb-chip__new'), at).toBeVisible()
    await expect(page.locator('.mb-call'), at).toHaveAccessibleName(
      /2 Shield Bug \(armoured\) from burrow 1, new/,
    )
    // No tray card holds a second tap target
    await expect(
      page.locator('.mb-tray button').locator('button, a, [role="button"], [tabindex]'),
      at,
    ).toHaveCount(0)
    // the tag is a drawing on the card, inside the tray, and a press on it is a press on the card
    const tag = await boxOf(page, '.mb-plant[data-plant="gumweed"] .mb-new')
    const tray = await boxOf(page, '.mb-tray')
    expect(tag.y, at).toBeGreaterThanOrEqual(tray.y)
    expect(tag.x + tag.width, at).toBeLessThanOrEqual(tray.x + tray.width)
    const hit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('data-plant') ?? null,
      { x: tag.x + tag.width / 2, y: tag.y + tag.height - 2 },
    )
    expect(hit, `${at}: the tag lets the press through to its card`).toBe('gumweed')
  }
})

test('whatever would break the Dare wears the cracked star, and says so in words', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const query of ['', '&tray=crowded']) {
      await open(page, 'goals-broken', size, query)
      const at = `${atSize(size)}${query}`
      expect(await looks(page), at).toEqual(['cracked', 'cracked'])
      const cards = await page.locator('.mb-plant').count()
      await expect(page.locator('.mb-plant .mb-crack:visible'), at).toHaveCount(cards)
      await expect(page.locator('.mb-call .mb-crack'), at).toBeVisible()
      await expect(page.locator('.mb-call'), at).toHaveAccessibleName(/breaks the Dare/)
      await expect(page.locator('.mb-plant').first(), at).toHaveAccessibleName(/breaks the Dare/)
      // a bonus that would break it wears the mark too, and says so; the others wear nothing
      await expect(page.locator('.mb-bonus .mb-crack:visible'), at).toHaveCount(1)
      await expect(page.locator('.mb-bonus[data-bonus="spray"] .mb-crack'), at).toBeVisible()
      await expect(page.locator('.mb-bonus[data-bonus="spray"]'), at).toHaveAccessibleName(/breaks the Dare/)
      await expect(page.locator('.mb-bonus[data-bonus="fire"]'), at).not.toHaveAccessibleName(
        /breaks the Dare/,
      )
      // a mark covers no part of another control's middle: every control is still pressable there
      const covered = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.mb-tray button')]
          .filter((node) => {
            const r = node.getBoundingClientRect()
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            return hit === null || !node.contains(hit)
          })
          .map((node) => node.dataset.plant ?? node.dataset.bonus ?? node.className),
      )
      expect(covered, `${at}: controls with something on top`).toEqual([])
    }
  }
})

test('the description strip says what is in hand, over the field, and moves nothing', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    const at = atSize(size)
    await open(page, 'calm', size)
    const plain = await inspect(page)
    await open(page, 'hint', size)
    const strip = page.locator('.mb-strip')
    await expect(strip, at).toHaveAttribute('data-kind', 'hint')
    await expect(strip, at).toHaveAttribute('role', 'status')
    await expect(strip.locator('.mb-strip__title'), at).toHaveText('Lancegrass, Piercer')
    await expect(strip.locator('.mb-strip__text'), at).toContainText('Thrusts a blade')
    // the padlock belongs to the other strip
    await expect(strip.locator('.mb-lock'), at).toBeHidden()
    const seen = await inspect(page)
    expect(bars(seen), `${at}: the bars`).toEqual(bars(plain))
    expect(seen.field, `${at}: the field`).toEqual(plain.field)
    // it lies inside the field, along its bottom edge, and the field under it still takes the pointer
    const box = await boxOf(page, '.mb-strip')
    const field = seen.field
    expect(box.x, at).toBeGreaterThanOrEqual(field.x)
    expect(box.x + box.width, at).toBeLessThanOrEqual(field.x + field.width + 0.5)
    expect(box.y, at).toBeGreaterThan(field.y + field.height / 2)
    expect(box.y + box.height, at).toBeLessThanOrEqual(field.y + field.height)
    const over = await page.evaluate(({ x, y }) => window.mazebloomHud!.hud.isOverUi(x, y), {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    })
    expect(over, `${at}: the strip takes no pointer events`).toBe(false)

    // the longest words and a wider font change nothing about its height
    for (const face of FACES) {
      await open(page, 'hint', size)
      await page.evaluate(async () => {
        const hud = window.mazebloomHud!
        hud.tweak({
          hint: {
            title: 'A plant with a far longer name than any in the garden, Role of many words',
            text: 'It does a great many things, and each of them takes a clause to say. '.repeat(4),
          },
        })
        await hud.frame()
        await hud.frame()
      })
      if (face) await useFace(page, face)
      const long = await boxOf(page, '.mb-strip')
      expect(long.height, `${at} in ${faceName(face)}: the strip's height`).toBe(box.height)
      expect(long.x, at).toBeGreaterThanOrEqual(field.x)
      expect(long.x + long.width, at).toBeLessThanOrEqual(field.x + field.width + 0.5)
      expect((await inspect(page)).outside, `${at} in ${faceName(face)}: parts outside the viewport`).toEqual(
        [],
      )
    }
  }
})

test('a toast stands clear of the strip, and a tutorial caption takes its place', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'hint', size)
    const at = atSize(size)
    await page.evaluate(async () => {
      const hud = window.mazebloomHud!
      hud.tweak({ toast: { id: 5, text: 'Not enough dew', tone: 'warn' } })
      await hud.frame()
      await hud.frame()
      const oneShots = document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
      await Promise.all(oneShots.map((a) => a.finished))
    })
    await expect(page.locator('.mb-toast'), at).toBeVisible()
    const toast = await boxOf(page, '.mb-toast')
    const strip = await boxOf(page, '.mb-strip')
    const apart =
      toast.y + toast.height <= strip.y ||
      toast.y >= strip.y + strip.height ||
      toast.x + toast.width <= strip.x ||
      toast.x >= strip.x + strip.width
    expect(apart, `${at}: the toast lies on the strip`).toBe(true)
    expect((await inspect(page)).outside, at).toEqual([])
  }
  await page.evaluate(async () => {
    const hud = window.mazebloomHud!
    hud.tweak({ caption: { id: 2, text: 'Plant it by the trail.', target: null, canSkip: false } })
    await hud.frame()
  })
  await expect(page.locator('.mb-bubble')).toBeVisible()
  await expect(page.locator('.mb-strip')).toBeHidden()
})

const SELECTIONS = [
  'selection',
  'selection-wall',
  'selection-upgrade',
  'selection-upgrade-wave',
  'selection-grow-wave',
  'selection-undo',
  'selection-dare-wave',
  'selection-dare-upgrade',
  'selection-capped',
] as const satisfies readonly StateId[]

test('the docked sheet is the same box as the plant rows, never taller, and holds no sentence', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the docked sheet is the narrow layout')
  for (const size of sizesFor(testInfo.project.name)) {
    for (const query of ['', '&tray=crowded']) {
      await open(page, 'calm', size, query)
      const plain = await inspect(page)
      const rows = await boxOf(page, '.mb-tray__plants')
      // every selection, and a wall with the most grow options the row holds: seven controls
      const shown: [StateId, string][] = [
        ...SELECTIONS.map((state): [StateId, string] => [state, '']),
        ['selection-wall', '&grow=5'],
        ['selection-grow-wave', '&grow=5'],
      ]
      for (const [state, grow] of shown) {
        await open(page, state, size, query + grow)
        const at = `${state} ${atSize(size)}${query}${grow}`
        const sheet = page.locator('.mb-sel')
        if (!isNarrow(page)) {
          await expect(sheet, at).toHaveAttribute('data-mode', 'float')
          continue
        }
        await expect(sheet, at).toHaveAttribute('data-mode', 'dock')
        const box = await boxOf(page, '.mb-sel')
        for (const side of ['x', 'y', 'width', 'height'] as const) {
          expect(box[side], `${at}: the sheet's ${side}`).toBeCloseTo(rows[side], 0)
        }
        // the plant rows give way to it, and nothing else moves: the tray, the bars and the field
        await expect(page.locator('.mb-plant').first(), at).toBeHidden()
        const seen = await inspect(page)
        expect(bars(seen), `${at}: the bars`).toEqual(bars(plain))
        expect(seen.field, `${at}: the field`).toEqual(plain.field)
        // at most seven controls, each a thumb wide and high, none on top of another
        const controls = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.mb-sel button')]
            .filter((node) => node.checkVisibility({ visibilityProperty: true }))
            .map((node) => {
              const r = node.getBoundingClientRect()
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
              return {
                name: node.className,
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                reachable: hit !== null && node.contains(hit),
              }
            }),
        )
        expect(controls.length, `${at}: controls`).toBeGreaterThanOrEqual(2)
        expect(controls.length, `${at}: controls`).toBeLessThanOrEqual(7)
        if (grow) expect(controls.length, `${at}: the icon, five options and Sell`).toBe(7)
        controls.forEach((c, i) => {
          expect(c.right - c.left, `${at}: ${c.name} width`).toBeGreaterThanOrEqual(43.5)
          expect(c.bottom - c.top, `${at}: ${c.name} height`).toBeGreaterThanOrEqual(43.5)
          expect(c.reachable, `${at}: ${c.name} can be pressed`).toBe(true)
          expect(c.left, `${at}: ${c.name} inside the sheet`).toBeGreaterThanOrEqual(box.x - 0.5)
          expect(c.right, `${at}: ${c.name} inside the sheet`).toBeLessThanOrEqual(box.x + box.width + 0.5)
          expect(c.top, `${at}: ${c.name} inside the sheet`).toBeGreaterThanOrEqual(box.y - 0.5)
          expect(c.bottom, `${at}: ${c.name} inside the sheet`).toBeLessThanOrEqual(box.y + box.height + 4)
          if (i > 0)
            expect(c.left, `${at}: ${c.name} overlaps`).toBeGreaterThanOrEqual(controls[i - 1]!.right)
        })
        // no sentence: the words are in the controls' names, the strip and the shell's toast
        for (const part of ['name', 'blurb', 'note', 'upwords', 'final', 'stats', 'close']) {
          await expect(page.locator(`.mb-sel__${part}`), `${at}: ${part}`).toBeHidden()
        }
        // the bonuses and the Call button under it are still in reach
        const below = await page.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>('.mb-bonus, .mb-call')].filter((node) => {
              const r = node.getBoundingClientRect()
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
              return hit === null || !node.contains(hit)
            }).length,
        )
        expect(below, `${at}: tray controls under the sheet`).toBe(0)
      }
    }
  }
})

test('the docked sheet has the same controls by the same names, and a switched-off one reports its press', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the docked sheet is the narrow layout')
  await open(page, 'selection-wall', SMALL)
  await expect(page.getByRole('group', { name: 'Bramblet, Wall' })).toBeVisible()
  await expect(page.locator('.mb-grow:visible')).toHaveCount(3)
  // no Close on the sheet: a tap on the field ends the selection
  await expect(page.locator('.mb-sel__close')).toBeHidden()
  const off = page.locator('.mb-grow[data-grow="gumweed"]')
  await expect(off).toHaveAttribute('aria-disabled', 'true')
  await expect(off).toHaveAccessibleName(/Need 15 more dew/)
  // each option shows its plant and its price, the switched-off one too
  await expect(off.locator('.mb-cost')).toBeVisible()
  await expect(off.locator('.mb-grow__note')).toBeHidden()
  await tapMiddle(page, '.mb-grow[data-grow="gumweed"]')
  await page.locator('.mb-grow[data-grow="lancegrass"]').tap()
  await page.getByRole('button', { name: 'Sell for 10 dew' }).tap()
  await page.getByRole('button', { name: 'About Bramblet' }).tap()
  expect(await log(page)).toEqual([
    { name: 'grow', args: [7, 'gumweed'] },
    { name: 'grow', args: [7, 'lancegrass'] },
    { name: 'sell', args: [7] },
    { name: 'inspectSelection', args: [] },
  ])
})

test('a wall with more grow options than the docked row holds keeps the floating panel', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'selection-many', size)
    await expect(page.locator('.mb-sel'), atSize(size)).toHaveAttribute('data-mode', 'float')
    await expect(page.locator('.mb-grow:visible'), atSize(size)).toHaveCount(7)
  }
})

/** The selected plant's cell on the review page, from the query and the field (as the backdrop draws it). */
const plantCell = (page: Page): Promise<{ left: number; right: number; top: number; bottom: number }> =>
  page.evaluate(() => {
    const field = window.mazebloomHud!.hud.fieldRect()
    const params = new URLSearchParams(location.search)
    const x = Math.round(field.x + field.width * Number(params.get('ax') ?? 0.5))
    const y = Math.round(field.y + field.height * Number(params.get('ay') ?? 0.42))
    const half = window.mazebloomHud!.cell() / 2
    return { left: x - half, right: x + half, top: y - half, bottom: y + half }
  })

test("the padlock's words show wherever a padlock shows", async ({ page }, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const state of ['selection-upgrade-wave', 'selection-grow-wave'] as const) {
      const button = state === 'selection-upgrade-wave' ? '.mb-upgrade' : '.mb-grow[data-grow="lancegrass"]'
      // the plant in the first row of the bed, in the middle, and in the last row
      for (const ay of [0.03, 0.5, 0.97]) {
        await open(page, state, size, `&ax=0.5&ay=${ay}`)
        const at = `${state} ${atSize(size)} plant at ${ay}`
        await expect(page.locator(`${button} .mb-lock`), at).toBeVisible()
        await expect(page.locator(button), at).toHaveAccessibleName(new RegExp(`${FINAL_NOTE}$`))
        const strip = page.locator('.mb-strip')
        if (!isNarrow(page)) {
          // the floating panel prints them under its controls
          await expect(page.locator('.mb-sel__final'), at).toHaveText(FINAL_NOTE)
          await expect(page.locator('.mb-sel__final .mb-lock'), at).toBeVisible()
          await expect(strip, at).toBeHidden()
          continue
        }
        // the docked sheet holds no sentence: a strip in the description strip's place says them
        await expect(page.locator('.mb-sel__final'), at).toBeHidden()
        await expect(strip, at).toHaveAttribute('data-kind', 'final')
        await expect(strip, at).toHaveText(FINAL_NOTE)
        await expect(strip.locator('.mb-lock'), at).toBeVisible()
        const box = await boxOf(page, '.mb-strip')
        const cell = await plantCell(page)
        const field = await page.evaluate(() => window.mazebloomHud!.hud.fieldRect())
        // inside the field, one line high, and never on the plant it is about (shadow included)
        expect(box.y, at).toBeGreaterThanOrEqual(field.y)
        expect(box.y + box.height, at).toBeLessThanOrEqual(field.y + field.height)
        expect(box.x, at).toBeGreaterThanOrEqual(field.x)
        expect(box.x + box.width, at).toBeLessThanOrEqual(field.x + field.width)
        expect(box.height, `${at}: one line`).toBeLessThan(40)
        const onPlant =
          box.x < cell.right &&
          box.x + box.width > cell.left &&
          box.y < cell.bottom &&
          box.y + box.height + 3 > cell.top
        expect(onPlant, `${at}: the strip lies on the selected plant`).toBe(false)
        // directly above the sheet, unless the plant stands there
        await expect(strip, at).toHaveAttribute('data-dock', ay > 0.9 ? 'top' : 'bottom')
        const over = await page.evaluate(({ x, y }) => window.mazebloomHud!.hud.isOverUi(x, y), {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
        })
        expect(over, `${at}: the strip takes no pointer events`).toBe(false)
      }
    }
    // in calm a purchase can be taken back: no padlock, no words, in either layout
    await open(page, 'selection-upgrade', size)
    const at = `selection-upgrade ${atSize(size)}`
    await expect(page.locator('.mb-upgrade'), at).toBeVisible()
    await expect(page.locator('.mb-sel .mb-lock:visible'), at).toHaveCount(0)
    await expect(page.locator('.mb-sel__final'), at).toBeHidden()
    await expect(page.locator('.mb-strip'), at).toBeHidden()
    await expect(page.locator('.mb-upgrade'), at).not.toHaveAccessibleName(new RegExp(FINAL_NOTE))
  }
})

test("the padlock's strip keeps one line in a wider font", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the strip belongs to the docked sheet')
  for (const face of PROBES) {
    await open(page, 'selection-upgrade-wave', SMALL)
    const plain = await boxOf(page, '.mb-strip')
    await useFace(page, face)
    const probed = await boxOf(page, '.mb-strip')
    expect(probed.height, face.family).toBe(plain.height)
    expect((await inspect(page)).outside, face.family).toEqual([])
  }
})

test('the floating panel stands inside the stage, under the top bar, with everything it prints', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const state of ['selection-upgrade-wave', 'selection-grow-wave', 'selection-undo'] as const) {
      for (const ay of [0.1, 0.5, 0.9]) {
        await open(page, state, size, `&ax=0.5&ay=${ay}`)
        if (isNarrow(page)) continue
        const at = `${state} ${atSize(size)} plant at ${ay}`
        const panel = await boxOf(page, '.mb-sel')
        const top = await boxOf(page, '.mb-top')
        expect(panel.y, `${at}: the panel lies on the top bar`).toBeGreaterThanOrEqual(top.y + top.height)
        const cell = await plantCell(page)
        const onPlant =
          panel.x < cell.right &&
          panel.x + panel.width > cell.left &&
          panel.y < cell.bottom &&
          panel.y + panel.height + 5 > cell.top
        expect(onPlant, `${at}: the panel covers the plant`).toBe(false)
      }
    }
  }
})

test('Upgrade buys with one press, shows its tier, and the plant icon opens the card', async ({ page }) => {
  await open(page, 'selection-upgrade')
  const upgrade = page.locator('.mb-upgrade')
  await expect(upgrade).toHaveAccessibleName(/^Upgrade to tier 2 for \d+ dew\./)
  await expect(upgrade).toContainText('Upgrade')
  await expect(upgrade.locator('.mb-upgrade__icon canvas')).toBeVisible()
  await expect(upgrade).toBeEnabled()
  // tier 1 of 3: two tiers still to buy, drawn as open rings, not by a colour
  await expect(page.locator('.mb-sel__icon .mb-tier__pip')).toHaveCount(2)
  await expect(page.locator('.mb-sel__icon .mb-tier__pip.is-open')).toHaveCount(2)
  await upgrade.click()
  await page.getByRole('button', { name: /^About Lancegrass, Tier 1 of 3/ }).click()
  // (a mouse on the button also asks for the preview: see the next test)
  expect((await log(page)).filter((e) => e.name === 'upgrade')).toEqual([{ name: 'upgrade', args: [3] }])
  expect((await names(page)).filter((n) => n === 'upgrade' || n === 'inspectSelection')).toEqual([
    'upgrade',
    'inspectSelection',
  ])

  // tier 2 under fire: one pip filled, the timer of its status, the seconds left
  await open(page, 'selection-upgrade-wave')
  await expect(page.locator('.mb-sel__icon .mb-tier__pip.is-full')).toHaveCount(1)
  await expect(page.locator('.mb-sel__icon .mb-tier__pip.is-open')).toHaveCount(1)
  const status = page.locator('.mb-status[data-status="rooting"]')
  await expect(status).toBeVisible()
  await expect(status.locator('svg')).toBeVisible()
  await expect(status).toContainText('3s')
  await expect(page.locator('.mb-upgrade')).toHaveAccessibleName(/^Upgrade to tier 3 /)
  if (!isNarrow(page)) {
    await expect(page.locator('.mb-sel__tier')).toHaveText('Tier 2 of 3')
    await expect(status).toContainText('Rooting')
    // what the tier adds, and each number it changes behind an arrow
    await expect(page.locator('.mb-sel__perk')).not.toBeEmpty()
    await expect(page.locator('.mb-statline__next:visible').first()).toContainText('→')
  }

  // a wall has no tiers: no pips, no Upgrade
  await open(page, 'selection-wall')
  await expect(page.locator('.mb-tier__pip')).toHaveCount(0)
  await expect(page.locator('.mb-upgrade')).toBeHidden()
})

test('the cells an upgrade would add are previewed while the mouse or the keyboard is on it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'hover and keyboard focus')
  await open(page, 'selection-upgrade')
  const previews = async (): Promise<unknown[]> =>
    (await log(page)).filter((e) => e.name === 'previewUpgrade').map((e) => e.args[0])
  await page.locator('.mb-upgrade').hover()
  expect(await previews()).toEqual([3])
  await page.mouse.move(5, 300)
  expect(await previews()).toEqual([3, null])
  await page.locator('.mb-sel__icon').focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('.mb-upgrade')).toBeFocused()
  expect(await previews()).toEqual([3, null, 3])
  await page.keyboard.press('Tab')
  expect(await previews()).toEqual([3, null, 3, null])
})

test('an undo reads "Undo", with its own glyph, and a sale reads "Sell"', async ({ page }) => {
  await open(page, 'selection-undo')
  const sell = page.locator('.mb-sell')
  await expect(sell).toHaveAttribute('data-undo', '')
  await expect(sell.locator('.mb-sell__word')).toHaveText('Undo')
  await expect(sell).toHaveAccessibleName('Undo for 50 dew')
  await expect(sell).toHaveAccessibleDescription(/\S/)
  // not only another word: the arrow that takes a purchase back, in the trowel's place
  await expect(sell.locator('.mb-sell__glyph svg')).toBeVisible()
  await expect(sell.locator('.mb-sell__glyph canvas')).toBeHidden()
  await expect(sell.locator('.mb-cost')).toHaveText('+50')
  await sell.click()
  expect((await names(page)).filter((n) => n === 'sell')).toEqual(['sell'])
  if (!isNarrow(page)) await expect(page.locator('.mb-sel__note')).not.toBeEmpty()

  await open(page, 'selection-upgrade')
  await expect(sell).not.toHaveAttribute('data-undo')
  await expect(sell.locator('.mb-sell__word')).toHaveText('Sell')
  await expect(sell.locator('.mb-sell__glyph canvas')).toBeVisible()
  await expect(sell.locator('.mb-sell__glyph svg')).toBeHidden()
})

test('the keyboard reaches every new control, each with a focus ring, and focus returns from the pause sheet', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  const ring = (): Promise<{ on: string; ring: boolean }> =>
    page.evaluate(() => {
      const node = document.activeElement as HTMLElement
      const style = getComputedStyle(node)
      const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2
      return { on: node.className, ring: node.matches(':focus-visible') && outlined }
    })

  // Tab reaches Upgrade and Sell in the floating panel, in reading order
  await open(page, 'selection-upgrade')
  await page.locator('.mb-sel__close').focus()
  const order: string[] = []
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab')
    const now = await ring()
    expect(now.ring, `${now.on}: a visible focus ring`).toBe(true)
    order.push(now.on.split(' ').find((name) => /^mb-(sel__icon|upgrade|sell)$/.test(name)) ?? now.on)
  }
  expect(order).toEqual(['mb-sel__icon', 'mb-upgrade', 'mb-sell'])
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  expect((await names(page)).filter((n) => n === 'upgrade')).toEqual(['upgrade'])

  // grow options are in the same order, between the icon and Sell
  await open(page, 'selection-grow-wave')
  await page.locator('.mb-sel__icon').focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('.mb-grow[data-grow="lancegrass"]')).toBeFocused()
  expect((await ring()).ring).toBe(true)

  // the wave counter: the first stop of the playing screen, opened with Enter
  await open(page, 'goals')
  await page.keyboard.press('Tab')
  const where = page.locator('.mb-top__where')
  await expect(where).toBeFocused()
  expect((await ring()).ring).toBe(true)
  await page.keyboard.press('Enter')
  expect(await names(page)).toEqual(['togglePause'])
  // the sheet opens (the review page's handlers only log, so the state is switched by hand) ...
  const show = (state: StateId): Promise<void> =>
    page.evaluate(async (next) => {
      window.mazebloomHud!.show(next)
      await window.mazebloomHud!.frame()
      await window.mazebloomHud!.frame()
    }, state)
  await show('paused')
  await expect(page.locator('.mb-paused').getByRole('button', { name: 'Resume' })).toBeFocused()
  // ... and when it closes, the focus is back on the control that opened it
  await show('goals')
  await expect(where).toBeFocused()
})

test('the docked row keeps every control whole in a wider font, with all seven controls too', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the docked sheet is the narrow layout')
  const rows: [StateId, string][] = [
    ['selection-grow-wave', '&grow=5'],
    ['selection-wall', '&grow=5'],
    ['selection-upgrade-wave', ''],
    ['selection-undo', ''],
  ]
  for (const query of ['', '&tray=crowded']) {
    for (const [state, grow] of rows) {
      for (const face of PROBES) {
        await open(page, state, SMALL, query + grow)
        await useFace(page, face)
        const at = `${state}${grow}${query} in ${face.family}`
        await expect(page.locator('.mb-sel'), at).toHaveAttribute('data-mode', 'dock')
        const seen = await page.evaluate(() => {
          const sheet = document.querySelector('.mb-sel')!.getBoundingClientRect()
          const spilled: string[] = []
          const small: string[] = []
          const outside: string[] = []
          for (const node of document.querySelectorAll<HTMLElement>('.mb-sel button')) {
            if (!node.checkVisibility({ visibilityProperty: true })) continue
            const r = node.getBoundingClientRect()
            if (r.width < 43.5 || r.height < 43.5) small.push(node.className)
            if (r.left < sheet.left - 0.5 || r.right > sheet.right + 0.5) outside.push(node.className)
            if (node.scrollWidth > node.clientWidth + 1) spilled.push(node.className)
            // and nothing it shows reaches past its sides (a price too long for the button)
            for (const part of node.querySelectorAll('*')) {
              if (!part.checkVisibility({ visibilityProperty: true })) continue
              const p = part.getBoundingClientRect()
              if (p.width > 0 && (p.left < r.left - 0.5 || p.right > r.right + 0.5)) {
                spilled.push(`${node.className} > ${part.className}`)
              }
            }
          }
          return { spilled, small, outside }
        })
        expect(seen, at).toEqual({ spilled: [], small: [], outside: [] })
      }
    }
  }
})

test('two burrows of four species are two chips on a small phone, each ending in "+N", in three fonts', async ({
  page,
}, testInfo) => {
  // The game's fullest wave on its own fixture definitions (src/game/testkit.ts, FOUR_SPECIES), on the
  // tray that level has: the Call slab beside two bonuses, the narrowest slab there is.
  test.skip(testInfo.project.name !== 'mobile', 'the small phone is a touch screen')
  for (const face of FACES) {
    await open(page, 'calm', SMALL)
    await page.evaluate(async () => {
      const hud = window.mazebloomHud!
      const species = [
        { insect: 'ant', name: 'Garden Ant', size: 0.5, traits: [] },
        { insect: 'rove', name: 'Rove Beetle', size: 0.55, traits: [] },
        { insect: 'shield', name: 'Shield Bug', size: 0.6, traits: ['armoured'] },
        { insect: 'aphid', name: 'Aphid', size: 0.3, traits: [] },
      ] as const
      hud.tweak({
        nextWave: [1, 2].flatMap((entrance) =>
          species.map((s) => ({ ...s, traits: [...s.traits], count: 1, entrance, fresh: false })),
        ),
      })
      await hud.frame()
      await hud.frame()
    })
    if (face) await useFace(page, face)
    const at = `360x640 in ${faceName(face)}`
    const chips = page.locator('.mb-chip:not(.is-out)')
    await expect(chips, at).toHaveCount(2)
    await expect(page.locator('.mb-burrows:not(.is-out)'), at).toHaveCount(0)
    for (const chip of await chips.all()) {
      await expect(chip.locator('.mb-chip__more:not(.is-out)'), at).toHaveText(/^\+[123]$/)
      // one line: as high as a chip is, inside the slab
      const box = (await chip.boundingBox())!
      const slab = await boxOf(page, '.mb-call')
      expect(box.height, at).toBeLessThanOrEqual(24)
      expect(box.x, at).toBeGreaterThanOrEqual(slab.x)
      expect(box.x + box.width, at).toBeLessThanOrEqual(slab.x + slab.width)
    }
  }
})

// ---------------------------------------------------------------------------------------------------
// The sheets and screens of the full game: the pause sheet's wave, the arrival card, the Field guide,
// the settings, the level select by area, the result's three stars
// ---------------------------------------------------------------------------------------------------

/** Switches the review page to another state and waits until it is drawn. */
const show = (page: Page, state: StateId): Promise<void> =>
  page.evaluate(async (next) => {
    window.mazebloomHud!.show(next)
    await window.mazebloomHud!.frame()
    await window.mazebloomHud!.frame()
  }, state)

/** Counts the Escape key presses that reach the window's own listeners, where the shell listens. */
async function countEscapes(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const w = window as unknown as { escapes: number }
    w.escapes = 0
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') w.escapes++
    })
  })
  return () => page.evaluate(() => (window as unknown as { escapes: number }).escapes)
}

for (const state of OVER_MENU) {
  test(`${state}: the level select and what lies over it fit in three fonts`, async ({ page }, testInfo) => {
    for (const size of sizesFor(testInfo.project.name)) {
      for (const face of FACES) {
        await open(page, state, size)
        if (face) await useFace(page, face)
        const at = `${atSize(size)} in ${faceName(face)}`
        await expect(page.locator(KEY[state]), at).toBeVisible()
        expectFits(await inspect(page), state, at, { ellipsis: face !== null })
      }
    }
  })
}

test('the pause sheet lists every group of the next wave, with its traits in words, and no row is a button', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'paused-wave-list', size)
    const at = atSize(size)
    const sheet = page.getByRole('dialog', { name: 'Paused' })
    // the fullest wave of the review page: four burrows, four species each, one row a group
    await expect(sheet.getByRole('listitem'), at).toHaveCount(16)
    await expect(sheet.locator('.mb-wavelist button'), at).toHaveCount(0)
    // a trait is a glyph and its word; the "new" mark is said in words
    const shield = sheet.getByRole('listitem', { name: /^3 Shield Bug \(armoured\) from burrow 1, new$/ })
    await expect(shield, at).toHaveCount(1)
    await expect(shield.locator('.mb-trait'), at).toHaveText('Armoured')
    await expect(shield.locator('.mb-new'), at).toBeVisible()
    await expect(sheet.locator('.mb-waverow__burrow').last(), at).toHaveText('4')
    // the goals in words, and the Dare's sentence, which the top bar never prints
    await expect(sheet.locator('.mb-aim--crisp'), at).toContainText('17 bites left')
    await expect(sheet.locator('.mb-aim--dare'), at).toContainText(DARE)
    await expect(sheet.locator('.mb-aim--dare .mb-aim__count'), at).toHaveText('6/9')
    // a long wave scrolls inside the sheet: Resume and the rest stay in view
    for (const name of ['Resume', 'Restart', 'Menu', 'Field guide', 'Settings']) {
      await expect(sheet.getByRole('button', { name }), `${at}: ${name}`).toBeInViewport()
    }
  }
  // no goals while the stars card is unseen; and the last wave leaves nothing to list
  await show(page, 'paused')
  await expect(page.locator('.mb-aims')).toBeHidden()
  await page.evaluate(() => window.mazebloomHud!.tweak({ nextWave: null }))
  await expect(page.locator('.mb-wavelist__none')).toHaveText(NO_WAVE_TEXT)
  await expect(page.locator('.mb-wavelist li')).toHaveCount(0)
})

test('the pause sheet and the level select open the Field guide and the settings', async ({ page }) => {
  await open(page, 'paused')
  const sheet = page.getByRole('dialog', { name: 'Paused' })
  await sheet.getByRole('button', { name: 'Field guide' }).click()
  await sheet.getByRole('button', { name: 'Settings' }).click()
  expect(await names(page)).toEqual(['openGuide', 'openSettings'])
  // (a fresh page: the log starts again)
  await open(page, 'menu')
  await page.getByRole('button', { name: 'Field guide' }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  expect(await names(page)).toEqual(['openGuide', 'openSettings'])
})

test('an arrival card has one button that leads on, says what the thing is, and Escape closes it', async ({
  page,
}) => {
  await open(page, 'arrival')
  const escapes = await countEscapes(page)
  const card = page.getByRole('dialog', { name: 'New bug: Shield Bug' })
  await expect(card).toBeVisible()
  await expect(card.locator('.mb-arrival__counter')).toHaveText('1 of 3')
  await expect(card.locator('.mb-trait')).toHaveText('Armoured')
  await expect(card.locator('.mb-arrival__line').first()).not.toBeEmpty()
  // the field beneath is out of reach, and the card's button has the focus
  await expect(page.locator('.mb-play')).toHaveAttribute('inert', '')
  const next = card.getByRole('button', { name: 'Next', exact: true })
  await expect(next).toBeFocused()
  await next.click()
  await page.keyboard.press('Escape')
  expect(await names(page)).toEqual(['dismissArrival', 'dismissArrival'])
  // the HUD took the key: the shell, which would resume a game paused beneath, never saw it
  expect(await escapes()).toBe(0)

  // the list of what else is new: each entry is a button that opens its own card
  await show(page, 'arrival-also')
  const list = page.getByRole('dialog', { name: /Also new here/ })
  for (const title of ['Gumweed', 'Fire', 'Rush']) {
    await expect(list.getByRole('button', { name: new RegExp(`^${title}`) })).toBeVisible()
  }
  await expect(list.locator('.mb-arrival__icon')).toBeHidden()
  await list.getByRole('button', { name: /^Fire/ }).click()
  await list.getByRole('button', { name: 'Got it', exact: true }).click()
  expect((await log(page)).slice(-2)).toEqual([
    { name: 'inspect', args: [{ kind: 'bonus', bonus: 'fire' }] },
    { name: 'dismissArrival', args: [] },
  ])

  // the card of the selected plant: its numbers, each with the next tier's, and Back
  await show(page, 'arrival-stats')
  const stats = page.locator('.mb-stats__row')
  await expect(stats.first()).toHaveAccessibleName(/^Damage /)
  await expect(page.locator('.mb-stats__row[data-next]')).toHaveAccessibleName(/^Reach \d+, then \d+$/)
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()

  // over the level select: the stars card, with the menu out of reach beneath it
  await show(page, 'arrival-stars')
  await expect(page.locator('.mb-arrival[data-over="menu"]')).toBeVisible()
  await expect(page.locator('.mb-menu')).toBeVisible()
  await expect(page.locator('.mb-menu')).toHaveAttribute('inert', '')
})

test('the Field guide lists what was met in its groups; an entry opens its card; Back and Escape close it', async ({
  page,
}) => {
  await open(page, 'guide')
  const escapes = await countEscapes(page)
  const guide = page.getByRole('dialog', { name: 'Field guide' })
  await expect(guide.getByRole('heading')).toHaveText(['Field guide', 'Plants', 'Bugs', 'Bonuses', 'Rules'])
  // every entry is a button that says what it is and carries its arrival key
  const shield = guide.locator('[data-key="insect:shield"]')
  await expect(shield).toHaveRole('button')
  await expect(shield).toHaveAccessibleName(/^Shield Bug/)
  await expect(guide.locator('.mb-guide__group').nth(1).locator('[data-key]')).toHaveCount(3)
  await shield.click()
  await guide.getByRole('button', { name: 'Back', exact: true }).click()
  await page.keyboard.press('Escape')
  expect(await log(page)).toEqual([
    { name: 'inspect', args: [{ kind: 'insect', insect: 'shield' }] },
    { name: 'closeGuide', args: [] },
    { name: 'closeGuide', args: [] },
  ])
  expect(await escapes()).toBe(0)

  // nothing met yet: one line says so
  await page.evaluate(() => window.mazebloomHud!.patchScreen({ guide: { groups: [] } }))
  await expect(guide.locator('.mb-guide__empty')).toHaveText(GUIDE_EMPTY_TEXT)
  await expect(guide.locator('[data-key]')).toHaveCount(0)
})

test('the settings report every change, show what the model says, and Reset progress asks twice', async ({
  page,
  hasTouch,
}) => {
  await open(page, 'settings')
  const escapes = await countEscapes(page)
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  const slider = sheet.getByRole('slider', { name: 'Sound volume' })
  await expect(slider).toHaveValue('80')
  await slider.fill('40')
  const hit = (name: RegExp) =>
    hasTouch ? sheet.getByRole('radio', { name }).tap() : sheet.getByRole('radio', { name }).click()
  await hit(/^Reduced/)
  await hit(/^2/)
  expect(await log(page)).toEqual([
    { name: 'setSoundVolume', args: [0.4] },
    { name: 'setMotion', args: ['reduced'] },
    { name: 'setDefaultSpeed', args: [2] },
  ])
  // the page's model took them, and the sheet shows the model
  await expect(sheet.getByRole('radio', { name: /^Reduced/ })).toBeChecked()
  await expect(sheet.getByRole('radio', { name: /^System/ })).not.toBeChecked()
  await expect(sheet.getByRole('radio', { name: /^2/ })).toBeChecked()
  await expect(sheet.locator('.mb-set__value')).toHaveText('40%')
  // the system's choice says what the system asks for right now, in words
  await expect(sheet.getByRole('radio', { name: /^System: (full|reduced)$/ })).toHaveCount(1)

  // Reset progress: the first press arms it and changes its words, the second clears
  const reset = sheet.getByRole('button', { name: /Reset progress|Press again to erase everything/ })
  await expect(reset).toHaveText(RESET_TEXT)
  await reset.click()
  await expect(reset).toHaveText(RESET_ARMED_TEXT)
  await expect(reset).toHaveAttribute('data-armed', '')
  // armed is told by its words and a cross, not by its red alone
  await expect(reset.locator('svg')).toBeVisible()
  await reset.click()
  expect((await names(page)).slice(-2)).toEqual(['resetProgress', 'resetProgress'])
  await page.keyboard.press('Escape')
  expect((await names(page)).at(-1)).toBe('closeSettings')
  expect(await escapes()).toBe(0)

  await open(page, 'settings-reset-armed')
  await expect(page.locator('.mb-reset')).toHaveText(RESET_ARMED_TEXT)
})

test('the settings answer the keyboard: one tab stop a group, the arrows choose, each with a focus ring', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  const ring = (): Promise<{ on: string; ring: boolean }> =>
    page.evaluate(() => {
      const node = document.activeElement as HTMLElement
      const style = getComputedStyle(node)
      const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2
      return {
        on: `${node.tagName.toLowerCase()}.${node.className}`,
        ring: node.matches(':focus-visible') && outlined,
      }
    })
  await open(page, 'settings')
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  // the sheet opens on its first setting
  await expect(sheet.getByRole('slider')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  expect(await log(page)).toEqual([{ name: 'setSoundVolume', args: [0.75] }])
  const stops: string[] = []
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    const now = await ring()
    expect(now.ring, `${now.on}: a visible focus ring`).toBe(true)
    stops.push(now.on)
  }
  // a radio group is one stop: the checked choice
  expect(stops).toEqual([
    'input.mb-choice__box',
    'input.mb-choice__box',
    'button.mb-btn mb-reset',
    'button.mb-btn mb-btn--go',
  ])
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(sheet.getByRole('radio', { name: /^System/ })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  expect((await log(page)).at(-1)).toEqual({ name: 'setMotion', args: ['reduced'] })
  await expect(sheet.getByRole('radio', { name: /^Reduced/ })).toBeChecked()
})

test("the level select shows the campaign by area, with each level's stars and what a locked one lacks", async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'menu-areas', size)
    const at = atSize(size)
    const areas = page.locator('.mb-area')
    await expect(areas, at).toHaveCount(2)
    await expect(areas.nth(0).locator('.mb-area__name'), at).toHaveText('Kitchen Garden')
    // the locked area says what it lacks; the menu points at the first open level still to win
    const second = page.locator('.mb-area[data-area="2"]')
    await expect(second, at).toHaveAttribute('data-locked', '')
    await expect(second, at).not.toHaveClass(/is-next/)
    await expect(second.locator('.mb-area__lock'), at).toHaveText(
      'Earn 1 more star and win 1 more level in Kitchen Garden',
    )
    const next = page.locator('.mb-area[data-area="1"] [data-level]').nth(2)
    await expect(next, at).toHaveClass(/is-next/)
    await expect(next, at).toBeInViewport()
    // its levels are listed, dimmed and aria-disabled, and each names what it lacks
    const locked = second.locator('[data-level]')
    await expect(locked, at).toHaveCount(5)
    for (const card of await locked.all()) {
      await expect(card, at).toHaveAttribute('aria-disabled', 'true')
      await expect(card, at).toHaveAccessibleName(/Locked\. Earn 1 more star and win 1 more level/)
    }
    // four levels of the first area are open at once; the fifth waits for one of two wins
    const first = page.locator('.mb-area[data-area="1"] [data-level]')
    await expect(first.and(page.locator(':not([aria-disabled])')), at).toHaveCount(4)
    await expect(first.nth(4), at).toHaveAccessibleName(/Locked\. Win 1-3 or 1-4 first\./)
    await expect(first.nth(4).locator('.mb-level__best'), at).toHaveText('Win 1-3 or 1-4 first')
    // a card shows its label, and the stars it holds by their shape: all three on the first
    await expect(first.nth(0).locator('.mb-level__num'), at).toHaveText('1-1')
    await expect(first.nth(0).locator('.mb-lgoal .mb-star[data-look="filled"]'), at).toHaveCount(3)
    await expect(first.nth(1).locator('.mb-lgoal .mb-star[data-look="filled"]'), at).toHaveCount(1)
    await expect(first.nth(1).locator('.mb-lgoal').nth(2), at).toHaveText(DARE)
    await expect(first.nth(0), at).toHaveAccessibleName(/3 of 3 stars/)
  }
  // a press on a locked card does nothing; an open one starts its level
  await page.locator('.mb-area[data-area="2"] [data-level]').first().click({ force: true })
  await page.locator('.mb-area[data-area="1"] [data-level]').nth(3).click()
  expect(await log(page)).toEqual([{ name: 'startLevel', args: ['fixture-1-4'] }])
})

/** A first win of a level without a Dare and with nothing left to open next: two stars, no Next. */
const LAST_PRACTICE: ResultInfo = {
  won: true,
  levelName: 'Practice',
  label: '',
  bitesLeft: 12,
  maxBites: 20,
  kills: 40,
  waveNumber: 3,
  waveCount: 3,
  newBest: false,
  stars: {
    win: { earned: true, before: false, text: 'Win', detail: '' },
    crisp: { earned: false, before: false, text: '17 bites left', detail: '12 bites left' },
    dare: { earned: false, before: false, text: '', detail: '' },
  },
  starsTotal: 1,
  starsMax: 3,
  opened: null,
  nextLevelId: null,
}

test('the result sheet shows the three stars: those earned now fill in one by one, the rest say why', async ({
  page,
}) => {
  await recordAnimations(page)
  await open(page, 'won-stars')
  const sheet = page.locator('.mb-result')
  // each star is one element that says its state in words; none says it in colour alone
  await expect(sheet.locator('[aria-label*=": earned, new"]')).toHaveCount(2)
  await expect(sheet.locator('[aria-label="Win: earned"]')).toHaveCount(1)
  await expect(sheet.locator('.mb-starrow[data-state="new"] .mb-starrow__tag')).toHaveText(['new', 'new'])
  await expect(sheet.locator('.mb-starrow[data-star="dare"] .mb-starrow__text')).toHaveText(DARE)
  await expect(sheet.locator('.mb-result__opened')).toHaveText('New garden open: Greenhouse')
  await expect(sheet.locator('.mb-result__total')).toHaveText('5 / 30 stars')
  // the two new stars filled in, one after the other; the one kept from before did not move
  expect((await played(page)).filter((p) => p.includes('mb-starrow__fill'))).toHaveLength(2)
  await expect(sheet.locator('.mb-starrow__fill')).toHaveCount(3)
  for (const fill of await sheet.locator('.mb-starrow__fill').all()) await expect(fill).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next level' })).toBeFocused()

  // Next level shows exactly when there is a level to go to; a level without a Dare has two stars
  await page.evaluate((result) => window.mazebloomHud!.patchScreen({ result }), LAST_PRACTICE)
  await expect(page.getByRole('button', { name: 'Next level' })).toBeHidden()
  await expect(sheet.locator('.mb-stars')).toHaveAttribute('data-count', '2')
  await expect(sheet.locator('.mb-starrow:visible')).toHaveCount(2)
  await expect(sheet.locator('[aria-label="17 bites left: not earned. 12 bites left"]')).toHaveCount(1)
  await expect(sheet.locator('.mb-starrow[data-state="open"] .mb-starrow__fill')).toBeHidden()
})

test('reduced motion: an earned star is simply filled, with no motion', async ({ page }) => {
  await recordAnimations(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 'won-stars')
  expect(await played(page)).toEqual([])
  for (const fill of await page.locator('.mb-result .mb-starrow__fill').all())
    await expect(fill).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('Escape closes a card, the guide and the settings back to where they were opened from, and the focus returns to the opener', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  await open(page, 'paused')
  const escapes = await countEscapes(page)
  const paused = page.getByRole('dialog', { name: 'Paused' })
  await expect(paused.getByRole('button', { name: 'Resume' })).toBeFocused()
  const tabTo = async (selector: string): Promise<void> => {
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab')
      if (await page.locator(selector).evaluate((node) => node === document.activeElement)) return
    }
    throw new Error(`Tab never reached ${selector}`)
  }

  // the pause sheet opens the guide (the page's handlers only log: the state is switched by hand)
  const guideButton = '.mb-paused .mb-btn--tool:text-is("Field guide")'
  await tabTo(guideButton)
  await page.keyboard.press('Enter')
  expect((await names(page)).at(-1)).toBe('openGuide')
  await show(page, 'guide')
  await expect(page.locator('.mb-guide__entry').first()).toBeFocused()
  // an entry opens its card; Escape closes the card, and the focus is on the entry again
  await tabTo('.mb-guide__entry[data-key="insect:shield"]')
  await page.keyboard.press('Enter')
  expect((await names(page)).at(-1)).toBe('inspect')
  await show(page, 'arrival-stats')
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  expect((await names(page)).at(-1)).toBe('dismissArrival')
  await show(page, 'guide')
  await expect(page.locator('.mb-guide__entry[data-key="insect:shield"]')).toBeFocused()
  // Escape closes the guide, and the focus is on Field guide again
  await page.keyboard.press('Escape')
  expect((await names(page)).at(-1)).toBe('closeGuide')
  await show(page, 'paused')
  await expect(page.locator(guideButton)).toBeFocused()

  // the same for the settings
  const settingsButton = '.mb-paused .mb-btn--tool:text-is("Settings")'
  await tabTo(settingsButton)
  await page.keyboard.press('Enter')
  await show(page, 'settings')
  await expect(page.getByRole('slider')).toBeFocused()
  await page.keyboard.press('Escape')
  expect((await names(page)).at(-1)).toBe('closeSettings')
  await show(page, 'paused')
  await expect(page.locator(settingsButton)).toBeFocused()
  // none of those Escapes reached the shell; on the pause sheet itself the key is the shell's
  expect(await escapes()).toBe(0)
  await page.keyboard.press('Escape')
  expect(await escapes()).toBe(1)

  // an entry of the "Also new here" list: its card, and back on the list the focus is on that entry
  await open(page, 'arrival-also')
  const fire = page.locator('.mb-also__entry[data-key="bonus:fire"]')
  await fire.focus()
  await page.keyboard.press('Enter')
  await page.evaluate(async () => {
    const hud = window.mazebloomHud!
    hud.patchScreen({
      card: {
        key: 'bonus:fire',
        icon: { kind: 'bonus', bonus: 'fire' },
        kicker: 'Bonus',
        title: 'Fire',
        tag: '',
        lines: ['A struck match.'],
        traits: [],
        stats: [],
        also: [],
      },
      mode: 'reference',
      index: 0,
      count: 1,
    })
    await hud.frame()
  })
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused()
  await page.evaluate(async () => {
    window.mazebloomHud!.show('arrival-also')
    await window.mazebloomHud!.frame()
  })
  await expect(fire).toBeFocused()
})

// ---------------------------------------------------------------------------------------------------
// What an adversarial review of the HUD found, each held by a test named for what the player sees
// ---------------------------------------------------------------------------------------------------

/** The boxes of the visible padlock and cracked star of every selection control that wears both. */
const lockAndCrack = (page: Page): Promise<{ name: string; lock: Box; crack: Box }[]> =>
  page.evaluate(() => {
    const boxOf = (node: Element): Box => {
      const r = node.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    const seen = (node: Element | null): node is Element =>
      node !== null &&
      node.checkVisibility({ visibilityProperty: true }) &&
      node.getBoundingClientRect().width > 0
    return [...document.querySelectorAll('.mb-sel button')].flatMap((node) => {
      const lock = node.querySelector(':scope > .mb-lock')
      const crack = node.querySelector(':scope > .mb-marks .mb-crack')
      if (!seen(lock) || !seen(crack)) return []
      return [
        {
          name: (node as HTMLElement).dataset.grow ?? node.className,
          lock: boxOf(lock),
          crack: boxOf(crack),
        },
      ]
    })
  })

const intersects = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test('a control that is final and would break the Dare shows its padlock and its cracked star apart', async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const [state, query] of [
      ['selection-dare-wave', ''],
      ['selection-dare-wave', '&grow=5'],
      ['selection-dare-upgrade', ''],
    ] as const) {
      await open(page, state, size, query)
      const at = `${state}${query} ${atSize(size)}`
      const both = await lockAndCrack(page)
      // every grow option (or the Upgrade) wears both marks, in either layout
      expect(both.length, `${at}: controls wearing both marks`).toBeGreaterThanOrEqual(1)
      for (const c of both) expect(intersects(c.lock, c.crack), `${at}: ${c.name}`).toBe(false)
      // and the words say both, for a reader that sees neither
      await expect(page.locator('.mb-sel [data-final]').first(), at).toHaveAccessibleName(
        new RegExp(`breaks the Dare.*${FINAL_NOTE}|${FINAL_NOTE}.*breaks the Dare`),
      )
    }
  }
})

/** A low window on its side, and a smaller one (a phone of 667 x 375 points). */
const LANDSCAPES: Size[] = [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]

/**
 * What is painted at a grid of points inside the floating panel, with the marks and badges of the tray
 * made hit-testable (they let presses through, so elementFromPoint would look straight through them).
 */
const paintedOverPanel = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = '.mb-marks, .mb-key, .mb-marks * { pointer-events: auto !important; }'
    document.head.append(style)
    const panel = document.querySelector('.mb-sel')!
    const r = panel.getBoundingClientRect()
    const over = new Set<string>()
    // inside the rounded corners
    for (let x = r.left + 16; x <= r.right - 16; x += 12) {
      for (let y = r.top + 16; y <= r.bottom - 16; y += 12) {
        const hit = document.elementFromPoint(x, y)
        if (hit && !panel.contains(hit)) over.add(`${hit.tagName.toLowerCase()}.${hit.className}`)
      }
    }
    style.remove()
    return [...over]
  })

test('the floating panel lies above every bar it covers in a low window, with the fullest tray too', async ({
  page,
}) => {
  // the desktop project has a mouse, so the tray's hotkey badges show; the phone project has none
  for (const size of LANDSCAPES) {
    for (const query of ['', '&tray=crowded']) {
      // (on the Dare level every tray card wears the cracked star, which hangs over its top edge)
      for (const state of [
        'selection-wall',
        'selection-grow-wave',
        'selection-upgrade-wave',
        'selection-dare-wave',
      ] as const) {
        await open(page, state, size, query)
        const at = `${state} ${atSize(size)}${query}`
        await expect(page.locator('.mb-sel'), at).toHaveAttribute('data-mode', 'float')
        expect(await paintedOverPanel(page), `${at}: painted over the panel`).toEqual([])
      }
    }
  }
})

test('the floating panel never lies on the top bar, and its padlock words and Sell stay in view, in three fonts', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the low windows are phones on their side')
  const states = [
    'selection-wall',
    'selection-grow-wave',
    'selection-upgrade-wave',
    'selection-undo',
    'selection-many',
    'selection-dare-upgrade',
    // the tallest stat lists of any selection
    'selection-scatterpod',
    'selection-hitchburr',
    'selection-duskbloom',
  ] as const
  for (const size of LANDSCAPES) {
    for (const face of FACES) {
      for (const query of ['', '&tray=crowded']) {
        for (const state of states) {
          await open(page, state, size, query)
          if (face) await useFace(page, face)
          const at = `${state} ${atSize(size)}${query} in ${faceName(face)}`
          const panel = await boxOf(page, '.mb-sel')
          const top = await boxOf(page, '.mb-top')
          expect(panel.y, `${at}: the panel's top against the top bar's bottom`).toBeGreaterThanOrEqual(
            top.y + top.height - 0.5,
          )
          expect(panel.y + panel.height, `${at}: the panel's bottom`).toBeLessThanOrEqual(size.height + 0.5)
          expect(await textOnText(page, '.mb-sel'), `${at}: text on text`).toEqual([])
          // what must be read and pressed stays in the panel's box, not scrolled away
          const parts = [
            '.mb-sell',
            ...(state.endsWith('wave') || state === 'selection-dare-upgrade' ? ['.mb-sel__final'] : []),
          ]
          for (const part of parts) {
            const box = await boxOf(page, `.mb-sel ${part}`)
            expect(box.height, `${at}: ${part} shows`).toBeGreaterThan(0)
            expect(box.y, `${at}: ${part} inside the panel`).toBeGreaterThanOrEqual(panel.y - 0.5)
            expect(box.y + box.height, `${at}: ${part} inside the panel`).toBeLessThanOrEqual(
              panel.y + panel.height + 0.5,
            )
          }
        }
      }
    }
  }
})

/**
 * Text that lies on other text, or runs under a painted mark (a tag, a badge, a button it is not part
 * of), inside `scope`. Everything is clipped to the scroller it sits in: a row past the fold is not on
 * anything.
 */
const textOnText = (page: Page, scope: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const lines: { node: Text; box: DOMRect }[] = []
    for (const root of document.querySelectorAll(sel)) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        if (!node.data.trim() || !node.parentElement?.checkVisibility({ visibilityProperty: true })) continue
        // the nearest box that clips it: a sheet's scroller, the panel's scrolling middle
        let clipper: Element | null = node.parentElement
        while (clipper && getComputedStyle(clipper).overflowY === 'visible') clipper = clipper.parentElement
        const clip = clipper?.getBoundingClientRect() ?? null
        // and sideways: a name that ends in an ellipsis is drawn only inside its own box, though its
        // line's rectangle runs on as wide as the whole word
        let sideClipper: Element | null = node.parentElement
        while (sideClipper && getComputedStyle(sideClipper).overflowX === 'visible')
          sideClipper = sideClipper.parentElement
        const side = sideClipper?.getBoundingClientRect() ?? null
        // A line's box is its font's whole ascent and descent, which in a tall face reaches well into
        // the lines above and below; the letters stand in the middle of it. Each line is taken as the
        // band of 0.8 em around its middle: two lines one above the other never share it, text on text does.
        const half = (parseFloat(getComputedStyle(node.parentElement).fontSize) || 16) * 0.4
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const r of range.getClientRects()) {
          if (r.width < 1 || r.height < 1) continue
          const middle = (r.top + r.bottom) / 2
          // only the part of a line its clipping boxes show
          const top = Math.max(middle - half, clip?.top ?? -Infinity)
          const bottom = Math.min(middle + half, clip?.bottom ?? Infinity)
          const left = Math.max(r.left, side?.left ?? -Infinity)
          const right = Math.min(r.right, side?.right ?? Infinity)
          if (bottom - top < 1 || right - left < 1) continue
          lines.push({ node, box: new DOMRect(left, top, right - left, bottom - top) })
        }
      }
    }
    // and the painted marks it might run under: a trait's tag, a badge, a button
    const plates: { node: Element; box: DOMRect }[] = []
    for (const root of document.querySelectorAll(sel)) {
      for (const node of root.querySelectorAll('*')) {
        if (!node.checkVisibility({ visibilityProperty: true })) continue
        const style = getComputedStyle(node)
        const painted =
          style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          style.backgroundImage !== 'none' ||
          parseFloat(style.borderTopWidth) > 0
        if (!painted) continue
        let clipper: Element | null = node.parentElement
        while (clipper && getComputedStyle(clipper).overflowY === 'visible') clipper = clipper.parentElement
        const clip = clipper?.getBoundingClientRect() ?? null
        const r = node.getBoundingClientRect()
        const top = Math.max(r.top, clip?.top ?? -Infinity)
        const bottom = Math.min(r.bottom, clip?.bottom ?? Infinity)
        if (bottom - top < 1 || r.width < 1) continue
        plates.push({ node, box: new DOMRect(r.left, top, r.width, bottom - top) })
      }
    }
    const shared = (a: DOMRect, b: DOMRect): boolean =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    const found: string[] = []
    for (const line of lines) {
      for (const plate of plates) {
        // What a text stands on holds it: its row, its button, or a box laid under it on purpose before
        // it in the same control (a choice's native radio). Anything else it reaches is on it.
        const under =
          plate.node.parentElement?.contains(line.node) === true &&
          (plate.node.compareDocumentPosition(line.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        if (plate.node.contains(line.node) || under || !shared(line.box, plate.box)) continue
        found.push(`"${line.node.data.trim()}" on .${plate.node.className.toString().split(' ').join('.')}`)
      }
    }
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i]!
        const b = lines[j]!
        if (a.node === b.node) continue
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
        const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
        if (w > 1 && h > 1) found.push(`"${a.node.data.trim()}" / "${b.node.data.trim()}"`)
      }
    }
    return found
  }, scope)

test("the pause sheet's wave list gives every name its own room, in three fonts", async ({
  page,
}, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const face of FACES) {
      for (const query of ['', '&tray=crowded']) {
        await open(page, 'paused-wave-list', size, query)
        if (face) await useFace(page, face)
        const at = `${atSize(size)}${query} in ${faceName(face)}`
        expect(await textOnText(page, '.mb-paused .mb-sheet'), `${at}: text on text`).toEqual([])
        // a name is never squeezed narrower than its longest word
        const squeezed = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.mb-waverow__name')]
            .filter((name) => name.scrollWidth > name.clientWidth + 1)
            .map((name) => name.textContent),
        )
        expect(squeezed, `${at}: names cut`).toEqual([])
      }
    }
  }
})

test('the level select keeps Field guide, Settings and Sound in reach when it scrolls to a locked area', async ({
  page,
}, testInfo) => {
  let checked = 0
  for (const size of [
    ...sizesFor(testInfo.project.name),
    ...(testInfo.project.name === 'mobile' ? [] : [{ width: 1000, height: 560 }]),
  ]) {
    await open(page, 'menu-area-next', size)
    const at = atSize(size)
    const second = page.locator('.mb-area[data-area="2"]')
    await expect(second.locator('.mb-area__lock'), at).toHaveText('Earn 2 more stars')
    await expect(second.locator('.mb-area__lock'), at).toBeInViewport()
    // Where the list stands beside the title (a wide or a low screen), the head stays in view as the
    // list scrolls, and the guide, the settings and the sound with it. In one column the whole page
    // scrolls as one, the title too, and the bar is at its top like everything else.
    const beside = await page.evaluate(() => {
      const head = document.querySelector('.mb-menu__head')!.getBoundingClientRect()
      return document.querySelector('.mb-areas')!.getBoundingClientRect().left >= head.right - 0.5
    })
    const scrolled = await page.evaluate(() => document.querySelector('.mb-menu')!.scrollTop)
    if (!beside || scrolled === 0) continue
    checked++
    for (const name of ['Field guide', 'Settings']) {
      await expect(page.getByRole('button', { name, exact: true }), `${at}: ${name}`).toBeInViewport({
        ratio: 1,
      })
    }
    await expect(page.locator('.mb-menu .mb-sound'), `${at}: the sound button`).toBeInViewport({ ratio: 1 })
  }
  // a wide screen (desktop) or a low one (a phone on its side) scrolled to the area: the test saw one
  expect(checked, 'sizes where the list scrolled beside the title').toBeGreaterThan(0)
})

test('the title of the level select stays in its column, in three fonts', async ({ page }, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    for (const face of FACES) {
      for (const state of ['menu', 'menu-areas'] as const) {
        await open(page, state, size)
        if (face) await useFace(page, face)
        const at = `${state} ${atSize(size)} in ${faceName(face)}`
        const seen = await page.evaluate(() => {
          const title = document.querySelector<HTMLElement>('.mb-title')!
          const range = document.createRange()
          range.selectNodeContents(title)
          const text = range.getBoundingClientRect()
          const list = document.querySelector('.mb-areas')!.getBoundingClientRect()
          const side = list.left >= title.getBoundingClientRect().right - 0.5
          return {
            overflow: title.scrollWidth > title.clientWidth + 1,
            // beside the list (the two-column page), the title's text never reaches into it
            underList: side && text.right > list.left,
          }
        })
        expect(seen, at).toEqual({ overflow: false, underList: false })
      }
    }
  }
})

test('the volume slider can be grabbed anywhere in a 44 px thumb', async ({ page }) => {
  await open(page, 'settings')
  const slider = page.getByRole('slider', { name: 'Sound volume' })
  await expect(slider).toHaveValue('80')
  // A press on the thumb keeps the value; a press on the track beside it jumps there. 20 px from the
  // middle of a 44 px thumb is still the thumb (a 30 px one ends at 15).
  const at = await slider.evaluate((node: HTMLInputElement) => {
    const r = node.getBoundingClientRect()
    const thumb = 44
    const share = (Number(node.value) - Number(node.min)) / (Number(node.max) - Number(node.min))
    return { x: r.left + thumb / 2 + (r.width - thumb) * share, y: r.top + r.height / 2 }
  })
  for (const dx of [-20, 20]) {
    await page.mouse.move(at.x + dx, at.y)
    await page.mouse.down()
    await page.mouse.up()
    await expect(slider, `a press ${dx} px from the thumb's middle`).toHaveValue('80')
  }
  expect((await names(page)).filter((n) => n === 'setSoundVolume')).toEqual([])
})

/** Text nodes inside `selector` set on more lines than they have words: a word broken in two. */
const brokenWords = (page: Page, selector: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const broken: string[] = []
    for (const node of document.querySelectorAll<HTMLElement>(sel)) {
      if (!node.checkVisibility({ visibilityProperty: true })) continue
      const text = node.textContent?.trim() ?? ''
      if (!text) continue
      // the lines of the text itself: the box of an element around it (a fitted name's inner span, which
      // adds no height of its own) may stand a fraction off its text and is no line
      const tops = new Set<number>()
      const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      for (let at = walk.nextNode(); at; at = walk.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(at)
        for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top))
      }
      if (tops.size > text.split(/\s+/).length) broken.push(`${text} on ${tops.size} lines`)
    }
    return broken
  }, selector)

test('no plant name is broken inside a word, in the crowded tray or among the grow options, in three fonts', async ({
  page,
}, testInfo) => {
  const sizes: Size[] =
    testInfo.project.name === 'mobile' ? [SMALL, { width: 844, height: 390 }] : [{ width: 1280, height: 800 }]
  for (const size of sizes) {
    for (const face of FACES) {
      for (const [state, query] of [
        ['hint', '&tray=crowded'],
        ['crowded-calm', ''],
        ['selection-grow-wave', ''],
        ['selection-many', ''],
      ] as const) {
        await open(page, state, size, query)
        if (face) await useFace(page, face)
        const at = `${state}${query} ${atSize(size)} in ${faceName(face)}`
        expect(await brokenWords(page, '.mb-card__name, .mb-grow__name'), at).toEqual([])
        // a name cut short by an ellipsis is still said whole by its button
        const cut = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.mb-card__name, .mb-grow__name')]
            .filter((name) => name.scrollWidth > name.clientWidth + 0.5)
            .map((name) => ({
              name: name.textContent ?? '',
              said: name.closest('button')?.getAttribute('aria-label') ?? '',
            })),
        )
        for (const { name, said } of cut) expect(said, `${at}: ${name}`).toContain(name)
      }
    }
  }
})

/**
 * CI's Linux draws the HUD in DejaVu Sans, whose bold runs as wide as Verdana Bold (within a pixel on
 * every name measured), and wider than the Mac's SF: there a twelve-letter name, and even a real one in
 * the grow options, ended in an ellipsis that the Mac never showed. This face stands in for that
 * platform font at its own size, so the Mac sees what CI sees. In a platform font a name is fitted to
 * its box (tray.ts, selection.ts: fitNames), never cut.
 */
const LINUX_SANS: Probe = {
  family: 'MbProbeLinuxSans',
  sources: ['Verdana Bold', 'Verdana-Bold', 'DejaVu Sans Bold', 'DejaVuSans-Bold'],
  sizeAdjust: 100,
}

test('a plant or bonus name shows whole, with no ellipsis, in a face as wide as the Linux sans', async ({
  page,
}, testInfo) => {
  const cases: (readonly [StateId, Size | null, string])[] =
    testInfo.project.name === 'mobile'
      ? [
          ['crowded-calm', SMALL, ''],
          ['hint', SMALL, '&tray=crowded'],
          ['crowded-calm', { width: 844, height: 390 }, ''],
          ['selection-many', { width: 844, height: 390 }, ''],
        ]
      : [
          ['crowded-calm', null, ''],
          ['selection-wall', null, ''],
          ['selection-grow-wave', null, ''],
          ['selection-dare-wave', null, ''],
          ['selection-many', null, ''],
        ]
  for (const [state, size, query] of cases) {
    await open(page, state, size, query)
    await useFace(page, LINUX_SANS)
    const at = `${state}${query} ${atSize(size)} in ${LINUX_SANS.family}`
    const names = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#ui .mb-card__name, #ui .mb-grow__name')]
        .filter((name) => name.clientWidth > 0 && name.checkVisibility({ visibilityProperty: true }))
        .map((name) => ({ name: name.textContent ?? '', cut: name.scrollWidth > name.clientWidth + 1 })),
    )
    expect(names.length, `${at}: names to read`).toBeGreaterThan(0)
    expect(
      names.filter((n) => n.cut).map((n) => n.name),
      `${at}: names cut short`,
    ).toEqual([])
  }
})

test('a chip of the Call slab draws a species met for the first time before the ones it leaves out', async ({
  page,
}, testInfo) => {
  const sizes = testInfo.project.name === 'mobile' ? [SMALL, null] : [null]
  for (const size of sizes) {
    for (const state of ['four-species', 'goals'] as const) {
      await open(page, state, size)
      const at = `${state} ${atSize(size)}`
      // the fresh species is on burrow 1 in both states: its chip shows the "new" mark
      await expect(page.locator('.mb-chip[data-burrow="1"]:not(.is-out) .mb-chip__new'), at).toHaveCount(1)
      const shown = page.locator('.mb-chip[data-burrow="1"] .mb-chip__bugs:not(.is-out) .mb-chip__new')
      await expect(shown, at).toHaveCount(1)
    }
  }
})

test("the Field guide's focus ring is drawn whole inside its scroller", async ({ page }, testInfo) => {
  for (const size of sizesFor(testInfo.project.name)) {
    await open(page, 'guide', size)
    const at = atSize(size)
    const entry = page.locator('.mb-guide__entry').first()
    await entry.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const seen = await page.evaluate(() => {
      const node = document.activeElement as HTMLElement
      const style = getComputedStyle(node)
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
      const r = node.getBoundingClientRect()
      const scroller = node.closest('.mb-scroll')!
      const s = scroller.getBoundingClientRect()
      const inner = {
        left: s.left + scroller.clientLeft,
        right: s.left + scroller.clientLeft + scroller.clientWidth,
      }
      return {
        entry: node.classList.contains('mb-guide__entry'),
        visible: node.matches(':focus-visible'),
        whole: r.left - reach >= inner.left - 0.5 && r.right + reach <= inner.right + 0.5,
      }
    })
    expect(seen, at).toEqual({ entry: true, visible: true, whole: true })
  }
})

test("the HUD follows the player's motion choice over the system's", async ({ page }) => {
  await recordAnimations(page)
  // Reduced, chosen in the settings, on a system that asks for full motion: nothing moves
  await page.addInitScript(() =>
    document.addEventListener(
      'readystatechange',
      () => document.documentElement.setAttribute('data-motion', 'reduced'),
      {
        once: true,
      },
    ),
  )
  await open(page, 'won-stars')
  expect(await played(page)).toEqual([])
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  for (const fill of await page.locator('.mb-result .mb-starrow__fill').all())
    await expect(fill).toBeVisible()
  const transition = await page.evaluate(
    () => getComputedStyle(document.querySelector('.mb-result .mb-btn')!).transitionDuration,
  )
  expect(transition.split(',').every((d) => parseFloat(d) === 0)).toBe(true)
})

test('the HUD moves when the player chose full motion, though the system asks for less', async ({ page }) => {
  await recordAnimations(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() =>
    document.addEventListener(
      'readystatechange',
      () => document.documentElement.setAttribute('data-motion', 'full'),
      {
        once: true,
      },
    ),
  )
  await page.goto('/dev/hud.html?state=won-stars')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  await page.evaluate(() => window.mazebloomHud!.frame())
  expect((await played(page)).filter((p) => p.includes('mb-starrow__fill'))).toHaveLength(2)
})

/** The states with a sheet or a card: whatever it prints must be readable, in any font. */
const SHEETS: StateId[] = [...OVER_FIELD, 'guide-menu', 'arrival-stars', 'settings-reset-armed']

test('no text of a sheet or a card runs onto other text or under a mark, in three fonts', async ({
  page,
}, testInfo) => {
  // every sheet, in three faces, at each size of the project: on the phone some 170 page loads, 40 s on a
  // Mac and near or over the minute in CI's Linux container
  test.slow()
  for (const size of sizesFor(testInfo.project.name)) {
    for (const face of FACES) {
      for (const state of SHEETS) {
        await open(page, state, size)
        if (face) await useFace(page, face)
        const at = `${state} ${atSize(size)} in ${faceName(face)}`
        expect(await textOnText(page, '.mb-overlay:not([hidden]) .mb-sheet'), at).toEqual([])
      }
    }
  }
})

// ---------------------------------------------------------------------------------------------------
// Slice 1: the stat lines of the shot and burr plants ("Range 3 to 5.5", "Splash 1, up to 4 bugs",
// "Burr 1 a cell for 16 cells", "Double to the limping"), as long as a tier of the data words them
// ---------------------------------------------------------------------------------------------------

const NEW_PLANTS = ['scatterpod', 'hitchburr', 'arrowleaf', 'duskbloom'] as const

/**
 * Each part of every stat line inside `scope` (the floating panel's list, or a card's): a part that is
 * cut short, runs out of its list sideways, or breaks inside itself across two lines though it would
 * fit the list's width on one; and a line of the panel whose parts leave an empty line between them.
 */
const brokenStatParts = (page: Page, scope: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const found: string[] = []
    /** The tops of the lines the words of `node` stand on (its text alone: the arrow is a box of its own). */
    const lineTops = (node: Element): number[] => {
      const tops = new Set<number>()
      const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      for (let text = walk.nextNode(); text; text = walk.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(text)
        for (const b of range.getClientRects()) if (b.width >= 1) tops.add(Math.round(b.top))
      }
      return [...tops].sort((a, b) => a - b)
    }
    /** How wide the words of `part` are on one line. */
    const oneLineWidth = (part: HTMLElement): number => {
      const before = part.style.whiteSpace
      part.style.whiteSpace = 'nowrap'
      const range = document.createRange()
      range.selectNodeContents(part)
      const width = range.getBoundingClientRect().width
      part.style.whiteSpace = before
      return width
    }
    for (const list of document.querySelectorAll<HTMLElement>(sel)) {
      if (!list.checkVisibility({ visibilityProperty: true })) continue
      const outer = list.getBoundingClientRect()
      const style = getComputedStyle(list)
      const left = outer.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
      const right = outer.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight)
      const parts = list.querySelectorAll<HTMLElement>(
        '.mb-statline > *, .mb-stats__label, .mb-stats__value > .mb-num, .mb-stats__then',
      )
      for (const part of parts) {
        if (!part.checkVisibility()) continue
        const r = part.getBoundingClientRect()
        const text = (part.textContent ?? '').trim()
        if (r.left < left - 0.5 || r.right > right + 0.5) found.push(`"${text}" runs out of its list`)
        if (part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0) found.push(`"${text}" is cut`)
        // a part breaks between its words only when it is wider than the whole list (by any fraction)
        if (lineTops(part).length > 1 && oneLineWidth(part) <= right - left)
          found.push(`"${text}" breaks across lines`)
      }
      // a line that wraps goes on right under itself, not a whole empty line further down
      for (const line of list.querySelectorAll<HTMLElement>('.mb-statline')) {
        const tops = lineTops(line)
        const step = parseFloat(getComputedStyle(line).lineHeight)
        for (let i = 1; i < tops.length; i++) {
          if (tops[i]! - tops[i - 1]! > step + 3)
            found.push(`"${(line.textContent ?? '').trim()}" leaves a gap of ${tops[i]! - tops[i - 1]!} px`)
        }
      }
    }
    return found
  }, scope)

test('the selection of each new plant shows its stat lines whole, and what the tier on offer makes them, in three fonts', async ({
  page,
}, testInfo) => {
  // the floating panel: the desktop window, and a phone on its side
  const sizes: (Size | null)[] = testInfo.project.name === 'mobile' ? [{ width: 844, height: 390 }] : [null]
  for (const size of sizes) {
    for (const face of FACES) {
      for (const plant of NEW_PLANTS) {
        const tiers = PLANTS[plant].tiers.length
        for (let tier = 1; tier <= tiers; tier++) {
          const state = `selection-${plant}` as const
          await open(page, state, size, `&tier=${tier}`)
          if (face) await useFace(page, face)
          const at = `${state} tier ${tier} ${atSize(size)} in ${faceName(face)}`
          await expect(page.locator('.mb-sel'), at).toHaveAttribute('data-mode', 'float')
          await expect(page.locator('.mb-sel__name'), at).toHaveText(PLANTS[plant].name)
          await expect(page.locator('.mb-sel__tier'), at).toHaveText(tierText(tier, tiers))
          const lines = page.locator('.mb-sel .mb-statline')
          expect(await lines.count(), `${at}: stat lines`).toBeGreaterThanOrEqual(3)
          expect(await lines.count(), `${at}: at most four stat lines`).toBeLessThanOrEqual(4)
          if (tier < tiers) {
            // the tier on offer changes at least one number, said behind an arrow
            await expect(page.locator('.mb-sel .mb-upgrade'), at).toBeVisible()
            await expect(page.locator('.mb-sel .mb-statline__next').first(), at).toContainText('→')
          } else {
            // the top tier: nothing on offer, no arrow
            await expect(page.locator('.mb-sel .mb-upgrade'), at).toBeHidden()
            await expect(page.locator('.mb-sel .mb-statline__next'), at).toHaveCount(0)
          }
          expect(await brokenStatParts(page, '.mb-sel .mb-sel__stats'), at).toEqual([])
          expect(await textOnText(page, '.mb-sel'), `${at}: text on text`).toEqual([])
        }
      }
    }
  }
})

/** The stat rows of the open card that lie outside its scroller's visible box. */
const rowsBelowTheFold = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const scroller = document.querySelector('.mb-arrival:not([hidden]) .mb-arrival__body')
    if (!scroller) return ['no card']
    const view = scroller.getBoundingClientRect()
    return [...scroller.querySelectorAll('.mb-stats__row')]
      .filter((row) => {
        const r = row.getBoundingClientRect()
        return r.top < view.top - 0.5 || r.bottom > view.bottom + 0.5
      })
      .map((row) => row.getAttribute('aria-label') ?? '')
  })

test("a new plant's card holds its stat lines whole on every screen, in three fonts", async ({
  page,
}, testInfo) => {
  // On a narrow screen the docked sheet has no room for a sentence: the plant's numbers are on its card.
  // Each new plant at every tier: with the next tier's values where there is one, its own alone at the top.
  for (const size of sizesFor(testInfo.project.name)) {
    for (const face of FACES) {
      for (const plant of NEW_PLANTS) {
        const tiers = PLANTS[plant].tiers.length
        for (let tier = 1; tier <= tiers; tier++) {
          await open(page, 'arrival-stats', size, `&plant=${plant}&tier=${tier}`)
          if (face) await useFace(page, face)
          const at = `${plant} tier ${tier} ${atSize(size)} in ${faceName(face)}`
          await expect(page.locator('.mb-arrival__title'), at).toHaveText(PLANTS[plant].name)
          await expect(page.locator('.mb-stats__row').first(), at).toBeVisible()
          if (tier < tiers)
            await expect(page.locator('.mb-stats__row[data-next]').first(), at).toHaveAccessibleName(
              /, then /,
            )
          else await expect(page.locator('.mb-stats__row[data-next]'), at).toHaveCount(0)
          // the numbers are what the card is opened for: all of them in view as it comes up, unscrolled
          expect(await rowsBelowTheFold(page), `${at}: stat rows out of view`).toEqual([])
          expect(await brokenStatParts(page, '.mb-arrival .mb-stats'), at).toEqual([])
          expect(
            await textOnText(page, '.mb-overlay:not([hidden]) .mb-sheet'),
            `${at}: text on text`,
          ).toEqual([])
        }
      }
    }
  }
})

test("the review page's wall grows into every attacker of the game", async ({ page }) => {
  await open(page, 'selection-many')
  const offered = await page
    .locator('.mb-grow')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.grow ?? ''))
  expect(offered).toEqual(PLANT_IDS.filter((id) => !PLANTS[id].wall))
})

/**
 * However the shell splits its words between a line's label and its value: the contract's own strings
 * whole in the value, or most of them in the label.
 */
const WORDINGS: StatLine[][] = [
  [
    { label: 'Range', value: '3 to 5.5', next: '3 to 7' },
    { label: 'Splash', value: '1, up to 4 bugs', next: '1.5, up to 6 bugs' },
    { label: 'Burr', value: '1 a cell for 16 cells', next: '1.4 a cell for 16 cells' },
    { label: '', value: 'Double to the limping', next: 'Triple to the limping' },
  ],
  [
    { label: 'Double to the limping', value: '', next: null },
    { label: 'Burr', value: '1 a cell', next: '1.4 a cell' },
    { label: 'Wears off after', value: '16 cells', next: null },
    { label: 'Splash 1, up to', value: '4 bugs', next: '6 bugs' },
  ],
  // the contract's strings whole in the value, and behind the arrow the same again: parts wider than
  // half the panel, one (with "hops 2" added) wider than the whole of it in a wide font
  [
    { label: '', value: 'Range 3 to 5.5', next: 'Range 3 to 7' },
    { label: '', value: 'Splash 1, up to 4 bugs', next: 'Splash 1.5, up to 6 bugs' },
    { label: '', value: 'Burr 1 a cell for 16 cells', next: 'Burr 1.4 a cell for 16 cells' },
    { label: 'Burr', value: '1 a cell for 16 cells, hops 2', next: '1.4 a cell for 16 cells, hops 2' },
  ],
]

test('stat lines in any split of their words show whole in the floating panel and on the card, in three fonts', async ({
  page,
}, testInfo) => {
  const panelSizes: (Size | null)[] =
    testInfo.project.name === 'mobile' ? [{ width: 844, height: 390 }] : [null]
  for (const face of FACES) {
    for (const [i, lines] of WORDINGS.entries()) {
      const query = `&stats=${encodeURIComponent(JSON.stringify(lines))}`
      for (const size of panelSizes) {
        await open(page, 'selection-duskbloom', size, query)
        if (face) await useFace(page, face)
        const at = `wording ${i + 1}, panel ${atSize(size)} in ${faceName(face)}`
        await expect(page.locator('.mb-sel .mb-statline'), at).toHaveCount(lines.length)
        await expect(page.locator('.mb-sel .mb-statline').nth(1), at).toContainText(lines[1]!.value)
        expect(await brokenStatParts(page, '.mb-sel .mb-sel__stats'), at).toEqual([])
        expect(await textOnText(page, '.mb-sel'), `${at}: text on text`).toEqual([])
      }
      for (const size of sizesFor(testInfo.project.name)) {
        await open(page, 'arrival-stats', size, `&plant=duskbloom${query}`)
        if (face) await useFace(page, face)
        const at = `wording ${i + 1}, card ${atSize(size)} in ${faceName(face)}`
        await expect(page.locator('.mb-stats__row'), at).toHaveCount(lines.length)
        await expect(page.locator('.mb-stats__row').nth(1), at).toContainText(lines[1]!.value)
        expect(await brokenStatParts(page, '.mb-arrival .mb-stats'), at).toEqual([])
        expect(await textOnText(page, '.mb-overlay:not([hidden]) .mb-sheet'), `${at}: text on text`).toEqual(
          [],
        )
      }
    }
  }
})

test("the review page words each new plant's stat lines as the game does, at every tier", async ({
  page,
}) => {
  // Found in review: the page showed a Hitchburr at tier 1 with a "Hops 0" line the game never shows.
  for (const plant of NEW_PLANTS) {
    const tiers = PLANTS[plant].tiers
    for (let tier = 1; tier <= tiers.length; tier++) {
      await open(page, `selection-${plant}`, null, `&tier=${tier}`)
      const lines = statLines(tiers[tier - 1]!.attack, tiers[tier]?.attack ?? null)
      const shown = await page.locator('.mb-sel .mb-statline').evaluateAll((nodes) =>
        nodes.map((node) => ({
          label: node.querySelector('.mb-statline__label')?.textContent ?? '',
          value: node.querySelector('.mb-statline__value')?.textContent ?? '',
          next: node.querySelector('.mb-statline__next')?.textContent?.replace(/^→ /, '') ?? null,
        })),
      )
      expect(shown, `${plant} tier ${tier}`).toEqual(lines)
    }
  }
})

test("every plant's and bonus's blurb fits the hint strip's two lines on a small phone; in any font the strip keeps its size", async ({
  page,
}, testInfo) => {
  // Found in review: at 360 x 640 the two-line clamp cut the last fact of the longest blurbs, and on CI's
  // Linux (DejaVu Sans: scripts/e2e-linux.sh) Hitchburr's, Arrowleaf's and Duskbloom's took a third line
  // where the Mac's font did not. The strip's height is fixed (it may not grow), so each blurb of the
  // game's data must fit its two lines in the platform's font. The probe faces are wider than any UI font
  // on purpose, to hold the bars' heights; in them most blurbs, the MVP's among them, take a third line.
  // What must hold in them too is the strip's size, and that the two-line clamp is in force: it cuts such
  // a blurb after its second line and ends it in an ellipsis. The text box's fixed height alone would hide
  // the third line too, but cut bare, so the clamp is checked on its own: let go of that height, a clamped
  // text still stands two lines tall. The clamp only lays the lines out; what hides the third one is the
  // box's overflow, so that is read too (a third line left visible paints over the strip's border and
  // the tray, and its rects are the same either way).
  test.skip(testInfo.project.name !== 'mobile', 'the small phone is a touch screen')
  const lines: Record<string, number> = {}
  const strips: Record<string, string> = {}
  const clamps: Record<string, string> = {}
  let clamped = 0
  // every tray item: a plant's title is its name and role, a bonus's its name alone, and a bonus that
  // must land on a plant or near a bug has its aim beside the name (on the title's line, never in the
  // blurb's two)
  const items = [
    ...PLANT_IDS.map((id) => ({
      name: PLANTS[id].name,
      hint: { title: `${PLANTS[id].name}, ${PLANTS[id].role}`, text: PLANTS[id].blurb },
      bonuses: null as TrayBonus[] | null,
    })),
    ...BONUS_IDS.map((id) => ({
      name: BONUSES[id].name,
      hint: { title: BONUSES[id].name, text: BONUSES[id].blurb },
      bonuses: trayBonuses(id),
    })),
  ]
  const aims: Record<string, string> = {}
  for (const face of FACES) {
    for (const item of items) {
      const def = { name: item.name, blurb: item.hint.text }
      await open(page, 'hint', SMALL, '&tray=crowded')
      if (face) await useFace(page, face)
      await page.evaluate(
        async ({ hint, bonuses }) => {
          const hud = window.mazebloomHud!
          hud.tweak(bonuses ? { hint, bonuses } : { hint })
          await hud.frame()
          await hud.frame()
        },
        { hint: item.hint, bonuses: item.bonuses },
      )
      const text = page.locator('.mb-strip[data-kind="hint"] .mb-strip__text')
      await expect(text, `${def.name} in ${faceName(face)}`).toHaveText(def.blurb)
      await expect(page.locator('.mb-strip__title'), def.name).toHaveText(item.hint.title)
      if (!face && item.bonuses) {
        // the aim, whole on the title's line, in the platform's font
        aims[def.name] = await page.locator('.mb-strip__aim').evaluate((node) => {
          if (!node.checkVisibility()) return ''
          const cut = node.scrollWidth > node.clientWidth + 1
          return cut ? `${node.textContent} (cut)` : (node.textContent ?? '')
        })
      }
      const seen = await text.evaluate((node) => {
        // the lines the words are laid out on, the clamped ones included (a tall glyph poking a few
        // pixels out of its line's box is no third line)
        const range = document.createRange()
        range.selectNodeContents(node)
        const tops = new Set(
          [...range.getClientRects()].filter((r) => r.width >= 1).map((r) => Math.round(r.top)),
        )
        const strip = node.closest('.mb-strip')!.getBoundingClientRect()
        const box = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        const clamp = style.getPropertyValue('-webkit-line-clamp')
        // what hides the clamped lines: 'clip' would hide them as well as 'hidden'
        const hidden = style.overflowY === 'hidden' || style.overflowY === 'clip'
        // the clamp at work: the box's own height, with its fixed height let go for a moment
        const fixed = node.style.height
        node.style.height = 'auto'
        const free = node.getBoundingClientRect().height
        node.style.height = fixed
        return {
          lines: tops.size,
          strip: `${Math.round(strip.width)} x ${Math.round(strip.height)}`,
          inside: box.top >= strip.top - 0.5 && box.bottom <= strip.bottom + 0.5,
          clamp: hidden ? clamp : `${clamp}, overflow ${style.overflowY}`,
          cut: free <= box.height + 0.5,
        }
      })
      const at = `${def.name} in ${faceName(face)}`
      if (!face) lines[def.name] = seen.lines
      strips[at] = seen.inside ? seen.strip : `${seen.strip}, text spills`
      clamps[at] = seen.lines > 2 && !seen.cut ? `${seen.clamp}, ${seen.lines} lines uncut` : seen.clamp
      if (seen.lines > 2) clamped++
    }
  }
  // Every plant at once, so a failure names all the blurbs that run over, not the first.
  expect(lines, "lines of each blurb in the platform's font").toEqual(
    Object.fromEntries(Object.keys(lines).map((name) => [name, Math.min(2, lines[name]!)])),
  )
  const size = strips[`${PLANTS[PLANT_IDS[0]!].name} in ${faceName(null)}`]
  expect(strips, 'the strip in every font').toEqual(
    Object.fromEntries(Object.keys(strips).map((at) => [at, size])),
  )
  expect(clamps, 'the two-line clamp in every font').toEqual(
    Object.fromEntries(Object.keys(clamps).map((at) => [at, '2'])),
  )
  // and the probe faces put it to work: some blurb runs over two lines in them
  expect(clamped, 'blurbs the clamp cut').toBeGreaterThan(0)
  expect(aims, 'the aim beside each bonus name').toEqual(
    Object.fromEntries(BONUS_IDS.map((id) => [BONUSES[id].name, AIM_TEXT[aimOf(id)]])),
  )
})

// ---------------------------------------------------------------------------------------------------
// Slice 2: boss bars, traits, the statuses wilted and hasted, the aim of a bonus
// ---------------------------------------------------------------------------------------------------

/** The bonuses of the game, in the order of its data. */
const BONUS_IDS = Object.keys(BONUSES) as BonusId[]

/** What a bonus must be dropped on, worded from its effect as the shell words TrayBonus.aim. */
function aimOf(id: BonusId): TrayBonus['aim'] {
  const kind = BONUSES[id].effect.kind
  return kind === 'haste' ? 'plant' : kind === 'strike' ? 'insect' : 'field'
}

/** The five bonuses of the game in the tray, `armed` in hand. */
function trayBonuses(armed: BonusId): TrayBonus[] {
  return BONUS_IDS.map((id, i) => ({
    bonus: id,
    name: BONUSES[id].name,
    blurb: BONUSES[id].blurb,
    charges: 2,
    max: 3,
    armed: id === armed,
    cooldown: 0,
    usable: true,
    hotkey: 'QWERT'[i] ?? '',
    fresh: false,
    aim: aimOf(id),
    breaksDare: false,
  }))
}

/** A species' traits as the shell gives them (and the review page): `boss` first, its abilities, armour. */
function traitsOf(id: InsectId): InsectTrait[] {
  const words: Record<InsectAbility['kind'], InsectTrait> = {
    unslowable: 'unslowable',
    snip: 'snips',
    stench: 'stench',
    heal: 'heals',
    dash: 'dashes',
  }
  const def = INSECTS[id]
  const traits: InsectTrait[] = def.boss ? ['boss'] : []
  for (const ability of def.abilities) traits.push(words[ability.kind])
  if (def.armour > 0) traits.push('armoured')
  return traits
}

/** "Name (trait, trait)", as a chip or a boss is read out. */
const named = (id: InsectId): string =>
  `${INSECTS[id].name} (${traitsOf(id)
    .map((t) => TRAIT_LABELS[t].toLowerCase())
    .join(', ')})`

/** The name of the review page's boss (the game's Rhinoceros Beetle). */
const INSECT_NAME = INSECTS.rhino.name

/** The ids of the review page's two bosses (src/ui/fixtures.ts, bosses-crowded and boss-rush). */
const FIRST_BOSS = 41
const SECOND_BOSS = 57

/** Where the boss bars and the parts of the Call slab around them are, in one go. */
function bossLayout(page: Page) {
  return page.evaluate(() => {
    const box = (node: Element) => {
      const r = node.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
    }
    const shown = (node: Element | null): node is Element =>
      node !== null &&
      node.checkVisibility({ visibilityProperty: true }) &&
      node.getBoundingClientRect().width > 0
    const crack = document.querySelector('.mb-call .mb-crack')
    const more = document.querySelector('.mb-bosses__more')
    return {
      slab: box(document.querySelector('.mb-call')!),
      title: box(document.querySelector('.mb-call__title')!),
      crack: shown(crack) ? box(crack) : null,
      more: shown(more) ? { box: box(more), text: more.textContent ?? '' } : null,
      bars: [...document.querySelectorAll('.mb-bosses .mb-boss')].filter(shown).map((bar) => {
        const name = bar.querySelector('.mb-boss__name')!
        const range = document.createRange()
        range.selectNodeContents(name)
        const tops = new Set(
          [...range.getClientRects()].filter((r) => r.width >= 1).map((r) => Math.round(r.top)),
        )
        return {
          box: box(bar),
          // in the strip the name is not drawn: the bar alone, with the icon at its head
          named: shown(name),
          lines: tops.size,
          cut: name.scrollWidth > name.clientWidth + 1,
          ellipsis: getComputedStyle(name).textOverflow,
        }
      }),
    }
  })
}

type BossLayout = Awaited<ReturnType<typeof bossLayout>>
type Edges = BossLayout['slab']
const overlaps = (a: Edges, b: Edges): boolean =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5

/** The places the bars are judged in: the project's size (and the phone sizes), and the crowded small phone. */
function bossPlaces(project: string): { size: Size | null; query: string }[] {
  const plain = sizesFor(project).map((size) => ({ size, query: '' }))
  return project === 'mobile' ? [...plain, { size: SMALL, query: '&tray=crowded' }] : plain
}

test('boss bars stand in the fought slab and take no room: the field, the bars and the slab stay, in three fonts', async ({
  page,
}, testInfo) => {
  for (const { size, query } of bossPlaces(testInfo.project.name)) {
    for (const face of FACES) {
      const at = `${atSize(size)}${query} in ${faceName(face)}`
      await open(page, 'wave', size, query)
      if (face) await useFace(page, face)
      const plain = { seen: await inspect(page), slab: await boxOf(page, '.mb-call') }

      // two bosses, the first with a name far longer than any of the game's, and one more counted
      await open(page, 'bosses-crowded', size, `${query}&longname`)
      if (face) await useFace(page, face)
      const seen = await inspect(page)
      expect(bars(seen), `${at}: the bars`).toEqual(bars(plain.seen))
      expect(seen.field, `${at}: the field`).toEqual(plain.seen.field)
      expect(await boxOf(page, '.mb-call'), `${at}: the slab`).toEqual(plain.slab)
      expectFits(seen, 'bosses-crowded', at, { ellipsis: face !== null })
      if (size === SMALL && query !== '') {
        expect(seen.field.width, at).toBeGreaterThanOrEqual(340)
        expect(seen.field.height, at).toBeGreaterThanOrEqual(300)
      }

      const lay = await bossLayout(page)
      expect(lay.bars.length, `${at}: two bars at most`).toBe(2)
      expect(lay.more?.text, `${at}: the others are "+N"`).toBe('+1')
      const parts = [...lay.bars.map((bar) => bar.box), lay.more!.box]
      for (const part of parts) {
        // inside the slab, under its title, on one line
        expect(part.left, `${at}: inside the slab`).toBeGreaterThanOrEqual(lay.slab.left)
        expect(part.right, `${at}: inside the slab`).toBeLessThanOrEqual(lay.slab.right)
        expect(part.bottom, `${at}: inside the slab`).toBeLessThanOrEqual(lay.slab.bottom)
        expect(part.top, `${at}: under the title`).toBeGreaterThanOrEqual(lay.title.bottom - 0.5)
      }
      for (let i = 1; i < parts.length; i++) {
        expect(parts[i]!.left, `${at}: the bars stand side by side`).toBeGreaterThanOrEqual(
          parts[i - 1]!.right,
        )
      }
      for (const bar of lay.bars) {
        expect(bar.named, `${at}: a bar in the slab names its boss`).toBe(true)
        expect(bar.lines, `${at}: a name never wraps`).toBe(1)
        expect(bar.ellipsis, at).toBe('ellipsis')
      }
      // the long name is cut, and says so with its ellipsis
      expect(lay.bars[0]!.cut, `${at}: the long name is cut`).toBe(true)
    }
  }
})

/**
 * A phone on its side 360 px high: the bonus cards there end a few pixels inside the Call button's top
 * edge (the column is that short), and the rush strip must find room between them and its title.
 */
const LOW: Size = { width: 640, height: 360 }

test('while a rush is on offer the bars are a strip along the top of the button, clear of its title and its marks', async ({
  page,
}, testInfo) => {
  // found in review: at 640 x 360 the strip lay 8.9 px over the bonus cards and the jar
  const low = testInfo.project.name === 'mobile' ? [{ size: LOW, query: '' }] : []
  for (const { size, query } of [...bossPlaces(testInfo.project.name), ...low]) {
    for (const face of FACES) {
      const at = `${atSize(size)}${query} in ${faceName(face)}`
      await open(page, 'rush', size, query)
      if (face) await useFace(page, face)
      const plain = { seen: await inspect(page), slab: await boxOf(page, '.mb-call') }

      await open(page, 'boss-rush', size, `${query}&longname`)
      if (face) await useFace(page, face)
      const seen = await inspect(page)
      expect(bars(seen), `${at}: the bars`).toEqual(bars(plain.seen))
      expect(seen.field, `${at}: the field`).toEqual(plain.seen.field)
      expect(await boxOf(page, '.mb-call'), `${at}: the slab`).toEqual(plain.slab)
      expectFits(seen, 'boss-rush', at, { ellipsis: face !== null })
      // the wave the rush would call is still on the button, whole
      await expect(page.locator('.mb-chip:not(.is-out)').first(), at).toBeVisible()

      const lay = await bossLayout(page)
      expect(lay.bars.length, at).toBe(2)
      expect(lay.more?.text, at).toBe('+2')
      expect(lay.crack, `${at}: the fixture wears the cracked star`).not.toBeNull()
      for (const part of [...lay.bars.map((bar) => bar.box), lay.more!.box]) {
        expect(part.left, `${at}: inside the button's width`).toBeGreaterThanOrEqual(lay.slab.left)
        expect(part.right, `${at}: inside the button's width`).toBeLessThanOrEqual(lay.slab.right)
        expect(part.top, `${at}: on the top edge`).toBeLessThan(lay.slab.top + 4)
        expect(part.bottom, `${at}: clear of the title`).toBeLessThanOrEqual(lay.title.top + 0.5)
        expect(overlaps(part, lay.crack!), `${at}: clear of the cracked star`).toBe(false)
      }
      for (const bar of lay.bars) expect(bar.named, `${at}: the strip is the bar alone`).toBe(false)

      // and clear of the tray above the button, also with a bonus in hand (its card rises)
      for (const armed of [null, BONUS_IDS[0]!]) {
        if (armed) {
          await page.evaluate(async (bonuses) => {
            const hud = window.mazebloomHud!
            hud.tweak({ bonuses })
            await hud.frame()
            await hud.frame()
          }, trayBonuses(armed))
          await page.waitForTimeout(250)
        }
        const covered = await page.evaluate(() => {
          const parts = [...document.querySelectorAll('.mb-bosses .mb-boss, .mb-bosses__more')]
            .filter((node) => node.checkVisibility())
            .map((node) => node.getBoundingClientRect())
          return [...document.querySelectorAll('.mb-card, .mb-jar')]
            .filter((node) => node.checkVisibility())
            .filter((node) => {
              const r = node.getBoundingClientRect()
              return parts.some(
                (p) =>
                  Math.min(p.right, r.right) - Math.max(p.left, r.left) > 0.5 &&
                  Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top) > 0.5,
              )
            })
            .map(
              (node) =>
                (node as HTMLElement).dataset.bonus ?? (node as HTMLElement).dataset.plant ?? node.className,
            )
        })
        expect(covered, `${at}${armed ? `, ${armed} in hand` : ''}: tray cards under the strip`).toEqual([])
      }
    }
  }
})

test('on a wide screen a lone boss bar adds its trait glyphs and its state word; a bar that cuts its name draws neither', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'traits and state are left out on a narrow viewport')
  const parts = (): Promise<{ name: string; cut: boolean; traits: number; state: string | null }[]> =>
    page.locator('.mb-bosses .mb-boss').evaluateAll((nodes) =>
      nodes.map((bar) => {
        const name = bar.querySelector('.mb-boss__name') as HTMLElement
        const traits = bar.querySelector('.mb-boss__traits')!
        const state = bar.querySelector('.mb-boss__state') as HTMLElement
        return {
          name: name.textContent ?? '',
          cut: name.scrollWidth > name.clientWidth + 1,
          traits: traits.checkVisibility() ? traits.querySelectorAll('canvas').length : 0,
          state: state.checkVisibility() ? state.textContent : null,
        }
      }),
    )

  // one boss: its name whole, the glyphs of its traits (but 'boss', which the bar says) and its state
  await open(page, 'boss-wave')
  expect(await parts()).toEqual([
    { name: INSECT_NAME, cut: false, traits: bossBarTraits(traitsOf('rhino')).length, state: 'Charging' },
  ])

  // Two bosses share the slab. The name comes first: a bar too narrow to hold it whole draws no glyph
  // and no state (both stay in its accessible value and on the pause sheet).
  await open(page, 'bosses-crowded')
  const two = await parts()
  expect(two.length).toBe(2)
  for (const bar of two) {
    expect(bar.name).toBe(INSECT_NAME)
    if (bar.cut)
      expect(bar, 'a cut name shares its bar with nothing').toMatchObject({ traits: 0, state: null })
  }
})

test('a press on a boss bar does nothing in the fight, and on the rush strip it presses Rush', async ({
  page,
  hasTouch,
}) => {
  const press = async (selector: string): Promise<void> => {
    const box = await boxOf(page, selector)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  }
  const pressed = async (): Promise<string[]> => (await names(page)).filter((name) => name !== 'markBoss')

  await open(page, 'boss-wave')
  await press('.mb-boss')
  expect(await pressed(), 'a bar in the slab is no tap target').toEqual([])

  await open(page, 'boss-rush')
  await press('.mb-boss')
  expect(await pressed(), 'the strip lies on the Rush button').toEqual(['call'])
})

test('pointing at a boss bar rings that boss on the field, and leaving it clears the ring', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a mouse')
  const marks = async (): Promise<unknown[]> =>
    (await log(page)).filter((e) => e.name === 'markBoss').map((e) => e.args[0])
  const hover = async (selector: string): Promise<void> => {
    const box = await boxOf(page, selector)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  }

  for (const state of ['bosses-crowded', 'boss-rush'] as const) {
    await open(page, state)
    await page.mouse.move(5, 300)
    await hover(`.mb-boss[data-insect="${FIRST_BOSS}"]`)
    expect(await marks(), state).toEqual([FIRST_BOSS])
    await hover(`.mb-boss[data-insect="${SECOND_BOSS}"]`)
    expect(await marks(), state).toEqual([FIRST_BOSS, SECOND_BOSS])
    // onto the rest of the button: no bar, no ring
    const call = await boxOf(page, '.mb-call__title')
    await page.mouse.move(call.x + call.width / 2, call.y + call.height / 2)
    expect(await marks(), state).toEqual([FIRST_BOSS, SECOND_BOSS, null])
    await hover(`.mb-boss[data-insect="${FIRST_BOSS}"]`)
    await page.mouse.move(5, 300)
    expect(await marks(), `${state}: off the tray`).toEqual([FIRST_BOSS, SECOND_BOSS, null, FIRST_BOSS, null])
  }
})

test('a touch never rings a boss', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'touch only')
  for (const state of ['boss-wave', 'boss-rush'] as const) {
    await open(page, state)
    const box = await boxOf(page, '.mb-boss')
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    expect(
      (await names(page)).filter((name) => name === 'markBoss'),
      state,
    ).toEqual([])
  }
})

test('the keyboard reaches the boss bars while the wave is fought; the focus rings the boss, and leaving clears it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  const marks = async (): Promise<unknown[]> =>
    (await log(page)).filter((e) => e.name === 'markBoss').map((e) => e.args[0])
  const focusedBar = (): Promise<{ id: string | null; ring: boolean }> =>
    page.evaluate(() => {
      const node = document.activeElement as HTMLElement
      const style = getComputedStyle(node)
      const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2
      return {
        id: node.classList.contains('mb-boss') ? (node.dataset.insect ?? null) : null,
        ring: node.matches(':focus-visible') && outlined,
      }
    })

  await open(page, 'bosses-crowded')
  // Tab from the top of the page until a bar has the focus: it is in the order of the playing screen
  let steps = 0
  while ((await focusedBar()).id === null && steps < 40) {
    await page.keyboard.press('Tab')
    steps++
  }
  expect(await focusedBar(), 'Tab reaches the first bar, with a focus ring').toEqual({
    id: String(FIRST_BOSS),
    ring: true,
  })
  expect(await marks()).toEqual([FIRST_BOSS])
  const bar = page.locator(`.mb-boss[data-insect="${FIRST_BOSS}"]`)
  await expect(bar).toHaveAttribute('role', 'meter')
  await expect(bar).toHaveAccessibleName(new RegExp(`^${INSECT_NAME}`))
  await expect(bar).toHaveAttribute('aria-valuetext', '62% health, charging')

  // the others leave and the first loses health: the bar in focus keeps it, and the ring stays on its boss
  const boss = (insectId: number, hp: number, state: string): BossBar => ({
    insectId,
    kind: 'rhino',
    name: INSECT_NAME,
    hp,
    traits: traitsOf('rhino'),
    state,
  })
  await page.evaluate(
    async (bosses) => {
      const hud = window.mazebloomHud!
      hud.tweak({ bosses, bossesMore: 0 })
      await hud.frame()
      await hud.frame()
    },
    [boss(FIRST_BOSS, 0.4, 'Charging'), boss(SECOND_BOSS, 0.18, '')],
  )
  await expect(bar).toBeFocused()
  await expect(bar).toHaveAttribute('aria-valuetext', '40% health, charging')
  expect(await marks()).toEqual([FIRST_BOSS])

  await page.keyboard.press('Tab')
  expect((await focusedBar()).id).toBe(String(SECOND_BOSS))
  expect(await marks()).toEqual([FIRST_BOSS, SECOND_BOSS])
  await page.keyboard.press('Shift+Tab')
  expect(await marks()).toEqual([FIRST_BOSS, SECOND_BOSS, FIRST_BOSS])
  await page.keyboard.press('Shift+Tab')
  expect((await focusedBar()).id).toBeNull()
  expect(await marks(), 'leaving the bars clears the ring').toEqual([
    FIRST_BOSS,
    SECOND_BOSS,
    FIRST_BOSS,
    null,
  ])

  // back on the first bar, its boss dies: the bar goes, and the ring with it
  await page.keyboard.press('Tab')
  expect((await focusedBar()).id).toBe(String(FIRST_BOSS))
  await page.evaluate(async () => {
    const hud = window.mazebloomHud!
    hud.tweak({ bosses: [] })
    await hud.frame()
    await hud.frame()
  })
  await expect(page.locator('.mb-bosses')).toBeHidden()
  expect(await marks(), 'a bar that goes takes its ring with it').toEqual([
    FIRST_BOSS,
    SECOND_BOSS,
    FIRST_BOSS,
    null,
    FIRST_BOSS,
    null,
  ])
})

test('the pause sheet lists the bosses alive with every trait in words, counts the rest, and no row is a button', async ({
  page,
}) => {
  await open(page, 'paused-bosses')
  const list = page.locator('.mb-paused .mb-bosslist')
  await expect(list).toBeVisible()
  const rows = list.locator('.mb-bossrow')
  await expect(rows).toHaveCount(2)
  const first = rows.first()
  for (const trait of traitsOf('rhino').filter((t) => t !== 'boss')) {
    await expect(first.locator('.mb-trait', { hasText: TRAIT_LABELS[trait] })).toBeVisible()
  }
  await expect(first).toContainText('Charging')
  await expect(first).toContainText('62%')
  await expect(first).toHaveAccessibleName(`${named('rhino')}, 62% health, charging`)
  await expect(list.locator('.mb-bossrows__more')).toHaveText('1 more boss')
  await expect(list.locator('button, a, [role="button"], [tabindex]')).toHaveCount(0)
  // with no boss alive the list is not there at all
  await open(page, 'paused')
  await expect(page.locator('.mb-paused .mb-bosslist')).toBeHidden()

  // a boss's card says every one of its traits in words
  await open(page, 'arrival-boss')
  await expect(page.locator('.mb-arrival__traits .mb-trait')).toHaveText(
    traitsOf('rhino').map((t) => TRAIT_LABELS[t]),
  )
})

test('each status of the selection has its own glyph, also on the docked sheet that prints no word', async ({
  page,
}) => {
  await open(page, 'selection-hasted')
  const rows = page.locator('.mb-status')
  await expect(rows).toHaveCount(3)
  const seen = await rows.evaluateAll((nodes) =>
    nodes.map((node) => ({
      kind: (node as HTMLElement).dataset.status,
      glyph: [...node.querySelectorAll('svg path')].map((path) => path.getAttribute('d')).join(' '),
      shown: node.querySelector('svg')!.checkVisibility(),
      seconds: node.querySelector('.mb-num')?.textContent ?? '',
    })),
  )
  expect(seen.map((s) => s.kind)).toEqual(['hasted', 'wilted', 'rooting'])
  expect(seen.map((s) => s.seconds)).toEqual(['7s', '3s', '1s'])
  expect(
    seen.every((s) => s.shown),
    'every glyph is drawn',
  ).toBe(true)
  expect(new Set(seen.map((s) => s.glyph)).size, 'three shapes, not one shape thrice').toBe(3)
})

test('a bonus that must land on a plant or near a bug says so beside its name; the blurb is left whole', async ({
  page,
}) => {
  for (const [state, id] of [
    ['hint-tea', 'tea'],
    ['hint-whistle', 'whistle'],
  ] as const) {
    await open(page, state)
    const strip = page.locator('.mb-strip[data-kind="hint"]')
    await expect(strip.locator('.mb-strip__title'), state).toHaveText(BONUSES[id].name)
    await expect(strip.locator('.mb-strip__aim'), state).toHaveText(AIM_TEXT[aimOf(id)])
    await expect(strip.locator('.mb-strip__text'), state).toHaveText(BONUSES[id].blurb)

    // Found in review: a hint that says the aim first in its own text (one reading of the contract's
    // comment on PlayingHud.hint) had the strip say it twice, and the blurb lost its last line. The
    // words stand once, beside the name, and the blurb is whole.
    await page.evaluate(
      async ({ title, text }) => {
        const hud = window.mazebloomHud!
        hud.tweak({ hint: { title, text } })
        await hud.frame()
        await hud.frame()
      },
      { title: BONUSES[id].name, text: `${AIM_TEXT[aimOf(id)]}. ${BONUSES[id].blurb}` },
    )
    await expect(strip.locator('.mb-strip__aim'), `${state}, said first`).toHaveText(AIM_TEXT[aimOf(id)])
    await expect(strip.locator('.mb-strip__text'), `${state}, said first`).toHaveText(BONUSES[id].blurb)
  }
  // a bonus that may land anywhere says nothing more, and neither does a plant
  await page.evaluate(async (bonuses) => {
    const hud = window.mazebloomHud!
    hud.tweak({ bonuses, hint: { title: 'Bug Spray', text: 'A cloud.' } })
    await hud.frame()
    await hud.frame()
  }, trayBonuses('spray'))
  await expect(page.locator('.mb-strip__aim')).toBeHidden()
  await open(page, 'hint')
  await expect(page.locator('.mb-strip__aim')).toBeHidden()
})

test('a level a boss walks on wears the boss badge, its glyph and its word, and says so to a screen reader', async ({
  page,
}) => {
  await open(page, 'menu-areas')
  const card = page.locator('.mb-level[data-level="fixture-1-4"]')
  await expect(card.locator('.mb-level__boss')).toBeVisible()
  await expect(card.locator('.mb-level__boss')).toHaveText(TRAIT_LABELS.boss)
  await expect(card.locator('.mb-level__boss canvas')).toBeVisible()
  await expect(card).toHaveAccessibleName(new RegExp(BOSS_LEVEL_TEXT))
  await expect(page.locator('.mb-level__boss:visible')).toHaveCount(1)
})

test('a wave chip draws the first trait of each new bug as a glyph, and the button says them all', async ({
  page,
}) => {
  await open(page, 'wave-new-bugs')
  const call = page.locator('.mb-call')
  for (const id of ['leafcutter', 'nurse', 'stink', 'rhino'] as const) {
    const label = await call.evaluate((node) => node.getAttribute('aria-label') ?? '')
    expect(label, id).toContain(named(id))
  }
  // every drawn species of these four wears its trait's glyph beside its count
  const glyphs = await page
    .locator('.mb-chip__bugs:not(.is-out)')
    .evaluateAll((nodes) => nodes.map((node) => node.querySelectorAll('canvas').length))
  expect(glyphs.length).toBeGreaterThan(0)
  expect(glyphs.every((count) => count === 2)).toBe(true)
})
