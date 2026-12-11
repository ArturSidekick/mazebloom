import type { Page } from '@playwright/test'
import type { GameState } from '../src/game/hook.ts'
import { PALETTE } from '../src/render/palette.ts'
import type { BonusId, Command } from '../src/sim/types.ts'
import { AIM_TEXT } from '../src/ui/format.ts'
import { DROPS, SNIPS, TEST_DEFS } from './fixtures.ts'
import {
  boot,
  cellPoint,
  centreOf,
  drag,
  expect,
  gridOnScreen,
  holdAt,
  pointer,
  practice,
  press,
  send,
  state,
  test,
  traceField,
  tracedFrame,
  tracedFrameAt,
  type Point,
  type Traced,
} from './helpers.ts'
import { bodies, cellKey, drooping, fills, markRings, playHeadless } from './marks.ts'

/**
 * The three bonuses of slice 2, dropped with real input: the Watering Can's mud, Compost Tea on a wilted
 * plant and on a healthy one, the Bird Whistle. MECHANIC spec: the fixture levels DROPS (a lone ant a
 * wave, all five bonuses) and SNIPS (a Leafcutter that cuts a plant) on the frozen TEST_DEFS, started as
 * practice. What the field shows is read off a traced frame (marks.ts); what the drop did, from the hook
 * and from the same game played headless.
 */

type Grid = Awaited<ReturnType<typeof gridOnScreen>>

/** Drags bonus `id` from its card onto cell (x, y) and waits until a charge of it is spent. */
async function dropOn(page: Page, id: BonusId, x: number, y: number, touch: boolean): Promise<GameState> {
  const before = (await state(page)).charges[id] ?? 0
  await drag(page, await centreOf(page, `[data-bonus="${id}"]`), await cellPoint(page, x, y), touch)
  await expect.poll(async () => (await state(page)).charges[id], `a charge of ${id} spent`).toBe(before - 1)
  // let go of whatever is still in hand, so no ghost lies over the field that is read next
  if ((await state(page)).armed !== null) await page.keyboard.press('Escape')
  if (!touch) await page.mouse.move(2, 2)
  return state(page)
}

/** The cells of a frame where something was filled in `colour`. */
const cellsFilled = (frame: Traced[], grid: Grid, colour: string): string[] =>
  [...new Set(fills(frame, colour).map((p) => cellKey(grid.toGrid, p)))].sort()

test('the Watering Can turns nine cells to mud, and a bug crawls through them', async ({
  page,
  hasTouch,
}) => {
  const can = TEST_DEFS.bonuses.can.effect
  if (can.kind !== 'mud') throw new Error('the can makes no mud')
  // Headless: where the can lays its mud on (2,4) of the trail, and when the lone ant bites without it.
  let laid: string[] = []
  playHeadless(
    DROPS,
    { 0: [{ type: 'call' }], 20: [{ type: 'bonus', bonus: 'can', x: 2, y: 4 }] },
    40,
    (w) => {
      for (const e of w.events)
        if (e.type === 'bonusUsed')
          laid = e.cells.map((c) => `${c % w.cols},${Math.floor(c / w.cols)}`).sort()
    },
  )
  let dryBite = -1
  playHeadless(DROPS, { 0: [{ type: 'call' }] }, 1200, (w) => {
    if (dryBite < 0 && w.events.some((e) => e.type === 'bite')) dryBite = w.tick
  })
  expect(laid.length, 'a square of mud').toBe(can.size * can.size)

  await traceField(page)
  await boot(page)
  await practice(page, DROPS)
  const called = await send(page, { type: 'call' })
  const zero = called.tick - 1
  await dropOn(page, 'can', 2, 4, hasTouch)
  const grid = await gridOnScreen(page)
  expect(cellsFilled(await tracedFrame(page), grid, PALETTE.mud), 'mud on nine cells').toEqual(laid)

  // The ant wades through at a crawl: its bite comes well after the one of a dry trail.
  const bite = await page.evaluate(() => {
    const game = window.__game
    const bites = game.state().bites
    for (let i = 0; i < 3000 && game.state().bites === bites; i++) game.advance(1)
    return game.state().tick
  })
  expect(bite - zero, 'slowed in the mud').toBeGreaterThan(dryBite + 120)
})

// --- Compost Tea ---------------------------------------------------------------------------------------

test('Compost Tea poured on a wilted plant makes it spring upright at once', async ({ page, hasTouch }) => {
  const script: Record<number, Command[]> = {
    0: [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }],
    1: [{ type: 'call' }],
  }
  let cut: { tick: number; ticks: number } | null = null
  playHeadless(SNIPS, script, 300, (w) => {
    for (const e of w.events) if (e.type === 'wilted' && !cut) cut = { tick: w.tick, ticks: e.ticks }
  })
  if (!cut) throw new Error('the Leafcutter cut nothing headless')
  const wilt: { tick: number; ticks: number } = cut

  await traceField(page)
  await boot(page)
  await practice(page, SNIPS)
  await send(page, script[0]![0]!)
  const called = await send(page, { type: 'call' })
  const zero = called.tick - 2
  const grid = await gridOnScreen(page)
  const wiltedOn = (frame: Traced[]) => drooping(frame, grid.toGrid).includes('1,1')

  await holdAt(page, zero + wilt.tick + 30)
  expect(wiltedOn(await tracedFrame(page)), 'cut and drooping').toBe(true)
  await page.evaluate(() => window.__game.setPaused(false))
  await dropOn(page, 'tea', 1, 1, hasTouch)
  const after = await tracedFrameAt(page)
  expect(after.tick - zero, 'long before its wilt would have run out').toBeLessThan(
    wilt.tick + wilt.ticks - 60,
  )
  expect(wiltedOn(after.calls), 'upright at once').toBe(false)
  expect(cellsFilled(after.calls, grid, PALETTE.dew), 'and hasted').toContain('1,1')
})

test('Compost Tea poured on a healthy plant makes it attack faster and wear droplets', async ({
  page,
  hasTouch,
}) => {
  // Headless: what a Lancegrass beside the trail does to the lone ant of the first wave without tea.
  const place: Command = { type: 'place', plant: 'lancegrass', x: 3, y: 3 }
  const plain = playHeadless(DROPS, { 0: [place], 1: [{ type: 'call' }] }, 1200, () => {})
  const unhasted = plain.stats.damageBySource.plant
  expect(unhasted, 'the Lancegrass reaches the ant').toBeGreaterThan(0)

  await traceField(page)
  await boot(page)
  await practice(page, DROPS)
  await send(page, place)
  await send(page, { type: 'call' })
  await dropOn(page, 'tea', 3, 3, hasTouch)
  const grid = await gridOnScreen(page)
  const frame = await tracedFrame(page)
  const drops = fills(frame, PALETTE.dew).filter((p) => cellKey(grid.toGrid, p) === '3,3')
  expect(drops.length, 'droplets on the plant').toBeGreaterThan(0)
  expect(drops.length).toBeLessThanOrEqual(3)
  // Played out to the end of the wave: the hasted plant has struck the ant more than the plain one did.
  const done = await page.evaluate(() => {
    const game = window.__game
    for (let i = 0; i < 3000 && game.state().phase === 'wave'; i++) game.advance(1)
    return game.state()
  })
  expect(done.phase).toBe('calm')
  expect(done.stats!.damageBySource.plant, 'it attacked faster').toBeGreaterThan(unhasted)
})

// --- the Bird Whistle ----------------------------------------------------------------------------------

test('the Bird Whistle rings the bug it would take while it is aimed, and takes that bug', async ({
  page,
  hasTouch,
}) => {
  await traceField(page)
  await boot(page)
  await practice(page, DROPS)
  const called = await send(page, { type: 'call' })
  // the lone ant a few steps out of the burrow, in reach of (2,4) for some two seconds
  await expect.poll(async () => (await state(page)).tick).toBeGreaterThanOrEqual(called.tick + 40)
  const grid = await gridOnScreen(page)
  const hand = await pointer(page, hasTouch)
  await hand.down(await centreOf(page, '[data-bonus="whistle"]'))
  await hand.move(await cellPoint(page, 2, 4))
  // Aimed: one ring, round the ant.
  let ringed: Point | null = null
  await expect
    .poll(async () => {
      const frame = await tracedFrame(page)
      const [ant] = bodies(frame, 'ant')
      const rings = markRings(frame)
      if (!ant || rings.length !== 1) return false
      ringed = ant
      return Math.hypot(rings[0]!.x - ant.x, rings[0]!.y - ant.y) < 0.6 * grid.cell
    }, 'a ring round the ant')
    .toBe(true)
  expect(ringed).not.toBeNull()
  await hand.up()
  // Dropped: the blackbird takes that bug at once.
  await expect.poll(async () => (await state(page)).kills, 'the ant is taken').toBe(1)
  const s = await state(page)
  expect(s.charges.whistle).toBe(2)
  expect(s.insects).toBe(0)
  expect(s.stats!.damageBySource.strike).toBeGreaterThan(0)
})

// --- the description strip of a bonus in hand -----------------------------------------------------------

test('a bonus in hand shows its blurb in the strip and, for tea and the whistle, what it must land on', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  await practice(page, DROPS)
  const aims: Partial<Record<BonusId, string | null>> = {
    tea: AIM_TEXT.plant,
    whistle: AIM_TEXT.insect,
    can: null,
  }
  for (const [id, aim] of Object.entries(aims) as [BonusId, string | null][]) {
    await press(page, `[data-bonus="${id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBe(id)
    const strip = page.locator('.mb-strip[data-kind="hint"]')
    await expect(strip.locator('.mb-strip__title'), id).toHaveText(TEST_DEFS.bonuses[id].name)
    await expect(strip.locator('.mb-strip__text'), id).toHaveText(TEST_DEFS.bonuses[id].blurb)
    if (aim) await expect(strip.locator('.mb-strip__aim'), id).toHaveText(aim)
    else await expect(strip.locator('.mb-strip__aim'), id).toBeHidden()
    // and the hint the hook reads is the blurb alone, after the name
    expect((await state(page)).hint, id).toBe(`${TEST_DEFS.bonuses[id].name}: ${TEST_DEFS.bonuses[id].blurb}`)
    await press(page, `[data-bonus="${id}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).armed).toBeNull()
  }
})
