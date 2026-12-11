import { describe, expect, it } from 'vitest'
import { TEST_LEVELS, wave } from './fixtures.ts'
import { UNREACHABLE } from './grid.ts'
import {
  cloneWorld,
  dareStatus,
  defaultEntranceHeading,
  hashWorld,
  plantAtCell,
  plantById,
  step,
} from './index.ts'
import { createWorld, drawLevel, run, validateLevel } from './testkit.ts'
import { TERRAIN_BUILD, TERRAIN_OPEN, TERRAIN_WALK, type Dare, type LevelDef, type World } from './types.ts'

const [firstFurrow, twinBurrows, rockery] = TEST_LEVELS as [LevelDef, LevelDef, LevelDef]

describe('defaultEntranceHeading', () => {
  it('points into the field from each edge', () => {
    expect(defaultEntranceHeading(9, 7, 0, 3)).toBe(1)
    expect(defaultEntranceHeading(9, 7, 8, 3)).toBe(3)
    expect(defaultEntranceHeading(9, 7, 4, 0)).toBe(2)
    expect(defaultEntranceHeading(9, 7, 4, 6)).toBe(0)
  })

  it('tests left, right, top, bottom in that order, and falls back to east inside', () => {
    expect(defaultEntranceHeading(9, 7, 0, 0)).toBe(1)
    expect(defaultEntranceHeading(9, 7, 0, 6)).toBe(1)
    expect(defaultEntranceHeading(9, 7, 8, 0)).toBe(3)
    expect(defaultEntranceHeading(9, 7, 8, 6)).toBe(3)
    expect(defaultEntranceHeading(9, 7, 4, 3)).toBe(1)
  })
})

describe('validateLevel', () => {
  const sound = () => drawLevel(['E...A', '.....'])

  it.each(TEST_LEVELS)('accepts $name', (level) => {
    expect(validateLevel(level)).toEqual([])
  })

  it('accepts a hand-drawn level', () => {
    expect(validateLevel(sound())).toEqual([])
  })

  const broken: [string, (l: LevelDef) => void, RegExp][] = [
    ['a size that is not a whole number', (l) => (l.cols = 4.5), /size/],
    ['a missing terrain row', (l) => l.terrain.pop(), /rows/],
    ['a short terrain row', (l) => (l.terrain[1] = '....'), /row 1/],
    ['an unknown terrain character', (l) => (l.terrain[1] = '..?..'), /unknown cell/],
    ['an apple outside the field', (l) => (l.apple = { x: 5, y: 0 }), /apple.*outside/],
    ['an apple on rock', (l) => (l.terrain[0] = '....#'), /apple.*soil/],
    ['no entrance', (l) => (l.entrances = []), /no entrance/],
    ['an entrance outside the field', (l) => (l.entrances = [{ x: -1, y: 0 }]), /entrance 1.*outside/],
    ['an entrance on water', (l) => (l.terrain[0] = '~....'), /entrance 1.*soil/],
    ['an entrance on the apple', (l) => (l.entrances = [{ x: 4, y: 0 }]), /on the apple/],
    ['two entrances on one cell', (l) => l.entrances.push({ x: 0, y: 0 }), /shares/],
    ['a heading that is not 0 to 3', (l) => (l.entrances[0]!.heading = 4 as never), /heading/],
    [
      'an entrance walled off from the apple',
      (l) => {
        l.terrain[0] = '..#..'
        l.terrain[1] = '..#..'
      },
      /cannot reach/,
    ],
    ['negative starting dew', (l) => (l.startDew = -1), /startDew/],
    ['an apple with no bites', (l) => (l.appleBites = 0), /appleBites/],
    ['an unknown plant', (l) => l.plants.push('rose' as never), /unknown plant/],
    ['a plant offered twice', (l) => l.plants.push('bramblet'), /twice/],
    ['an unknown bonus', (l) => l.bonuses.push({ id: 'frost' as never, charges: 1 }), /unknown bonus/],
    ['a bonus offered twice', (l) => l.bonuses.push({ id: 'spray', charges: 1 }), /twice/],
    ['fractional charges', (l) => (l.bonuses[0]!.charges = 1.5), /charges/],
    ['no waves', (l) => (l.waves = []), /no waves/],
    ['an empty wave', (l) => (l.waves = [{ groups: [] }]), /no spawn groups/],
    ['an unknown insect', (l) => (l.waves[0]!.groups[0]!.insect = 'wasp' as never), /unknown insect/],
    ['a group of none', (l) => (l.waves[0]!.groups[0]!.count = 0), /count/],
    ['negative spacing', (l) => (l.waves[0]!.groups[0]!.spacing = -1), /spacing/],
    ['a delay that is not a number', (l) => (l.waves[0]!.groups[0]!.delay = NaN), /delay/],
    ['a group from an entrance that does not exist', (l) => (l.waves = [wave('1A/E2')]), /no entrance 2/],
    ['a Crisp threshold of no bites', (l) => (l.crispBites = 0), /crispBites 0/],
    ['a negative Crisp threshold', (l) => (l.crispBites = -3), /crispBites -3/],
    ['a Crisp threshold that is not whole', (l) => (l.crispBites = 16.5), /crispBites 16\.5/],
    ['a Crisp threshold that is not a number', (l) => (l.crispBites = NaN), /crispBites NaN/],
    ['a missing Crisp threshold', (l) => delete (l as Partial<LevelDef>).crispBites, /crispBites undefined/],
  ]

  it.each(broken)('reports %s', (_name, breakIt, message) => {
    const level = sound()
    breakIt(level)
    const problems = validateLevel(level)
    expect(problems.length).toBeGreaterThan(0)
    expect(problems.join('\n')).toMatch(message)
  })

  it('crispBites: any whole number from 1 up passes, also one above appleBites', () => {
    // The star then cannot be earned; the sim runs all the same, so a small apple need not restate it.
    for (const crispBites of [1, 17, 20, 21, 500]) {
      expect(validateLevel({ ...sound(), appleBites: 20, crispBites })).toEqual([])
    }
    expect(validateLevel({ ...sound(), appleBites: 1, crispBites: 17 })).toEqual([])
    expect(() => createWorld({ ...sound(), appleBites: 2, crispBites: 17 })).not.toThrow()
  })

  describe('a Dare, when given, is well formed', () => {
    const withDare = (dare: Dare, over: Partial<LevelDef> = {}) =>
      validateLevel({ ...sound(), dare, ...over })

    it('a level without a Dare is sound', () => {
      expect('dare' in sound()).toBe(false)
      expect(validateLevel(sound())).toEqual([])
    })

    it.each<Dare>([
      { kind: 'maxPlants', count: 0 },
      { kind: 'maxPlants', count: 8, attackersOnly: true },
      { kind: 'maxBonuses', count: 0 },
      { kind: 'maxBonuses', count: 1, bonus: 'fire' },
      { kind: 'neverSell' },
      { kind: 'maxDew', amount: 0 },
      { kind: 'maxDew', amount: 310 },
      { kind: 'minRushes', count: 3 },
    ])('accepts %o', (dare) => {
      expect(withDare(dare)).toEqual([])
    })

    it.each<[string, Dare]>([
      ['a negative count of plants', { kind: 'maxPlants', count: -1 }],
      ['a count of plants that is not whole', { kind: 'maxPlants', count: 2.5 }],
      ['a count of drops that is not a number', { kind: 'maxBonuses', count: NaN }],
      ['an amount of dew that is not whole', { kind: 'maxDew', amount: 99.5 }],
      ['a negative amount of dew', { kind: 'maxDew', amount: -10 }],
      ['an amount of dew without end', { kind: 'maxDew', amount: Infinity }],
      ['a negative count of rushes', { kind: 'minRushes', count: -1 }],
      ['a count that is missing', { kind: 'minRushes' } as Dare],
    ])('reports %s', (_name, dare) => {
      const problems = withDare(dare)
      expect(problems).toHaveLength(1)
      expect(problems[0]).toMatch(/the Dare's (count|amount) .* is not a whole number >= 0/)
      expect(() => createWorld({ ...sound(), dare })).toThrow(/Dare/)
    })

    it('reports a Dare about a bonus the tray does not hold: its drops are counted by tray position', () => {
      const spray = [{ id: 'spray' as const, charges: 2 }]
      const dare: Dare = { kind: 'maxBonuses', count: 0, bonus: 'fire' }
      expect(withDare(dare, { bonuses: spray }).join('\n')).toMatch(/Dare names the bonus "fire"/)
      expect(withDare({ ...dare, bonus: 'spray' }, { bonuses: spray })).toEqual([])
      expect(withDare({ kind: 'maxBonuses', count: 0 }, { bonuses: [] })).toEqual([])
    })

    it('reports a Dare of a kind the sim does not know', () => {
      expect(withDare({ kind: 'neverRush' } as unknown as Dare).join('\n')).toMatch(
        /unknown kind "neverRush"/,
      )
    })

    it('asks nothing about whether the Dare can be earned: that is proven by play, not by form', () => {
      // No rush is allowed here and there is one wave; a count of 9 rushes is still well formed.
      const level = { ...sound(), allowRush: false, dare: { kind: 'minRushes', count: 9 } as Dare }
      expect(validateLevel(level)).toEqual([])
    })
  })
})

describe('createWorld', () => {
  it('throws on a level that is not sound, naming the problem', () => {
    const level = drawLevel(['E...A'], { waves: [] })
    expect(() => createWorld(level)).toThrow(/no waves/)
  })

  it("starts in calm before wave 0 with the level's dew, bites and charges", () => {
    const world = createWorld(firstFurrow, 7)
    expect(world.level).toBe(firstFurrow)
    expect([world.cols, world.rows]).toEqual([9, 9])
    expect(world.seed).toBe(7)
    expect(world.rng.state).toBe(7)
    expect(world.tick).toBe(0)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(0)
    expect(world.spawningDone).toBe(false)
    expect(world.dew).toBe(110)
    expect(world.bites).toBe(20)
    expect(world.charges).toEqual({ spray: 2 })
    expect(world.jar).toBe(0)
    expect(world.bonusCooldown).toBe(0)
    expect(world.plants).toEqual([])
    expect(world.insects).toEqual([])
    expect(world.zones).toEqual([])
    expect(world.shots).toEqual([])
    expect(world.pending).toEqual([])
    expect(world.events).toEqual([])
    expect(world.waveRemaining).toEqual([0, 0, 0, 0, 0, 0])
    expect(world.stats).toEqual({
      kills: 0,
      leaks: 0,
      dewEarned: 0,
      dewSpent: 0,
      plantsPlaced: 0,
      plantsSold: 0,
      bonusesUsed: 0,
      spawned: 0,
      shotsFired: 0,
      upgrades: 0,
      rushes: 0,
      wavesCleared: 0,
      plantsUprooted: 0,
      peakPlants: 0,
      peakAttackers: 0,
      dewCommitted: 0,
      // One entry per offered bonus (First Furrow offers one) and per offered plant (two).
      bonusUses: [0],
      damageBySource: { plant: 0, spray: 0, fire: 0, burr: 0, strike: 0 },
      damageByPlant: [0, 0],
      healed: 0,
      hpLeaked: 0,
      shotsWasted: 0,
      peakInsects: 0,
    })
    expect(createWorld(firstFurrow).seed).toBe(1)
    expect(createWorld(twinBurrows).charges).toEqual({ spray: 2, fire: 1 })
  })

  it('turns terrain text into flags: soil, rock, water, entrance, apple', () => {
    const world = createWorld(twinBurrows)
    const at = (x: number, y: number) => world.terrain[y * world.cols + x]
    expect(at(1, 1)).toBe(TERRAIN_WALK | TERRAIN_BUILD | TERRAIN_OPEN)
    expect(at(10, 0)).toBe(0)
    expect(at(5, 3)).toBe(TERRAIN_OPEN)
    expect(at(0, 1)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    expect(at(0, 7)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
    expect(at(10, 4)).toBe(TERRAIN_WALK | TERRAIN_OPEN)
  })

  it('marks walkable cells and leaves every cell without a plant', () => {
    const world = createWorld(twinBurrows)
    for (let c = 0; c < world.cols * world.rows; c++) {
      expect(world.walkable[c]).toBe(world.terrain[c]! & TERRAIN_WALK ? 1 : 0)
      expect(world.plantAt[c]).toBe(-1)
    }
    expect(world.walkable[3 * 11 + 5]).toBe(0)
    expect(world.walkable[10]).toBe(0)
  })

  it('finds the entrances, their headings and the apple', () => {
    const first = createWorld(firstFurrow)
    expect(first.entranceCells).toEqual([4 * 9])
    expect(first.entranceHeadings).toEqual([1])
    expect(first.appleCell).toBe(4 * 9 + 8)

    const rock = createWorld(rockery)
    expect(rock.entranceCells).toEqual([0, 12])
    // Both are corner cells; the level names south, where the default would be east and west.
    expect(rock.entranceHeadings).toEqual([2, 2])
    expect(rock.appleCell).toBe(9 * 13 + 6)
  })

  it('computes the flow field and the routes: entrance first, apple last', () => {
    const world = createWorld(firstFurrow)
    expect(world.flow[world.appleCell]).toBe(0)
    expect(world.flow[world.entranceCells[0]!]).toBe(8)
    expect(world.flow[4]).toBe(UNREACHABLE)
    expect(world.routes).toEqual([[36, 37, 38, 39, 40, 41, 42, 43, 44]])
  })

  it.each([
    [firstFurrow, [8]],
    [twinBurrows, [13, 13]],
    [rockery, [15, 15]],
  ])('$name: routes of %j steps', (level, steps) => {
    const world = createWorld(level)
    expect(world.routes.map((r) => r.length - 1)).toEqual(steps)
    world.routes.forEach((route, i) => {
      expect(route[0]).toBe(world.entranceCells[i])
      expect(route.at(-1)).toBe(world.appleCell)
    })
  })
})

describe('plant lookups', () => {
  it('finds plants by cell and by id, and null otherwise', () => {
    const world = createWorld(firstFurrow)
    run(world, 1, [
      { type: 'place', plant: 'bramblet', x: 2, y: 2 },
      { type: 'place', plant: 'bramblet', x: 3, y: 3 },
      { type: 'place', plant: 'bramblet', x: 5, y: 5 },
    ])
    run(world, 1, [{ type: 'sell', x: 3, y: 3 }])
    expect(world.plants.map((p) => p.id)).toEqual([0, 2])
    expect(plantAtCell(world, 2, 2)).toBe(world.plants[0])
    expect(plantAtCell(world, 5, 5)).toBe(world.plants[1])
    expect(plantAtCell(world, 3, 3)).toBeNull()
    expect(plantAtCell(world, -1, 0)).toBeNull()
    expect(plantAtCell(world, 0, 99)).toBeNull()
    expect(plantById(world, 0)).toBe(world.plants[0])
    expect(plantById(world, 2)).toBe(world.plants[1])
    expect(plantById(world, 1)).toBeNull()
    expect(plantById(world, 3)).toBeNull()
  })

  it('never reuses a plant id', () => {
    const world = createWorld(firstFurrow)
    run(world, 1, [{ type: 'place', plant: 'bramblet', x: 2, y: 2 }])
    run(world, 1, [{ type: 'sell', x: 2, y: 2 }])
    run(world, 1, [{ type: 'place', plant: 'bramblet', x: 2, y: 2 }])
    expect(world.plants.map((p) => p.id)).toEqual([1])
    expect(world.plantAt[2 * 9 + 2]).toBe(1)
  })
})

describe('cloneWorld and hashWorld', () => {
  const busy = () => {
    const world = createWorld(twinBurrows, 3)
    run(world, 1, [
      { type: 'place', plant: 'lancegrass', x: 3, y: 2 },
      { type: 'place', plant: 'bramblet', x: 3, y: 6 },
      { type: 'call' },
    ])
    run(world, 200, [{ type: 'bonus', bonus: 'fire', x: 2, y: 1 }])
    return world
  }

  it('copies everything, sharing only the level', () => {
    const world = busy()
    step(world)
    const copy = cloneWorld(world)
    expect(copy).toEqual(world)
    expect(copy.level).toBe(world.level)
    for (const key of [
      'rng',
      'terrain',
      'walkable',
      'plantAt',
      'flow',
      'entranceCells',
      'entranceHeadings',
      'routes',
      'plants',
      'insects',
      'zones',
      'pending',
      'waveRemaining',
      'charges',
      'events',
      'stats',
    ] as const) {
      expect(copy[key], key).not.toBe(world[key])
    }
    expect(copy.routes[0]).not.toBe(world.routes[0])
    expect(copy.plants[0]).not.toBe(world.plants[0])
    expect(copy.insects[0]).not.toBe(world.insects[0])
    expect(copy.zones[0]!.cells).not.toBe(world.zones[0]!.cells)
    expect(hashWorld(copy)).toBe(hashWorld(world))
  })

  it('leaves the original alone when the copy moves on', () => {
    const world = busy()
    const before = hashWorld(world)
    const copy = cloneWorld(world)
    run(copy, 50, [{ type: 'place', plant: 'bramblet', x: 8, y: 8 }])
    expect(hashWorld(world)).toBe(before)
    expect(hashWorld(copy)).not.toBe(before)
  })

  it('hashes to an unsigned 32-bit number that follows the gameplay state', () => {
    const world = busy()
    const hash = hashWorld(world)
    expect(Number.isInteger(hash)).toBe(true)
    expect(hash).toBeGreaterThanOrEqual(0)
    expect(hash).toBeLessThan(2 ** 32)

    const changes: ((w: typeof world) => void)[] = [
      (w) => (w.tick += 1),
      (w) => (w.phase = 'lost'),
      (w) => (w.dew += 1),
      (w) => (w.bites -= 1),
      (w) => (w.wave += 1),
      (w) => (w.jar += 1),
      (w) => (w.bonusCooldown += 1),
      (w) => (w.rng.state += 1),
      (w) => (w.charges.spray = 0),
      (w) => (w.waveRemaining[0]! += 1),
      (w) => (w.plants[0]!.cooldown += 1),
      (w) => (w.plants[0]!.kind = 'coilvine'),
      (w) => (w.plants[1]!.spentBefore += 1),
      (w) => w.plants.pop(),
      (w) => (w.insects[0]!.hp -= 1e-9),
      (w) => (w.insects[0]!.x += 1e-9),
      (w) => (w.insects[0]!.progress += 1e-9),
      (w) => (w.insects[0]!.ablaze += 1),
      (w) => w.insects.pop(),
      (w) => (w.zones[0]!.ttl -= 1),
      (w) => w.zones[0]!.cells.pop(),
      (w) => (w.pending[0]!.tick += 1),
      (w) => w.pending.pop(),
    ]
    for (const change of changes) {
      const copy = cloneWorld(world)
      change(copy)
      expect(hashWorld(copy), String(change)).not.toBe(hash)
    }
  })

  it('ignores events and bookkeeping stats', () => {
    const world = busy()
    const copy = cloneWorld(world)
    copy.events.length = 0
    copy.stats.dewEarned += 5
    copy.stats.dewSpent += 5
    copy.stats.plantsSold += 1
    expect(hashWorld(copy)).toBe(hashWorld(world))
  })

  it('follows the stats counters that the next ids are derived from', () => {
    const world = busy()
    for (const key of ['plantsPlaced', 'kills', 'leaks', 'bonusesUsed', 'spawned'] as const) {
      const copy = cloneWorld(world)
      copy.stats[key] += 1
      expect(hashWorld(copy), key).not.toBe(hashWorld(world))
    }
  })

  it('covers tier, kindBefore and tierBefore of a plant, and the maximum hp of an insect', () => {
    const world = busy()
    const hash = hashWorld(world)
    const changes: [string, (w: World) => void][] = [
      ['plant.tier', (w) => (w.plants[0]!.tier += 1)],
      ['plant.kindBefore', (w) => (w.plants[0]!.kindBefore = 'bramblet')],
      ['plant.tierBefore', (w) => (w.plants[0]!.tierBefore += 1)],
      ['insect.maxHp', (w) => (w.insects[0]!.maxHp += 1e-9)],
    ]
    for (const [name, change] of changes) {
      const copy = cloneWorld(world)
      change(copy)
      expect(hashWorld(copy), name).not.toBe(hash)
    }
  })

  it('covers every new counter: what the stars read and what tuning reads', () => {
    const world = busy()
    const hash = hashWorld(world)
    const changes: [string, (w: World) => void][] = [
      ['upgrades', (w) => (w.stats.upgrades += 1)],
      ['rushes', (w) => (w.stats.rushes += 1)],
      ['wavesCleared', (w) => (w.stats.wavesCleared += 1)],
      ['plantsUprooted', (w) => (w.stats.plantsUprooted += 1)],
      ['peakPlants', (w) => (w.stats.peakPlants += 1)],
      ['peakAttackers', (w) => (w.stats.peakAttackers += 1)],
      ['dewCommitted', (w) => (w.stats.dewCommitted += 1)],
      ['bonusUses of the first bonus', (w) => (w.stats.bonusUses[0]! += 1)],
      ['bonusUses of the second', (w) => (w.stats.bonusUses[1]! += 1)],
      ['damageBySource.plant', (w) => (w.stats.damageBySource.plant += 1e-9)],
      ['damageBySource.spray', (w) => (w.stats.damageBySource.spray += 1e-9)],
      ['damageBySource.fire', (w) => (w.stats.damageBySource.fire += 1e-9)],
      ['damageBySource.strike', (w) => (w.stats.damageBySource.strike += 1e-9)],
      ['damageByPlant of the first plant', (w) => (w.stats.damageByPlant[0]! += 1e-9)],
      ['damageByPlant of the last', (w) => (w.stats.damageByPlant[2]! += 1e-9)],
      ['hpLeaked', (w) => (w.stats.hpLeaked += 1e-9)],
      ['healed', (w) => (w.stats.healed += 1e-9)],
      ['peakInsects', (w) => (w.stats.peakInsects += 1)],
    ]
    for (const [name, change] of changes) {
      const copy = cloneWorld(world)
      change(copy)
      expect(hashWorld(copy), name).not.toBe(hash)
    }
    // The run behind it was worth hashing: the counters under test had all moved.
    expect(world.stats.damageBySource.fire).toBeGreaterThan(0)
    expect(world.stats.damageByPlant).toHaveLength(3)
    expect(world.stats.bonusUses).toEqual([0, 1])
  })

  it('reads the damage of each source by its name: the order of the keys is no part of the hash', () => {
    const world = busy()
    const copy = cloneWorld(world)
    const { plant, spray, fire, burr, strike } = copy.stats.damageBySource
    copy.stats.damageBySource = { strike, burr, fire, spray, plant }
    expect(Object.keys(copy.stats.damageBySource)).not.toEqual(Object.keys(world.stats.damageBySource))
    expect(hashWorld(copy)).toBe(hashWorld(world))
    // Two sources with their totals swapped are another world.
    copy.stats.damageBySource = { plant: fire, spray, fire: plant, burr, strike }
    expect(hashWorld(copy)).not.toBe(hashWorld(world))
  })

  /** A fight with a pod in the air and a burr on an insect: a Scatterpod and a Hitchburr by a long trail. */
  const podsAndBurrs = () => {
    const world = createWorld(
      drawLevel(['E.............', '..............', '.............A'], {
        plants: ['bramblet', 'scatterpod', 'hitchburr'],
        waves: [wave('8A@0.3', '2S@1')],
      }),
    )
    run(world, 1, [
      { type: 'place', plant: 'hitchburr', x: 2, y: 1 },
      { type: 'place', plant: 'scatterpod', x: 8, y: 2 },
      { type: 'call' },
    ])
    for (let t = 0; t < 2000; t++) {
      if (world.shots.length > 0 && world.insects.some((i) => i.burr > 0 && i.burrLeft > 0)) return world
      run(world, 1)
    }
    throw new Error('no pod in the air beside a burr')
  }

  it('covers every shot in the air, field by field, every burr an insect carries, and their counters', () => {
    const world = podsAndBurrs()
    const hash = hashWorld(world)
    const burred = world.insects.findIndex((i) => i.burr > 0)
    const changes: [string, (w: World) => void][] = [
      ['one shot fewer', (w) => w.shots.pop()],
      ['one shot more', (w) => w.shots.push({ ...w.shots[0]!, id: w.shots[0]!.id + 1 })],
      ['shot.id', (w) => (w.shots[0]!.id += 1)],
      ['shot.plant', (w) => (w.shots[0]!.plant += 1)],
      ['shot.kind', (w) => (w.shots[0]!.kind = 'arrowleaf')],
      ['shot.tier', (w) => (w.shots[0]!.tier += 1)],
      ['shot.x0', (w) => (w.shots[0]!.x0 += 1e-9)],
      ['shot.y0', (w) => (w.shots[0]!.y0 += 1e-9)],
      ['shot.x', (w) => (w.shots[0]!.x += 1e-9)],
      ['shot.y', (w) => (w.shots[0]!.y += 1e-9)],
      ['shot.launchTick', (w) => (w.shots[0]!.launchTick -= 1)],
      ['shot.landTick', (w) => (w.shots[0]!.landTick += 1)],
      ['shot.damage', (w) => (w.shots[0]!.damage += 1e-9)],
      ['shot.splash', (w) => (w.shots[0]!.splash += 1e-9)],
      ['shot.maxTargets', (w) => (w.shots[0]!.maxTargets += 1)],
      ['shot.limp', (w) => (w.shots[0]!.limp += 1e-9)],
      ['insect.burr', (w) => (w.insects[burred]!.burr += 1e-9)],
      ['insect.burrHops', (w) => (w.insects[burred]!.burrHops += 1)],
      ['insect.burrLeft', (w) => (w.insects[burred]!.burrLeft -= 1e-9)],
      ['insect.burrKind', (w) => (w.insects[burred]!.burrKind = 'scatterpod')],
      ['stats.shotsFired', (w) => (w.stats.shotsFired += 1)],
      ['stats.shotsWasted', (w) => (w.stats.shotsWasted += 1)],
      ['stats.damageBySource.burr', (w) => (w.stats.damageBySource.burr += 1e-9)],
    ]
    for (const [name, change] of changes) {
      const copy = cloneWorld(world)
      expect(hashWorld(copy), name).toBe(hash)
      change(copy)
      expect(hashWorld(copy), name).not.toBe(hash)
    }
    // The run behind it was worth hashing.
    expect(world.stats.damageBySource.burr).toBeGreaterThan(0)
    expect(world.stats.shotsFired).toBeGreaterThan(0)
  })

  it('leaves burrTotal out: it is for drawing the burr as it wears', () => {
    const world = podsAndBurrs()
    const copy = cloneWorld(world)
    copy.insects.find((i) => i.burr > 0)!.burrTotal += 1
    expect(hashWorld(copy)).toBe(hashWorld(world))
  })

  it('leaves deathBy out: nothing reads it across a tick', () => {
    const world = busy()
    const copy = cloneWorld(world)
    copy.insects[0]!.deathBy = 'fire'
    expect(hashWorld(copy)).toBe(hashWorld(world))
  })

  it('a clone shares nothing mutable: a bonus dropped and a hit landed in the clone leave the original alone', () => {
    const level: LevelDef = drawLevel(['E.......A', '.........'], {
      waves: [wave('3S@1')],
      dare: { kind: 'maxBonuses', count: 0 },
    })
    const world = createWorld(level)
    run(world, 200, [{ type: 'place', plant: 'coilvine', x: 6, y: 1 }, { type: 'call' }])
    expect(world.stats.damageBySource.plant).toBe(0)
    const stats = JSON.stringify(world.stats)
    const hash = hashWorld(world)

    const clone = cloneWorld(world)
    expect(clone.stats).toEqual(world.stats)
    expect(clone.stats).not.toBe(world.stats)
    expect(clone.stats.bonusUses).not.toBe(world.stats.bonusUses)
    expect(clone.stats.damageBySource).not.toBe(world.stats.damageBySource)
    expect(clone.stats.damageByPlant).not.toBe(world.stats.damageByPlant)
    // In the clone: a drop (it breaks the clone's Dare) and, some ticks on, the Coilvine's lash.
    const events = run(clone, 400, [{ type: 'bonus', bonus: 'spray', x: 2, y: 0 }])
    expect(events.some((event) => event.type === 'hit')).toBe(true)
    expect(clone.stats.bonusUses).toEqual([1, 0])
    expect(clone.stats.damageBySource.spray).toBeGreaterThan(0)
    expect(clone.stats.damageByPlant[2]).toBeGreaterThan(0)
    expect(dareStatus(clone)!.state).toBe('broken')

    expect(JSON.stringify(world.stats)).toBe(stats)
    expect(world.stats.bonusUses).toEqual([0, 0])
    expect(world.stats.damageBySource).toEqual({ plant: 0, spray: 0, fire: 0, burr: 0, strike: 0 })
    expect(world.stats.damageByPlant).toEqual([0, 0, 0, 0])
    expect(dareStatus(world)).toEqual({ state: 'open', value: 0, limit: 0 })
    expect(hashWorld(world)).toBe(hash)
  })

  it('a clone copies the lists inside its events', () => {
    // Events pile up until the caller empties them: a drop, then steps until the Coilvine has lashed.
    const world = createWorld(drawLevel(['E.......A', '.........'], { waves: [wave('3S@1')] }))
    step(world, [{ type: 'place', plant: 'coilvine', x: 3, y: 1 }, { type: 'call' }])
    step(world, [{ type: 'bonus', bonus: 'fire', x: 1, y: 0 }])
    for (let t = 0; t < 600 && !world.events.some((event) => event.type === 'attack'); t++) step(world)
    const copy = cloneWorld(world)
    const lists = (w: World) =>
      w.events.flatMap((event) =>
        event.type === 'attack'
          ? [event.targets]
          : event.type === 'bonusUsed'
            ? [event.cells, event.plants, event.cured]
            : [],
      )
    expect(lists(copy)).toEqual(lists(world))
    expect(lists(world).length).toBeGreaterThan(1)
    lists(copy).forEach((list, i) => expect(list).not.toBe(lists(world)[i]))
  })

  it("a clone copies a stench's list of plants", () => {
    // A Stink Bug struck dead at the burrow, beside a Lancegrass it wilts.
    const world = createWorld(
      drawLevel(['E.......A', '.........'], {
        waves: [wave('1K')],
        bonuses: [{ id: 'whistle', charges: 1 }],
      }),
    )
    step(world, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }, { type: 'call' }])
    step(world, [{ type: 'bonus', bonus: 'whistle', x: 0, y: 0 }])
    const stench = (w: World) => w.events.find((event) => event.type === 'stench')
    expect(stench(world)).toMatchObject({ plants: [0] })
    const copy = cloneWorld(world)
    const theirs = stench(copy)
    if (theirs?.type !== 'stench') throw new Error('the clone lost the stench')
    expect(theirs).toEqual(stench(world))
    theirs.plants.push(99)
    expect(stench(world)).toMatchObject({ plants: [0] })
  })
})
