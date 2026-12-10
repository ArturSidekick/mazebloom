/**
 * Takes a screenshot of a running page, for looking at the game without a human.
 *
 *   node scripts/shot.ts --url http://localhost:5173/ --out /tmp/shot.png
 *        [--width 1280] [--height 800] [--scale 1] [--mobile]
 *        [--eval "window.__game.startLevel('first-furrow')"]... [--wait 400] [--full]
 *
 * --mobile   emulate a touch phone (390 x 844 at 3x unless width/height/scale are given)
 * --eval     JavaScript to run in the page before the shot; repeatable, run in order, awaited
 * --wait     milliseconds to wait after load and after each --eval (default 400)
 * --full     capture the full scrollable page instead of the viewport
 *
 * Console errors and page errors are printed, and make the exit code 1.
 */
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    out: { type: 'string' },
    width: { type: 'string' },
    height: { type: 'string' },
    scale: { type: 'string' },
    mobile: { type: 'boolean', default: false },
    eval: { type: 'string', multiple: true },
    wait: { type: 'string', default: '400' },
    full: { type: 'boolean', default: false },
  },
})

if (!values.url || !values.out) {
  console.error('usage: node scripts/shot.ts --url <url> --out <file.png> [options]')
  process.exit(2)
}

const mobile = values.mobile
const width = Number(values.width ?? (mobile ? 390 : 1280))
const height = Number(values.height ?? (mobile ? 844 : 800))
const scale = Number(values.scale ?? (mobile ? 3 : 1))
const wait = Number(values.wait)

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: scale,
  hasTouch: mobile,
  isMobile: mobile,
  reducedMotion: 'no-preference',
})
const page = await context.newPage()
const problems: string[] = []
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console.error: ${m.text()}`)
})

await page.goto(values.url, { waitUntil: 'load' })
await page.waitForTimeout(wait)
for (const code of values.eval ?? []) {
  await page.evaluate(code)
  await page.waitForTimeout(wait)
}
await page.screenshot({ path: values.out, fullPage: values.full })
await browser.close()

for (const p of problems) console.error(p)
console.log(`saved ${values.out} (${width}x${height} @${scale}x)`)
process.exit(problems.length > 0 ? 1 : 0)
