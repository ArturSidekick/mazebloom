/**
 * The canvas renderer: it owns every pixel on the game canvas and nothing else. It reads the world,
 * listens to its events and never changes either. A frame is painted back to front:
 *
 *   lawn and bed (cached) > pond ripple > burrows > coverage tints > trail > zones > plants > insects >
 *   apple > effects > burrow badges > ghost, selection ring, hints
 *
 * Each layer lives in its own file; this one wires them together and owns the canvas size, the screen
 * shake and the few caches that depend on the world. Every number comes from the world drawn
 * (world.defs), never from src/data: a level on other definitions is drawn by them.
 */
import { plantById, plantCoverage } from '../sim/index.ts'
import type { World } from '../sim/types.ts'
import { createBackground } from './background.ts'
import { createEffects } from './effects.ts'
import { createEntities } from './entities.ts'
import { createGhostLayer } from './ghost.ts'
import { PALETTE } from './palette.ts'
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
  const entities = createEntities(makeCanvas)
  const effects = createEffects()
  const ghost = createGhostLayer(makeCanvas)

  let width = 1
  let height = 1
  let dpr = 1
  // What the last frame knew, for events that arrive between frames.
  let now = 0
  let reduced = false

  // Coverage of the selected plant, recomputed only when the plant, its kind or the grid changes.
  let coverage: readonly number[] = NO_CELLS
  let coverageWorld: World | null = null
  let coveragePlant = -1
  let coverageKind = ''
  let coverageVersion = -1

  function selectedCoverage(world: World, id: number): readonly number[] {
    if (id < 0) return NO_CELLS
    const plant = plantById(world, id)
    if (!plant) return NO_CELLS
    if (
      coverageWorld !== world ||
      coveragePlant !== id ||
      coverageKind !== plant.kind ||
      coverageVersion !== world.gridVersion
    ) {
      coverageWorld = world
      coveragePlant = id
      coverageKind = plant.kind
      coverageVersion = world.gridVersion
      coverage = world.defs.plants[plant.kind].wall
        ? NO_CELLS
        : plantCoverage(world, plant.kind, plant.x, plant.y)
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
      coverageWorld = null
      coverage = NO_CELLS
    },

    onEvents(events, world) {
      if (events.length === 0) return
      entities.onEvents(events)
      effects.onEvents(events, world, now, reduced)
    },

    draw(world, view, dt) {
      const cam = view.camera
      now = view.time
      reduced = view.reducedMotion
      // A paused game holds its particles and turning insects; idle sway keeps running on view.time.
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

      background.draw(ctx, world, cam, width, height, dpr)
      background.drawLive(ctx, world, cam, reduced ? 0 : view.time)
      entities.drawBurrows(ctx, world, cam, view.time)
      ghost.drawUnder(ctx, world, view, selectedCoverage(world, view.selectedPlant))
      if (view.showTrail) trail.draw(ctx, world, view)
      drawZones(ctx, world, cam, view.time, reduced)
      entities.drawPlants(ctx, world, cam, view.time, dpr)
      entities.drawInsects(ctx, world, cam, view.time, step)
      entities.drawApple(ctx, world, cam, view.time, effects.flinch())
      effects.draw(ctx, view)
      trail.drawBadges(ctx, world, view, width, height)
      ghost.drawOver(ctx, world, view, width, height, dpr)
    },

    takeHitStop() {
      return effects.takeHitStop()
    },
  }
}
