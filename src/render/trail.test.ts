import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { checkPlace, createWorld as createWorldWith, plantCoverage, step } from '../sim/index.ts'
import type { LevelDef, PlantId, World } from '../sim/types.ts'
import { cellCentreToScreen, fitCamera } from './camera.ts'
import type { Camera } from './camera.ts'
import { recorder } from './recording.ts'
import { PALETTE } from './palette.ts'
import {
  TRAIL_BUSY_ALPHA,
  TRAIL_STYLES,
  badgeCounts,
  burrLine,
  burrStretchEnd,
  burrWorth,
  createTrail,
  firstCovered,
  markShared,
  previewRoutes,
} from './trail.ts'
import type { BurrWorth } from './trail.ts'
import type { Ghost, ViewState } from './types.ts'

// The frozen fixture beds and definitions (src/sim/fixtures.ts): the walls, gaps and step counts below are
// theirs, so a retune of the shipping levels or prices moves none of them.
const [FIRST, TWIN, ROCKERY] = TEST_LEVELS as [LevelDef, LevelDef, LevelDef]
const createWorld = (level: LevelDef): World => createWorldWith(level, 1, TEST_DEFS)

function view(world: World, over: Partial<ViewState> = {}): ViewState {
  return {
    camera: fitCamera(world.cols, world.rows, { x: 0, y: 0, width: 800, height: 600 }),
    time: 0,
    paused: false,
    reducedMotion: false,
    ghost: null,
    touch: false,
    pointer: null,
    selectedPlant: -1,
    upgradePreview: null,
    markedInsect: -1,
    hintCells: [],
    showTrail: true,
    dewAnchor: null,
    ...over,
  }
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

/** Twin Burrows with column 3 walled except for the cell (3, 4): both trails squeeze through it. */
function gapWorld(): World {
  const world = createWorld(TWIN)
  step(
    world,
    [0, 1, 2, 3, 5, 6, 7, 8].map((y) => ({ type: 'place', plant: 'bramblet', x: 3, y })),
  )
  world.events.length = 0
  return world
}

describe('markShared', () => {
  it('flags the steps an earlier route already takes, and only those', () => {
    const seen = new Uint8Array(9 * 4)
    const shared: number[] = []
    // On a 3 x 3 field: 0 > 1 > 2 > 5 > 8, then 6 > 7 > 8 (meets only at the end), then 3 > 4 > 5 > 8.
    markShared([0, 1, 2, 5, 8], 3, seen, 1, shared)
    expect(shared).toEqual([0, 0, 0, 0])
    markShared([6, 7, 8], 3, seen, 1, shared)
    expect(shared).toEqual([0, 0])
    markShared([3, 4, 5, 8], 3, seen, 1, shared)
    expect(shared).toEqual([0, 0, 1])
  })

  it('does not count a crossing as shared: same cell, another direction', () => {
    const seen = new Uint8Array(9 * 4)
    const shared: number[] = []
    markShared([3, 4, 5], 3, seen, 1, shared)
    markShared([1, 4, 7], 3, seen, 1, shared)
    expect(shared).toEqual([0, 0])
  })

  it('keeps separate books for chevrons and for crossed-out trails', () => {
    const seen = new Uint8Array(9 * 4)
    const shared: number[] = []
    markShared([0, 1, 2], 3, seen, 2, shared)
    markShared([0, 1, 2], 3, seen, 1, shared)
    expect(shared).toEqual([0, 0])
    markShared([0, 1, 2], 3, seen, 2, shared)
    expect(shared).toEqual([1, 1])
  })
})

describe('badgeCounts', () => {
  const route = [0, 1, 2, 3, 4]
  it('shows the step count alone without a preview or when nothing changes', () => {
    expect(badgeCounts(route, null, 0)).toEqual({ steps: 4, after: -1 })
    expect(badgeCounts(route, [[9, 8, 7, 6, 5]], 0)).toEqual({ steps: 4, after: -1 })
  })
  it('shows before and after when the placement changes the length', () => {
    expect(badgeCounts(route, [[0, 1, 2, 3, 4, 5, 6]], 0)).toEqual({ steps: 4, after: 6 })
  })
  it('marks a burrow that would be cut off', () => {
    expect(badgeCounts(route, [null], 0)).toEqual({ steps: 4, after: -2 })
  })
})

describe('previewRoutes', () => {
  it('previews an aimed plant, but not a grow or a bonus', () => {
    const world = createWorld(TWIN)
    const aimed = ghost(world, 'bramblet', 3, 1)
    expect(previewRoutes(view(world, { ghost: aimed }))).toBe(aimed.check.routes)
    expect(previewRoutes(view(world, { ghost: { ...aimed, grow: true } }))).toBeNull()
    expect(previewRoutes(view(world))).toBeNull()
    // A rock: the cell can hold nothing, so there are no routes to preview.
    expect(previewRoutes(view(world, { ghost: ghost(world, 'bramblet', 10, 0) }))).toBeNull()
  })
})

describe('drawing the trail', () => {
  it('draws only sprout chevrons with an ink edge, balanced and finite', () => {
    const world = createWorld(ROCKERY)
    const rec = recorder()
    createTrail().draw(rec.ctx, world, view(world))
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect([...rec.colours].sort()).toEqual(['#221B26', '#B5D94C'])
    // One fill per burrow: each trail is a single path.
    expect(rec.count('fill')).toBe(2)
  })

  it('steps back while insects walk it, and comes forward again for a placement preview', () => {
    const world = createWorld(FIRST)
    const alphas = (over: Partial<ViewState> = {}): unknown[] => {
      const rec = recorder()
      const seen: unknown[] = []
      const ctx = new Proxy(rec.ctx, {
        set(target, prop, value) {
          if (prop === 'globalAlpha') seen.push(value)
          return Reflect.set(target, prop, value)
        },
      })
      createTrail().draw(ctx, world, view(world, over))
      expect(rec.problems).toEqual([])
      return seen
    }
    expect(alphas()).toEqual([])
    step(world, [{ type: 'call' }])
    while (world.insects.length === 0) step(world)
    expect(alphas()).toEqual([TRAIL_BUSY_ALPHA])
    const aimed = ghost(world, 'bramblet', 2, 1)
    expect(aimed.check.routes).not.toBeNull()
    expect(alphas({ ghost: aimed })).toEqual([])
  })

  it('marches with the clock and stands still with reduced motion', () => {
    const world = createWorld(FIRST)
    const firstMove = (over: Partial<ViewState>): unknown[] => {
      const rec = recorder()
      createTrail().draw(rec.ctx, world, view(world, over))
      return rec.calls.find((c) => c.name === 'moveTo')!.args
    }
    expect(firstMove({ time: 0.2 })).not.toEqual(firstMove({ time: 0 }))
    expect(firstMove({ time: 0.2, reducedMotion: true })).toEqual(firstMove({ time: 0, reducedMotion: true }))
  })

  it('gives each burrow its own rhythm or shape', () => {
    const keys = TRAIL_STYLES.map((s) => `${s.spacing}/${s.pair}/${s.solid}`)
    expect(new Set(keys).size).toBe(TRAIL_STYLES.length)
    // A lone burrow: about two chevrons per cell over the 8 steps, less the trimmed ends.
    const world = createWorld(FIRST)
    const rec = recorder()
    createTrail().draw(rec.ctx, world, view(world))
    expect(rec.count('closePath')).toBeGreaterThanOrEqual(13)
    expect(rec.count('closePath')).toBeLessThanOrEqual(15)
  })

  it('draws a shared stretch once: the second trail stops where it joins the first', () => {
    const world = gapWorld()
    const apart = createWorld(TWIN)
    const count = (w: World): number => {
      const rec = recorder()
      createTrail().draw(rec.ctx, w, view(w))
      return rec.count('closePath')
    }
    const steps = (w: World): number => w.routes.reduce((n, r) => n + r.length - 1, 0)
    // Far fewer marks per step walked when most of the way is shared.
    expect(count(world) / steps(world)).toBeLessThan((count(apart) / steps(apart)) * 0.9)
  })

  it('draws the previewed route, not the present one', () => {
    const world = createWorld(FIRST)
    const now = recorder()
    const then = recorder()
    createTrail().draw(now.ctx, world, view(world))
    // A wall in the middle of the straight way forces a detour.
    const aimed = ghost(world, 'bramblet', 2, 4)
    expect(aimed.check.ok).toBe(true)
    createTrail().draw(then.ctx, world, view(world, { ghost: aimed }))
    expect(then.count('closePath')).toBeGreaterThan(now.count('closePath'))
    expect(then.colours.has('#D9382E')).toBe(false)
  })

  it('crosses out in danger red the present route of a burrow that would be cut off', () => {
    const world = gapWorld()
    const aimed = ghost(world, 'bramblet', 3, 4)
    expect(aimed.check.reason).toBe('blocks')
    expect(aimed.check.routes).toEqual([null, null])
    const rec = recorder()
    createTrail().draw(rec.ctx, world, view(world, { ghost: aimed }))
    expect(rec.problems).toEqual([])
    expect(rec.colours.has('#D9382E')).toBe(true)
    expect(rec.colours.has('#B5D94C')).toBe(false)
    // Crosses are strokes, never filled chevrons.
    expect(rec.count('fill')).toBe(0)
  })

  it('draws the same in a transposed camera, with directions swapped', () => {
    const world = createWorld(FIRST)
    const camera = fitCamera(
      world.cols,
      world.rows,
      { x: 0, y: 0, width: 800, height: 600 },
      { transpose: true },
    )
    const rec = recorder()
    createTrail().draw(rec.ctx, world, view(world, { camera }))
    expect(rec.problems).toEqual([])
    // The route runs east in the grid, so down the screen: every chevron's tip shares one x.
    const tips = rec.calls.filter((c) => c.name === 'moveTo').map((c) => c.args[0] as number)
    expect(new Set(tips.map((x) => Math.round(x))).size).toBe(1)
  })
})

describe('burrow badges', () => {
  const texts = (world: World, over: Partial<ViewState>): string[] => {
    const rec = recorder()
    createTrail().drawBadges(rec.ctx, world, view(world, over), 800, 600)
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    return rec.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]))
  }

  it('number every burrow, and add the step count when the trail shows', () => {
    const world = createWorld(TWIN)
    expect(texts(world, { showTrail: false })).toEqual(['1', '2'])
    const steps = world.routes.map((r) => String(r.length - 1))
    expect(texts(world, {})).toEqual(['1', steps[0], '2', steps[1]])
  })

  it('show before and after counts for an aimed plant', () => {
    const world = createWorld(FIRST)
    const aimed = ghost(world, 'bramblet', 2, 4)
    const after = String(aimed.check.routes![0]!.length - 1)
    expect(after).not.toBe('8')
    expect(texts(world, { ghost: aimed })).toEqual(['1', '8', after])
  })

  it('show a cross instead of a number for a burrow that would be cut off', () => {
    const world = gapWorld()
    const aimed = ghost(world, 'bramblet', 3, 4)
    const steps = world.routes.map((r) => String(r.length - 1))
    expect(texts(world, { ghost: aimed })).toEqual(['1', steps[0], '2', steps[1]])
  })

  it('stay inside the canvas even when the burrow is at its very edge', () => {
    const world = createWorld(ROCKERY)
    const camera = { cell: 40, originX: 0, originY: 0, cols: world.cols, rows: world.rows, transposed: false }
    const rec = recorder()
    createTrail().drawBadges(rec.ctx, world, view(world, { camera }), 520, 400)
    for (const call of rec.calls.filter((c) => c.name === 'fillText')) {
      expect(call.args[1] as number).toBeGreaterThan(0)
      expect(call.args[1] as number).toBeLessThan(520)
      expect(call.args[2] as number).toBeGreaterThan(0)
      expect(call.args[2] as number).toBeLessThan(400)
    }
  })
})

describe('a burr plant’s worth', () => {
  const fresh = (): BurrWorth => ({ first: [], routes: [], cells: -1, best: -1, steps: -1 })

  it('says how long a burr lasts against the steps left, the shorter first when the route runs out', () => {
    expect(burrLine(23, 16)).toBe('burrs last 16 of 23 cells')
    expect(burrLine(16, 16)).toBe('burrs last 16 of 16 cells')
    expect(burrLine(9, 16)).toBe('burrs last 9 of 16 cells')
    expect(burrLine(12, -1)).toBe('burrs last all 12 cells')
  })

  it('counts from the first cell of each route in reach, and shows the route with the most steps left', () => {
    expect(firstCovered([5, 6, 7, 8], [8, 6])).toBe(1)
    expect(firstCovered([5, 6, 7, 8], [9])).toBe(-1)
    const worth = burrWorth(fresh(), [[0, 1, 2, 3, 4, 5], null, [10, 11, 3, 4, 5, 12, 13, 14]], [3, 4], 4)
    expect(worth.first).toEqual([3, -1, 2])
    expect(worth.best).toBe(2)
    expect(worth.steps).toBe(5)
    expect(worth.cells).toBe(4)
    // Nothing in reach: nothing to say.
    expect(burrWorth(fresh(), [[0, 1, 2]], [9], 4).best).toBe(-1)
  })

  it('strews the stretch a burr lasts for, and stops at the apple', () => {
    expect(burrStretchEnd(20, 3, 5)).toBe(8)
    expect(burrStretchEnd(6, 3, 5)).toBe(5)
    expect(burrStretchEnd(20, 3, -1)).toBe(19)
  })

  /** A place for `plant` that the trail passes through, and that may be planted. */
  function spot(world: World, plant: PlantId): [number, number] {
    const trail = new Set(world.routes.flat())
    for (let c = 0; c < world.cols * world.rows; c++) {
      const [x, y] = [c % world.cols, Math.floor(c / world.cols)]
      if (!checkPlace(world, plant, x, y).ok) continue
      if (plantCoverage(world, plant, x, y, 1).some((cell) => trail.has(cell))) return [x, y]
    }
    throw new Error(`no place for ${plant}`)
  }

  const ALL = Object.keys(TEST_DEFS.plants) as PlantId[]
  const armed = (level: LevelDef): World => {
    const { maxTier: _cap, ...open } = level
    return createWorld({ ...open, plants: ALL, startDew: 100000 })
  }

  /** What a frame of the trail and its badges puts down. */
  function frame(world: World, over: Partial<ViewState>): { colours: Set<string>; texts: string[] } {
    const rec = recorder()
    const trail = createTrail()
    const v = view(world, over)
    const selected = over.selectedPlant !== undefined && over.selectedPlant >= 0
    const plant = world.plants.find((p) => p.id === over.selectedPlant)
    trail.draw(
      rec.ctx,
      world,
      v,
      selected && plant ? plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier) : [],
    )
    trail.drawBadges(rec.ctx, world, v, 800, 600)
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    const texts = rec.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]))
    return { colours: rec.colours, texts }
  }

  it('an aimed burr plant strews husk specks and says what it is worth under the badge', () => {
    const world = armed(FIRST)
    const [x, y] = spot(world, 'hitchburr')
    const aimed = ghost(world, 'hitchburr', x, y)
    const drawn = frame(world, { ghost: aimed })
    expect(drawn.colours.has(PALETTE.burr)).toBe(true)
    const cells = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    expect(cells.kind).toBe('burr')
    const worth = burrWorth(
      fresh(),
      aimed.check.routes!,
      aimed.coverage,
      cells.kind === 'burr' ? (cells.cells ?? -1) : -1,
    )
    expect(drawn.texts).toContain(burrLine(worth.steps, worth.cells))
  })

  it('a standing burr plant says the same when it is selected, and nothing when it is not', () => {
    const world = armed(FIRST)
    const [x, y] = spot(world, 'hitchburr')
    step(world, [{ type: 'place', plant: 'hitchburr', x, y }])
    const id = world.plants.find((p) => p.x === x && p.y === y)!.id
    expect(frame(world, { selectedPlant: id }).texts.some((t) => t.startsWith('burrs last'))).toBe(true)
    const idle = frame(world, {})
    expect(idle.texts.some((t) => t.startsWith('burrs last'))).toBe(false)
    expect(idle.colours.has(PALETTE.burr)).toBe(false)
  })

  it('a selected burr plant says what it is worth while the trail is hidden, as in a fight, without the chevrons', () => {
    const world = armed(FIRST)
    const [x, y] = spot(world, 'hitchburr')
    step(world, [{ type: 'place', plant: 'hitchburr', x, y }])
    const id = world.plants.find((p) => p.x === x && p.y === y)!.id
    const drawn = frame(world, { selectedPlant: id, showTrail: false })
    expect(drawn.texts.some((t) => t.startsWith('burrs last'))).toBe(true)
    expect(drawn.colours.has(PALETTE.burr)).toBe(true)
    // The trail itself stays hidden: no chevrons, and the badge shows its number alone.
    expect(drawn.colours.has(PALETTE.sprout)).toBe(false)
    expect(drawn.texts.filter((t) => !t.startsWith('burrs last'))).toEqual(['1'])
    // And the frame after it is let go says nothing more.
    const trail = createTrail()
    const selected = view(world, { selectedPlant: id, showTrail: false })
    trail.draw(recorder().ctx, world, selected, plantCoverage(world, 'hitchburr', x, y, 1))
    trail.drawBadges(recorder().ctx, world, selected, 800, 600)
    const rec = recorder()
    const idle = view(world, { showTrail: false })
    trail.draw(rec.ctx, world, idle, [])
    trail.drawBadges(rec.ctx, world, idle, 800, 600)
    expect(rec.calls.some((c) => c.name === 'fillText' && String(c.args[0]).startsWith('burrs last'))).toBe(
      false,
    )
    expect(rec.colours.has(PALETTE.burr)).toBe(false)
  })

  interface Box {
    left: number
    right: number
    top: number
    bottom: number
  }

  /** Every rounded box drawn (draw.ts roundedRect: four arcTo, the first and third give the corners). */
  function boxes(calls: readonly { name: string; args: unknown[] }[]): Box[] {
    const arcs = calls.filter((c) => c.name === 'arcTo').map((c) => c.args as number[])
    const out: Box[] = []
    for (let i = 0; i + 3 < arcs.length; i += 4) {
      const [right, top, , bottom] = arcs[i]!
      out.push({ left: arcs[i + 2]![0]!, right: right!, top: top!, bottom: bottom! })
    }
    return out
  }
  const inside = (b: Box, x: number, y: number): boolean =>
    x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
  const apart = (a: Box, b: Box): boolean =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top

  /**
   * Aims a burr plant at each burrow of `world` in turn (the first spot whose line speaks for it) and
   * checks where the line's pill lands: clear of that burrow's cell and of its badge, inside the canvas.
   * Returns where the pill went against its badge, per burrow: 'away' from the burrow, 'beside', 'toward'.
   */
  function pillsOf(world: World, camera: Camera, width: number, height: number): string[] {
    const attack = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    const cells = attack.kind === 'burr' ? (attack.cells ?? -1) : -1
    const seen = new Set<number>()
    const sides: string[] = []
    for (let c = 0; c < world.cols * world.rows; c++) {
      const aimed = ghost(world, 'hitchburr', c % world.cols, Math.floor(c / world.cols))
      if (!aimed.check.ok || !aimed.check.routes) continue
      const best = burrWorth(fresh(), aimed.check.routes, aimed.coverage, cells).best
      if (best < 0 || seen.has(best)) continue
      seen.add(best)
      const rec = recorder()
      const trail = createTrail()
      const v = view(world, { ghost: aimed, camera })
      trail.draw(rec.ctx, world, v, [])
      trail.drawBadges(rec.ctx, world, v, width, height)
      const where = `${world.level.id} ${camera.transposed ? 'turned' : 'upright'} burrow ${best + 1}`
      const texts = rec.calls.filter((call) => call.name === 'fillText')
      const line = texts.find((call) => String(call.args[0]).startsWith('burrs'))
      const number = texts.find((call) => call.args[0] === String(best + 1))
      expect(line, where).toBeDefined()
      expect(number, where).toBeDefined()
      const drawn = boxes(rec.calls)
      const pill = drawn.find((b) => inside(b, line!.args[1] as number, line!.args[2] as number))
      const badge = drawn.find((b) => inside(b, number!.args[1] as number, number!.args[2] as number))
      expect(pill, where).toBeDefined()
      expect(badge, where).toBeDefined()
      const at = cellCentreToScreen(camera, world.entranceCells[best]!)
      const half = camera.cell / 2
      const burrow = { left: at.x - half, right: at.x + half, top: at.y - half, bottom: at.y + half }
      expect(apart(pill!, burrow), `${where}: over its burrow`).toBe(true)
      expect(apart(pill!, badge!), `${where}: over its badge`).toBe(true)
      expect(pill!.left >= 0 && pill!.right <= width && pill!.top >= 0 && pill!.bottom <= height, where).toBe(
        true,
      )
      const middle = (pill!.top + pill!.bottom) / 2
      const badgeMiddle = (badge!.top + badge!.bottom) / 2
      const out = badgeMiddle <= at.y ? -1 : 1
      sides.push(
        Math.abs(middle - badgeMiddle) < 1 ? 'beside' : (middle - badgeMiddle) * out > 0 ? 'away' : 'toward',
      )
    }
    expect(seen.size, world.level.id).toBeGreaterThan(0)
    return sides
  }

  it('puts the line away from its burrow, or beside its badge where the canvas has no room past it', () => {
    for (const level of [FIRST, TWIN, ROCKERY]) {
      for (const transpose of [false, true]) {
        const world = armed(level)
        const [width, height] = transpose ? [360, 640] : [800, 600]
        // The room the shell leaves round the bed (game/fit.ts): burrows and badges poke out into it.
        const camera = fitCamera(
          world.cols,
          world.rows,
          { x: 0, y: 0, width, height },
          { transpose, margin: 0.6 },
        )
        const sides = pillsOf(world, camera, width, height)
        // Never on the burrow's own side while the far side or the badge's row has room.
        expect(sides, `${level.id} ${transpose}`).not.toContain('toward')
        expect(sides.length).toBe(world.entranceCells.length)
      }
    }
  })

  it('keeps the line off its burrow and off its badge where the canvas leaves no room above or below', () => {
    // The bed pressed into the canvas's corner with no margin, upright and turned: every badge sits
    // clamped at the very edge.
    for (const level of [FIRST, TWIN, ROCKERY]) {
      for (const transposed of [false, true]) {
        const world = armed(level)
        const camera = { cell: 40, originX: 0, originY: 0, cols: world.cols, rows: world.rows, transposed }
        const [w, h] = transposed ? [world.rows * 40, world.cols * 40] : [world.cols * 40, world.rows * 40]
        pillsOf(world, camera, w, h)
      }
    }
  })

  /** A desktop (1280 x 800), or a phone held upright (360 x 640) with the board turned, less the HUD's room. */
  interface Screen {
    camera: Camera
    width: number
    height: number
    /** The bed's left and right edges on the screen. */
    bed: { left: number; right: number }
  }

  function screenFor(world: World, transpose: boolean): Screen {
    const [width, height] = transpose ? [360, 640] : [1280, 800]
    const camera = fitCamera(
      world.cols,
      world.rows,
      { x: 0, y: 56, width, height: height - 56 - 220 },
      { transpose, margin: 0.6 },
    )
    const a = cellCentreToScreen(camera, 0)
    const b = cellCentreToScreen(camera, world.cols * world.rows - 1)
    const bed = { left: Math.min(a.x, b.x) - camera.cell / 2, right: Math.max(a.x, b.x) + camera.cell / 2 }
    return { camera, width, height, bed }
  }

  /**
   * Half the side of the box round the plant that the pill keeps out of. An aimed plant's bracket lies
   * within 0.5 cells of its centre, so 0.6 cells holds it. A selected plant's ring (ghost.ts, drawOver)
   * has a radius of 0.56 cells and ink max(4 px, 0.11 cells) wide, so the box reaches its outer edge.
   */
  function markOf(camera: Camera, mark: 'bracket' | 'ring'): number {
    return mark === 'bracket' ? 0.6 * camera.cell : 0.56 * camera.cell + Math.max(4, 0.11 * camera.cell) / 2
  }

  /**
   * Draws a frame of `world` as `over` says, with `coverage` for a selected plant, and checks where the
   * burr line's pill lands: clear of the box round the plant on `cell` that holds its `mark` (markOf),
   * within the bed's width, and on the canvas.
   */
  function judgePill(
    world: World,
    screen: Screen,
    over: Partial<ViewState>,
    coverage: readonly number[],
    cell: number,
    mark: 'bracket' | 'ring',
    where: string,
  ): void {
    const { camera, width, height, bed } = screen
    const rec = recorder()
    const trail = createTrail()
    const v = view(world, { ...over, camera })
    trail.draw(rec.ctx, world, v, coverage)
    trail.drawBadges(rec.ctx, world, v, width, height)
    const line = rec.calls.find(
      (call) => call.name === 'fillText' && String(call.args[0]).startsWith('burrs'),
    )
    expect(line, `${where}: no line`).toBeDefined()
    const pill = boxes(rec.calls).find((box) => inside(box, line!.args[1] as number, line!.args[2] as number))
    expect(pill, where).toBeDefined()
    const at = cellCentreToScreen(camera, cell)
    const r = markOf(camera, mark)
    const box = { left: at.x - r, right: at.x + r, top: at.y - r, bottom: at.y + r }
    expect(apart(pill!, box), `${where}: over the plant`).toBe(true)
    // Within the bed's width, on the desktop and on the phone alike.
    expect(pill!.left >= bed.left - 1 && pill!.right <= bed.right + 1, `${where}: off the bed`).toBe(true)
    expect(pill!.left >= 0 && pill!.right <= width, `${where}: off the canvas`).toBe(true)
  }

  it('keeps the line within the bed and clear of the aimed plant and its bracket, wherever it is aimed', () => {
    // Found in review: by a burrow on the bed's edge, the pill ran off the bed onto the grass, and the
    // bracket of a Hitchburr aimed by the burrow cut through its last word.
    const attack = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    const cells = attack.kind === 'burr' ? (attack.cells ?? -1) : -1
    let judged = 0
    for (const level of [FIRST, TWIN, ROCKERY]) {
      for (const transpose of [false, true]) {
        const world = armed(level)
        const screen = screenFor(world, transpose)
        for (let c = 0; c < world.cols * world.rows; c++) {
          const [x, y] = [c % world.cols, Math.floor(c / world.cols)]
          const aimed = ghost(world, 'hitchburr', x, y)
          if (!aimed.check.ok || !aimed.check.routes) continue
          if (burrWorth(fresh(), aimed.check.routes, aimed.coverage, cells).best < 0) continue
          const where = `${level.id} ${transpose ? 'turned' : 'upright'} aimed at ${x}, ${y}`
          judgePill(world, screen, { ghost: aimed }, [], c, 'bracket', where)
          judged++
        }
      }
    }
    expect(judged).toBeGreaterThan(10)
  })

  it('keeps the line within the bed and clear of the selected plant and its ring, wherever it stands', () => {
    // The same repair for a standing Hitchburr that is selected: its ring is round its own cell.
    const attack = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    const cells = attack.kind === 'burr' ? (attack.cells ?? -1) : -1
    let judged = 0
    for (const level of [FIRST, TWIN, ROCKERY]) {
      for (const transpose of [false, true]) {
        const screen = screenFor(armed(level), transpose)
        for (let c = 0; c < level.cols * level.rows; c++) {
          const [x, y] = [c % level.cols, Math.floor(c / level.cols)]
          const world = armed(level)
          if (!checkPlace(world, 'hitchburr', x, y).ok) continue
          step(world, [{ type: 'place', plant: 'hitchburr', x, y }])
          const plant = world.plants.find((p) => p.x === x && p.y === y)!
          const coverage = plantCoverage(world, 'hitchburr', x, y, plant.tier)
          if (burrWorth(fresh(), world.routes, coverage, cells).best < 0) continue
          const where = `${level.id} ${transpose ? 'turned' : 'upright'} selected at ${x}, ${y}`
          judgePill(world, screen, { selectedPlant: plant.id }, coverage, c, 'ring', where)
          judged++
        }
      }
    }
    expect(judged).toBeGreaterThan(10)
  })

  it('any other plant aimed adds no line and no specks', () => {
    const world = armed(FIRST)
    const others = ALL.filter(
      (p) => !TEST_DEFS.plants[p].wall && TEST_DEFS.plants[p].tiers[0]?.attack?.kind !== 'burr',
    )
    expect(others.length).toBeGreaterThan(0)
    for (const plant of others) {
      const [x, y] = spot(world, plant)
      const drawn = frame(world, { ghost: ghost(world, plant, x, y) })
      expect(drawn.colours.has(PALETTE.burr), plant).toBe(false)
      expect(
        drawn.texts.some((t) => t.startsWith('burrs last')),
        plant,
      ).toBe(false)
    }
  })

  it('judges an aimed burr plant on the routes it would leave, not on the trail of now', () => {
    const world = armed(FIRST)
    const attack = TEST_DEFS.plants.hitchburr.tiers[0]!.attack
    const cells = attack.kind === 'burr' ? (attack.cells ?? -1) : -1
    let judged = false
    for (let c = 0; c < world.cols * world.rows && !judged; c++) {
      const [x, y] = [c % world.cols, Math.floor(c / world.cols)]
      const aimed = ghost(world, 'hitchburr', x, y)
      if (!aimed.check.ok || !aimed.check.routes) continue
      const after = burrWorth(fresh(), aimed.check.routes, aimed.coverage, cells)
      const now = burrWorth(fresh(), world.routes, aimed.coverage, cells)
      if (after.best < 0 || burrLine(after.steps, cells) === burrLine(now.steps, cells)) continue
      const texts = frame(world, { ghost: aimed }).texts
      expect(texts).toContain(burrLine(after.steps, cells))
      expect(texts).not.toContain(burrLine(now.steps, cells))
      judged = true
    }
    expect(judged).toBe(true)
  })
})
