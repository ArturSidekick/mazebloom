/**
 * Reading the marks of slice 2 off a traced frame of the field (helpers.ts, traceField): the scissors, a
 * wilted plant and its timer ring, a haste's droplets, mud, the stench's dotted ring, a Nurse's threads,
 * a charge's rails and the ring round a marked insect. Each is found by the calls its drawing makes
 * (src/render/art/props.ts, src/render/entities.ts, src/render/ghost.ts), never by a guess at pixels, and
 * placed on the grid through the hook's cell centres, so it holds on a board turned for a portrait screen.
 *
 * And the same game played headless (the sim is deterministic): a mechanic spec plays its fixture here
 * first, to know on which tick a cut, a death or a charge falls, and then stops the browser on that tick.
 */
import { createWorld } from '../src/game/testkit.ts'
import { INSECT_ACCENT, PALETTE } from '../src/render/palette.ts'
import { step } from '../src/sim/index.ts'
import type { Command, InsectId, LevelDef, World } from '../src/sim/types.ts'
import type { Point, Traced } from './helpers.ts'

const TAU = Math.PI * 2

const is = (colour: string, wanted: string): boolean => colour.toLowerCase() === wanted.toLowerCase()

type Fill = Extract<Traced, { kind: 'fill' }>
type Arc = Extract<Traced, { kind: 'arc' }>

/** Where every fill in `colour` was made: the origin of the frame it was drawn in. */
export function fills(frame: Traced[], colour: string): Point[] {
  return frame
    .filter((c): c is Fill => c.kind === 'fill' && is(c.colour, colour))
    .map((c) => ({ x: c.x, y: c.y }))
}

/**
 * The cells of plants drawn drooping: a wilted plant is drawn in the wilt's dry green where a fresh one
 * has its leaf green, so a cell with the one and none of the other. (A cured plant can still shed its dry
 * leaf for a moment, drawn in the wilt's green beside its fresh leaves: that is no droop.)
 */
export function drooping(frame: Traced[], toGrid: (p: Point) => Point): string[] {
  const dry = new Set(fills(frame, PALETTE.wilt).map((p) => cellKey(toGrid, p)))
  for (const p of fills(frame, PALETTE.leaf)) dry.delete(cellKey(toGrid, p))
  return [...dry].sort()
}

/** Where bugs of `kind` were drawn: each body is filled in its species' accent, in the bug's own frame. */
export function bodies(frame: Traced[], kind: InsectId): Point[] {
  return fills(frame, INSECT_ACCENT[kind])
}

/** The pivots of the scissors on the field: a cream pivot dot after the blades and the finger rings. */
export function scissors(frame: Traced[]): Point[] {
  const found: Point[] = []
  for (let i = 3; i < frame.length; i++) {
    const dot = frame[i]!
    const pivot = frame[i - 1]!
    const rings = frame[i - 2]!
    const ringsInk = frame[i - 3]!
    if (dot.kind !== 'fill' || !is(dot.colour, PALETTE.cream) || pivot.kind !== 'arc') continue
    if (rings.kind !== 'stroke' || !is(rings.colour, PALETTE.cream)) continue
    if (ringsInk.kind !== 'stroke' || !is(ringsInk.colour, PALETTE.ink)) continue
    found.push({ x: pivot.x, y: pivot.y })
  }
  return found
}

/**
 * The timer rings of wilted plants: the arc of what is left, stroked in ink and then in the wilt's
 * colour, and the share of a full turn it still covers.
 */
export function timerRings(frame: Traced[]): { x: number; y: number; r: number; share: number }[] {
  const found: { x: number; y: number; r: number; share: number }[] = []
  for (let i = 0; i + 2 < frame.length; i++) {
    const arc = frame[i]!
    const ink = frame[i + 1]!
    const wilt = frame[i + 2]!
    if (arc.kind !== 'arc' || ink.kind !== 'stroke' || !is(ink.colour, PALETTE.ink)) continue
    if (wilt.kind !== 'stroke' || !is(wilt.colour, PALETTE.wilt)) continue
    found.push({ x: arc.x, y: arc.y, r: arc.r, share: (arc.to - arc.from) / TAU })
  }
  return found
}

/** The arcs of a path stroked twice, ink then `colour` (both dashed when `dashed`), just before index i. */
function arcsBefore(frame: Traced[], i: number): Arc[] {
  const arcs: Arc[] = []
  for (let k = i; k >= 0; k--) {
    const c = frame[k]!
    if (c.kind === 'arc') arcs.push(c)
    else if (c.kind !== 'move') break
  }
  return arcs
}

/** The dotted rings of stench: arcs stroked dashed in ink and then dashed in the wilt's colour. */
export function stenchRings(frame: Traced[]): Arc[] {
  const found: Arc[] = []
  for (let i = 2; i < frame.length; i++) {
    const wilt = frame[i]!
    const ink = frame[i - 1]!
    if (wilt.kind !== 'stroke' || !is(wilt.colour, PALETTE.wilt) || !wilt.dashed) continue
    if (ink.kind !== 'stroke' || !is(ink.colour, PALETTE.ink) || !ink.dashed) continue
    found.push(...arcsBefore(frame, i - 2))
  }
  return found
}

/**
 * A Nurse's threads in one frame: the curves stroked in ink and then in leaf green, and the cream beads
 * that end them, one bead a thread. Null when no healer's threads were drawn at all.
 */
export function threads(frame: Traced[]): { curves: number; beads: Point[] } | null {
  for (let i = 2; i < frame.length; i++) {
    const green = frame[i]!
    const ink = frame[i - 1]!
    if (green.kind !== 'stroke' || !is(green.colour, PALETTE.leafLight)) continue
    if (ink.kind !== 'stroke' || !is(ink.colour, PALETTE.ink)) continue
    let curves = 0
    for (let k = i - 2; k >= 0; k--) {
      const c = frame[k]!
      if (c.kind === 'curve') curves++
      else if (c.kind !== 'move') break
    }
    const beads: Point[] = []
    for (let k = i + 1; k < frame.length; k++) {
      const c = frame[k]!
      if (c.kind === 'arc') beads.push({ x: c.x, y: c.y })
      else if (c.kind === 'fill' && is(c.colour, PALETTE.cream)) break
      else if (c.kind !== 'move') {
        beads.length = 0
        break
      }
    }
    return { curves, beads }
  }
  return null
}

/**
 * The rings round a marked insect (the one a strike would take, or the boss the HUD names): four
 * quarter arcs less a gap, stroked in ink and then in cream. Their centre and radius.
 */
export function markRings(frame: Traced[]): { x: number; y: number; r: number }[] {
  const found: { x: number; y: number; r: number }[] = []
  for (let i = 2; i < frame.length; i++) {
    const cream = frame[i]!
    const ink = frame[i - 1]!
    if (cream.kind !== 'stroke' || !is(cream.colour, PALETTE.cream)) continue
    if (ink.kind !== 'stroke' || !is(ink.colour, PALETTE.ink)) continue
    const arcs = arcsBefore(frame, i - 2)
    if (arcs.length !== 4) continue
    if (!arcs.every((a) => Math.abs(a.to - a.from - (TAU / 4 - 0.5)) < 0.01)) continue
    found.push({ x: arcs[0]!.x, y: arcs[0]!.y, r: arcs[0]!.r })
  }
  return found
}

/** A charge's rails: two bars along the straight, ink under cream, each a move and a line. */
export function rails(frame: Traced[]): { from: Point; to: Point }[][] {
  const found: { from: Point; to: Point }[][] = []
  for (let i = 5; i < frame.length; i++) {
    const cream = frame[i]!
    const ink = frame[i - 1]!
    if (cream.kind !== 'stroke' || !is(cream.colour, PALETTE.cream)) continue
    if (ink.kind !== 'stroke' || !is(ink.colour, PALETTE.ink)) continue
    const path = frame.slice(i - 5, i - 1)
    if (path.map((c) => c.kind).join() !== 'move,line,move,line') continue
    const [a, b, c, d] = path as Point[]
    found.push([
      { from: a!, to: b! },
      { from: c!, to: d! },
    ])
  }
  return found
}

/** The cell a point lies in, "x,y", through the grid's inverse (gridOnScreen().toGrid). */
export function cellKey(toGrid: (p: Point) => Point, p: Point): string {
  const g = toGrid(p)
  return `${Math.floor(g.x)},${Math.floor(g.y)}`
}

/**
 * Plays `level` headless on the fixtures from tick 0: before step t the commands of `script[t]` are
 * given (so the browser gives them when it stands at tick t), and `watch` sees the world after every
 * step with that step's events. Stops after `ticks` steps or when the level ends.
 */
export function playHeadless(
  level: LevelDef,
  script: Record<number, Command[]>,
  ticks: number,
  watch: (world: World) => void = () => {},
): World {
  const world = createWorld(level, 1)
  for (let t = 0; t < ticks && world.phase !== 'won' && world.phase !== 'lost'; t++) {
    step(world, script[t] ?? [])
    watch(world)
    world.events.length = 0
  }
  return world
}
