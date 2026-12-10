/**
 * The trail: the exact route insects will take from each burrow, as chevrons marching toward the apple,
 * and the badge by each burrow with its number and step count. While a plant is being aimed the trail
 * shows the route as it WOULD be, and the badge shows "before > after".
 */
import type { World } from '../sim/types.ts'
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

export interface Trail {
  draw(ctx: Ctx, world: World, view: ViewState): void
  /** The numbered badge by each burrow; with the step count when the trail is showing. */
  drawBadges(ctx: Ctx, world: World, view: ViewState, width: number, height: number): void
}

export function createTrail(): Trail {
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
    draw(ctx, world, view) {
      const cam = view.camera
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
      ctx.restore()
    },

    drawBadges(ctx, world, view, width, height) {
      const cam = view.camera
      const preview = view.showTrail ? previewRoutes(view) : null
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
      }
      ctx.restore()
    },
  }
}
