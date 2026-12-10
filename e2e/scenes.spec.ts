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

async function open(page: import('@playwright/test').Page, errors: string[], scene: string): Promise<void> {
  await page.goto(`/dev/scene.html?scene=${scene}&freeze=1&advance=30`)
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
