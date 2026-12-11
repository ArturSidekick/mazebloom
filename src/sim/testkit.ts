/**
 * Helpers for the sim's own tests: small hand-drawn levels and a few ways to run a world.
 * Not part of the public surface (index.ts does not export it).
 *
 * Tests build worlds with createWorld and validateLevel from here, not from index.ts: these default to
 * the frozen TEST_DEFS, so no rule test depends on the shipping balance in src/data.
 */
import { TEST_DEFS, wave } from './fixtures.ts'
import { nextFloat, nextInt, type Rng } from './rng.ts'
import { step } from './step.ts'
import type { BonusId, Cell, Command, GameDefs, LevelDef, PlantId, SimEvent, World } from './types.ts'
import { createWorld as createWorldWith, validateLevel as validateLevelWith } from './world.ts'

/** createWorld, playing by TEST_DEFS unless told otherwise. */
export function createWorld(level: LevelDef, seed = 1, defs: GameDefs = TEST_DEFS): World {
  return createWorldWith(level, seed, defs)
}

/** validateLevel against TEST_DEFS unless told otherwise. */
export function validateLevel(level: LevelDef, defs: GameDefs = TEST_DEFS): string[] {
  return validateLevelWith(level, defs)
}

/**
 * A level drawn as text. As in LevelDef.terrain ('=' is paving), plus 'E' for an entrance (numbered in
 * reading order) and 'A' for the apple, both on soil; to stand one on paving, pass `terrain` in `over`.
 * Defaults are generous so a test only states what it is about: plenty of dew, every plant, both
 * bonuses, rushing allowed, no tier cap, one wave of one ant, area 1, Crisp at 17 bites, no Dare.
 * "Every plant" is the MVP four: tests read stats by tray index, so a test of a newer plant names its tray.
 */
export function drawLevel(rows: string[], over: Partial<LevelDef> = {}): LevelDef {
  const entrances: Cell[] = []
  let apple: Cell = { x: -1, y: -1 }
  rows.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === 'E') entrances.push({ x, y })
      if (line[x] === 'A') apple = { x, y }
    }
  })
  return {
    id: 'test',
    name: 'Test',
    blurb: '',
    area: 1,
    cols: rows[0]!.length,
    rows: rows.length,
    terrain: rows.map((line) => line.replace(/[EA]/g, '.')),
    entrances,
    apple,
    startDew: 1000,
    appleBites: 20,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: [
      { id: 'spray', charges: 2 },
      { id: 'fire', charges: 1 },
    ],
    allowRush: true,
    waves: [wave('1A')],
    crispBites: 17,
    ...over,
  }
}

/** Steps `ticks` times; `commands` go in with the first step. Returns every event emitted, and empties world.events. */
export function run(world: World, ticks: number, commands: readonly Command[] = []): SimEvent[] {
  const events: SimEvent[] = []
  for (let i = 0; i < ticks; i++) {
    step(world, i === 0 ? commands : undefined)
    for (const e of world.events) events.push(e)
    world.events.length = 0
  }
  return events
}

/** Steps until `done(world, eventsOfThatStep)` holds, at most `limit` times. Returns the number of steps taken. */
export function runUntil(
  world: World,
  done: (world: World, events: SimEvent[]) => boolean,
  limit = 20000,
): number {
  for (let i = 1; i <= limit; i++) {
    world.events.length = 0
    step(world)
    if (done(world, world.events)) return i
  }
  throw new Error(`condition not reached within ${limit} ticks`)
}

/** The events of one type, typed. */
export function only<T extends SimEvent['type']>(
  events: readonly SimEvent[],
  type: T,
): Extract<SimEvent, { type: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type)
}

// The MVP four only: a longer list would change every random script, and the hashes pinned on them.
const ANY_PLANT: readonly PlantId[] = [
  'bramblet',
  'bramblet',
  'bramblet',
  'lancegrass',
  'coilvine',
  'gumweed',
]
// The MVP two only, for the same reason: slice 2's bonuses join no random script.
const ANY_BONUS: readonly BonusId[] = ['spray', 'fire']

/**
 * A tick's worth of commands from a careless player: mostly nothing, otherwise anything at all (upgrades
 * included), legal or not, anywhere on the field or one cell outside it. Driven by its own `rng`, never
 * by the world's.
 */
export function randomCommands(rng: Rng, world: World): Command[] {
  const commands: Command[] = []
  const roll = nextFloat(rng)
  if (world.phase === 'calm' && roll < 0.02) return [{ type: 'call' }]
  if (roll > 0.25) return commands
  const count = 1 + (nextInt(rng, 8) === 0 ? 1 : 0)
  for (let i = 0; i < count; i++) {
    let x = nextInt(rng, world.cols + 2) - 1
    let y = nextInt(rng, world.rows + 2) - 1
    const kind = nextInt(rng, 12)
    if (kind < 6) {
      // One time in three aim at the trail itself: that is where the maze rule has something to say.
      const route = world.routes[nextInt(rng, world.routes.length)]
      if (route && route.length > 0 && nextInt(rng, 3) === 0) {
        const cell = route[nextInt(rng, route.length)]!
        x = cell % world.cols
        y = Math.floor(cell / world.cols)
      }
      commands.push({ type: 'place', plant: ANY_PLANT[nextInt(rng, ANY_PLANT.length)]!, x, y })
    } else if (kind < 8 || kind === 11) {
      // Mostly aim at a real plant, so growing, selling and upgrading actually happen. The upgrade takes
      // the one slot that sent nothing before, so the odds of every older command stay as they were.
      const plant = world.plants[nextInt(rng, world.plants.length + 1)]
      const at = plant ?? { x, y }
      if (kind === 6) commands.push({ type: 'grow', x: at.x, y: at.y, into: ANY_PLANT[nextInt(rng, 6)]! })
      else if (kind === 7) commands.push({ type: 'sell', x: at.x, y: at.y })
      else commands.push({ type: 'upgrade', x: at.x, y: at.y })
    } else if (kind < 10) commands.push({ type: 'bonus', bonus: ANY_BONUS[nextInt(rng, 2)]!, x, y })
    // From calm the call comes from the roll above, so calm lasts long enough to build and sell in.
    else if (world.phase !== 'calm' && kind === 10) commands.push({ type: 'call' })
  }
  return commands
}
