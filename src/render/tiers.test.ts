import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import {
  checkBonus,
  checkPlace,
  coverageOf,
  createWorld as createWorldWith,
  plantAtCell,
  plantCoverage,
  step,
} from '../sim/index.ts'
import type { BonusId, Command, LevelDef, Plant, PlantId, World } from '../sim/types.ts'
import { drawStar, pipRadius, pipY, tierPips } from './art/index.ts'
import { popScale } from './art/shared.ts'
import { paintBackground, terrainCells } from './background.ts'
import type { Camera } from './camera.ts'
import { cellCentreToScreen, fitCamera, gridToScreen } from './camera.ts'
import { createEntities } from './entities.ts'
import { addedCells, createGhostLayer, dareBadge, drawUpgradePreview } from './ghost.ts'
import { PALETTE } from './palette.ts'
import { fakeCanvas, recorder } from './recording.ts'
import type { Call, Recording } from './recording.ts'
import { createRenderer } from './renderer.ts'
import type { Ghost, ViewState } from './types.ts'

// The frozen fixture beds and definitions (src/sim/fixtures.ts): three tiers for each attacker, a
// Lancegrass whose third tier reaches two cells further, and no tier cap on any of the three levels.
const [FIRST, TWIN] = TEST_LEVELS as [LevelDef, LevelDef]
const area = { x: 0, y: 0, width: 800, height: 600 }
/** Twin Burrows with dew for anything. */
const rich = (): World => createWorldWith({ ...TWIN, startDew: 5000 }, 1, TEST_DEFS)

function view(world: World, over: Partial<ViewState> = {}): ViewState {
  return {
    camera: fitCamera(world.cols, world.rows, area),
    time: 1,
    paused: false,
    reducedMotion: true,
    ghost: null,
    touch: false,
    pointer: null,
    selectedPlant: -1,
    upgradePreview: null,
    markedInsect: -1,
    hintCells: [],
    showTrail: false,
    dewAnchor: null,
    ...over,
  }
}

/** Plants `kind` on (x, y) and raises it to `tier` with the real commands. */
function grown(world: World, kind: PlantId, x: number, y: number, tier: number): Plant {
  step(world, [{ type: 'place', plant: kind, x, y }])
  for (let t = 1; t < tier; t++) step(world, [{ type: 'upgrade', x, y }])
  const plant = plantAtCell(world, x, y)
  expect(plant?.tier).toBe(tier)
  return plant!
}

const num = (call: Call, i: number): number => call.args[i] as number
const text = (calls: readonly Call[]): string => JSON.stringify(calls).slice(1, -1)
const walkable = (world: World, cells: readonly number[]): number[] =>
  cells.filter((c) => world.walkable[c] === 1)

/** The pips drawn in a recording of the plants: discs of a pip's size on a pip's line. */
function pipDiscs(calls: readonly Call[], cam: Camera, scale = 1): Call[] {
  const px = 1 / cam.cell
  return calls.filter(
    (c) => c.name === 'arc' && num(c, 1) === pipY(px) && Math.abs(num(c, 2) - pipRadius(px) * scale) < 1e-12,
  )
}

/** Where in `calls` the context was moved onto the centre of the plant's cell. */
function entries(calls: readonly Call[], cam: Camera, plant: Plant): number[] {
  const p = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
  const at: number[] = []
  calls.forEach((c, i) => {
    if (c.name === 'translate' && c.args[0] === p.x && c.args[1] === p.y) at.push(i)
  })
  return at
}

describe('tier pips on the field', () => {
  function drawn(world: World, cam: Camera, still = false): Recording {
    const fake = fakeCanvas()
    const entities = createEntities(() => null)
    entities.drawPlants(fake.rec.ctx, world, cam, 0, 1, still)
    expect(fake.rec.problems).toEqual([])
    expect(fake.rec.depth).toBe(0)
    return fake.rec
  }

  it('count the tier of every plant: none, one, two', () => {
    const world = rich()
    grown(world, 'lancegrass', 3, 3, 1)
    grown(world, 'lancegrass', 5, 1, 2)
    grown(world, 'coilvine', 7, 7, 3)
    for (let i = 0; i < 30; i++) step(world)
    for (const transpose of [false, true]) {
      const cam = fitCamera(world.cols, world.rows, area, { transpose })
      expect(pipDiscs(drawn(world, cam).calls, cam)).toHaveLength(tierPips(2) + tierPips(3))
    }
  })

  it('draws no pips at all on a field of first tiers', () => {
    const world = rich()
    const a = grown(world, 'lancegrass', 3, 3, 1)
    grown(world, 'coilvine', 7, 7, 1)
    for (let i = 0; i < 30; i++) step(world)
    const cam = fitCamera(world.cols, world.rows, area)
    const rec = drawn(world, cam)
    expect(pipDiscs(rec.calls, cam)).toEqual([])
    // One visit to each cell: the sprite, and no second pass.
    expect(entries(rec.calls, cam, a)).toHaveLength(1)
  })

  it('are drawn after every sprite, so a neighbour never covers the count', () => {
    const world = rich()
    // The raised plant is first in the list; the plain one after it is drawn later.
    const raised = grown(world, 'lancegrass', 3, 3, 3)
    const plain = grown(world, 'coilvine', 3, 4, 1)
    for (let i = 0; i < 30; i++) step(world)
    const cam = fitCamera(world.cols, world.rows, area)
    const calls = drawn(world, cam).calls
    const [sprite, pips] = entries(calls, cam, raised)
    const [neighbour] = entries(calls, cam, plain)
    expect(sprite).toBeLessThan(neighbour!)
    expect(pips).toBeGreaterThan(neighbour!)
    expect(pipDiscs(calls.slice(pips), cam)).toHaveLength(2)
    expect(pipDiscs(calls.slice(0, pips), cam)).toHaveLength(0)
  })

  /** A world and one set of entities that hears its events, tick by tick, as the game loop hands them. */
  function played(world: World): {
    act: (commands?: Command[]) => void
    draw: (still?: boolean) => Recording
    cam: Camera
  } {
    const entities = createEntities(() => null)
    const cam = fitCamera(world.cols, world.rows, area)
    return {
      cam,
      act(commands = []) {
        step(world, commands)
        entities.onEvents(world.events)
        world.events.length = 0
      },
      draw(still = false) {
        const fake = fakeCanvas()
        entities.drawPlants(fake.rec.ctx, world, cam, 0, 1, still)
        expect(fake.rec.problems).toEqual([])
        return fake.rec
      },
    }
  }

  it('pop the newest pip in with the upgrade, and hold it still with reduced motion', () => {
    const world = rich()
    const { act, draw, cam } = played(world)
    act([{ type: 'place', plant: 'lancegrass', x: 3, y: 3 }])
    for (let i = 0; i < 30; i++) act()
    act([{ type: 'upgrade', x: 3, y: 3 }])
    const plant = plantAtCell(world, 3, 3)!
    expect(plant.tier).toBe(2)
    // The sim moved its bornTick: the same pop a placement gets.
    expect(world.tick - plant.bornTick).toBeLessThanOrEqual(1)
    const pop = popScale((world.tick - plant.bornTick) / (0.18 * 60))
    expect(pop).toBeLessThan(1)
    expect(pipDiscs(draw().calls, cam, pop)).toHaveLength(1)
    expect(pipDiscs(draw().calls, cam)).toHaveLength(0)
    expect(pipDiscs(draw(true).calls, cam)).toHaveLength(1)
    for (let i = 0; i < 30; i++) act()
    expect(pipDiscs(draw().calls, cam)).toHaveLength(1)
  })

  it('hold the pip a plant keeps when an Undo takes its newest tier back: only an upgrade pops one in', () => {
    // A Lancegrass at tier 2 through a call, raised to 3 in the next calm, then undone back to 2. The
    // sim moves its bornTick on the undo (the sprite pops back into its old shape), but the pip it
    // keeps never left and must not pop in as if new.
    const world = rich()
    const { act, draw, cam } = played(world)
    act([{ type: 'place', plant: 'lancegrass', x: 3, y: 3 }])
    act([{ type: 'upgrade', x: 3, y: 3 }])
    act([{ type: 'call' }])
    for (let i = 0; i < 60 * 600 && world.phase !== 'calm'; i++) act()
    expect(world.phase).toBe('calm')
    act([{ type: 'upgrade', x: 3, y: 3 }])
    for (let i = 0; i < 30; i++) act()
    expect(pipDiscs(draw().calls, cam)).toHaveLength(2)
    act([{ type: 'sell', x: 3, y: 3 }])
    const plant = plantAtCell(world, 3, 3)!
    expect(plant.tier).toBe(2)
    expect(world.tick - plant.bornTick).toBeLessThanOrEqual(1)
    for (let frame = 0; frame < 12; frame++) {
      expect(pipDiscs(draw().calls, cam), `frame ${frame} after the undo`).toHaveLength(1)
      act()
    }
    // And the next upgrade pops its pip in again.
    act([{ type: 'upgrade', x: 3, y: 3 }])
    expect(pipDiscs(draw().calls, cam)).toHaveLength(1)
  })

  it('keep their size while the plant under them roots or pops: they are outside its scale', () => {
    const world = rich()
    const plant = grown(world, 'lancegrass', 3, 3, 3)
    for (let i = 0; i < 30; i++) step(world)
    const cam = fitCamera(world.cols, world.rows, area)
    const settled = text(pipDiscs(drawn(world, cam).calls, cam))
    // Rooting shrinks the sprite; the count stays readable.
    plant.rooting = 30
    plant.rootingTotal = 60
    expect(text(pipDiscs(drawn(world, cam).calls, cam))).toBe(settled)
  })

  it('leaves the ready-made wall strip to tier 1: any other tier is drawn live', () => {
    const world = rich()
    grown(world, 'bramblet', 3, 1, 1)
    const wall = grown(world, 'bramblet', 3, 2, 1)
    for (let i = 0; i < 30; i++) step(world)
    const cam = fitCamera(world.cols, world.rows, area)
    const strip = (): Recording => {
      const fake = fakeCanvas()
      const entities = createEntities(() => fake.canvas.ownerDocument.createElement('canvas'))
      entities.drawPlants(fake.rec.ctx, world, cam, 0, 2)
      expect(fake.rec.problems).toEqual([])
      return fake.rec
    }
    expect(strip().count('drawImage')).toBe(2)
    // No data gives the wall a second tier today; the renderer must not assume so.
    wall.tier = 2
    const rec = strip()
    expect(rec.count('drawImage')).toBe(1)
    expect(pipDiscs(rec.calls, cam)).toHaveLength(1)
  })
})

describe('the selected plant shows the cells of its own tier', () => {
  /** Walkable cells tinted as coverage: the rounded cells of the bright teal fill. */
  function tintedCells(calls: readonly Call[]): number {
    let cells = 0
    for (let i = 0; i < calls.length; i++) {
      if (calls[i]!.name !== 'set fillStyle' || calls[i]!.args[0] !== PALETTE.tealLight) continue
      for (let k = i - 1; k >= 0 && calls[k]!.name !== 'beginPath'; k--)
        if (calls[k]!.name === 'moveTo') cells++
    }
    return cells
  }

  function looking(world: World, plant: Plant): () => number {
    const fake = fakeCanvas()
    const renderer = createRenderer(fake.canvas)
    renderer.resize(area.width, area.height, 1)
    renderer.reset(world)
    return () => {
      fake.rec.clear()
      renderer.draw(world, view(world, { selectedPlant: plant.id }), 0)
      expect(fake.rec.problems).toEqual([])
      return tintedCells(fake.rec.calls)
    }
  }

  it('after an upgrade that lengthens its reach, on the next frame', () => {
    const world = rich()
    const plant = grown(world, 'lancegrass', 3, 3, 2)
    const tinted = looking(world, plant)
    const second = walkable(world, plantCoverage(world, 'lancegrass', 3, 3, 2)).length
    const third = walkable(world, plantCoverage(world, 'lancegrass', 3, 3, 3)).length
    expect(third).toBeGreaterThan(second)
    expect(tinted()).toBe(second)
    step(world, [{ type: 'upgrade', x: 3, y: 3 }])
    expect(plant.tier).toBe(3)
    expect(tinted()).toBe(third)
    expect(tinted()).toBe(walkable(world, coverageOf(world, plant)).length)
  })

  it('is cached by tier and kind as well as by the grid: either may change with no cell changing', () => {
    const world = rich()
    const plant = grown(world, 'lancegrass', 3, 3, 1)
    const tinted = looking(world, plant)
    const grid = world.gridVersion
    const first = tinted()
    expect(first).toBe(walkable(world, plantCoverage(world, 'lancegrass', 3, 3, 1)).length)
    plant.tier = 3
    const third = tinted()
    expect(third).toBe(walkable(world, plantCoverage(world, 'lancegrass', 3, 3, 3)).length)
    expect(third).not.toBe(first)
    plant.kind = 'coilvine'
    const ring = tinted()
    expect(ring).toBe(walkable(world, plantCoverage(world, 'coilvine', 3, 3, 3)).length)
    expect(ring).not.toBe(third)
    expect(world.gridVersion).toBe(grid)
  })
})

describe('the upgrade preview', () => {
  /** A tier-2 Lancegrass, what it covers, and what tier 3 would cover. */
  function setUp(): { world: World; cam: Camera; now: number[]; next: number[]; added: number[] } {
    const world = rich()
    const plant = grown(world, 'lancegrass', 3, 3, 2)
    const now = coverageOf(world, plant)
    const next = plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier + 1)
    const added = next.filter((c) => !now.includes(c))
    expect(added.length).toBeGreaterThan(0)
    return { world, cam: fitCamera(world.cols, world.rows, area), now, next, added }
  }

  /** The plus marks: each starts its level arm left of a cell's centre. */
  function plusCells(calls: readonly Call[], cam: Camera, cells: readonly number[]): number[] {
    return cells.filter((c) => {
      const p = cellCentreToScreen(cam, c)
      return calls.some(
        (k, i) =>
          k.name === 'moveTo' &&
          k.args[1] === p.y &&
          num(k, 0) < p.x &&
          calls[i + 1]?.name === 'lineTo' &&
          calls[i + 1]!.args[1] === p.y &&
          num(k, 0) + num(calls[i + 1]!, 0) === 2 * p.x,
      )
    })
  }

  it('is the cells the next tier adds: the ones the plant covers today are left out', () => {
    const { now, next, added } = setUp()
    const out: number[] = [99]
    expect(addedCells(out, now, next)).toBe(out)
    expect(out).toEqual(added)
    // Most upgrades add no cell: a heavier blow covers the same ones.
    expect(addedCells(out, now, now)).toEqual([])
    expect(addedCells(out, now, [])).toEqual([])
    expect(addedCells(out, [], [4, 4, 7])).toEqual([4, 7])
  })

  it('outlines them in dashes and fills nothing, so it is not told from coverage by colour', () => {
    const { world, cam, added } = setUp()
    const rec = recorder()
    drawUpgradePreview(rec.ctx, cam, world, added)
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect(rec.count('fill') + rec.count('fillRect')).toBe(0)
    expect(rec.count('stroke')).toBeGreaterThan(0)
    // Every outline is stroked with a dash pattern set; only the plus marks are solid.
    const firstStroke = rec.calls.findIndex((c) => c.name === 'stroke')
    const dash = rec.calls.slice(0, firstStroke).find((c) => c.name === 'setLineDash')!
    expect((dash.args[0] as number[]).length).toBe(2)
    expect(rec.colours.has(PALETTE.danger)).toBe(false)
    // It leaves the context as it found it.
    expect(rec.calls.filter((c) => c.name === 'setLineDash').pop()!.args[0]).toEqual([])
    expect(rec.ctx.globalAlpha).toBe(1)
  })

  it('marks each added cell an insect can stand on with a plus, and no other cell', () => {
    const { world, cam, now, added } = setUp()
    const rec = recorder()
    drawUpgradePreview(rec.ctx, cam, world, added)
    expect(plusCells(rec.calls, cam, added)).toEqual(walkable(world, added))
    expect(plusCells(rec.calls, cam, now)).toEqual([])
    // The plus keeps the floor of a mark on the smallest board.
    const small = { ...cam, cell: 16 }
    const tiny = recorder()
    drawUpgradePreview(tiny.ctx, small, world, added)
    const p = cellCentreToScreen(small, walkable(world, added)[0]!)
    const arm = tiny.calls.find((c) => c.name === 'moveTo' && c.args[1] === p.y && num(c, 0) < p.x)!
    expect(2 * (p.x - num(arm, 0))).toBeGreaterThanOrEqual(5)
  })

  it('outlines a cell nothing can walk on only faintly and without a plus', () => {
    const { world, cam } = setUp()
    const rock = world.walkable.findIndex((w) => w !== 1)
    const rec = recorder()
    drawUpgradePreview(rec.ctx, cam, world, [rock])
    expect(rec.count('stroke')).toBe(1)
    expect(plusCells(rec.calls, cam, [rock])).toEqual([])
    // Faint: one thin teal line and no ink edge, where a cell an insect can stand on gets both.
    expect([...rec.colours]).toEqual([PALETTE.teal])
    const bold = recorder()
    drawUpgradePreview(bold.ctx, cam, world, [world.walkable.findIndex((w) => w === 1)])
    expect(bold.colours.has(PALETTE.ink)).toBe(true)
    expect(bold.colours.has(PALETTE.tealLight)).toBe(true)
  })

  it('draws nothing when the next tier adds no cell', () => {
    const { world, cam } = setUp()
    const rec = recorder()
    drawUpgradePreview(rec.ctx, cam, world, [])
    expect(rec.calls).toEqual([])
  })

  it('is laid under the plants, after the coverage, from ViewState.upgradePreview', () => {
    const { world, cam, now, next, added } = setUp()
    const layer = createGhostLayer(() => null)
    const under = (upgradePreview: number[] | null): Call[] => {
      const rec = recorder()
      layer.drawUnder(rec.ctx, world, view(world, { camera: cam, upgradePreview }), now)
      expect(rec.problems).toEqual([])
      return rec.calls
    }
    const alone = recorder()
    drawUpgradePreview(alone.ctx, cam, world, added)
    // The whole of the next tier is handed over; only what is new is outlined.
    expect(text(under(next))).toBe(`${text(under(null))},${text(alone.calls)}`)
    expect(text(under(now))).toBe(text(under(null)))
  })

  it('reaches the canvas through the renderer when a plant is selected', () => {
    const world = rich()
    const plant = grown(world, 'lancegrass', 3, 3, 2)
    const next = plantCoverage(world, plant.kind, plant.x, plant.y, 3)
    const added = next.filter((c) => !coverageOf(world, plant).includes(c))
    const frame = (upgradePreview: number[] | null): Call[] => {
      const fake = fakeCanvas()
      const renderer = createRenderer(fake.canvas)
      renderer.resize(area.width, area.height, 1)
      renderer.reset(world)
      renderer.draw(world, view(world, { selectedPlant: plant.id, upgradePreview }), 0)
      expect(fake.rec.problems).toEqual([])
      expect(fake.rec.depth).toBe(0)
      return fake.rec.calls
    }
    const cam = view(world).camera
    expect(plusCells(frame(next), cam, added)).toEqual(walkable(world, added))
    expect(plusCells(frame(null), cam, added)).toEqual([])
  })
})

describe('a ghost that would break the Dare wears the cracked star', () => {
  const world = rich()
  const cam = fitCamera(world.cols, world.rows, area)

  function plantGhost(x: number, y: number, breaksDare: boolean): Extract<Ghost, { kind: 'plant' }> {
    return {
      kind: 'plant',
      plant: 'lancegrass',
      x,
      y,
      check: checkPlace(world, 'lancegrass', x, y),
      coverage: plantCoverage(world, 'lancegrass', x, y, 1),
      grow: false,
      growOk: false,
      breaksDare,
      blinds: [],
    }
  }

  function bonusGhost(bonus: BonusId, breaksDare: boolean, ok = true): Ghost {
    const check = checkBonus(world, bonus, 4, 2)
    // The verdict is the sim's to give; here only what the ghost draws for either is under test.
    return { kind: 'bonus', bonus, x: 4, y: 2, check: { ...check, ok }, breaksDare }
  }

  function over(ghost: Ghost, more: Partial<ViewState> = {}): Call[] {
    const rec = recorder()
    createGhostLayer(() => null).drawOver(
      rec.ctx,
      world,
      view(world, { camera: cam, ghost, ...more }),
      800,
      600,
      1,
    )
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    return rec.calls
  }

  /** The calls `withStar` has and `plain` lacks, as one run, and the verdict disc drawn just before. */
  function extra(plain: Call[], withStar: Call[]): { star: Call[]; verdict: Call } {
    let at = 0
    while (at < plain.length && JSON.stringify(plain[at]) === JSON.stringify(withStar[at])) at++
    const star = withStar.slice(at, at + withStar.length - plain.length)
    expect(text([...withStar.slice(0, at), ...withStar.slice(at + star.length)])).toBe(text(plain))
    const verdict = withStar
      .slice(0, at)
      .filter((c) => c.name === 'arc')
      .pop()!
    return { star, verdict }
  }

  /** `star` is exactly the badge, and it stands clear of the verdict so both are read. */
  function expectBadge(star: Call[], verdict: Call): void {
    const disc = star.find((c) => c.name === 'arc')!
    const [x, y, r] = [num(disc, 0), num(disc, 1), num(disc, 2)]
    const badge = recorder()
    dareBadge(badge.ctx, x, y, r)
    expect(text(star)).toBe(text(badge.calls))
    const apart = Math.hypot(x - num(verdict, 0), y - num(verdict, 1))
    expect(apart).toBeGreaterThanOrEqual(r + num(verdict, 2))
    // Large enough to read: the star's own cell is never under 12 CSS px.
    expect(2 * r).toBeGreaterThanOrEqual(18)
    expect(x - r).toBeGreaterThanOrEqual(0)
    expect(y - r).toBeGreaterThanOrEqual(0)
  }

  it('the badge is the HUD star in its cracked state on a paper disc: a shape, not a colour', () => {
    const badge = recorder()
    dareBadge(badge.ctx, 100, 80, 12)
    expect(badge.problems).toEqual([])
    expect(badge.depth).toBe(0)
    const k = num(
      badge.calls.find((c) => c.name === 'scale')!,
      0,
    )
    const star = recorder()
    drawStar(star.ctx, 1 / k, 'cracked')
    expect(text(badge.calls)).toContain(text(star.calls))
    // The star keeps clear of the disc's edge.
    expect(k).toBeLessThan(2 * 12)
    expect(badge.colours.has(PALETTE.danger)).toBe(false)
  })

  it('on a plant ghost that would go through, beside its tick', () => {
    expect(plantGhost(3, 3, true).check.ok).toBe(true)
    const { star, verdict } = extra(over(plantGhost(3, 3, false)), over(plantGhost(3, 3, true)))
    expectBadge(star, verdict)
    // In the ghost's own cell, the corner the verdict leaves free.
    const p = gridToScreen(cam, 3, 3)
    const disc = star.find((c) => c.name === 'arc')!
    expect(num(disc, 0)).toBeGreaterThan(p.x)
    expect(num(disc, 0)).toBeLessThan(p.x + cam.cell / 2)
    expect(num(disc, 0)).toBeLessThan(num(verdict, 0))
  })

  it('on a wall about to grow', () => {
    const grow = (breaksDare: boolean): Ghost => ({
      ...plantGhost(3, 3, breaksDare),
      grow: true,
      growOk: true,
    })
    const { star, verdict } = extra(over(grow(false)), over(grow(true)))
    expectBadge(star, verdict)
  })

  it('on a spray and on a fire, at the drop point', () => {
    for (const bonus of ['spray', 'fire'] as const) {
      const { star, verdict } = extra(over(bonusGhost(bonus, false)), over(bonusGhost(bonus, true)))
      expectBadge(star, verdict)
    }
  })

  it('on a small cell hangs out over the corner, so the ghost under it stays readable', () => {
    // At 24 px the star's floor makes it larger than its share of the cell: drawn in the corner as on a
    // large cell, it and the verdict covered the top half of a ghost Lancegrass between them.
    const corner = (cell: number, origin: number): Camera => ({
      cell,
      originX: origin,
      originY: origin,
      cols: world.cols,
      rows: world.rows,
      transposed: false,
    })
    // The first cell of the top row a Lancegrass may take: on the edge of the field, and of the canvas.
    const edge = Array.from({ length: world.cols }, (_, x) => x).find(
      (x) => checkPlace(world, 'lancegrass', x, 0).ok,
    )!
    expect(edge).toBeDefined()
    // The shell leaves 0.6 of a cell round the bed (game/fit.ts, CAMERA_MARGIN); on the top row the
    // star hangs into that room.
    const cases: {
      ghost: (dare: boolean) => Ghost
      x: number
      y: number
      origin: (cell: number) => number
    }[] = [
      { ghost: (dare) => plantGhost(3, 3, dare), x: 3, y: 3, origin: () => 40 },
      { ghost: (dare) => plantGhost(edge, 0, dare), x: edge, y: 0, origin: (cell) => 0.6 * cell },
      { ghost: (dare) => bonusGhost('fire', dare), x: 4, y: 2, origin: () => 40 },
    ]
    for (const cell of [21, 24, 30, 48]) {
      for (const { ghost, x, y, origin } of cases) {
        const cam = corner(cell, origin(cell))
        const what = `${ghost(true).kind} on (${x}, ${y}) at ${cell} px`
        const { star, verdict } = extra(
          over(ghost(false), { camera: cam }),
          over(ghost(true), { camera: cam }),
        )
        expectBadge(star, verdict)
        const disc = star.find((c) => c.name === 'arc')!
        const [sx, sy, r] = [num(disc, 0), num(disc, 1), num(disc, 2)]
        const p = gridToScreen(cam, x, y)
        // It reaches no further into the cell than its natural size would: a fifth of the cell wide,
        // a seventh in from the corner.
        expect(sx + r - p.x, what).toBeLessThanOrEqual(0.35 * cell + 1e-9)
        expect(sy + r - p.y, what).toBeLessThanOrEqual(0.35 * cell + 1e-9)
        // The middle of the ghost's cell is under neither disc.
        const mid = gridToScreen(cam, x + 0.5, y + 0.5)
        expect(Math.hypot(mid.x - sx, mid.y - sy), what).toBeGreaterThan(r)
        expect(Math.hypot(mid.x - num(verdict, 0), mid.y - num(verdict, 1)), what).toBeGreaterThan(
          num(verdict, 2),
        )
      }
      // With no room round the bed at all, the star is kept on the canvas.
      const tight = corner(cell, 0)
      const disc = over(plantGhost(edge, 0, true), { camera: tight })
        .filter((c) => c.name === 'arc')
        .find((c) =>
          over(plantGhost(edge, 0, false), { camera: tight }).every((d) => text([d]) !== text([c])),
        )!
      expect(num(disc, 0) - num(disc, 2)).toBeGreaterThanOrEqual(0)
      expect(num(disc, 1) - num(disc, 2)).toBeGreaterThanOrEqual(0)
    }
  })

  it('in the touch bubble too, where the finger hides the cell', () => {
    const touch = { touch: true, pointer: { x: 300, y: 300 } }
    const plain = over(plantGhost(3, 3, false), touch)
    const starred = over(plantGhost(3, 3, true), touch)
    const badge = recorder()
    dareBadge(badge.ctx, 0, 0, 10)
    expect(starred.length - plain.length).toBe(2 * badge.calls.length)
    const bonus =
      over(bonusGhost('spray', true), touch).length - over(bonusGhost('spray', false), touch).length
    expect(bonus).toBe(2 * badge.calls.length)
  })

  it('never on a ghost the sim refuses: that one already wears its cross', () => {
    // A rock: refused as terrain.
    expect(checkPlace(world, 'lancegrass', 10, 0).ok).toBe(false)
    expect(text(over(plantGhost(10, 0, true)))).toBe(text(over(plantGhost(10, 0, false))))
    for (const bonus of ['spray', 'fire'] as const) {
      expect(text(over(bonusGhost(bonus, true, false)))).toBe(text(over(bonusGhost(bonus, false, false))))
    }
    const touch = { touch: true, pointer: { x: 300, y: 300 } }
    expect(text(over(plantGhost(10, 0, true), touch))).toBe(text(over(plantGhost(10, 0, false), touch)))
  })
})

describe('paving', () => {
  /** First Furrow with flagstones laid over soil: across the trail's row and in a far corner. */
  const FLAGS = [
    [2, 4],
    [3, 4],
    [7, 8],
  ] as const
  const paved: LevelDef = {
    ...FIRST,
    terrain: FIRST.terrain.map((row, y) =>
      [...row].map((ch, x) => (FLAGS.some(([fx, fy]) => fx === x && fy === y) ? '=' : ch)).join(''),
    ),
  }
  const flagCells = FLAGS.map(([x, y]) => y * FIRST.cols + x)
  const PAVING = [PALETTE.paving, PALETTE.pavingLight, PALETTE.pavingDark]

  it('is found from the level map: its cells, and none of the soil a burrow or the apple stands on', () => {
    const world = createWorldWith(paved, 1, TEST_DEFS)
    const plain = createWorldWith(FIRST, 1, TEST_DEFS)
    expect(terrainCells(world).paving).toEqual([...flagCells].sort((a, b) => a - b))
    // A burrow's and the apple's cell cannot be built on either, yet they are soil.
    expect(terrainCells(plain).paving).toEqual([])
    // Paving is ground: it is no rock and no water, and the rocks stay where they were.
    expect(terrainCells(world).rocks).toEqual(terrainCells(plain).rocks)
    expect(terrainCells(world).water).toEqual(terrainCells(plain).water)
  })

  it('is painted as flagstones in its own shades, one cell each, and only where it lies', () => {
    for (const transpose of [false, true]) {
      const world = createWorldWith(paved, 1, TEST_DEFS)
      const plain = createWorldWith(FIRST, 1, TEST_DEFS)
      const cam = fitCamera(world.cols, world.rows, area, { transpose })
      const rec = recorder()
      paintBackground(rec.ctx, world, cam, 800, 600)
      expect(rec.problems).toEqual([])
      expect(rec.depth).toBe(0)
      for (const colour of PAVING) expect(rec.colours.has(colour)).toBe(true)
      // Each flagstone cell is entered once, at its centre, to be drawn.
      for (const cell of flagCells) {
        const p = cellCentreToScreen(cam, cell)
        const visits = rec.calls.filter(
          (c) => c.name === 'translate' && c.args[0] === p.x && c.args[1] === p.y,
        )
        expect(visits).toHaveLength(1)
      }
      const bare = recorder()
      paintBackground(bare.ctx, plain, cam, 800, 600)
      for (const colour of PAVING) expect(bare.colours.has(colour)).toBe(false)
    }
  })

  it('can be walked on and not planted on: the ghost there wears the hatch and the cross of a rock', () => {
    const world = createWorldWith(paved, 1, TEST_DEFS)
    const cam = fitCamera(world.cols, world.rows, area)
    const [x, y] = FLAGS[0]
    expect(world.walkable[flagCells[0]!]).toBe(1)
    const ghostAt = (gx: number, gy: number): { ghost: Ghost; rec: Recording } => {
      const ghost: Ghost = {
        kind: 'plant',
        plant: 'bramblet',
        x: gx,
        y: gy,
        check: checkPlace(world, 'bramblet', gx, gy),
        coverage: [],
        grow: false,
        growOk: false,
        breaksDare: false,
        blinds: [],
      }
      const rec = recorder()
      createGhostLayer(() => null).drawOver(rec.ctx, world, view(world, { camera: cam, ghost }), 800, 600, 1)
      expect(rec.problems).toEqual([])
      return { ghost, rec }
    }
    const onPaving = ghostAt(x, y)
    expect(onPaving.ghost.check).toMatchObject({ ok: false, reason: 'terrain' })
    // A rock of the fixture bed: the sim refuses both as terrain and the ghost says so the same way.
    const onRock = ghostAt(4, 0)
    expect(onRock.ghost.check).toMatchObject({ ok: false, reason: 'terrain' })
    const names = (rec: Recording): string => rec.calls.map((c) => c.name).join(' ')
    expect(names(onPaving.rec)).toBe(names(onRock.rec))
    expect(onPaving.rec.colours.has(PALETTE.danger)).toBe(true)
    // And on soil beside it the same ghost is welcome: brackets and a tick, no hatch.
    const onSoil = ghostAt(2, 3)
    expect(onSoil.ghost.check.ok).toBe(true)
    expect(onSoil.rec.colours.has(PALETTE.danger)).toBe(false)
    expect(onSoil.rec.calls.length).toBeLessThan(onPaving.rec.calls.length)
  })
})
