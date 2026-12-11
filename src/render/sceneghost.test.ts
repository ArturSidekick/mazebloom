/**
 * The review page's aimed plant (sceneghost.ts) crosses out what the shell's does (src/game/input.ts,
 * Ghost.blinds): what a placement would cost the plants that need a clear line, and nothing where no plant
 * can stand at all.
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import { sightLost, step } from '../sim/index.ts'
import { createWorld, drawLevel } from '../sim/testkit.ts'
import type { Command, PlantId, World } from '../sim/types.ts'
import { plantGhost } from './sceneghost.ts'

/** A bed with a rock in the middle row; the burrow at the west end of that row, the apple at the east. */
const BED = drawLevel(['...........', '...........', 'E....#....A', '...........', '...........'], {
  plants: ['bramblet', 'arrowleaf', 'lancegrass'],
  startDew: 3000,
})

/** An Arrowleaf in the burrow's corner and a Lancegrass on the burrow's column: both lines cross the burrow. */
const SETUP: Command[] = [
  { type: 'place', plant: 'arrowleaf', x: 0, y: 0 },
  { type: 'place', plant: 'lancegrass', x: 0, y: 4 },
]

function built(): World {
  const world = createWorld(BED, 1, TEST_DEFS)
  for (const command of SETUP) step(world, [command])
  expect(world.plants).toHaveLength(SETUP.length)
  return world
}

function blindsOf(world: World, kind: PlantId, x: number, y: number) {
  const ghost = plantGhost(world, kind, x, y)
  if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
  return { reason: ghost.check.reason, blinds: ghost.blinds }
}

describe('the review page ghost and the plants that need a clear line (Ghost.blinds)', () => {
  it('a cell any plant could stand on shows what the placement costs, as sightLost says', () => {
    const world = built()
    // (0, 1) lies between the two plants, on the column both of them look along
    const lost = sightLost(world, 0, 1)
    expect(lost.length).toBeGreaterThan(0)
    expect(blindsOf(world, 'bramblet', 0, 1)).toEqual({ reason: null, blinds: lost })
  })

  it('where no plant can ever stand, nothing is crossed out (found in review: the page crossed out cells)', () => {
    const world = built()
    // the burrow does not block a line, so sightLost counts it, yet nothing is ever planted there
    expect(sightLost(world, 0, 2).length).toBeGreaterThan(0)
    expect(blindsOf(world, 'bramblet', 0, 2)).toEqual({ reason: 'terrain', blinds: [] })
    // a plant not on offer, on a cell the lines cross
    expect(sightLost(world, 0, 1).length).toBeGreaterThan(0)
    expect(blindsOf(world, 'coilvine', 0, 1)).toEqual({ reason: 'tray', blinds: [] })
    // the rock, a plant's own cell, and off the bed
    expect(blindsOf(world, 'bramblet', 5, 2)).toEqual({ reason: 'terrain', blinds: [] })
    expect(blindsOf(world, 'bramblet', 0, 0)).toEqual({ reason: 'occupied', blinds: [] })
    expect(blindsOf(world, 'bramblet', -1, 2)).toEqual({ reason: 'bounds', blinds: [] })
  })

  it('a cell a plant could stand on, refused only for now, still shows what the placement costs', () => {
    // As the shell does (input.ts, blindsFor): a short purse or a bug walking over the cell is about the
    // moment, so the crosses stay instead of blinking on and off under the finger.
    const poor = built()
    poor.dew = 0
    const lost = sightLost(poor, 0, 1)
    expect(lost.length).toBeGreaterThan(0)
    expect(blindsOf(poor, 'bramblet', 0, 1)).toEqual({ reason: 'dew', blinds: lost })

    // (1, 2) is the first step out of the burrow, and the Arrowleaf in the corner looks across it.
    const walked = built()
    step(walked, [{ type: 'call' }])
    for (let t = 0; t < 600 && blindsOf(walked, 'bramblet', 1, 2).reason !== 'insect'; t++) step(walked)
    const crossed = sightLost(walked, 1, 2)
    expect(crossed.length).toBeGreaterThan(0)
    expect(blindsOf(walked, 'bramblet', 1, 2)).toEqual({ reason: 'insect', blinds: crossed })
  })

  it('a cell refused for the trail it would cut or bend still shows what the placement costs', () => {
    // As the shell does (input.ts, blindsFor): a cut or bent trail is about the maze, not the cell. Every
    // refusal outside NOWHERE_TO_STAND has a case here or above. (2, 2) is on the burrow's row, and the
    // Arrowleaf in the corner shoots across it.
    // A column of Bramblets with one gap at (2, 2): a plant there would cut every way to the apple.
    const walled = built()
    for (const y of [0, 1, 3, 4]) step(walled, [{ type: 'place', plant: 'bramblet', x: 2, y }])
    expect(walled.plants).toHaveLength(SETUP.length + 4)
    const lost = sightLost(walled, 2, 2)
    expect(lost.length).toBeGreaterThan(0)
    expect(blindsOf(walled, 'bramblet', 2, 2)).toEqual({ reason: 'blocks', blinds: lost })

    // Only the gap's two neighbours, then the wave called: a plant on (2, 2) would send the bugs walking
    // or still due from the burrow round the long way.
    const narrowed = built()
    for (const y of [1, 3]) step(narrowed, [{ type: 'place', plant: 'bramblet', x: 2, y }])
    step(narrowed, [{ type: 'call' }])
    expect(narrowed.phase).toBe('wave')
    const bent = sightLost(narrowed, 2, 2)
    expect(bent.length).toBeGreaterThan(0)
    expect(blindsOf(narrowed, 'bramblet', 2, 2)).toEqual({ reason: 'reroutes', blinds: bent })
  })

  it('once the level is over nothing is crossed out', () => {
    const world = built()
    world.phase = 'lost'
    expect(sightLost(world, 0, 1).length).toBeGreaterThan(0)
    expect(blindsOf(world, 'bramblet', 0, 1)).toEqual({ reason: 'over', blinds: [] })
  })
})
