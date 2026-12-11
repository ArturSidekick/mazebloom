import type { Page } from '@playwright/test'
import { PALETTE } from '../src/render/palette.ts'
import { createWorld, plantBand, plantCoverage, sightLost, step } from '../src/sim/index.ts'
import type { Command, LevelDef, PlantId, SimEvent, World } from '../src/sim/types.ts'
import { SHOTS, TEST_DEFS } from './fixtures.ts'
import {
  boot,
  cardButton,
  cellPoint,
  closeSelection,
  expect,
  gridOnScreen,
  holdAt,
  pointer,
  practice,
  press,
  pressCell,
  putSave,
  send,
  state,
  test,
  traceField,
  tracedFrame,
  type Point,
  type Traced,
} from './helpers.ts'

/**
 * The shot plants on the field, with real input: Scatterpod's pod and burst, Arrowleaf's line of sight
 * and what a wall costs it, Duskbloom's blow on a limping bug, and the selection of each new plant.
 * MECHANIC spec: the fixture level SHOTS (one rock on the middle row, all eight plants in the tray) on
 * the frozen TEST_DEFS, started as practice, so every number here is a fixture's.
 *
 * What the field draws is read two ways. Shapes and numbers are read from the drawing calls of one
 * frame (traceField: the art is vector shapes drawn in code, so "a number this large over that bug" is
 * a call, not a guess at pixels). Washes and hatching are read from the pixels, against the same cells
 * drawn without them. Where a fight is looked at, the same game is first played headless (the sim is
 * deterministic: same level, seed and commands on the same ticks), which says on which tick to stop and
 * what the field must show there.
 */

/** The game the browser plays, played headless: the commands one tick each (as send()), then `ticks`. */
function playHeadless(
  level: LevelDef,
  commands: Command[],
  ticks: number,
  watch: (world: World, events: readonly SimEvent[]) => boolean | void,
): World {
  const world = createWorld(level, 1, TEST_DEFS)
  for (const command of commands) step(world, [command])
  world.events.length = 0
  for (let t = 0; t < ticks; t++) {
    step(world)
    const stop = watch(world, world.events)
    world.events.length = 0
    if (stop) break
  }
  return world
}

const near = (a: Point, b: Point, within: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= within

/**
 * Sends the opening commands, one tick each, and returns the browser's tick that stands for the headless
 * game's tick 0: a calm ticks on in real time from the start, so the two count from different places.
 */
async function opening(page: Page, commands: Command[]): Promise<number> {
  const s = await send(page, ...commands)
  return s.tick - commands.length
}

/**
 * Lets the game run in real time until it reaches `tick`, then pauses it there: effects on the field age,
 * as in play. The page pauses itself, on the first frame at or past the tick (a loaded machine may step a
 * few ticks in one frame), so no round trip to the test can overshoot.
 */
async function runTo(page: Page, tick: number): Promise<number> {
  return page.evaluate(
    (target) =>
      new Promise<number>((done) => {
        const game = window.__game
        const watch = () => {
          const now = game.state().tick
          if (now >= target) {
            game.setPaused(true)
            done(now)
          } else requestAnimationFrame(watch)
        }
        game.setPaused(false)
        requestAnimationFrame(watch)
      }),
    tick,
  )
}

test.describe('Scatterpod', () => {
  test('flings a pod that flies over the field to a ring on the ground and bursts there; no more than four bugs take a number', async ({
    page,
  }) => {
    // Played headless first: the first burst whose ring holds more bugs than the burst may hit.
    const commands: Command[] = [{ type: 'place', plant: 'scatterpod', x: 6, y: 4 }, { type: 'call' }]
    const attack = TEST_DEFS.plants.scatterpod.tiers[0]!.attack
    if (attack.kind !== 'shot' || attack.maxTargets === undefined || attack.splash === undefined)
      throw new Error('the fixture Scatterpod is a capped splash shot')
    const cap = attack.maxTargets
    let launch: { tick: number; x: number; y: number; travel: number } | null = null
    let burst: {
      tick: number
      x: number
      y: number
      radius: number
      targets: number
      inRing: number
    } | null = null
    let before = -1
    playHeadless(SHOTS, commands, 1200, (world, events) => {
      for (const e of events) {
        if (e.type === 'attack' && e.shot >= 0)
          launch = { tick: world.tick, x: e.x, y: e.y, travel: e.travel }
        if (e.type !== 'burst') continue
        const inRing = world.insects.filter((i) => Math.hypot(i.x - e.x, i.y - e.y) <= e.radius).length
        if (e.targets.length === cap && inRing > cap) {
          burst = { tick: world.tick, x: e.x, y: e.y, radius: e.radius, targets: e.targets.length, inRing }
          return true
        }
        before = world.tick
      }
    })
    const pod = launch as { tick: number; x: number; y: number; travel: number } | null
    const found = burst as { tick: number; x: number; y: number; radius: number; targets: number } | null
    if (!pod || !found) throw new Error('no burst with more bugs in its ring than it may hit')
    expect(pod.travel, 'a pod is in the air for a while').toBeGreaterThan(10)
    expect(found.tick).toBe(pod.tick + pod.travel)

    await traceField(page)
    await boot(page)
    await practice(page, SHOTS)
    const zero = await opening(page, commands)
    // The numbers of the bursts before it fade out first, as they do in play.
    if (before >= 0) {
      await holdAt(page, zero + before + 1)
      await runTo(page, zero + before + 60)
    }
    expect((await state(page)).tick, 'stopped before the launch').toBeLessThan(zero + pod.tick)
    const grid = await gridOnScreen(page)
    const impact = grid.at(found.x, found.y)
    const plant = grid.at(6.5, 4.5)
    const ring = found.radius * grid.cell

    for (const share of [0.25, 0.5]) {
      const tick = pod.tick + Math.round(share * pod.travel)
      await holdAt(page, zero + tick)
      const frame = await tracedFrame(page)
      const at = `${Math.round(share * 100)}% of the flight`
      // The ring on the ground where it will burst, as wide as its splash, closing as it comes down...
      const arcs = frame.filter((c) => c.kind === 'arc' && near(c, impact, 1.5) && Math.abs(c.r - ring) < 1.5)
      expect(arcs.length, `${at}: the landing ring`).toBeGreaterThanOrEqual(1)
      // ...wearing a seed pip for each bug the burst can hit: the first at twelve o'clock, the rest even.
      for (let i = 0; i < cap; i++) {
        const a = -Math.PI / 2 + (i / cap) * 2 * Math.PI
        const pip = { x: impact.x + Math.cos(a) * ring, y: impact.y + Math.sin(a) * ring }
        const seen = frame.some((c) => c.kind === 'ellipse' && near(c, pip, 1.5))
        expect(seen, `${at}: seed pip ${i + 1} of ${cap}`).toBe(true)
      }
      // The pod's shadow slides along the ground from the plant to the ring, as far as the pod has flown
      // (the sim counts a shot's flight from the tick it was fired in: one tick before the event's).
      const path = { x: impact.x - plant.x, y: impact.y - plant.y }
      const length = Math.hypot(path.x, path.y)
      const flown = (tick - pod.tick + 1) / pod.travel
      const shadow = frame.some((c) => {
        if (c.kind !== 'ellipse' || c.r >= 0.3 * grid.cell) return false
        const along = ((c.x - plant.x) * path.x + (c.y - plant.y) * path.y) / length
        const across = Math.abs((c.x - plant.x) * path.y - (c.y - plant.y) * path.x) / length
        return across < 2 && Math.abs(along - flown * length) <= length / pod.travel
      })
      expect(shadow, `${at}: the pod's shadow on its way`).toBe(true)
    }

    // The burst: the ring held more bugs than the cap, and exactly the cap of them show a number.
    await holdAt(page, zero + found.tick)
    const frame = await tracedFrame(page)
    // Every number over the burst, wherever a bug of the ring stands (a number rises from its bug); the
    // burrow's own label is far off.
    const numbers = frame.filter(
      (c): c is Extract<Traced, { kind: 'text' }> =>
        c.kind === 'text' && /^\d+$/.test(c.text) && near(c, impact, ring + 2 * grid.cell),
    )
    expect(
      numbers.map((n) => n.text),
      'the numbers the burst raised',
    ).toEqual(Array.from({ length: found.targets }, () => String(attack.damage)))
    expect(numbers.length).toBeLessThanOrEqual(cap)
    // Found in review: drawn each on its bug's point on the centre line, the four ran together into one
    // string ("22222222"). Each is read on its own: no two numbers' boxes (the digits are about 0.7 of
    // the font size high) overlap.
    const box = (n: (typeof numbers)[number]) => ({
      left: n.x - n.width / 2,
      right: n.x + n.width / 2,
      top: n.y - 0.35 * n.size,
      bottom: n.y + 0.35 * n.size,
    })
    for (let a = 0; a < numbers.length; a++) {
      for (let b = a + 1; b < numbers.length; b++) {
        const [p, q] = [box(numbers[a]!), box(numbers[b]!)]
        const overlap = p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
        expect(overlap, `numbers ${a + 1} and ${b + 1} of the burst overlap`).toBe(false)
      }
    }
  })
})

/** How the cells look: the share of a cell's middle that is dark ink, and how far its colour leans to teal. */
interface Look {
  dark: number
  teal: number
}

/** Reads cells (x, y) of the field two frames on: for each, `dark` and `teal` over its middle. */
function looks(page: Page, cells: { x: number; y: number }[]): Promise<Look[]> {
  return page.evaluate(async (list) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const game = window.__game
    const a = game.cellPoint(0, 0)!
    const b = game.cellPoint(1, 0)!
    const side = Math.hypot(b.x - a.x, b.y - a.y)
    const canvas = document.querySelector<HTMLCanvasElement>('#field')!
    const box = canvas.getBoundingClientRect()
    const ratio = canvas.width / box.width
    // Read a copy made for reading: repeated reads of the drawn canvas make Chrome warn.
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const reader = copy.getContext('2d', { willReadFrequently: true })!
    reader.drawImage(canvas, 0, 0)
    const data = reader.getImageData(0, 0, copy.width, copy.height).data
    const STEPS = 24
    return list.map(({ x, y }) => {
      const centre = game.cellPoint(x, y)!
      let dark = 0
      let teal = 0
      for (let i = 0; i < STEPS; i++) {
        for (let k = 0; k < STEPS; k++) {
          const px = centre.x + (0.15 + (0.7 * (i + 0.5)) / STEPS - 0.5) * side
          const py = centre.y + (0.15 + (0.7 * (k + 0.5)) / STEPS - 0.5) * side
          const at =
            (Math.round((py - box.top) * ratio) * copy.width + Math.round((px - box.left) * ratio)) * 4
          const [r, g, bl] = [data[at]!, data[at + 1]!, data[at + 2]!]
          if (0.299 * r + 0.587 * g + 0.114 * bl < 150) dark++
          teal += (g + bl) / 2 - r
        }
      }
      return { dark: dark / (STEPS * STEPS), teal: teal / (STEPS * STEPS) }
    })
  }, cells)
}

const cellOf = (world: World, c: number) => ({ x: c % world.cols, y: Math.floor(c / world.cols) })

test.describe('Arrowleaf', () => {
  test('its lit cells stop at a rock, and the cells behind the rock are hatched', async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const place: Command = { type: 'place', plant: 'arrowleaf', x: 2, y: 2 }
    const world = playHeadless(SHOTS, [place], 0, () => true)
    const band = plantBand(world, 'arrowleaf', 2, 2, 1)
    const lit = plantCoverage(world, 'arrowleaf', 2, 2, 1)
    const hidden = band.filter((c) => !lit.includes(c)).map((c) => cellOf(world, c))
    // On its own row the band starts at the rock: the rock's cell is the last it sees, the rest is hidden.
    const rock = world.cols * 2 + 5
    expect(lit).toContain(rock)
    expect(hidden).toEqual([
      { x: 6, y: 2 },
      { x: 7, y: 2 },
    ])
    const open = lit.filter((c) => world.walkable[c] === 1).map((c) => cellOf(world, c))
    expect(open.length).toBeGreaterThan(4)

    await boot(page)
    await practice(page, SHOTS)
    await send(page, place)
    const plainHidden = await looks(page, hidden)
    const plainOpen = await looks(page, open)
    await pressCell(page, 2, 2, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(0)
    const shownHidden = await looks(page, hidden)
    const shownOpen = await looks(page, open)
    for (const [i, cell] of hidden.entries()) {
      const at = `hidden cell ${cell.x},${cell.y}`
      expect(shownHidden[i]!.dark - plainHidden[i]!.dark, `${at}: hatched with ink`).toBeGreaterThan(0.05)
      // (ink strokes on straw lean a few points to teal; a lit cell's wash some fifty)
      expect(shownHidden[i]!.teal - plainHidden[i]!.teal, `${at}: not lit`).toBeLessThan(20)
    }
    for (const [i, cell] of open.entries()) {
      const at = `lit cell ${cell.x},${cell.y}`
      expect(shownOpen[i]!.teal - plainOpen[i]!.teal, `${at}: lit`).toBeGreaterThan(30)
      expect(shownOpen[i]!.dark - plainOpen[i]!.dark, `${at}: not hatched`).toBeLessThan(0.03)
    }
  })

  test('aiming a wall in front of it crosses out the cells it would lose, before the wall is planted', async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const place: Command = { type: 'place', plant: 'arrowleaf', x: 2, y: 2 }
    const world = playHeadless(SHOTS, [place], 0, () => true)
    const wall = { x: 3, y: 3 }
    const lost = sightLost(world, wall.x, wall.y)
    expect(lost.map((l) => l.plant)).toEqual([0])
    const cells = lost[0]!.cells.map((c) => cellOf(world, c))
    expect(cells.length).toBeGreaterThan(0)
    // Cells the wall takes nothing from, beside the ones it takes: they stay as they were.
    const kept = plantCoverage(world, 'arrowleaf', 2, 2, 1)
      .map((c) => cellOf(world, c))
      .filter(
        (c) => world.walkable[c.y * world.cols + c.x] === 1 && !cells.some((l) => l.x === c.x && l.y === c.y),
      )
      .filter((c) => c.y <= 1)

    await boot(page)
    await practice(page, SHOTS)
    await send(page, place)
    const cream = (await creamIn(page, cells)).map((n) => n)
    const creamKept = await creamIn(page, kept)

    const card = page.locator('.mb-plant[data-plant="bramblet"]')
    const hand = await pointer(page, hasTouch)
    const target = await cellPoint(page, wall.x, wall.y)
    if (hasTouch) {
      // A finger drags the plant off its tray card and holds it over the cell.
      const box = (await card.boundingBox())!
      await hand.down({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
      await hand.move(target)
    } else {
      await press(page, '.mb-plant[data-plant="bramblet"]', false)
      await page.mouse.move(target.x, target.y, { steps: 4 })
    }
    await expect
      .poll(async () => (await state(page)).ghost)
      .toEqual(expect.objectContaining({ x: wall.x, y: wall.y, ok: true }))
    const aimed = await creamIn(page, cells)
    const aimedKept = await creamIn(page, kept)
    expect((await state(page)).plants, 'nothing planted yet').toHaveLength(1)
    for (const [i, cell] of cells.entries()) {
      expect(aimed[i]! - cream[i]!, `lost cell ${cell.x},${cell.y} is crossed out`).toBeGreaterThan(8)
    }
    for (const [i, cell] of kept.entries()) {
      expect(aimedKept[i]! - creamKept[i]!, `kept cell ${cell.x},${cell.y} is not`).toBeLessThanOrEqual(2)
    }

    // And the tap plants it: the Arrowleaf has lost those cells.
    if (hasTouch) await hand.up()
    else await page.mouse.click(target.x, target.y)
    await expect.poll(async () => (await state(page)).plants.length).toBe(2)
  })
})

/** How many sample points of the middle of each cell are the cream of a cross (two frames on). */
function creamIn(page: Page, cells: { x: number; y: number }[]): Promise<number[]> {
  const rgb = [1, 3, 5].map((i) => parseInt(PALETTE.cream.slice(i, i + 2), 16))
  return page.evaluate(
    async ([list, colour]) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const game = window.__game
      const a = game.cellPoint(0, 0)!
      const b = game.cellPoint(1, 0)!
      const side = Math.hypot(b.x - a.x, b.y - a.y)
      const canvas = document.querySelector<HTMLCanvasElement>('#field')!
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const copy = document.createElement('canvas')
      copy.width = canvas.width
      copy.height = canvas.height
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      reader.drawImage(canvas, 0, 0)
      const data = reader.getImageData(0, 0, copy.width, copy.height).data
      const STEPS = 24
      return list.map(({ x, y }) => {
        const centre = game.cellPoint(x, y)!
        let hits = 0
        for (let i = 0; i < STEPS; i++) {
          for (let k = 0; k < STEPS; k++) {
            const px = centre.x + (0.3 + (0.4 * (i + 0.5)) / STEPS - 0.5) * side
            const py = centre.y + (0.3 + (0.4 * (k + 0.5)) / STEPS - 0.5) * side
            const at =
              (Math.round((py - box.top) * ratio) * copy.width + Math.round((px - box.left) * ratio)) * 4
            if ([0, 1, 2].every((c) => Math.abs(data[at + c]! - colour[c]!) <= 14)) hits++
          }
        }
        return hits
      })
    },
    [cells, rgb] as const,
  )
}

test.describe('Duskbloom', () => {
  test('a blow on a bug under half health shows a larger number with a double tick', async ({ page }) => {
    const commands: Command[] = [{ type: 'place', plant: 'duskbloom', x: 8, y: 3 }, { type: 'call' }]
    const hits: { tick: number; damage: number; limp: boolean }[] = []
    playHeadless(SHOTS, commands, 1500, (world, events) => {
      for (const e of events) {
        if (e.type === 'hit') hits.push({ tick: world.tick, damage: e.damage, limp: e.limp })
      }
      return hits.some((h) => h.limp)
    })
    const plain = hits.find((h) => !h.limp)
    const limping = hits.find((h) => h.limp)
    if (!plain || !limping) throw new Error('the Duskbloom never struck a limping bug after a sound one')
    expect(plain.tick).toBeLessThan(limping.tick)
    expect(limping.damage).toBeGreaterThan(plain.damage)

    await traceField(page)
    await boot(page)
    await practice(page, SHOTS)
    const zero = await opening(page, commands)
    await holdAt(page, zero + limping.tick)
    const frame = await tracedFrame(page)
    // Only the Duskbloom strikes here, and every blow of a shot shows its number: the sound bug's and the
    // limping bug's are both up (a paused field does not age its numbers).
    const plainAt = frame.findIndex((c) => c.kind === 'text' && c.text === String(plain.damage))
    const limpAt = frame.findIndex((c) => c.kind === 'text' && c.text === String(limping.damage))
    expect(plainAt, 'the number of a blow on a sound bug').toBeGreaterThanOrEqual(0)
    expect(limpAt, 'the number of a blow on a limping bug').toBeGreaterThanOrEqual(0)
    const plainText = frame[plainAt] as Extract<Traced, { kind: 'text' }>
    const limpText = frame[limpAt] as Extract<Traced, { kind: 'text' }>
    expect(limpText.size, 'the limping blow is drawn larger').toBeGreaterThan(plainText.size * 1.15)

    /** The slashes drawn right after the text at `index`: each "/" a move then a line up and to the right. */
    const slashes = (index: number): number => {
      let count = 0
      for (let i = index + 1; i + 1 < frame.length; i += 2) {
        const from = frame[i]!
        const to = frame[i + 1]!
        if (from.kind !== 'move' || to.kind !== 'line') break
        if (!(to.x > from.x && to.y < from.y)) break
        count++
      }
      return count
    }
    expect(slashes(limpAt), 'the double tick beside the larger number').toBe(2)
    const tick = frame[limpAt + 1] as Extract<Traced, { kind: 'move' }>
    expect(tick.x, 'the ticks stand after the number').toBeGreaterThan(limpText.x)
    expect(slashes(plainAt), 'a plain number has no tick').toBe(0)
  })
})

/** The fixture tiers met, so the Upgrade shows (ui/types.ts, SelectionInfo.upgrade). */
const TIERS_MET = { seen: ['feature:tier2', 'feature:tier3'] }

/** Where each new plant stands on SHOTS for its selection, and a few words its stat lines must hold. */
const NEW_PLANTS: { kind: PlantId; x: number; y: number; words: string[] }[] = [
  { kind: 'scatterpod', x: 6, y: 4, words: ['Range', '2 to 4.5', 'Splash', '1, up to 4 bugs'] },
  { kind: 'hitchburr', x: 3, y: 0, words: ['Burr', '1 a cell for 16 cells', 'Reach'] },
  { kind: 'arrowleaf', x: 2, y: 2, words: ['Range', '3 to 5.5', 'Damage', '60'] },
  { kind: 'duskbloom', x: 8, y: 3, words: ['Range', 'up to 2.5', 'Limping', 'Double'] },
]

/** The field's pixels over cell (x, y), two frames on, for a plain difference. */
function cellPixels(page: Page, x: number, y: number): Promise<number[]> {
  return page.evaluate(
    async ([cx, cy]) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const game = window.__game
      const at = game.cellPoint(cx!, cy!)!
      const a = game.cellPoint(0, 0)!
      const b = game.cellPoint(1, 0)!
      const side = Math.hypot(b.x - a.x, b.y - a.y)
      const canvas = document.querySelector<HTMLCanvasElement>('#field')!
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const size = Math.round(side * ratio)
      const copy = document.createElement('canvas')
      copy.width = size
      copy.height = size
      const reader = copy.getContext('2d', { willReadFrequently: true })!
      const left = Math.round((at.x - side / 2 - box.left) * ratio)
      const top = Math.round((at.y - side / 2 - box.top) * ratio)
      reader.drawImage(canvas, left, top, size, size, 0, 0, size, size)
      return Array.from(reader.getImageData(0, 0, size, size).data)
    },
    [x, y] as const,
  )
}

/** How many pixels of two equal readings differ by more than a shade. */
function changed(a: number[], b: number[]): number {
  let count = 0
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(
      Math.abs(a[i]! - b[i]!),
      Math.abs(a[i + 1]! - b[i + 1]!),
      Math.abs(a[i + 2]! - b[i + 2]!),
    )
    if (d > 24) count++
  }
  return count
}

test.describe('selection', () => {
  test("each new plant's selection shows its stat lines; with an upgrade on offer, the cells the next tier adds are outlined", async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await boot(page)
    await putSave(page, TIERS_MET)
    await practice(page, SHOTS)
    for (const [i, plant] of NEW_PLANTS.entries()) {
      await send(page, { type: 'place', plant: plant.kind, x: plant.x, y: plant.y })
      await pressCell(page, plant.x, plant.y, hasTouch)
      await expect.poll(async () => (await state(page)).selected).toBe(i)
      const name = TEST_DEFS.plants[plant.kind].name
      await expect(page.locator('.mb-sel'), name).toBeVisible()
      await expect(page.locator('.mb-upgrade'), `${name}: an upgrade on offer`).toBeVisible()
      if ((await page.locator('.mb-sel').getAttribute('data-mode')) === 'dock') {
        // The docked sheet has no room for sentences: the plant's icon opens its card, with the lines.
        await press(page, '.mb-sel__icon', hasTouch)
        const rows = page.locator('.mb-arrival:not([hidden]) .mb-stats__row')
        await expect(rows.first(), name).toBeVisible()
        const text = (await page.locator('.mb-arrival:not([hidden]) .mb-stats').innerText()).replace(
          /\s+/g,
          ' ',
        )
        for (const word of plant.words) expect(text, `${name}'s card`).toContain(word)
        await expect(
          page.locator('.mb-arrival:not([hidden]) .mb-stats__row[data-next]').first(),
        ).toBeVisible()
        await cardButton(page).tap()
        await expect.poll(async () => (await state(page)).card).toBeNull()
      } else {
        const lines = page.locator('.mb-sel .mb-statline')
        expect(await lines.count(), `${name}: stat lines`).toBeGreaterThanOrEqual(3)
        const text = (await page.locator('.mb-sel .mb-sel__stats').innerText()).replace(/\s+/g, ' ')
        for (const word of plant.words) expect(text, `${name}'s panel`).toContain(word)
        // the tier on offer changes a number, said behind an arrow
        await expect(page.locator('.mb-sel .mb-statline__next').first()).toContainText('→')
      }
      if ((await state(page)).selected !== null) await closeSelection(page, hasTouch)
    }

    // Of the four, the Arrowleaf's third tier reaches further: at tier 2 the cells it would add are outlined.
    const arrow = NEW_PLANTS.find((p) => p.kind === 'arrowleaf')!
    await send(page, { type: 'upgrade', x: arrow.x, y: arrow.y })
    const s = await state(page)
    expect(s.plants.find((p) => p.kind === 'arrowleaf')?.tier).toBe(2)
    const world = playHeadless(
      SHOTS,
      NEW_PLANTS.map((p): Command => ({ type: 'place', plant: p.kind, x: p.x, y: p.y })),
      0,
      () => true,
    )
    const now = plantCoverage(world, 'arrowleaf', arrow.x, arrow.y, 2)
    const added = plantCoverage(world, 'arrowleaf', arrow.x, arrow.y, 3)
      .filter((c) => !now.includes(c) && world.walkable[c] === 1)
      .map((c) => cellOf(world, c))
    expect(added.length).toBeGreaterThan(0)
    const probe = added[0]!
    await page.waitForTimeout(500)
    const plain = await cellPixels(page, probe.x, probe.y)
    const noise = changed(plain, await cellPixels(page, probe.x, probe.y))
    await pressCell(page, arrow.x, arrow.y, hasTouch)
    await expect.poll(async () => (await state(page)).selected).toBe(2)
    await expect(page.locator('.mb-upgrade')).toBeVisible()
    const outlined = await cellPixels(page, probe.x, probe.y)
    expect(changed(outlined, plain), `added cell ${probe.x},${probe.y} is outlined`).toBeGreaterThan(
      noise + 20,
    )
  })
})

test('eight plants in the tray of a 360 x 640 phone keep the field at least 340 x 300', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await boot(page)
  await practice(page, SHOTS)
  await expect(page.locator('.mb-plant')).toHaveCount(SHOTS.plants.length)
  await expect(page.locator('.mb-plant')).toHaveCount(8)
  const field = (await page.locator('.mb-stage').boundingBox())!
  expect(field.width).toBeGreaterThanOrEqual(340)
  expect(field.height).toBeGreaterThanOrEqual(300)
  // every plant of the tray is whole on screen and pressable
  for (const card of await page.locator('.mb-plant').all()) {
    const box = (await card.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    expect(box.y + box.height).toBeLessThanOrEqual(640)
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
})
