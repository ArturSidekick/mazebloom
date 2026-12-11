/**
 * The canvas renderer: it owns every pixel on the game canvas and nothing else. It reads the world,
 * listens to its events and never changes either. A frame is painted back to front:
 *
 *   lawn and bed with rocks, ponds and paving (cached) > pond ripple > burrows > coverage tints, the
 *   hatched band a plant cannot see and the upgrade preview > trail > zones > landing rings > plants >
 *   tier pips > insects > apple > pods in the air > effects > burrow badges > blinds crosses, ghost,
 *   selection ring, hints
 *
 * Each layer lives in its own file; this one wires them together and owns the canvas size, the screen
 * shake and the few caches that depend on the world. Every number comes from the world drawn
 * (world.defs), never from src/data: a level on other definitions is drawn by them.
 */
import { coverageOf, plantBand, plantById } from '../sim/index.ts'
import type { World } from '../sim/types.ts'
import { createBackground } from './background.ts'
import { createEffects } from './effects.ts'
import { createEntities } from './entities.ts'
import { blockedCells, createGhostLayer } from './ghost.ts'
import { PALETTE } from './palette.ts'
import { createShots } from './shots.ts'
import { createTrail } from './trail.ts'
import type { Renderer } from './types.ts'
import { drawZones } from './zones.ts'

const NO_CELLS: readonly number[] = []

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const found = canvas.getContext('2d')
  if (!found) throw new Error('this browser cannot draw on a 2D canvas')
  const ctx: CanvasRenderingContext2D = found

  // Offscreen canvases come from the game canvas's own document, so nothing here reaches for a global.
  const makeCanvas = (): HTMLCanvasElement | null =>
    canvas.ownerDocument ? canvas.ownerDocument.createElement('canvas') : null

  const background = createBackground(makeCanvas)
  const trail = createTrail()
  const effects = createEffects()
  // A burred bug's specks are seen by the entities (they track each bug's cell) and drawn as effects.
  const entities = createEntities(makeCanvas, effects)
  const shots = createShots()
  const ghost = createGhostLayer(makeCanvas)

  let width = 1
  let height = 1
  let dpr = 1
  // What the last frame knew, for events that arrive between frames.
  let now = 0
  let reduced = false

  // Coverage of the selected plant, recomputed only when the plant, its kind, its tier or the grid
  // changes. A grow and an Undo change the kind without touching the grid and can leave the tier at 1;
  // an upgrade changes the tier alone. So the key is all four: plant id, gridVersion, kind and tier.
  let coverage: readonly number[] = NO_CELLS
  let coverageWorld: World | null = null
  let coveragePlant = -1
  let coverageKind = ''
  let coverageTier = 0
  let coverageVersion = -1
  // The part of its band it cannot see (plantBand less coverage), kept with the coverage.
  const blocked: number[] = []

  function selectedCoverage(world: World, id: number): readonly number[] {
    if (id < 0) return NO_CELLS
    const plant = plantById(world, id)
    if (!plant) {
      // An id kept after its plant went: forget the last plant's cells, or its hatched band would be
      // drawn with no plant under it. Forgetting the key makes the next selection work them out afresh.
      coverageWorld = null
      coverage = NO_CELLS
      blocked.length = 0
      return NO_CELLS
    }
    if (
      coverageWorld !== world ||
      coveragePlant !== id ||
      coverageKind !== plant.kind ||
      coverageTier !== plant.tier ||
      coverageVersion !== world.gridVersion
    ) {
      coverageWorld = world
      coveragePlant = id
      coverageKind = plant.kind
      coverageTier = plant.tier
      coverageVersion = world.gridVersion
      // The standing plant's own cells: coverageOf reads its kind, cell and tier, never tier 1 by habit.
      const wall = world.defs.plants[plant.kind].wall
      coverage = wall ? NO_CELLS : coverageOf(world, plant)
      if (wall) blocked.length = 0
      else blockedCells(blocked, plantBand(world, plant.kind, plant.x, plant.y, plant.tier), coverage)
    }
    return coverage
  }

  return {
    resize(cssWidth, cssHeight, ratio) {
      width = Math.max(1, cssWidth)
      height = Math.max(1, cssHeight)
      dpr = ratio > 0 ? ratio : 1
      const w = Math.max(1, Math.round(width * dpr))
      const h = Math.max(1, Math.round(height * dpr))
      // Setting the size clears the canvas, so only touch it when it really changed.
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
    },

    reset() {
      effects.reset()
      entities.reset()
      background.invalidate()
      shots.reset()
      coverageWorld = null
      coverage = NO_CELLS
      blocked.length = 0
    },

    onEvents(events, world) {
      if (events.length === 0) return
      entities.onEvents(events)
      shots.onEvents(events)
      effects.onEvents(events, world, now, reduced)
    },

    draw(world, view, dt) {
      const cam = view.camera
      now = view.time
      reduced = view.reducedMotion
      // A paused game holds its particles and turning insects; idle sway keeps running on view.time
      // (unless the player asked for less motion).
      const step = view.paused || !(dt > 0) ? 0 : dt
      effects.update(step)

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // The shake moves the frame by whole device pixels: the cached background then still lands
      // pixel on pixel, a plain copy. Moved by a fraction it has to be resampled, which on a phone
      // doubled the cost of every shaken frame.
      // A paused game holds its effects where they are; a held shake would leave the board askew, so
      // the pause shows it straight.
      const still = reduced || view.paused
      const shakeX = still ? 0 : Math.round(effects.shakeX() * dpr) / dpr
      const shakeY = still ? 0 : Math.round(effects.shakeY() * dpr) / dpr
      if (shakeX !== 0 || shakeY !== 0) {
        // The shaken frame leaves a sliver uncovered at two edges: lawn, not last frame's pixels.
        ctx.fillStyle = PALETTE.lawn
        if (shakeX !== 0) ctx.fillRect(shakeX > 0 ? 0 : width + shakeX, 0, Math.abs(shakeX), height)
        if (shakeY !== 0) ctx.fillRect(0, shakeY > 0 ? 0 : height + shakeY, width, Math.abs(shakeY))
        ctx.translate(shakeX, shakeY)
      }

      // With reduced motion the idle clock stands still for every sprite (presentation.md): no sway, no
      // breathing, no blink. What moves because the game moves (a walk, a strike, a pop) still moves.
      const idle = reduced ? 0 : view.time
      background.draw(ctx, world, cam, width, height, dpr)
      background.drawLive(ctx, world, cam, idle)
      entities.drawBurrows(ctx, world, cam, idle)
      const selected = selectedCoverage(world, view.selectedPlant)
      ghost.drawUnder(ctx, world, view, selected, view.selectedPlant >= 0 ? blocked : NO_CELLS)
      // Called whatever showTrail says: the trail hides its chevrons itself, and a burr plant selected
      // in a fight (where the shell hides the trail) still shows its specks and its line.
      trail.draw(ctx, world, view, selected)
      drawZones(ctx, world, cam, view.time, reduced)
      shots.drawGround(ctx, world, cam, step, effects)
      effects.drawGround(ctx, view)
      entities.drawPlants(ctx, world, cam, idle, dpr, reduced)
      entities.drawInsects(ctx, world, cam, view.time, step)
      entities.drawApple(ctx, world, cam, idle, effects.flinch())
      shots.drawAir(ctx, cam)
      effects.draw(ctx, view)
      trail.drawBadges(ctx, world, view, width, height)
      ghost.drawOver(ctx, world, view, width, height, dpr)
    },

    takeHitStop() {
      return effects.takeHitStop()
    },
  }
}
