import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import { checkPlace, createWorld, plantCoverage, step } from '../sim/index.ts'
import type { LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import type { Camera } from './camera.ts'
import { pipRadius, pipX, pipY } from './art/index.ts'
import { easeOut } from './art/shared.ts'
import { gridToScreen } from './camera.ts'
import {
  BITE_COALESCE_SECONDS,
  DEW_SECONDS,
  HIT_STOP_SECONDS,
  LIMP_NUMBER_SCALE,
  MAX_PARTICLES,
  NUMBER_STEP_X,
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
    markedInsect: -1,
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
  limp: false,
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
      [
        {
          type: 'bonusUsed',
          bonus: 'spray',
          zone: 0,
          x: 3.5,
          y: 3.5,
          radius: 1.75,
          cells: [],
          plants: [],
          cured: [],
        },
      ],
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
        {
          type: 'bonusUsed',
          bonus: 'spray',
          zone: 0,
          x: 3.5,
          y: 3.5,
          radius: 1.75,
          cells: [],
          plants: [],
          cured: [],
        },
        {
          type: 'bonusUsed',
          bonus: 'fire',
          zone: 1,
          x: 3.5,
          y: 3.5,
          radius: 0,
          cells: [14, 15],
          plants: [],
          cured: [],
        },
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

describe('the blows of the full game', () => {
  const ALL = Object.keys(TEST_DEFS.plants) as PlantId[]
  const kindOf = (want: string): PlantId =>
    ALL.find((id) => TEST_DEFS.plants[id].tiers[0]?.attack?.kind === want && !TEST_DEFS.plants[id].wall)!

  /**
   * First Furrow of the fixtures, offering every plant, with a shot plant and a burr plant by the trail
   * and a wave on the field.
   */
  function field(): { world: World; shooter: number; burrer: number; bugs: number[] } {
    const { maxTier: _cap, ...open } = TEST_LEVELS[0]! as LevelDef
    const w = createWorld({ ...open, plants: ALL, startDew: 100000 }, 1, TEST_DEFS)
    const trail = new Set(w.routes.flat())
    const ids: number[] = []
    for (const kind of [kindOf('shot'), kindOf('burr')]) {
      for (let c = 0; c < w.cols * w.rows; c++) {
        const [x, y] = [c % w.cols, Math.floor(c / w.cols)]
        if (!checkPlace(w, kind, x, y).ok) continue
        if (!plantCoverage(w, kind, x, y, 1).some((cell) => trail.has(cell))) continue
        step(w, [{ type: 'place', plant: kind, x, y }])
        ids.push(w.plants.find((p) => p.x === x && p.y === y)!.id)
        break
      }
    }
    expect(ids).toHaveLength(2)
    step(w, [{ type: 'call' }])
    for (let i = 0; i < 6000 && w.insects.length < 2; i++) step(w)
    expect(w.insects.length).toBeGreaterThanOrEqual(2)
    return { world: w, shooter: ids[0]!, burrer: ids[1]!, bugs: w.insects.slice(0, 2).map((i) => i.id) }
  }

  const blow = (plant: number, limp: boolean): SimEvent => ({
    type: 'hit',
    insect: 1,
    plant,
    x: 2.5,
    y: 4.5,
    damage: 12,
    blocked: 0,
    limp,
  })

  /** How many particles `events` leave, from an empty pool. */
  function spawned(world: World, events: SimEvent[]): number {
    const fx = createEffects()
    fx.onEvents(events, world, 0, false)
    return fx.count()
  }

  it('shows the number of every shot’s blow and every blow on a limping bug, and not of a plain one', () => {
    const { world, shooter, burrer } = field()
    // A spark alone, as a line or ring blow has: the MVP's look is unchanged.
    expect(spawned(world, [blow(burrer, false)])).toBe(1)
    // A spark and its number.
    expect(spawned(world, [blow(shooter, false)])).toBe(2)
    expect(spawned(world, [blow(burrer, true)])).toBe(2)
  })

  it('sends a seed from a burst to each bug it hit, and puffs dully when it hit none', () => {
    const { world, shooter, bugs } = field()
    const burst = (targets: number[]): SimEvent => ({
      type: 'burst',
      plant: shooter,
      kind: kindOf('shot'),
      shot: 7,
      x: 2.5,
      y: 4.5,
      radius: 1,
      targets,
    })
    expect(spawned(world, [burst(bugs)])).toBe(1 + bugs.length)
    expect(spawned(world, [burst([])])).toBe(1)
    // A bug that is gone gets no seed.
    expect(spawned(world, [burst([...bugs, 99999])])).toBe(1 + bugs.length)
  })

  it('arcs a burr onto each bug it burred, sticks it there, and drops a husk when it wears off', () => {
    const { world, burrer, bugs } = field()
    const kind = kindOf('burr')
    const attack: SimEvent = {
      type: 'attack',
      plant: burrer,
      kind,
      tier: 1,
      cell: 0,
      arm: -1,
      reach: 0,
      targets: bugs,
      x: 2.5,
      y: 4.5,
      shot: -1,
      travel: 0,
    }
    expect(spawned(world, [attack])).toBe(bugs.length)
    const burred: SimEvent = {
      type: 'burred',
      insect: bugs[0]!,
      plant: burrer,
      perCell: 1,
      hops: 0,
      cells: 8,
    }
    expect(spawned(world, [burred])).toBe(1)
    expect(spawned(world, [{ type: 'burrDropped', insect: bugs[0]!, x: 2.5, y: 4.5 }])).toBe(1)
    const hop: SimEvent = {
      type: 'burrHopped',
      from: bugs[0]!,
      to: bugs[1]!,
      x0: 2.5,
      y0: 4.5,
      x1: 3.5,
      y1: 4.5,
      perCell: 1,
      hops: 0,
    }
    expect(spawned(world, [hop])).toBe(1)
  })

  it('streaks a dart for a plant that cannot strike near and a sting for one that can, however far the bug stands', () => {
    const { world, shooter } = field()
    // Instant shots with no splash, told apart by their band, as the sound tells them (audio/events.ts).
    const instant = ALL.filter((id) => {
      const attack = TEST_DEFS.plants[id].tiers[0]?.attack
      return (
        attack?.kind === 'shot' &&
        !(attack.travel !== undefined && attack.travel > 0) &&
        !(attack.splash !== undefined && attack.splash > 0)
      )
    })
    const near = instant.find((id) => {
      const a = TEST_DEFS.plants[id].tiers[0]!.attack
      return a.kind === 'shot' && a.minRange === 0
    })!
    const far = instant.find((id) => {
      const a = TEST_DEFS.plants[id].tiers[0]!.attack
      return a.kind === 'shot' && a.minRange > 0
    })!
    expect(near).toBeDefined()
    expect(far).toBeDefined()
    const plant = world.plants.find((p) => p.id === shooter)!
    /** What a streak of `kind` to a bug `cells` east of the plant's centre puts on the canvas. */
    const streak = (kind: PlantId, cells: number): { dart: boolean; sting: boolean } => {
      const fx = createEffects()
      const attack: SimEvent = {
        type: 'attack',
        plant: shooter,
        kind,
        tier: 1,
        cell: 0,
        arm: -1,
        reach: 0,
        targets: [],
        x: plant.x + 0.5 + cells,
        y: plant.y + 0.5,
        shot: -1,
        travel: 0,
      }
      fx.onEvents([attack], world, 0, false)
      const rec = recorder()
      fx.update(1 / 60)
      fx.draw(rec.ctx, view())
      return { dart: rec.colours.has(PALETTE.leafLight), sting: rec.count('quadraticCurveTo') > 0 }
    }
    const reach = (id: PlantId): { min: number; max: number } => {
      const a = TEST_DEFS.plants[id].tiers[0]!.attack
      return a.kind === 'shot' ? { min: a.minRange, max: a.maxRange } : { min: 0, max: 0 }
    }
    // A bug inside a band cell stands up to half a cell past the plant's reach: still the near plant's sting.
    expect(streak(near, reach(near).max + 0.1)).toEqual({ dart: false, sting: true })
    expect(streak(near, 0.6)).toEqual({ dart: false, sting: true })
    // And a bug at the very edge of a far plant's hollow is still that plant's dart.
    expect(streak(far, reach(far).min - 0.5)).toEqual({ dart: true, sting: false })
    expect(streak(far, reach(far).max)).toEqual({ dart: true, sting: false })
  })

  it('gives each number of a burst its own place, so four blows on one spot read as four numbers', () => {
    // Found in review: a burst's blows land on the cell's centre line, and its four numbers ran together
    // into one string ("22222222").
    const { world, shooter } = field()
    const base = Math.max(11, 0.3 * camera.cell)
    for (const turned of [false, true]) {
      const fx = createEffects()
      const rec = recorder()
      const one = blow(shooter, false) as Extract<SimEvent, { type: 'hit' }>
      const blows = [0, 1, 2, 3].map((i): SimEvent => ({ ...one, insect: i + 1, x: 2.5 + 0.1 * i }))
      fx.onEvents(blows, world, 0, false)
      // a second burst a moment later on the same bugs
      fx.update(0.1)
      fx.onEvents([{ ...one, insect: 9, x: 3.2 }], world, 0.1, false)
      fx.draw(rec.ctx, view({ camera: { ...camera, transposed: turned } }))
      const numbers = rec.calls
        .filter((c) => c.name === 'fillText')
        .map((c) => ({ x: c.args[1] as number, y: c.args[2] as number }))
      expect(numbers).toHaveLength(5)
      for (let a = 0; a < numbers.length; a++) {
        for (let b = a + 1; b < numbers.length; b++) {
          // two digits and their ink are under 1.5 sizes wide and one size high
          const apart =
            Math.abs(numbers[a]!.x - numbers[b]!.x) >= 1.5 * base ||
            Math.abs(numbers[a]!.y - numbers[b]!.y) >= base
          expect(apart, `numbers ${a} and ${b}${turned ? ' on a turned board' : ''}`).toBe(true)
        }
      }
    }
  })

  it('a lone number stays on its bug, and a place is freed once its number has grown old', () => {
    const { world, shooter } = field()
    const fx = createEffects()
    const rec = recorder()
    fx.onEvents([blow(shooter, false)], world, 0, false)
    fx.draw(rec.ctx, view())
    const first = rec.calls.find((c) => c.name === 'fillText')!
    expect(first.args[1]).toBeCloseTo(gridToScreen(camera, 2.5, 4.5).x, 9)
    // half a second on, the old number is fading: a new blow on the same spot takes the first place
    fx.update(0.5)
    fx.onEvents([blow(shooter, false)], world, 0.5, false)
    rec.clear()
    fx.draw(rec.ctx, view())
    const xs = rec.calls.filter((c) => c.name === 'fillText').map((c) => c.args[1] as number)
    expect(xs).toHaveLength(2)
    expect(xs.every((x) => Math.abs(x - gridToScreen(camera, 2.5, 4.5).x) < 1e-9)).toBe(true)
  })

  it('spreads a crowd that holds a limping bug’s number wider, so its double tick runs into no other number', () => {
    // Found in a look at a crowded fight: a limping bug's "24//" ran into the "60" beside it. The tick
    // runs right, into the place beside it, so the orders put a limping bug's number first, in a
    // left-hand place, in each of the six places, and in a crowd of limping numbers.
    const { world, shooter } = field()
    const one = blow(shooter, false) as Extract<SimEvent, { type: 'hit' }>
    const base = Math.max(11, 0.3 * camera.cell)
    const six = [0, 1, 2, 3, 4, 5]
    const orders: boolean[][] = [
      [false, true, false, true],
      [true, false, false, false],
      [false, false, true, false],
      ...six.map((k) => six.map((i) => i === k)),
      six.map(() => true),
    ]
    for (const limps of orders) {
      const fx = createEffects()
      fx.onEvents(
        limps.map((limp, i): SimEvent => ({ ...one, insect: i + 1, damage: 20 + i, limp })),
        world,
        0,
        false,
      )
      const rec = recorder()
      fx.draw(rec.ctx, view())
      // Each number's extent: its digits (about 0.62 of the size each, half on either side of its point)
      // and, on a limping bug's, the double tick that ends 1.24 sizes to the right of the point.
      const spans = limps.map((limp, i) => {
        const call = rec.calls.find((c) => c.name === 'fillText' && c.args[0] === String(20 + i))!
        const size = base * (limp ? LIMP_NUMBER_SCALE : 1)
        const x = call.args[1] as number
        return {
          left: x - 0.62 * size,
          right: x + (limp ? 1.24 : 0.62) * size,
          y: call.args[2] as number,
          size,
        }
      })
      const order = limps.map((limp) => (limp ? 'limping' : 'plain')).join(', ')
      for (let a = 0; a < spans.length; a++) {
        for (let b = a + 1; b < spans.length; b++) {
          const [p, q] = [spans[a]!, spans[b]!]
          const sideBySide = p.right <= q.left || q.right <= p.left
          const stacked = Math.abs(p.y - q.y) >= 0.5 * (p.size + q.size)
          expect(sideBySide || stacked, `${order}: numbers ${a + 1} and ${b + 1}`).toBe(true)
        }
      }
    }
  })

  it('in a long fight every number starts low and near its own bug: crowds do not chain along a file or grow old', () => {
    // Blows that keep landing (one every 0.1 s for three seconds), on one spot and marching along a file
    // of bugs 0.7 cells apart: each blow's number, told by its damage, is drawn first close to its point.
    const { world, shooter } = field()
    const one = blow(shooter, false) as Extract<SimEvent, { type: 'hit' }>
    const base = Math.max(11, 0.3 * camera.cell)
    // A number rises from 0.3 to 0.8 cells above its point over its 0.75 s life, and joins only a crowd
    // that has risen less than 0.3 s (effects.ts): so it is first drawn at most this high. Blows 0.1 s
    // apart make crowds of at most three on one spot and of two along the file (the third blow lands 1.4
    // cells from the first, past NUMBER_CROWD_CELLS), all in the bottom row of NUMBER_SLOTS. A number put
    // in the row above would join a crowd at least 0.1 s old and start some 0.85 cells up or more: this
    // bound fails it too.
    const LIFE = 0.75
    const CROWD = 0.3
    const highest = (0.3 + 0.5 * easeOut(CROWD / LIFE)) * camera.cell
    for (const march of [0, 0.7]) {
      const fx = createEffects()
      for (let i = 0; i < 30; i++) {
        const x = 1.5 + ((march * i) % 6)
        fx.onEvents([{ ...one, insect: i + 1, x, damage: 10 + i }], world, i * 0.1, false)
        const rec = recorder()
        fx.draw(rec.ctx, view())
        const own = rec.calls.find((c) => c.name === 'fillText' && c.args[0] === String(10 + i))!
        const point = gridToScreen(camera, x, one.y)
        const at = `blow ${i + 1}${march ? ' along the file' : ' on one spot'}`
        expect(Math.abs((own.args[1] as number) - point.x), `${at}: sideways`).toBeLessThanOrEqual(
          NUMBER_STEP_X * base + 0.8 * camera.cell,
        )
        const lift = point.y - (own.args[2] as number)
        expect(lift, `${at}: lifted`).toBeLessThanOrEqual(highest)
        expect(lift, `${at}: below its bug`).toBeGreaterThan(0)
        fx.update(0.1)
      }
    }
  })

  it('lays a husk and the specks of a burr on the ground: drawn by drawGround, under the insects, not by draw', () => {
    // Found in review: a speck drops where the burred bug stands, and drawn over the insects it sat on
    // the bug's shell ("Status effects never paint over an insect's body").
    const { world, bugs } = field()
    const fx = createEffects()
    fx.onEvents([{ type: 'burrDropped', insect: bugs[0]!, x: 2.5, y: 4.5 }], world, 0, false)
    fx.speck(3.5, 4.5)
    const over = recorder()
    fx.draw(over.ctx, view())
    expect(over.count('fill') + over.count('stroke') + over.count('fillText')).toBe(0)
    const ground = recorder()
    fx.drawGround(ground.ctx, view())
    expect(ground.colours.has(PALETTE.burr)).toBe(true)
    expect(ground.depth).toBe(0)
    // and the other way round: a blow's spark is no ground effect
    const spark = createEffects()
    spark.onEvents([hit(0)], world, 0, false)
    const under = recorder()
    spark.drawGround(under.ctx, view())
    expect(under.count('stroke')).toBe(0)
  })

  it('draws every new particle at every age, on a turned board too, without red', () => {
    const { world, shooter, burrer, bugs } = field()
    const fx = createEffects()
    const rec = recorder()
    fx.onEvents(
      [
        blow(shooter, true),
        {
          type: 'burst',
          plant: shooter,
          kind: kindOf('shot'),
          shot: 3,
          x: 2.5,
          y: 4.5,
          radius: 1,
          targets: bugs,
        },
        {
          type: 'burst',
          plant: shooter,
          kind: kindOf('shot'),
          shot: 4,
          x: 2.5,
          y: 4.5,
          radius: 1,
          targets: [],
        },
        {
          type: 'attack',
          plant: burrer,
          kind: kindOf('burr'),
          tier: 1,
          cell: 0,
          arm: -1,
          reach: 0,
          targets: bugs,
          x: 2.5,
          y: 4.5,
          shot: -1,
          travel: 0,
        },
        { type: 'burred', insect: bugs[0]!, plant: burrer, perCell: 1, hops: 0, cells: 8 },
        { type: 'burrDropped', insect: bugs[0]!, x: 2.5, y: 4.5 },
      ],
      world,
      0,
      false,
    )
    fx.speck(3.5, 4.5)
    fx.dud(4.5, 4.5)
    for (let i = 0; i < 90; i++) {
      fx.draw(rec.ctx, view())
      fx.draw(rec.ctx, view({ camera: { ...camera, transposed: true }, dewAnchor: null }))
      fx.update(1 / 60)
    }
    expect(rec.problems).toEqual([])
    expect(rec.depth).toBe(0)
    for (const red of [PALETTE.danger, PALETTE.apple]) expect(rec.colours.has(red)).toBe(false)
    expect(fx.count()).toBe(0)
  })
})
