import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { createWorld } from '../sim/index.ts'
import type { SimEvent } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import { pipRadius, pipX, pipY } from './art/index.ts'
import { gridToScreen } from './camera.ts'
import {
  BITE_COALESCE_SECONDS,
  DEW_SECONDS,
  HIT_STOP_SECONDS,
  MAX_PARTICLES,
  SHAKE_PIXELS,
  SHAKE_SECONDS,
  UPGRADE_BITS,
  createEffects,
} from './effects.ts'
import type { Effects } from './effects.ts'
import { PALETTE } from './palette.ts'
import { recorder } from './recording.ts'
import type { Recording } from './recording.ts'
import type { ViewState } from './types.ts'

// Twin Burrows of the frozen fixtures (src/sim/fixtures.ts): a retune moves nothing here.
const world = createWorld(TEST_LEVELS[1]!, 1, TEST_DEFS)
const camera: Camera = {
  cell: 40,
  originX: 20,
  originY: 20,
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
    hintCells: [],
    showTrail: false,
    dewAnchor: { x: 30, y: 12 },
    ...over,
  }
}

const bite: SimEvent = { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 19 }
const died: SimEvent = { type: 'died', insect: 1, kind: 'ant', x: 3.5, y: 2.5, bounty: 2, source: 'plant' }
const hit = (blocked: number): SimEvent => ({
  type: 'hit',
  insect: 1,
  plant: 0,
  x: 3.5,
  y: 2.5,
  damage: 7,
  blocked,
})

describe('the particle pool', () => {
  it('is empty and draws nothing when idle', () => {
    const fx = createEffects()
    const rec = recorder()
    fx.update(1 / 60)
    fx.draw(rec.ctx, view())
    expect(fx.count()).toBe(0)
    expect(rec.calls).toHaveLength(0)
  })

  it('spawns what each event asks for', () => {
    const fx = createEffects()
    fx.onEvents([{ type: 'placed', plant: 0, kind: 'bramblet', cell: 5, midWave: false }], world, 0, false)
    expect(fx.count()).toBe(1)
    // A puff, and the dew it returned flies to the counter (presentation.md, the events table).
    fx.onEvents([{ type: 'sold', kind: 'bramblet', cell: 5, refund: 10 }], world, 0, false)
    expect(fx.count()).toBe(3)
    fx.onEvents([hit(0)], world, 0, false)
    expect(fx.count()).toBe(4)
    // Armour took some of the blow: a spark and the number that got through.
    fx.onEvents([hit(3)], world, 0, false)
    expect(fx.count()).toBe(6)
    // Five leaves and a dew drop.
    fx.onEvents([died], world, 0, false)
    expect(fx.count()).toBe(12)
    fx.onEvents(
      [{ type: 'bonusUsed', bonus: 'spray', zone: 0, x: 3.5, y: 3.5, radius: 1.75, cells: [] }],
      world,
      0,
      false,
    )
    expect(fx.count()).toBe(13)
  })

  it('puts nothing on the canvas for a cleared wave or a refused call', () => {
    const fx = createEffects()
    fx.onEvents(
      [
        { type: 'waveCleared', wave: 0, bonus: 12, jar: 40 },
        { type: 'waveStarted', wave: 1, rush: false, bonus: 0 },
        { type: 'rejected', command: 'call', reason: 'fighting', x: -1, y: -1 },
        { type: 'rejected', command: 'sell', reason: 'wave', x: 2, y: 2 },
        { type: 'chargeGained', bonus: 'spray' },
      ],
      world,
      0,
      false,
    )
    expect(fx.count()).toBe(0)
  })

  it('marks a refused placement only when its cell is on the field', () => {
    const fx = createEffects()
    const refused = (x: number, y: number): SimEvent => ({
      type: 'rejected',
      command: 'place',
      reason: 'blocks',
      x,
      y,
    })
    fx.onEvents([refused(2, 3)], world, 0, false)
    expect(fx.count()).toBe(1)
    fx.onEvents([refused(-1, 3), refused(2.5, 3), refused(Number.NaN, 0), refused(99, 0)], world, 0, false)
    expect(fx.count()).toBe(1)
    fx.onEvents([{ type: 'rejected', command: 'bonus', reason: 'cooldown', x: 4, y: 4 }], world, 0, false)
    expect(fx.count()).toBe(2)
  })

  it('lets every particle die and returns to empty', () => {
    const fx = createEffects()
    fx.onEvents([died, hit(2), bite], world, 0, false)
    expect(fx.count()).toBeGreaterThan(0)
    for (let i = 0; i < 120; i++) fx.update(1 / 60)
    expect(fx.count()).toBe(0)
  })

  it('never grows past the pool, and keeps working after it was full', () => {
    const fx = createEffects()
    const many: SimEvent[] = []
    for (let i = 0; i < 100; i++) many.push(died)
    fx.onEvents(many, world, 0, false)
    expect(fx.count()).toBe(MAX_PARTICLES)
    const rec = recorder()
    fx.draw(rec.ctx, view())
    expect(rec.problems).toEqual([])
    for (let i = 0; i < 120; i++) fx.update(1 / 60)
    expect(fx.count()).toBe(0)
    fx.onEvents([died], world, 0, false)
    expect(fx.count()).toBe(6)
  })

  it('draws every kind of particle at every age without upsetting the canvas', () => {
    const fx = createEffects()
    const rec = recorder()
    fx.onEvents(
      [
        { type: 'placed', plant: 0, kind: 'bramblet', cell: 5, midWave: false },
        { type: 'grown', plant: 0, from: 'bramblet', into: 'coilvine', cell: 5, midWave: true },
        { type: 'sold', kind: 'bramblet', cell: 5, refund: 10 },
        hit(3),
        died,
        bite,
        { type: 'bonusUsed', bonus: 'spray', zone: 0, x: 3.5, y: 3.5, radius: 1.75, cells: [] },
        { type: 'bonusUsed', bonus: 'fire', zone: 1, x: 3.5, y: 3.5, radius: 0, cells: [14, 15] },
        { type: 'rejected', command: 'place', reason: 'blocks', x: 2, y: 3 },
        { type: 'upgraded', plant: 0, kind: 'coilvine', cell: 5, tier: 3, cost: 115, midWave: true },
        {
          type: 'reverted',
          plant: 0,
          cell: 5,
          from: 'coilvine',
          fromTier: 3,
          kind: 'bramblet',
          tier: 1,
          refund: 235,
        },
      ],
      world,
      0,
      false,
    )
    for (let i = 0; i < 60; i++) {
      fx.draw(rec.ctx, view())
      fx.draw(rec.ctx, view({ camera: { ...camera, transposed: true }, dewAnchor: null }))
      fx.update(1 / 60)
    }
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect(rec.calls.length).toBeGreaterThan(100)
  })

  it('flies the dew to the anchor, and skips it when there is none', () => {
    const fx = createEffects()
    fx.onEvents([died], world, 0, false)
    // Let the leaves go; the drop is still in the air just before it lands.
    for (let i = 0; i < 24; i++) fx.update(1 / 60)
    expect(24 / 60).toBeLessThan(DEW_SECONDS)
    const withAnchor = recorder()
    fx.draw(withAnchor.ctx, view())
    const translate = withAnchor.calls.find((c) => c.name === 'translate')
    expect(translate).toBeDefined()
    // Nearly at the anchor (30, 12) by now, far from where the insect died (160, 120).
    expect(Math.abs((translate!.args[0] as number) - 30)).toBeLessThan(15)
    const without = recorder()
    fx.draw(without.ctx, view({ dewAnchor: null }))
    expect(without.count('translate')).toBe(0)
  })

  it('reset drops everything', () => {
    const fx = createEffects()
    fx.onEvents([died, bite], world, 0, false)
    fx.reset()
    expect(fx.count()).toBe(0)
    expect(fx.shakeX()).toBe(0)
    expect(fx.takeHitStop()).toBe(0)
    expect(fx.flinch()).toBe(0)
  })
})

describe('an upgrade', () => {
  const upgraded: SimEvent = {
    type: 'upgraded',
    plant: 0,
    kind: 'lancegrass',
    cell: 2 * world.cols + 3,
    tier: 2,
    cost: 40,
    midWave: false,
  }
  /** Where the leaf bits are on the canvas: each is drawn in a cell of its own. */
  const bits = (rec: Recording): { x: number; y: number }[] =>
    rec.calls
      .filter((c) => c.name === 'translate')
      .map((c) => ({ x: c.args[0] as number, y: c.args[1] as number }))

  it('rings the cell and throws leaf bits off the plant', () => {
    const fx = createEffects()
    fx.onEvents([upgraded], world, 0, false)
    expect(fx.count()).toBe(1 + UPGRADE_BITS)
    const rec = recorder()
    fx.draw(rec.ctx, view())
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    expect(bits(rec)).toHaveLength(UPGRADE_BITS)
    expect(rec.colours.has(PALETTE.leafLight)).toBe(true)
    expect(rec.colours.has(PALETTE.danger)).toBe(false)
  })

  it('starts the bits at the rim of the plant and sends them outward, all the way round', () => {
    const fx = createEffects()
    fx.onEvents([upgraded], world, 0, false)
    const centre = { x: camera.originX + 3.5 * camera.cell, y: camera.originY + 2.5 * camera.cell }
    const away = (): number[] => {
      const rec = recorder()
      fx.draw(rec.ctx, view())
      return bits(rec).map((b) => Math.hypot(b.x - centre.x, b.y - centre.y) / camera.cell)
    }
    const start = away()
    // Not under the leaves, where a leaf bit could not be seen, and not yet off the plant's own cell.
    for (const d of start) {
      expect(d).toBeGreaterThan(0.25)
      expect(d).toBeLessThan(0.5)
    }
    for (let i = 0; i < 12; i++) fx.update(1 / 60)
    const later = away()
    for (let i = 0; i < later.length; i++) expect(later[i]!).toBeGreaterThan(start[i]!)
    // A burst, not a jet: the bits leave on both sides and up and down.
    const rec = recorder()
    fx.draw(rec.ctx, view())
    const spots = bits(rec)
    expect(spots.some((b) => b.x < centre.x) && spots.some((b) => b.x > centre.x)).toBe(true)
    expect(spots.some((b) => b.y < centre.y) && spots.some((b) => b.y > centre.y)).toBe(true)
  })

  it('with reduced motion: the ring alone, nothing flies', () => {
    const fx = createEffects()
    fx.onEvents([upgraded], world, 0, true)
    expect(fx.count()).toBe(1)
    const rec = recorder()
    fx.draw(rec.ctx, view({ reducedMotion: true }))
    expect(bits(rec)).toHaveLength(0)
  })

  it('is over within a second', () => {
    const fx = createEffects()
    fx.onEvents([upgraded], world, 0, false)
    for (let i = 0; i < 60; i++) fx.update(1 / 60)
    expect(fx.count()).toBe(0)
  })
})

describe('a grow and a sale', () => {
  const cell = 2 * world.cols + 3
  const grown: SimEvent = {
    type: 'grown',
    plant: 0,
    from: 'bramblet',
    into: 'coilvine',
    cell,
    midWave: false,
  }
  const sold = (refund: number): SimEvent => ({ type: 'sold', kind: 'coilvine', cell, refund })
  const count = (event: SimEvent, reduced = false): number => {
    const fx = createEffects()
    fx.onEvents([event], world, 0, reduced)
    return fx.count()
  }
  const drawn = (event: SimEvent, reduced = false, ages = 1): Recording => {
    const fx = createEffects()
    fx.onEvents([event], world, 0, reduced)
    for (let i = 0; i < ages; i++) fx.update(1 / 60)
    const rec = recorder()
    fx.draw(rec.ctx, view({ reducedMotion: reduced }))
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    return rec
  }

  it('a grow pops with the ring of a placement and throws leaf bits, as an upgrade does', () => {
    expect(count(grown)).toBe(1 + UPGRADE_BITS)
    expect(drawn(grown).colours.has(PALETTE.leafLight)).toBe(true)
  })

  it('a grow with reduced motion: the ring alone, nothing flies', () => {
    expect(count(grown, true)).toBe(1)
  })

  it('a sale puffs and flies the dew it returned to the counter', () => {
    expect(count(sold(30))).toBe(2)
    // Half way, the drop is between the cell and the anchor (30, 12): it is drawn, translated there.
    const rec = drawn(sold(30), false, 12)
    const translate = rec.calls.find((c) => c.name === 'translate')
    expect(translate).toBeDefined()
    const from = gridToScreen(camera, 3.5, 2.5)
    expect(translate!.args[0] as number).toBeLessThan(from.x)
  })

  it('a sale that returned nothing flies no drop', () => {
    expect(count(sold(0))).toBe(1)
  })

  it('a sale with reduced motion still flies the dew, as a death and an undo do: it says where the money went', () => {
    expect(count(sold(30), true)).toBe(2)
  })
})

describe('an undo', () => {
  const cell = 2 * world.cols + 3
  const reverted = (over: Partial<Extract<SimEvent, { type: 'reverted' }>> = {}): SimEvent => ({
    type: 'reverted',
    plant: 0,
    cell,
    from: 'lancegrass',
    fromTier: 3,
    kind: 'lancegrass',
    tier: 1,
    refund: 100,
    ...over,
  })
  const count = (event: SimEvent, reduced = false): number => {
    const fx = createEffects()
    fx.onEvents([event], world, 0, reduced)
    return fx.count()
  }
  /** The falling pips on the canvas: the discs filled in sprout green. */
  function pips(fx: Effects, cam: Camera = camera): { x: number; y: number; r: number }[] {
    const rec = recorder()
    fx.draw(rec.ctx, view({ camera: cam, dewAnchor: null }))
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    return rec.calls
      .filter((c, i) => c.name === 'arc' && rec.calls[i + 1]?.args[0] === PALETTE.sprout)
      .map((c) => ({ x: c.args[0] as number, y: c.args[1] as number, r: c.args[2] as number }))
  }

  it('rings the cell, flies the dew home and drops a pip for every tier taken back', () => {
    // The ring, the drop, and two pips, one pip, none.
    expect(count(reverted({ fromTier: 3, tier: 1 }))).toBe(4)
    expect(count(reverted({ fromTier: 3, tier: 2 }))).toBe(3)
    expect(count(reverted({ fromTier: 2, tier: 1 }))).toBe(3)
    expect(count(reverted({ fromTier: 1, tier: 1 }))).toBe(2)
  })

  it('drops every pip of an attacker that goes back to being the wall it grew from', () => {
    expect(count(reverted({ from: 'coilvine', fromTier: 3, kind: 'bramblet', tier: 1 }))).toBe(4)
    expect(count(reverted({ from: 'coilvine', fromTier: 2, kind: 'bramblet', tier: 1 }))).toBe(3)
    expect(count(reverted({ from: 'coilvine', fromTier: 1, kind: 'bramblet', tier: 1 }))).toBe(2)
  })

  it('flies no drop when nothing was returned', () => {
    expect(count(reverted({ refund: 0 }))).toBe(3)
    expect(count(reverted({ refund: 0, fromTier: 1 }))).toBe(1)
  })

  it('with reduced motion: the ring and the drop, no pip falls', () => {
    expect(count(reverted(), true)).toBe(2)
    expect(count(reverted({ refund: 0 }), true)).toBe(1)
  })

  it('starts each pip where it sat on the plant and lets it fall down the screen, on a turned board too', () => {
    for (const transposed of [false, true]) {
      const cam: Camera = { ...camera, transposed }
      const fx = createEffects()
      fx.onEvents([reverted()], world, 0, false)
      const start = pips(fx, cam)
      expect(start).toHaveLength(2)
      const px = 1 / cam.cell
      const centre = gridToScreen(cam, 3.5, 2.5)
      const xs = start.map((p) => p.x).sort((a, b) => a - b)
      expect(xs[0]).toBeCloseTo(centre.x + pipX(2, 0, px) * cam.cell)
      expect(xs[1]).toBeCloseTo(centre.x + pipX(2, 1, px) * cam.cell)
      for (const p of start) {
        expect(p.y).toBeCloseTo(centre.y + pipY(px) * cam.cell)
        expect(p.r).toBeCloseTo(pipRadius(px) * cam.cell)
      }
      for (let i = 0; i < 12; i++) fx.update(1 / 60)
      const later = pips(fx, cam)
      expect(later).toHaveLength(2)
      for (const p of later) {
        expect(p.y).toBeGreaterThan(centre.y + pipY(px) * cam.cell + 0.05 * cam.cell)
        expect(p.r).toBeLessThan(pipRadius(px) * cam.cell)
      }
      for (let i = 0; i < 30; i++) fx.update(1 / 60)
      expect(fx.count()).toBe(0)
    }
  })

  it('draws the lone pip of a second tier in the middle of the base', () => {
    const fx = createEffects()
    fx.onEvents([reverted({ fromTier: 2, tier: 1, refund: 0 })], world, 0, false)
    const [pip] = pips(fx)
    expect(pip!.x).toBeCloseTo(gridToScreen(camera, 3.5, 2.5).x)
  })
})

describe('a bite', () => {
  it('shakes the screen by at most six pixels for 150 ms', () => {
    const fx = createEffects()
    fx.onEvents([bite], world, 0, false)
    let peak = 0
    for (let i = 0; i < 8; i++) {
      fx.update(1 / 60)
      peak = Math.max(peak, Math.abs(fx.shakeX()), Math.abs(fx.shakeY()))
      expect(Math.abs(fx.shakeX())).toBeLessThanOrEqual(SHAKE_PIXELS)
      expect(Math.abs(fx.shakeY())).toBeLessThanOrEqual(SHAKE_PIXELS)
    }
    expect(peak).toBeGreaterThan(1)
    fx.update(SHAKE_SECONDS)
    expect(fx.shakeX()).toBe(0)
    expect(fx.shakeY()).toBe(0)
  })

  it('asks for a 40 ms hit-stop once, however many bugs bite at once', () => {
    const fx = createEffects()
    fx.onEvents([bite, bite, bite], world, 0, false)
    expect(fx.takeHitStop()).toBe(HIT_STOP_SECONDS)
    expect(fx.takeHitStop()).toBe(0)
  })

  it('makes the apple flinch, fading out', () => {
    const fx = createEffects()
    fx.onEvents([bite], world, 0, false)
    expect(fx.flinch()).toBe(1)
    fx.update(0.1)
    expect(fx.flinch()).toBeGreaterThan(0)
    expect(fx.flinch()).toBeLessThan(1)
    fx.update(1)
    expect(fx.flinch()).toBe(0)
  })

  it('with reduced motion: no shake, no hit-stop, and one effect per 300 ms', () => {
    const fx = createEffects()
    fx.onEvents([bite, bite, bite], world, 10, true)
    expect(fx.count()).toBe(1)
    fx.update(1 / 60)
    expect(fx.shakeX()).toBe(0)
    expect(fx.shakeY()).toBe(0)
    expect(fx.takeHitStop()).toBe(0)
    fx.onEvents([bite], world, 10 + BITE_COALESCE_SECONDS - 0.05, true)
    expect(fx.count()).toBe(1)
    fx.onEvents([bite], world, 10 + BITE_COALESCE_SECONDS + 0.05, true)
    expect(fx.count()).toBe(2)
  })

  it('without reduced motion every bite throws a chunk', () => {
    const fx = createEffects()
    fx.onEvents([bite, bite, bite], world, 10, false)
    expect(fx.count()).toBe(3)
  })
})

describe('a refused command', () => {
  it('flashes its cross, but holds it steady with reduced motion', () => {
    const refused: SimEvent = { type: 'rejected', command: 'place', reason: 'blocks', x: 2, y: 3 }
    const strokesOver = (reduced: boolean): number[] => {
      const fx = createEffects()
      fx.onEvents([refused], world, 0, reduced)
      const seen: number[] = []
      for (let i = 0; i < 18; i++) {
        const rec = recorder()
        fx.draw(rec.ctx, view({ reducedMotion: reduced }))
        seen.push(rec.count('stroke'))
        fx.update(1 / 60)
      }
      return seen
    }
    expect(strokesOver(false)).toContain(0)
    expect(strokesOver(true)).not.toContain(0)
  })
})
