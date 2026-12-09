/**
 * The renderer review page (dev/scene.html): real worlds built with the real simulation and drawn with
 * the real renderer, one per situation the player meets. A development tool, not part of the game.
 *
 *   dev/scene.html?scene=battle          calm | maze | battle | ghost-ok | ghost-bad | ghost-grow |
 *                                        ghost-spray | ghost-fire | selected | bitten | hints
 *   &freeze=1     stop time after the scene is set up, for repeatable screenshots
 *   &touch=1      aim with a finger: crosshair and bubble
 *   &reduced=1    reduced motion
 *   &bench=1      time 300 frames of the scene and print the cost per frame (battle keeps 60+ bugs out);
 *                 add &flush=1 to make the browser paint inside the timed part
 *
 * Every scene uses a level from src/data. Two of them play a copy of the level with other waves (and
 * more dew), because no real wave puts every species on the field at once: `battle`, and `battle` with
 * bench=1. Nothing in a world is ever written by hand; scenes are reached with commands and step().
 */
import { LEVELS, wave } from '../data/levels.ts'
import { TICK_DT, TICK_RATE } from '../sim/constants.ts'
import { checkBonus, checkGrow, checkPlace, createWorld, plantCoverage, step } from '../sim/index.ts'
import type { BonusId, Command, LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import { cellCentreToScreen, fitCamera } from './camera.ts'
import type { Camera } from './camera.ts'
import { POP_SECONDS } from './pose.ts'
import { createRenderer } from './renderer.ts'
import type { Ghost, ViewState } from './types.ts'

interface Scene {
  world: World
  showTrail: boolean
  /** The aimed item, worked out afresh every frame because the world moves under it. */
  ghost?: (world: World) => Ghost | null
  selectedPlant?: number
  hintCells?: number[]
  /** Ticks to play through the renderer before freezing, so effects are caught in mid-air. */
  warmup?: number
  /** After the warm-up a frozen scene plays on until this holds (and fails if it never does). */
  ready?: (world: World) => boolean
}

function level(id: string): LevelDef {
  const found = LEVELS.find((l) => l.id === id)
  if (!found) throw new Error(`no level "${id}"`)
  return found
}

function must(condition: boolean, what: string): void {
  if (!condition) throw new Error(`scene set-up failed: ${what}`)
}

/** Steps once with `commands` and fails loudly if the sim refused any of them. */
function act(world: World, commands: Command[]): void {
  step(world, commands)
  for (const e of world.events) {
    if (e.type === 'rejected') throw new Error(`scene set-up failed: ${e.command} refused (${e.reason})`)
  }
  world.events.length = 0
}

/** Plants in calm and waits out the placement pop, so a frozen scene shows settled plants. */
function plant(world: World, plants: [PlantId, number, number][]): void {
  act(
    world,
    plants.map(([kind, x, y]) => ({ type: 'place', plant: kind, x, y })),
  )
  for (let i = 0; i < 12; i++) step(world)
  world.events.length = 0
  must(
    world.plants.every((p) => world.tick - p.bornTick >= POP_SECONDS * TICK_RATE),
    'a plant is still popping',
  )
}

/** Steps until `done`, or fails after `limit` ticks. */
function until(world: World, done: () => boolean, what: string, limit = 6000): void {
  for (let i = 0; i < limit && !done(); i++) {
    step(world)
    world.events.length = 0
  }
  must(done(), what)
}

function plantGhost(world: World, kind: PlantId, x: number, y: number): Ghost {
  return {
    kind: 'plant',
    plant: kind,
    x,
    y,
    check: checkPlace(world, kind, x, y),
    coverage: plantCoverage(world, kind, x, y),
    grow: false,
    growOk: false,
  }
}

function bonusGhost(world: World, bonus: BonusId, x: number, y: number): Ghost {
  return { kind: 'bonus', bonus, x, y, check: checkBonus(world, bonus, x, y) }
}

/** Twin Burrows with a two-fold maze: both trails are pulled round the pond past the same attackers. */
function twinMaze(world: World): void {
  plant(world, [
    ['bramblet', 2, 0],
    ['bramblet', 2, 1],
    ['bramblet', 2, 2],
    ['lancegrass', 2, 3],
    ['bramblet', 2, 8],
    ['bramblet', 2, 7],
    ['bramblet', 2, 6],
    ['lancegrass', 2, 5],
    ['coilvine', 4, 4],
    ['bramblet', 8, 2],
    ['bramblet', 8, 3],
    ['lancegrass', 8, 4],
    ['bramblet', 8, 5],
    ['bramblet', 8, 6],
  ])
}

/**
 * A fight on Twin Burrows with every species out, a spray cloud and a fire. `crowd` is the number of
 * insects to wait for; 60 or more plays an endless stream instead, so the field stays that full while
 * frames are timed (that variant also gives the apple bites to spare, so the fight does not end).
 */
function battle(crowd: number): Scene {
  const base = level('twin-burrows')
  const heavy = crowd >= 60
  const waves = heavy
    ? [
        wave(
          '6S@2/E1',
          '6S@2/E2',
          '150A@0.16/E2',
          '150A@0.16/E1',
          '120P@0.1+1/E1',
          '120P@0.1+1/E2',
          '40R@0.3+2/E2',
          '40R@0.3+2/E1',
        ),
      ]
    : [
        wave(
          '2S@3/E1',
          '10A@0.7/E2',
          '14P@0.25+1/E1',
          '6R@0.6+5/E2',
          '8A@0.8+4/E1',
          '1S+5/E2',
          '6R@0.6+7/E1',
          '12P@0.25+8/E2',
        ),
      ]
  const world = createWorld({ ...base, startDew: 700, appleBites: heavy ? 5000 : base.appleBites, waves })
  twinMaze(world)
  act(world, [{ type: 'call' }])
  const kinds = (): number => new Set(world.insects.map((i) => i.kind)).size
  until(
    world,
    () => kinds() === 4 && world.insects.length >= crowd && world.insects.some((i) => i.x > 4),
    `no moment with every species and ${crowd} insects`,
  )
  // Spray over the first fold, then (after the shared cooldown) fire on the lower trail.
  act(world, [{ type: 'bonus', bonus: 'spray', x: 3, y: 3 }])
  until(world, () => world.bonusCooldown === 0, 'the bonus cooldown never ended')
  act(world, [{ type: 'bonus', bonus: 'fire', x: 1, y: 6 }])
  must(world.zones.length === 2, 'spray and fire are not both burning')
  must(kinds() === 4, 'a species died out while the bonuses were dropped')
  must(world.insects.length >= crowd, 'the crowd thinned out while the bonuses were dropped')
  // Freeze on a Lancegrass in mid-thrust, with the whole of its strike played through the renderer.
  const thrusting = (w: World): boolean =>
    w.plants.some(
      (p) => p.kind === 'lancegrass' && w.tick - p.lastAttackTick >= 4 && w.tick - p.lastAttackTick <= 9,
    )
  return { world, showTrail: true, warmup: 30, ready: thrusting }
}

const SCENES: Record<string, () => Scene> = {
  calm: () => ({ world: createWorld(level('first-furrow')), showTrail: true }),

  maze: () => {
    const world = createWorld(level('rockery'))
    plant(world, [
      ['bramblet', 0, 3],
      ['bramblet', 1, 3],
      ['bramblet', 11, 3],
      ['bramblet', 12, 3],
      ['bramblet', 8, 6],
      ['bramblet', 9, 6],
      ['bramblet', 10, 6],
      ['bramblet', 11, 6],
      ['lancegrass', 4, 6],
      ['coilvine', 6, 5],
    ])
    return { world, showTrail: true }
  },

  battle: () => battle(16),

  'ghost-ok': () => {
    const world = createWorld(level('twin-burrows'))
    plant(world, [
      ['bramblet', 3, 0],
      ['bramblet', 3, 1],
      ['bramblet', 3, 2],
      ['bramblet', 3, 6],
      ['bramblet', 3, 7],
      ['bramblet', 3, 8],
    ])
    must(checkPlace(world, 'lancegrass', 3, 5).ok, 'the legal placement is not legal')
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'lancegrass', 3, 5) }
  },

  'ghost-bad': () => {
    const world = createWorld(level('twin-burrows'))
    plant(world, [
      ['bramblet', 3, 0],
      ['bramblet', 3, 1],
      ['bramblet', 3, 2],
      ['bramblet', 3, 3],
      ['bramblet', 3, 5],
      ['bramblet', 3, 6],
      ['bramblet', 3, 7],
      ['bramblet', 3, 8],
    ])
    const check = checkPlace(world, 'coilvine', 3, 4)
    must(check.reason === 'blocks', 'the placement does not block')
    must(check.routes !== null && check.routes.some((r) => r === null), 'no route is cut')
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'coilvine', 3, 4) }
  },

  'ghost-grow': () => {
    const world = createWorld(level('twin-burrows'))
    plant(world, [
      ['bramblet', 3, 0],
      ['bramblet', 3, 1],
      ['bramblet', 3, 2],
      ['bramblet', 3, 3],
      ['bramblet', 3, 6],
      ['bramblet', 3, 7],
      ['bramblet', 3, 8],
    ])
    must(checkGrow(world, 3, 3, 'coilvine').ok, 'the wall cannot grow')
    return {
      world,
      showTrail: true,
      ghost: (w) => ({
        kind: 'plant',
        plant: 'coilvine',
        x: 3,
        y: 3,
        check: checkPlace(w, 'coilvine', 3, 3),
        coverage: plantCoverage(w, 'coilvine', 3, 3),
        grow: true,
        growOk: checkGrow(w, 3, 3, 'coilvine').ok,
      }),
    }
  },

  'ghost-spray': () => {
    const { world } = battle(12)
    until(world, () => world.bonusCooldown === 0, 'the bonus cooldown never ended')
    must(checkBonus(world, 'spray', 6, 6).ok, 'spray cannot be dropped')
    return { world, showTrail: true, ghost: (w) => bonusGhost(w, 'spray', 6, 6) }
  },

  'ghost-fire': () => {
    const world = createWorld(level('twin-burrows'))
    plant(world, [
      ['bramblet', 2, 0],
      ['bramblet', 2, 1],
      ['bramblet', 2, 2],
      ['lancegrass', 2, 3],
      ['lancegrass', 2, 5],
      ['bramblet', 2, 6],
      ['bramblet', 2, 7],
      ['bramblet', 2, 8],
    ])
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length >= 4, 'no insects came')
    must(checkBonus(world, 'fire', 1, 4).ok, 'fire cannot be dropped')
    return { world, showTrail: true, ghost: (w) => bonusGhost(w, 'fire', 1, 4) }
  },

  selected: () => {
    const world = createWorld(level('rockery'))
    plant(world, [
      ['bramblet', 0, 3],
      ['bramblet', 1, 3],
      ['bramblet', 11, 3],
      ['bramblet', 12, 3],
      ['bramblet', 8, 6],
      ['bramblet', 9, 6],
      ['bramblet', 10, 6],
      ['bramblet', 11, 6],
      ['lancegrass', 4, 6],
      ['coilvine', 6, 5],
    ])
    const lance = world.plants.find((p) => p.kind === 'lancegrass')
    must(lance !== undefined, 'no Lancegrass to select')
    return { world, showTrail: true, selectedPlant: lance!.id }
  },

  bitten: () => {
    const world = createWorld(level('first-furrow'))
    const ax = world.level.apple.x + 0.5
    const ay = world.level.apple.y + 0.5
    const near = (): boolean => world.insects.some((i) => Math.abs(i.x - ax) + Math.abs(i.y - ay) < 1.1)
    // Nothing is planted, so every ant gets through: wave one, then wave two until six bites are left.
    for (let guard = 0; guard < 4 && world.bites > 6; guard++) {
      act(world, [{ type: 'call' }])
      until(
        world,
        () => world.phase !== 'wave' || (world.bites === 6 && near()),
        'the wave never ended',
        9000,
      )
    }
    must(world.bites === 6 && near(), 'no moment with six bites left and an insect at the apple')
    return { world, showTrail: false, warmup: 0 }
  },

  hints: () => {
    const world = createWorld(level('twin-burrows'))
    plant(world, [
      ['bramblet', 3, 0],
      ['bramblet', 3, 1],
      ['bramblet', 3, 2],
    ])
    const cols = world.cols
    return { world, showTrail: true, hintCells: [3 * cols + 3, 7 * cols + 7] }
  },
}

// ---------------------------------------------------------------------------------------------------

const params = new URLSearchParams(location.search)
const sceneName = params.get('scene') ?? 'calm'
const frozen = params.get('freeze') === '1'
const touch = params.get('touch') === '1'
const reducedMotion = params.get('reduced') === '1'
const bench = params.get('bench') === '1'
/** The clock value every frozen shot uses. */
const FROZEN_TIME = 2.3

/** Scenes that restart when their fight is over, so the page never goes quiet. */
const SCENES_THAT_FIGHT = new Set(['battle', 'ghost-spray', 'ghost-fire', 'bitten'])

function fit(world: World): Camera {
  const width = window.innerWidth
  const height = window.innerHeight
  // Leave the room a HUD would take: a bar on top, a tray below.
  const top = 40
  const bottom = height > width ? 84 : 56
  return fitCamera(
    world.cols,
    world.rows,
    { x: 0, y: top, width, height: height - top - bottom },
    { margin: 0.7 },
  )
}

function start(): void {
  const canvas = document.getElementById('scene') as HTMLCanvasElement
  const info = document.getElementById('info') as HTMLElement
  const build = SCENES[sceneName]
  if (!build) {
    info.textContent = `unknown scene "${sceneName}". Try: ${Object.keys(SCENES).join(', ')}`
    return
  }
  const renderer = createRenderer(canvas)
  let scene = bench && sceneName === 'battle' ? battle(60) : build()
  let camera = fit(scene.world)
  let time = frozen ? FROZEN_TIME : 0
  const events: SimEvent[] = []

  const resize = (): void => {
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1)
    camera = fit(scene.world)
  }
  window.addEventListener('resize', resize)
  resize()
  renderer.reset(scene.world)

  const view = (): ViewState => {
    const ghost = scene.ghost ? scene.ghost(scene.world) : null
    const target = ghost ? cellCentreToScreen(camera, ghost.y * scene.world.cols + ghost.x) : null
    return {
      camera,
      time,
      paused: false,
      reducedMotion,
      ghost,
      touch,
      // A finger covers the cell it points at: a little below and right of its centre.
      pointer: target ? { x: target.x + 4, y: target.y + 6 } : null,
      selectedPlant: scene.selectedPlant ?? -1,
      hintCells: scene.hintCells ?? [],
      showTrail: scene.showTrail,
      dewAnchor: { x: 28, y: 20 },
    }
  }

  /** One tick of the sim, its events handed to the renderer the way the game loop will. */
  const tick = (): void => {
    step(scene.world)
    events.length = 0
    for (const e of scene.world.events) events.push(e)
    scene.world.events.length = 0
    renderer.onEvents(events, scene.world)
  }

  const frame = (dt: number): void => {
    renderer.draw(scene.world, view(), dt)
  }

  if (bench) {
    // Canvas calls are only queued by the browser; with flush=1 a pixel is read back after every frame,
    // which makes it paint there and then, so the time includes the rasterising.
    const flush = params.get('flush') === '1'
    const pixels = flush ? canvas.getContext('2d', { willReadFrequently: false }) : null
    const frames = 300
    const costs: number[] = []
    // Frames with no more than 80 insects out, timed apart: "a battle with 60 insects".
    const sixty: number[] = []
    let most = 0
    let fewest = Infinity
    // A few frames first, so the one-off costs (the background cache, the JIT) are not in the numbers.
    for (let i = 0; i < 20; i++) {
      tick()
      frame(TICK_DT)
    }
    for (let i = 0; i < frames; i++) {
      tick()
      time += TICK_DT
      most = Math.max(most, scene.world.insects.length)
      fewest = Math.min(fewest, scene.world.insects.length)
      const before = performance.now()
      frame(TICK_DT)
      if (pixels) pixels.getImageData(0, 0, 1, 1)
      const cost = performance.now() - before
      costs.push(cost)
      if (scene.world.insects.length >= 60 && scene.world.insects.length <= 80) sixty.push(cost)
    }
    // And the one-off: a full repaint of the cached background, as after a resize.
    renderer.reset(scene.world)
    const before = performance.now()
    frame(TICK_DT)
    if (pixels) pixels.getImageData(0, 0, 1, 1)
    const repaint = performance.now() - before
    costs.sort((a, b) => a - b)
    sixty.sort((a, b) => a - b)
    const mean = costs.reduce((a, b) => a + b, 0) / frames
    const sixtyMean = sixty.reduce((a, b) => a + b, 0) / Math.max(1, sixty.length)
    info.textContent =
      `bench ${sceneName}${flush ? ' (flushed every frame)' : ' (draw calls only)'}: ${frames} frames, ` +
      `${fewest} to ${most} insects, ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x: ` +
      `mean ${mean.toFixed(2)} ms, median ${costs[frames >> 1]!.toFixed(2)} ms, ` +
      `p95 ${costs[Math.floor(frames * 0.95)]!.toFixed(2)} ms, max ${costs[frames - 1]!.toFixed(2)} ms; ` +
      (sixty.length > 0
        ? `the ${sixty.length} frames with 60 to 80 insects: mean ${sixtyMean.toFixed(2)} ms, ` +
          `median ${sixty[sixty.length >> 1]!.toFixed(2)} ms; `
        : '') +
      `background repaint ${repaint.toFixed(1)} ms`
    return
  }

  info.textContent = `${sceneName}${frozen ? ' (frozen)' : ''}${touch ? ' touch' : ''}`

  if (frozen) {
    // Play the last few ticks through the renderer so pops, sparks and turning insects are mid-flight.
    const ready = scene.ready
    let played = 0
    while (played < (scene.warmup ?? 0) || (ready && !ready(scene.world) && played < 600)) {
      tick()
      frame(TICK_DT)
      played++
    }
    must(!ready || ready(scene.world), 'the moment to freeze on never came')
    frame(0)
    return
  }

  let last = performance.now()
  let owed = 0
  let hold = 0
  const loop = (nowMs: number): void => {
    const dt = Math.min(0.1, Math.max(0, (nowMs - last) / 1000))
    last = nowMs
    time += dt
    hold = Math.max(0, hold - dt)
    if (hold <= 0) owed += dt
    let ticks = 0
    while (owed >= TICK_DT && ticks < 6) {
      owed -= TICK_DT
      ticks++
      tick()
    }
    hold += renderer.takeHitStop()
    if (scene.world.phase !== 'wave' && SCENES_THAT_FIGHT.has(sceneName)) {
      scene = build()
      renderer.reset(scene.world)
    }
    frame(dt)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

start()
