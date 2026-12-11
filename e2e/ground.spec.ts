import type { Page } from '@playwright/test'
import type { GameState } from '../src/game/hook.ts'
import type { Command, Heading, LevelDef } from '../src/sim/types.ts'
import { CHARGE, DROPS, NURSED, SHOTS, SNIPS, STENCH, TEST_DEFS, wave } from './fixtures.ts'
import {
  boot,
  expect,
  gridOnScreen,
  holdAt,
  practice,
  send,
  state,
  test,
  traceField,
  tracedFrame,
  type Point,
  type Traced,
} from './helpers.ts'
import {
  bodies,
  drooping,
  markRings,
  playHeadless,
  rails,
  scissors,
  stenchRings,
  threads,
  timerRings,
} from './marks.ts'

/**
 * The ground insects of slice 2 on the field: the Leafcutter's scissors and the wilt they bring, the
 * Stink Bug's dotted ring, the Nurse's threads, the Rhinoceros Beetle's rails, its charge and its boss
 * bar. MECHANIC spec: the fixture levels SNIPS, STENCH, NURSED and CHARGE on the frozen TEST_DEFS,
 * started as practice.
 *
 * Every promise the field makes is played out (slice-2.md, section 7): the same game is first played
 * headless, which says which plants a cut or a stench wilts, when, and where a charge runs; the browser
 * is then stopped on those ticks and one frame of the field is read from its drawing calls (marks.ts).
 */

type Plants = GameState['plants']

/** The plant whose cell centre is nearest `p` (within a cell), or null. */
function plantNear(grid: Awaited<ReturnType<typeof gridOnScreen>>, plants: Plants, p: Point): number | null {
  let best: { id: number; d: number } | null = null
  for (const plant of plants) {
    const c = grid.at(plant.x + 0.5, plant.y + 0.5)
    const d = Math.hypot(c.x - p.x, c.y - p.y)
    if (d < grid.cell && (!best || d < best.d)) best = { id: plant.id, d }
  }
  return best?.id ?? null
}

/** The plants drawn drooping in a frame (marks.ts, drooping). */
function wiltedIn(frame: Traced[], grid: Awaited<ReturnType<typeof gridOnScreen>>, plants: Plants): number[] {
  const cells = new Set(drooping(frame, grid.toGrid))
  return plants.filter((p) => cells.has(`${p.x},${p.y}`)).map((p) => p.id)
}

/** The share of its timer ring a plant's wilt still shows, or null when it wears none. */
function ringOf(
  frame: Traced[],
  grid: Awaited<ReturnType<typeof gridOnScreen>>,
  plant: Plants[number],
): number | null {
  const c = grid.at(plant.x + 0.5, plant.y + 0.5)
  const ring = timerRings(frame).find((r) => Math.hypot(r.x - c.x, r.y - c.y) < 0.15 * grid.cell)
  return ring ? ring.share : null
}

const sorted = (ids: Iterable<number | null>): (number | null)[] =>
  [...ids].sort((a, b) => (a ?? -1) - (b ?? -1))

// --- the Leafcutter: scissors, the droop, the timer ring --------------------------------------------

/** Three Lancegrass beside the Leafcutter's lane: the first and the last are cut, the middle one is not. */
const SNIP_PLANTS: Command[] = [
  { type: 'place', plant: 'lancegrass', x: 1, y: 1 },
  { type: 'place', plant: 'lancegrass', x: 5, y: 1 },
  { type: 'place', plant: 'lancegrass', x: 10, y: 3 },
]

test('a plant the Leafcutter will cut wears the scissors before it leaves its burrow, droops when cut, runs its timer ring and stands up again', async ({
  page,
}) => {
  const script: Record<number, Command[]> = {
    0: [SNIP_PLANTS[0]!],
    1: [SNIP_PLANTS[1]!],
    2: [SNIP_PLANTS[2]!],
  }
  script[3] = [{ type: 'call' }]
  const cuts: { plant: number; tick: number; ticks: number }[] = []
  playHeadless(SNIPS, script, 900, (w) => {
    for (const e of w.events)
      if (e.type === 'wilted') cuts.push({ plant: e.plant, tick: w.tick, ticks: e.ticks })
  })
  expect(cuts.length, 'the Leafcutter cuts').toBeGreaterThan(0)
  const first = cuts[0]!

  await traceField(page)
  await boot(page)
  await practice(page, SNIPS)
  const placed = await send(page, ...SNIP_PLANTS)
  const grid = await gridOnScreen(page)
  const plants = placed.plants
  const marked = (frame: Traced[]) => sorted(new Set(scissors(frame).map((p) => plantNear(grid, plants, p))))

  // In calm, with the Leafcutter still in its burrow: the scissors stand on exactly the plants it cuts.
  const cutIds = sorted(new Set(cuts.map((c) => c.plant)))
  expect(cutIds.length, 'a plant beside the lane is spared').toBeLessThan(plants.length)
  expect(marked(await tracedFrame(page)), 'scissors in calm').toEqual(cutIds)
  // Calm runs on between two calls of the hook, so the call is what lines the browser up with the
  // headless game: it is given at tick 3 there.
  const called = await send(page, { type: 'call' })
  const zero = called.tick - 4
  expect(called.phase).toBe('wave')
  expect(marked(await tracedFrame(page)), 'scissors as the Leafcutter comes out').toEqual(cutIds)

  // Cut: it droops (drawn in the wilt's dry green) and wears a full timer ring; nothing else droops.
  const plant = plants.find((p) => p.id === first.plant)!
  await holdAt(page, zero + first.tick)
  const cut = await tracedFrame(page)
  expect(wiltedIn(cut, grid, plants), 'drooping when cut').toEqual([first.plant])
  expect(ringOf(cut, grid, plant), 'a full timer ring').toBeGreaterThan(0.95)
  // the scissors have left it for the plants still to be cut
  expect(marked(cut)).not.toContain(first.plant)

  // The ring runs down with the wilt.
  await holdAt(page, zero + first.tick + Math.round(first.ticks / 2))
  const half = await tracedFrame(page)
  expect(wiltedIn(half, grid, plants)).toEqual([first.plant])
  expect(ringOf(half, grid, plant), 'half the ring at half the wilt').toBeCloseTo(0.5, 1)

  // And when the wilt is over it stands up again, ring and all.
  await holdAt(page, zero + first.tick + first.ticks + 1)
  const after = await tracedFrame(page)
  expect(wiltedIn(after, grid, plants), 'standing again').toEqual([])
  expect(ringOf(after, grid, plant), 'no ring').toBeNull()
})

// --- the Stink Bug: the dotted ring and the stench ------------------------------------------------------

/** Three Lancegrass round (4,2), one more out of reach on (8,1). */
const STENCH_PLANTS: Command[] = [
  { type: 'place', plant: 'lancegrass', x: 3, y: 1 },
  { type: 'place', plant: 'lancegrass', x: 4, y: 1 },
  { type: 'place', plant: 'lancegrass', x: 4, y: 3 },
  { type: 'place', plant: 'lancegrass', x: 8, y: 1 },
]
/** The Bird Whistle takes the Stink Bug at once on (4,2), while its centre is level with the clump. */
const STENCH_KILL = 250
const STENCH_WHISTLE: Command = { type: 'bonus', bonus: 'whistle', x: 4, y: 2 }

test('a Stink Bug carries a dotted ring, and the plants inside it droop when it dies', async ({ page }) => {
  const script: Record<number, Command[]> = {}
  STENCH_PLANTS.forEach((c, i) => (script[i] = [c]))
  script[STENCH_PLANTS.length] = [{ type: 'call' }]
  script[STENCH_KILL] = [STENCH_WHISTLE]
  let stench: { tick: number; plants: number[] } | null = null
  let before: Point | null = null
  playHeadless(STENCH, script, STENCH_KILL + 5, (w) => {
    const bug = w.insects.find((i) => i.kind === 'stink')
    if (bug && w.tick === STENCH_KILL - 10) before = { x: bug.x, y: bug.y }
    for (const e of w.events) if (e.type === 'stench') stench = { tick: w.tick, plants: [...e.plants] }
  })
  if (!stench || !before) throw new Error('the Stink Bug did not die in its stench headless')
  const died: { tick: number; plants: number[] } = stench
  const walking: Point = before
  expect(died.plants.length, 'the stench wilts the clump').toBe(3)

  await traceField(page)
  await boot(page)
  await practice(page, STENCH)
  const placed = await send(page, ...STENCH_PLANTS, { type: 'call' })
  const zero = placed.tick - STENCH_PLANTS.length - 1
  const grid = await gridOnScreen(page)
  const plants = placed.plants
  const stinks = TEST_DEFS.insects.stink.abilities.find((a) => a.kind === 'stench')
  if (stinks?.kind !== 'stench') throw new Error('the Stink Bug has no stench')

  // Walking: one dotted ring of the stench's radius round the bug, the clump inside it, the far plant not.
  await holdAt(page, zero + STENCH_KILL - 10)
  const alive = await tracedFrame(page)
  const [bug] = bodies(alive, 'stink')
  expect(bug, 'the Stink Bug is drawn').toBeTruthy()
  const ring = stenchRings(alive)
  expect(ring.length, 'one dotted ring').toBe(1)
  expect(ring[0]!.r / grid.cell).toBeCloseTo(stinks.radius, 1)
  expect(Math.hypot(ring[0]!.x - bug!.x, ring[0]!.y - bug!.y), 'round the bug').toBeLessThan(0.05 * grid.cell)
  const at = grid.at(walking.x, walking.y)
  expect(Math.hypot(ring[0]!.x - at.x, ring[0]!.y - at.y), 'where the sim has it').toBeLessThan(
    0.6 * grid.cell,
  )
  const inside = plants
    .filter((p) => {
      const c = grid.at(p.x + 0.5, p.y + 0.5)
      return Math.hypot(c.x - ring[0]!.x, c.y - ring[0]!.y) <= ring[0]!.r + 0.3 * grid.cell
    })
    .map((p) => p.id)
  expect(sorted(inside), 'the ring holds the plants its stench will wilt').toEqual(sorted(died.plants))
  expect(wiltedIn(alive, grid, plants)).toEqual([])

  // It dies: the plants inside its ring droop, the far one does not, and the ring is gone with it.
  await holdAt(page, zero + STENCH_KILL)
  const struck = await send(page, STENCH_WHISTLE)
  expect(struck.tick).toBe(zero + died.tick)
  const dead = await tracedFrame(page)
  expect(bodies(dead, 'stink'), 'the Stink Bug is gone').toEqual([])
  const reach = (r: number) => Math.abs(r / grid.cell - stinks.radius) < 0.25
  expect(
    stenchRings(dead).filter((r) => reach(r.r)),
    'and its ring with it',
  ).toEqual([])
  expect(sorted(wiltedIn(dead, grid, plants)), 'the clump droops').toEqual(sorted(died.plants))
})

// --- the Nurse Ant: at most three threads ---------------------------------------------------------------

const NURSE_SPRAY = 199
const NURSE_LOOKS = [230, 300, 400, 500]

test("a Nurse's threads reach at most three bugs, the ones she mends", async ({ page }) => {
  const script: Record<number, Command[]> = {
    0: [{ type: 'call' }],
    [NURSE_SPRAY]: [{ type: 'bonus', bonus: 'spray', x: 2, y: 2 }],
  }
  const seen = new Map<number, { mended: number; hurt: number }>()
  playHeadless(NURSED, script, Math.max(...NURSE_LOOKS) + 1, (w) => {
    if (!NURSE_LOOKS.includes(w.tick)) return
    const nurse = w.insects.find((i) => i.kind === 'nurse')
    if (!nurse) return
    const mended = w.insects.filter((i) => i.healedBy === nurse.id).length
    const hurt = w.insects.filter(
      (i) => i !== nurse && i.hp < i.maxHp && Math.hypot(i.x - nurse.x, i.y - nurse.y) <= 1.5,
    ).length
    seen.set(w.tick, { mended, hurt })
  })
  expect([...seen.keys()]).toEqual(NURSE_LOOKS)
  // the premise: more hurt bugs round her than she can mend
  expect(Math.max(...[...seen.values()].map((s) => s.hurt))).toBeGreaterThan(3)

  await traceField(page)
  await boot(page)
  await practice(page, NURSED)
  const called = await send(page, { type: 'call' })
  const zero = called.tick - 1
  await holdAt(page, zero + NURSE_SPRAY)
  await send(page, script[NURSE_SPRAY]![0]!)
  for (const tick of NURSE_LOOKS) {
    await holdAt(page, zero + tick)
    const drawn = threads(await tracedFrame(page))
    const want = seen.get(tick)!
    expect(drawn, `tick ${tick}: her threads are drawn`).not.toBeNull()
    expect(drawn!.curves, `tick ${tick}: a thread to each bug she mends`).toBe(want.mended)
    expect(drawn!.beads.length, `tick ${tick}: a bead on each thread`).toBe(want.mended)
    expect(
      drawn!.curves,
      `tick ${tick}: three at most, with ${want.hurt} hurt round her`,
    ).toBeLessThanOrEqual(3)
  }
})

// --- the Rhinoceros Beetle: rails, the charge, the boss bar -------------------------------------------

const STEP: Record<Heading, Point> = {
  0: { x: 0, y: -1 },
  1: { x: 1, y: 0 },
  2: { x: 0, y: 1 },
  3: { x: -1, y: 0 },
}

interface Charge {
  insect: number
  start: number
  end: number
  cells: string[]
}

/** CHARGE played headless from its call: the beetle's one charge, and the cells of its straight. */
function chargeOf(): Charge {
  let charge: Charge | null = null
  playHeadless(CHARGE, { 0: [{ type: 'call' }] }, 700, (w) => {
    for (const e of w.events) {
      if (e.type === 'dashStarted' && !charge) {
        const d = STEP[e.heading]
        const x0 = Math.floor(e.x)
        const y0 = Math.floor(e.y)
        const cells = Array.from({ length: e.cells }, (_, i) => `${x0 + d.x * i},${y0 + d.y * i}`)
        charge = { insect: e.insect, start: w.tick, end: -1, cells }
      } else if (e.type === 'dashEnded' && charge && charge.end < 0) charge.end = w.tick
    }
  })
  if (!charge) throw new Error('the beetle never charged headless')
  return charge
}

/** The cells a rail's two bars run along, from their middle line. */
function railCells(rail: { from: Point; to: Point }[], toGrid: (p: Point) => Point): string[] {
  const [a, b] = rail
  const from = toGrid({ x: (a!.from.x + b!.from.x) / 2, y: (a!.from.y + b!.from.y) / 2 })
  const to = toGrid({ x: (a!.to.x + b!.to.x) / 2, y: (a!.to.y + b!.to.y) / 2 })
  const cells = new Set<string>()
  const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 8)
  for (let i = 0; i <= n; i++) {
    cells.add(
      `${Math.floor(from.x + ((to.x - from.x) * i) / n)},${Math.floor(from.y + ((to.y - from.y) * i) / n)}`,
    )
  }
  return [...cells].sort()
}

/** Where the beetle is drawn, in grid units, in one frame. */
function beetleIn(frame: Traced[], toGrid: (p: Point) => Point): Point {
  const [body] = bodies(frame, 'rhino')
  if (!body) throw new Error('no beetle drawn')
  return toGrid(body)
}

test('the straight a Rhinoceros Beetle will charge wears rails, it charges there, and its bar sits in the Call slab', async ({
  page,
}, testInfo) => {
  const charge = chargeOf()

  await traceField(page)
  await boot(page)
  await practice(page, CHARGE)
  const grid = await gridOnScreen(page)

  // In calm: one rail, on exactly the straight it will charge.
  const calm = rails(await tracedFrame(page))
  expect(calm.length, 'one straight carries rails').toBe(1)
  expect(railCells(calm[0]!, grid.toGrid), 'the rails lie on its straight').toEqual([...charge.cells].sort())

  const called = await send(page, { type: 'call' })
  const zero = called.tick - 1
  // It walks up to the straight at its slow pace, then charges down it, along the rails.
  await holdAt(page, zero + charge.start - 60)
  const walkFrom = beetleIn(await tracedFrame(page), grid.toGrid)
  await holdAt(page, zero + charge.start)
  const walkTo = beetleIn(await tracedFrame(page), grid.toGrid)
  await holdAt(page, zero + charge.start + 40)
  const charged = beetleIn(await tracedFrame(page), grid.toGrid)
  const walked = Math.hypot(walkTo.x - walkFrom.x, walkTo.y - walkFrom.y)
  const ran = Math.hypot(charged.x - walkTo.x, charged.y - walkTo.y)
  expect(walked, 'a second of walking').toBeLessThan(1)
  expect(ran, 'two thirds of a second of charging').toBeGreaterThan(1.5)
  expect(charge.cells, 'it charges on the rails').toContain(
    `${Math.floor(charged.x)},${Math.floor(charged.y)}`,
  )

  // While the wave is fought its health bar stands in the Call slab (a rush is on offer: along its top).
  await page.evaluate(() => window.__game.setPaused(false))
  const bar = page.locator(`.mb-bosses .mb-boss[data-insect="${charge.insect}"]`)
  await expect(bar).toBeVisible()
  await expect(bar).toHaveAccessibleName(new RegExp(`^${TEST_DEFS.insects.rhino.name}`))
  const [slab, box] = await Promise.all([page.locator('.mb-call').boundingBox(), bar.boundingBox()])
  expect(box!.x).toBeGreaterThanOrEqual(slab!.x - 0.5)
  expect(box!.x + box!.width).toBeLessThanOrEqual(slab!.x + slab!.width + 0.5)
  expect(box!.y, 'on the top edge of the button').toBeLessThan(slab!.y + 4)
  expect(box!.y + box!.height, 'on the top edge of the button').toBeGreaterThan(slab!.y)

  // Pointing at the bar rings the beetle on the field (a mouse: a touch never rings a boss, hud.spec.ts).
  if (testInfo.project.name !== 'desktop') return
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await expectRing(page, true)
  await page.mouse.move(5, 5)
  await expectRing(page, false)
})

/** Waits until a frame rings the beetle (on its body) or, with `on` false, until no frame rings anything. */
async function expectRing(page: Page, on: boolean): Promise<void> {
  const grid = await gridOnScreen(page)
  await expect
    .poll(
      async () => {
        const frame = await tracedFrame(page)
        const rings = markRings(frame)
        if (!on) return rings.length === 0
        const [body] = bodies(frame, 'rhino')
        return (
          body !== undefined &&
          rings.length === 1 &&
          Math.hypot(rings[0]!.x - body.x, rings[0]!.y - body.y) < 0.6 * grid.cell
        )
      },
      `${on ? 'a ring round the beetle' : 'no ring'}`,
    )
    .toBe(true)
}

test('the keyboard reaches the boss bar while the wave is fought; its focus rings the boss, and leaving clears it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard is checked on desktop')
  await traceField(page)
  await boot(page)
  await practice(page, CHARGE)
  await send(page, { type: 'call' })
  const focusedBar = () =>
    page.evaluate(() => {
      const node = document.activeElement as HTMLElement | null
      return node?.classList.contains('mb-boss') ? (node.dataset.insect ?? null) : null
    })
  let presses = 0
  while ((await focusedBar()) === null && presses < 40) {
    await page.keyboard.press('Tab')
    presses++
  }
  expect(await focusedBar(), 'Tab reaches the boss bar').not.toBeNull()
  await expectRing(page, true)
  await page.keyboard.press('Tab')
  expect(await focusedBar(), 'the focus has left the bar').toBeNull()
  await expectRing(page, false)
  // and back onto it: rung again
  await page.keyboard.press('Shift+Tab')
  expect(await focusedBar()).not.toBeNull()
  await expectRing(page, true)
})

// --- the fullest tray on a small phone, with two boss bars ----------------------------------------------

/**
 * The Charge bed with all eight plants and all five bonuses, and two beetles a wave in two waves: a rush is
 * on offer while the first two are fought, none once the second wave is called. Two beetles bite 10 each
 * of the apple's 20, some ten seconds after they come out; the test is over long before.
 */
const BOSSES: LevelDef = {
  ...CHARGE,
  id: 'bosses',
  name: 'Bosses',
  plants: SHOTS.plants,
  bonuses: DROPS.bonuses,
  waves: [wave('2H@2'), wave('2H@2')],
}

/** The two probe faces of hud.spec.ts: wider than any UI font, each in its own way. */
const PROBES = [
  {
    family: 'MbProbeMono',
    sources: [
      'Menlo',
      'Menlo-Regular',
      'DejaVu Sans Mono',
      'Liberation Mono',
      'Courier New',
      'CourierNewPSMT',
    ],
    sizeAdjust: 112,
  },
  {
    family: 'MbProbeWide',
    sources: ['Verdana Bold', 'Verdana-Bold', 'DejaVu Sans Bold', 'DejaVuSans-Bold'],
    sizeAdjust: 106,
  },
]

async function useFace(page: Page, face: (typeof PROBES)[number]): Promise<void> {
  await page.addStyleTag({
    content: `@font-face { font-family: '${face.family}'; src: ${face.sources.map((n) => `local('${n}')`).join(', ')};
      font-weight: 100 900; size-adjust: ${face.sizeAdjust}%; ascent-override: 115%; descent-override: 45%; }
      .mb { font-family: '${face.family}' !important; }`,
  })
  const loaded = await page.evaluate(async (family) => {
    await document.fonts.load(`900 15px ${family}`)
    return [...document.fonts].some((f) => f.family === family && f.status === 'loaded')
  }, face.family)
  expect(loaded, `the probe face ${face.family} is loaded`).toBe(true)
}

type Box = { x: number; y: number; width: number; height: number }

/** The field, the Call slab and its title, and the boss bars shown, in one go. */
function slabNow(page: Page) {
  return page.evaluate(() => {
    const box = (node: Element): Box => {
      const r = node.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    const shown = (node: Element) => node.checkVisibility() && node.getBoundingClientRect().width > 0
    const more = document.querySelector('.mb-bosses__more')
    return {
      field: box(document.querySelector('.mb-stage')!),
      slab: box(document.querySelector('.mb-call')!),
      title: box(document.querySelector('.mb-call__title')!),
      bars: [...document.querySelectorAll('.mb-bosses .mb-boss')].filter(shown).map(box),
      more: more && shown(more) ? (more.textContent ?? '') : null,
      trayCards: document.querySelectorAll('.mb-tray [data-plant], .mb-tray [data-bonus]').length,
    }
  })
}

test('five bonuses and eight plants on a 360 x 640 phone keep the field at least 340 x 300, with two boss bars in the slab', async ({
  page,
}) => {
  for (const face of [null, ...PROBES]) {
    const at = face?.family ?? "the platform's font"
    await page.setViewportSize({ width: 360, height: 640 })
    await boot(page)
    if (face) await useFace(page, face)
    await practice(page, BOSSES)
    const calm = await slabNow(page)
    expect(calm.trayCards, `${at}: the whole tray`).toBe(13)
    expect(calm.field.width, at).toBeGreaterThanOrEqual(340)
    expect(calm.field.height, at).toBeGreaterThanOrEqual(300)

    // The first two beetles out, a rush on offer: the bars are a strip along the top of the button.
    await page.evaluate(() => {
      window.__game.command({ type: 'call' })
      window.__game.advance(150)
    })
    await expect.poll(async () => (await slabNow(page)).bars.length, `${at}: two bars and a rush`).toBe(2)
    const rush = await slabNow(page)
    expect(rush.field, `${at}: the field keeps its size`).toEqual(calm.field)
    for (const bar of rush.bars) {
      expect(bar.x, at).toBeGreaterThanOrEqual(rush.slab.x - 0.5)
      expect(bar.x + bar.width, at).toBeLessThanOrEqual(rush.slab.x + rush.slab.width + 0.5)
      expect(bar.y + bar.height, `${at}: clear of the title`).toBeLessThanOrEqual(rush.title.y + 0.5)
    }

    // The rush called: four beetles, two bars in the slab and "+2", under the title, the field unmoved.
    await page.evaluate(() => {
      window.__game.command({ type: 'call' })
      window.__game.advance(150)
    })
    await expect.poll(async () => (await slabNow(page)).more, `${at}: the others counted`).toBe('+2')
    const fought = await slabNow(page)
    expect(fought.bars.length, at).toBe(2)
    expect(fought.field, `${at}: the field keeps its size`).toEqual(calm.field)
    expect((await state(page)).phase, `${at}: still fighting`).toBe('wave')
    for (const bar of fought.bars) {
      expect(bar.x, at).toBeGreaterThanOrEqual(fought.slab.x - 0.5)
      expect(bar.x + bar.width, at).toBeLessThanOrEqual(fought.slab.x + fought.slab.width + 0.5)
      expect(bar.y, `${at}: under the title`).toBeGreaterThanOrEqual(
        fought.title.y + fought.title.height - 0.5,
      )
      expect(bar.y + bar.height, at).toBeLessThanOrEqual(fought.slab.y + fought.slab.height + 0.5)
    }
  }
})
