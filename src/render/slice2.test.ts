import { describe, expect, it } from 'vitest'
import { CHARGE, SNIPS } from '../game/testkit.ts'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import type { Heading } from '../sim/grid.ts'
import { checkBonus, createWorld, step } from '../sim/index.ts'
import type { Insect, Plant, SimEvent, Zone } from '../sim/types.ts'
import {
  MARK_FLOOR_PX,
  drawBird,
  drawDashRail,
  drawSnipMark,
  drawWiltMark,
  hasteDrops,
  wiltLeafLength,
} from './art/index.ts'
import { headingToScreenAngle } from './camera.ts'
import type { Camera } from './camera.ts'
import {
  BIG_NUMBER_SCALE,
  BOSS_HIT_STOP_SECONDS,
  HIT_STOP_SECONDS,
  MAX_NUMBER,
  RUMBLE_PIXELS,
  createEffects,
} from './effects.ts'
import { PALETTE } from './palette.ts'
import { fillInsectPose, fillPlantPose, newInsectPose, newPlantPose, timerShare } from './pose.ts'
import { recorder } from './recording.ts'
import type { ViewState } from './types.ts'
import { mudStrength } from './zones.ts'
import { createGhostLayer } from './ghost.ts'

// The marks and effects of slice 2, on the frozen fixtures (src/sim/fixtures.ts): no shipping number.
const world = createWorld(TEST_LEVELS[1]!, 1, TEST_DEFS)
const camera: Camera = {
  cell: 40,
  originX: 0,
  originY: 0,
  cols: world.cols,
  rows: world.rows,
  transposed: false,
}

function view(over: Partial<ViewState> = {}): ViewState {
  return {
    camera,
    time: 0,
    paused: false,
    reducedMotion: false,
    ghost: null,
    touch: false,
    pointer: null,
    selectedPlant: -1,
    upgradePreview: null,
    markedInsect: -1,
    hintCells: [],
    showTrail: false,
    dewAnchor: { x: 30, y: 12 },
    ...over,
  }
}

const used = (
  bonus: 'can' | 'tea' | 'whistle' | 'spray',
  over: Partial<Extract<SimEvent, { type: 'bonusUsed' }>> = {},
) =>
  ({
    type: 'bonusUsed',
    bonus,
    zone: -1,
    x: 3.5,
    y: 3.5,
    radius: 0,
    cells: [],
    plants: [],
    cured: [],
    ...over,
  }) as SimEvent

describe('the timers of a plant', () => {
  it('give the share left, 0 when not running and full when the total is unknown', () => {
    expect(timerShare(0, 300)).toBe(0)
    expect(timerShare(150, 300)).toBe(0.5)
    expect(timerShare(30, 0)).toBe(1)
    expect(timerShare(400, 300)).toBe(1)
    expect(timerShare(Number.NaN, 300)).toBe(0)
  })

  it('reach the pose: wilt and haste as shares, the insect flags from the sim', () => {
    const plant = {
      id: 1,
      kind: 'lancegrass',
      cell: 0,
      x: 0,
      y: 0,
      cooldown: 0,
      rooting: 0,
      rootingTotal: 0,
      spentNow: 0,
      spentBefore: 0,
      lastAttackTick: -1,
      lastArm: -1,
      bornTick: -100,
      tier: 1,
      kindBefore: 'lancegrass',
      tierBefore: 1,
      wilt: 90,
      wiltTotal: 360,
      haste: 240,
      hasteTotal: 480,
      hasteRate: 2,
    } as Plant
    const pose = fillPlantPose(newPlantPose(), plant, 0, 0, camera, 1, null, 60)
    expect(pose.wilt).toBe(0.25)
    expect(pose.haste).toBe(0.5)
    const insect = {
      ...world.insects[0],
      kind: 'leafcutter',
      healedBy: 4,
      dashing: true,
      snipWait: 2,
    } as Insect
    const bug = fillInsectPose(
      newInsectPose(),
      { ...insect, hp: 10, maxHp: 10, walked: 2, slow: 1, burr: 0 },
      0,
      camera,
      false,
    )
    expect([bug.healed, bug.dashing, bug.carrying]).toEqual([true, true, true])
    const plain = fillInsectPose(
      newInsectPose(),
      {
        ...insect,
        hp: 10,
        maxHp: 10,
        walked: 2,
        slow: 1,
        burr: 0,
        healedBy: -1,
        dashing: false,
        snipWait: 0,
      },
      0,
      camera,
      false,
    )
    expect([plain.healed, plain.dashing, plain.carrying]).toEqual([false, false, false])
  })
})

describe('the marks', () => {
  it('count a haste down in droplets: three, two, one', () => {
    expect([1, 0.7, 0.5, 0.34, 0.2, 0.01, 0].map(hasteDrops)).toEqual([3, 3, 2, 2, 1, 1, 0])
  })

  it('open the scissors away from the plant, their blades in ink past its rim, at every cell size', () => {
    for (const cell of [24, 40, 56, 96]) {
      // Follow drawSnipMark's own transforms to see where a blade tip and a finger ring land in the cell.
      const rec = recorder()
      drawSnipMark(rec.ctx, 1 / cell, false)
      let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
      for (const call of rec.calls) {
        const [p, q] = call.args as number[]
        if (call.name === 'translate')
          m = { ...m, e: m.e + m.a * p! + m.c * q!, f: m.f + m.b * p! + m.d * q! }
        if (call.name === 'scale') m = { ...m, a: m.a * p!, b: m.b * p!, c: m.c * q!, d: m.d * q! }
        if (call.name === 'rotate') {
          const [cos, sin] = [Math.cos(p!), Math.sin(p!)]
          m = {
            ...m,
            a: m.a * cos + m.c * sin,
            b: m.b * cos + m.d * sin,
            c: m.c * cos - m.a * sin,
            d: m.d * cos - m.b * sin,
          }
        }
        if (call.name === 'beginPath') break
      }
      const at = (x: number, y: number) => Math.hypot(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f)
      const tip = at(0, -0.47)
      const ring = at(0, 0.32)
      // The tips lie off a plant (its rim at about 0.45 of a cell) and further out than the rings.
      expect(tip).toBeGreaterThan(0.5)
      expect(tip).toBeGreaterThan(ring)
    }
    // The blades are ink, edged in cream: a cream stroke laid first, then ink over it.
    const rec = recorder()
    drawSnipMark(rec.ctx, 1 / 24, false)
    const styles = rec.calls.filter((c) => c.name === 'set strokeStyle').map((c) => c.args[0])
    expect(styles.slice(0, 2)).toEqual([PALETTE.cream, PALETTE.ink])
  })

  it('keep the dry leaf to a mark’s floor on a small cell', () => {
    expect(wiltLeafLength(1 / 12) * 12).toBeGreaterThanOrEqual(MARK_FLOOR_PX)
    expect(wiltLeafLength(1 / 96)).toBeCloseTo(0.17)
  })

  it('draw the wilt ring only when asked, and nothing red anywhere', () => {
    const ring = recorder()
    drawWiltMark(ring.ctx, 1 / 40, 0.5)
    const bare = recorder()
    drawWiltMark(bare.ctx, 1 / 40, 0.5, false)
    const arcs = (calls: typeof ring.calls) => calls.filter((c) => c.name === 'arc').length
    expect(arcs(ring.calls)).toBeGreaterThan(arcs(bare.calls))
    for (const draw of [
      (r: ReturnType<typeof recorder>) => drawWiltMark(r.ctx, 1 / 24, 1),
      (r: ReturnType<typeof recorder>) => drawSnipMark(r.ctx, 1 / 24, true),
      (r: ReturnType<typeof recorder>) => drawDashRail(r.ctx, 1 / 24, 6),
      (r: ReturnType<typeof recorder>) => drawBird(r.ctx, 1 / 48, 0.5),
    ]) {
      const r = recorder()
      draw(r)
      const colours = r.calls
        .flatMap((c) => c.args)
        .filter((a): a is string => typeof a === 'string' && a.startsWith('#'))
      expect(colours).not.toContain(PALETTE.danger)
      expect(colours).not.toContain(PALETTE.apple)
    }
  })
})

describe('a Compost Tea ghost', () => {
  // SNIPS: a Lancegrass on (1,1), the Leafcutter cuts it as it steps level with it (some half a second in).
  const wilted = createWorld(SNIPS, 1, TEST_DEFS)
  step(wilted, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }])
  step(wilted, [{ type: 'call' }])
  for (let t = 0; t < 120 && wilted.plants[0]!.wilt <= 0; t++) step(wilted, [])
  const cam = { ...camera, cols: wilted.cols, rows: wilted.rows }

  function over(x: number, y: number, check = checkBonus(wilted, 'tea', x, y)) {
    const rec = recorder()
    createGhostLayer(() => null).drawOver(
      rec.ctx,
      wilted,
      view({ camera: cam, ghost: { kind: 'bonus', bonus: 'tea', x, y, check, breaksDare: false } }),
      800,
      600,
      1,
    )
    expect(rec.problems).toEqual([])
    return rec.calls
  }
  const dew = (calls: ReturnType<typeof over>) =>
    calls.filter((c) => c.name === 'set fillStyle' && c.args[0] === PALETTE.dew).length
  // The outline round the plants of its ring (check.cells) is the aim, drawn whatever the verdict: the
  // rounded cells it adds to the path, against the same drawing with no cells.
  const outlines = (calls: ReturnType<typeof over>) => calls.filter((c) => c.name === 'arcTo').length

  it('poured on a wilted plant shows its droplets and its cure', () => {
    expect(wilted.plants[0]!.wilt).toBeGreaterThan(0)
    const check = checkBonus(wilted, 'tea', 1, 1)
    expect(check.reason).toBeNull()
    expect(check.cured).toEqual([wilted.plants[0]!.id])
    expect(dew(over(1, 1))).toBeGreaterThan(0)
  })

  it('refused draws no gains: no droplet and no cure tick on the plants of its ring', () => {
    // Regression: tea aimed at the empty cell beside a wilted plant is refused ('target'), yet the sim
    // lists the plant its ring would reach (haste.test.ts pins that), and the ghost drew droplets and a
    // cure tick on a drop that can never happen.
    const check = checkBonus(wilted, 'tea', 2, 1)
    expect(check.reason).toBe('target')
    expect(check.plants).toEqual([wilted.plants[0]!.id])
    const drawn = over(2, 1, check)
    expect(dew(drawn)).toBe(0)
    expect(outlines(drawn)).toBeGreaterThan(outlines(over(2, 1, { ...check, cells: [] })))
    // exactly what the same refusal with nobody in its ring draws
    expect(drawn).toEqual(over(2, 1, { ...check, plants: [], cured: [] }))
  })

  it('in calm promises nothing, also on a plant: calm is checked before the target', () => {
    // The ruling is "only a drop that would land shows gains". A gate on reason !== 'target' would show
    // droplets in calm for tea aimed at an empty cell too, since 'calm' masks 'target' (checkBonus).
    const calm = createWorld(SNIPS, 1, TEST_DEFS)
    step(calm, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }])
    const plant = calm.plants[0]!.id
    for (const [x, y] of [
      [1, 1],
      [2, 1],
    ] as const) {
      const check = checkBonus(calm, 'tea', x, y)
      expect(check.reason).toBe('calm')
      expect(check.plants).toEqual([plant])
      const rec = recorder()
      createGhostLayer(() => null).drawOver(
        rec.ctx,
        calm,
        view({ camera: cam, ghost: { kind: 'bonus', bonus: 'tea', x, y, check, breaksDare: false } }),
        800,
        600,
        1,
      )
      expect(dew(rec.calls)).toBe(0)
    }
  })

  it('in the moment after another drop promises nothing, also on a plant it would cure; the outline stays', () => {
    // The third refusal a player can aim (an empty bonus cannot be armed): the shared cooldown.
    const busy = createWorld(SNIPS, 1, TEST_DEFS)
    step(busy, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }])
    step(busy, [{ type: 'call' }])
    for (let t = 0; t < 120 && busy.plants[0]!.wilt <= 0; t++) step(busy, [])
    expect(busy.plants[0]!.wilt).toBeGreaterThan(0)
    step(busy, [{ type: 'bonus', bonus: 'spray', x: 6, y: 2 }])
    expect(busy.bonusCooldown).toBeGreaterThan(0)
    const check = checkBonus(busy, 'tea', 1, 1)
    expect(check.reason).toBe('cooldown')
    expect(check.plants).toEqual([busy.plants[0]!.id])
    expect(check.cured).toEqual([busy.plants[0]!.id])
    const draw = (shown: typeof check) => {
      const rec = recorder()
      createGhostLayer(() => null).drawOver(
        rec.ctx,
        busy,
        view({
          camera: cam,
          ghost: { kind: 'bonus', bonus: 'tea', x: 1, y: 1, check: shown, breaksDare: false },
        }),
        800,
        600,
        1,
      )
      expect(rec.problems).toEqual([])
      return rec.calls
    }
    const drawn = draw(check)
    expect(dew(drawn)).toBe(0)
    expect(outlines(drawn)).toBeGreaterThan(outlines(draw({ ...check, cells: [] })))
  })
})

describe('mud', () => {
  const zone = (ttl: number, duration = 480): Zone => ({
    id: 1,
    bonus: 'can',
    x: 2.5,
    y: 2.5,
    radius: 0,
    cells: [1],
    ttl,
    duration,
  })
  it('settles in, holds, and fades over its last second without vanishing while it still slows', () => {
    expect(mudStrength(zone(480))).toBeGreaterThanOrEqual(0.5)
    expect(mudStrength(zone(240))).toBe(1)
    expect(mudStrength(zone(30))).toBeCloseTo(0.5)
    expect(mudStrength(zone(1))).toBeGreaterThan(0)
    expect(mudStrength(zone(0))).toBe(0)
  })
})

describe('the effects of slice 2', () => {
  it('show a strike’s full number, larger, with reduced motion too', () => {
    for (const reduced of [false, true]) {
      const fx = createEffects()
      fx.onEvents(
        [{ type: 'strike', bonus: 'whistle', insect: 1, kind: 'ant', x: 3.5, y: 3.5, damage: 250 }],
        world,
        0,
        reduced,
      )
      const rec = recorder()
      fx.draw(rec.ctx, view({ reducedMotion: reduced }))
      const texts = rec.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])
      expect(texts).toContain('250')
    }
    expect(MAX_NUMBER).toBeGreaterThanOrEqual(250)
    expect(BIG_NUMBER_SCALE).toBeGreaterThan(1)
  })

  it('show the bird that struck with reduced motion too: still, where it struck, with no feathers', () => {
    const fx = createEffects()
    const strike: SimEvent = {
      type: 'strike',
      bonus: 'whistle',
      insect: 1,
      kind: 'ant',
      x: 3.5,
      y: 3.5,
      damage: 250,
    }
    fx.onEvents([strike], world, 0, true)
    const places: string[] = []
    for (const age of [0.05, 0.2, 0.2, 0.2]) {
      fx.update(age)
      const rec = recorder()
      fx.draw(rec.ctx, view({ reducedMotion: true }))
      // The bird's one accent is its teal wing bars.
      expect(rec.colours.has(PALETTE.teal)).toBe(true)
      // The bird is placed, scaled and turned: the translate just before a scale and a rotate.
      const i = rec.calls.findIndex(
        (c, n) =>
          c.name === 'translate' && rec.calls[n + 1]?.name === 'scale' && rec.calls[n + 2]?.name === 'rotate',
      )
      const at = rec.calls[i]!
      places.push((at.args as number[]).map((v) => v.toFixed(2)).join(','))
    }
    expect(new Set(places).size).toBe(1)
    // A number and a bird; nothing flies off.
    expect(fx.count()).toBe(2)
  })

  it('light a charge’s rails softly with reduced motion: no flash at full strength', () => {
    const started: SimEvent = { type: 'dashStarted', insect: 2, x: 0.5, y: 2.5, heading: 1, cells: 5 }
    const alphaAt = (reduced: boolean, age: number): number => {
      const fx = createEffects()
      fx.onEvents([started], world, 0, reduced)
      fx.update(age)
      const rec = recorder()
      // The alpha each stroke is made at: every assignment is logged among the calls.
      const ctx = new Proxy(rec.ctx, {
        set(target, prop, value) {
          if (prop === 'globalAlpha') rec.calls.push({ name: 'alpha', args: [value] })
          return Reflect.set(target, prop, value)
        },
      })
      fx.draw(ctx, view({ reducedMotion: reduced }))
      let alpha = 1
      let strongest = 0
      for (const c of rec.calls) {
        if (c.name === 'alpha') alpha = c.args[0] as number
        if (c.name === 'stroke') strongest = Math.max(strongest, alpha)
      }
      return strongest
    }
    expect(alphaAt(false, 0)).toBe(1)
    expect(alphaAt(true, 0)).toBeLessThan(0.2)
    expect(alphaAt(true, 0.4)).toBeLessThan(0.8)
    expect(alphaAt(true, 0.4)).toBeGreaterThan(0.3)
  })

  it('burst for a spray but not for mud, tea or a whistle (each has its own)', () => {
    const fx = createEffects()
    fx.onEvents([used('whistle')], world, 0, false)
    expect(fx.count()).toBe(0)
    fx.onEvents([used('tea')], world, 0, false)
    expect(fx.count()).toBe(0)
    fx.onEvents([used('can', { cells: [12, 13, 14] })], world, 0, false)
    // the splash: a few drops a cell
    expect(fx.count()).toBe(9)
    fx.onEvents([used('can', { cells: [12, 13, 14] })], world, 0, true)
    expect(fx.count()).toBe(9)
  })

  it('hold the frame longer when a boss falls, and never with reduced motion', () => {
    const fx = createEffects()
    const fell: SimEvent = {
      type: 'died',
      insect: 9,
      kind: 'rhino',
      x: 3.5,
      y: 2.5,
      bounty: 60,
      source: 'plant',
    }
    fx.onEvents([fell], world, 0, false)
    expect(fx.takeHitStop()).toBe(BOSS_HIT_STOP_SECONDS)
    expect(BOSS_HIT_STOP_SECONDS).toBeGreaterThan(HIT_STOP_SECONDS)
    fx.onEvents([fell], world, 0, true)
    expect(fx.takeHitStop()).toBe(0)
  })

  it('lay a skid along the charge that ended, not along the heading the beetle turned to', () => {
    for (const transposed of [false, true]) {
      const charge = createWorld(CHARGE)
      const cam: Camera = { ...camera, cols: charge.cols, rows: charge.rows, transposed }
      const fx = createEffects()
      let started: Heading | -1 = -1
      let turned: Heading | -1 = -1
      step(charge, [{ type: 'call' }])
      for (let i = 0; i < 60 * 60 && turned < 0; i++) {
        step(charge)
        // Particles do not age without update(): everything this game threw is still there.
        fx.onEvents(charge.events, charge, i / 60, false)
        for (const e of charge.events) {
          if (e.type === 'dashStarted') started = e.heading
          if (e.type === 'dashEnded') turned = charge.insects.find((b) => b.id === e.insect)!.heading
        }
      }
      expect(started).toBeGreaterThanOrEqual(0)
      // The fixture's charge runs east and the beetle turns south where it ends.
      expect(turned).not.toBe(started)
      // Past the rail's flash and the dust: the skid alone is left of the charge.
      fx.update(0.5)
      const rec = recorder()
      fx.draw(rec.ctx, view({ camera: cam }))
      // The skid lies on the ground, under the insects.
      fx.drawGround(rec.ctx, view({ camera: cam }))
      const turns = rec.calls.filter((c) => c.name === 'rotate').map((c) => c.args[0] as number)
      expect(turns.length).toBe(1)
      expect(turns[0]).toBeCloseTo(headingToScreenAngle(cam, started as Heading))
    }
  })

  it('lay no skid strokes for a charge whose start they never saw', () => {
    const fx = createEffects()
    fx.onEvents([{ type: 'dashEnded', insect: 4, x: 2.5, y: 2.5 }], world, 0, true)
    const rec = recorder()
    fx.drawGround(rec.ctx, view())
    expect(rec.count('rotate')).toBe(0)
    expect(rec.count('stroke')).toBe(0)
  })

  it('rumble while a charge runs and stop the moment it does not', () => {
    const fx = createEffects()
    fx.rumble(true)
    fx.update(0.3)
    expect(Math.abs(fx.shakeX()) + Math.abs(fx.shakeY())).toBeGreaterThan(0)
    expect(Math.abs(fx.shakeX())).toBeLessThanOrEqual(RUMBLE_PIXELS)
    fx.rumble(false)
    expect(fx.shakeX()).toBe(0)
    expect(fx.shakeY()).toBe(0)
  })
})
