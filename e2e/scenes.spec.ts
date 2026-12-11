import { PALETTE } from '../src/render/palette.ts'
import { expect, test } from './helpers.ts'

/**
 * The renderer review page (dev/scene.html, src/render/scenes.ts). Each scene checks its own set-up and
 * throws when a step of it is refused. A retune once left two of them refused (a bonus with no charge
 * left, a maze dearer than the level's dew), and nobody saw until the page was opened: every scene is
 * set up here on every run.
 *
 * A CAMPAIGN spec in all but its imports: it names no level and pins no number, but the scenes are staged
 * on the shipping levels' terrain and waves and play by the shipping definitions (only their dew, charges
 * and tray are the scenes' own). A retune that leaves a scene without its moment (a species that no
 * longer reaches the fold, a maze the new terrain cuts) fails here, and the repair is in scenes.ts.
 *
 * The list of scenes is checked against the page's own.
 */
const SCENES = [
  'calm',
  'maze',
  'battle',
  'crowd',
  'ghost-ok',
  'ghost-bad',
  'ghost-grow',
  'ghost-spray',
  'ghost-fire',
  'ghost-dare',
  'selected',
  'bitten',
  'tiers',
  'paving',
  'pop',
  'thrust',
  'lash',
  'death',
  'bloom',
  'ignite',
  'gaits',
  'upgrade',
  'undo',
  'hints',
  'shots',
  'burst',
  'sting',
  'band',
  'blinds',
  'burr-aim',
  'burrs',
  'snips',
  'snips-ghost',
  'snips-walk',
  'rails',
  'charge',
  'stench',
  'heal',
  'strike',
  'swoop',
  'wilt',
  'ghost-can',
  'ghost-tea',
  'tea',
  'mud',
]

/** A review page for development: one shape of window is enough. */
const DESKTOP_ONLY = 'the renderer review page is checked on desktop'

test('the list of scenes here is the page’s own', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await page.goto('/dev/scene.html?scene=no-such-scene')
  const info = page.locator('#info')
  await expect(info).toContainText('unknown scene "no-such-scene"')
  const offered = ((await info.textContent()) ?? '').split('Try: ')[1]!.split(', ')
  expect(offered.toSorted()).toEqual(SCENES.toSorted())
})

for (const scene of SCENES) {
  test(`${scene}: the scene sets up and draws`, async ({ page, errors }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
    await page.goto(`/dev/scene.html?scene=${scene}&freeze=1&advance=2`)
    // a frozen page offers its hook only once the scene stands; a refused step throws before that
    await expect
      .poll(
        async () =>
          errors.length > 0 ? errors.join('; ') : String(await page.evaluate(() => '__scene' in window)),
        { message: `${scene} is set up` },
      )
      .toBe('true')
    await expect(page.locator('#info')).toHaveText(`${scene} (frozen)`)
    const drawn = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
      const mid = canvas.getContext('2d')!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data
      return { width: canvas.width, alpha: mid[3] }
    })
    expect(drawn.width).toBeGreaterThan(0)
    // the middle of the bed is painted
    expect(drawn.alpha).toBe(255)
  })
}

/** What window.__scene offers of the page's hook (src/render/scenes.ts) that the tests below read. */
interface SceneHook {
  point(gx: number, gy: number): { x: number; y: number }
  cell: number
  plants(): { id: number; kind: string; tier: number; x: number; y: number }[]
  ground(char: string): { x: number; y: number }[]
  shots(): { x: number; y: number; radius: number; pips: number }[]
  burred(): { x: number; y: number; left: number }[]
  band(): { lit: SceneCell[]; hidden: SceneCell[] }
  blinds(): SceneCell[]
  bare(): SceneCell[]
  burr(): { routes: (number[] | null)[]; coverage: number[]; cells: number; cols: number } | null
  marks(): {
    snips: { id: number; x: number; y: number }[]
    struck: number[]
    ghost: boolean
    rails: SceneCell[][]
    marked: { id: number; x: number; y: number } | null
  }
  mud(): SceneCell[]
}

/** A cell as the hook gives it: its screen centre and its place on the grid. */
interface SceneCell {
  x: number
  y: number
  gx: number
  gy: number
}

/**
 * How many of a square grid of sample points in a part of a cell are painted exactly one of `colours`.
 * A cell is named by the screen position of its centre, the part in cell units from its top-left corner.
 */
async function painted(
  page: import('@playwright/test').Page,
  centres: { x: number; y: number }[],
  colours: string[],
  part: { x0: number; y0: number; x1: number; y1: number },
): Promise<number[]> {
  return page.evaluate(
    ({ centres, colours, part }) => {
      const hook = (window as unknown as { __scene: SceneHook }).__scene
      const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
      const ratio = canvas.width / canvas.clientWidth
      // One copy, read back once: reading the drawn canvas pixel by pixel makes Chrome warn (the suite
      // fails on a console warning), and a copy made for reading says so.
      const copy = document.createElement('canvas')
      copy.width = canvas.width
      copy.height = canvas.height
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      reader.drawImage(canvas, 0, 0)
      const pixels = reader.getImageData(0, 0, copy.width, copy.height).data
      const wanted = new Set(colours.map((c) => c.toLowerCase()))
      const hex = (v: number): string => v.toString(16).padStart(2, '0')
      const STEPS = 24
      return centres.map((centre) => {
        const corner = { x: centre.x - hook.cell / 2, y: centre.y - hook.cell / 2 }
        let hits = 0
        for (let i = 0; i < STEPS; i++) {
          for (let k = 0; k < STEPS; k++) {
            const x = corner.x + (part.x0 + ((i + 0.5) / STEPS) * (part.x1 - part.x0)) * hook.cell
            const y = corner.y + (part.y0 + ((k + 0.5) / STEPS) * (part.y1 - part.y0)) * hook.cell
            const px = Math.round(x * ratio)
            const py = Math.round(y * ratio)
            if (px < 0 || py < 0 || px >= copy.width || py >= copy.height) continue
            const at = (py * copy.width + px) * 4
            if (wanted.has(`#${hex(pixels[at]!)}${hex(pixels[at + 1]!)}${hex(pixels[at + 2]!)}`)) hits++
          }
        }
        return hits
      })
    },
    { centres, colours, part },
  )
}

/**
 * How many of a square grid of sample points in a part of a cell are darker than `luma` (0 to 255): the
 * hatching of a band is ink laid thin over the straw, so it is told by how dark a cell has gone, not by
 * one exact colour.
 */
async function darkened(
  page: import('@playwright/test').Page,
  centres: { x: number; y: number }[],
  luma: number,
  part: { x0: number; y0: number; x1: number; y1: number },
): Promise<number[]> {
  return page.evaluate(
    ({ centres, luma, part }) => {
      const hook = (window as unknown as { __scene: SceneHook }).__scene
      const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
      const ratio = canvas.width / canvas.clientWidth
      const copy = document.createElement('canvas')
      copy.width = canvas.width
      copy.height = canvas.height
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      reader.drawImage(canvas, 0, 0)
      const pixels = reader.getImageData(0, 0, copy.width, copy.height).data
      const STEPS = 24
      return centres.map((centre) => {
        const corner = { x: centre.x - hook.cell / 2, y: centre.y - hook.cell / 2 }
        let hits = 0
        for (let i = 0; i < STEPS; i++) {
          for (let k = 0; k < STEPS; k++) {
            const x = corner.x + (part.x0 + ((i + 0.5) / STEPS) * (part.x1 - part.x0)) * hook.cell
            const y = corner.y + (part.y0 + ((k + 0.5) / STEPS) * (part.y1 - part.y0)) * hook.cell
            const at = (Math.round(y * ratio) * copy.width + Math.round(x * ratio)) * 4
            const l = 0.299 * pixels[at]! + 0.587 * pixels[at + 1]! + 0.114 * pixels[at + 2]!
            if (l < luma) hits++
          }
        }
        return hits
      })
    },
    { centres, luma, part },
  )
}

const median = (list: number[]): number => list.toSorted((a, b) => a - b)[list.length >> 1] ?? 0

/** Reads the page's hook: `read` runs in the page, so it may use nothing from here. */
async function hook<T>(page: import('@playwright/test').Page, read: (hook: SceneHook) => T): Promise<T> {
  return page.evaluate(`(${read.toString()})(window.__scene)`) as Promise<T>
}

async function open(
  page: import('@playwright/test').Page,
  errors: string[],
  scene: string,
  advance = 30,
): Promise<void> {
  await page.goto(`/dev/scene.html?scene=${scene}&freeze=1&advance=${advance}`)
  await expect
    .poll(
      async () =>
        errors.length > 0 ? errors.join('; ') : String(await page.evaluate(() => '__scene' in window)),
      { message: `${scene} is set up` },
    )
    .toBe('true')
}

test('tiers: every attacker stands at each of its tiers and wears that many pips', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'tiers')
  const plants = await page.evaluate(() =>
    (window as unknown as { __scene: SceneHook }).__scene.plants().map((p) => ({ ...p })),
  )
  const attackers = [...new Set(plants.filter((p) => p.tier > 1).map((p) => p.kind))]
  expect(attackers.length).toBeGreaterThanOrEqual(3)
  for (const kind of attackers) {
    expect(
      plants
        .filter((p) => p.kind === kind)
        .map((p) => p.tier)
        .toSorted(),
      kind,
    ).toEqual(expect.arrayContaining([1, 2, 3]))
  }
  // The pips are the bright buds along the base of the cell: none, one, two. Counted in pixels, a plant
  // of tier 3 shows about twice the bud of a plant of tier 2, and a plant of tier 1 shows none there.
  const base = { x0: 0.1, y0: 0.76, x1: 0.9, y1: 1 }
  for (const kind of attackers) {
    const of = (tier: number): { x: number; y: number }[] =>
      plants.filter((p) => p.kind === kind && p.tier === tier)
    const count = async (tier: number): Promise<number> =>
      Math.min(...(await painted(page, of(tier), [PALETTE.sprout], base)))
    const [one, two, three] = [await count(1), await count(2), await count(3)]
    expect(one, `${kind} tier 1`).toBe(0)
    expect(two, `${kind} tier 2`).toBeGreaterThan(0)
    expect(three, `${kind} tier 3`).toBeGreaterThan(two * 1.5)
  }
})

test('paving: flagstones are painted where the trail crosses, and soil is not', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'paving')
  const stone = [PALETTE.paving, PALETTE.pavingLight, PALETTE.pavingDark]
  const whole = { x0: 0, y0: 0, x1: 1, y1: 1 }
  // The page says where its map has flagstones and where soil: no cell of a level is named here.
  const ground = await page.evaluate(() => {
    const hook = (window as unknown as { __scene: SceneHook }).__scene
    return { paving: hook.ground('='), soil: hook.ground('.') }
  })
  expect(ground.paving.length).toBeGreaterThan(0)
  expect(ground.soil.length).toBeGreaterThan(ground.paving.length)
  const samples = 24 * 24
  // A flagstone cell is mostly stone, even with the trail's arrows over it. One of them is under the
  // refused ghost the scene aims, which covers its stones.
  const stony = (await painted(page, ground.paving, stone, whole)).filter((hits) => hits > samples / 2)
  expect(stony.length).toBeGreaterThanOrEqual(ground.paving.length - 1)
  // No cell of soil has any stone on it, whatever stands there.
  expect(await painted(page, ground.soil, stone, whole)).toEqual(ground.soil.map(() => 0))
})

test('shots: a pod in the air shows where it will burst, as a ring of its splash', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'shots', 2)
  const { shots, cell } = await hook(page, (h) => ({ shots: h.shots(), cell: h.cell }))
  expect(shots.length).toBeGreaterThan(0)
  for (const shot of shots) {
    expect(shot.radius).toBeGreaterThan(0)
    // The ring is cream on ink: cream round the impact point, out to the splash.
    const reach = shot.radius / cell + 0.15
    const ring = { x0: 0.5 - reach, y0: 0.5 - reach, x1: 0.5 + reach, y1: 0.5 + reach }
    const [cream] = await painted(page, [shot], [PALETTE.cream], ring)
    expect(cream, 'cream of the landing ring').toBeGreaterThan(8)
  }
})

test('band: what a selected plant cannot see is hatched, what it covers is not', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'band', 2)
  const { band, bare } = await hook(page, (h) => ({ band: h.band(), bare: h.bare() }))
  const key = (c: SceneCell): string => `${c.gx},${c.gy}`
  const hidden = new Set(band.hidden.map(key))
  const lit = new Set(band.lit.map(key))
  // Only bare cells are compared: nothing else on them darkens the straw.
  const hiddenBare = bare.filter((c) => hidden.has(key(c)))
  const litBare = bare.filter((c) => lit.has(key(c)))
  const elsewhere = bare.filter((c) => !hidden.has(key(c)) && !lit.has(key(c)))
  expect(hiddenBare.length).toBeGreaterThan(0)
  expect(elsewhere.length).toBeGreaterThan(0)
  const inner = { x0: 0.15, y0: 0.15, x1: 0.85, y1: 0.85 }
  const LUMA = 150
  const hatched = await darkened(page, hiddenBare, LUMA, inner)
  const plain = await darkened(page, elsewhere, LUMA, inner)
  // Every hidden cell carries its strokes; a cell outside the band, as a rule, none to speak of.
  expect(Math.min(...hatched)).toBeGreaterThan(Math.max(20, 3 * median(plain)))
  if (litBare.length > 0) {
    expect(median(await darkened(page, litBare, LUMA, inner))).toBeLessThan(Math.min(...hatched) / 2)
  }
})

test('blinds: a placement that would take a plant’s line crosses out every cell it would take', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'blinds', 2)
  const { blinds, bare, plants } = await hook(page, (h) => ({
    blinds: h.blinds(),
    bare: h.bare(),
    plants: h.plants(),
  }))
  expect(blinds.length).toBeGreaterThan(0)
  const middle = { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 }
  // A cream cross on each lost cell, but the one the aimed plant itself would stand on: the ghost is drawn
  // over its cross.
  const crossed = (await painted(page, blinds, [PALETTE.cream], middle)).filter((hits) => hits > 4)
  expect(crossed.length).toBeGreaterThanOrEqual(blinds.length - 1)
  // And none on a bare cell it would not take, away from the plants and their rings.
  const lost = new Set(blinds.map((c) => `${c.gx},${c.gy}`))
  const cell = await hook(page, (h) => h.cell)
  const nearPlant = (c: SceneCell): boolean =>
    plants.some((p) => Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) < 2 * cell)
  const away = bare.filter((c) => !lost.has(`${c.gx},${c.gy}`) && !nearPlant(c))
  expect(away.length).toBeGreaterThan(0)
  expect(await painted(page, away, [PALETTE.cream], middle)).toEqual(away.map(() => 0))
})

/** What the scene's burr plant is worth, as the hook gives the sim's facts about it. */
type BurrFacts = NonNullable<ReturnType<SceneHook['burr']>>

/**
 * A burr plant's worth by presentation.md ("a burr plant's worth"), worked out here from the sim's own
 * routes and coverage and never with the trail's code: on each route with a cell in the coverage, the
 * earliest such cell i and the steps left, route.length - 1 - i; the line speaks of the largest; the
 * stretch runs from i for the burr's wear in cells, or to the apple. "N of M" puts the shorter first: the
 * wear when the route is longer, the steps left when the burr outlasts the route. A burr that never wears
 * off lasts "all" the steps.
 */
function burrWorthByRule(facts: BurrFacts): { line: string; on: number[]; off: number[] } | null {
  let steps = -1
  const on = new Set<number>()
  const off = new Set<number>()
  for (const route of facts.routes) {
    if (!route) continue
    const first = route.findIndex((cell) => facts.coverage.includes(cell))
    if (first < 0) {
      for (const cell of route) off.add(cell)
      continue
    }
    steps = Math.max(steps, route.length - 1 - first)
    const end = facts.cells < 0 ? route.length - 1 : Math.min(route.length - 1, first + facts.cells)
    route.forEach((cell, k) => (k >= first && k <= end ? on : off).add(cell))
  }
  if (steps < 0) return null
  for (const cell of on) off.delete(cell)
  const line =
    facts.cells < 0
      ? `burrs last all ${steps} cells`
      : steps >= facts.cells
        ? `burrs last ${facts.cells} of ${steps} cells`
        : `burrs last ${steps} of ${facts.cells} cells`
  return { line, on: [...on], off: [...off] }
}

/** Grid cells as the hook would name them: the screen centre of each and its place on the grid. */
async function onScreen(
  page: import('@playwright/test').Page,
  cells: number[],
  cols: number,
): Promise<SceneCell[]> {
  return page.evaluate(
    ({ cells, cols }) => {
      const hook = (window as unknown as { __scene: SceneHook }).__scene
      return cells.map((c) => {
        const gx = c % cols
        const gy = (c - gx) / cols
        return { ...hook.point(gx + 0.5, gy + 0.5), gx, gy }
      })
    },
    { cells, cols },
  )
}

/** Keeps every string the page draws on a canvas (window.__drawnText): what the player can read. */
async function recordText(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    const drawn: string[] = []
    ;(window as unknown as { __drawnText: string[] }).__drawnText = drawn
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      drawn.push(String(text))
      if (maxWidth === undefined) fill.call(this, text, x, y)
      else fill.call(this, text, x, y, maxWidth)
    }
  })
}

/** The burr lines drawn on the frame the hook is asked to play now. */
async function burrLinesDrawn(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __scene: { advance(frames: number): number }; __drawnText: string[] }
    w.__drawnText.length = 0
    w.__scene.advance(1)
    return w.__drawnText.filter((t) => t.startsWith('burrs'))
  })
}

test('burr-aim: an aimed burr plant strews husk specks as far as its burrs would last', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await recordText(page)
  await open(page, errors, 'burr-aim', 2)
  const facts = await hook(page, (h) => h.burr())
  expect(facts).not.toBeNull()
  const worth = burrWorthByRule(facts!)
  expect(worth).not.toBeNull()
  // The line under the badge is the one the rule gives, word for word, and the only one.
  expect(await burrLinesDrawn(page)).toEqual([worth!.line])
  const on = await onScreen(page, worth!.on, facts!.cols)
  const off = await onScreen(page, worth!.off, facts!.cols)
  expect(on.length).toBeGreaterThan(0)
  expect(off.length).toBeGreaterThan(0)
  const whole = { x0: 0, y0: 0, x1: 1, y1: 1 }
  const specks = await painted(page, on, [PALETTE.burr], whole)
  // Specks are small: most cells of the stretch show some, and no route cell past it shows any.
  expect(specks.filter((n) => n > 0).length).toBeGreaterThan(on.length / 2)
  expect(await painted(page, off, [PALETTE.burr], whole)).toEqual(off.map(() => 0))
})

test('burrs: a burr plant selected in a fight says what it is worth with the trail hidden', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await recordText(page)
  await open(page, errors, 'burrs', 2)
  const facts = await hook(page, (h) => h.burr())
  expect(facts).not.toBeNull()
  const worth = burrWorthByRule(facts!)
  expect(worth).not.toBeNull()
  expect(await burrLinesDrawn(page)).toEqual([worth!.line])
})

test('burrs: a burred bug carries its burr through the fight', async ({ page, errors }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'burrs', 2)
  const burred = await hook(page, (h) => h.burred())
  expect(burred.length).toBeGreaterThan(0)
  const cell = await hook(page, (h) => h.cell)
  // The burr rides beside the body: burr-coloured pixels within a cell of each burred bug.
  const near = { x0: 0, y0: 0, x1: 1, y1: 1 }
  const hits = await painted(page, burred, [PALETTE.burr], near)
  expect(hits.filter((n) => n > 0).length, `burrs drawn at ${cell} px a cell`).toBeGreaterThan(0)
})

// --- slice 2: the marks of the ground insects and the three new bonuses ---------------------------

test('mud: every cell of the Watering Can turns to mud, darker than the bare straw', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  // A second after the drop: the splash is over and the mud has settled.
  await open(page, errors, 'mud', 70)
  const { mud, bare } = await hook(page, (h) => ({ mud: h.mud(), bare: h.bare() }))
  expect(mud.length).toBeGreaterThan(0)
  // The corners of a cell, clear of the bugs wading down the middle row.
  const corner = { x0: 0.08, y0: 0.08, x1: 0.3, y1: 0.3 }
  const samples = 24 * 24
  // Laid over the straw at a little below full strength, mud is told by how dark the cell has gone.
  const dark = await darkened(page, mud, 120, corner)
  expect(dark.every((hits) => hits > samples * 0.6)).toBe(true)
  const dry = await darkened(page, bare.slice(0, 6), 120, corner)
  expect(dry.every((hits) => hits < samples * 0.2)).toBe(true)
})

test('strike: the aimed Bird Whistle rings the bug it would take', async ({ page, errors }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'strike', 2)
  const { marked, cell } = await hook(page, (h) => ({ marked: h.marks().marked, cell: h.cell }))
  expect(marked).not.toBeNull()
  // The ring is cream arcs on ink round the bug: cream in a band round it.
  const reach = 0.75
  const ring = { x0: 0.5 - reach, y0: 0.5 - reach, x1: 0.5 + reach, y1: 0.5 + reach }
  const [cream] = await painted(page, [marked!], [PALETTE.cream], ring)
  expect(cream, 'cream of the ring').toBeGreaterThan(8)
  expect(cell).toBeGreaterThan(0)
})

test('snips: the attackers a due Leafcutter will cut wear the scissors, and no wall does', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'snips', 2)
  const { snips, plants } = await hook(page, (h) => ({ snips: h.marks().snips, plants: h.plants() }))
  expect(snips.length).toBeGreaterThan(0)
  for (const mark of snips) {
    const plant = plants.find((p) => p.id === mark.id)
    expect(plant?.kind).not.toBe('bramblet')
  }
  // The scissors sit at the bottom right of the plant's cell: cream blades on ink.
  const spot = { x0: 0.62, y0: 0.5, x1: 1, y1: 0.98 }
  const cream = await painted(page, snips, [PALETTE.cream], spot)
  expect(cream.every((hits) => hits > 4)).toBe(true)
})

test('snips-walk: a walking Leafcutter’s marks show with the trail hidden', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'snips-walk', 2)
  const { snips } = await hook(page, (h) => ({ snips: h.marks().snips }))
  expect(snips.length).toBeGreaterThan(0)
})

test('snips-ghost: an attacker aimed where it would be cut first takes the mark, struck on the old one', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'snips-ghost', 2)
  const marks = await hook(page, (h) => h.marks())
  expect(marks.ghost).toBe(true)
  expect(marks.struck.length).toBeGreaterThan(0)
})

test('rails: the straights a due beetle will charge carry rails, two cells long at least', async ({
  page,
  errors,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', DESKTOP_ONLY)
  await open(page, errors, 'rails', 2)
  const rails = await hook(page, (h) => h.marks().rails)
  expect(rails.length).toBeGreaterThan(0)
  for (const rail of rails) {
    expect(rail.length).toBeGreaterThanOrEqual(2)
    // A bar along both edges of every cell of it: cream on ink near the top and the bottom edge.
    const edges = await painted(page, rail, [PALETTE.cream], { x0: 0.2, y0: 0, x1: 0.8, y1: 0.12 })
    const other = await painted(page, rail, [PALETTE.cream], { x0: 0.2, y0: 0.88, x1: 0.8, y1: 1 })
    // Either pair of edges, as the straight runs across or down the screen.
    const across = await painted(page, rail, [PALETTE.cream], { x0: 0, y0: 0.2, x1: 0.12, y1: 0.8 })
    const down = await painted(page, rail, [PALETTE.cream], { x0: 0.88, y0: 0.2, x1: 1, y1: 0.8 })
    const lit = rail.map((_, i) => Math.min(edges[i]!, other[i]!) > 0 || Math.min(across[i]!, down[i]!) > 0)
    expect(lit.filter(Boolean).length).toBeGreaterThanOrEqual(rail.length - 1)
  }
})
