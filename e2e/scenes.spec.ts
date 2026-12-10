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
  'selected',
  'bitten',
  'pop',
  'thrust',
  'lash',
  'death',
  'bloom',
  'ignite',
  'gaits',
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
