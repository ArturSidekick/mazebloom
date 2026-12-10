import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { TEST_DEFS, TEST_LEVELS, wave } from '../sim/fixtures.ts'
import {
  checkBonus,
  checkGrow,
  checkPlace,
  createWorld as createWorldWith,
  plantCoverage,
  step,
} from '../sim/index.ts'
import type { Command, LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import { fitCamera } from './camera.ts'
import type { Camera } from './camera.ts'
import { fakeCanvas, type FakeCanvas } from './recording.ts'
import { createRenderer } from './renderer.ts'
import type { Ghost, Renderer, ViewState } from './types.ts'

const WIDTH = 800
const HEIGHT = 600

// The frozen fixture beds and definitions (src/sim/fixtures.ts): a retune of the shipping levels moves
// none of the situations below. Every shipping level is drawn where a test says "every level".
const [FIRST, TWIN, ROCKERY] = TEST_LEVELS as [LevelDef, LevelDef, LevelDef]
const createWorld = (level: LevelDef): World => createWorldWith(level, 1, TEST_DEFS)

function camera(world: World, transpose: boolean): Camera {
  return fitCamera(world.cols, world.rows, { x: 0, y: 40, width: WIDTH, height: HEIGHT - 80 }, { transpose })
}

function view(world: World, over: Partial<ViewState> = {}): ViewState {
  return {
    camera: camera(world, false),
    time: 3.1,
    paused: false,
    reducedMotion: false,
    ghost: null,
    touch: false,
    pointer: null,
    selectedPlant: -1,
    upgradePreview: null,
    hintCells: [],
    showTrail: true,
    dewAnchor: { x: 30, y: 20 },
    ...over,
  }
}

/** Steps the world the way the game loop will: events go to the renderer, then the list is emptied. */
function tick(world: World, renderer: Renderer, commands: Command[] = []): SimEvent[] {
  step(world, commands)
  const events = world.events.slice()
  world.events.length = 0
  renderer.onEvents(events, world)
  return events
}

/** A fight on Twin Burrows with every species, walls, both attackers and room for both bonuses. */
function fight(): World {
  const level = {
    ...TWIN,
    startDew: 600,
    waves: [wave('1S/E1', '6A@0.5/E2', '8P@0.2+1/E1', '4R@0.5+1/E2'), wave('4A@1/E1')],
  }
  const world = createWorld(level)
  const plants: [PlantId, number, number][] = [
    ['bramblet', 2, 0],
    ['bramblet', 2, 1],
    ['lancegrass', 2, 2],
    ['coilvine', 2, 6],
    ['bramblet', 2, 7],
    ['bramblet', 2, 8],
  ]
  step(
    world,
    plants.map(([plant, x, y]) => ({ type: 'place', plant, x, y })),
  )
  expect(world.events.some((e) => e.type === 'rejected')).toBe(false)
  world.events.length = 0
  return world
}

function expectClean(fake: FakeCanvas): void {
  expect(fake.rec.problems).toEqual([])
  expect(fake.rec.depth).toBe(0)
  for (const off of fake.offscreen) {
    expect(off.problems).toEqual([])
    expect(off.depth).toBe(0)
  }
}

function plantGhost(world: World, plant: PlantId, x: number, y: number, grow = false): Ghost {
  return {
    kind: 'plant',
    plant,
    x,
    y,
    check: checkPlace(world, plant, x, y),
    coverage: plantCoverage(world, plant, x, y, 1),
    grow,
    growOk: grow && checkGrow(world, x, y, plant).ok,
    breaksDare: false,
  }
}

describe('createRenderer', () => {
  it('refuses a canvas without a 2D context', () => {
    const broken = { getContext: () => null } as unknown as HTMLCanvasElement
    expect(() => createRenderer(broken)).toThrow()
  })

  it('sizes the canvas in device pixels on resize', () => {
    const fake = fakeCanvas()
    const renderer = createRenderer(fake.canvas)
    renderer.resize(390, 700, 3)
    expect(fake.canvas.width).toBe(1170)
    expect(fake.canvas.height).toBe(2100)
    renderer.resize(0, 0, 0)
    expect(fake.canvas.width).toBe(1)
  })

  it('draws a calm field of every level in both orientations', () => {
    for (const level of LEVELS) {
      for (const transpose of [false, true]) {
        const world = createWorldWith(level)
        const fake = fakeCanvas()
        const renderer = createRenderer(fake.canvas)
        renderer.resize(WIDTH, HEIGHT, 2)
        renderer.reset(world)
        renderer.draw(world, view(world, { camera: camera(world, transpose) }), 1 / 60)
        expectClean(fake)
        expect(fake.rec.count('drawImage')).toBe(1)
      }
    }
  })

  it('plays a whole fight, with bonuses, through every kind of view without one bad call', () => {
    for (const transpose of [false, true]) {
      for (const reducedMotion of [false, true]) {
        const world = fight()
        const fake = fakeCanvas()
        const renderer = createRenderer(fake.canvas)
        renderer.resize(WIDTH, HEIGHT, 2)
        renderer.reset(world)
        const cam = camera(world, transpose)
        const seen = new Set<string>()
        let time = 0
        tick(world, renderer, [{ type: 'call' }])
        for (let i = 0; i < 1500 && world.phase === 'wave'; i++) {
          const commands: Command[] = []
          if (i === 200) commands.push({ type: 'bonus', bonus: 'spray', x: 1, y: 1 })
          if (i === 330) commands.push({ type: 'bonus', bonus: 'fire', x: 1, y: 7 })
          if (i === 340) commands.push({ type: 'place', plant: 'bramblet', x: 5, y: 3 })
          for (const e of tick(world, renderer, commands)) seen.add(e.type)
          time += 1 / 60
          // Every few ticks a frame, cycling through what the player may be aiming.
          if (i % 7 !== 0) continue
          const ghosts: (Ghost | null)[] = [
            null,
            plantGhost(world, 'lancegrass', 6, 6),
            plantGhost(world, 'gumweed', 5, 4),
            plantGhost(world, 'coilvine', 2, 0, true),
            {
              kind: 'bonus',
              bonus: 'spray',
              x: 4,
              y: 4,
              check: checkBonus(world, 'spray', 4, 4),
              breaksDare: false,
            },
            {
              kind: 'bonus',
              bonus: 'fire',
              x: 5,
              y: 4,
              check: checkBonus(world, 'fire', 5, 4),
              breaksDare: false,
            },
          ]
          const ghost = ghosts[(i / 7) % ghosts.length]!
          renderer.draw(
            world,
            view(world, {
              camera: cam,
              time,
              reducedMotion,
              ghost,
              touch: i % 2 === 0,
              pointer: i % 3 === 0 ? null : { x: 300, y: 200 },
              selectedPlant: i % 5 === 0 ? world.plants[2]!.id : -1,
              hintCells: i % 4 === 0 ? [14, 40, 9999] : [],
              showTrail: i % 6 !== 0,
              dewAnchor: i % 11 === 0 ? null : { x: 30, y: 20 },
            }),
            7 / 60,
          )
          expect(fake.rec.depth).toBe(0)
        }
        expectClean(fake)
        // The fight really exercised the renderer: plants struck, bugs died, bonuses opened, a bug bit.
        for (const type of ['attack', 'hit', 'died', 'bonusUsed', 'rejected', 'spawned']) {
          expect(seen.has(type)).toBe(true)
        }
        // The background was painted once for the whole fight.
        expect(fake.offscreen[0]!.count('fillRect')).toBeGreaterThan(0)
      }
    }
  })

  it('reports a hit-stop after a bite, once, and never with reduced motion', () => {
    for (const reducedMotion of [false, true]) {
      const world = createWorld(FIRST)
      const fake = fakeCanvas()
      const renderer = createRenderer(fake.canvas)
      renderer.resize(WIDTH, HEIGHT, 1)
      renderer.reset(world)
      renderer.draw(world, view(world, { reducedMotion }), 1 / 60)
      expect(renderer.takeHitStop()).toBe(0)
      let bitten = false
      tick(world, renderer, [{ type: 'call' }])
      for (let i = 0; i < 2000 && !bitten; i++) bitten = tick(world, renderer).some((e) => e.type === 'bite')
      expect(bitten).toBe(true)
      expect(renderer.takeHitStop()).toBe(reducedMotion ? 0 : 0.04)
      expect(renderer.takeHitStop()).toBe(0)

      // The shake is a whole-frame translate made before anything is drawn; reduced motion never shakes.
      fake.rec.clear()
      renderer.draw(world, view(world, { reducedMotion }), 1 / 60)
      const names = fake.rec.calls.map((c) => c.name)
      const beforeBackground = names.slice(0, names.indexOf('drawImage'))
      expect(beforeBackground.includes('translate')).toBe(!reducedMotion)
      expectClean(fake)
    }
  })

  it('shakes by whole device pixels, fills only the uncovered slivers, and stands straight in a pause', () => {
    const dpr = 3
    const world = createWorld(FIRST)
    const fake = fakeCanvas()
    const renderer = createRenderer(fake.canvas)
    renderer.resize(WIDTH, HEIGHT, dpr)
    renderer.reset(world)
    renderer.draw(world, view(world), 1 / 60)
    let bitten = false
    tick(world, renderer, [{ type: 'call' }])
    for (let i = 0; i < 2000 && !bitten; i++) bitten = tick(world, renderer).some((e) => e.type === 'bite')
    expect(bitten).toBe(true)

    let shaken = 0
    for (let frame = 0; frame < 8; frame++) {
      fake.rec.clear()
      renderer.draw(world, view(world), 1 / 60)
      const calls = fake.rec.calls
      const background = calls.findIndex((c) => c.name === 'drawImage')
      const before = calls.slice(0, background)
      const move = before.find((c) => c.name === 'translate')
      if (!move) continue
      shaken++
      // A whole number of device pixels: the cached background is copied, not resampled.
      for (const arg of move.args as number[])
        expect(Math.abs(arg * dpr - Math.round(arg * dpr))).toBeLessThan(1e-9)
      // Only the strips the moved frame leaves bare are filled, never the whole canvas.
      for (const fill of before.filter((c) => c.name === 'fillRect')) {
        const [, , w, h] = fill.args as number[]
        expect(Math.min(w!, h!)).toBeLessThanOrEqual(6)
      }
    }
    expect(shaken).toBeGreaterThan(3)

    // Bitten again, then paused in the middle of the shake: the board is not left askew.
    renderer.onEvents([{ type: 'bite', insect: 0, kind: 'ant', bites: 1, bitesLeft: 1 }], world)
    renderer.draw(world, view(world), 1 / 60)
    fake.rec.clear()
    renderer.draw(world, view(world, { paused: true }), 1 / 60)
    const names = fake.rec.calls.map((c) => c.name)
    expect(names.slice(0, names.indexOf('drawImage')).includes('translate')).toBe(false)
    expectClean(fake)
  })

  it('reset forgets the old world: no particles carry over', () => {
    const world = createWorld(FIRST)
    const fake = fakeCanvas()
    const renderer = createRenderer(fake.canvas)
    renderer.resize(WIDTH, HEIGHT, 1)
    renderer.reset(world)
    renderer.onEvents([{ type: 'bite', insect: 0, kind: 'ant', bites: 1, bitesLeft: 19 }], world)
    renderer.reset(createWorld(FIRST))
    expect(renderer.takeHitStop()).toBe(0)
  })

  it('holds plants, the apple and the burrows still with reduced motion: the idle clock stands', () => {
    // Every kind of plant, settled (past its pop), so only the idle clock could move a sprite.
    const world = createWorld({
      ...FIRST,
      startDew: 1000,
      plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    })
    const plants: [PlantId, number, number][] = [
      ['bramblet', 2, 0],
      ['lancegrass', 2, 2],
      ['coilvine', 4, 4],
      ['gumweed', 6, 6],
    ]
    step(
      world,
      plants.map(([plant, x, y]) => ({ type: 'place', plant, x, y })),
    )
    expect(world.plants).toHaveLength(plants.length)
    for (let i = 0; i < 60; i++) step(world, [])
    world.events.length = 0
    const drawn = (time: number, reducedMotion: boolean): string => {
      const fake = fakeCanvas()
      const renderer = createRenderer(fake.canvas)
      renderer.resize(WIDTH, HEIGHT, 1)
      renderer.reset(world)
      renderer.draw(world, view(world, { time, reducedMotion, showTrail: false }), 1 / 60)
      return JSON.stringify(fake.rec.calls)
    }
    expect(drawn(9.7, true)).toBe(drawn(1.3, true))
    // the control: with full motion the same two frames differ
    expect(drawn(9.7, false)).not.toBe(drawn(1.3, false))
  })

  it('costs the same number of calls frame after frame on an idle field: nothing piles up', () => {
    const world = createWorld(ROCKERY)
    const fake = fakeCanvas()
    const renderer = createRenderer(fake.canvas)
    renderer.resize(WIDTH, HEIGHT, 1)
    renderer.reset(world)
    const counts: number[] = []
    for (let i = 0; i < 4; i++) {
      fake.rec.clear()
      renderer.draw(world, view(world, { time: 5, reducedMotion: true }), 1 / 60)
      counts.push(fake.rec.calls.length)
    }
    expect(new Set(counts).size).toBe(1)
  })
})
