/**
 * Line of sight and what a shot or burr plant covers (index.ts, "Line of sight", "Coverage"; rows 52 and
 * 63), the one-function promise (the cells a preview lights are exactly the cells where the battle hits),
 * and the reach memo (index.ts, section 9, "A sight memo").
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import { lineOfSight, segmentCells } from './grid.ts'
import { cloneWorld, coverageOf, hashWorld, plantBand, plantCoverage, step } from './index.ts'
import { createRng, nextInt } from './rng.ts'
import { forgetReach } from './shots.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import { TERRAIN_OPEN, type Command, type PlantId, type World } from './types.ts'

const TRAY: PlantId[] = [
  'bramblet',
  'lancegrass',
  'coilvine',
  'gumweed',
  'scatterpod',
  'hitchburr',
  'arrowleaf',
  'duskbloom',
]

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

/** A bed of `rows` with the eight-plant tray, the commands applied in calm. */
function bed(rows: string[], ...commands: Command[]): World {
  const world = createWorld(drawLevel(rows, { plants: TRAY, startDew: 5000 }))
  step(world, commands)
  expect(only(world.events, 'rejected')).toEqual([])
  return world
}

/** Whether the plant standing on (px, py) covers (x, y). */
function covers(world: World, px: number, py: number, x: number, y: number): boolean {
  const plant = world.plants.find((p) => p.x === px && p.y === py)!
  return coverageOf(world, plant).includes(y * world.cols + x)
}

describe('Line of sight', () => {
  it('is the segment cell walk: every cell between holds no plant and is open, on any grid', () => {
    const rng = createRng(11)
    const cols = 9
    const rows = 7
    for (let round = 0; round < 20; round++) {
      const terrain = new Uint8Array(cols * rows)
      const plantAt = new Int32Array(cols * rows).fill(-1)
      for (let c = 0; c < cols * rows; c++) {
        const roll = nextInt(rng, 6)
        terrain[c] = roll === 0 ? 0 : TERRAIN_OPEN | (roll === 1 ? 1 : 0)
        if (roll === 2) plantAt[c] = c
      }
      for (let a = 0; a < cols * rows; a++) {
        for (let b = 0; b < cols * rows; b++) {
          const between = segmentCells(cols, a, b).slice(1, -1)
          const clear = between.every((c) => terrain[c]! & TERRAIN_OPEN && plantAt[c]! < 0)
          expect(lineOfSight(cols, terrain, plantAt, TERRAIN_OPEN, a, b)).toBe(clear)
        }
      }
    }
  })

  it('rocks and plants block; water and paving do not', () => {
    // An Arrowleaf on (1, 3) looks four cells east to (5, 3), past whatever stands on (2, 3).
    const middle = (ch: string) => [
      'E.........',
      '..........',
      '..........',
      `..${ch}.......`,
      '..........',
      '..........',
      '.........A',
    ]
    expect(covers(bed(middle('.'), place('arrowleaf', 1, 3)), 1, 3, 5, 3)).toBe(true)
    expect(covers(bed(middle('~'), place('arrowleaf', 1, 3)), 1, 3, 5, 3)).toBe(true)
    expect(covers(bed(middle('='), place('arrowleaf', 1, 3)), 1, 3, 5, 3)).toBe(true)
    expect(covers(bed(middle('#'), place('arrowleaf', 1, 3)), 1, 3, 5, 3)).toBe(false)
    const walled = bed(middle('.'), place('arrowleaf', 1, 3), place('bramblet', 2, 3))
    expect(covers(walled, 1, 3, 5, 3)).toBe(false)
    expect(covers(walled, 1, 3, 4, 3)).toBe(false)
    // Off that line the view is open.
    expect(covers(walled, 1, 3, 1, 0)).toBe(true)
    expect(covers(walled, 1, 3, 1, 6)).toBe(true)
  })

  it('the target cell may hold anything: the rock or the plant itself is covered, what lies behind it is not', () => {
    const rows = ['E.........', '..........', '....#.....', '..........', '.........A']
    const world = bed(rows, place('arrowleaf', 1, 2), place('bramblet', 4, 4), place('arrowleaf', 7, 4))
    // A rock three cells east of (1, 2): it is covered, the cell behind it is not.
    expect(covers(world, 1, 2, 4, 2)).toBe(true)
    expect(covers(world, 1, 2, 5, 2)).toBe(false)
    // A wall three cells west of (7, 4): the same.
    expect(covers(world, 7, 4, 4, 4)).toBe(true)
    expect(covers(world, 7, 4, 3, 4)).toBe(false)
  })

  it('a shot squeezes between two plants that touch only diagonally', () => {
    const rows = ['E.......', '........', '........', '........', '.......A']
    // From (0, 1) to (3, 4) the segment steps from (1, 2) to (2, 3) through the very corner where the
    // walls on (1, 3) and (2, 2) touch.
    const squeeze = bed(rows, place('arrowleaf', 0, 1), place('bramblet', 1, 3), place('bramblet', 2, 2))
    expect(covers(squeeze, 0, 1, 3, 4)).toBe(true)
    const blocked = bed(rows, place('arrowleaf', 0, 1), place('bramblet', 1, 2))
    expect(covers(blocked, 0, 1, 3, 4)).toBe(false)
  })
})

describe('Coverage of shot and burr plants', () => {
  const OPEN = ['E..........', '...........', '...........', '...........', '...........', '..........A']

  it('a shot covers its band row by row; without wallsBlock and for a burr, exactly the band', () => {
    const world = bed(OPEN, place('bramblet', 6, 2), place('bramblet', 4, 3))
    for (const kind of ['scatterpod', 'hitchburr'] as const) {
      for (const tier of [1, 2, 3]) {
        expect(plantCoverage(world, kind, 4, 2, tier)).toEqual(plantBand(world, kind, 4, 2, tier))
      }
    }
    const cells = plantCoverage(world, 'duskbloom', 4, 2, 1)
    expect(cells).toEqual(cells.slice().sort((a, b) => a - b))
  })

  it('wallsBlock: an Arrowleaf behind a wall has no cell beyond it; a Scatterpod lobs over it', () => {
    const world = bed(
      OPEN,
      place('arrowleaf', 2, 2),
      place('scatterpod', 2, 3),
      place('bramblet', 3, 2),
      place('bramblet', 3, 3),
    )
    for (let x = 5; x <= 7; x++) {
      expect(covers(world, 2, 2, x, 2)).toBe(false)
      expect(covers(world, 2, 3, x, 3)).toBe(x <= 6)
    }
    // What the wall costs the Arrowleaf is plantBand less plantCoverage; the Scatterpod loses nothing.
    const arrowleaf = world.plants[0]!
    const band = plantBand(world, 'arrowleaf', 2, 2, 1)
    const lost = band.filter((c) => !coverageOf(world, arrowleaf).includes(c))
    // Behind the wall on (3, 2), and below the Scatterpod on (2, 3), which blocks a view as any plant does.
    for (const [x, y] of [
      [5, 2],
      [6, 2],
      [7, 2],
      [2, 5],
    ] as const)
      expect(lost).toContain(y * world.cols + x)
    expect(coverageOf(world, world.plants[1]!)).toEqual(plantBand(world, 'scatterpod', 2, 3, 1))
  })

  it('an unknown plant, a tier it does not have or a cell off the field covers nothing', () => {
    const world = bed(OPEN)
    expect(plantCoverage(world, 'arrowleaf', 2, 2, 4)).toEqual([])
    expect(plantCoverage(world, 'hitchburr', 11, 2, 1)).toEqual([])
    expect(plantCoverage(world, 'nettle' as PlantId, 2, 2, 1)).toEqual([])
  })
})

describe('One function answers both: the battle hits exactly the cells plantCoverage lights', () => {
  const ROWS = ['E..........', '...........', '...#.......', '.....~.....', '.........=.', '..........A']

  /**
   * For every cell of the field: a lone ant parked on it, the plants ready, one battle tick. Returns the
   * cells where `plant` (index into world.plants) attacked.
   */
  function struck(plants: [PlantId, number, number, number][], index: number): number[] {
    const out: number[] = []
    // A Shield Bug, so that whatever is in reach of the burrow on the call tick does not kill it.
    const level = drawLevel(ROWS, { plants: TRAY, startDew: 5000, waves: [wave('1S@0')] })
    const cols = level.cols
    for (let cell = 0; cell < cols * level.rows; cell++) {
      const world = createWorld(level)
      const commands: Command[] = plants.map(([kind, x, y]) => place(kind, x, y))
      for (const [, x, y, tier] of plants)
        for (let t = 1; t < tier; t++) commands.push({ type: 'upgrade', x, y })
      step(world, commands)
      step(world, [{ type: 'call' }])
      for (const plant of world.plants) plant.cooldown = 0
      const ant = world.insects[0]!
      ant.from = ant.to = ant.cell = cell
      ant.progress = 0
      ant.x = (cell % cols) + 0.5
      ant.y = Math.floor(cell / cols) + 0.5
      world.events.length = 0
      step(world)
      if (only(world.events, 'attack').some((a) => a.plant === world.plants[index]!.id)) out.push(cell)
    }
    return out
  }

  /** The same plants, standing, and the coverage of the one asked about. */
  function lit(plants: [PlantId, number, number, number][], index: number): number[] {
    const world = createWorld(drawLevel(ROWS, { plants: TRAY, startDew: 5000 }))
    const commands: Command[] = plants.map(([kind, x, y]) => place(kind, x, y))
    for (const [, x, y, tier] of plants)
      for (let t = 1; t < tier; t++) commands.push({ type: 'upgrade', x, y })
    step(world, commands)
    return coverageOf(world, world.plants[index]!).sort((a, b) => a - b)
  }

  const SCENES: [string, [PlantId, number, number, number][]][] = [
    [
      'Arrowleaf among a rock, water, paving and a wall',
      [
        ['arrowleaf', 5, 2, 1],
        ['bramblet', 6, 3, 1],
      ],
    ],
    [
      'Arrowleaf at tier 3',
      [
        ['arrowleaf', 2, 4, 3],
        ['bramblet', 4, 3, 1],
      ],
    ],
    [
      'Duskbloom beside two walls',
      [
        ['duskbloom', 4, 1, 1],
        ['bramblet', 5, 1, 1],
        ['bramblet', 4, 2, 1],
      ],
    ],
    [
      'Scatterpod over a wall',
      [
        ['scatterpod', 6, 2, 1],
        ['bramblet', 7, 2, 1],
      ],
    ],
  ]

  it.each(SCENES)('%s', (_, plants) => {
    // A parked ant on a plant's own cell is no walker's place, but the mask must still agree there.
    expect(struck(plants, 0)).toEqual(lit(plants, 0))
  })
})

describe('The reach memo', () => {
  const ROWS = ['E..........', '...........', '...........', '...........', '...........', '..........A']

  it('belongs to its world: a clone walled differently, at the same grid version, aims differently', () => {
    const world = createWorld(drawLevel(ROWS, { plants: TRAY, startDew: 5000, waves: [wave('1A@0')] }))
    step(world, [place('arrowleaf', 2, 2)])
    const clone = cloneWorld(world)
    // One wall each, so both reach grid version 2 with the same plant ids, kinds and tiers.
    step(world, [place('bramblet', 2, 0), { type: 'call' }])
    step(clone, [place('bramblet', 3, 2), { type: 'call' }])
    expect(world.gridVersion).toBe(clone.gridVersion)
    const shoot = (w: World) => {
      const ant = w.insects[0]!
      ant.from = ant.to = ant.cell = 2 * w.cols + 6
      ant.progress = 0
      ant.x = 6.5
      ant.y = 2.5
      w.events.length = 0
      step(w)
      return only(w.events, 'attack').length
    }
    expect(shoot(world)).toBe(1)
    expect(shoot(clone)).toBe(0)
  })

  it('is keyed by tier: a mid-wave upgrade leaves the grid version alone, and the wider reach counts at once', () => {
    const world = createWorld(drawLevel(ROWS, { plants: TRAY, startDew: 5000, waves: [wave('1S@0')] }))
    step(world, [place('arrowleaf', 1, 2), { type: 'upgrade', x: 1, y: 2 }])
    step(world, [{ type: 'call' }])
    const shield = world.insects[0]!
    /** One step with the Shield Bug held exactly 7 cells east of the Arrowleaf; its attacks. */
    const attacksAt7 = (commands: Command[] = []) => {
      shield.from = shield.to = shield.cell = 2 * world.cols + 8
      shield.progress = 0
      shield.x = 8.5
      shield.y = 2.5
      world.events.length = 0
      step(world, commands)
      expect(only(world.events, 'rejected')).toEqual([])
      return only(world.events, 'attack')
    }
    const reach = (tier: number) => TEST_DEFS.plants.arrowleaf.tiers[tier - 1]!.attack as { maxRange: number }
    expect([reach(2).maxRange, reach(3).maxRange]).toEqual([5.5, 7])
    // At tier 2 the plant is ready and looks (remembering its reach), but 7 cells is beyond it.
    expect(world.plants[0]!.tier).toBe(2)
    expect(attacksAt7()).toEqual([])
    const version = world.gridVersion
    expect(attacksAt7([{ type: 'upgrade', x: 1, y: 2 }])).toEqual([])
    expect(world.plants[0]!.tier).toBe(3)
    expect(world.gridVersion).toBe(version)
    // Rooted again, it fires on the first tick it is ready, at exactly 7 cells.
    const rooting = secondsToTicks(world.defs.rules.rootingSeconds)
    let fired: ReturnType<typeof attacksAt7> = []
    for (let t = 0; t <= rooting && fired.length === 0; t++) fired = attacksAt7()
    expect(fired).toEqual([expect.objectContaining({ plant: 0, tier: 3, targets: [shield.id] })])
    expect(world.gridVersion).toBe(version)
  })

  it('can be thrown away at any moment of a battle without changing anything', () => {
    const level = drawLevel(ROWS, {
      plants: TRAY,
      startDew: 5000,
      waves: [wave('8A@0.4', '3S@1+1'), wave('10A@0.3')],
    })
    const build: Command[] = [
      place('arrowleaf', 3, 1),
      place('duskbloom', 6, 3),
      place('scatterpod', 8, 1),
      place('bramblet', 5, 2),
      place('lancegrass', 1, 4),
      // Burrs too: what they carry is hashed, and their targets come from the same memo.
      place('hitchburr', 2, 1),
      { type: 'call' },
    ]
    const kept = createWorld(level, 7)
    const thrown = createWorld(level, 7)
    let attacks = 0
    for (let t = 0; t < 4000 && kept.phase !== 'won' && kept.phase !== 'lost'; t++) {
      const commands: Command[] = t === 0 ? build : kept.phase === 'calm' ? [{ type: 'call' }] : []
      // A wall put in mid-fight moves the grid under the memo.
      if (t === 200) commands.push(place('bramblet', 5, 3))
      if (t % 7 === 0) forgetReach()
      step(kept, commands)
      if (t % 3 === 0) forgetReach()
      step(thrown, commands)
      expect(hashWorld(thrown)).toBe(hashWorld(kept))
      expect(thrown.shots).toEqual(kept.shots)
      expect(thrown.events).toEqual(kept.events)
      expect(only(kept.events, 'rejected')).toEqual([])
      attacks += only(kept.events, 'attack').length
      kept.events.length = 0
      thrown.events.length = 0
    }
    expect(kept.stats.shotsFired).toBeGreaterThan(0)
    expect(kept.stats.damageBySource.burr).toBeGreaterThan(0)
    expect(attacks).toBeGreaterThan(20)
  })
})

it('the fixture defs are what these tests assume', () => {
  const shot = (id: PlantId) => TEST_DEFS.plants[id].tiers[0]!.attack
  expect(shot('arrowleaf')).toMatchObject({ kind: 'shot', minRange: 3, maxRange: 5.5, wallsBlock: true })
  expect(shot('scatterpod')).toMatchObject({ kind: 'shot', minRange: 2, maxRange: 4.5, wallsBlock: false })
  expect(shot('duskbloom')).toMatchObject({ kind: 'shot', minRange: 0, maxRange: 2.5, wallsBlock: true })
})
