/**
 * The living things: plants, insects and the apple, each drawn with the art library from a pose that
 * pose.ts derives from the world. The only state kept here is what the world does not carry: how far
 * each plant's last thrust reached, which plants were just upgraded (their newest pip pops in), and for
 * each insect its smoothed heading, the step it came from and when it was last hurt.
 *
 * A crowd walks the same cells in the sim. Here each insect gets a lane of its own across the trail
 * (pose.ts), small species are drawn over broad ones, and a health bar shows only while its bug is
 * being fought. Two things are batched because a fight has a hundred of them: settled walls come from
 * a strip of ready-made frames (sprites.ts), and all health bars are a handful of strokes in total.
 *
 * Sizes and blows come from the world drawn (world.defs). What follows from them (the drawing order,
 * each species' lane width, the weakest blow) is worked out once per set of definitions, not per frame.
 */
import { TICK_RATE, secondsToTicks } from '../sim/constants.ts'
import { nextHeading } from '../sim/grid.ts'
import { isLimping } from '../sim/index.ts'
import type { Heading } from '../sim/grid.ts'
import type { GameDefs, InsectId, Plant, SimEvent, World } from '../sim/types.ts'
import { INSECT_HALF_SPAN, drawApple, drawBurrow, drawInsect, drawPlant, drawTierPips } from './art/index.ts'
import type { Camera } from './camera.ts'
import { gridToScreen, headingToScreenAngle } from './camera.ts'
import { enterCell, inkWidth, type Ctx } from './draw.ts'
import { PALETTE } from './palette.ts'
import {
  POP_SECONDS,
  barStrength,
  easeAngle,
  emergeScale,
  fillApplePose,
  fillInsectPose,
  fillPlantPose,
  laneFan,
  laneOf,
  laneOffset,
  laneSpread,
  newApplePose,
  newInsectPose,
  newPlantPose,
  weakestHit,
  zoneRaisesBar,
  type GridPoint,
  type LaneOffset,
} from './pose.ts'
import { createWallSprites } from './sprites.ts'

/** What the renderer remembers of an insect between frames; the world carries none of it. */
interface Track {
  /** The drawn heading, easing toward the real one. */
  angle: number
  /** The last frame it was seen in. */
  frame: number
  /** The step it is on and the heading of the step before, which bends its lane out of a corner. */
  to: number
  heading: Heading
  prev: Heading | -1
  /** Its health at the last frame, and the seconds since damage last raised its bar. */
  hp: number
  calm: number
}

/** Strokes the bars in `bars` (left end, centre height, full length, length left, per bar). */
function strokeBars(ctx: Ctx, bars: readonly number[], h: number, edge: number): void {
  if (bars.length === 0) return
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

/** The attack interval of `plant` at its tier, in ticks, from the world's definitions; 0 for a wall or an aura. */
export function intervalTicks(world: World, plant: Plant): number {
  const tier = world.defs.plants[plant.kind]?.tiers[plant.tier - 1]
  if (!tier) return 0
  const attack = tier.attack
  return 'interval' in attack ? secondsToTicks(attack.interval) : 0
}

/** Who hears what entities see between two frames: a burred bug that stepped into a new cell. */
export interface EntityHooks {
  /** A burred insect drawn at grid point (x, y) has just entered a new cell: a husk speck drops there. */
  speck(x: number, y: number): void
}

export interface Entities {
  reset(): void
  /**
   * Remembers the reach of line attacks (the world only keeps the arm), where each shot and burr went,
   * and who was just struck.
   */
  onEvents(events: readonly SimEvent[]): void
  drawBurrows(ctx: Ctx, world: World, cam: Camera, time: number): void
  /**
   * The plants, each at its own tier, then every tier's pips in a pass of their own: a mark that
   * carries a rule is never under a neighbour drawn later. `still` (reduced motion) sets a new pip
   * down settled instead of popping it in.
   */
  drawPlants(ctx: Ctx, world: World, cam: Camera, time: number, dpr: number, still?: boolean): void
  /** `dt` eases the drawn headings; 0 holds them. */
  drawInsects(ctx: Ctx, world: World, cam: Camera, time: number, dt: number): void
  drawApple(ctx: Ctx, world: World, cam: Camera, time: number, flinch: number): void
  /** Insects whose heading is being tracked; for tests. */
  tracked(): number
}

/** `makeCanvas` supplies the offscreen canvas for the wall frames; see sprites.ts. */
export function createEntities(
  makeCanvas: () => HTMLCanvasElement | null,
  hooks: EntityHooks | null = null,
): Entities {
  const reach = new Map<number, number>()
  /** Where each plant's last shot or burr went (its attack's x, y), for the way it turns as it strikes. */
  const aims = new Map<number, GridPoint>()
  /**
   * Plants whose newest pip is popping in: those just upgraded. The sim moves bornTick on an upgrade and
   * on an Undo alike, and an Undo from tier 3 to 2 keeps a pip that never left, so the pip's pop is
   * taken from the 'upgraded' event and not from bornTick alone.
   */
  const rising = new Set<number>()
  const tracks = new Map<number, Track>()
  const walls = createWallSprites(makeCanvas)
  const plantPose = newPlantPose()
  const insectPose = newInsectPose()
  const applePose = newApplePose()
  const offset: LaneOffset = { x: 0, y: 0 }
  /** Health bars of this frame, those in full view and those fading out. */
  const solid: number[] = []
  const fading: number[] = []
  // Worked out from `prepared` (see prepare): species broad to small, their lane widths, the weakest blow.
  let prepared: GameDefs | null = null
  let bySize: InsectId[] = []
  const spread = {} as Record<InsectId, number>
  let oneHit = Infinity
  let frame = 0

  /** Readies what follows from `defs`; a pointer compare when they are the ones of the last frame. */
  function prepare(defs: GameDefs): void {
    if (defs === prepared) return
    prepared = defs
    const insects = defs.insects
    bySize = (Object.keys(insects) as InsectId[]).sort((a, b) => insects[b].size - insects[a].size)
    for (const kind of bySize) spread[kind] = laneSpread(kind, insects[kind].size)
    oneHit = weakestHit(defs.plants)
  }

  return {
    reset() {
      reach.clear()
      aims.clear()
      tracks.clear()
      rising.clear()
      // A harness may retune the same definitions in place between two games.
      prepared = null
    },

    onEvents(events) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!
        if (e.type === 'attack' && e.arm >= 0) reach.set(e.plant, e.reach)
        else if (e.type === 'attack') {
          const aim = aims.get(e.plant)
          if (aim) {
            aim.x = e.x
            aim.y = e.y
          } else aims.set(e.plant, { x: e.x, y: e.y })
        } else if (e.type === 'upgraded') rising.add(e.plant)
        else if (e.type === 'reverted') rising.delete(e.plant)
        else if (e.type === 'hit') {
          const track = tracks.get(e.insect)
          if (track) track.calm = 0
        }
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

    drawPlants(ctx, world, cam, time, dpr, still = false) {
      // 'sold' carries no plant id, so forget reaches by checking who is still there.
      for (const memo of [reach, aims]) {
        if (memo.size <= world.plants.length) continue
        for (const id of memo.keys()) {
          let alive = false
          for (let i = 0; i < world.plants.length && !alive; i++) alive = world.plants[i]!.id === id
          if (!alive) memo.delete(id)
        }
      }
      let tiered = 0
      const popTicks = POP_SECONDS * TICK_RATE
      for (let i = 0; i < world.plants.length; i++) {
        const plant = world.plants[i]!
        // A pip that has popped in has settled.
        if (rising.size > 0 && rising.has(plant.id) && world.tick - plant.bornTick >= popTicks) {
          rising.delete(plant.id)
        }
        fillPlantPose(
          plantPose,
          plant,
          world.tick,
          time,
          cam,
          reach.get(plant.id) ?? 1,
          aims.get(plant.id) ?? null,
          intervalTicks(world, plant),
        )
        if (plant.tier > 1) tiered++
        // The strip of ready-made frames is the wall at tier 1; any other tier is drawn live.
        if (plant.kind === 'bramblet' && plant.tier === 1 && plantPose.pop >= 1 && plantPose.rooting <= 0) {
          const p = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
          if (walls.draw(ctx, p.x, p.y, cam.cell, dpr, plantPose.t)) continue
        }
        enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5)
        drawPlant(ctx, plant.kind, plantPose)
        ctx.restore()
      }
      // A plant sold while its pip popped is forgotten once the set outgrows the field.
      if (rising.size > world.plants.length) {
        for (const id of rising) if (!world.plants.some((p) => p.id === id)) rising.delete(id)
      }
      if (tiered === 0) return
      // The pips, over every sprite and outside each plant's pop and rooting scale, so the count of a
      // tier keeps its size on a small plant and on a small phone (the floor is in drawTierPips).
      const px = 1 / cam.cell
      for (let i = 0; i < world.plants.length; i++) {
        const plant = world.plants[i]!
        if (plant.tier <= 1) continue
        const pop =
          still || !rising.has(plant.id)
            ? 1
            : Math.max(0, Math.min(1, (world.tick - plant.bornTick) / popTicks))
        enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5)
        drawTierPips(ctx, plant.tier, px, pop)
        ctx.restore()
      }
    },

    drawInsects(ctx, world, cam, time, dt) {
      frame++
      prepare(world.defs)
      const insectDefs = world.defs.insects
      const insects = world.insects
      const cols = world.cols
      const rows = world.rows
      // Thin bars close over each bug, so in a file they sit between the bugs rather than on them.
      const h = Math.max(2.5, 0.05 * cam.cell)
      solid.length = 0
      fading.length = 0
      // Broad species first and small ones last, so an Aphid is never lost under a Shield Bug. Within a
      // species the world's own order (by id) holds, so nobody swaps places from one frame to the next.
      for (let k = 0; k < bySize.length; k++) {
        const kind = bySize[k]!
        const size = insectDefs[kind].size
        const reach = spread[kind]
        for (let i = 0; i < insects.length; i++) {
          const insect = insects[i]!
          // The dead are not drawn: a lost world may still list one a burr or a blow took to 0.
          if (insect.kind !== kind || !(insect.hp > 0)) continue
          const target = headingToScreenAngle(cam, insect.heading)
          let track = tracks.get(insect.id)
          if (!track) {
            // First sight: it already faces the way it walks, and it carries no bar for old wounds.
            track = {
              angle: target,
              frame,
              to: insect.to,
              heading: insect.heading,
              prev: -1,
              hp: insect.hp,
              calm: Infinity,
            }
            tracks.set(insect.id, track)
          }
          // A burred bug drops a speck of husk for every whole cell it walks: the cost per cell, seen.
          const stepped = track.to !== insect.to
          if (stepped) {
            track.prev = track.heading
            track.heading = insect.heading
            track.to = insect.to
          }
          track.angle = easeAngle(track.angle, target, dt)
          track.frame = frame
          // A blow raised the bar when its event came in; a cloud or a fire raises it by the health
          // it takes, and only on the sturdy (see zoneRaisesBar).
          if (insect.hp < track.hp && zoneRaisesBar(insect.maxHp, oneHit)) track.calm = 0
          else track.calm += dt
          track.hp = insect.hp

          // Its lane, bent through the corner behind it and, once past the middle of the step, the one
          // ahead: the sim's own step rule says which way it will turn.
          const next =
            insect.progress > 0.5 ? nextHeading(world.flow, cols, rows, insect.to, insect.heading) : -1
          laneOffset(
            offset,
            laneOf(insect.id) * reach * laneFan(insect.walked),
            track.prev,
            insect.heading,
            next,
            insect.progress,
            insect.to === world.appleCell,
          )
          if (stepped && hooks && insect.burr > 0 && insect.hp > 0) {
            hooks.speck(insect.x + offset.x, insect.y + offset.y)
          }
          const p = gridToScreen(cam, insect.x + offset.x, insect.y + offset.y)
          const scale = cam.cell * emergeScale(insect.walked)
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(track.angle)
          ctx.scale(scale, scale)
          drawInsect(ctx, kind, size, fillInsectPose(insectPose, insect, time, cam, isLimping(world, insect)))
          ctx.restore()

          const strength = barStrength(insect.maxHp, insect.hp, track.calm, oneHit)
          if (strength <= 0) continue
          // The stroke's round caps add half its width at each end, so the line itself is that much shorter.
          const length = Math.max(10, (0.14 + 0.36 * size) * cam.cell) - h
          const list = strength < 1 ? fading : solid
          list.push(
            p.x - length / 2,
            p.y - (INSECT_HALF_SPAN[kind] * size + 0.09) * cam.cell - h / 2,
            length,
            (length * insect.hp) / insect.maxHp,
          )
        }
      }
      // Health bars in a second pass, so no bug walks over another's bar: an ink frame, a dark trough
      // for what is gone, a bright bar for what is left. It reads without colour. All the bars together
      // are two paths and three strokes (twice, when some are fading out).
      const edge = Math.max(1, inkWidth(cam) * 0.4)
      strokeBars(ctx, solid, h, edge)
      if (fading.length > 0) {
        ctx.globalAlpha = 0.45
        strokeBars(ctx, fading, h, edge)
        ctx.globalAlpha = 1
      }
      if (tracks.size > insects.length) {
        for (const [id, track] of tracks) if (track.frame !== frame) tracks.delete(id)
      }
    },

    drawApple(ctx, world, cam, time, flinch) {
      fillApplePose(applePose, world, time, cam, flinch)
      const x = world.appleCell % world.cols
      enterCell(ctx, cam, x + 0.5, (world.appleCell - x) / world.cols + 0.5)
      drawApple(ctx, applePose)
      ctx.restore()
    },

    tracked: () => tracks.size,
  }
}
