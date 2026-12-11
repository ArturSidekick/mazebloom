import { describe, expect, it } from 'vitest'
import { NURSED } from '../game/testkit.ts'
import { TEST_DEFS, TEST_LEVELS, wave } from '../sim/fixtures.ts'
import { createWorld as createWorldWith, step } from '../sim/index.ts'
import type { InsectId, LevelDef, World } from '../sim/types.ts'
import { INSECT_HALF_SPAN } from './art/index.ts'
import { fitCamera, gridToScreen } from './camera.ts'
import { createEntities } from './entities.ts'
import { BAR_SECONDS } from './pose.ts'
import { fakeCanvas } from './recording.ts'

const area = { x: 0, y: 0, width: 800, height: 600 }

// The frozen fixture beds and definitions (src/sim/fixtures.ts): the situations below (a trail, a wall,
// a burrow's heading, a plant that can be paid for) stay put whatever the shipping balance becomes.
const [FIRST, TWIN, ROCKERY] = TEST_LEVELS as [LevelDef, LevelDef, LevelDef]
const createWorld = (level: LevelDef): World => createWorldWith(level, 1, TEST_DEFS)
const INSECTS = TEST_DEFS.insects
const INSECT_IDS = Object.keys(INSECTS) as InsectId[]

/** First Furrow with one Lancegrass by the trail and a wave of the given insects. */
function fight(group: string): World {
  const world = createWorld({ ...FIRST, waves: [wave(group)] })
  step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
  step(world, [{ type: 'call' }])
  world.events.length = 0
  return world
}

describe('insects', () => {
  it('are tracked while they live and forgotten when they are gone', () => {
    const world = fight('3A@0.5')
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    const entities = createEntities(() => null)
    let most = 0
    for (let i = 0; i < 3000 && world.phase === 'wave'; i++) {
      step(world)
      entities.onEvents(world.events)
      world.events.length = 0
      entities.drawInsects(fake.rec.ctx, world, cam, i / 60, 1 / 60)
      expect(entities.tracked()).toBe(world.insects.length)
      most = Math.max(most, entities.tracked())
    }
    expect(most).toBe(3)
    expect(world.insects).toHaveLength(0)
    expect(entities.tracked()).toBe(0)
    expect(fake.rec.problems).toEqual([])
    expect(fake.rec.depth).toBe(0)
  })

  it('show a health bar once hurt, in ink, dark and bright: three strokes for all of them', () => {
    const world = fight('1S')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const strokesWith = (colour: string): number => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 0)
      const calls = fake.rec.calls
      return calls.filter((c, i) => c.name === 'stroke' && lastStroke(calls, i) === colour).length
    }
    expect(world.insects[0]!.hp).toBe(world.insects[0]!.maxHp)
    expect(strokesWith('#B5D94C')).toBe(0)
    for (let i = 0; i < 600 && world.insects[0]!.hp === world.insects[0]!.maxHp; i++) step(world)
    expect(world.insects[0]!.hp).toBeLessThan(world.insects[0]!.maxHp)
    expect(strokesWith('#B5D94C')).toBe(1)
    expect(strokesWith('#4A3F4F')).toBe(1)
  })

  it('drop the bar again a while after the last damage, and hold it through a pause', () => {
    const world = fight('1S')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const bars = (dt: number): boolean => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, dt)
      return fake.rec.colours.has('#B5D94C')
    }
    expect(bars(0)).toBe(false)
    for (let i = 0; i < 600 && world.insects[0]!.hp === world.insects[0]!.maxHp; i++) step(world)
    expect(bars(1 / 60)).toBe(true)
    // Paused (dt 0) the bar stays for as long as the player looks.
    for (let i = 0; i < 600; i++) expect(bars(0)).toBe(true)
    let shown = 0
    while (shown < 600 && bars(1 / 60)) shown++
    expect(shown / 60).toBeGreaterThan(BAR_SECONDS - 0.1)
    expect(shown / 60).toBeLessThan(BAR_SECONDS + 0.1)
    // The wound is still there; only fresh damage raises the bar again.
    expect(world.insects[0]!.hp).toBeLessThan(world.insects[0]!.maxHp)
    expect(bars(1 / 60)).toBe(false)
  })

  it('raise a bar on a small bug for a blow, but not for the spray that hurts a whole crowd', () => {
    // A blow: the Lancegrass strikes an ant, and the renderer hears of it.
    const struck = fight('1A')
    const cam = fitCamera(struck.cols, struck.rows, area)
    const entities = createEntities(() => null)
    const bars = (world: World, layer = entities): boolean => {
      const fake = fakeCanvas()
      layer.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      return fake.rec.colours.has('#B5D94C')
    }
    let hit = false
    for (let i = 0; i < 900 && !hit; i++) {
      step(struck)
      hit = struck.events.some((e) => e.type === 'hit') && struck.insects.length > 0
      entities.onEvents(struck.events)
      struck.events.length = 0
      if (!hit) expect(bars(struck)).toBe(false)
    }
    expect(hit).toBe(true)
    expect(bars(struck)).toBe(true)

    // Spray alone: the ant loses health on every tick and shows no bar; a Shield Bug there does.
    for (const [group, expected] of [
      ['1A', false],
      ['1S', true],
    ] as const) {
      const world = createWorld({ ...FIRST, waves: [wave(group)] })
      step(world, [{ type: 'call' }])
      const sprayed = createEntities(() => null)
      for (let i = 0; i < 90; i++) step(world)
      expect(bars(world, sprayed)).toBe(false)
      const bug = world.insects[0]!
      step(world, [{ type: 'bonus', bonus: 'spray', x: Math.floor(bug.x), y: Math.floor(bug.y) }])
      for (let i = 0; i < 20; i++) step(world)
      expect(world.events.some((e) => e.type === 'rejected')).toBe(false)
      expect(bug.hp).toBeLessThan(bug.maxHp)
      expect(bug.hp).toBeGreaterThan(0)
      expect(bars(world, sprayed)).toBe(expected)
    }
  })

  it('draw broad species first and small ones on top, whatever order they came in', () => {
    const world = createWorld({
      ...FIRST,
      waves: [wave('3P@0.3', '1S+0.4', '2A@0.3+0.6', '1R+1.3', '1H+0.2', '1L+0.8', '1N+1', '1K+1.5')],
    })
    step(world, [{ type: 'call' }])
    for (let i = 0; i < 120; i++) step(world)
    expect(new Set(world.insects.map((i) => i.kind)).size).toBe(INSECT_IDS.length)
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    createEntities(() => null).drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
    const sizes = new Set(INSECT_IDS.map((kind) => INSECTS[kind].size))
    // Each sprite scales the context to its species size once, right after the cell scale.
    const drawn = fake.rec.calls
      .filter((c) => c.name === 'scale' && c.args[0] === c.args[1] && sizes.has(c.args[0] as number))
      .map((c) => c.args[0] as number)
    expect(drawn).toHaveLength(world.insects.length)
    expect(drawn).toEqual([...drawn].sort((a, b) => b - a))
    // every species is on the field, so the broadest of the roster comes first and the smallest last
    expect(drawn[0]).toBe(Math.max(...sizes))
    expect(drawn[drawn.length - 1]).toBe(Math.min(...sizes))
  })

  it('walk in lanes: a pack is spread across the trail and nobody leaves it', () => {
    const world = fight('8A@0.25')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const sides = new Set<number>()
    for (let i = 0; i < 400 && world.phase === 'wave'; i++) {
      step(world)
      world.events.length = 0
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      const moves = fake.rec.calls.filter((c) => c.name === 'translate')
      expect(moves).toHaveLength(world.insects.length)
      world.insects.forEach((insect, k) => {
        // First Furrow's trail runs east along row 4: the lane is the distance from that row's middle.
        const at = gridToScreen(cam, insect.x, insect.y)
        const dx = ((moves[k]!.args[0] as number) - at.x) / cam.cell
        const dy = ((moves[k]!.args[1] as number) - at.y) / cam.cell
        const reach = Math.hypot(dx, dy) + INSECT_HALF_SPAN.ant * INSECTS.ant.size
        if (insect.to !== world.appleCell) expect(reach).toBeLessThanOrEqual(0.5 + 1e-9)
        if (insect.walked > 2 && insect.to !== world.appleCell) sides.add(Math.round(dy * 100))
      })
    }
    expect(sides.size).toBe(8)
  })

  it('never show a bar over an aphid', () => {
    const world = fight('6P@0.3')
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    for (let i = 0; i < 3000 && world.phase === 'wave'; i++) {
      step(world)
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      expect(fake.rec.colours.has('#B5D94C')).toBe(false)
    }
  })

  it('face the way they walk at first sight, then turn smoothly rather than snap', () => {
    // Rockery's first burrow opens south; a wall two cells down turns the trail east.
    const world = createWorld({ ...ROCKERY, waves: [wave('1A/E1')] })
    step(world, [{ type: 'place', plant: 'bramblet', x: 0, y: 3 }])
    step(world, [{ type: 'call' }])
    const cam = fitCamera(world.cols, world.rows, area)
    const entities = createEntities(() => null)
    const angle = (): number => {
      const fake = fakeCanvas()
      entities.drawInsects(fake.rec.ctx, world, cam, 0, 1 / 60)
      return fake.rec.calls.find((c) => c.name === 'rotate')!.args[0] as number
    }
    expect(angle()).toBeCloseTo(Math.PI / 2)
    const first = world.insects[0]!
    while (first.heading === 2) {
      step(world)
      if (first.heading === 2) angle()
    }
    // The heading has just changed to east (0 rad): the drawn angle is on its way, not there yet.
    const turning = angle()
    expect(turning).toBeLessThan(Math.PI / 2)
    expect(turning).toBeGreaterThan(0.5)
    for (let i = 0; i < 20; i++) angle()
    expect(angle()).toBeCloseTo(0, 1)
  })
})

describe('plants', () => {
  it('draw settled walls from the frame strip and everything else live', () => {
    const world = createWorld(TWIN)
    step(world, [
      { type: 'place', plant: 'bramblet', x: 3, y: 1 },
      { type: 'place', plant: 'bramblet', x: 3, y: 2 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 3 },
    ])
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    const entities = createEntities(() => fake.canvas.ownerDocument.createElement('canvas'))
    // Just planted: still popping, so drawn live.
    entities.drawPlants(fake.rec.ctx, world, cam, 0, 2)
    expect(fake.rec.count('drawImage')).toBe(0)
    for (let i = 0; i < 12; i++) step(world)
    fake.rec.clear()
    entities.drawPlants(fake.rec.ctx, world, cam, 0, 2)
    expect(fake.rec.count('drawImage')).toBe(2)
    expect(fake.rec.problems).toEqual([])
    expect(fake.rec.depth).toBe(0)
  })
})

/** The strokeStyle in force at call `index`. */
function lastStroke(calls: { name: string; args: unknown[] }[], index: number): string {
  for (let i = index; i >= 0; i--) {
    if (calls[i]!.name === 'set strokeStyle') return String(calls[i]!.args[0])
  }
  return ''
}

describe('a burred bug', () => {
  /** Walks one ant through First Furrow and counts the specks it sheds and the cells it enters. */
  function walk(burred: boolean): { specks: number; cells: number } {
    const world = fight('1A@0.5')
    const cam = fitCamera(world.cols, world.rows, area)
    const fake = fakeCanvas()
    let specks = 0
    const entities = createEntities(() => null, { speck: () => specks++ })
    let cells = 0
    let last = -1
    for (let i = 0; i < 3000 && world.phase === 'wave'; i++) {
      step(world)
      entities.onEvents(world.events)
      world.events.length = 0
      const ant = world.insects[0]
      // The burr is set by hand: what is drawn follows the insect's numbers, whoever set them.
      if (ant && burred) Object.assign(ant, { burr: 1, burrLeft: -1, burrTotal: 0 })
      if (ant && ant.hp > 0 && ant.cell !== last) {
        if (last >= 0) cells++
        last = ant.cell
      }
      entities.drawInsects(fake.rec.ctx, world, cam, i / 60, 1 / 60)
    }
    expect(fake.rec.problems).toEqual([])
    return { specks, cells }
  }

  it('sheds a husk speck on each cell it steps into, and a bare one sheds none', () => {
    const burred = walk(true)
    expect(burred.cells).toBeGreaterThan(2)
    // Within a cell either way: the step a bug is first seen on, and the one it dies or bites on.
    expect(Math.abs(burred.specks - burred.cells)).toBeLessThanOrEqual(1)
    expect(walk(false).specks).toBe(0)
  })
})

describe('a Nurse’s threads', () => {
  it('bow out of the file to each insect she mends, each ending in a bead beside its body, so three can be counted', () => {
    // The fixture pack (src/game/testkit.ts): a Nurse in a file of ants 0.48 cells apart, sprayed so
    // that she has more hurt ants in reach than she can mend.
    const world = createWorldWith(NURSED, 1, TEST_DEFS)
    step(world, [{ type: 'call' }])
    const nurseOf = () => world.insects.find((i) => i.kind === 'nurse')
    for (let i = 0; i < 2000 && !((nurseOf()?.x ?? 0) >= 2.2); i++) step(world)
    step(world, [{ type: 'bonus', bonus: 'spray', x: 2, y: 2 }])
    for (let i = 0; i < 2000; i++) {
      step(world)
      if (world.insects.filter((x) => x.healedBy >= 0).length >= 3 && world.zones.length === 0) break
    }
    const nurse = nurseOf()!
    const mended = world.insects.filter((x) => x.hp > 0 && x.healedBy === nurse.id)
    expect(mended.length).toBe(3)
    const cam = fitCamera(world.cols, world.rows, {
      x: 0,
      y: 0,
      width: 24 * world.cols,
      height: 24 * world.rows,
    })
    const entities = createEntities(() => null)
    const fake = fakeCanvas()
    entities.drawInsects(fake.rec.ctx, world, cam, 1, 0)
    const calls = fake.rec.calls
    const n = { ...entities.drawnAt(nurse.id)! }
    const near = (x: number, y: number, p: { x: number; y: number }) => Math.hypot(x - p.x, y - p.y) < 0.01
    for (const insect of mended) {
      const m = { ...entities.drawnAt(insect.id)! }
      // The thread: from her, bowed, to it.
      const i = calls.findIndex(
        (c, k) =>
          c.name === 'quadraticCurveTo' &&
          calls[k - 1]?.name === 'moveTo' &&
          near(...(calls[k - 1]!.args as [number, number]), n) &&
          near((c.args as number[])[2]!, (c.args as number[])[3]!, m),
      )
      expect(i).toBeGreaterThan(0)
      const [cx, cy] = calls[i]!.args as number[]
      // Its bow leaves the line between the two bodies by more than half a cell.
      const len = Math.hypot(m.x - n.x, m.y - n.y)
      const off = Math.abs((m.x - n.x) * (cy! - n.y) - (m.y - n.y) * (cx! - n.x)) / len
      expect(off).toBeGreaterThan(0.5 * cam.cell)
      // A bead on the thread, clear of the body it mends.
      const bead = calls.find((c) => {
        if (c.name !== 'arc') return false
        const [bx, by, r] = c.args as number[]
        const d = Math.hypot(bx! - m.x, by! - m.y)
        return r! >= 2.5 && d > m.r * 0.6 && d < m.r * 0.6 + 0.5 * cam.cell
      })
      expect(bead).toBeDefined()
    }
    expect(fake.rec.problems).toEqual([])

    // The Nurse picks her most hurt each tick, so who else she mends changes all the time: a thread's
    // bow must not swing to the other side of the file when it does.
    const bowOf = (insect: (typeof mended)[number]): string => {
      const again = fakeCanvas()
      entities.drawInsects(again.rec.ctx, world, cam, 1, 0)
      const m = { ...entities.drawnAt(insect.id)! }
      const all = again.rec.calls
      const curve = all.find(
        (c, k) =>
          c.name === 'quadraticCurveTo' &&
          all[k - 1]?.name === 'moveTo' &&
          near(...(all[k - 1]!.args as [number, number]), n) &&
          near((c.args as number[])[2]!, (c.args as number[])[3]!, m),
      )!
      return (curve.args as number[]).map((v) => v.toFixed(2)).join(',')
    }
    const [first, ...rest] = mended.toSorted((a, b) => a.id - b.id)
    const before = rest.map(bowOf)
    first!.healedBy = -1
    expect(rest.map(bowOf)).toEqual(before)
  })
})
