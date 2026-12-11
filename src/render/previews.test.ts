import { describe, expect, it } from 'vitest'
import { CHARGE, FIRST, SNIPS, TEST_DEFS, createWorld, wave } from '../game/testkit.ts'
import { checkPlace, plantCoverage, step } from '../sim/index.ts'
import type { GameDefs, Insect, PlantId, World } from '../sim/types.ts'
import { createPreviews, dashRails, dueKinds, snipMarks, straightAhead, type PreviewApi } from './previews.ts'
import { headingToScreenAngle } from './camera.ts'
import type { Camera } from './camera.ts'
import { recorder } from './recording.ts'
import { drawRails } from './renderer.ts'
import type { Ghost } from './types.ts'

// The marks are the sim's own answers: these tests stand a fake in for the sim's three preview functions
// and check whom the renderer asks, on which routes and with which arguments, and what it draws from the
// answers. What the sim answers is the sim's to test.

interface Asked {
  snip: { route: readonly number[]; every: number; ghost: number; wait: number }[]
  way: { insect: number; blocked: number }[]
  dash: { route: readonly number[]; cols: number; minCells: number }[]
}

function fake(
  answer: {
    snip?: (route: readonly number[], ghost: number) => number[]
    way?: (insect: Insect) => number[]
    dash?: (route: readonly number[]) => { from: number; to: number }[]
  } = {},
): { api: PreviewApi; asked: Asked } {
  const asked: Asked = { snip: [], way: [], dash: [] }
  const api: PreviewApi = {
    snipTargets: (_world, route, every, ghost = -1, wait = 0) => {
      asked.snip.push({ route, every, ghost, wait })
      return (answer.snip?.(route, ghost) ?? []).map((plant) => ({ plant, cell: 0, at: 0 }))
    },
    walkerWay: (_world, insect, blocked = -1) => {
      asked.way.push({ insect: insect.id, blocked })
      return answer.way?.(insect) ?? []
    },
    dashRuns: (route, cols, minCells) => {
      asked.dash.push({ route, cols, minCells })
      return answer.dash?.(route) ?? []
    },
  }
  return { api, asked }
}

function ghost(world: World, plant: PlantId, x: number, y: number): Extract<Ghost, { kind: 'plant' }> {
  return {
    kind: 'plant',
    plant,
    x,
    y,
    check: checkPlace(world, plant, x, y),
    coverage: plantCoverage(world, plant, x, y, 1),
    grow: false,
    growOk: false,
    breaksDare: false,
    blinds: [],
  }
}

/** Steps until `done` holds (or a minute of game time). */
function until(world: World, done: (world: World) => boolean): void {
  for (let i = 0; i < 3600 && !done(world); i++) step(world)
}

const EVERY = (() => {
  const snip = TEST_DEFS.insects.leafcutter.abilities.find((a) => a.kind === 'snip')
  return snip && snip.kind === 'snip' ? snip.every : -1
})()
const MIN_CELLS = (() => {
  const dash = TEST_DEFS.insects.rhino.abilities.find((a) => a.kind === 'dash')
  return dash && dash.kind === 'dash' ? dash.minCells : -1
})()

describe('the due test', () => {
  it('names a burrow whose next wave sends a snipper while that wave can be called', () => {
    const world = createWorld(SNIPS)
    expect(dueKinds(world, 'snip')).toEqual([['leafcutter']])
    expect(dueKinds(world, 'dash')).toEqual([[]])
  })

  it('keeps naming it while the snipper is still due from its burrow, and not once it is out', () => {
    // A Leafcutter three seconds behind an ant, after which nobody snips.
    const world = createWorld({ ...SNIPS, waves: [wave('1A', '1L+3'), wave('1A')] })
    step(world, [{ type: 'call' }])
    expect(world.pending.some((p) => p.insect === 'leafcutter')).toBe(true)
    expect(dueKinds(world, 'snip')).toEqual([['leafcutter']])
    until(world, (w) => w.pending.length === 0)
    // Out of its burrow: what it cuts is asked along its own way now, not the burrow's.
    expect(dueKinds(world, 'snip')).toEqual([[]])
  })

  it('names nobody on a level that sends no snipper and no dasher', () => {
    const world = createWorld(FIRST)
    expect(dueKinds(world, 'snip').every((list) => list.length === 0)).toBe(true)
    expect(dueKinds(world, 'dash').every((list) => list.length === 0)).toBe(true)
  })
})

describe('scissors', () => {
  it('asks the burrow route a fresh count for a due snipper and marks what it answers', () => {
    const world = createWorld(SNIPS)
    const { api, asked } = fake({ snip: () => [4, 7] })
    const marks = snipMarks(world, null, api)
    expect(asked.snip).toEqual([{ route: world.routes[0], every: EVERY, ghost: -1, wait: 0 }])
    expect(marks).toEqual({ plants: [4, 7], struck: [], ghost: false })
  })

  it('asks a walking snipper along its own way, with its own count', () => {
    const world = createWorld(SNIPS)
    step(world, [{ type: 'call' }])
    until(world, (w) => w.pending.length === 0 && w.insects.length > 0)
    const cutter = world.insects.find((i) => i.kind === 'leafcutter')!
    cutter.snipWait = 3
    const way = [cutter.cell, cutter.cell + 1, cutter.cell + 2]
    const { api, asked } = fake({ way: () => way, snip: (route) => (route === way ? [9] : []) })
    const marks = snipMarks(world, null, api)
    expect(asked.way).toEqual([{ insect: cutter.id, blocked: -1 }])
    expect(asked.snip).toContainEqual({ route: way, every: EVERY, ghost: -1, wait: 3 })
    expect(marks.plants).toEqual([9])
  })

  it('judges both lists on the previewed grid while a placement ghost is up', () => {
    const world = createWorld(SNIPS)
    const aimed = ghost(world, 'lancegrass', 3, 1)
    expect(aimed.check.routes).not.toBeNull()
    const cell = 1 * world.cols + 3
    // Without the ghost plant 5 is cut; with it the ghost takes the cut (plant -1).
    const { api, asked } = fake({ snip: (_route, g) => (g === cell ? [-1] : [5]) })
    const marks = snipMarks(world, aimed, api)
    expect(asked.snip.some((a) => a.route === aimed.check.routes![0] && a.ghost === cell)).toBe(true)
    expect(marks).toEqual({ plants: [], struck: [5], ghost: true })
  })

  it('never passes a wall ghost as a cut plant', () => {
    const world = createWorld(SNIPS)
    const aimed = ghost(world, 'bramblet', 3, 1)
    const { api, asked } = fake()
    snipMarks(world, aimed, api)
    expect(asked.snip.length).toBeGreaterThan(0)
    expect(asked.snip.every((a) => a.ghost === -1)).toBe(true)
  })

  it('a grow ghost the sim would refuse takes no mark: only a grow that can be made is previewed', () => {
    // A Bramblet on (1,3) and dew for no Coilvine: the grow would be refused ('dew').
    const world = createWorld({ ...SNIPS, startDew: 40 })
    act(world, [{ type: 'place', plant: 'bramblet', x: 1, y: 3 }])
    const refused = { ...ghost(world, 'coilvine', 1, 3), grow: true, growOk: false }
    const cell = 3 * world.cols + 1
    const { api, asked } = fake({ snip: (_route, g) => (g === cell ? [-1] : []) })
    expect(snipMarks(world, refused, api)).toEqual({ plants: [], struck: [], ghost: false })
    expect(asked.snip.every((a) => a.ghost === -1)).toBe(true)
    // The same grow when it can be made: the grown attacker stands in for a plant on its cell.
    expect(snipMarks(world, { ...refused, growOk: true }, api).ghost).toBe(true)
    // And the cache sees the difference (the dew may come in while the ghost is held).
    const previews = createPreviews(api)
    expect(previews.get(world, refused).snips.ghost).toBe(false)
    expect(previews.get(world, { ...refused, growOk: true }).snips.ghost).toBe(true)
  })

  it('walks a snipper round the ghost cell while a placement ghost is up', () => {
    const world = createWorld(SNIPS)
    step(world, [{ type: 'call' }])
    until(world, (w) => w.pending.length === 0 && w.insects.length > 0)
    const aimed = ghost(world, 'lancegrass', 8, 1)
    const { api, asked } = fake({ way: (i) => [i.cell] })
    snipMarks(world, aimed, api)
    const cutter = world.insects.find((i) => i.kind === 'leafcutter')!
    expect(asked.way).toContainEqual({ insect: cutter.id, blocked: 1 * world.cols + 8 })
  })
})

describe('rails', () => {
  it('asks the burrow route of a due dasher for its straights and rails their cells', () => {
    const world = createWorld(CHARGE)
    const { api, asked } = fake({ dash: () => [{ from: 2, to: 7 }] })
    const rails = dashRails(world, null, api)
    const route = world.routes[0]!
    expect(asked.dash).toEqual([{ route, cols: world.cols, minCells: MIN_CELLS }])
    expect(rails).toEqual([route.slice(2, 8)])
  })

  it('rails the straight a charging beetle is on, to its turn, and the straights after its next cell', () => {
    const world = createWorld(CHARGE)
    step(world, [{ type: 'call' }])
    until(world, (w) => w.pending.length === 0 && w.insects.length > 0)
    const beetle = world.insects.find((i) => i.kind === 'rhino')!
    beetle.dashing = true
    beetle.heading = 1
    const c = world.cols
    // Its way: east three cells, then south two, then east again.
    const way = [beetle.cell, beetle.cell + 1, beetle.cell + 2, beetle.cell + 2 + c, beetle.cell + 2 + 2 * c]
    beetle.to = way[1]!
    const { api, asked } = fake({
      way: () => way,
      dash: (route) => (route.length > 1 ? [{ from: 1, to: 3 }] : []),
    })
    const rails = dashRails(world, null, api)
    expect(rails[0]).toEqual(way.slice(0, 3))
    // dashRuns of the way from its next cell on: index 1 to 3 of that slice.
    const ahead = way.slice(1)
    expect(asked.dash.at(-1)!.route).toEqual(ahead)
    expect(rails[1]).toEqual(ahead.slice(1, 4))
  })

  it('finds the straight a way is on along the heading it charges, not along the way’s first step', () => {
    expect(straightAhead([5, 6, 7, 19, 31], 12, 4, 1)).toEqual([5, 6, 7])
    expect(straightAhead([5, 17, 29, 41], 12, 4, 2)).toEqual([5, 17, 29, 41])
    expect(straightAhead([5], 12, 4, 1)).toEqual([5])
    // Past the half-step into the cell where it turns: the way goes on south, the charge (east) ends here.
    expect(straightAhead([17, 23, 29], 6, 5, 1)).toEqual([17])
    // A step east off the end of a row is no step east.
    expect(straightAhead([5, 6], 6, 5, 1)).toEqual([5])
  })
})

describe('the cache', () => {
  it('asks again only when something the marks rest on moved', () => {
    const world = createWorld(SNIPS)
    const { api, asked } = fake()
    const previews = createPreviews(api)
    previews.get(world, null)
    const first = asked.snip.length
    expect(first).toBeGreaterThan(0)
    previews.get(world, null)
    expect(asked.snip.length).toBe(first)
    step(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 1 }])
    previews.get(world, null)
    expect(asked.snip.length).toBeGreaterThan(first)
  })

  it('asks nothing at all for definitions where nobody snips or dashes', () => {
    const defs = structuredClone(TEST_DEFS) as GameDefs
    for (const def of Object.values(defs.insects)) def.abilities = []
    const world = createWorld(SNIPS, 1, defs)
    const { api, asked } = fake()
    const marks = createPreviews(api).get(world, null)
    expect(asked).toEqual({ snip: [], way: [], dash: [] })
    expect(marks.rails).toEqual([])
    expect(marks.snips.plants).toEqual([])
  })
})

// Played out on the real sim, on the fixture levels built for it (src/game/testkit.ts): the marks say
// what then happens.
describe('the marks, played out', () => {
  it('scissors the plants a Leafcutter will cut, and it cuts exactly those', () => {
    const world = createWorld(SNIPS)
    act(world, [
      { type: 'place', plant: 'lancegrass', x: 1, y: 1 },
      { type: 'place', plant: 'lancegrass', x: 5, y: 1 },
      { type: 'place', plant: 'lancegrass', x: 10, y: 3 },
    ])
    const id = (x: number, y: number) => world.plants.find((p) => p.x === x && p.y === y)!.id
    const marked = snipMarks(world, null).plants
    expect(marked.toSorted()).toEqual([id(1, 1), id(10, 3)].toSorted())
    step(world, [{ type: 'call' }])
    const cut = new Set<number>()
    for (let i = 0; i < 60 * 30 && world.phase === 'wave'; i++) {
      step(world)
      for (const e of world.events) if (e.type === 'wilted' && e.cause === 'snip') cut.add(e.plant)
      if (world.insects.every((insect) => insect.kind !== 'leafcutter') && world.pending.length === 0) break
    }
    expect([...cut].toSorted()).toEqual(marked.toSorted())
  })

  it('rails the one straight the beetle will charge, and it charges down it', () => {
    const world = createWorld(CHARGE)
    const c = world.cols
    const straight = [0, 1, 2, 3, 4, 5].map((x) => 2 * c + x)
    expect(dashRails(world, null)).toEqual([straight])
    step(world, [{ type: 'call' }])
    let started: { x: number; y: number; cells: number } | null = null
    for (let i = 0; i < 60 * 30 && !started; i++) {
      step(world)
      for (const e of world.events) if (e.type === 'dashStarted') started = e
    }
    expect(started).not.toBeNull()
    expect(Math.floor(started!.y) * c + Math.floor(started!.x)).toBe(straight[0])
  })
})

/** One charge as the sim played it: its cells from where it started to where it ended, and when. */
interface Charge {
  insect: number
  cells: number[]
  started: number
  ended: number
}

/** Plays `world` to the end of its waves (calling each), feeding `each` every tick; returns the charges. */
function playCharges(world: World, each: (world: World) => void = () => {}): Charge[] {
  const charges: Charge[] = []
  const open = new Map<number, Charge>()
  const cellOf = (x: number, y: number) => Math.floor(y) * world.cols + Math.floor(x)
  const close = (insect: number, cell: number) => {
    const charge = open.get(insect)
    if (!charge) return
    open.delete(insect)
    charge.ended = world.tick
    // The cells between the start and the end, one step at a time along the charge.
    const from = charge.cells[0]!
    const step = Math.sign(cell - from) * (Math.abs(cell - from) < world.cols ? 1 : world.cols)
    for (let c = from + step; step !== 0 && c !== cell + step; c += step) charge.cells.push(c)
  }
  for (let i = 0; i < 60 * 120 && world.phase !== 'won' && world.phase !== 'lost'; i++) {
    step(world, world.phase === 'calm' ? [{ type: 'call' }] : [])
    for (const e of world.events) {
      if (e.type === 'dashEnded') close(e.insect, cellOf(e.x, e.y))
      if (e.type === 'bite') close(e.insect, world.appleCell)
      if (e.type === 'dashStarted') {
        const charge = { insect: e.insect, cells: [cellOf(e.x, e.y)], started: world.tick, ended: Infinity }
        open.set(e.insect, charge)
        charges.push(charge)
      }
    }
    each(world)
  }
  return charges
}

describe('rails against the charges the sim then plays', () => {
  // Three beetles a few seconds apart, so the key of the cache moves while one of them is about to turn.
  const herd = { ...CHARGE, waves: [wave('3H@2'), wave('1A')] }

  it('a charge about to turn shows no rail past its turn: every rail is the end of a charge to come', () => {
    for (const level of [CHARGE, herd]) {
      const charges = playCharges(createWorld(level))
      expect(charges.length).toBeGreaterThan(0)
      const world = createWorld(level)
      const previews = createPreviews()
      const wrong: string[] = []
      playCharges(world, (w) => {
        for (const rail of [...dashRails(w, null), ...previews.get(w, null).rails]) {
          const at = w.tick
          const ok = charges.some((charge) => {
            if (charge.ended < at) return false
            const start = charge.cells.indexOf(rail[0]!)
            if (start < 0) return false
            // The rail runs along the charge, to its very end.
            return charge.cells.slice(start).join(',') === rail.join(',')
          })
          if (!ok) wrong.push(`${level.id} tick ${at}: ${rail.join('-')}`)
        }
      })
      expect(wrong).toEqual([])
    }
  })

  it('the cache answers as a fresh ask would, on every tick of a charge and of a snipper’s walk', () => {
    for (const level of [CHARGE, herd, SNIPS]) {
      const world = createWorld(level)
      if (level === SNIPS) {
        act(world, [
          { type: 'place', plant: 'lancegrass', x: 1, y: 1 },
          { type: 'place', plant: 'lancegrass', x: 5, y: 1 },
          { type: 'place', plant: 'lancegrass', x: 10, y: 3 },
        ])
      }
      const previews = createPreviews()
      const stale: string[] = []
      playCharges(world, (w) => {
        const cached = previews.get(w, null)
        const rails = dashRails(w, null)
        const snips = snipMarks(w, null)
        if (JSON.stringify(cached.rails) !== JSON.stringify(rails)) {
          stale.push(
            `${level.id} tick ${w.tick}: rails ${JSON.stringify(cached.rails)} for ${JSON.stringify(rails)}`,
          )
        }
        if (JSON.stringify(cached.snips) !== JSON.stringify(snips)) {
          stale.push(
            `${level.id} tick ${w.tick}: snips ${JSON.stringify(cached.snips)} for ${JSON.stringify(snips)}`,
          )
        }
      })
      expect(stale.slice(0, 5)).toEqual([])
    }
  })
})

describe('rails on screen', () => {
  it('turn with a transposed board: a straight along the grid runs down the screen', () => {
    const cols = 6
    const flat: Camera = { cell: 30, originX: 0, originY: 0, cols, rows: 5, transposed: false }
    const turned: Camera = { ...flat, transposed: true }
    const rail = [2 * cols, 2 * cols + 1, 2 * cols + 2, 2 * cols + 3]
    for (const cam of [flat, turned]) {
      const rec = recorder()
      drawRails(rec.ctx, cam, cols, [rail])
      const rotate = rec.calls.find((call) => call.name === 'rotate')!
      expect(rotate.args[0]).toBeCloseTo(headingToScreenAngle(cam, 1))
    }
  })
})

/** Steps once with `commands`; fails if any is refused. */
function act(world: World, commands: Parameters<typeof step>[1]): void {
  step(world, commands)
  expect(world.events.filter((e) => e.type === 'rejected')).toEqual([])
}
