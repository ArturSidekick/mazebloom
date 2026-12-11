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
 *
 * The insects of slice 2 bring marks that belong to no single sprite: the soft ring of a Nurse's reach
 * and a thread to each insect she is mending, the dotted ring of a Stink Bug's stench. They lie under
 * every insect (a status never paints over a body), so insects are laid out first and painted after.
 * A boss's health bar is wider than the others. A plant the Compost Tea cured springs upright (the
 * placement pop at half size), and a hasted plant's droplets and the scissors of a plant a Leafcutter
 * will cut are drawn over every plant, outside its pop, like the tier pips.
 */
import { TICK_RATE, secondsToTicks } from '../sim/constants.ts'
import { nextHeading } from '../sim/grid.ts'
import { isLimping } from '../sim/index.ts'
import type { Heading } from '../sim/grid.ts'
import type { GameDefs, InsectId, Plant, SimEvent, World } from '../sim/types.ts'
import {
  INSECT_HALF_SPAN,
  MARK_FLOOR_PX,
  drawApple,
  drawBurrow,
  drawHasteDrops,
  drawInsect,
  drawPlant,
  drawSnipMark,
  drawTierPips,
} from './art/index.ts'
import { popScale } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { gridToScreen, headingToScreenAngle } from './camera.ts'
import { TAU, enterCell, inkWidth, type Ctx } from './draw.ts'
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

/** An insect laid out for this frame: where and how it is drawn. */
/** A thread's bow: the control point of its curve, and the bead where it reaches its insect. */
interface Bow {
  cx: number
  cy: number
  bx: number
  by: number
}

/**
 * The bow of a Nurse's thread from `from` to `to` (screen pixels), into `out`. It bulges to one side of
 * the line between them, at least about half a cell, so it leaves a file of bodies: the side and how far
 * follow from `key` (the mended insect's id: odd and even ids bow to opposite sides, and every other pair
 * further out), so a thread keeps its bow whoever else is mended. Its bead is the point of the curve
 * nearest the insect that lies clear of its body.
 */
export function threadBow(
  from: { x: number; y: number },
  to: { x: number; y: number; r: number },
  key: number,
  cell: number,
  out: Bow,
): Bow {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  // The unit across the line (any one when the two stand on one spot).
  const ux = len > 0 ? -dy / len : 0
  const uy = len > 0 ? dx / len : 1
  const side = key % 2 === 0 ? 1 : -1
  const bulge = side * (0.5 + 0.2 * (Math.floor(key / 2) % 2)) * cell
  // A quadratic curve reaches half its control point's offset at its middle.
  out.cx = from.x + dx / 2 + ux * bulge * 2
  out.cy = from.y + dy / 2 + uy * bulge * 2
  const clear = to.r * 0.7 + Math.max(MARK_FLOOR_PX / 2, cell * 0.07)
  // At worst the top of the bow.
  out.bx = (from.x + to.x) / 4 + out.cx / 2
  out.by = (from.y + to.y) / 4 + out.cy / 2
  for (let t = 1; t >= 0.5; t -= 0.05) {
    const a = (1 - t) * (1 - t)
    const b = 2 * t * (1 - t)
    const c = t * t
    const x = a * from.x + b * out.cx + c * to.x
    const y = a * from.y + b * out.cy + c * to.y
    if (Math.hypot(x - to.x, y - to.y) < clear) continue
    out.bx = x
    out.by = y
    break
  }
  return out
}

interface Laid {
  insect: World['insects'][number]
  kind: InsectId
  size: number
  x: number
  y: number
  angle: number
  scale: number
  /** Half its drawn span, pixels. */
  r: number
  /** Its health bar's strength, 0..1 (0: no bar). */
  bar: number
}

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

/** Where an insect was drawn this frame, in screen pixels, and its drawn half-span. */
export interface Drawn {
  id: number
  x: number
  y: number
  /** Half its body's span on screen, pixels: a ring round it clears its legs. */
  r: number
}

/** How much wider a boss's health bar is than a plain insect's of its size. */
export const BOSS_BAR_SCALE = 1.8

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
  /**
   * Over every plant and its pips: the droplets of a hasted plant (`still`: at rest, a count; reduced
   * motion or a pause) and the scissors on the plants in `snips`, crossed out on those in `struck`.
   */
  drawPlantMarks(
    ctx: Ctx,
    world: World,
    cam: Camera,
    time: number,
    still: boolean,
    snips: readonly number[],
    struck: readonly number[],
  ): void
  /**
   * `dt` eases the drawn headings; 0 holds them. `still` (reduced motion) stops the healer's ring
   * pulsing and the stench ring turning.
   */
  drawInsects(ctx: Ctx, world: World, cam: Camera, time: number, dt: number, still?: boolean): void
  /** Where insect `id` was drawn in the last frame, or null when it was not. */
  drawnAt(id: number): Drawn | null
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
  /**
   * Plants the Compost Tea just cured, with the tick of the cure: each springs upright, the placement
   * pop at half size.
   */
  const springs = new Map<number, number>()
  /** This frame's insects, laid out before they are painted (a pool of records, reused). */
  const laid: Laid[] = []
  let count = 0
  /** Health bars of this frame, those in full view and those fading out. */
  const solid: number[] = []
  const fading: number[] = []
  // Worked out from `prepared` (see prepare): species broad to small, their lane widths, the weakest blow.
  let prepared: GameDefs | null = null
  let bySize: InsectId[] = []
  const spread = {} as Record<InsectId, number>
  let oneHit = Infinity
  let frame = 0
  const marked = {} as Record<InsectId, number>
  const muddy = new Set<number>()
  const drawn: Drawn = { id: -1, x: 0, y: 0, r: 0 }
  /** A Nurse's threads of this frame: the bow of the one being laid, and every bead (x, y pairs). */
  const bow: Bow = { cx: 0, cy: 0, bx: 0, by: 0 }
  const beads: number[] = []

  /** Readies what follows from `defs`; a pointer compare when they are the ones of the last frame. */
  function prepare(defs: GameDefs): void {
    if (defs === prepared) return
    prepared = defs
    const insects = defs.insects
    bySize = (Object.keys(insects) as InsectId[]).sort((a, b) => insects[b].size - insects[a].size)
    for (const kind of bySize) {
      spread[kind] = laneSpread(kind, insects[kind].size)
      // Which kinds carry a ring of their own (1 heal, 2 stench); most carry none and cost nothing.
      let mark = 0
      for (const a of insects[kind].abilities ?? []) {
        if (a.kind === 'heal') mark |= 1
        else if (a.kind === 'stench') mark |= 2
      }
      marked[kind] = mark
    }
    oneHit = weakestHit(defs.plants)
  }

  /**
   * The rings and threads under the insects. A healer's reach is a soft ring that breathes; a thread
   * runs from her to every insect whose healedBy is her id (so her limit is seen), drawn only while she
   * is laid out alive this frame. A stench bug's reach is a dotted ring that turns slowly. All of one
   * kind are one path, so a crowd of Nurses costs two strokes.
   */
  function underMarks(ctx: Ctx, world: World, cam: Camera, time: number, still: boolean): void {
    const defs = world.defs.insects
    const w = Math.max(1, inkWidth(cam) * 0.5)
    const beat = still ? 0.5 : 0.5 + 0.5 * Math.sin(time * 3)
    ctx.save()
    // The healers' rings and threads.
    ctx.beginPath()
    let heal = false
    for (let n = 0; n < count; n++) {
      const slot = laid[n]!
      if ((marked[slot.kind] & 1) === 0) continue
      const ability = defs[slot.kind].abilities.find((a) => a.kind === 'heal')
      if (!ability || ability.kind !== 'heal') continue
      heal = true
      const r = ability.radius * cam.cell * (0.97 + 0.03 * beat)
      ctx.moveTo(slot.x + r, slot.y)
      ctx.arc(slot.x, slot.y, r, 0, TAU)
    }
    if (heal) {
      ctx.globalAlpha = 0.1 + 0.06 * beat
      ctx.fillStyle = PALETTE.leafLight
      ctx.fill()
      ctx.globalAlpha = 0.55
      ctx.strokeStyle = PALETTE.leafLight
      ctx.lineWidth = Math.max(1.5, cam.cell * 0.04)
      ctx.stroke()
      // Each thread bows out of the file to a side and a reach of its own, chosen by the mended insect's
      // id (she picks her most hurt anew each tick, so an order would swing a bow across the file), so
      // threads to insects in a line with her do not lie on one another or under the bodies between;
      // each ends in a bead just clear of the body it mends.
      ctx.beginPath()
      beads.length = 0
      for (let m = 0; m < count; m++) {
        const nurse = laid[m]!
        if ((marked[nurse.kind] & 1) === 0) continue
        for (let n = 0; n < count; n++) {
          const mended = laid[n]!
          if (mended.insect.healedBy !== nurse.insect.id || mended === nurse) continue
          threadBow(nurse, mended, mended.insect.id, cam.cell, bow)
          ctx.moveTo(nurse.x, nurse.y)
          ctx.quadraticCurveTo(bow.cx, bow.cy, mended.x, mended.y)
          beads.push(bow.bx, bow.by)
        }
      }
      const width = Math.max(2, cam.cell * 0.045)
      ctx.globalAlpha = 0.9
      ctx.strokeStyle = PALETTE.ink
      ctx.lineWidth = width + 2 * w
      ctx.stroke()
      ctx.strokeStyle = PALETTE.leafLight
      ctx.lineWidth = width
      ctx.stroke()
      if (beads.length > 0) {
        const r = Math.max(MARK_FLOOR_PX / 2, cam.cell * 0.07)
        ctx.beginPath()
        for (let b = 0; b < beads.length; b += 2) {
          ctx.moveTo(beads[b]! + r, beads[b + 1]!)
          ctx.arc(beads[b]!, beads[b + 1]!, r, 0, TAU)
        }
        ctx.globalAlpha = 1
        ctx.fillStyle = PALETTE.cream
        ctx.fill()
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = w * 2
        ctx.stroke()
      }
    }
    // The stench rings: dotted, turning slowly with the bug.
    ctx.beginPath()
    let stench = false
    for (let n = 0; n < count; n++) {
      const slot = laid[n]!
      if ((marked[slot.kind] & 2) === 0) continue
      const ability = defs[slot.kind].abilities.find((a) => a.kind === 'stench')
      if (!ability || ability.kind !== 'stench') continue
      stench = true
      const r = ability.radius * cam.cell
      ctx.moveTo(slot.x + r, slot.y)
      ctx.arc(slot.x, slot.y, r, 0, TAU)
    }
    if (stench) {
      ctx.globalAlpha = 0.75
      ctx.lineCap = 'round'
      ctx.setLineDash([0.01, Math.max(5, cam.cell * 0.14)])
      ctx.lineDashOffset = still ? 0 : -time * cam.cell * 0.15
      ctx.strokeStyle = PALETTE.ink
      ctx.lineWidth = Math.max(4, cam.cell * 0.075)
      ctx.stroke()
      ctx.strokeStyle = PALETTE.wilt
      ctx.lineWidth = Math.max(2.5, cam.cell * 0.05)
      ctx.stroke()
      ctx.setLineDash([])
    }
    // Wading through mud: drops of water thrown off to both sides behind it, beside the body and never
    // on it (the slow itself is the pose's gum-strand flag, as for sap).
    if (muddy.size > 0) {
      ctx.beginPath()
      let wet = false
      for (let n = 0; n < count; n++) {
        const slot = laid[n]!
        if (!(slot.insect.slow < 1) || !muddy.has(slot.insect.cell)) continue
        wet = true
        const back = slot.r * 1.05
        const side = slot.r * 0.7
        const cos = Math.cos(slot.angle)
        const sin = Math.sin(slot.angle)
        const bob = still ? 0 : Math.sin(time * 9 + slot.insect.id) * 0.15 * slot.r
        const d = Math.max(2, cam.cell * 0.05)
        for (const k of [-1, 1]) {
          const x = slot.x - cos * (back + bob) - sin * side * k
          const y = slot.y - sin * (back + bob) + cos * side * k
          ctx.moveTo(x + d, y)
          ctx.arc(x, y, d, 0, TAU)
        }
      }
      if (wet) {
        ctx.globalAlpha = 1
        ctx.fillStyle = PALETTE.water
        ctx.fill()
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = w
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  return {
    reset() {
      reach.clear()
      aims.clear()
      tracks.clear()
      rising.clear()
      springs.clear()
      count = 0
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
        else if (e.type === 'bonusUsed') {
          // The cure is seen on the plant: it springs upright.
          for (let k = 0; k < e.cured.length; k++) springs.set(e.cured[k]!, -1)
        } else if (e.type === 'hit') {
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
        let spring = 1
        if (springs.size > 0 && springs.has(plant.id)) {
          // The tick of the cure is the first frame that sees it (events come in before the draw).
          let from = springs.get(plant.id)!
          if (from < 0) springs.set(plant.id, (from = world.tick))
          const share = (world.tick - from) / popTicks
          if (share >= 1) springs.delete(plant.id)
          else spring = 1 + (popScale(share) - 1) / 2
        }
        // The strip of ready-made frames is the wall at tier 1; any other tier is drawn live.
        if (
          plant.kind === 'bramblet' &&
          plant.tier === 1 &&
          plantPose.pop >= 1 &&
          plantPose.rooting <= 0 &&
          plantPose.wilt <= 0 &&
          plantPose.haste <= 0 &&
          spring === 1
        ) {
          const p = gridToScreen(cam, plant.x + 0.5, plant.y + 0.5)
          if (walls.draw(ctx, p.x, p.y, cam.cell, dpr, plantPose.t)) continue
        }
        enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5, spring)
        drawPlant(ctx, plant.kind, plantPose)
        ctx.restore()
      }
      // A plant sold while its pip popped is forgotten once the set outgrows the field.
      if (rising.size > world.plants.length) {
        for (const id of rising) if (!world.plants.some((p) => p.id === id)) rising.delete(id)
      }
      if (springs.size > world.plants.length) {
        for (const id of springs.keys()) if (!world.plants.some((p) => p.id === id)) springs.delete(id)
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

    drawPlantMarks(ctx, world, cam, time, still, snips, struck) {
      const px = 1 / cam.cell
      for (let i = 0; i < world.plants.length; i++) {
        const plant = world.plants[i]!
        const hasted = plant.haste > 0
        const snipped = snips.length > 0 && snips.includes(plant.id)
        const crossed = !snipped && struck.length > 0 && struck.includes(plant.id)
        if (!hasted && !snipped && !crossed) continue
        enterCell(ctx, cam, plant.x + 0.5, plant.y + 0.5)
        if (hasted) {
          const share = plant.hasteTotal > 0 ? Math.min(1, plant.haste / plant.hasteTotal) : 1
          drawHasteDrops(ctx, px, share, time, still)
        }
        if (snipped || crossed) drawSnipMark(ctx, px, crossed)
        ctx.restore()
      }
    },

    drawInsects(ctx, world, cam, time, dt, still = false) {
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
      count = 0
      let marks = false
      // Laid out first: broad species first and small ones last, so an Aphid is never lost under a
      // Shield Bug. Within a species the world's own order (by id) holds, so nobody swaps places from one
      // frame to the next.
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
          let slot = laid[count]
          if (!slot) {
            slot = { insect, kind, size, x: 0, y: 0, angle: 0, scale: 0, r: 0, bar: 0 }
            laid.push(slot)
          }
          count++
          slot.insect = insect
          slot.kind = kind
          slot.size = size
          slot.x = p.x
          slot.y = p.y
          slot.angle = track.angle
          slot.scale = scale
          slot.r = INSECT_HALF_SPAN[kind] * size * scale
          slot.bar = barStrength(insect.maxHp, insect.hp, track.calm, oneHit)
          if (marked[kind] !== 0) marks = true
        }
      }
      // The cells of mud on the field this frame (a few zones at most; most frames have none).
      muddy.clear()
      for (let z = 0; z < world.zones.length; z++) {
        const zone = world.zones[z]!
        if (world.defs.bonuses[zone.bonus]?.effect.kind !== 'mud') continue
        for (let c = 0; c < zone.cells.length; c++) muddy.add(zone.cells[c]!)
      }
      // Under every body: the healer's reach and her threads, the stench's reach, the splashes of mud.
      if (marks || muddy.size > 0) underMarks(ctx, world, cam, time, still)
      for (let n = 0; n < count; n++) {
        const slot = laid[n]!
        const insect = slot.insect
        ctx.save()
        ctx.translate(slot.x, slot.y)
        ctx.rotate(slot.angle)
        ctx.scale(slot.scale, slot.scale)
        drawInsect(
          ctx,
          slot.kind,
          slot.size,
          fillInsectPose(insectPose, insect, time, cam, isLimping(world, insect)),
        )
        ctx.restore()

        const strength = slot.bar
        if (strength <= 0) continue
        // The stroke's round caps add half its width at each end, so the line itself is that much shorter.
        const wide = insectDefs[slot.kind].boss ? BOSS_BAR_SCALE : 1
        const length = Math.max(10, (0.14 + 0.36 * slot.size) * cam.cell * wide) - h
        const list = strength < 1 ? fading : solid
        list.push(
          slot.x - length / 2,
          slot.y - (INSECT_HALF_SPAN[slot.kind] * slot.size + 0.09) * cam.cell - h / 2,
          length,
          (length * insect.hp) / insect.maxHp,
        )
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

    drawnAt(id) {
      for (let n = 0; n < count; n++) {
        const slot = laid[n]!
        if (slot.insect.id !== id) continue
        drawn.id = id
        drawn.x = slot.x
        drawn.y = slot.y
        drawn.r = slot.r
        return drawn
      }
      return null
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
