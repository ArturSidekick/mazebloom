import type { Command } from '../src/sim/types.ts'
import { CROWD, TEST_DEFS } from './fixtures.ts'
import { advance, boot, expect, frameCosts, practice, send, state, test, timeFrames } from './helpers.ts'

/**
 * The frame callback's budget: with the largest crowd on the field, the game's frame callback on a phone
 * throttled four times stays under 16 ms at the 95th percentile, and none is over 50 ms. This is not
 * finish line 4: the callback only queues the canvas's draw calls, and the browser rasterises them after
 * it (see CLAUDE.md, `npm run perf`). MECHANIC spec: the fixture
 * level CROWD on TEST_DEFS, so no retune moves it.
 *
 * A frame time taken beside other workers is not a measurement, so this runs only under `npm run perf`
 * (PERF set: the production build, the phone project, one worker, nothing else on the machine) and is
 * listed as skipped everywhere else.
 */

const SECONDS = 10
/** At least this many insects must have stood on the field at once while the frames were timed. */
const CROWDED = 30
/** How far into the wave the timing starts: the burrow has let out most of its forty ants by then. */
const WAVE_SECONDS_BEFORE = 5

/**
 * Twenty sighted plants (ten Arrowleaf and ten Duskbloom: 2400 of the level's 3000 dew at the fixture
 * prices) standing as four walls across the bed, so the trail winds 27 cells through them. On so long a
 * way the ants outlive the first volleys and crowd the field while the plants test their lines of
 * sight through the walls. Measured headless over the timed span: 25 insects at its start, 39 at the
 * most, never fewer than 25; 12 of the 20 plants strike, 47 attacks in all.
 *
 *   A A A . . . . D . . .
 *   . . A . A . . D . D .
 *   E . A . A # . D . D @
 *   . . A . A . . D . D D
 *   . . . . A . . . . D D
 */
const STAND: [kind: 'arrowleaf' | 'duskbloom', x: number, y: number][] = [
  ['arrowleaf', 0, 0],
  ['arrowleaf', 1, 0],
  ['arrowleaf', 2, 0],
  ['arrowleaf', 2, 1],
  ['arrowleaf', 2, 2],
  ['arrowleaf', 2, 3],
  ['arrowleaf', 4, 1],
  ['arrowleaf', 4, 2],
  ['arrowleaf', 4, 3],
  ['arrowleaf', 4, 4],
  ['duskbloom', 7, 0],
  ['duskbloom', 7, 1],
  ['duskbloom', 7, 2],
  ['duskbloom', 7, 3],
  ['duskbloom', 9, 1],
  ['duskbloom', 9, 2],
  ['duskbloom', 9, 3],
  ['duskbloom', 9, 4],
  ['duskbloom', 10, 3],
  ['duskbloom', 10, 4],
]

const percentile = (sorted: number[], p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0

test('frame budget: twenty sighted plants and a crowd of forty ants on a 4x throttled phone', async ({
  page,
}, testInfo) => {
  test.skip(!process.env.PERF, 'a frame budget is measured alone: npm run perf')
  test.skip(testInfo.project.name !== 'mobile', 'the phone profile')
  test.setTimeout(120_000)

  await timeFrames(page)
  await boot(page)
  await practice(page, CROWD)
  const placed = await send(page, ...STAND.map(([plant, x, y]): Command => ({ type: 'place', plant, x, y })))
  expect(placed.plants, 'every plant stands').toHaveLength(STAND.length)
  const price = STAND.reduce((sum, [kind]) => sum + TEST_DEFS.plants[kind].tiers[0]!.cost, 0)
  expect(placed.dew).toBe(CROWD.startDew - price)

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await send(page, { type: 'call' })
  await advance(page, WAVE_SECONDS_BEFORE * 60)
  const before = await state(page)
  expect(before.phase).toBe('wave')
  expect(before.speed).toBe(1)
  expect(before.paused).toBe(false)

  // The crowd is read now and then while the frames are timed: the budget is taken on a crowd.
  let peak = before.insects
  let timing = true
  const watch = (async () => {
    while (timing) {
      peak = Math.max(peak, (await state(page)).insects)
      await page.waitForTimeout(250)
    }
  })()
  const { costs, stamps } = await frameCosts(page, SECONDS)
  timing = false
  await watch
  const after = await state(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

  const sorted = costs.toSorted((a, b) => a - b)
  const p95 = percentile(sorted, 0.95)
  const worst = sorted.at(-1) ?? 0
  // Not judged (the budget is the callback's, slice-1.md section 4), only reported: the time between
  // frames, which also holds what the browser does outside the callback, and the frames it never ran.
  const gaps = stamps.slice(1).map((stamp, i) => stamp - stamps[i]!)
  const sortedGaps = gaps.toSorted((a, b) => a - b)
  const beat = percentile(sortedGaps, 0.5)
  const missed = gaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap / beat) - 1), 0)
  const report =
    `${costs.length} frames in ${SECONDS} s, ${STAND.length} plants, insects ${before.insects} at the start, ` +
    `${peak} at the most, ${after.insects} at the end; frame cost p50 ${percentile(sorted, 0.5).toFixed(2)} ms, ` +
    `p95 ${p95.toFixed(2)} ms, worst ${worst.toFixed(2)} ms; ${after.tick - before.tick} ticks ran; ` +
    `between frames p50 ${beat.toFixed(2)} ms, p95 ${percentile(sortedGaps, 0.95).toFixed(2)} ms, ` +
    `worst ${(sortedGaps.at(-1) ?? 0).toFixed(2)} ms, ${missed} frames missed`
  console.log(report)
  await testInfo.attach('frame budget', { body: report, contentType: 'text/plain' })

  expect(peak, 'insects on the field at once while the frames were timed').toBeGreaterThanOrEqual(CROWDED)
  expect(after.phase, 'the wave was still being fought').toBe('wave')
  expect(after.tick - before.tick, 'the game ran in real time').toBeGreaterThan((SECONDS - 2) * 60)
  expect(costs.length, 'frames were drawn').toBeGreaterThan(SECONDS * 30)
  expect(p95, 'the 95th percentile of a frame').toBeLessThan(16)
  expect(worst, 'the longest frame').toBeLessThanOrEqual(50)
})
