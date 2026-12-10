import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { checkPlace, createWorld as createWorldWith, plantCoverage, step } from '../sim/index.ts'
import type { LevelDef, PlantId, World } from '../sim/types.ts'
import { fitCamera } from './camera.ts'
import { recorder } from './recording.ts'
import {
  TRAIL_BUSY_ALPHA,
  TRAIL_STYLES,
  badgeCounts,
  createTrail,
  markShared,
  previewRoutes,
} from './trail.ts'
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
