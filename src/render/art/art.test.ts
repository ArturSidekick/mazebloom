import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../../sim/fixtures.ts'
import type { BonusId, Dare, FeatureId, InsectId, PlantId } from '../../sim/types.ts'
import type { InsectTrait } from '../../ui/types.ts'
import { INSECT_ACCENT, PALETTE } from '../palette.ts'
import {
  APPLE_STAGES,
  appleBiteStage,
  appleIcon,
  bonusIcon,
  dareIcon,
  dewIcon,
  drawApple,
  drawBonusIcon,
  drawBurrow,
  drawDew,
  drawInsect,
  drawPlant,
  drawRock,
  drawStar,
  featureIcon,
  insectIcon,
  lockIcon,
  plantIcon,
  starIcon,
  traitIcon,
} from './index.ts'
import { lanceLength, lashOut } from './plants.ts'
import { crackedStar } from './props.ts'
import { popScale } from './shared.ts'

// The roster of the frozen fixtures; the art covers every species, plant and bonus there is.
const PLANT_IDS = Object.keys(TEST_DEFS.plants) as PlantId[]
const INSECT_IDS = Object.keys(TEST_DEFS.insects) as InsectId[]
const BONUS_IDS = Object.keys(TEST_DEFS.bonuses) as BonusId[]
const size = (kind: InsectId): number => TEST_DEFS.insects[kind].size

// The marks of the full game. Each list is written as a record over its union, so a member added to
// the contract does not compile here until it is listed, and then it must have a drawing.
const FEATURE_IDS = Object.keys({
  rush: true,
  paving: true,
  tier2: true,
  tier3: true,
  stars: true,
} satisfies Record<FeatureId, true>) as FeatureId[]
/** The HUD's own union (src/ui/types.ts): every trait it can hand over must be one traitIcon takes. */
const TRAIT_IDS = Object.keys({
  armoured: true,
  boss: true,
  unslowable: true,
  snips: true,
  stench: true,
  heals: true,
  dashes: true,
} satisfies Record<InsectTrait, true>) as InsectTrait[]
const DARE_KINDS = Object.keys({
  maxPlants: true,
  maxBonuses: true,
  neverSell: true,
  maxDew: true,
  minRushes: true,
} satisfies Record<Dare['kind'], true>) as Dare['kind'][]
const STAR_STATES = ['filled', 'empty', 'cracked'] as const

/**
 * Node has no canvas, so the sprites draw onto a recorder that accepts any context method and any
 * property, and notes what would go wrong on a real one.
 */
interface Recording {
  ctx: CanvasRenderingContext2D
  calls: number
  depth: number
  colours: Set<string>
  problems: string[]
}

function recorder(): Recording {
  const rec: Recording = {
    ctx: undefined as unknown as CanvasRenderingContext2D,
    calls: 0,
    depth: 0,
    colours: new Set(),
    problems: [],
  }
  const state: Record<string, unknown> = { globalAlpha: 1, lineWidth: 1 }
  const method =
    (name: string) =>
    (...args: unknown[]) => {
      rec.calls++
      for (const arg of args) {
        if (typeof arg === 'number' && !Number.isFinite(arg)) rec.problems.push(`${name}(${args.join(', ')})`)
      }
      // A real canvas throws on a negative radius.
      if (name === 'arc' && (args[2] as number) < 0) rec.problems.push(`arc radius ${String(args[2])}`)
      if (name === 'arcTo' && (args[4] as number) < 0) rec.problems.push(`arcTo radius ${String(args[4])}`)
      if (name === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) {
        rec.problems.push(`ellipse radii ${String(args[2])}, ${String(args[3])}`)
      }
      if (name === 'save') rec.depth++
      if (name === 'restore') {
        rec.depth--
        if (rec.depth < 0) rec.problems.push('restore without save')
      }
    }
  const methods = new Map<string, ReturnType<typeof method>>()
  rec.ctx = new Proxy(
    {},
    {
      get(_target, prop) {
        const name = String(prop)
        if (name in state) return state[name]
        let fn = methods.get(name)
        if (!fn) {
          fn = method(name)
          methods.set(name, fn)
        }
        return fn
      },
      set(_target, prop, value) {
        const name = String(prop)
        state[name] = value
        if (name === 'fillStyle' || name === 'strokeStyle') rec.colours.add(String(value))
        if (typeof value === 'number') {
          if (!Number.isFinite(value)) rec.problems.push(`${name} = ${value}`)
          if (name === 'lineWidth' && value <= 0) rec.problems.push(`lineWidth = ${value}`)
          if (name === 'globalAlpha' && (value < 0 || value > 1)) rec.problems.push(`globalAlpha = ${value}`)
        }
        return true
      },
    },
  ) as CanvasRenderingContext2D
  return rec
}

const ALLOWED = new Set<string>([...Object.values(PALETTE), ...Object.values(INSECT_ACCENT)])
const RED = new Set<string>([PALETTE.apple, PALETTE.appleLight, PALETTE.appleDark, PALETTE.danger])

/** Runs one draw on a fresh recorder and checks everything that holds for every sprite. */
function check(label: string, draw: (ctx: CanvasRenderingContext2D) => void, budget = 260): Recording {
  const rec = recorder()
  draw(rec.ctx)
  expect(rec.problems, label).toEqual([])
  expect(rec.depth, `${label}: save/restore balance`).toBe(0)
  expect(rec.ctx.globalAlpha, `${label}: alpha left set`).toBe(1)
  for (const colour of rec.colours)
    expect(ALLOWED.has(colour), `${label}: ${colour} is not in the palette`).toBe(true)
  expect(rec.calls, `${label}: context calls`).toBeLessThanOrEqual(budget)
  return rec
}

function expectNoRed(label: string, rec: Recording): void {
  for (const colour of rec.colours) expect(RED.has(colour), `${label}: uses danger red ${colour}`).toBe(false)
}

const PX = [1 / 16, 1 / 32, 1 / 48, 1 / 96]
const TIMES = [0, 0.37, 1.3, 2.61, 100.123]
const UNIT = [0, 0.05, 0.13, 0.2, 0.3, 0.45, 0.6, 0.8, 0.999, 1]

describe('drawPlant', () => {
  it('draws every plant across a sweep of poses, in leaf greens only', () => {
    for (const kind of PLANT_IDS) {
      for (const px of PX) {
        for (const t of TIMES) {
          for (const attack of UNIT) {
            for (const reach of [0, 1, 4]) {
              const pose = {
                px,
                t,
                attack,
                attackAngle: (Math.PI / 2) * (t % 4),
                reach,
                rooting: 0,
                pop: 1,
                tier: 1,
                ready: 1,
                wilt: 0,
                haste: 0,
              }
              expectNoRed(
                kind,
                check(`${kind} ${JSON.stringify(pose)}`, (ctx) => drawPlant(ctx, kind, pose)),
              )
            }
          }
          for (const k of UNIT) {
            const rooting = {
              px,
              t,
              attack: 0,
              attackAngle: 0,
              reach: 0,
              rooting: k,
              pop: 1,
              tier: 1,
              ready: 1,
              wilt: 0,
              haste: 0,
            }
            const popping = {
              px,
              t,
              attack: 0,
              attackAngle: -Math.PI / 2,
              reach: 0,
              rooting: 0,
              pop: k,
              tier: 1,
              ready: 1,
              wilt: 0,
              haste: 0,
            }
            expectNoRed(
              kind,
              check(`${kind} ${JSON.stringify(rooting)}`, (ctx) => drawPlant(ctx, kind, rooting)),
            )
            expectNoRed(
              kind,
              check(`${kind} ${JSON.stringify(popping)}`, (ctx) => drawPlant(ctx, kind, popping)),
            )
          }
        }
      }
    }
  })

  it('survives poses outside the documented ranges', () => {
    for (const kind of PLANT_IDS) {
      const pose = {
        px: 1 / 48,
        t: -3,
        attack: 1.4,
        attackAngle: 17,
        reach: -2,
        rooting: 1.5,
        pop: -0.2,
        tier: 1,
        ready: -0.5,
        wilt: 1.7,
        haste: 2,
      }
      check(kind, (ctx) => drawPlant(ctx, kind, pose))
      check(kind, (ctx) =>
        drawPlant(ctx, kind, { ...pose, attack: -1, rooting: -1, pop: 2, wilt: -1, haste: -1 }),
      )
    }
  })

  it('keeps an idle plant to a few dozen context calls', () => {
    for (const kind of PLANT_IDS) {
      const pose = {
        px: 1 / 48,
        t: 1,
        attack: 0,
        attackAngle: 0,
        reach: 0,
        rooting: 0,
        pop: 1,
        tier: 1,
        ready: 1,
        wilt: 0,
        haste: 0,
      }
      check(kind, (ctx) => drawPlant(ctx, kind, pose), 150)
    }
  })

  it('pops from 0.7 through 1.15 and settles at exactly 1', () => {
    expect(popScale(0)).toBeCloseTo(0.7)
    expect(popScale(1)).toBe(1)
    expect(Math.max(...UNIT.map(popScale))).toBeGreaterThan(1.1)
    expect(Math.max(...UNIT.map(popScale))).toBeLessThanOrEqual(1.15)
  })
})

describe('attacks land with the hit', () => {
  // The sim deals the damage on the tick an attack starts, and the first frame drawn after it shows
  // the attack one tick in. The weapon has to be there on that frame, not a wind-up later.
  const TICK = 1 / 60

  it('has the Lancegrass blade nearly at its reach on the first frame, all the way on the second', () => {
    const rest = 0.44
    for (const reach of [1, 2.5, 4]) {
      const first = TICK / 0.4
      expect(lanceLength(first, rest, reach)).toBeGreaterThan(0.9 * reach)
      expect(lanceLength(2 * first, rest, reach)).toBe(reach)
      // Held out for at least six frames, so it is seen at 60 frames a second.
      expect(lanceLength(8 * first, rest, reach)).toBe(reach)
    }
  })

  it('brings the blade home to rest without ever reaching past the strike or collapsing', () => {
    const rest = 0.44
    expect(lanceLength(0, rest, 3)).toBe(rest)
    expect(lanceLength(1, rest, 3)).toBe(rest)
    expect(lanceLength(0.999, rest, 3)).toBeCloseTo(rest, 1)
    for (const attack of UNIT) {
      const len = lanceLength(attack, rest, 3)
      expect(len).toBeLessThanOrEqual(3)
      expect(len).toBeGreaterThan(rest * 0.8)
    }
    // A strike at nothing further than the blade itself never shortens below the recoil either.
    for (const attack of UNIT) expect(lanceLength(attack, rest, 0)).toBeGreaterThan(rest * 0.8)
  })

  it('has the Coilvine tail flung out on the first frame and drawn in before the coil settles', () => {
    expect(lashOut(0)).toBe(0)
    expect(lashOut(TICK / 0.6)).toBeGreaterThan(0.6)
    expect(lashOut((3 * TICK) / 0.6)).toBe(1)
    expect(lashOut(0.3)).toBe(1)
    expect(lashOut(0.7)).toBe(0)
    expect(lashOut(1)).toBe(0)
    for (const attack of UNIT) {
      expect(lashOut(attack)).toBeGreaterThanOrEqual(0)
      expect(lashOut(attack)).toBeLessThanOrEqual(1)
    }
  })
})

describe('drawInsect', () => {
  it('lays nothing over a sprayed insect: its ink and its accent are drawn last but for the beads', () => {
    // The old haze was a pale oval filled over the whole body, which turned every species grey.
    for (const kind of INSECT_IDS) {
      const fills: string[] = []
      const ellipses: number[][] = []
      const ctx = new Proxy(
        {},
        {
          get: (_t, prop) => {
            if (prop === 'ellipse') return (...args: number[]) => ellipses.push(args)
            return () => undefined
          },
          set: (_t, prop, value) => {
            if (prop === 'fillStyle') fills.push(String(value))
            return true
          },
        },
      ) as CanvasRenderingContext2D
      const pose = {
        px: 1 / 48,
        t: 1,
        walked: 1.1,
        hp: 1,
        slowed: false,
        burning: false,
        sprayed: true,
        limping: false,
        burr: 0,
        healed: false,
        dashing: false,
        carrying: false,
      }
      drawInsect(ctx, kind, size(kind), pose)
      // The only spray-coloured fill is the beads, and no spray-coloured shape is as big as the body.
      expect(fills.filter((c) => c === PALETTE.spray)).toHaveLength(1)
      expect(fills.indexOf(PALETTE.spray)).toBeGreaterThan(fills.indexOf(INSECT_ACCENT[kind]))
      const body = ellipses.filter((e) => e[0] === 0 && e[1] === 0 && e[2] === 0.5)
      expect(body).toEqual([])
    }
  })

  it('draws every insect at every walk phase and in every combination of states, without red', () => {
    for (const kind of INSECT_IDS) {
      for (const px of PX) {
        for (const t of TIMES) {
          for (const walked of [0, 0.09, 0.5, 3.21, 250.7]) {
            for (let states = 0; states < 8; states++) {
              const pose = {
                px,
                t,
                walked,
                hp: 1 - states / 8,
                slowed: (states & 1) !== 0,
                burning: (states & 2) !== 0,
                sprayed: (states & 4) !== 0,
                limping: (states & 1) !== 0,
                burr: (states % 3) / 2,
                healed: false,
                dashing: false,
                carrying: false,
              }
              expectNoRed(
                kind,
                check(`${kind} ${JSON.stringify(pose)}`, (ctx) => drawInsect(ctx, kind, size(kind), pose)),
              )
            }
          }
        }
      }
    }
  })

  it('keeps a healthy insect cheap, and the aphid cheapest of all', () => {
    const pose = {
      px: 1 / 48,
      t: 1,
      walked: 1.1,
      hp: 1,
      slowed: false,
      burning: false,
      sprayed: false,
      limping: false,
      burr: 0,
      healed: false,
      dashing: false,
      carrying: false,
    }
    const calls = Object.fromEntries(
      INSECT_IDS.map((kind) => [
        kind,
        check(kind, (ctx) => drawInsect(ctx, kind, size(kind), pose), 110).calls,
      ]),
    )
    expect(calls['aphid']).toBeLessThanOrEqual(40)
    for (const kind of INSECT_IDS) expect(calls['aphid']).toBeLessThanOrEqual(calls[kind]!)
  })
})

describe('drawApple', () => {
  it('draws every bite stage, looking every way, frightened and flinching', () => {
    for (const maxBites of [1, 3, 5, 20]) {
      for (let bitesLeft = -1; bitesLeft <= maxBites + 1; bitesLeft++) {
        for (const t of TIMES) {
          for (const [lookX, lookY] of [
            [0, 0],
            [1, 0],
            [-0.6, 0.8],
            [0, -1],
          ] as const) {
            for (const fear of [0, 0.5, 1]) {
              for (const flinch of [0, 0.31, 1]) {
                const pose = { px: 1 / 48, t, bitesLeft, maxBites, lookX, lookY, fear, flinch }
                check(`apple ${JSON.stringify(pose)}`, (ctx) => drawApple(ctx, pose))
              }
            }
          }
        }
      }
    }
  })

  it('shows the first bite at once, grows the damage steadily, and keeps the core for the end', () => {
    for (const maxBites of [1, 2, 3, 5, 20, 37]) {
      expect(appleBiteStage(maxBites, maxBites)).toBe(0)
      expect(appleBiteStage(0, maxBites)).toBe(APPLE_STAGES - 1)
      let previous = 0
      for (let left = maxBites - 1; left > 0; left--) {
        const stage = appleBiteStage(left, maxBites)
        expect(stage).toBeGreaterThanOrEqual(Math.max(1, previous))
        expect(stage).toBeLessThan(APPLE_STAGES - 1)
        previous = stage
      }
    }
    // Twenty bites, as in the first levels: every stage is seen.
    const seen = new Set(Array.from({ length: 21 }, (_, left) => appleBiteStage(left, 20)))
    expect(seen.size).toBe(APPLE_STAGES)
  })
})

describe('props', () => {
  it('draws rocks, the burrow, bonuses and dew', () => {
    for (const px of PX) {
      for (const seed of [0, 1, 2, 3, 77, 123456789, -5, 2 ** 31]) {
        check(`rock ${seed}`, (ctx) => drawRock(ctx, px, seed))
      }
      for (const t of TIMES) {
        check(`burrow ${t}`, (ctx) => drawBurrow(ctx, px, t))
        for (const bonus of BONUS_IDS) {
          const rec = check(`${bonus} ${t}`, (ctx) => drawBonusIcon(ctx, bonus, px, t))
          // Fire is cream and yellow, and helpful things are teal: red means danger only.
          expectNoRed(bonus, rec)
        }
      }
      check('dew', (ctx) => drawDew(ctx, px))
    }
  })

  it('draws the same rock for the same seed', () => {
    const trace = (seed: number): string => {
      const calls: string[] = []
      const ctx = new Proxy(
        {},
        {
          get:
            (_target, prop) =>
            (...args: unknown[]) =>
              calls.push(`${String(prop)}(${args.join(',')})`),
          set: () => true,
        },
      ) as CanvasRenderingContext2D
      drawRock(ctx, 1 / 48, seed)
      return calls.join(';')
    }
    expect(trace(7)).toBe(trace(7))
    expect(trace(7)).not.toBe(trace(8))
  })
})

/** A context that notes the shapes traced on it and forgets the colours. */
function shapeRecorder(): { ctx: CanvasRenderingContext2D; shape: () => string } {
  const calls: string[] = []
  const state: Record<string, unknown> = {}
  const text = (arg: unknown): string => (typeof arg === 'number' ? arg.toFixed(4) : String(arg))
  const ctx = new Proxy(
    {},
    {
      get: (_target, prop) => {
        const name = String(prop)
        if (name in state) return state[name]
        return (...args: unknown[]) => calls.push(`${name}(${args.map(text).join(',')})`)
      },
      set: (_target, prop, value) => {
        const name = String(prop)
        state[name] = value
        if (name !== 'fillStyle' && name !== 'strokeStyle') calls.push(`${name}=${text(value)}`)
        return true
      },
    },
  ) as CanvasRenderingContext2D
  return { ctx, shape: () => calls.join(';') }
}

/** The shapes a draw traces, without its colours: two drawings with the same trace differ by colour alone. */
function shapeOf(draw: (ctx: CanvasRenderingContext2D) => void): string {
  const rec = shapeRecorder()
  draw(rec.ctx)
  return rec.shape()
}

describe('drawStar', () => {
  it('draws each state at every size, in the palette and without red', () => {
    for (const state of STAR_STATES) {
      for (const px of PX) {
        expectNoRed(
          state,
          check(`star ${state} ${px}`, (ctx) => drawStar(ctx, px, state), 60),
        )
      }
    }
  })

  it('tells the three states apart by shape, not by colour', () => {
    for (const px of PX) {
      const shapes = STAR_STATES.map((state) => shapeOf((ctx) => drawStar(ctx, px, state)))
      expect(new Set(shapes).size).toBe(STAR_STATES.length)
    }
  })

  it('draws an earned star in one unbroken line, an empty one as a stencil, a cracked one in two pieces', () => {
    const shape = (state: (typeof STAR_STATES)[number]): string =>
      shapeOf((ctx) => drawStar(ctx, 1 / 24, state))
    const count = (state: (typeof STAR_STATES)[number], call: string): number =>
      shape(state)
        .split(';')
        .filter((c) => c.startsWith(`${call}(`)).length
    // Earned: one solid outline.
    expect(count('filled', 'stroke')).toBe(1)
    expect(shape('filled')).not.toContain('setLineDash')
    // Empty: its one line is dashed, so the edges stand open.
    expect(count('empty', 'stroke')).toBe(1)
    expect(shape('empty')).toMatch(/setLineDash\(0\.\d+,0\.\d+\);.*stroke\(\)/)
    // Cracked: two pieces, each with its own solid outline.
    expect(count('cracked', 'fill')).toBe(2)
    expect(count('cracked', 'stroke')).toBe(2)
    expect(shape('cracked')).not.toContain('setLineDash')
  })

  it('keeps a cracked star inside its cell, with daylight through the crack, down to a 12 px mark', () => {
    for (const px of [1 / 12, 1 / 16, 1 / 20, 1 / 24, 1 / 44, 1 / 96]) {
      const { left, right, line } = crackedStar(px)
      // Outline and all: nothing of either piece is cut off by the edge of an icon or a cell.
      for (const [x, y] of [...left, ...right]) {
        expect(Math.abs(x) + line / 2, `x at ${1 / px} px`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(y) + line / 2, `y at ${1 / px} px`).toBeLessThanOrEqual(0.5)
      }
      // The foot of the crack is where the pieces are nearest: the last corner of the left piece and
      // the fourth of the right. Between their outlines at least one CSS pixel of the ground shows.
      const foot = right[3]![0] - left[left.length - 1]![0]
      expect(foot - line, `gap at ${1 / px} px`).toBeGreaterThanOrEqual(px)
      // And the crack opens upward from there: the piece hangs, it has not just slid aside.
      const top = right[right.length - 1]![0] - left[5]![0]
      expect(top).toBeGreaterThan(foot * 1.3)
    }
  })

  it('keeps the gold for an earned star', () => {
    const colours = (state: (typeof STAR_STATES)[number]): Set<string> =>
      check(state, (ctx) => drawStar(ctx, 1 / 24, state)).colours
    expect(colours('filled').has(PALETTE.star)).toBe(true)
    expect(colours('empty').has(PALETTE.star)).toBe(false)
    expect(colours('cracked').has(PALETTE.star)).toBe(false)
  })
})

describe('icons', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Stands a recording canvas in for the DOM's and returns what each icon made drew. */
  function recordIcons(ratio: number): Recording[] {
    const recs: Recording[] = []
    vi.stubGlobal('devicePixelRatio', ratio)
    vi.stubGlobal('document', {
      createElement: () => {
        const rec = recorder()
        recs.push(rec)
        return { width: 0, height: 0, style: {}, getContext: () => rec.ctx }
      },
    })
    return recs
  }

  /** The marks of the full game by name, at one size. */
  function marks(at: number): [string, HTMLCanvasElement][] {
    return [
      ...STAR_STATES.map((state): [string, HTMLCanvasElement] => [`star ${state}`, starIcon(state, at)]),
      ['padlock', lockIcon(at)],
      ...FEATURE_IDS.map((id): [string, HTMLCanvasElement] => [`feature ${id}`, featureIcon(id, at)]),
      ...TRAIT_IDS.map((id): [string, HTMLCanvasElement] => [`trait ${id}`, traitIcon(id, at)]),
      ...DARE_KINDS.map((kind): [string, HTMLCanvasElement] => [`dare ${kind}`, dareIcon(kind, at)]),
    ]
  }

  it('draws a star in each state, the padlock, and every feature, trait and kind of Dare', () => {
    // The sizes the HUD sets them at, on a phone's pixel ratio.
    for (const at of [16, 20, 24, 44]) {
      const recs = recordIcons(3)
      const icons = marks(at)
      expect(icons).toHaveLength(
        STAR_STATES.length + 1 + FEATURE_IDS.length + TRAIT_IDS.length + DARE_KINDS.length,
      )
      expect(recs).toHaveLength(icons.length)
      icons.forEach(([label, icon], i) => {
        const rec = recs[i]!
        expect(icon.width, label).toBe(at * 3)
        expect(icon.height, label).toBe(at * 3)
        expect(icon.style.width, label).toBe(`${at}px`)
        expect(rec.problems, label).toEqual([])
        expect(rec.depth, `${label}: save/restore balance`).toBe(0)
        expect(rec.ctx.globalAlpha, `${label}: alpha left set`).toBe(1)
        expect(rec.calls, label).toBeGreaterThan(5)
        for (const colour of rec.colours) expect(ALLOWED.has(colour), `${label}: ${colour}`).toBe(true)
        // Red means danger only: a broken Dare, a final purchase and a limit are none of them danger.
        expectNoRed(label, rec)
      })
    }
  })

  it('gives every mark its own shape, but for the rush Dare, which wears the mark of the rush rule', () => {
    for (const at of [16, 44]) {
      const recs: ReturnType<typeof shapeRecorder>[] = []
      vi.stubGlobal('devicePixelRatio', 1)
      vi.stubGlobal('document', {
        createElement: () => {
          const rec = shapeRecorder()
          recs.push(rec)
          return { width: 0, height: 0, style: {}, getContext: () => rec.ctx }
        },
      })
      const names = marks(at).map(([label]) => label)
      expect(recs).toHaveLength(names.length)
      const byShape = new Map<string, string[]>()
      recs.forEach((rec, i) => byShape.set(rec.shape(), [...(byShape.get(rec.shape()) ?? []), names[i]!]))
      const shared = [...byShape.values()].filter((group) => group.length > 1)
      expect(shared).toEqual([['feature rush', 'dare minRushes']])
    }
  })

  it('makes canvases sized for the device pixel ratio and draws within the palette', () => {
    const recs = recordIcons(2)
    const icons = [
      ...PLANT_IDS.map((kind) => plantIcon(kind, 40)),
      ...INSECT_IDS.map((kind) => insectIcon(kind, 40)),
      ...BONUS_IDS.map((bonus) => bonusIcon(bonus, 40)),
      dewIcon(40),
      appleIcon(40),
    ]
    expect(icons).toHaveLength(PLANT_IDS.length + INSECT_IDS.length + BONUS_IDS.length + 2)
    for (const icon of icons) {
      expect(icon.width).toBe(80)
      expect(icon.height).toBe(80)
      expect(icon.style.width).toBe('40px')
    }
    for (const rec of recs) {
      expect(rec.problems).toEqual([])
      expect(rec.depth).toBe(0)
      expect(rec.calls).toBeGreaterThan(5)
      for (const colour of rec.colours) expect(ALLOWED.has(colour), colour).toBe(true)
    }
  })
})
