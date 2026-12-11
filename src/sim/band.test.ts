import { describe, expect, it } from 'vitest'
import { TEST_DEFS, wave } from './fixtures.ts'
import { cloneWorld, coverageOf, hashWorld, plantBand, plantCoverage, sightLost, step } from './index.ts'
import { createWorld, drawLevel } from './testkit.ts'
import type { Command, PlantAttack, PlantId, World } from './types.ts'

/** An open 13 x 11 bed with one rock at (8, 5); the burrow and the apple in two corners. */
const BED = drawLevel(
  [
    'E............',
    '.............',
    '.............',
    '.............',
    '.............',
    '........#....',
    '.............',
    '.............',
    '.............',
    '.............',
    '............A',
  ],
  {
    plants: [
      'bramblet',
      'lancegrass',
      'coilvine',
      'gumweed',
      'scatterpod',
      'hitchburr',
      'arrowleaf',
      'duskbloom',
    ],
  },
)

const place = (plant: PlantId, x: number, y: number): Command => ({ type: 'place', plant, x, y })

function bed(...commands: Command[]): World {
  const world = createWorld(BED)
  step(world, commands)
  for (const e of world.events) if (e.type === 'rejected') throw new Error(`refused: ${JSON.stringify(e)}`)
  return world
}

/** The band of a shot or burr attack, as whole-cell offsets from the plant. */
function offsets(world: World, cells: number[], x: number, y: number): string[] {
  return cells.map((c) => `${(c % world.cols) - x},${Math.floor(c / world.cols) - y}`)
}

function attack(plant: PlantId, tier: number): PlantAttack {
  return TEST_DEFS.plants[plant].tiers[tier - 1]!.attack
}

describe('Bands', () => {
  it('a band is the whole-number test min * min <= dx * dx + dy * dy <= max * max', () => {
    const world = bed()
    const a = attack('arrowleaf', 1)
    if (a.kind !== 'shot') throw new Error('arrowleaf shoots')
    const band = offsets(world, plantBand(world, 'arrowleaf', 6, 5, 1), 6, 5)
    // minRange 3, maxRange 5.5: three cells straight out is in, (2, 2) is too near; (5, 2) is in, (4, 4) too far.
    expect([a.minRange, a.maxRange]).toEqual([3, 5.5])
    expect(band).toContain('3,0')
    expect(band).not.toContain('2,2')
    expect(band).toContain('5,2')
    expect(band).not.toContain('4,4')
    expect(band).not.toContain('0,0')
    for (let cy = 0; cy < world.rows; cy++) {
      for (let cx = 0; cx < world.cols; cx++) {
        const d2 = (cx - 6) * (cx - 6) + (cy - 5) * (cy - 5)
        expect(band.includes(`${cx - 6},${cy - 5}`)).toBe(9 <= d2 && d2 <= 30.25)
      }
    }
  })

  it('both rims are in: a whole-number maxRange (tier-3 Arrowleaf, 7) reaches the cell exactly 7 away', () => {
    const world = bed()
    const a = attack('arrowleaf', 3)
    if (a.kind !== 'shot') throw new Error('arrowleaf shoots')
    expect([a.minRange, a.maxRange]).toEqual([3, 7])
    // On (0, 5) the 13-wide bed leaves room for seven cells east. 7 * 7 is a whole d2, so the rim is
    // tested exactly; (7, 1) is just beyond it, (3, 0) on the inner rim and (2, 0) just inside it.
    const band = offsets(world, plantBand(world, 'arrowleaf', 0, 5, 3), 0, 5)
    expect(band).toContain('7,0')
    expect(band).toContain('3,0')
    expect(band).not.toContain('7,1')
    expect(band).not.toContain('2,0')
    for (let cy = 0; cy < world.rows; cy++) {
      for (let cx = 0; cx < world.cols; cx++) {
        const d2 = cx * cx + (cy - 5) * (cy - 5)
        expect(band.includes(`${cx},${cy - 5}`)).toBe(9 <= d2 && d2 <= 49)
      }
    }
    // What the battle reads: with the row clear, the cell at exactly 7 is covered.
    expect(plantCoverage(world, 'arrowleaf', 0, 5, 3)).toContain(5 * world.cols + 7)
  })

  it('with minRange 0 the plant`s own cell is in the band, and the cells come row by row', () => {
    const world = bed()
    const cells = plantBand(world, 'duskbloom', 3, 3, 1)
    // maxRange 2.5: d2 of 0, 1, 2, 4 and 5 (1 + 4 + 4 + 4 + 8 cells).
    expect(cells).toHaveLength(21)
    expect(cells).toContain(3 * world.cols + 3)
    expect(cells).toEqual(cells.slice().sort((p, q) => p - q))
    // A burr's band runs from 0 to its range: its own cell and the eight around it at 1.5.
    expect(offsets(world, plantBand(world, 'hitchburr', 3, 3, 1), 3, 3)).toEqual([
      '-1,-1',
      '0,-1',
      '1,-1',
      '-1,0',
      '0,0',
      '1,0',
      '-1,1',
      '0,1',
      '1,1',
    ])
  })

  it('nothing blocks a band: rocks and plants in it change nothing', () => {
    const empty = bed()
    const walled = bed(place('bramblet', 7, 5), place('bramblet', 6, 3))
    expect(plantBand(walled, 'arrowleaf', 4, 5, 1)).toEqual(plantBand(empty, 'arrowleaf', 4, 5, 1))
    expect(plantBand(walled, 'arrowleaf', 4, 5, 3)).not.toEqual(plantBand(walled, 'arrowleaf', 4, 5, 1))
  })
})

describe('plantBand', () => {
  it('a line`s band is its four arms at full range, stopping only at the edge of the field', () => {
    const world = bed(place('bramblet', 6, 5))
    const band = offsets(world, plantBand(world, 'lancegrass', 4, 5, 1), 4, 5)
    // Range 4: N and S stop at the edge after 4 cells, E runs on through the wall at (6, 5) and the rock
    // at (8, 5), W stops at the edge after 4.
    expect(band).toEqual([
      '0,-1',
      '0,-2',
      '0,-3',
      '0,-4',
      '1,0',
      '2,0',
      '3,0',
      '4,0',
      '0,1',
      '0,2',
      '0,3',
      '0,4',
      '-1,0',
      '-2,0',
      '-3,0',
      '-4,0',
    ])
    expect(plantCoverage(world, 'lancegrass', 4, 5, 1)).toHaveLength(13)
    expect(offsets(world, plantBand(world, 'lancegrass', 1, 0, 1), 1, 0)).toEqual([
      '1,0',
      '2,0',
      '3,0',
      '4,0',
      '0,1',
      '0,2',
      '0,3',
      '0,4',
      '-1,0',
    ])
  })

  it('a ring, a slow and a wall have the same cells as plantCoverage', () => {
    const world = bed(place('bramblet', 5, 5))
    for (const plant of ['coilvine', 'gumweed', 'bramblet'] as const) {
      for (const tier of [1, 2, 3]) {
        expect(plantBand(world, plant, 4, 4, tier)).toEqual(plantCoverage(world, plant, 4, 4, tier))
      }
    }
  })

  it('an unknown plant, a tier it does not have or a cell off the field gives nothing', () => {
    const world = bed()
    expect(plantBand(world, 'nettle' as PlantId, 4, 4, 1)).toEqual([])
    expect(plantBand(world, 'arrowleaf', 4, 4, 4)).toEqual([])
    expect(plantBand(world, 'arrowleaf', 4, 4, 0)).toEqual([])
    expect(plantBand(world, 'duskbloom', -1, 4, 1)).toEqual([])
    expect(plantBand(world, 'duskbloom', 4, 11, 1)).toEqual([])
    expect(plantBand(world, 'duskbloom', 4.5, 4, 1)).toEqual([])
  })
})

describe('sightLost', () => {
  it('names the cells a wall on an arm would cost a line attacker: the cell and every one beyond it', () => {
    const world = bed(place('lancegrass', 4, 5), place('lancegrass', 4, 2))
    const at = (x: number, y: number) => y * world.cols + x
    expect(sightLost(world, 6, 5)).toEqual([{ plant: 0, cells: [at(6, 5), at(7, 5)] }])
    // (4, 3) and (4, 4) lie between the two, so a wall there costs both: each loses that cell and what
    // lies beyond it on its own arm.
    expect(sightLost(world, 4, 4)).toEqual([
      { plant: 0, cells: [at(4, 4), at(4, 3)] },
      { plant: 1, cells: [at(4, 4)] },
    ])
  })

  it('is empty where the cell blocks nobody, and leaves walls and other kinds out', () => {
    const world = bed(place('lancegrass', 4, 5), place('coilvine', 2, 2), place('gumweed', 9, 9))
    expect(sightLost(world, 0, 0)).toEqual([])
    expect(sightLost(world, 3, 2)).toEqual([])
    expect(sightLost(world, 9, 8)).toEqual([])
    // Its own cell and cells off the field name nothing.
    expect(sightLost(world, 4, 5)).toEqual([])
    expect(sightLost(world, -1, 5)).toEqual([])
  })

  it('names the cells a wall would hide from a wallsBlock shot plant, but not the wall`s own cell', () => {
    const world = bed(place('arrowleaf', 2, 5), place('scatterpod', 2, 8))
    const at = (x: number, y: number) => y * world.cols + x
    // The band ends 5.5 cells out: a wall at (6, 5) hides (7, 5) straight behind it and nothing else.
    // The Scatterpod lobs over walls: it loses nothing.
    expect(sightLost(world, 6, 5)).toEqual([{ plant: 0, cells: [at(7, 5)] }])
    // The cell itself may hold anything and is still covered; a wall nearer than the band's minimum
    // hides the band behind it.
    expect(coverageOf(world, world.plants[0]!)).toContain(at(6, 5))
    const lost = sightLost(world, 3, 5)
    expect(lost).toHaveLength(1)
    expect(lost[0]!.cells).toEqual(expect.arrayContaining([at(5, 5), at(6, 5), at(7, 5)]))
    expect(lost[0]!.cells).not.toContain(at(3, 5))
  })

  it('is exactly what a plant there would take away: coverage now less coverage with the cell blocked', () => {
    // Rock, water and paving on the bed, a wall, and every kind of plant that needs a clear line or not.
    const level = drawLevel(
      [
        'E............',
        '.............',
        '...~~........',
        '.......#.....',
        '..=====......',
        '.............',
        '.........#...',
        '.............',
        '....~........',
        '.............',
        '............A',
      ],
      { plants: BED.plants },
    )
    const world = createWorld(level)
    step(world, [
      place('arrowleaf', 6, 6),
      { type: 'upgrade', x: 6, y: 6 },
      { type: 'upgrade', x: 6, y: 6 },
      place('duskbloom', 9, 4),
      place('arrowleaf', 2, 9),
      place('lancegrass', 5, 1),
      place('scatterpod', 11, 8),
      place('hitchburr', 3, 6),
      place('bramblet', 8, 7),
    ])
    expect(world.events.filter((e) => e.type === 'rejected')).toEqual([])
    let blocking = 0
    for (let cell = 0; cell < world.cols * world.rows; cell++) {
      if (world.plantAt[cell]! >= 0) continue
      const blocked = cloneWorld(world)
      // A plant of any kind blocks; no placement rule is asked, so every free cell can be judged.
      blocked.plantAt[cell] = 99
      const expected: { plant: number; cells: number[] }[] = []
      for (const plant of world.plants) {
        const after = new Set(coverageOf(blocked, plant))
        const cells = coverageOf(world, plant).filter((c) => !after.has(c))
        if (cells.length > 0) expected.push({ plant: plant.id, cells })
      }
      const x = cell % world.cols
      const lost = sightLost(world, x, (cell - x) / world.cols)
      expect(lost, `cell ${cell}`).toEqual(expected)
      if (lost.length > 0) blocking += 1
    }
    // The bed is worth the walk: many cells cost some plant something.
    expect(blocking).toBeGreaterThan(20)
  })
})

describe('a world with the four new plants standing', () => {
  it('plays a wave to the end, and every tick a clone hashes like its original', () => {
    const world = createWorld({ ...BED, waves: [wave('6A@0.5', '2S@1')] })
    step(world, [
      place('scatterpod', 3, 1),
      place('hitchburr', 5, 3),
      place('arrowleaf', 9, 7),
      place('duskbloom', 11, 9),
      place('lancegrass', 1, 2),
      { type: 'upgrade', x: 9, y: 7 },
      { type: 'upgrade', x: 9, y: 7 },
      { type: 'call' },
    ])
    expect(world.events.filter((e) => e.type === 'rejected')).toEqual([])
    expect(world.plants.map((p) => [p.kind, p.tier])).toContainEqual(['arrowleaf', 3])
    for (let t = 0; t < 6000 && world.phase === 'wave'; t++) {
      expect(hashWorld(cloneWorld(world))).toBe(hashWorld(world))
      expect(cloneWorld(world).shots).toEqual(world.shots)
      step(world)
    }
    expect(world.phase).not.toBe('wave')
    for (const insect of world.insects) expect(insect).toMatchObject({ burr: 0, burrLeft: 0, burrKind: null })
  })
})
