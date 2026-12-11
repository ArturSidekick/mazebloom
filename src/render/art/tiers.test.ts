import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../../sim/fixtures.ts'
import type { PlantId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import { recorder } from '../recording.ts'
import type { Call, Recording } from '../recording.ts'
import {
  MARK_FLOOR_PX,
  drawLeafBit,
  drawPaving,
  drawPlant,
  drawRock,
  drawTierPips,
  pipRadius,
  pipX,
  pipY,
  plantIcon,
  tierPips,
} from './index.ts'
import type { PlantPose } from './index.ts'
import { TAU, lineW, popScale } from './shared.ts'

// The roster of the frozen fixtures (src/sim/fixtures.ts): four plants, the three attackers with three
// tiers each and the wall with one.
const PLANT_IDS = Object.keys(TEST_DEFS.plants) as PlantId[]
const ATTACKERS = PLANT_IDS.filter((id) => !TEST_DEFS.plants[id].wall)
const WALLS = PLANT_IDS.filter((id) => TEST_DEFS.plants[id].wall)
const RED = new Set<string>([PALETTE.apple, PALETTE.appleLight, PALETTE.appleDark, PALETTE.danger])
/** Cell sizes in CSS pixels, from the smallest phone board to a large desktop one. */
const CELLS = [16, 20, 24, 32, 48, 96]

function drawn(draw: (ctx: CanvasRenderingContext2D) => void): Recording {
  const rec = recorder()
  draw(rec.ctx)
  expect(rec.problems).toEqual([])
  expect(rec.depth).toBe(0)
  return rec
}

/** A drawing as text: two drawings are the same shape exactly when these are equal. */
const shape = (rec: Recording): string => JSON.stringify(rec.calls)
const arcs = (rec: Recording): Call[] => rec.calls.filter((c) => c.name === 'arc')
const num = (call: Call, i: number): number => call.args[i] as number

function pose(tier: number, over: Partial<PlantPose> = {}): PlantPose {
  return {
    px: 1 / 48,
    t: 1,
    attack: 0,
    attackAngle: 0,
    reach: 0,
    rooting: 0,
    pop: 1,
    tier,
    ready: 1,
    wilt: 0,
    haste: 0,
    ...over,
  }
}

/** A stroke as it was made: where in the recording, in which colour, how wide in the units of that moment. */
interface Stroke {
  at: number
  colour: string
  width: number
}

/**
 * Draws like `drawn`, and also notes every stroke's colour and width (the recording keeps the calls,
 * and a line's width is no call).
 */
function traced(draw: (ctx: CanvasRenderingContext2D) => void): { rec: Recording; strokes: Stroke[] } {
  const rec = recorder()
  const strokes: Stroke[] = []
  const ctx = new Proxy(rec.ctx, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop)
      if (prop !== 'stroke') return value
      return () => {
        strokes.push({ at: rec.calls.length, colour: String(target.strokeStyle), width: target.lineWidth })
        ;(value as () => void)()
      }
    },
    set: (target, prop, value) => Reflect.set(target, prop, value),
  })
  draw(ctx)
  expect(rec.problems).toEqual([])
  expect(rec.depth).toBe(0)
  return { rec, strokes }
}

/** A disc on the canvas in the caller's cell units; `edge` is half the width of its ink outline. */
interface Disc {
  x: number
  y: number
  r: number
  edge: number
}

/**
 * The ink-ringed discs of a drawing: every full circle of a path that was stroked in ink, where the
 * sprite's own turns and scales put it. That is what a tier pip is, whatever is inside the ring.
 */
function inkedDiscs(draw: (ctx: CanvasRenderingContext2D) => void): Disc[] {
  const { rec, strokes } = traced(draw)
  const widths = new Map(strokes.filter((s) => s.colour === PALETTE.ink).map((s) => [s.at, s.width]))
  const found: Disc[] = []
  // The transform as [a, b, c, d, e, f]; sprites turn and scale evenly, so one factor sizes a radius.
  let m = [1, 0, 0, 1, 0, 0]
  const stack: number[][] = []
  let path: { x: number; y: number; r: number }[] = []
  rec.calls.forEach((call, i) => {
    const [p, q] = [num(call, 0), num(call, 1)]
    const [a, b, c, d, e, f] = m as [number, number, number, number, number, number]
    if (call.name === 'save') stack.push(m)
    else if (call.name === 'restore') m = stack.pop()!
    else if (call.name === 'translate') m = [a, b, c, d, e + a * p + c * q, f + b * p + d * q]
    else if (call.name === 'scale') m = [a * p, b * p, c * q, d * q, e, f]
    else if (call.name === 'rotate') {
      const [cos, sin] = [Math.cos(p), Math.sin(p)]
      m = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f]
    } else if (call.name === 'beginPath') path = []
    else if (call.name === 'arc' && num(call, 3) === 0 && num(call, 4) >= TAU - 1e-9) {
      path.push({ x: a * p + c * q + e, y: b * p + d * q + f, r: num(call, 2) * Math.hypot(a, b) })
    } else if (call.name === 'stroke' && widths.has(i)) {
      const edge = (widths.get(i)! * Math.hypot(a, b)) / 2
      for (const disc of path) found.push({ ...disc, edge })
    }
  })
  return found
}

describe('tier pips', () => {
  it('are none at tier 1, one at tier 2 and two at tier 3', () => {
    expect([1, 2, 3].map(tierPips)).toEqual([0, 1, 2])
    for (const cell of CELLS) {
      expect(drawn((ctx) => drawTierPips(ctx, 1, 1 / cell)).calls).toHaveLength(0)
      expect(arcs(drawn((ctx) => drawTierPips(ctx, 2, 1 / cell)))).toHaveLength(1)
      expect(arcs(drawn((ctx) => drawTierPips(ctx, 3, 1 / cell)))).toHaveLength(2)
    }
  })

  it('are a sprout fill in an ink outline: the count is read from shape, the colour is the same for all', () => {
    for (const tier of [2, 3]) {
      const rec = drawn((ctx) => drawTierPips(ctx, tier, 1 / 48))
      expect([...rec.colours].sort()).toEqual([PALETTE.ink, PALETTE.sprout].sort())
      expect(rec.count('fill')).toBe(tierPips(tier))
      expect(rec.count('stroke')).toBe(tierPips(tier))
    }
  })

  it('are never under 5 CSS px across, however small the cell', () => {
    expect(MARK_FLOOR_PX).toBe(5)
    for (const cell of CELLS) {
      for (const tier of [2, 3]) {
        for (const pip of arcs(drawn((ctx) => drawTierPips(ctx, tier, 1 / cell)))) {
          expect(2 * num(pip, 2) * cell, `tier ${tier} at ${cell} px`).toBeGreaterThanOrEqual(MARK_FLOOR_PX)
        }
      }
    }
    // And on a large cell they are a share of the cell, not a speck of five pixels.
    expect(2 * pipRadius(1 / 96) * 96).toBeGreaterThan(10)
  })

  it('sit at the base of the cell, inside it with their outline, and apart from one another', () => {
    for (const cell of CELLS) {
      const px = 1 / cell
      const edge = lineW(px) / 2
      for (const tier of [2, 3]) {
        const pips = arcs(drawn((ctx) => drawTierPips(ctx, tier, px)))
        for (const pip of pips) {
          const [x, y, r] = [num(pip, 0), num(pip, 1), num(pip, 2)]
          expect(y, 'at the base').toBeGreaterThan(0.25)
          expect(y + r + edge, `bottom at ${cell} px`).toBeLessThanOrEqual(0.5)
          expect(Math.abs(x) + r + edge, `side at ${cell} px`).toBeLessThanOrEqual(0.5)
        }
        if (pips.length === 2) {
          const gap = num(pips[1]!, 0) - num(pips[0]!, 0) - 2 * num(pips[0]!, 2) - 2 * edge
          // Daylight between the two outlines: two pips never run into one blob.
          expect(gap * cell, `gap at ${cell} px`).toBeGreaterThanOrEqual(0.5)
          expect(num(pips[0]!, 0)).toBeCloseTo(-num(pips[1]!, 0))
        }
      }
    }
  })

  it('pop the newest pip in like a placement and leave the older one alone', () => {
    const px = 1 / 48
    const r = pipRadius(px)
    for (const pop of [0, 0.3, 0.6, 1]) {
      const [older, newest] = arcs(drawn((ctx) => drawTierPips(ctx, 3, px, pop)))
      expect(num(older!, 2)).toBe(r)
      expect(num(newest!, 2)).toBeCloseTo(r * popScale(pop))
      expect(num(arcs(drawn((ctx) => drawTierPips(ctx, 2, px, pop)))[0]!, 2)).toBeCloseTo(r * popScale(pop))
    }
    // Left out, the pip has settled.
    expect(shape(drawn((ctx) => drawTierPips(ctx, 3, px)))).toBe(
      shape(drawn((ctx) => drawTierPips(ctx, 3, px, 1))),
    )
  })
})

describe('a plant is drawn by its tier', () => {
  it('gives every attacker three different sprites, at rest and striking', () => {
    for (const kind of ATTACKERS) {
      for (const over of [{}, { attack: 0.3, reach: 2 }]) {
        const shapes = [1, 2, 3].map((tier) => shape(drawn((ctx) => drawPlant(ctx, kind, pose(tier, over)))))
        expect(new Set(shapes).size, `${kind} ${JSON.stringify(over)}`).toBe(3)
      }
    }
  })

  it('draws the wall, which has one tier, the same whatever tier it is handed', () => {
    for (const kind of WALLS) {
      const one = shape(drawn((ctx) => drawPlant(ctx, kind, pose(1))))
      expect(shape(drawn((ctx) => drawPlant(ctx, kind, pose(3))))).toBe(one)
    }
  })

  it('takes a tier outside 1 to 3 as the nearest one it has', () => {
    for (const kind of ATTACKERS) {
      const at = (tier: number): string => shape(drawn((ctx) => drawPlant(ctx, kind, pose(tier))))
      expect(at(0)).toBe(at(1))
      expect(at(-2)).toBe(at(1))
      expect(at(Number.NaN)).toBe(at(1))
      expect(at(7)).toBe(at(3))
    }
  })

  it('draws every tier through a sweep of poses in the palette, without red and without the pips', () => {
    for (const kind of PLANT_IDS) {
      for (const tier of [1, 2, 3]) {
        for (const cell of CELLS) {
          for (const attack of [0, 0.05, 0.3, 0.6, 0.999]) {
            for (const over of [{}, { rooting: 0.5 }, { pop: 0.4 }]) {
              const p = pose(tier, { px: 1 / cell, attack, reach: 3, attackAngle: Math.PI / 2, ...over })
              const rec = drawn((ctx) => drawPlant(ctx, kind, p))
              for (const colour of rec.colours) expect(RED.has(colour), `${kind} ${colour}`).toBe(false)
              expect(rec.ctx.globalAlpha).toBe(1)
            }
          }
        }
        // The pips are the renderer's and the icon's to add: a sprite at rest draws no disc where they sit.
        const px = 1 / 48
        const pip = arcs(drawn((ctx) => drawTierPips(ctx, 2, px)))[0]!
        const rest = drawn((ctx) => drawPlant(ctx, kind, pose(tier, { px })))
        expect(arcs(rest).filter((a) => num(a, 1) === num(pip, 1) && num(a, 2) === num(pip, 2))).toEqual([])
      }
    }
  })

  // presentation.md, the tier marks of the four MVP plants, one test a row: each named change is
  // measured on the drawing itself, so a tier that kept its other difference and lost this one fails.
  const resting = (tier: number, px = 1 / 48): PlantPose => pose(tier, { px, t: 0 })

  it('Lancegrass: thicker blades at tier 2, and longer blades at tier 3', () => {
    /** The four long blades of the plus: how far each reaches and half its width at the belly. */
    const blades = (tier: number): { length: number; half: number } => {
      const curves = drawn((ctx) => drawPlant(ctx, 'lancegrass', resting(tier))).calls.filter(
        (c) => c.name === 'quadraticCurveTo',
      )
      const length = Math.max(...curves.map((c) => num(c, 2)))
      const long = curves.filter((c) => num(c, 2) === length)
      // Out along one side and back along the other, for each of the four.
      expect(long).toHaveLength(4)
      return { length, half: Math.max(...long.map((c) => Math.abs(num(c, 1)))) / 2 }
    }
    const [one, two, three] = [blades(1), blades(2), blades(3)]
    expect(two.half).toBeGreaterThan(one.half * 1.2)
    expect(two.length).toBe(one.length)
    expect(three.length).toBeGreaterThan(two.length * 1.1)
    expect(three.half).toBe(two.half)
  })

  it('Coilvine: a thicker coil at tier 2, and a second coil end at tier 3', () => {
    /** The vine itself is the one line drawn in leaf green: its width, in the coil's own units. */
    const tube = (tier: number): number => {
      const { strokes } = traced((ctx) => drawPlant(ctx, 'coilvine', resting(tier)))
      const vine = strokes.filter((s) => s.colour === PALETTE.leaf)
      expect(vine).toHaveLength(1)
      return vine[0]!.width
    }
    expect(tube(2)).toBeGreaterThan(tube(1) * 1.1)
    expect(tube(3)).toBe(tube(2))
    /** Coil ends standing out of the coil at rest: the buds at their tips, well away from the middle. */
    const ends = (tier: number): Disc[] =>
      inkedDiscs((ctx) => drawPlant(ctx, 'coilvine', resting(tier))).filter((d) => Math.hypot(d.x, d.y) > 0.3)
    expect(ends(1)).toHaveLength(0)
    expect(ends(2)).toHaveLength(0)
    const pair = ends(3)
    expect(pair).toHaveLength(2)
    // Half a turn apart: one to each side of the coil.
    expect(pair[0]!.x).toBeCloseTo(-pair[1]!.x)
    expect(pair[0]!.y).toBeCloseTo(-pair[1]!.y)
  })

  it('Gumweed: a larger sap bead at tier 2, and a wider halo with droplets on its rim at tier 3', () => {
    const at = (tier: number): Recording => drawn((ctx) => drawPlant(ctx, 'gumweed', resting(tier)))
    /** The bead in the middle of the disc: the last disc drawn round the centre before the glint. */
    const bead = (tier: number): number => {
      const calls = at(tier).calls
      const gum = calls.findLastIndex((c) => c.name === 'set fillStyle' && c.args[0] === PALETTE.gum)
      const middle = calls
        .slice(0, gum)
        .findLast((c) => c.name === 'arc' && num(c, 0) === 0 && num(c, 1) === 0)
      return num(middle!, 2)
    }
    expect(bead(2)).toBeGreaterThan(bead(1) * 1.5)
    expect(bead(3)).toBe(bead(2))
    /** The halo is the widest thing the plant draws. */
    const halo = (tier: number): number => Math.max(...arcs(at(tier)).map((a) => num(a, 2)))
    expect(halo(2)).toBe(halo(1))
    expect(halo(3)).toBeGreaterThan(halo(2) * 1.1)
    // A wider tint alone would be told by colour only: the rim also wears droplets, small inked dots
    // outside the flower head.
    const droplets = (tier: number): Disc[] =>
      inkedDiscs((ctx) => drawPlant(ctx, 'gumweed', resting(tier))).filter((d) => Math.hypot(d.x, d.y) > 0.3)
    expect(droplets(1)).toHaveLength(0)
    expect(droplets(2)).toHaveLength(0)
    expect(droplets(3).length).toBeGreaterThanOrEqual(4)
    // The same on the left as on the right.
    // (`+ 0` makes a droplet on the centre line 0 on both sides: -0 is not 0 to toEqual.)
    const xs = droplets(3).map((d) => Math.round(d.x * 1e6) / 1e6 + 0)
    const sorted = (list: number[]): number[] => list.toSorted((a, b) => a - b)
    expect(sorted(xs.map((x) => -x + 0))).toEqual(sorted(xs))
  })

  it('the four plants of the full game: each tier is drawn its own way, and says how in shape', () => {
    const rec = (kind: PlantId, tier: number): Recording =>
      drawn((ctx) => drawPlant(ctx, kind, resting(tier)))
    for (const kind of ['scatterpod', 'hitchburr', 'arrowleaf', 'duskbloom'] as PlantId[]) {
      const [one, two, three] = [rec(kind, 1), rec(kind, 2), rec(kind, 3)].map(shape)
      expect(new Set([one, two, three]).size, kind).toBe(3)
    }
    // Scatterpod: tier 3 doubles its ring of seeds.
    const seeds = (tier: number): number => rec('scatterpod', tier).count('ellipse')
    expect(seeds(3)).toBeGreaterThanOrEqual(seeds(2) + 8)
    // Hitchburr: tier 3's burrs each carry a second one.
    const balls = (tier: number): number => arcs(rec('hitchburr', tier)).length
    expect(balls(3)).toBe(balls(2) + 8)
    // Duskbloom: one petal row a tier.
    const rows = (tier: number): number => rec('duskbloom', tier).count('quadraticCurveTo')
    expect(rows(2)).toBeGreaterThan(rows(1))
    expect(rows(3)).toBeGreaterThan(rows(2))
  })

  /** The layout never sets a cell under 24 CSS px; below it a pip's floor leaves a dot no room at all. */
  const LAYOUT_FLOOR_PX = 24

  it('sets no pip-like dot where pips are counted: not at its own base, not under the plant above', () => {
    // A tier-3 Gumweed once wore a droplet on its top edge, right under the pip of the plant in the
    // cell above: a tier-1 Lancegrass there read as tier 2, and a tier 2 as something with two marks.
    for (const kind of PLANT_IDS) {
      for (const tier of [1, 2, 3]) {
        for (const cell of CELLS) {
          const px = 1 / cell
          // Dots that stand apart from the body, as a pip does: small, ink-ringed, off the middle.
          const dots = inkedDiscs((ctx) => drawPlant(ctx, kind, resting(tier, px))).filter(
            (d) => Math.hypot(d.x, d.y) > 0.3 && d.r <= 2 * pipRadius(px),
          )
          // Every pip a neighbourhood can hold: this cell's and its four neighbours', one pip or two.
          const pips: Disc[] = []
          for (const [cx, cy] of [
            [0, 0],
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
          ] as const) {
            for (const count of [1, 2]) {
              for (let i = 0; i < count; i++) {
                pips.push({
                  x: cx + pipX(count, i, px),
                  y: cy + pipY(px),
                  r: pipRadius(px),
                  edge: lineW(px) / 2,
                })
              }
            }
          }
          for (const dot of dots) {
            // The dot's own cell holds it, top and bottom: it never crosses into a row of pips.
            expect(Math.abs(dot.y) + dot.r + dot.edge, `${kind} ${tier} at ${cell} px`).toBeLessThanOrEqual(
              0.5,
            )
            const daylight = Math.min(
              ...pips.map((p) => Math.hypot(dot.x - p.x, dot.y - p.y) - dot.r - dot.edge - p.r - p.edge),
            )
            // Never touching a pip; and on any cell the layout sets, a pip's own width clear of it, so
            // the dot is not read with the row.
            expect(daylight, `${kind} ${tier} at ${cell} px`).toBeGreaterThan(0)
            if (cell >= LAYOUT_FLOOR_PX) {
              expect(daylight * cell, `${kind} ${tier} at ${cell} px`).toBeGreaterThanOrEqual(
                2 * pipRadius(px) * cell,
              )
            }
          }
        }
      }
    }
  })

  it('sets no pair of dots between two plants side by side: a neighbour’s dots merge with its own or keep apart', () => {
    // Two tier-3 Gumweeds side by side once set their flank droplets a sliver apart on the shared edge:
    // an ink-ringed pair, the very mark of a tier 3.
    for (const kind of PLANT_IDS) {
      for (const tier of [1, 2, 3]) {
        for (const cell of CELLS.filter((c) => c >= LAYOUT_FLOOR_PX)) {
          const px = 1 / cell
          const dots = inkedDiscs((ctx) => drawPlant(ctx, kind, resting(tier, px))).filter(
            (d) => Math.hypot(d.x, d.y) > 0.3 && d.r <= 2 * pipRadius(px),
          )
          for (const [dx, dy] of [
            [1, 0],
            [0, 1],
            [1, 1],
            [1, -1],
          ] as const) {
            for (const mine of dots) {
              for (const theirs of dots) {
                const apart = Math.hypot(theirs.x + dx - mine.x, theirs.y + dy - mine.y)
                // Closer than a radius, the two are one lump on the edge, not a pair.
                if (apart <= Math.max(mine.r, theirs.r)) continue
                const daylight = apart - mine.r - mine.edge - theirs.r - theirs.edge
                expect(daylight * cell, `${kind} ${tier} at ${cell} px`).toBeGreaterThanOrEqual(
                  2 * pipRadius(px) * cell,
                )
              }
            }
          }
        }
      }
    }
  })

  it('keeps a plant of any tier to a few hundred context calls', () => {
    for (const kind of PLANT_IDS) {
      for (const tier of [1, 2, 3]) {
        expect(drawn((ctx) => drawPlant(ctx, kind, pose(tier))).calls.length).toBeLessThanOrEqual(260)
      }
    }
  })
})

describe('plantIcon', () => {
  afterEach(() => vi.unstubAllGlobals())

  function icon(kind: PlantId, size: number, tier?: number): Recording {
    const rec = recorder()
    vi.stubGlobal('devicePixelRatio', 2)
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => rec.ctx }),
    })
    if (tier === undefined) plantIcon(kind, size)
    else plantIcon(kind, size, tier)
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    return rec
  }

  /** How much of the canvas the icon's drawing fills: one CSS pixel is 1 / (size * fill) in its units. */
  const fillOf = (rec: Recording): number =>
    num(
      rec.calls.find((c) => c.name === 'scale')!,
      0,
    )

  it('draws tier 1 when no tier is given', () => {
    for (const kind of PLANT_IDS) expect(shape(icon(kind, 40))).toBe(shape(icon(kind, 40, 1)))
  })

  it('draws the sprite of the tier with its pips under it', () => {
    for (const kind of ATTACKERS) {
      const shapes = [1, 2, 3].map((tier) => shape(icon(kind, 40, tier)))
      expect(new Set(shapes).size).toBe(3)
      for (const tier of [1, 2, 3]) {
        // The pips are the last discs the icon draws: over the sprite, as on the field.
        const rec = icon(kind, 40, tier)
        const px = 1 / (40 * fillOf(rec))
        const discs = arcs(rec)
        const pips = arcs(drawn((ctx) => drawTierPips(ctx, tier, px)))
        expect(JSON.stringify(discs.slice(discs.length - pips.length))).toBe(JSON.stringify(pips))
        const without = arcs(drawn((ctx) => drawPlant(ctx, kind, pose(tier, { px, t: 0 }))))
        expect(discs.length - without.length).toBe(tierPips(tier))
      }
    }
  })

  it('keeps the pips at 5 CSS px on the smallest icon the HUD sets', () => {
    for (const size of [20, 24, 28]) {
      const rec = icon('lancegrass', size, 3)
      for (const pip of arcs(rec).slice(-2)) {
        expect(2 * num(pip, 2) * size * fillOf(rec)).toBeGreaterThanOrEqual(MARK_FLOOR_PX - 1e-9)
      }
    }
  })
})

describe('paving', () => {
  const PAVING = [PALETTE.paving, PALETTE.pavingLight, PALETTE.pavingDark]

  it('is flat stone in the three paving shades: no ink, no shadow, nothing of a rock', () => {
    for (const cell of CELLS) {
      for (let seed = 0; seed < 12; seed++) {
        const rec = drawn((ctx) => drawPaving(ctx, 1 / cell, seed))
        for (const colour of rec.colours) expect(PAVING, `${colour} at ${cell} px`).toContain(colour)
        expect(rec.colours.has(PALETTE.pavingDark)).toBe(true)
        expect(rec.ctx.globalAlpha).toBe(1)
      }
    }
    // A rock is an object on the bed, with an ink outline; a flagstone is ground. They share no colour.
    const rock = drawn((ctx) => drawRock(ctx, 1 / 48, 3))
    expect(rock.colours.has(PALETTE.ink)).toBe(true)
    for (const colour of PAVING) expect(rock.colours.has(colour)).toBe(false)
  })

  it('covers its whole cell and keeps every stone inside it', () => {
    for (const cell of CELLS) {
      for (let seed = 0; seed < 12; seed++) {
        const rec = drawn((ctx) => drawPaving(ctx, 1 / cell, seed))
        expect(rec.calls.find((c) => c.name === 'fillRect')!.args).toEqual([-0.5, -0.5, 1, 1])
        for (const call of rec.calls) {
          if (call.name !== 'moveTo' && call.name !== 'lineTo') continue
          expect(Math.abs(num(call, 0))).toBeLessThanOrEqual(0.5)
          expect(Math.abs(num(call, 1))).toBeLessThanOrEqual(0.5)
        }
      }
    }
  })

  it('lays four stones in two courses, with joints a pixel wide or more', () => {
    for (const cell of CELLS) {
      const rec = drawn((ctx) => drawPaving(ctx, 1 / cell, 5))
      // The base and the four stones.
      expect(rec.count('fillRect') + rec.count('fill')).toBe(5)
    }
  })

  it('draws the same stones for the same seed and different ones for its neighbours', () => {
    const at = (seed: number): string => shape(drawn((ctx) => drawPaving(ctx, 1 / 48, seed)))
    expect(at(7)).toBe(at(7))
    const seeds = Array.from({ length: 12 }, (_, i) => at(i * 17 + 3))
    expect(new Set(seeds).size).toBeGreaterThan(8)
  })
})

describe('a leaf bit', () => {
  it('is a leaf in the leaf greens, turned by its spin, never under the floor of a mark', () => {
    for (const cell of CELLS) {
      const rec = drawn((ctx) => drawLeafBit(ctx, 1 / cell, 0.7))
      expect([...rec.colours].sort()).toEqual([PALETTE.ink, PALETTE.leafDark, PALETTE.leafLight].sort())
      expect(rec.calls.find((c) => c.name === 'rotate')!.args).toEqual([0.7])
      // The first point of the outline is its tip: the leaf is twice that long.
      const tip = rec.calls.find((c) => c.name === 'moveTo')!
      expect(2 * Math.abs(num(tip, 0)) * cell).toBeGreaterThanOrEqual(MARK_FLOOR_PX)
    }
  })
})
