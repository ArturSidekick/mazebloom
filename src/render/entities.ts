/**
 * The living things: plants, insects and the apple, each drawn with the art library from a pose that
 * pose.ts derives from the world. The only state kept here is what the world does not carry: how far
 * each plant's last thrust reached, and the smoothed heading of each insect.
 *
 * Two things are batched because a fight has a hundred of them: settled walls come from a strip of
 * ready-made frames (sprites.ts), and all health bars are three strokes in total.
 */
import { INSECTS } from '../data/insects.ts'
import type { SimEvent, World } from '../sim/types.ts'
import { drawApple, drawBurrow, drawInsect, drawPlant } from './art/index.ts'
import type { Camera } from './camera.ts'
import { gridToScreen, headingToScreenAngle } from './camera.ts'
import { enterCell, inkWidth, type Ctx } from './draw.ts'
import { PALETTE } from './palette.ts'
import {
  LANE_SPREAD,
  easeAngle,
  emergeScale,
  fillApplePose,
  fillInsectPose,
  fillPlantPose,
  newApplePose,
  newInsectPose,
  newPlantPose,
} from './pose.ts'
import { createWallSprites } from './sprites.ts'

interface Turn {
  angle: number
  frame: number
}

export interface Entities {
  reset(): void
  /** Remembers the reach of line attacks; the world only keeps the arm. */
  onEvents(events: readonly SimEvent[]): void
  drawBurrows(ctx: Ctx, world: World, cam: Camera, time: number): void
  drawPlants(ctx: Ctx, world: World, cam: Camera, time: number, dpr: number): void
  /** `dt` eases the drawn headings; 0 holds them. */
  drawInsects(ctx: Ctx, world: World, cam: Camera, time: number, dt: number): void
  drawApple(ctx: Ctx, world: World, cam: Camera, time: number, flinch: number): void
  /** Insects whose heading is being tracked; for tests. */
  tracked(): number
}

/** `makeCanvas` supplies the offscreen canvas for the wall frames; see sprites.ts. */
export function createEntities(makeCanvas: () => HTMLCanvasElement | null): Entities {
  const reach = new Map<number, number>()
  const turns = new Map<number, Turn>()
  const walls = createWallSprites(makeCanvas)
  const plantPose = newPlantPose()
  const insectPose = newInsectPose()
  const applePose = newApplePose()
  /** Health bars of this frame as left end, centre height, full length, length left. */
  const bars: number[] = []
  let frame = 0

  return {
    reset() {
      reach.clear()
      turns.clear()
    },

    onEvents(events) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!
        if (e.type === 'attack' && e.arm >= 0) reach.set(e.plant, e.reach)
      }
    },

    drawBurrows(ctx, world, cam, time) {
      const px = 1 / cam.cell
      for (let i = 0; i < world.entranceCells.length; i++) {
        const cell = world.entranceCells[i]!
        const x = cell % world.cols
        enterCell(ctx, cam, x + 0.5, (cell - x) / world.cols + 0.5)
        drawBurrow(ctx, px, time + i * 1.7)
        ctx.restore()
      }
    },

    drawPlants(ctx, world, cam, time, dpr) {
      // 'sold' carries no plant id, so forget reaches by checking who is still there.
      if (reach.size > world.plants.length) {
        for (const id of reach.keys()) {
          let alive = false
          for (let i = 0; i < world.plants.length && !alive; i++) alive = world.plants[i]!.id === id
          if (!alive) reach.delete(id)
        }
      }
      for (let i = 0; i < world.plants.length; i++) {
        const plant = world.plants[i]!
        fillPlantPose(plantPose, plant, world.tick, time, cam, reach.get(plant.id) ?? 1)
        if (plant.kind === 'bramblet' && plantPose.pop >= 1 && plantPose.rooting <= 0) {
          const p = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
          if (walls.draw(ctx, p.x, p.y, cam.cell, dpr, plantPose.t)) continue
        }
        enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5)
        drawPlant(ctx, plant.kind, plantPose)
        ctx.restore()
      }
    },

    drawInsects(ctx, world, cam, time, dt) {
      frame++
      const insects = world.insects
      for (let i = 0; i < insects.length; i++) {
        const insect = insects[i]!
        const target = headingToScreenAngle(cam, insect.heading)
        let turn = turns.get(insect.id)
        if (!turn) {
          // First sight: it already faces the way it walks.
          turn = { angle: target, frame }
          turns.set(insect.id, turn)
        }
        turn.angle = easeAngle(turn.angle, target, dt)
        turn.frame = frame
        // The lane runs across the way it is facing, so a pack fans out and swings round corners together.
        const side = insect.lane * LANE_SPREAD * cam.cell
        const p = gridToScreen(cam, insect.x, insect.y)
        const x = p.x - Math.sin(turn.angle) * side
        const y = p.y + Math.cos(turn.angle) * side
        const scale = cam.cell * emergeScale(insect.walked)
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(turn.angle)
        ctx.scale(scale, scale)
        drawInsect(ctx, insect.kind, fillInsectPose(insectPose, insect, time, cam))
        ctx.restore()
      }
      // Health bars in a second pass, so no bug walks over another's bar: an ink frame, a dark trough
      // for what is gone, a bright bar for what is left. It reads without colour. All the bars together
      // are two paths and three strokes.
      const h = Math.max(3.5, 0.075 * cam.cell)
      const edge = Math.max(1, inkWidth(cam) * 0.5)
      bars.length = 0
      for (let i = 0; i < insects.length; i++) {
        const insect = insects[i]!
        // Aphids die to a single hit; a bar over each would only be noise.
        if (insect.kind === 'aphid' || insect.hp >= insect.maxHp || insect.hp <= 0) continue
        const angle = turns.get(insect.id)!.angle
        const side = insect.lane * LANE_SPREAD * cam.cell
        const size = INSECTS[insect.kind].size
        const p = gridToScreen(cam, insect.x, insect.y)
        // The stroke's round caps add half its width at each end, so the line itself is that much shorter.
        const length = Math.max(12, (0.22 + 0.36 * size) * cam.cell) - h
        bars.push(
          p.x - Math.sin(angle) * side - length / 2,
          p.y + Math.cos(angle) * side - (0.3 * size + 0.2) * cam.cell - h / 2,
          length,
          (length * insect.hp) / insect.maxHp,
        )
      }
      if (bars.length > 0) {
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (let k = 0; k < bars.length; k += 4) {
          ctx.moveTo(bars[k]!, bars[k + 1]!)
          ctx.lineTo(bars[k]! + bars[k + 2]!, bars[k + 1]!)
        }
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = h + 2 * edge
        ctx.stroke()
        ctx.strokeStyle = PALETTE.inkSoft
        ctx.lineWidth = h
        ctx.stroke()
        ctx.beginPath()
        for (let k = 0; k < bars.length; k += 4) {
          ctx.moveTo(bars[k]!, bars[k + 1]!)
          ctx.lineTo(bars[k]! + bars[k + 3]!, bars[k + 1]!)
        }
        ctx.strokeStyle = PALETTE.sprout
        ctx.stroke()
        ctx.lineCap = 'butt'
      }
      if (turns.size > insects.length) {
        for (const [id, turn] of turns) if (turn.frame !== frame) turns.delete(id)
      }
    },

    drawApple(ctx, world, cam, time, flinch) {
      fillApplePose(applePose, world, time, cam, flinch)
      const x = world.appleCell % world.cols
      enterCell(ctx, cam, x + 0.5, (world.appleCell - x) / world.cols + 0.5)
      drawApple(ctx, applePose)
      ctx.restore()
    },

    tracked: () => turns.size,
  }
}
