/**
 * The renderer review page (dev/scene.html): real worlds built with the real simulation and drawn with
 * the real renderer, one per situation the player meets. A development tool, not part of the game.
 *
 *   dev/scene.html?scene=battle          calm | maze | battle | crowd | ghost-ok | ghost-bad |
 *                                        ghost-grow | ghost-spray | ghost-fire | ghost-dare | selected |
 *                                        bitten | hints | tiers | paving | shots | band | blinds |
 *                                        burr-aim | burrs | snips | snips-ghost | snips-walk | rails |
 *                                        charge | stench |
 *                                        heal | strike | wilt | ghost-can | ghost-tea | mud
 *                                        and, made to be stepped: pop | thrust | lash | death | bloom |
 *                                        ignite | gaits | upgrade | undo | burst | sting | tea | swoop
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
 *
 * Three things no shipping level has yet are staged the same way: tiers on a copy without the level's
 * tier cap, paving on a copy of Rockery with flagstones laid over some of its soil (paved()), and the
 * four plants of the full game on a copy that offers all eight (armed()). The insects and bonuses of
 * slice 2 are staged on First Furrow's long straight lane (lane()): its waves are the scene's own, and
 * its tray holds the Watering Can, the Compost Tea and the Bird Whistle beside the MVP two.
 */
import { LEVELS, wave } from '../data/levels.ts'
import type { WaveDef } from '../sim/types.ts'
import { TICK_DT, TICK_RATE } from '../sim/constants.ts'
import {
  checkBonus,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  cloneWorld,
  createWorld,
  plantAtCell,
  plantBand,
  plantCoverage,
  sightLost,
  step,
  topTier,
  wouldBreakDare,
} from '../sim/index.ts'
import type { BonusId, Command, LevelDef, PlantId, SimEvent, World } from '../sim/types.ts'
import { cellCentreToScreen, fitCamera, gridToScreen } from './camera.ts'
import type { Camera } from './camera.ts'
import { POP_SECONDS } from './pose.ts'
import { dashRails, snipMarks } from './previews.ts'
import { createRenderer } from './renderer.ts'
import { plantGhost } from './sceneghost.ts'
import type { Ghost, ViewState } from './types.ts'

interface Scene {
  world: World
  showTrail: boolean
  /** The insect to ring (ViewState.markedInsect); without it, the one an aimed strike would take. */
  marked?: (world: World) => number
  /** The aimed item, worked out afresh every frame because the world moves under it. */
  ghost?: (world: World) => Ghost | null
  selectedPlant?: number
  /** The next tier's cells of the selected plant, as the shell hands them (ViewState.upgradePreview). */
  upgradePreview?: (world: World) => number[] | null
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
  plants(): { id: number; kind: string; tier: number; x: number; y: number; struck: number }[]
  apple: { x: number; y: number }
  /** The centre on screen of every cell of the level's map drawn with `char` ('=' paving, '.' soil). */
  ground(char: string): { x: number; y: number }[]
  /** Where and on which tick insects died since the freeze, so a strip can be aimed at a death. */
  deaths: { x: number; y: number; tick: number; kind: string }[]
  /** Pods in the air: where each lands on screen, its splash in CSS pixels and its target cap. */
  shots(): { x: number; y: number; radius: number; pips: number }[]
  /** Insects carrying a burr, on screen, with the share of its wear left. */
  burred(): { x: number; y: number; left: number }[]
  /**
   * The cells of the selected plant's band it cannot see (plantBand less coverage) and the ones it
   * covers, each as the screen centre of the cell with its grid place.
   */
  band(): { lit: SceneCell[]; hidden: SceneCell[] }
  /** What the aimed plant would cost the sighted plants (Ghost.blinds). */
  blinds(): SceneCell[]
  /** Bare cells: walkable, with nothing on them and off every trail. What a mark is told apart from. */
  bare(): SceneCell[]
  /**
   * The sim's own facts about the aimed or selected burr plant, raw, so a test can work out the line and
   * the stretch from the rule and not from the trail's code: the routes it is judged on (the previewed
   * ghost.check.routes for an aimed one, world.routes for a standing one), its coverage, its burr's
   * wear in cells (-1: it never wears off) and the grid's width. Null when no burr plant is.
   */
  burr(): { routes: (number[] | null)[]; coverage: number[]; cells: number; cols: number } | null
  /**
   * What the field marks, as the renderer works it out from the sim (previews.ts): the plants wearing the
   * scissors (and those struck), the cells of each rail, and the insect ringed; each with its screen point.
   */
  marks(): {
    snips: { id: number; x: number; y: number }[]
    struck: number[]
    /** The aimed plant would be cut: the scissors are on the ghost. */
    ghost: boolean
    rails: SceneCell[][]
    marked: { id: number; x: number; y: number } | null
  }
  /** Cells of mud on the field, as screen centres. */
  mud(): SceneCell[]
}

/** A cell as the hook gives it: the screen centre, and its place on the grid. */
interface SceneCell {
  x: number
  y: number
  gx: number
  gy: number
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

/**
 * A staged bed where every plant may reach its own top tier, with the dew for it. The three shipping
 * levels cap the tier at 1; the cap is taken off the copy (an absent maxTier means no cap).
 */
function uncapped(id: string): LevelDef {
  const { maxTier: _cap, ...open } = staged(id)
  return { ...open, startDew: 5000 }
}

/** A staged bed with flagstones laid over the soil cells `cells` ([x, y] each). */
function paved(id: string, cells: readonly (readonly [number, number])[]): LevelDef {
  const base = staged(id)
  const rows = base.terrain.map((row) => [...row])
  for (const [x, y] of cells) {
    must(rows[y]?.[x] === '.', `(${x}, ${y}) is not soil to pave`)
    rows[y]![x] = '='
  }
  return { ...base, terrain: rows.map((row) => row.join('')) }
}

/** Every plant of the full game, the four of the MVP first, in the order the tray shows them. */
const ALL_PLANTS: PlantId[] = [
  'bramblet',
  'lancegrass',
  'coilvine',
  'gumweed',
  'scatterpod',
  'hitchburr',
  'arrowleaf',
  'duskbloom',
]

/** A staged bed that offers all eight plants with no tier cap: no shipping level offers the new four yet. */
function armed(id: string): LevelDef {
  return { ...uncapped(id), plants: ALL_PLANTS }
}

/**
 * First Furrow's bed (one straight trail along the middle row, nine cells, with soil above and below)
 * with waves of the scene's own and all five bonuses, nine charges each. The ground of slice 2's scenes.
 */
function lane(waves: WaveDef[]): LevelDef {
  return {
    ...staged('first-furrow'),
    waves,
    bonuses: [
      { id: 'spray', charges: 9 },
      { id: 'fire', charges: 9 },
      { id: 'can', charges: 9 },
      { id: 'tea', charges: 9 },
      { id: 'whistle', charges: 9 },
    ],
  }
}

/**
 * A clump of attackers round (2, 3) on the lane, a pair further on, and a sturdy Stink Bug (three times
 * the hp, so it reaches the clump through it) that the Bird Whistle ends beside the clump: its stench
 * wilts what stands within its reach. Returns when something has wilted and a bonus may be dropped again.
 */
function stenchClump(): World {
  const world = createWorld(lane([{ ...wave('1K', '6A@1+3'), hpScale: 3 }, wave('1A')]))
  plant(world, [
    ['lancegrass', 1, 3],
    ['gumweed', 2, 3],
    ['lancegrass', 3, 3],
    ['lancegrass', 6, 3],
    ['lancegrass', 7, 3],
  ])
  act(world, [{ type: 'call' }])
  until(world, () => (first(world, 'stink')?.x ?? 0) >= 2.4, 'the Stink Bug never reached the clump')
  act(world, [{ type: 'bonus', bonus: 'whistle', x: 2, y: 4 }])
  until(world, () => world.plants.some((p) => p.wilt > 0), 'nothing wilted')
  until(world, () => world.bonusCooldown === 0, 'the bonus cooldown never ended')
  return world
}

/** The first live insect of `kind`, or null. */
function first(world: World, kind: string): World['insects'][number] | null {
  return world.insects.find((i) => i.kind === kind && i.hp > 0) ?? null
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

/**
 * Raises the plant on (x, y) to `tier`, one upgrade a tick, and waits out the pop. Each step is checked:
 * a command the sim does not know is dropped without a word, and the scene would show tier 1.
 */
function raise(world: World, x: number, y: number, tier: number): void {
  for (let guard = 0; guard < 3 && (plantAtCell(world, x, y)?.tier ?? tier) < tier; guard++) {
    act(world, [{ type: 'upgrade', x, y }])
  }
  must(plantAtCell(world, x, y)?.tier === tier, `the plant on (${x}, ${y}) did not reach tier ${tier}`)
  for (let i = 0; i < 12; i++) step(world)
  world.events.length = 0
}

function bonusGhost(world: World, bonus: BonusId, x: number, y: number): Ghost {
  const check = checkBonus(world, bonus, x, y)
  return {
    kind: 'bonus',
    bonus,
    x,
    y,
    check,
    breaksDare: check.ok && wouldBreakDare(world, { type: 'bonus', bonus, x, y }),
  }
}

/** The cells the plant `id` would cover one tier up, or null when it has no upgrade on offer. */
function nextTierCells(world: World, id: number): number[] | null {
  const plant = world.plants.find((p) => p.id === id)
  if (!plant || plant.tier >= topTier(world, plant.kind)) return null
  return plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier + 1)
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

/**
 * First Furrow with the shot plants round the trail along its middle row: a Scatterpod far off on one
 * side of the rock column, an Arrowleaf on the other (the column hides part of its band), a Duskbloom
 * beside the trail and a Hitchburr at its start. A wave of ants with three Shield Bugs is called.
 */
function shotField(): World {
  const world = createWorld({ ...armed('first-furrow'), waves: [wave('20A@0.4', '3S@2+1')] })
  plant(world, [
    ['scatterpod', 1, 1],
    ['arrowleaf', 6, 1],
    ['duskbloom', 6, 5],
    ['hitchburr', 2, 3],
  ])
  act(world, [{ type: 'call' }])
  until(world, () => world.insects.length >= 6, 'the ants never came')
  return world
}

/**
 * Rockery folded into one long file (foldedRockery) with a Hitchburr by each burrow: the trails run 27
 * steps from there, longer than a burr lasts, so a second burr plant further on would add up.
 */
function burrField(): World {
  const world = createWorld({
    ...armed('rockery'),
    waves: [wave('4S@1.6/E1', '4S@1.6+0.8/E2', '8A@0.6+3/E1', '8A@0.6+3.3/E2')],
  })
  foldedRockery(world)
  plant(world, [
    ['hitchburr', 1, 1],
    ['hitchburr', 11, 1],
  ])
  return world
}

/** The cells of `cells` as the hook reports them. */
function centres(camera: Camera, world: World, cells: readonly number[]): SceneCell[] {
  return cells.map((c) => ({
    ...cellCentreToScreen(camera, c),
    gx: c % world.cols,
    gy: Math.floor(c / world.cols),
  }))
}

/** The raw facts of the scene's aimed or selected burr plant, for the hook's burr(). */
function burrOf(
  scene: Scene,
): { routes: (number[] | null)[]; coverage: number[]; cells: number; cols: number } | null {
  const world = scene.world
  const ghost = scene.ghost ? scene.ghost(world) : null
  if (ghost && ghost.kind === 'plant') {
    const attack = world.defs.plants[ghost.plant].tiers[0]!.attack
    if (attack.kind !== 'burr') return null
    // A grow leaves the routes as they are; a placement is judged on the routes it would leave.
    const routes = ghost.grow ? world.routes : ghost.check.routes
    if (!routes) return null
    return {
      routes: routes.map((r) => (r ? [...r] : null)),
      coverage: [...ghost.coverage],
      cells: attack.cells ?? -1,
      cols: world.cols,
    }
  }
  const plant = world.plants.find((p) => p.id === scene.selectedPlant)
  if (!plant) return null
  const attack = world.defs.plants[plant.kind].tiers[plant.tier - 1]!.attack
  if (attack.kind !== 'burr') return null
  return {
    routes: world.routes.map((r) => [...r]),
    coverage: plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier),
    cells: attack.cells ?? -1,
    cols: world.cols,
  }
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
      ghost: (w) => {
        const growOk = checkGrow(w, 3, 3, 'coilvine').ok
        return {
          kind: 'plant',
          plant: 'coilvine',
          x: 3,
          y: 3,
          check: checkPlace(w, 'coilvine', 3, 3),
          coverage: plantCoverage(w, 'coilvine', 3, 3, 1),
          grow: true,
          growOk,
          // A grow stands on a wall already there: it blinds nobody new.
          blinds: [],
          breaksDare: growOk && wouldBreakDare(w, { type: 'grow', x: 3, y: 3, into: 'coilvine' }),
        }
      },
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

  'ghost-dare': () => {
    // A Dare of the scene's own, at its limit, in the middle of a wave (in calm nothing is committed,
    // so nothing breaks): the next plant would go through and break it, and its ghost wears the
    // cracked star beside the tick.
    const walls: [PlantId, number, number][] = [
      ['bramblet', 3, 0],
      ['bramblet', 3, 1],
      ['bramblet', 3, 2],
    ]
    const world = createWorld({
      ...staged('twin-burrows'),
      dare: { kind: 'maxPlants', count: walls.length },
    })
    plant(world, walls)
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length >= 2, 'no insects came')
    // Beside the hedge and off both trails, where roots hold lets a plant in during a fight.
    const [x, y] = [4, 1]
    must(checkPlace(world, 'lancegrass', x, y).ok, 'the placement that breaks the Dare is not legal')
    must(
      wouldBreakDare(world, { type: 'place', plant: 'lancegrass', x, y }),
      'the placement does not break the Dare',
    )
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'lancegrass', x, y) }
  },

  tiers: () => {
    // Every attacker at every tier it has, side by side; each tier-3 plant has a hedge planted under
    // it afterwards (a pip must not end up under a neighbour drawn later). A fourth Lancegrass, at
    // tier 2 with a clear row and column, is selected: its coverage is tinted and the cells its next
    // tier would add are outlined.
    const world = createWorld(uncapped('rockery'))
    const rows: [PlantId, number, number][] = [
      ['lancegrass', 0, 5],
      ['coilvine', 8, 5],
      ['gumweed', 8, 7],
    ]
    const stand: [PlantId, number, number][] = [['lancegrass', 6, 1]]
    for (const [kind, x, y] of rows) {
      must(topTier(world, kind) >= 3, `${kind} has no third tier to show`)
      for (let tier = 1; tier <= 3; tier++) stand.push([kind, x + (tier - 1) * 2, y])
    }
    plant(world, stand)
    for (const [, x, y] of rows) {
      raise(world, x + 2, y, 2)
      raise(world, x + 4, y, 3)
    }
    raise(world, 6, 1, 2)
    plant(
      world,
      rows.map(([, x, y]): [PlantId, number, number] => ['bramblet', x + 4, y + 1]),
    )
    const lance = plantAtCell(world, 6, 1)
    must(lance !== null && lance.tier === 2, 'no tier-2 Lancegrass to select')
    const id = lance!.id
    const next = nextTierCells(world, id)
    must(next !== null, 'the selected plant has no upgrade on offer')
    const now = plantCoverage(world, 'lancegrass', 6, 1, 2)
    must(
      next!.some((c) => !now.includes(c)),
      'the next tier adds no cell to outline',
    )
    return { world, showTrail: true, selectedPlant: id, upgradePreview: (w) => nextTierCells(w, id) }
  },

  paving: () => {
    // Flagstones in the gap of each rock bar and down the middle: ground the trail crosses and nothing
    // is planted in. The ghost stands on a flagstone and is refused like one on a rock; the Lancegrass
    // beside the path strikes along it, because a line passes over paving.
    const flags: [number, number][] = [
      [5, 3],
      [6, 3],
      [7, 3],
      [6, 4],
      [6, 5],
      [6, 6],
      [5, 7],
      [6, 7],
      [7, 7],
      [4, 8],
      [8, 8],
    ]
    const world = createWorld(paved('rockery', flags))
    plant(world, [
      ['bramblet', 0, 3],
      ['bramblet', 1, 3],
      ['bramblet', 11, 3],
      ['bramblet', 12, 3],
      ['lancegrass', 3, 4],
      ['bramblet', 4, 5],
      ['bramblet', 8, 5],
      ['coilvine', 8, 4],
    ])
    const cols = world.cols
    const isFlag = (cell: number): boolean => flags.some(([x, y]) => y * cols + x === cell)
    must(
      world.routes.every((route) => route.some(isFlag)),
      'a trail does not cross the paving',
    )
    const onFlag = checkPlace(world, 'bramblet', 6, 5)
    must(!onFlag.ok && onFlag.reason === 'terrain', 'a flagstone can be planted on')
    const lance = plantAtCell(world, 3, 4)
    must(
      lance !== null && plantCoverage(world, 'lancegrass', 3, 4, 1).some(isFlag),
      'no line passes over paving',
    )
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'bramblet', 6, 5) }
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

  upgrade: () => {
    // Three attackers at tier 1; the cue raises each a tier: the pop, the leaf bits, the new pip.
    const world = createWorld(uncapped('rockery'))
    plant(world, [
      ['lancegrass', 5, 5],
      ['coilvine', 6, 5],
      ['gumweed', 7, 5],
    ])
    for (const x of [5, 6, 7]) must(checkUpgrade(world, x, 5).ok, `the plant on (${x}, 5) cannot be upgraded`)
    const cue: Command[] = [5, 6, 7].map((x) => ({ type: 'upgrade', x, y: 5 }))
    return { world, showTrail: true, cue }
  },

  undo: () => {
    // A wall that stood through a call is grown, an old Lancegrass is raised twice and one that stood
    // through the call at tier 2 is raised once, all in this calm. The cue takes all three back with one
    // 'sell' each: the Coilvine shrinks into its Bramblet, the first Lancegrass drops both pips, the
    // second drops its newest and keeps the other one still, and the dew flies home.
    const waves = [wave('1A'), wave('1A')]
    const world = createWorld({ ...uncapped('rockery'), waves })
    plant(world, [
      ['bramblet', 5, 5],
      ['lancegrass', 6, 5],
      ['lancegrass', 7, 5],
    ])
    raise(world, 6, 5, 2)
    act(world, [{ type: 'call' }])
    until(world, () => world.phase === 'calm', 'the first wave never ended')
    act(world, [{ type: 'grow', x: 5, y: 5, into: 'coilvine' }])
    raise(world, 6, 5, 3)
    raise(world, 7, 5, 3)
    for (const x of [5, 6, 7]) must(checkSell(world, x, 5).undo, `the sell on (${x}, 5) is not an undo`)
    must(checkSell(world, 6, 5).becomes?.tier === 2, 'the sell on (6, 5) does not go back to tier 2')
    const cue: Command[] = [5, 6, 7].map((x) => ({ type: 'sell', x, y: 5 }))
    return { world, showTrail: true, cue }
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

  shots: () => {
    // Frozen with a pod in mid-flight over its closing landing ring, a Duskbloom stinging and an
    // Arrowleaf drawing back.
    const world = shotField()
    const flying = (w: World): boolean =>
      w.shots.some((shot) => {
        const k = (w.tick - shot.launchTick) / Math.max(1, shot.landTick - shot.launchTick)
        return k >= 0.35 && k <= 0.6
      })
    return { world, showTrail: true, warmup: 30, ready: flying }
  },

  burst: () => {
    // Stops just short of a pod bursting on two bugs or more: stepped, the burst ring, a seed to each bug
    // it hit, and their numbers.
    const world = shotField()
    untilBefore(world, (e) => e.type === 'burst' && e.targets.length >= 2, 33, 'no pod burst on two bugs')
    return { world, showTrail: true, warmup: 30 }
  },

  sting: () => {
    // Stops just short of a Duskbloom stinging a limping bug: stepped, the short flick and the larger
    // number with its double tick.
    const world = shotField()
    untilBefore(world, (e) => e.type === 'hit' && e.limp, 33, 'no bug was stung while limping')
    return { world, showTrail: true, warmup: 30 }
  },

  band: () => {
    // An Arrowleaf selected beside the rock column, in calm: its lit cells, the cells behind the rocks
    // hatched, and the hollow round it plainly unlit.
    const world = createWorld(armed('first-furrow'))
    plant(world, [
      ['arrowleaf', 6, 1],
      ['bramblet', 6, 3],
    ])
    const leaf = plantAtCell(world, 6, 1)!
    const lit = plantCoverage(world, 'arrowleaf', 6, 1, 1)
    const band = plantBand(world, 'arrowleaf', 6, 1, 1)
    must(lit.length > 0, 'the Arrowleaf covers nothing')
    must(
      band.some((c) => !lit.includes(c)),
      'nothing hides part of its band',
    )
    return { world, showTrail: true, selectedPlant: leaf.id }
  },

  blinds: () => {
    // A wall aimed between an Arrowleaf and the trail, on the arm of a Lancegrass: the cells it would
    // take from each are crossed out, and both plants are ringed, before the tap.
    const world = createWorld(armed('first-furrow'))
    plant(world, [
      ['arrowleaf', 6, 1],
      ['lancegrass', 8, 2],
    ])
    const lost = sightLost(world, 6, 2)
    must(lost.length >= 2, 'the wall blinds fewer than two plants')
    must(checkPlace(world, 'bramblet', 6, 2).ok, 'the wall may not be planted')
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'bramblet', 6, 2) }
  },

  'burr-aim': () => {
    // A third Hitchburr aimed by the second burrow's trail, a few cells in: the husk specks show how far
    // its burrs would last, and the line under the badge says it in cells.
    const world = burrField()
    const [x, y] = [8, 1]
    must(checkPlace(world, 'hitchburr', x, y).ok, 'the Hitchburr may not be planted')
    must(plantCoverage(world, 'hitchburr', x, y, 1).length > 0, 'the Hitchburr covers nothing')
    return { world, showTrail: true, ghost: (w) => plantGhost(w, 'hitchburr', x, y) }
  },

  burrs: () => {
    // The fight on the folded file, frozen on a burr half worn: the hooks it has left, the specks it
    // has shed, and the first Hitchburr selected with its line under the badge. The trail is hidden, as
    // the shell hides it in a fight with nothing in hand: the line and the specks show all the same.
    const world = burrField()
    const id = plantAtCell(world, 1, 1)!.id
    act(world, [{ type: 'call' }])
    const worn = (w: World): boolean =>
      w.insects.some(
        (i) => i.burr > 0 && i.burrTotal > 0 && i.burrLeft > 0 && i.burrLeft <= i.burrTotal * 0.6,
      )
    until(world, () => world.insects.some((i) => i.burr > 0), 'no bug was burred')
    return { world, showTrail: false, selectedPlant: id, warmup: 30, ready: worn }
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

  // --- slice 2: the ground insects and the three new bonuses, on First Furrow's lane ---------------

  snips: () => {
    // In calm with a Leafcutter due: the scissors stand on the attackers the sim says it will cut (the
    // first beside its way, then one every few cells on). A wall is never cut.
    const world = createWorld(lane([wave('1L'), wave('1A')]))
    plant(world, [
      ['lancegrass', 1, 3],
      ['coilvine', 2, 5],
      ['lancegrass', 6, 3],
      ['gumweed', 7, 5],
      ['bramblet', 3, 5],
    ])
    return { world, showTrail: true }
  },

  'snips-ghost': () => {
    // The same, with a Lancegrass aimed beside the burrow: cut first, it would take the mark from the
    // plant that wears it, whose scissors are struck through.
    const scene = SCENES.snips!(false)
    must(checkPlace(scene.world, 'lancegrass', 0, 3).ok, 'the aimed placement is not legal')
    return { ...scene, ghost: (w) => plantGhost(w, 'lancegrass', 0, 3) }
  },

  'snips-walk': () => {
    // A Leafcutter on its way with the trail hidden, as in a fight: its marks still show. Nothing stands
    // beside the first cells, so the first attacker it passes is the one it will cut.
    // Sturdy (three times the hp), so the plants it walks past do not end it before it is under way.
    const world = createWorld(lane([{ ...wave('1L', '2A@1+2'), hpScale: 3 }, wave('1A')]))
    plant(world, [
      ['bramblet', 2, 5],
      ['lancegrass', 6, 3],
      ['gumweed', 7, 5],
    ])
    act(world, [{ type: 'call' }])
    return { world, showTrail: false, warmup: 20, ready: (w) => (first(w, 'leafcutter')?.x ?? 0) >= 2.6 }
  },

  rails: () => {
    // In calm with the beetle due: rails on the straights it will charge, a plant beside the trail.
    const world = createWorld(lane([wave('1H'), wave('1A')]))
    plant(world, [
      ['lancegrass', 2, 3],
      ['coilvine', 6, 5],
    ])
    return { world, showTrail: true }
  },

  charge: () => {
    // The beetle charging down the lane, its bar up from a spray: rumble, dust, the boss's wide bar.
    const world = createWorld(lane([wave('1H'), wave('1A')]))
    plant(world, [['lancegrass', 2, 3]])
    act(world, [{ type: 'call' }])
    until(world, () => first(world, 'rhino') !== null, 'the beetle never came')
    act(world, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    return {
      world,
      showTrail: false,
      warmup: 10,
      ready: (w) => first(w, 'rhino')?.dashing === true,
    }
  },

  stench: () => {
    // A Stink Bug walking among ants with its dotted ring; the cue blows the whistle on it beside a
    // clump of attackers: its stench wilts them.
    // Sturdy enough (three times the hp) to reach the clump through it; the whistle then ends it.
    const world = createWorld(lane([{ ...wave('1K', '4A@1+3'), hpScale: 3 }, wave('1A')]))
    plant(world, [
      ['lancegrass', 3, 3],
      ['lancegrass', 3, 5],
      ['coilvine', 2, 5],
      ['lancegrass', 7, 3],
    ])
    act(world, [{ type: 'call' }])
    until(world, () => (first(world, 'stink')?.x ?? 0) >= 3.2, 'the Stink Bug never reached the clump')
    return { world, showTrail: false, warmup: 2, cue: [{ type: 'bonus', bonus: 'whistle', x: 3, y: 4 }] }
  },

  heal: () => {
    // A Nurse in a pack of hurt ants: her soft ring and a thread to each ant she is mending.
    const world = createWorld(lane([{ ...wave('6A@0.4', '1N+1'), hpScale: 4 }, wave('1A')]))
    act(world, [{ type: 'call' }])
    until(world, () => (first(world, 'nurse')?.x ?? 0) >= 1.6, 'the Nurse never came out')
    act(world, [{ type: 'bonus', bonus: 'spray', x: 2, y: 4 }])
    return { world, showTrail: false, warmup: 40, ready: (w) => w.insects.some((i) => i.healedBy >= 0) }
  },

  strike: () => {
    // The Bird Whistle aimed over the pack: its reach round the drop cell, the insect it would take ringed.
    const world = createWorld(lane([wave('1K', '3A@0.6+0.5', '1L+2'), wave('1A')]))
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length >= 4 && (first(world, 'stink')?.x ?? 0) >= 2.8, 'no pack came')
    until(world, () => world.bonusCooldown === 0, 'the bonus cooldown never ended')
    must(checkBonus(world, 'whistle', 3, 4).ok, 'the whistle cannot be blown')
    return { world, showTrail: false, ghost: (w) => bonusGhost(w, 'whistle', 3, 4) }
  },

  swoop: () => {
    // Made to be stepped: the bird swoops through the bug on the first stepped frame.
    const world = createWorld(lane([wave('1K', '2A@0.6+0.5'), wave('1A')]))
    act(world, [{ type: 'call' }])
    until(world, () => (first(world, 'stink')?.x ?? 0) >= 2.5, 'the Stink Bug never came')
    return { world, showTrail: false, cue: [{ type: 'bonus', bonus: 'whistle', x: 2, y: 4 }] }
  },

  wilt: () => {
    // Wilted, hasted and plain side by side: the stench wilted the clump, the tea hastes the far pair.
    // The wilted Lancegrass is selected: its coverage is drawn dashed, for it strikes none of it now.
    const world = stenchClump()
    act(world, [{ type: 'bonus', bonus: 'tea', x: 7, y: 3 }])
    const wilted = world.plants.find((p) => p.kind === 'lancegrass' && p.wilt > 0)
    must(wilted !== undefined, 'no Lancegrass wilted')
    return { world, showTrail: false, warmup: 20, selectedPlant: wilted!.id }
  },

  'ghost-can': () => {
    const world = createWorld(lane([wave('4A@0.8'), wave('1A')]))
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length >= 2, 'no insects came')
    must(checkBonus(world, 'can', 2, 4).ok, 'the can cannot be poured')
    return { world, showTrail: false, ghost: (w) => bonusGhost(w, 'can', 2, 4) }
  },

  'ghost-tea': () => {
    // Tea aimed on the wilted clump: droplets on what it would haste, the up-tick on what it would cure,
    // and the wilted Gumweed (a slow aura) cured only: an up-tick and no droplets.
    const world = stenchClump()
    const check = checkBonus(world, 'tea', 2, 3)
    must(check.ok, 'the tea cannot be poured')
    must(check.plants.length >= 3, 'the tea would help fewer than three plants')
    const gum = plantAtCell(world, 2, 3)
    must(gum !== null && check.cured.includes(gum.id), 'the wilted Gumweed would not be cured')
    return { world, showTrail: false, ghost: (w) => bonusGhost(w, 'tea', 2, 3) }
  },

  tea: () => {
    // Made to be stepped: the pour over the wilted clump; the cured plants spring upright and drop their
    // dry leaves, the hasted ones show their droplets.
    const world = stenchClump()
    must(checkBonus(world, 'tea', 2, 3).cured.length > 0, 'the tea would cure nothing')
    return { world, showTrail: false, cue: [{ type: 'bonus', bonus: 'tea', x: 2, y: 3 }] }
  },

  mud: () => {
    // Made to be stepped: the can's splash over nine cells; advanced a second, the mud and the ants
    // wading through it.
    const world = createWorld(lane([wave('6A@0.7'), wave('1A')]))
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length >= 2, 'no insects came')
    return { world, showTrail: false, cue: [{ type: 'bonus', bonus: 'can', x: 2, y: 4 }] }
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
const SCENES_THAT_FIGHT = new Set([
  'battle',
  'crowd',
  'ghost-spray',
  'ghost-fire',
  'ghost-dare',
  'bitten',
  'shots',
  'burrs',
  'snips-walk',
  'charge',
  'stench',
  'heal',
  'strike',
  'ghost-can',
  'ghost-tea',
])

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
      upgradePreview: scene.upgradePreview ? scene.upgradePreview(scene.world) : null,
      markedInsect: scene.marked
        ? scene.marked(scene.world)
        : ghost && ghost.kind === 'bonus'
          ? ghost.check.insect
          : -1,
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
      ground: (char) =>
        scene.world.level.terrain.flatMap((row, y) =>
          [...row].flatMap((ch, x) => (ch === char ? [gridToScreen(camera, x + 0.5, y + 0.5)] : [])),
        ),
      get cell() {
        return camera.cell
      },
      insects: () =>
        scene.world.insects.map((i) => ({ id: i.id, kind: i.kind, ...gridToScreen(camera, i.x, i.y) })),
      plants: () =>
        scene.world.plants.map((p) => ({
          id: p.id,
          kind: p.kind,
          tier: p.tier,
          ...gridToScreen(camera, p.x + 0.5, p.y + 0.5),
          struck: p.lastAttackTick < 0 ? -1 : scene.world.tick - p.lastAttackTick,
        })),
      get apple() {
        return cellCentreToScreen(camera, scene.world.appleCell)
      },
      shots: () =>
        scene.world.shots.map((shot) => ({
          ...gridToScreen(camera, shot.x, shot.y),
          radius: shot.splash * camera.cell,
          pips: shot.maxTargets,
        })),
      burred: () =>
        scene.world.insects
          .filter((i) => i.burr > 0)
          .map((i) => ({
            ...gridToScreen(camera, i.x, i.y),
            left: i.burrLeft < 0 || i.burrTotal <= 0 ? 1 : i.burrLeft / i.burrTotal,
          })),
      band: () => {
        const world = scene.world
        const plant = world.plants.find((p) => p.id === scene.selectedPlant)
        if (!plant) return { lit: [], hidden: [] }
        const lit = plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier)
        const band = plantBand(world, plant.kind, plant.x, plant.y, plant.tier)
        return {
          lit: centres(camera, world, lit),
          hidden: centres(
            camera,
            world,
            band.filter((c) => !lit.includes(c)),
          ),
        }
      },
      blinds: () => {
        const ghost = scene.ghost ? scene.ghost(scene.world) : null
        if (!ghost || ghost.kind !== 'plant') return []
        return centres(
          camera,
          scene.world,
          ghost.blinds.flatMap((b) => b.cells),
        )
      },
      bare: () => {
        const world = scene.world
        const trail = new Set(world.routes.flat())
        const cells: number[] = []
        for (let c = 0; c < world.cols * world.rows; c++) {
          if (world.walkable[c] === 1 && !trail.has(c) && c !== world.appleCell) cells.push(c)
        }
        return centres(camera, world, cells)
      },
      burr: () => burrOf(scene),
      marks: () => {
        const world = scene.world
        const ghost = scene.ghost ? scene.ghost(world) : null
        const snips = snipMarks(world, ghost)
        const at = (id: number) => {
          const p = world.plants.find((q) => q.id === id)!
          return { id, ...gridToScreen(camera, p.x + 0.5, p.y + 0.5) }
        }
        const v = view()
        const marked = v.markedInsect >= 0 ? world.insects.find((i) => i.id === v.markedInsect) : undefined
        return {
          snips: snips.plants.map(at),
          struck: snips.struck,
          ghost: snips.ghost,
          rails: dashRails(world, ghost).map((rail) => centres(camera, world, rail)),
          marked: marked ? { id: marked.id, ...gridToScreen(camera, marked.x, marked.y) } : null,
        }
      },
      mud: () => {
        const world = scene.world
        const cells = world.zones.filter((z) => world.defs.bonuses[z.bonus].effect.kind === 'mud')
        return centres(
          camera,
          world,
          cells.flatMap((z) => z.cells),
        )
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
