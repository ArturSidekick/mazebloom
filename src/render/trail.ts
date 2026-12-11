/**
 * The trail: the exact route insects will take from each burrow, as chevrons marching toward the apple,
 * and the badge by each burrow with its number and step count. While a plant is being aimed the trail
 * shows the route as it WOULD be, and the badge shows "before > after".
 *
 * While a burr plant is aimed or selected the trail also says what it is worth: on each route that
 * passes through its reach, the stretch a burr stuck there would last for is strewn with husk specks
 * (so the place for the next Hitchburr is where they stop), and a line under the badge reads "burrs last
 * 16 of 23 cells": the burr's wear and the steps left on the route from where it would first stick.
 * The routes are the ones the insects will walk: world.routes for a standing plant, the previewed
 * ghost.check.routes for an aimed one (never world.flow, the grid before the placement). This holds
 * whether or not the trail shows: in a fight the shell hides it unless a plant is in hand, and a burr
 * plant selected there (to judge an upgrade, say) still strews its specks and says its line, over a
 * badge that then shows the burrow's number alone. view.showTrail hides the chevrons and step counts only.
 */
import { plantById } from '../sim/index.ts'
import type { World } from '../sim/types.ts'
import { drawBurr } from './art/index.ts'
import { hash01 } from './art/shared.ts'
import type { Camera } from './camera.ts'
import { cellCentreToScreen, gridToScreen, headingToScreenVector } from './camera.ts'
import {
  TAU,
  clampInto,
  crossPath,
  inkWidth,
  roundedRect,
  setFont,
  strokeInked,
  textWidth,
  type Ctx,
} from './draw.ts'
import { PALETTE } from './palette.ts'
import { MARK_STRIDE, marchAlong, polylineLength, routePolyline } from './shapes.ts'
import type { ViewState } from './types.ts'

/** Cells per second the chevrons march at. Slower than any insect, so it reads as a sign, not a bug. */
export const TRAIL_SPEED = 0.7

/** How strongly the trail shows while insects are walking it. */
export const TRAIL_BUSY_ALPHA = 0.45

/**
 * One look per burrow, told apart by rhythm and shape rather than colour: single chevrons, chevrons in
 * pairs, solid darts. A fourth burrow would reuse the first.
 */
export interface TrailStyle {
  /** Cells between marks (or between pairs). */
  spacing: number
  /** Cells between the two chevrons of a pair; 0 for single marks. */
  pair: number
  solid: boolean
}

export const TRAIL_STYLES: readonly TrailStyle[] = [
  { spacing: 0.5, pair: 0, solid: false },
  { spacing: 0.9, pair: 0.25, solid: false },
  { spacing: 0.62, pair: 0, solid: true },
]

/** Routes start this far from the burrow's centre and stop this far short of the apple's, in cells. */
const TRIM_START = 0.5
const TRIM_END = 0.5
/** Chevrons swing round a corner over this many cells either side of it. */
const CORNER = 0.32
/** A trail that joins another stops this many cells before the cell where they meet. */
const JOIN_GAP = 0.3

/**
 * Which steps of `route` some earlier route already takes (same cell, same direction): from there on the
 * two walk as one, so the later trail is drawn only up to where it joins. `seen` holds one flag per
 * cell and heading and is updated with this route's own steps; `bit` keeps separate books for trails
 * drawn as chevrons (1) and trails crossed out (2). Writes 1 or 0 per step into `shared`.
 */
export function markShared(
  route: readonly number[],
  cols: number,
  seen: Uint8Array,
  bit: number,
  shared: number[],
): void {
  shared.length = 0
  for (let k = 0; k + 1 < route.length; k++) {
    const d = route[k + 1]! - route[k]!
    const heading = d === 1 ? 1 : d === -1 ? 3 : d === cols ? 2 : 0
    const key = route[k]! * 4 + heading
    shared.push(seen[key]! & bit ? 1 : 0)
    seen[key] = seen[key]! | bit
  }
}

/**
 * What a burrow's badge says about its route: the current step count, and the count after the aimed
 * placement when that differs (-1 = no preview or unchanged, -2 = the placement would cut it off).
 */
export function badgeCounts(
  current: readonly number[],
  preview: readonly (readonly number[] | null)[] | null,
  index: number,
): { steps: number; after: number } {
  const steps = current.length - 1
  if (!preview) return { steps, after: -1 }
  const next = preview[index]
  if (next === null || next === undefined) return { steps, after: -2 }
  return { steps, after: next.length - 1 === steps ? -1 : next.length - 1 }
}

/** The routes an aimed plant would leave, or null when nothing that changes the routes is being aimed. */
export function previewRoutes(view: ViewState): (number[] | null)[] | null {
  const ghost = view.ghost
  if (!ghost || ghost.kind !== 'plant' || ghost.grow) return null
  return ghost.check.routes
}

/** The first index of `route` whose cell is in `coverage` (the first cell an insect reaches there), or -1. */
export function firstCovered(route: readonly number[], coverage: readonly number[]): number {
  for (let i = 0; i < route.length; i++) if (coverage.includes(route[i]!)) return i
  return -1
}

/**
 * The words of a burr plant's line: its burr's wear `cells` (-1 = it never wears off) against the
 * `steps` left on the route from where it would first stick. When the route is shorter than the wear the
 * line says so the other way round ("9 of 16"): part of each burr is wasted there.
 */
export function burrLine(steps: number, cells: number): string {
  if (cells < 0) return `burrs last all ${steps} cells`
  if (steps >= cells) return `burrs last ${cells} of ${steps} cells`
  return `burrs last ${steps} of ${cells} cells`
}

/** What a burr plant is worth on the routes it would face; see burrWorth. */
export interface BurrWorth {
  /** Per entrance: the index of the route's first cell in reach, or -1 (no route, or out of reach). */
  first: number[]
  /** The route each entrance is judged on (the previewed one for a ghost); null when it has none. */
  routes: (readonly number[] | null)[]
  /** The burr's wear in cells, -1 when it never wears off. */
  cells: number
  /** The entrance whose route has the most steps left from there, or -1 when no route passes in reach. */
  best: number
  steps: number
}

/**
 * For each route that has a cell in `coverage`: the earliest such cell, and the steps left from it to the
 * apple. The badge shows the largest. `routes[i]` null = that entrance has no route (a refused preview).
 */
export function burrWorth(
  out: BurrWorth,
  routes: readonly (readonly number[] | null)[],
  coverage: readonly number[],
  cells: number,
): BurrWorth {
  out.first.length = 0
  out.routes.length = 0
  out.cells = cells
  out.best = -1
  out.steps = -1
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i] ?? null
    out.routes.push(route)
    const first = route ? firstCovered(route, coverage) : -1
    out.first.push(first)
    if (first < 0 || !route) continue
    const steps = route.length - 1 - first
    if (steps > out.steps) {
      out.steps = steps
      out.best = i
    }
  }
  return out
}

/** The cells of the stretch a burr stuck at route[first] would last for: first to first + cells, or the apple. */
export function burrStretchEnd(routeLength: number, first: number, cells: number): number {
  return cells < 0 ? routeLength - 1 : Math.min(routeLength - 1, first + cells)
}

export interface Trail {
  /**
   * The chevrons while view.showTrail; a burr plant's specks whenever one is aimed or selected. Call it
   * every frame, trail shown or not: it also works out the line drawBadges adds for a burr plant.
   * `selectedCoverage` is the selected plant's coverage, for that line.
   */
  draw(ctx: Ctx, world: World, view: ViewState, selectedCoverage?: readonly number[]): void
  /**
   * The numbered badge by each burrow; with the step count when the trail is showing, and the burr line
   * the last draw worked out.
   */
  drawBadges(ctx: Ctx, world: World, view: ViewState, width: number, height: number): void
}

export function createTrail(): Trail {
  const worth: BurrWorth = { first: [], routes: [], cells: -1, best: -1, steps: -1 }
  /** Whether `worth` speaks for this frame: a burr plant is aimed or selected and passes a route. */
  let burring = false
  /** The cell of the burr plant `worth` speaks for: its line keeps off the marks round it. */
  let burrCell = -1

  /**
   * Works out `worth` for the burr plant aimed or selected, if there is one: the aimed one first (its
   * tier 1 and its previewed routes), else the selected one (its tier and world.routes).
   */
  function judgeBurr(world: World, view: ViewState, selectedCoverage: readonly number[]): boolean {
    const ghost = view.ghost
    if (ghost && ghost.kind === 'plant') {
      const attack = world.defs.plants[ghost.plant]?.tiers[0]?.attack
      if (!attack || attack.kind !== 'burr') return false
      // A grow leaves the routes as they are; a placement is judged on the routes it would leave.
      const routes = ghost.grow ? world.routes : ghost.check.routes
      if (!routes) return false
      burrWorth(worth, routes, ghost.coverage, attack.cells ?? -1)
      burrCell = ghost.y * world.cols + ghost.x
      return worth.best >= 0
    }
    if (view.selectedPlant < 0) return false
    const plant = plantById(world, view.selectedPlant)
    if (!plant) return false
    const attack = world.defs.plants[plant.kind]?.tiers[plant.tier - 1]?.attack
    if (!attack || attack.kind !== 'burr') return false
    burrWorth(worth, world.routes, selectedCoverage, attack.cells ?? -1)
    burrCell = plant.y * world.cols + plant.x
    return worth.best >= 0
  }

  /** Husk specks over each route's stretch: where a burr stuck there would still be biting. */
  function drawSpecks(ctx: Ctx, world: World, cam: Camera): void {
    const r = Math.max(1.6, 0.045 * cam.cell)
    ctx.beginPath()
    for (let i = 0; i < worth.routes.length; i++) {
      const route = worth.routes[i]
      const first = worth.first[i]!
      if (!route || first < 0) continue
      const end = burrStretchEnd(route.length, first, worth.cells)
      for (let k = first; k <= end; k++) {
        const cell = route[k]!
        const x = cell % world.cols
        const y = (cell - x) / world.cols
        // Three specks a cell, strewn the same way every frame: a cell is a cell's worth of wear.
        for (let j = 0; j < 3; j++) {
          const p = gridToScreen(
            cam,
            x + 0.2 + 0.6 * hash01(cell, j * 2),
            y + 0.2 + 0.6 * hash01(cell, j * 2 + 1),
          )
          ctx.moveTo(p.x + r, p.y)
          ctx.ellipse(p.x, p.y, r, r * 0.65, hash01(cell, j + 9) * TAU, 0, TAU)
        }
      }
    }
    ctx.fillStyle = PALETTE.burr
    ctx.fill()
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = Math.max(0.8, inkWidth(cam) * 0.3)
    ctx.stroke()
  }

  const points: number[] = []
  const marks: number[] = []
  const shared: number[] = []
  let seen = new Uint8Array(0)
  // Where grid east and grid south point on screen, as unit vectors; asked of the camera every frame.
  let eastX = 1
  let eastY = 0
  let southX = 0
  let southY = 1

  /** Adds one chevron (or dart) at screen (x, y) pointing along the unit vector (dx, dy) to the current path. */
  function mark(ctx: Ctx, x: number, y: number, dx: number, dy: number, half: number, solid: boolean): void {
    const depth = half * 0.95
    const thick = half * 0.8
    const front = (depth + thick) / 2
    if (solid) {
      ctx.moveTo(x + dx * front, y + dy * front)
      ctx.lineTo(x - dx * front - dy * half, y - dy * front + dx * half)
      ctx.lineTo(x - dx * front * 0.45, y - dy * front * 0.45)
      ctx.lineTo(x - dx * front + dy * half, y - dy * front - dx * half)
    } else {
      const wing = front - depth
      const back = wing - thick
      ctx.moveTo(x + dx * front, y + dy * front)
      ctx.lineTo(x + dx * wing - dy * half, y + dy * wing + dx * half)
      ctx.lineTo(x + dx * back - dy * half, y + dy * back + dx * half)
      ctx.lineTo(x + dx * (front - thick), y + dy * (front - thick))
      ctx.lineTo(x + dx * back + dy * half, y + dy * back - dx * half)
      ctx.lineTo(x + dx * wing + dy * half, y + dy * wing - dx * half)
    }
    ctx.closePath()
  }

  /** Adds the marks left in `marks` to the current path, skipping steps another trail already shows. */
  function addMarks(ctx: Ctx, cam: Camera, count: number, half: number, solid: boolean): void {
    for (let k = 0; k < count; k++) {
      const m = k * MARK_STRIDE
      const segment = marks[m + 4]!
      if (shared[segment]) continue
      // Stop a little short of the cell where this trail joins another, whose own marks are there.
      if (shared[segment + 1]) {
        const ex = points[segment * 2 + 2]!
        const ey = points[segment * 2 + 3]!
        if (Math.abs(marks[m]! - ex) + Math.abs(marks[m + 1]! - ey) < JOIN_GAP) continue
      }
      const p = gridToScreen(cam, marks[m]!, marks[m + 1]!)
      // A grid direction on screen: so much of grid east, so much of grid south.
      const gx = marks[m + 2]!
      const gy = marks[m + 3]!
      mark(ctx, p.x, p.y, gx * eastX + gy * southX, gx * eastY + gy * southY, half, solid)
    }
  }

  return {
    draw(ctx, world, view, selectedCoverage = []) {
      const cam = view.camera
      // Judged whether or not the trail shows: in a fight the trail is hidden unless a plant is in hand,
      // and a burr plant selected then still says what it is worth (its specks and its line).
      burring = judgeBurr(world, view, selectedCoverage)
      if (!view.showTrail) {
        if (burring) {
          ctx.save()
          drawSpecks(ctx, world, cam)
          ctx.restore()
        }
        return
      }
      const preview = previewRoutes(view)
      const lanes = world.routes.length
      const east = headingToScreenVector(cam, 1)
      const south = headingToScreenVector(cam, 2)
      eastX = east.x
      eastY = east.y
      southX = south.x
      southY = south.y
      if (seen.length < world.cols * world.rows * 4) seen = new Uint8Array(world.cols * world.rows * 4)
      else seen.fill(0)
      const edge = Math.max(1.2, inkWidth(cam) * 0.6)
      const half = 0.15 * cam.cell

      ctx.save()
      ctx.lineJoin = 'round'
      // While insects walk it they show the route themselves, and bright marks under a crowd make
      // every bug harder to pick out: the trail steps back, unless a placement is being previewed.
      if (world.insects.length > 0 && !preview) ctx.globalAlpha = TRAIL_BUSY_ALPHA
      for (let i = 0; i < lanes; i++) {
        const current = world.routes[i]!
        const next = preview ? preview[i] : current
        const cut = next === null || next === undefined
        const route = cut ? current : next
        if (route.length < 2) continue
        const n = routePolyline(route, world.cols, points)
        const end = polylineLength(points, n) - TRIM_END
        markShared(route, world.cols, seen, cut ? 2 : 1, shared)

        if (cut) {
          // This burrow would be walled in: its present route, crossed out. Still, so it reads as a stop.
          const count = marchAlong(points, n, 0.5, 0, TRIM_START, end, 0, marks)
          ctx.beginPath()
          for (let k = 0; k < count; k++) {
            if (shared[marks[k * MARK_STRIDE + 4]!]) continue
            const p = gridToScreen(cam, marks[k * MARK_STRIDE]!, marks[k * MARK_STRIDE + 1]!)
            crossPath(ctx, p.x, p.y, half * 0.7)
          }
          strokeInked(ctx, PALETTE.danger, Math.max(2, half * 0.4), edge)
          continue
        }

        const style = TRAIL_STYLES[i % TRAIL_STYLES.length]!
        const travel = view.reducedMotion ? 0 : view.time * TRAIL_SPEED
        ctx.beginPath()
        const first = travel % style.spacing
        addMarks(
          ctx,
          cam,
          marchAlong(points, n, style.spacing, first, TRIM_START, end, CORNER, marks),
          half,
          style.solid,
        )
        if (style.pair > 0) {
          const second = (travel + style.pair) % style.spacing
          addMarks(
            ctx,
            cam,
            marchAlong(points, n, style.spacing, second, TRIM_START, end, CORNER, marks),
            half,
            false,
          )
        }
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = edge * 2
        ctx.stroke()
        ctx.fillStyle = PALETTE.sprout
        ctx.fill()
      }
      if (burring) {
        // The specks are the burr's, not the trail's: drawn whole even while the trail steps back.
        ctx.globalAlpha = 1
        drawSpecks(ctx, world, cam)
      }
      ctx.restore()
    },

    drawBadges(ctx, world, view, width, height) {
      const cam = view.camera
      const preview = view.showTrail ? previewRoutes(view) : null
      const burrBest = burring ? worth.best : -1
      const h = Math.max(17, Math.min(30, 0.46 * cam.cell))
      const size = h * 0.64
      const ink = Math.max(1.5, h * 0.09)
      ctx.save()
      for (let i = 0; i < world.entranceCells.length; i++) {
        const counts = badgeCounts(world.routes[i] ?? [], preview, i)
        const before = view.showTrail && counts.steps > 0 ? String(counts.steps) : ''
        const after = counts.after >= 0 ? String(counts.after) : ''
        const arrow = before !== '' && counts.after !== -1
        // Layout, left to right: the burrow's number on an ink disc, the count, an arrow, the new count.
        const pad = h * 0.26
        const arrowW = h * 0.62
        let w = h
        if (before !== '') w += textWidth(before, size) + pad * 1.6
        if (arrow) w += arrowW + (after !== '' ? textWidth(after, size) : h * 0.5) + pad * 0.6

        // Behind the burrow on the bed's edge when it opens up or down the screen; otherwise above it.
        const c = cellCentreToScreen(cam, world.entranceCells[i]!)
        const v = headingToScreenVector(cam, world.entranceHeadings[i]!)
        let x = c.x
        let y = c.y - v.y * 0.5 * cam.cell
        if (v.y === 0) {
          x = c.x - v.x * (0.5 * cam.cell + h * 0.3) + (v.x * w) / 2
          y = c.y - 0.5 * cam.cell
        }
        x = clampInto(x, w / 2, width)
        y = clampInto(y, h / 2, height)
        const left = x - w / 2

        ctx.beginPath()
        roundedRect(ctx, left, y - h / 2, w, h, h / 2)
        ctx.fillStyle = PALETTE.cream
        ctx.fill()
        ctx.strokeStyle = PALETTE.ink
        ctx.lineWidth = ink
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(left + h / 2, y, h / 2, 0, TAU)
        ctx.fillStyle = PALETTE.ink
        ctx.fill()
        setFont(ctx, size)
        ctx.fillStyle = PALETTE.cream
        ctx.fillText(String(i + 1), left + h / 2, y + size * 0.04)

        let cursor = left + h + pad * 0.6
        ctx.fillStyle = PALETTE.ink
        if (before !== '') {
          const tw = textWidth(before, size)
          ctx.fillText(before, cursor + tw / 2, y + size * 0.04)
          cursor += tw + pad * 0.5
        }
        if (arrow) {
          // A small solid arrowhead: "becomes".
          const ax = cursor + arrowW / 2
          ctx.beginPath()
          ctx.moveTo(ax - h * 0.14, y - h * 0.2)
          ctx.lineTo(ax + h * 0.16, y)
          ctx.lineTo(ax - h * 0.14, y + h * 0.2)
          ctx.closePath()
          ctx.fillStyle = PALETTE.inkSoft
          ctx.fill()
          cursor += arrowW
          if (after !== '') {
            const tw = textWidth(after, size)
            ctx.fillStyle = PALETTE.ink
            ctx.fillText(after, cursor + tw / 2, y + size * 0.04)
          } else {
            ctx.beginPath()
            crossPath(ctx, cursor + h * 0.22, y, h * 0.17)
            ctx.strokeStyle = PALETTE.danger
            ctx.lineWidth = Math.max(2, h * 0.13)
            ctx.lineCap = 'round'
            ctx.stroke()
          }
        }
        if (i === burrBest) {
          const burrow = cellCentreToScreen(cam, world.entranceCells[i]!)
          const badge = { left, top: y - h / 2, width: w, height: h }
          // The plant it speaks for, with its ghost's bracket or its selection ring round it.
          const plant = cellCentreToScreen(cam, burrCell)
          const mark = 0.65 * cam.cell
          const marks = { left: plant.x - mark, top: plant.y - mark, width: 2 * mark, height: 2 * mark }
          const room = { cell: cam.cell, width, height, bed: bedOnScreen(cam), marks }
          burrPill(ctx, burrLine(worth.steps, worth.cells), badge, burrow, room)
        }
      }
      ctx.restore()
    },
  }
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** The bed's box on the screen (the grid's corners, on a turned board too). */
function bedOnScreen(cam: Camera): Box {
  const a = gridToScreen(cam, 0, 0)
  const b = gridToScreen(cam, cam.cols, cam.rows)
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
}

/** What the burr line must keep to: the canvas, the bed's width, and the marks round its plant. */
interface PillRoom {
  cell: number
  width: number
  height: number
  bed: Box
  marks: Box
}

/**
 * The burr plant's line, on a paper pill by the badge it speaks for, with a burr drawn at its start so
 * it is read as the burr's own words. The badge sits on the burrow's outer side, so the pill goes on the
 * badge's far side from the burrow: put the other way it would cover the very burrow it speaks for.
 * Where that side has no room on the canvas it goes level with the badge, beside it, and only then on
 * the burrow's side; never on the burrow or the badge while any of those has room.
 * Found in review: by a burrow on the bed's edge the pill, centred on its badge, ran off the bed onto the
 * grass, and the aimed plant's bracket or the selected one's ring cut through its last word. So each
 * place is tried first within the bed's width and clear of the plant's marks, then clear of the marks
 * alone, and only then as before.
 */
function burrPill(
  ctx: Ctx,
  text: string,
  badge: Box,
  burrow: { x: number; y: number },
  room: PillRoom,
): void {
  const { cell, width, height, bed, marks } = room
  const ph = badge.height * 0.82
  const size = ph * 0.6
  const pad = ph * 0.35
  const w = ph + textWidth(text, size) * 0.92 + pad * 1.4
  const badgeX = badge.left + badge.width / 2
  const badgeY = badge.top + badge.height / 2
  const gap = 2
  const out = badgeY <= burrow.y ? -1 : 1
  const level = clampInto(badgeX, w / 2, width) - w / 2
  // Level with the badge's middle, but within the bed's width where the bed is wide enough.
  const inBed =
    w <= bed.width ? Math.max(bed.left, Math.min(bed.left + bed.width - w, badgeX - w / 2)) : level
  const away = badgeY + out * (badge.height / 2 + gap + ph / 2)
  const toward = badgeY - out * (badge.height / 2 + gap + ph / 2)
  const right = badge.left + badge.width + gap * 3
  const left = badge.left - gap * 3 - w
  // Where the pill may go, in order of preference: [left, middle y].
  const spots: [number, number][] = [
    [level, away],
    [right, badgeY],
    [left, badgeY],
    [level, toward],
  ]
  const apart = (a: Box, b: Box): boolean =>
    a.left + a.width <= b.left ||
    b.left + b.width <= a.left ||
    a.top + a.height <= b.top ||
    b.top + b.height <= a.top
  const hole = { left: burrow.x - cell / 2, top: burrow.y - cell / 2, width: cell, height: cell }
  // clampInto keeps this much off the canvas's edge: a spot closer than that would be pushed back in,
  // onto the badge.
  const edge = 3
  const fits = ([l, cy]: [number, number]): boolean => {
    const box = { left: l, top: cy - ph / 2, width: w, height: ph }
    return (
      l >= edge &&
      l + w <= width - edge &&
      box.top >= edge &&
      box.top + ph <= height - edge &&
      apart(box, hole) &&
      apart(box, badge)
    )
  }
  const clear = ([l, cy]: [number, number]): boolean =>
    fits([l, cy]) && apart({ left: l, top: cy - ph / 2, width: w, height: ph }, marks)
  const onBed = ([l]: [number, number]): boolean => l >= bed.left - 0.5 && l + w <= bed.left + bed.width + 0.5
  // Where the plant stands right by its burrow: further out than its marks, or beside the badge past them.
  // Beside it comes last: on the desktop the selection's card floats there, over the canvas.
  const beyond =
    out < 0
      ? Math.min(away, marks.top - gap * 3 - ph / 2)
      : Math.max(away, marks.top + marks.height + gap * 3 + ph / 2)
  const past = Math.max(right, marks.left + marks.width + gap * 3)
  const tidy: [number, number][] = [
    [inBed, away],
    [right, badgeY],
    [left, badgeY],
    [inBed, beyond],
    [past, badgeY],
    [inBed, toward],
  ]
  const [x, middle] =
    tidy.find((spot) => onBed(spot) && clear(spot)) ?? spots.find(clear) ?? spots.find(fits) ?? spots[0]!
  const y = clampInto(middle, ph / 2, height)
  ctx.beginPath()
  roundedRect(ctx, x, y - ph / 2, w, ph, ph / 2)
  ctx.fillStyle = PALETTE.cream
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(1.2, ph * 0.08)
  ctx.stroke()
  ctx.save()
  ctx.translate(x + ph * 0.55, y)
  ctx.scale(ph, ph)
  drawBurr(ctx, 1 / ph, 1)
  ctx.restore()
  setFont(ctx, size)
  ctx.textAlign = 'left'
  ctx.fillStyle = PALETTE.ink
  ctx.fillText(text, x + ph + pad * 0.4, y + size * 0.04)
  ctx.textAlign = 'center'
}
