/**
 * The renderer review page (dev/scene.html): real worlds built with the real simulation and drawn with
 * the real renderer, one per situation the player meets. A development tool, not part of the game.
 *
 *   dev/scene.html?scene=battle          calm | maze | battle | crowd | ghost-ok | ghost-bad |
 *                                        ghost-grow | ghost-spray | ghost-fire | selected | bitten | hints
 *                                        and, made to be stepped: pop | thrust | lash | death | bloom |
 *                                        ignite | gaits
 *   &freeze=1     stop time after the scene is set up, for repeatable screenshots
 *   &advance=N    frozen: then play N more frames of 1/60 s, clock, hit-stop and all, and stop again
 *   &touch=1      aim with a finger: crosshair and bubble
 *   &reduced=1    reduced motion
 *   &bench=1      time 300 frames of the scene and print the cost per frame (battle and crowd keep the
 *                 field full); add &flush=1 to make the browser paint inside the timed part
 *
 * Motion is judged from film strips: a frozen page also offers window.__scene.advance(frames), which
 * plays on exactly as &advance does, so a script can shoot, step and shoot again. The scenes made to be
 * stepped stop a few frames before their moment (a blow, a bite, a death) or start it on the first
 * stepped frame (a placement, a bonus).
 *
 * Every scene uses a level from src/data. A scene that plants or drops a bonus plays a copy with a
 * budget of its own (staged(): dew, charges and tray), so that a retune of what a level starts with
 * cannot refuse a step of the set-up; e2e/scenes.spec.ts sets every scene up on every run. Some copies
 * also have other waves, because no real wave puts every species on the field at once. Nothing in a
 * world is ever written by hand; scenes are reached with commands and step().
 */
import { LEVELS, wave } from '../data/levels.ts'
import { TICK_DT, TICK_RATE } from '../sim/constants.ts'
import {
  checkBonus,
  checkGrow,
  checkPlace,
  cloneWorld,
  createWorld,
  plantCoverage,
  step,
} from '../sim/index.ts'
import type { BonusId, Command, LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import { cellCentreToScreen, fitCamera, gridToScreen } from './camera.ts'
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
  /** Commands for the first frame stepped after the freeze: the moment a film strip is about. */
  cue?: Command[]
}

/** What a frozen page offers a script that shoots film strips (window.__scene). */
interface SceneHook {
  /** Plays `frames` frames of 1/60 s (the cue goes out with the first) and returns the world's tick. */
  advance(frames: number): number
  /** Screen position (CSS pixels) of a point of the grid, and the size of a cell. */
  point(gx: number, gy: number): { x: number; y: number }
  cell: number
  /** Where the sim has each insect (the middle of the trail), on screen. */
  insects(): { id: number; kind: string; x: number; y: number }[]
  /** `struck` is the number of ticks since the plant last attacked, or -1. */
  plants(): { id: number; kind: string; x: number; y: number; struck: number }[]
  apple: { x: number; y: number }
  /** Where and on which tick insects died since the freeze, so a strip can be aimed at a death. */
  deaths: { x: number; y: number; tick: number; kind: string }[]
}

function level(id: string): LevelDef {
  const found = LEVELS.find((l) => l.id === id)
  if (!found) throw new Error(`no level "${id}"`)
  return found
}

/**
 * A shipping level's bed to stage a scene on: its terrain, burrows and waves, with a budget of the
 * scene's own. What a level starts with (dew, charges, which plants it offers) is balance, and it is
 * retuned; a review page must not stop working when it is.
 */
function staged(id: string): LevelDef {
  return {
    ...level(id),
    startDew: 900,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 9 },
      { id: 'fire', charges: 9 },
    ],
  }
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

/**
 * Steps `world` until `lead` ticks before the next tick on which an event `wanted` happens. The moment
 * is found on a copy, which the deterministic sim plays exactly as it will play the original.
 */
function untilBefore(world: World, wanted: (e: SimEvent) => boolean, lead: number, what: string): void {
  const copy = cloneWorld(world)
  copy.events.length = 0
  let ticks = 0
  let found = false
  while (!found && ticks < 9000) {
    step(copy)
    ticks++
    // A moment too close to wait `lead` ticks for is passed over for the next one.
    found = ticks > lead && copy.events.some(wanted)
    copy.events.length = 0
  }
  must(found, what)
  for (let i = 0; i < ticks - 1 - lead; i++) step(world)
  world.events.length = 0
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
 * A fight on Twin Burrows with every species out, a spray cloud and a fire (or, without `bonuses`, the
 * fight as it stands just before they are dropped). `crowd` is the number of insects to wait for; 60 or
 * more plays an endless stream instead, so the field stays that full while frames are timed (that
 * variant also gives the apple bites to spare, so the fight does not end).
 */
function battle(crowd: number, bonuses = true): Scene {
  const base = staged('twin-burrows')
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
  const world = createWorld({ ...base, appleBites: heavy ? 5000 : base.appleBites, waves })
  twinMaze(world)
  act(world, [{ type: 'call' }])
  const kinds = (): number => new Set(world.insects.map((i) => i.kind)).size
  until(
    world,
    () => kinds() === 4 && world.insects.length >= crowd && world.insects.some((i) => i.x > 4),
    `no moment with every species and ${crowd} insects`,
  )
  if (!bonuses) return { world, showTrail: true, warmup: 30 }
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

/**
 * Rockery folded into one long file that both burrows feed: the two streams meet head-on in the gap of
 * the top rock bar and walk the rest as one crowd, three folds deep.
 */
function foldedRockery(world: World): void {
  const plants: [PlantId, number, number][] = [
    // Close the top rock bar down to one gap, in the middle.
    ['bramblet', 0, 3],
    ['bramblet', 1, 3],
    ['bramblet', 5, 3],
    ['lancegrass', 7, 3],
    ['bramblet', 11, 3],
    ['bramblet', 12, 3],
    // First fold: a hedge under row 4, open only at the left edge.
    ['gumweed', 3, 5],
    ['coilvine', 7, 5],
    // Second fold: back to the right under it, down past the low rock bar.
    ['bramblet', 0, 7],
    ['bramblet', 1, 7],
    ['bramblet', 2, 7],
    ['bramblet', 3, 7],
  ]
  for (let x = 1; x <= 12; x++) if (x !== 3 && x !== 7) plants.push(['bramblet', x, 5])
  plant(world, plants)
}

/**
 * The crowd: 80 to 100 insects of every species from both burrows of Rockery, walking one folded file.
 * Endless streams (and an apple with bites to spare) hold the field that full for as long as it takes.
 * Frozen, a spray cloud sits over the thick of the first fold, where every bug is hurt on every tick;
 * `bench` drops it by the apple instead, where it does not thin the crowd while frames are timed.
 */
function crowd(bench: boolean): Scene {
  const base = staged('rockery')
  const waves = [
    wave(
      '400A@0.98/E1',
      '400A@0.98+0.49/E2',
      '400P@0.85+0.2/E1',
      '400P@0.85+0.6/E2',
      '200R@2.45+1/E1',
      '200R@2.45+2.2/E2',
      '60S@10/E1',
      '60S@10+5/E2',
    ),
  ]
  const world = createWorld({ ...base, appleBites: 9000, waves })
  foldedRockery(world)
  act(world, [{ type: 'call' }])
  // The slowest species needs half a minute to reach the apple; only then has the count settled.
  for (let i = 0; i < (bench ? 45 : 30) * TICK_RATE; i++) step(world)
  world.events.length = 0
  const kinds = (): number => new Set(world.insects.map((i) => i.kind)).size
  const full = (): boolean => kinds() === 4 && world.insects.length >= 88 && world.insects.length <= 100
  until(world, full, 'no moment with every species and 88 to 100 insects')
  act(world, [{ type: 'bonus', bonus: 'spray', x: bench ? 5 : 4, y: bench ? 8 : 4 }])
  return { world, showTrail: true, warmup: 30 }
}

const SCENES: Record<string, (bench: boolean) => Scene> = {
  calm: () => ({ world: createWorld(level('first-furrow')), showTrail: true }),

  maze: () => {
    const world = createWorld(staged('rockery'))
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

  battle: (bench) => battle(bench ? 60 : 16),

  crowd: (bench) => crowd(bench),

  'ghost-ok': () => {
    const world = createWorld(staged('twin-burrows'))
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
    const world = createWorld(staged('twin-burrows'))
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
    const world = createWorld(staged('twin-burrows'))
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
    const world = createWorld(staged('twin-burrows'))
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
    const world = createWorld(staged('rockery'))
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
    // Stop four frames short of the next bite, so a strip stepped from here shows it land.
    untilBefore(world, (e) => e.type === 'bite', 4, 'nothing bit the apple')
    return { world, showTrail: false, warmup: 0 }
  },

  // --- made to be stepped: each stops just short of its moment, or starts it with the cue -----------

  pop: () => {
    const world = createWorld(staged('rockery'))
    plant(world, [
      ['bramblet', 4, 5],
      ['bramblet', 8, 5],
    ])
    const cue: Command[] = [
      { type: 'place', plant: 'bramblet', x: 5, y: 5 },
      { type: 'place', plant: 'lancegrass', x: 6, y: 5 },
      { type: 'place', plant: 'coilvine', x: 7, y: 5 },
      { type: 'place', plant: 'gumweed', x: 6, y: 4 },
    ]
    return { world, showTrail: true, cue }
  },

  thrust: () => {
    const { world } = battle(12, false)
    untilBefore(world, (e) => e.type === 'attack' && e.kind === 'lancegrass', 32, 'no Lancegrass struck')
    return { world, showTrail: true, warmup: 30 }
  },

  lash: () => {
    const { world } = battle(12, false)
    untilBefore(world, (e) => e.type === 'attack' && e.kind === 'coilvine', 32, 'no Coilvine struck')
    return { world, showTrail: true, warmup: 30 }
  },

  death: () => {
    const { world } = battle(12, false)
    untilBefore(world, (e) => e.type === 'died' && e.kind !== 'aphid', 32, 'nothing died')
    return { world, showTrail: true, warmup: 30 }
  },

  bloom: () => {
    const { world } = battle(12, false)
    return { world, showTrail: true, warmup: 30, cue: [{ type: 'bonus', bonus: 'spray', x: 3, y: 3 }] }
  },

  ignite: () => {
    const { world } = battle(12, false)
    return { world, showTrail: true, warmup: 30, cue: [{ type: 'bonus', bonus: 'fire', x: 1, y: 6 }] }
  },

  gaits: () => {
    // One of each species on an open bed, so every gait can be watched without a crowd round it.
    const waves = [wave('1S', '1A+3.2', '1P+4.4', '1R+6.4')]
    const world = createWorld({ ...level('first-furrow'), waves })
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length === 4, 'the four species never walked together')
    for (let i = 0; i < 40; i++) step(world)
    world.events.length = 0
    must(world.insects.length === 4, 'one of the four left too soon')
    return { world, showTrail: false, warmup: 30 }
  },

  hints: () => {
    const world = createWorld(staged('twin-burrows'))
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
const SCENES_THAT_FIGHT = new Set(['battle', 'crowd', 'ghost-spray', 'ghost-fire', 'bitten'])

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
  let scene = build(bench)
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
  const tick = (commands?: Command[]): void => {
    step(scene.world, commands)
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
    // They are read back like the timed ones: frames left queued are not free, the browser paints the
    // whole backlog inside whichever later call fills its queue, and that call would get the blame.
    for (let i = 0; i < 20; i++) {
      tick()
      frame(TICK_DT)
      if (pixels) pixels.getImageData(0, 0, 1, 1)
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
          `median ${sixty[sixty.length >> 1]!.toFixed(2)} ms, ` +
          `p95 ${sixty[Math.floor(sixty.length * 0.95)]!.toFixed(2)} ms; `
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

    // From here the page only moves when it is told to, one sixtieth of a second at a time, the way
    // the game loop would: the clock runs, a hit-stop holds the sim, and every frame is drawn.
    let cue = scene.cue
    let hold = 0
    const advance = (frames: number): number => {
      for (let i = 0; i < frames; i++) {
        time += TICK_DT
        hold = Math.max(0, hold - TICK_DT)
        if (hold <= 0) {
          tick(cue)
          cue = undefined
          for (const e of events) {
            if (e.type !== 'died') continue
            deaths.push({ ...gridToScreen(camera, e.x, e.y), tick: scene.world.tick, kind: e.kind })
          }
        }
        hold += renderer.takeHitStop()
        frame(TICK_DT)
      }
      return scene.world.tick
    }
    const deaths: SceneHook['deaths'] = []
    const hook: SceneHook = {
      advance,
      deaths,
      point: (gx, gy) => gridToScreen(camera, gx, gy),
      get cell() {
        return camera.cell
      },
      insects: () =>
        scene.world.insects.map((i) => ({ id: i.id, kind: i.kind, ...gridToScreen(camera, i.x, i.y) })),
      plants: () =>
        scene.world.plants.map((p) => ({
          id: p.id,
          kind: p.kind,
          ...gridToScreen(camera, p.x + 0.5, p.y + 0.5),
          struck: p.lastAttackTick < 0 ? -1 : scene.world.tick - p.lastAttackTick,
        })),
      get apple() {
        return cellCentreToScreen(camera, scene.world.appleCell)
      },
    }
    ;(window as unknown as { __scene: SceneHook }).__scene = hook
    advance(Math.max(0, Math.floor(Number(params.get('advance') ?? 0)) || 0))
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
      scene = build(false)
      renderer.reset(scene.world)
    }
    frame(dt)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

start()
