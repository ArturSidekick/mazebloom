import { expect, test as base, type CDPSession, type Locator, type Page } from '@playwright/test'
import type { GameState, StartOptions } from '../src/game/hook.ts'
import type { SaveData } from '../src/game/save.ts'
import type { Command, LevelDef } from '../src/sim/types.ts'
import { TEST_DEFS } from './fixtures.ts'

/**
 * Shared by the game specs. The `test` exported here fails any test whose page logged a console error
 * or a console warning, or threw, so "no errors and no warnings anywhere" is checked by the whole suite
 * and not by one test. A warning the game logs is fixed, not filtered here.
 *
 * Everything is read through the test hook (window.__game) and done with real input: a mouse on the
 * desktop project, a finger on the mobile one. Finger drags go through the DevTools protocol, because
 * Playwright's touchscreen can only tap.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`)
        if (m.type() === 'warning') errors.push(`console.warn: ${m.text()}`)
      })
      await use(errors)
      expect(errors, 'console errors, console warnings and page errors during the test').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export interface Point {
  x: number
  y: number
}

export async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
}

export function state(page: Page): Promise<GameState> {
  return page.evaluate(() => window.__game.state())
}

/**
 * Starts a level through the hook: seed 1, no tutorial and no arrival cards unless asked, so runs
 * repeat exactly and an attempt shows no level card and no `stars` card (Replay and Restart keep that
 * choice). `level` is a campaign id (the shipping level) or a whole LevelDef (practice). CAMPAIGN specs
 * only: mechanic specs use practice(), which never plays on the shipping numbers.
 */
export async function start(page: Page, level: string | LevelDef, options: StartOptions = {}): Promise<void> {
  const ok = await page.evaluate(([from, opts]) => window.__game.startLevel(from, opts), [
    level,
    { seed: 1, tutorial: false, cards: false, ...options },
  ] as const)
  expect(ok, `level ${typeof level === 'string' ? level : level.id} exists`).toBe(true)
}

/** Boots the page and starts a level in one go (campaign specs). */
export async function bootLevel(
  page: Page,
  level: string | LevelDef,
  options: StartOptions = {},
): Promise<void> {
  await boot(page)
  await start(page, level, options)
}

/**
 * Starts a fixture level as practice, on the frozen TEST_DEFS unless other defs are given: the way every
 * MECHANIC spec starts a level, so the numbers it pins are the fixture's and no retune can move them.
 */
export async function practice(page: Page, level: LevelDef, options: StartOptions = {}): Promise<void> {
  await start(page, level, { defs: TEST_DEFS, ...options })
  expect((await state(page)).practice, 'a practice level').toBe(true)
}

/** Boots the page and starts a fixture level as practice in one go. */
export async function bootPractice(page: Page, level: LevelDef, options: StartOptions = {}): Promise<void> {
  await boot(page)
  await practice(page, level, options)
}

/** Queues commands and runs one tick for each, all inside one task, so no frame slips in between. */
export function send(page: Page, ...commands: Command[]): Promise<GameState> {
  return page.evaluate((list) => {
    for (const command of list) {
      window.__game.command(command)
      window.__game.advance(1)
    }
    return window.__game.state()
  }, commands)
}

export function advance(page: Page, ticks: number): Promise<GameState> {
  return page.evaluate((n) => {
    window.__game.advance(n)
    return window.__game.state()
  }, ticks)
}

export async function cellPoint(page: Page, x: number, y: number): Promise<Point> {
  const point = await page.evaluate(([cx, cy]) => window.__game.cellPoint(cx!, cy!), [x, y])
  if (!point) throw new Error('no field on screen')
  return point
}

export async function centreOf(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).boundingBox()
  if (!box) throw new Error(`${selector} is not on screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Presses a HUD control the way the device does: a tap on a touch screen, a click with a mouse. */
export async function press(page: Page, selector: string, touch: boolean): Promise<void> {
  if (touch) await page.locator(selector).tap()
  else await page.locator(selector).click()
}

export async function pressAt(page: Page, point: Point, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
}

/** Presses the middle of cell (x, y) on the field with real input. */
export async function pressCell(page: Page, x: number, y: number, touch: boolean): Promise<void> {
  await pressAt(page, await cellPoint(page, x, y), touch)
}

/** One pointer held down and moved about: a mouse button, or a finger through the DevTools protocol. */
export interface Pointer {
  down(point: Point): Promise<void>
  /** Travels to `point` in a few steps, as a hand would. */
  move(point: Point): Promise<void>
  up(): Promise<void>
}

const STEPS = 6

export async function pointer(page: Page, touch: boolean): Promise<Pointer> {
  let at: Point = { x: 0, y: 0 }
  if (!touch) {
    return {
      async down(point) {
        at = point
        await page.mouse.move(point.x, point.y)
        await page.mouse.down()
      },
      async move(point) {
        at = point
        await page.mouse.move(point.x, point.y, { steps: STEPS })
      },
      async up() {
        await page.mouse.up()
      },
    }
  }
  const cdp: CDPSession = await page.context().newCDPSession(page)
  const touchAt = (type: 'touchStart' | 'touchMove', point: Point) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x: Math.round(point.x), y: Math.round(point.y), id: 1 }],
    })
  return {
    async down(point) {
      at = point
      await touchAt('touchStart', point)
    },
    async move(point) {
      for (let i = 1; i <= STEPS; i++) {
        await touchAt('touchMove', {
          x: at.x + ((point.x - at.x) * i) / STEPS,
          y: at.y + ((point.y - at.y) * i) / STEPS,
        })
      }
      at = point
    },
    async up() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
  }
}

/** Presses on `from`, travels to `to` and lets go there. */
export async function drag(page: Page, from: Point, to: Point, touch: boolean): Promise<void> {
  const hand = await pointer(page, touch)
  await hand.down(from)
  await hand.move(to)
  await hand.up()
}

/** Waits until the toast reads `text`. */
export async function expectToast(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await state(page)).toast).toBe(text)
  await expect(page.locator('.mb-toast__text')).toHaveText(text)
}

/** What the frame timer keeps in the page (timeFrames). */
interface FrameTimer {
  on: boolean
  costs: number[]
  stamps: number[]
}

/**
 * What frameCosts read: each frame callback's own time in milliseconds, and the timestamp the browser
 * handed it. The callback is the update and the drawing; what the browser does between callbacks (style,
 * layout, compositing) shows only in the gaps between the stamps, and a frame it never ran as a gap
 * twice as long.
 */
export interface FrameTimes {
  costs: number[]
  stamps: number[]
}

/**
 * Makes the page time its frames, from its first script on: an init script wraps requestAnimationFrame
 * so that each frame callback is timed with performance.now() before and after it, which is the update
 * and the drawing of one frame. Call it before boot(); then frameCosts() reads the times.
 */
export async function timeFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const timer: FrameTimer = { on: false, costs: [], stamps: [] }
    ;(window as unknown as { __frames: FrameTimer }).__frames = timer
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) =>
      raf((now) => {
        if (!timer.on) return callback(now)
        timer.stamps.push(now)
        const before = performance.now()
        try {
          callback(now)
        } finally {
          timer.costs.push(performance.now() - before)
        }
      })
  })
}

/**
 * Lets the page run for `seconds` and returns how long every frame of that span took, in milliseconds
 * (the frame callbacks the browser ran, timed by timeFrames), with the browser's timestamp of each.
 */
export async function frameCosts(page: Page, seconds: number): Promise<FrameTimes> {
  const started = await page.evaluate(() => {
    const timer = (window as unknown as { __frames?: FrameTimer }).__frames
    if (!timer) return false
    timer.costs = []
    timer.stamps = []
    timer.on = true
    return true
  })
  if (!started) throw new Error('the page does not time its frames: call timeFrames() before boot()')
  await page.waitForTimeout(seconds * 1000)
  return page.evaluate(() => {
    const timer = (window as unknown as { __frames: FrameTimer }).__frames
    timer.on = false
    return { costs: timer.costs, stamps: timer.stamps }
  })
}

/**
 * One drawing call on the field canvas, in viewport CSS pixels (the space of cellPoint): a text with its
 * font size, an arc with its centre, radius and the angles it runs between (as given, in the context's
 * space), an ellipse with its centre and larger radius, a 'move', 'line' or 'curve' (a quadratic curve) of
 * a path with the point it goes to, or a dab (a 'fill' or 'stroke' call) with the colour it was made in,
 * where the context's origin stood (a sprite drawn in its own frame dabs at that frame's origin: a plant
 * at its cell's centre, a bug at its body), and for a stroke whether it was dashed.
 */
export type Traced =
  | { kind: 'text'; text: string; size: number; x: number; y: number; width: number }
  | { kind: 'arc'; x: number; y: number; r: number; from: number; to: number }
  | { kind: 'ellipse'; x: number; y: number; r: number }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'line'; x: number; y: number }
  | { kind: 'curve'; x: number; y: number }
  | { kind: 'fill'; colour: string; x: number; y: number }
  | { kind: 'stroke'; colour: string; x: number; y: number; dashed: boolean }

/**
 * Makes the page able to trace what one frame draws on the field (tracedFrame), from its first script
 * on. The game's art is vector shapes drawn in code: a test that asks "is a number of this size drawn
 * over that bug" reads the calls, not a guess at pixels. Off until a frame is traced, so it costs a
 * check per call and changes nothing drawn.
 */
export async function traceField(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const out: unknown[] = []
    const tracer = { on: false, out }
    ;(window as unknown as { __trace: typeof tracer }).__trace = tracer
    const proto = CanvasRenderingContext2D.prototype
    /** Viewport CSS pixels of a point in the context's current space. */
    const place = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
      const m = ctx.getTransform()
      const box = ctx.canvas.getBoundingClientRect()
      const ratio = ctx.canvas.width / box.width
      return {
        x: box.left + (m.a * x + m.c * y + m.e) / ratio,
        y: box.top + (m.b * x + m.d * y + m.f) / ratio,
        scale: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / ratio,
      }
    }
    const field = (ctx: CanvasRenderingContext2D) => tracer.on && ctx.canvas.id === 'field'
    const wrap = <
      K extends 'fillText' | 'arc' | 'ellipse' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'fill' | 'stroke',
    >(
      name: K,
      note: (ctx: CanvasRenderingContext2D, args: Parameters<CanvasRenderingContext2D[K]>) => void,
    ) => {
      const original = proto[name] as (...args: unknown[]) => void
      Object.defineProperty(proto, name, {
        configurable: true,
        writable: true,
        value(this: CanvasRenderingContext2D, ...args: unknown[]) {
          if (field(this)) note(this, args as Parameters<CanvasRenderingContext2D[K]>)
          return original.apply(this, args)
        },
      })
    }
    wrap('fillText', (ctx, [text, x, y]) => {
      const at = place(ctx, x, y)
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)?.[1] ?? 0)
      // the text's drawn width, in the context's font (the field draws text centred on its point)
      const width = ctx.measureText(String(text)).width * at.scale
      out.push({ kind: 'text', text, size: px * at.scale, x: at.x, y: at.y, width })
    })
    wrap('arc', (ctx, [x, y, r, from, to]) => {
      const at = place(ctx, x, y)
      out.push({ kind: 'arc', x: at.x, y: at.y, r: r * at.scale, from, to })
    })
    wrap('ellipse', (ctx, [x, y, rx, ry]) => {
      const at = place(ctx, x, y)
      out.push({ kind: 'ellipse', x: at.x, y: at.y, r: Math.max(rx, ry) * at.scale })
    })
    wrap('moveTo', (ctx, [x, y]) => {
      const at = place(ctx, x, y)
      out.push({ kind: 'move', x: at.x, y: at.y })
    })
    wrap('lineTo', (ctx, [x, y]) => {
      const at = place(ctx, x, y)
      out.push({ kind: 'line', x: at.x, y: at.y })
    })
    wrap('quadraticCurveTo', (ctx, [, , x, y]) => {
      const at = place(ctx, x, y)
      out.push({ kind: 'curve', x: at.x, y: at.y })
    })
    wrap('fill', (ctx) => {
      const at = place(ctx, 0, 0)
      const style = ctx.fillStyle
      out.push({ kind: 'fill', colour: typeof style === 'string' ? style : '', x: at.x, y: at.y })
    })
    wrap('stroke', (ctx) => {
      const at = place(ctx, 0, 0)
      const style = ctx.strokeStyle
      const dashed = ctx.getLineDash().length > 0
      out.push({ kind: 'stroke', colour: typeof style === 'string' ? style : '', x: at.x, y: at.y, dashed })
    })
  })
}

/** Every call the next whole frame makes on the field canvas, in order (traceField must be on). */
export async function tracedFrame(page: Page): Promise<Traced[]> {
  return (await tracedFrameAt(page)).calls
}

/**
 * Every call the next whole frame makes on the field canvas, and the tick of the world that frame drew:
 * for a frame of a running game, which the test then matches to the same tick of a game played headless.
 */
export function tracedFrameAt(page: Page): Promise<{ tick: number; calls: Traced[] }> {
  return page.evaluate(
    () =>
      new Promise<{ tick: number; calls: Traced[] }>((done) => {
        const tracer = (window as unknown as { __trace?: { on: boolean; out: Traced[] } }).__trace
        if (!tracer) throw new Error('the page does not trace its field: call traceField() before boot()')
        // The game's loop asked for its next frame before this did, so it runs first in each frame: the
        // tracer is switched on after one game frame and off after the next, which it records whole. The
        // tick is read after that frame was drawn and before the next one steps the world.
        requestAnimationFrame(() => {
          tracer.out.length = 0
          tracer.on = true
          requestAnimationFrame(() => {
            tracer.on = false
            done({ tick: window.__game.state().tick, calls: tracer.out.splice(0) })
          })
        })
      }),
  )
}

/**
 * Where a point of the grid is on the screen (viewport CSS pixels), and the side of a cell: read from the
 * hook's cell centres, so it holds on a board turned for a portrait screen. Grid points are as the sim
 * gives them: the middle of cell (x, y) is (x + 0.5, y + 0.5).
 */
export async function gridOnScreen(
  page: Page,
): Promise<{ at(gx: number, gy: number): Point; toGrid(p: Point): Point; cell: number }> {
  const o = await cellPoint(page, 0, 0)
  const ex = await cellPoint(page, 1, 0)
  const ey = await cellPoint(page, 0, 1)
  const ux = { x: ex.x - o.x, y: ex.y - o.y }
  const uy = { x: ey.x - o.x, y: ey.y - o.y }
  const det = ux.x * uy.y - ux.y * uy.x
  return {
    at: (gx, gy) => ({
      x: o.x + ux.x * (gx - 0.5) + uy.x * (gy - 0.5),
      y: o.y + ux.y * (gx - 0.5) + uy.y * (gy - 0.5),
    }),
    // the inverse: where a screen point lies on the grid (a turned board too)
    toGrid: (p) => {
      const dx = p.x - o.x
      const dy = p.y - o.y
      return { x: (dx * uy.y - dy * uy.x) / det + 0.5, y: (ux.x * dy - ux.y * dx) / det + 0.5 }
    },
    cell: Math.hypot(ux.x, ux.y),
  }
}

/**
 * Pauses the game and steps it to exactly `tick` (advance() ignores the pause). The field is still drawn
 * while paused, on the tick it stands at, but its effects do not age: a number that popped stays up.
 */
export async function holdAt(page: Page, tick: number): Promise<GameState> {
  await page.evaluate(() => window.__game.setPaused(true))
  const now = (await state(page)).tick
  if (now > tick) throw new Error(`the game is at tick ${now}, past ${tick}`)
  return advance(page, tick - now)
}

/** The plants standing, as 'kind@x,y', in id order. */
export function plantList(s: GameState): string[] {
  return s.plants.map((p) => `${p.kind}@${p.x},${p.y}`)
}

/** A copy of the saved progress. */
export function saved(page: Page): Promise<SaveData> {
  return page.evaluate(() => window.__game.save())
}

/**
 * Stands in a save (read as stored text is read) and returns to the menu. A mechanic spec writes no
 * campaign level id into it: `{ seen: ['feature:stars'] }`, settings, things it has met.
 */
export async function putSave(page: Page, raw: unknown): Promise<void> {
  await page.evaluate((value) => window.__game.putSave(value), raw)
  await expect.poll(async () => (await state(page)).screen).not.toBe('playing')
}

/**
 * The one button of the arrival card on screen: "Next" while more cards of the stop follow, "Got it"
 * on the last, "Back" on a card the player asked for. The last match, because a card lies over what
 * opened it.
 */
export function cardButton(page: Page): Locator {
  return page.getByRole('button', { name: /^(Next|Got it|Back)$/ }).last()
}

/** Presses through whatever arrival cards are up, one real press each, until none is. */
export async function closeCards(page: Page): Promise<void> {
  for (let i = 0; i < 32; i++) {
    const before = await state(page)
    if (before.screen !== 'arrival') return
    await cardButton(page).click()
    await expect
      .poll(async () => {
        const now = await state(page)
        return now.screen !== 'arrival' || now.card !== before.card
      }, 'the card on screen was closed')
      .toBe(true)
  }
  throw new Error('arrival cards kept coming')
}

/**
 * Closes the selection as the device does: the floating panel's close button, or, on the docked sheet
 * (which has none), a second press on the selected plant.
 */
export async function closeSelection(page: Page, touch: boolean): Promise<void> {
  const close = page.locator('.mb-sel__close')
  if (await close.isVisible()) {
    await press(page, '.mb-sel__close', touch)
  } else {
    const s = await state(page)
    const plant = s.plants.find((p) => p.id === s.selected)
    if (!plant) throw new Error('nothing is selected')
    await pressCell(page, plant.x, plant.y, touch)
  }
  await expect.poll(async () => (await state(page)).selected).toBeNull()
}
