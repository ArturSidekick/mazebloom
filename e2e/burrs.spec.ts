import { PALETTE } from '../src/render/palette.ts'
import { createWorld, step } from '../src/sim/index.ts'
import type { Command, Insect, World } from '../src/sim/types.ts'
import { BURRS, TEST_DEFS } from './fixtures.ts'
import {
  boot,
  expect,
  gridOnScreen,
  holdAt,
  practice,
  send,
  test,
  traceField,
  tracedFrame,
  type Point,
  type Traced,
} from './helpers.ts'

/**
 * Hitchburr's burrs on the field. MECHANIC spec: the fixture level BURRS (a U-shaped trail of 24 cells,
 * Bramblet and Hitchburr, three shield bugs) on the frozen TEST_DEFS, started as practice.
 *
 * The same game is first played headless (the sim is deterministic), which says on which tick a burr
 * sticks, wears and drops; the browser is stopped on those ticks and one frame of the field is read from
 * its drawing calls (traceField). A burr on a bug is drawn as its hooks (one stroked path, a hook a
 * move), then its ball filled in the burr's brown: the hooks are counted from the calls.
 */

/** One Hitchburr by the first cells of the trail, one where the first one's burrs wear off. */
const COMMANDS: Command[] = [
  { type: 'place', plant: 'hitchburr', x: 1, y: 0 },
  { type: 'place', plant: 'hitchburr', x: 5, y: 5 },
  { type: 'call' },
]

interface Moment {
  tick: number
  /** Where the bug stands, in grid units. */
  x: number
  y: number
  /** Its burr's share left (burrLeft / burrTotal), or 0 when it carries none. */
  left: number
}

/** A burr drawn on a bug: the centre of its ball and the hooks it has left. */
interface DrawnBurr extends Point {
  hooks: number
}

/** The burrs on bugs in one traced frame: a ball filled in burr brown right after an ink-stroked path of hooks. */
function burrsIn(frame: Traced[]): DrawnBurr[] {
  const brown = PALETTE.burr.toLowerCase()
  const found: DrawnBurr[] = []
  for (let i = 2; i < frame.length; i++) {
    const fill = frame[i]!
    const ball = frame[i - 1]!
    const hooksDrawn = frame[i - 2]!
    if (fill.kind !== 'fill' || fill.colour.toLowerCase() !== brown) continue
    if (ball.kind !== 'arc' || hooksDrawn.kind !== 'stroke') continue
    // each hook: a move, then the line out to its tip and the line back along its barb
    let hooks = 0
    for (let k = i - 3; k >= 0; k--) {
      const c = frame[k]!
      if (c.kind === 'move') hooks++
      else if (c.kind !== 'line') break
    }
    found.push({ x: ball.x, y: ball.y, hooks })
  }
  return found
}

test('a burred bug carries a burr that loses hooks as it walks, drops it, and can take a second', async ({
  page,
}) => {
  // Played headless, from the first command on: the first bug burred (on the tick of the call, as it
  // comes out of the burrow), worn bare and burred again, and where it stands on the way.
  const world: World = createWorld(BURRS, 1, TEST_DEFS)
  const moments: { stuck: Moment[]; dropped: Moment | null; again: Moment | null } = {
    stuck: [],
    dropped: null,
    again: null,
  }
  let bug = -1
  const at = (insect: Insect): Moment => ({
    tick: world.tick,
    x: insect.x,
    y: insect.y,
    left: insect.burr > 0 ? insect.burrLeft / insect.burrTotal : 0,
  })
  for (let t = 0; t < 4000 && !moments.again; t++) {
    step(world, t < COMMANDS.length ? [COMMANDS[t]!] : [])
    for (const e of world.events) {
      if (e.type === 'burred' && bug < 0) bug = e.insect
      else if (e.type === 'burrDropped' && e.insect === bug)
        moments.dropped = { tick: world.tick, x: e.x, y: e.y, left: 0 }
      else if (e.type === 'burred' && e.insect === bug && moments.dropped && !moments.again)
        moments.again = at(world.insects.find((i) => i.id === bug)!)
    }
    world.events.length = 0
    const insect = world.insects.find((i) => i.id === bug)
    if (insect && !moments.dropped) moments.stuck.push(at(insect))
  }
  const { dropped, again } = moments
  if (bug < 0 || !dropped || !again) throw new Error('no bug was burred, worn bare and burred again')
  // The burr wears with every bit of the way: a whole one (all eight hooks) once the bug is out of the
  // burrow, then half of it, then the last tenth.
  const stuck = moments.stuck
  const pick = (share: number): Moment => stuck.find((m) => m.left > 0 && m.left <= share) ?? stuck.at(-1)!
  const whole = stuck.find((m) => m.left > 7.5 / 8 && m.tick >= stuck[0]!.tick + 30) ?? stuck[0]!
  const half = pick(0.5)
  const last = pick(0.1)
  const bare = { ...dropped, tick: dropped.tick + 1 }

  await traceField(page)
  await boot(page)
  await practice(page, BURRS)
  const sent = await send(page, ...COMMANDS)
  const zero = sent.tick - COMMANDS.length
  const grid = await gridOnScreen(page)

  /** The burr drawn on our bug on the headless tick of `m`, if any. */
  const burrOnBug = async (m: Moment): Promise<DrawnBurr | null> => {
    await holdAt(page, zero + m.tick)
    const frame = await tracedFrame(page)
    const centre = grid.at(m.x, m.y)
    const mine = burrsIn(frame)
      .map((b) => ({ b, d: Math.hypot(b.x - centre.x, b.y - centre.y) }))
      .filter(({ d }) => d < 0.8 * grid.cell)
      .sort((a, b) => a.d - b.d)
    return mine[0]?.b ?? null
  }
  /** Hooks a burr shows for the share of it left: a count, one hook lost at a time, never none. */
  const hooksFor = (left: number): number => Math.max(1, Math.min(8, Math.ceil(left * 8 - 1e-9)))

  const first = await burrOnBug(whole)
  expect(first?.hooks, 'a fresh burr has all its hooks').toBe(8)
  const halfWay = await burrOnBug(half)
  expect(halfWay?.hooks, 'half worn, half its hooks').toBe(hooksFor(half.left))
  expect(halfWay!.hooks).toBeLessThan(first!.hooks)
  const worn = await burrOnBug(last)
  expect(worn?.hooks, 'nearly worn off, a hook or so').toBe(hooksFor(last.left))
  expect(worn!.hooks).toBeLessThan(halfWay!.hooks)

  // It drops: the bug is plainly bare, and the husk lies on the ground where it fell.
  expect(await burrOnBug(bare), 'the bug is bare once the burr dropped').toBeNull()
  const frame = await tracedFrame(page)
  const husk = grid.at(dropped.x, dropped.y)
  const strawDark = PALETTE.strawDark.toLowerCase()
  const lying = frame.some((c, i) => {
    const ball = frame[i - 1]
    if (c.kind !== 'fill' || c.colour.toLowerCase() !== strawDark || ball?.kind !== 'arc') return false
    return Math.hypot(ball.x - husk.x, ball.y - husk.y) < 0.8 * grid.cell
  })
  expect(lying, 'the husk on the ground').toBe(true)

  // And the second Hitchburr burrs it anew: a whole burr again.
  const second = await burrOnBug({ ...again, tick: again.tick + 1 })
  expect(second?.hooks, 'a second burr, whole').toBe(8)
})
