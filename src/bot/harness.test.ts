/**
 * The harness itself (play.ts, smart.ts, builds.ts, search.ts): how a script is played, its transforms,
 * which refusal waits and which throws, the event sink, maxDrops, upgrades, the drop notation and what
 * the policies make of the bonuses of slice 2. Mechanic tests: they run on the frozen fixtures
 * (TEST_LEVELS on TEST_DEFS, handed in through PlayOptions.defs), never on the shipping numbers, and
 * derive every price from TEST_DEFS. The gates and the shipping builds are gates.test.ts's.
 */
import { describe, expect, it } from 'vitest'
import { tracePath } from '../sim/grid.ts'
import { checkBonus, checkPlace, coverageOf, createWorld, step, walkerWay } from '../sim/index.ts'
import { TEST_DEFS, TEST_LEVELS, wave } from '../sim/fixtures.ts'
import type { BonusEffect, BonusId, LevelDef, PlantAttack, PlantId, SimEvent, World } from '../sim/types.ts'
import {
  AS_FOUND,
  checkBuild,
  dropNotation,
  drops,
  lateOf,
  lazyOf,
  notation,
  playOrder,
  purchase,
  purchaseNotation,
  script,
  waveNotation,
  withoutSales,
  type Build,
  type BuildEntry,
  type Played,
} from './builds.ts'
import {
  GREEDY_MIN_THREAT,
  greedyBonus,
  hasteValue,
  hitAndCap,
  inCalm,
  midWave,
  mudValue,
  play,
  scaledLevel,
  strikeValue,
  totalDew,
  type BuildScript,
  type DropAllowance,
  type Helped,
  type Outcome,
  type PlayOptions,
  type Threat,
} from './play.ts'
import { search } from './search.ts'
import { dropCandidates } from './smart.ts'

const defs = TEST_DEFS
const LANCE = TEST_DEFS.plants.lancegrass.tiers
const WALL = TEST_DEFS.plants.bramblet.tiers[0]!.cost
/** One burrow at (0, 4), the apple at (8, 4): the default trail is row 4. No rush. */
const FURROW = TEST_LEVELS[0]!
/** Two burrows and a pond; the rush is allowed. */
const TWIN = TEST_LEVELS[1]!

function rich(level: LevelDef, startDew = 5000): LevelDef {
  return { ...level, startDew }
}

/** Every plant of the fixtures, in their order: the MVP four, then Scatterpod, Hitchburr, Arrowleaf, Duskbloom. */
const EIGHT = Object.keys(TEST_DEFS.plants) as PlantId[]
/** First Furrow with all eight plants in the tray, every tier open and dew to spare. */
const FURROW8: LevelDef = { ...rich(FURROW), id: 'furrow-eight', plants: EIGHT, maxTier: 3 }

/** The route lengths a script leaves standing, played in order on a world with dew to spare. */
function routesOf(level: LevelDef, built: BuildScript): number[] {
  const world = createWorld(rich(level, 1_000_000), 1, defs)
  for (const { purchase: p } of playOrder(built)) {
    step(world, [p])
    world.events.length = 0
  }
  return world.routes.map((route) => route.length - 1)
}

/** A game with its event log: every event with the tick of the world after its step. */
function logged(level: LevelDef, built: BuildScript, options: PlayOptions = {}) {
  const log: { tick: number; event: SimEvent; phase: World['phase'] }[] = []
  const outcome = play(level, built, {
    defs,
    ...options,
    onEvents: (events, world) => {
      for (const event of events) log.push({ tick: world.tick, event, phase: world.phase })
    },
  })
  return { outcome, log }
}

function placedAt(log: ReturnType<typeof logged>['log'], level: LevelDef, x: number, y: number) {
  return log.find((l) => l.event.type === 'placed' && l.event.cell === y * level.cols + x)
}

describe('the purchase notation', () => {
  it("purchase('^4,4') is an upgrade and notation() writes it back", () => {
    expect(purchase('^4,4')).toEqual({ type: 'upgrade', x: 4, y: 4 })
    expect(() => purchase('^4,4>L')).toThrow()
    const built = script('s', ['B4,4 L3,5 ^3,5', '4,4>L -3,5'])
    expect(notation(built)).toEqual(['B4,4 L3,5 ^3,5', '4,4>L -3,5'])
  })

  it('every plant kind has its letter, and a place or a grow of each round-trips', () => {
    const letters: Record<PlantId, string> = {
      bramblet: 'B',
      lancegrass: 'L',
      coilvine: 'C',
      gumweed: 'G',
      scatterpod: 'S',
      hitchburr: 'H',
      arrowleaf: 'A',
      duskbloom: 'D',
    }
    expect(Object.keys(letters).sort()).toEqual(EIGHT.slice().sort())
    for (const kind of EIGHT) {
      const code = letters[kind]
      expect(purchase(`${code}3,5`)).toEqual({ type: 'place', plant: kind, x: 3, y: 5 })
      expect(purchaseNotation({ type: 'place', plant: kind, x: 3, y: 5 })).toBe(`${code}3,5`)
      expect(purchase(`4,4>${code}`)).toEqual({ type: 'grow', x: 4, y: 4, into: kind })
      expect(purchaseNotation({ type: 'grow', x: 4, y: 4, into: kind })).toBe(`4,4>${code}`)
    }
    const built = script('s', ['B1,2 S3,7 H1,3 A7,1 D6,3', '1,2>D ^3,7'])
    expect(notation(built)).toEqual(['B1,2 S3,7 H1,3 A7,1 D6,3', '1,2>D ^3,7'])
    expect(script('s', notation(built))).toEqual(built)
    // The notation reads letters; which kinds a wall may grow into is the sim's to say (checkBuild).
    expect(() => purchase('X3,5')).toThrow(/bad purchase/)
    expect(() => purchase('S3,5>A')).toThrow(/bad purchase/)
  })

  it('a script may carry wave lists, in the same notation', () => {
    const built = script('s', ['L1,2'], [{ onCall: '^1,2', onSpawned: 'L6,2' }, {}])
    expect(built.waves).toEqual([
      { onCall: [purchase('^1,2')], onSpawned: [purchase('L6,2')] },
      { onCall: [], onSpawned: [] },
    ])
  })

  it('waveNotation() writes the wave lists back, so a script with them round-trips', () => {
    const built = script('s', ['L1,2', ''], [{ onCall: '^1,2', onSpawned: 'L6,2 -6,2' }, {}])
    expect(waveNotation(built)).toEqual([
      { onCall: '^1,2', onSpawned: 'L6,2 -6,2' },
      { onCall: '', onSpawned: '' },
    ])
    expect(script('s', notation(built), waveNotation(built))).toEqual(built)
    expect(waveNotation(script('s', ['L1,2']))).toBeUndefined()
  })
})

describe('script transforms', () => {
  const full = script(
    'full',
    ['B1,1 L2,2', 'L3,3', 'L5,5'],
    [{ onCall: 'L4,4' }, { onSpawned: '^3,3' }, { onCall: 'L6,6', onSpawned: 'L7,7' }],
  )

  it('playOrder: each calm, then its wave lists, onCall before onSpawned', () => {
    expect(playOrder(full).map((p) => `${p.slot.wave}${p.slot.at}`)).toEqual([
      '0calm',
      '0calm',
      '0onCall',
      '1calm',
      '1onSpawned',
      '2calm',
      '2onCall',
      '2onSpawned',
    ])
  })

  it('lateOf moves every purchase one slot of its own kind later; the last slot is never bought', () => {
    const late = lateOf(full, 3)
    expect(late.calms).toEqual([[], full.calms[0], full.calms[1]])
    expect(late.waves).toEqual([{ onCall: [], onSpawned: [] }, full.waves![0], full.waves![1]])
    // A script without wave lists is shifted as the calms alone.
    expect(lateOf(script('plain', ['L1,1', 'L2,2']), 2)).toEqual({
      name: 'late',
      calms: [[], [purchase('L1,1')]],
    })
  })

  it('lazyOf keeps the first third of the purchases in the order they are played, each in its slot', () => {
    const lazy = lazyOf(full)
    expect(lazy.calms).toEqual([[purchase('B1,1'), purchase('L2,2')], [], []])
    expect(lazy.waves).toEqual([
      { onCall: [], onSpawned: [] },
      { onCall: [], onSpawned: [] },
      { onCall: [], onSpawned: [] },
    ])
    const withList = lazyOf(script('w', ['L1,1'], [{ onCall: 'L2,2 L3,3' }]))
    expect(withList.calms).toEqual([[purchase('L1,1')]])
  })

  it('withoutSales drops every sale and every later purchase on the cell sold', () => {
    const selling = script('s', ['B1,1 L2,2', '-1,1 L1,1', '2,2>C'], [{}, { onCall: '^1,1' }])
    const kept = withoutSales(selling)
    expect(kept.name).toBe('s, no sales')
    expect(kept.calms).toEqual([[purchase('B1,1'), purchase('L2,2')], [], [purchase('2,2>C')]])
    expect(kept.waves).toEqual([
      { onCall: [], onSpawned: [] },
      { onCall: [], onSpawned: [] },
    ])
  })
})

describe('which refusal waits and which throws', () => {
  it('during a fight a wave list waits on dew, a walker and a re-route, and throws on a script error', () => {
    for (const reason of ['dew', 'insect', 'reroutes'] as const) expect(midWave(reason, null)).toBe('wait')
    expect(midWave(null, null)).toBe('send')
    // Only a walker would be cut off: it moves on. An entrance cut off never passes.
    expect(midWave('blocks', [[1, 2], [3]])).toBe('wait')
    expect(midWave('blocks', [[1, 2], null])).toBe('throw')
    for (const reason of [
      'over',
      'tray',
      'bounds',
      'terrain',
      'occupied',
      'empty',
      'notWall',
      'notAttacker',
      'top',
      'cap',
      'wave',
    ] as const) {
      expect(midWave(reason, null)).toBe('throw')
    }
  })

  it('in calm only dew waits', () => {
    expect(inCalm(null)).toBe('send')
    expect(inCalm('dew')).toBe('wait')
    for (const reason of ['insect', 'reroutes', 'blocks', 'cap', 'top', 'empty'] as const) {
      expect(inCalm(reason)).toBe('throw')
    }
  })

  it('a wave-list purchase the sim refuses for good throws, naming the wave', () => {
    const built = script('bad', ['L1,2'], [{ onCall: '1,2>L' }])
    expect(() => play(rich(FURROW), built, { defs })).toThrow(
      /cannot grow \(1, 2\) into lancegrass during wave 1: notWall/,
    )
  })

  it('a wave-list purchase that waits for dew is bought once the bounties pay for it', () => {
    // The opening bends the trail along the Lancegrass; one dew short of a wall is left over.
    const built = script('waits', ['B4,4 L3,5'], [{ onCall: 'B7,2' }])
    const { outcome, log } = logged({ ...FURROW, startDew: 2 * WALL + LANCE[0]!.cost - 1 }, built)
    const bought = placedAt(log, FURROW, 7, 2)!
    expect(bought.event).toMatchObject({ midWave: true })
    const firstKill = log.find((l) => l.event.type === 'died')!
    expect(bought.tick).toBeGreaterThanOrEqual(firstKill.tick)
    expect(outcome.retries).toEqual([])
  })
})

describe('how a script with wave lists is played', () => {
  it('onCall is live from the tick after the call, onSpawned once the wave has no spawn pending', () => {
    const built = script('lists', ['L1,2'], [{ onCall: 'L6,2', onSpawned: 'L2,6' }])
    const { outcome, log } = logged(rich(FURROW), built)
    const called = log.find((l) => l.event.type === 'waveStarted' && l.event.wave === 0)!
    expect(placedAt(log, FURROW, 6, 2)!.tick).toBe(called.tick + 1)
    const spawns = log.filter(
      (l) => l.event.type === 'spawned' && l.tick <= placedAt(log, FURROW, 2, 6)!.tick,
    )
    const waveOne = FURROW.waves[0]!.groups.reduce((n, g) => n + g.count, 0)
    expect(spawns.length).toBe(waveOne)
    expect(placedAt(log, FURROW, 2, 6)!.tick).toBe(spawns[spawns.length - 1]!.tick + 1)
    expect(outcome.retries).toEqual([])
  })

  it("a tail rush is the tick's command and moves the wave lists' leftovers to the next wave's onCall", () => {
    const built = script('rushing', ['L2,4'], [{ onSpawned: 'L4,2' }])
    const { outcome, log } = logged(rich(TWIN), built, { rushBelow: Infinity })
    const rush = log.find((l) => l.event.type === 'waveStarted' && l.event.rush)!
    expect(rush.event).toMatchObject({ wave: 1 })
    // Live and affordable on the tick the rush became due, it waited for the call and was bought next.
    expect(placedAt(log, TWIN, 4, 2)!.tick).toBe(rush.tick + 1)
    expect(outcome.retries).toEqual([
      {
        purchase: purchase('L4,2'),
        intended: { wave: 0, at: 'onSpawned' },
        bought: { wave: 1, at: 'onCall' },
      },
    ])
  })

  it('a wave-list head goes before the calm queue that midWave buys', () => {
    // One dew short of the last wall of the calm list: it waits, and so does the wave list's wall. When
    // the bounties pay for one, the wave list's is bought first.
    const built = script('first', ['B4,4 L3,5 B1,2'], [{ onCall: 'B7,2' }])
    const { log } = logged({ ...FURROW, startDew: 2 * WALL + LANCE[0]!.cost - 1 }, built, { midWave: true })
    const list = placedAt(log, FURROW, 7, 2)!
    const queue = placedAt(log, FURROW, 1, 2)!
    expect(list.event).toMatchObject({ midWave: true })
    expect(list.tick).toBeLessThan(queue.tick)
  })

  it('a sale in the calm queue holds what is behind it until a calm', () => {
    // Rushing at once, the field is never calm before the end: the sale of calm 2 and the Lancegrass
    // behind it are never bought, although the dew is there. Without the sale it is bought mid-wave.
    const level = rich(TWIN)
    const options: PlayOptions = { midWave: true, rushBelow: Infinity }
    const held = logged(level, script('held', ['L2,4 L4,2', '-4,2 L6,2']), options)
    expect(placedAt(held.log, TWIN, 6, 2)?.phase ?? 'calm').not.toBe('wave')
    const sold = held.log.find((l) => l.event.type === 'sold')
    const placed = placedAt(held.log, TWIN, 6, 2)
    if (placed) expect(sold!.tick).toBeLessThan(placed.tick)
    else expect(held.outcome.retries.map((r) => r.bought)).toEqual([null, null])
    const free = logged(level, script('free', ['L2,4 L4,2', 'L6,2']), options)
    expect(placedAt(free.log, TWIN, 6, 2)!.event).toMatchObject({ midWave: true })
  })

  it('a script with an upgrade and wave lists plays the same game twice', () => {
    const built = script(
      'busy',
      ['B5,6 B5,7 B5,8 L4,1 L9,2', '', 'C7,3'],
      [{}, { onCall: '^4,1', onSpawned: 'L8,5' }, { onSpawned: '^9,2' }],
    )
    for (const bonuses of ['none', 'greedy', 'smart'] as const) {
      const options: PlayOptions = { defs, bonuses, midWave: true, rushBelow: 2 }
      const first = play(TWIN, built, options)
      const second = play(TWIN, built, options)
      expect(second).toEqual(first)
      expect(first.stats.upgrades).toBeGreaterThan(0)
    }
  })
})

describe('what a game reports', () => {
  it('an upgrade raises a plant one tier, and the dew of each kind is booked to it', () => {
    const outcome = play(rich(FURROW), script('up', ['B4,4 L3,5 ^3,5 4,4>L']), { defs })
    expect(outcome.stats.upgrades).toBe(1)
    // Tray order: bramblet, then lancegrass. A grow is booked to the kind grown into.
    expect(FURROW.plants).toEqual(['bramblet', 'lancegrass'])
    const grow = LANCE[0]!.cost - WALL
    expect(outcome.dewByPlant).toEqual([WALL, LANCE[0]!.cost + LANCE[1]!.cost + grow])
    expect(outcome.dewByPlant.reduce((a, b) => a + b, 0)).toBe(outcome.dewSpent)
  })

  it('stars, the Dare, the counters and the work done come with every game', () => {
    const built = script('up', ['B4,4 L3,5', '4,4>L', 'L8,5', 'L2,1'])
    const outcome = play(FURROW, built, { defs })
    expect(outcome.stars.win).toBe(outcome.won)
    expect(outcome.dare).toBeNull()
    expect(outcome.stats.kills).toBe(outcome.kills)
    // One step a tick, one more per purchase made in calm; a forecast costs more.
    expect(outcome.stepped).toBeGreaterThanOrEqual(outcome.fightTicks + 5)
    expect(play(FURROW, built, { defs, bonuses: 'smart' }).stepped).toBeGreaterThan(outcome.stepped)
  })

  it('a capped level refuses an upgrade over its cap: checkBuild names it and play() throws', () => {
    const capped = { ...rich(FURROW), maxTier: 1 as const }
    const built = script('over', ['L1,2 ^1,2'])
    const build: Build = { kind: 'reasonable', routes: routesOf(FURROW, built), script: built }
    expect(checkBuild(capped, build, 'reasonable', defs).join()).toMatch(
      /cannot upgrade \(1, 2\) before wave 1: cap/,
    )
    expect(() => play(capped, built, { defs })).toThrow(/upgrade \(1, 2\) before wave 1: cap/)
  })

  it('hpScale plays a scaled copy of the level; the level and the definitions stay as they are', () => {
    expect(scaledLevel(FURROW, 1)).toBe(FURROW)
    const tough = scaledLevel(FURROW, 1.5)
    expect(tough.waves.map((w) => w.hpScale)).toEqual(FURROW.waves.map(() => 1.5))
    expect(FURROW.waves.every((w) => w.hpScale === undefined)).toBe(true)
    const twice = scaledLevel({ ...FURROW, waves: [{ ...FURROW.waves[0]!, hpScale: 2 }] }, 1.5)
    expect(twice.waves[0]!.hpScale).toBe(3)
    const built = script('b', ['B4,4 L3,5', '4,4>L', 'L8,5'])
    const plain = play(FURROW, built, { defs })
    const harder = play(FURROW, built, { defs, hpScale: 1.5 })
    expect(harder.hash).not.toBe(plain.hash)
    expect(play(FURROW, built, { defs })).toEqual(plain)
  })

  it('totalDew counts bounties and wave-clear bonuses by the definitions it is handed', () => {
    const level = { ...FURROW, waves: [FURROW.waves[0]!] }
    const group = level.waves[0]!.groups[0]!
    const { waveClearBase, waveClearPerWave } = defs.rules
    expect(totalDew(level, defs)).toBe(
      level.startDew + group.count * defs.insects[group.insect].bounty + waveClearBase + waveClearPerWave,
    )
  })
})

describe('the event sink', () => {
  it('a game played with onEvents gives the same outcome, and the sink hears calm shopping', () => {
    const built = script('sink', ['B4,4 L3,5', '4,4>L', 'L8,5'])
    for (const bonuses of ['none', 'smart'] as const) {
      const without = play(FURROW, built, { defs, bonuses })
      const { outcome, log } = logged(FURROW, built, { bonuses })
      expect(outcome).toEqual(without)
      const calm = log.filter((l) => l.event.type === 'placed' && !l.event.midWave)
      expect(calm.length).toBe(3)
      expect(log.filter((l) => l.event.type === 'grown').length).toBe(1)
    }
  })
})

describe('maxDrops', () => {
  const hopeless = script('none', [])
  /** An opening a calm late: it leaks enough for either policy to drop more than once. */
  const late = script('late', ['', 'B5,6 B5,7 B5,8 L4,1 L9,2', '', 'C7,3'])

  it('play() refuses it beside hand-timed drops', () => {
    expect(() => play(FURROW, hopeless, { defs, drops: [], maxDrops: { total: 1 } })).toThrow(/maxDrops/)
  })

  it('limits the drops of a policy, in all and by kind', () => {
    for (const bonuses of ['greedy', 'smart'] as const) {
      const free = play(TWIN, late, { defs, bonuses })
      expect(free.drops.length).toBeGreaterThan(1)
      expect(free.drops.some((d) => d.bonus === 'spray')).toBe(true)
      expect(play(TWIN, late, { defs, bonuses, maxDrops: { total: 1 } }).drops.length).toBe(1)
      expect(play(TWIN, late, { defs, bonuses, maxDrops: { total: 0 } }).bonusesUsed).toBe(0)
      const noSpray = play(TWIN, late, { defs, bonuses, maxDrops: { kinds: { spray: 0 } } })
      expect(noSpray.drops.every((d) => d.bonus !== 'spray')).toBe(true)
      const oneSpray = play(TWIN, late, { defs, bonuses, maxDrops: { kinds: { spray: 1 } } })
      expect(oneSpray.drops.filter((d) => d.bonus === 'spray').length).toBeLessThanOrEqual(1)
    }
  })
})

describe('checkBuild', () => {
  const opening = script('opening', ['B4,4 L3,5', '4,4>L'])
  const sound: Build = { kind: 'reasonable', routes: routesOf(FURROW, opening), script: opening }
  const timed = { drops: [{ wave: 1, t: 30, bonus: 'spray' as const, x: 3, y: 4 }] }

  it('refuses hand-timed drops on every entry but the samples played as found', () => {
    expect(checkBuild(FURROW, sound, 'reasonable', defs)).toEqual([])
    expect(checkBuild(FURROW, { ...sound, tactics: timed }, 'reasonable', defs).join()).toMatch(
      /hand-timed drops/,
    )
    expect(checkBuild(FURROW, { ...sound, tactics: timed }, undefined, defs).join()).toMatch(
      /hand-timed drops/,
    )
    for (const entry of [
      'wallsOnly',
      'frugal',
      'cheapSamples',
      'none',
      'tutorial',
      'oneKind.lancegrass',
    ] as const) {
      expect(checkBuild(FURROW, { ...sound, tactics: timed }, entry, defs).join()).toMatch(/hand-timed drops/)
    }
    const trail = routesOf(FURROW, script('none', []))
    for (const entry of AS_FOUND) {
      const kind = entry.startsWith('wall') ? 'wallsOnly' : 'noMaze'
      const sample: Build = { kind, routes: trail, script: script('sample', []), tactics: timed }
      expect(checkBuild(FURROW, sample, entry, defs)).toEqual([])
    }
  })

  it("refuses 'smart' on a dare entry, and drops on any build played with its own options", () => {
    const dare: Played = { ...sound, kind: 'dare', options: { bonuses: 'smart' } }
    expect(checkBuild(FURROW, dare, 'dare', defs).join()).toMatch(/smart policy/)
    expect(checkBuild(FURROW, { ...dare, options: { bonuses: 'greedy' } }, 'dare', defs)).toEqual([])
    const crisp: Played = { ...sound, kind: 'crisp', options: { bonuses: 'smart' } }
    expect(checkBuild(FURROW, crisp, 'crisp', defs)).toEqual([])
    expect(checkBuild(FURROW, { ...crisp, options: timed }, 'crisp', defs).join()).toMatch(/hand-timed drops/)
  })

  it('refuses a sale in a wave list, and more slots than the level has waves', () => {
    const selling = script('s', ['L1,2'], [{ onCall: '-1,2' }])
    expect(checkBuild(FURROW, { ...sound, script: selling }, 'reasonable', defs).join()).toMatch(
      /sells during wave 1/,
    )
    const long = script('l', [], FURROW.waves.map(() => ({})).concat([{}]))
    expect(checkBuild(FURROW, { ...sound, script: long }, 'reasonable', defs).join()).toMatch(
      /more wave lists/,
    )
  })

  it('a no-maze list may upgrade a plant it planted, and may not change a route or grow a wall', () => {
    const trail = routesOf(FURROW, script('none', []))
    const upgrading = script('up', ['L1,2 ^1,2 ^1,2'])
    expect(checkBuild(FURROW, { kind: 'noMaze', routes: trail, script: upgrading }, 'noMaze', defs)).toEqual(
      [],
    )
    const onTrail = script('bad', ['L4,4'])
    const bent = checkBuild(FURROW, { kind: 'noMaze', routes: trail, script: onTrail }, 'noMaze', defs).join(
      '\n',
    )
    expect(bent).toMatch(/on the default trail/)
    expect(bent).toMatch(/changes the route/)
    const growing = script('grow', ['B1,2 1,2>L'])
    expect(
      checkBuild(FURROW, { kind: 'noMaze', routes: trail, script: growing }, 'noMaze', defs).join(),
    ).toMatch(/not a planted attacker/)
    // Past the cap of the level, as anywhere.
    const capped = { ...FURROW, maxTier: 2 as const }
    expect(
      checkBuild(capped, { kind: 'noMaze', routes: trail, script: upgrading }, 'noMaze', defs).join(),
    ).toMatch(/cap/)
  })

  it('a oneKind entry holds walls and its own attacker only', () => {
    const lances = script('l', ['B4,4 L3,5 ^3,5'])
    const build: Build = { kind: 'oneKind', routes: routesOf(FURROW, lances), script: lances }
    expect(checkBuild(FURROW, build, 'oneKind.lancegrass', defs)).toEqual([])
    const twin = script('c', ['L2,4 C4,2'])
    const mixed: Build = { kind: 'oneKind', routes: routesOf(TWIN, twin), script: twin }
    expect(checkBuild(TWIN, mixed, 'oneKind.lancegrass', defs).join()).toMatch(
      /neither Lancegrass nor a wall/,
    )
    expect(checkBuild(TWIN, mixed, undefined, defs).join()).toMatch(/neither Lancegrass nor a wall/)
  })

  // levels.md: checkBuild "holds every Found to its row, and every sample to its kind". The table is
  // written out here, not read from builds.ts, so that a wrong row there fails a test.
  const ROWS: [BuildEntry, Build['kind']][] = [
    ['none', 'none'],
    ['wallsOnly', 'wallsOnly'],
    ['wallsFound', 'wallsOnly'],
    ['wallExploits', 'wallsOnly'],
    ['noMaze', 'noMaze'],
    ['noMazeFound', 'noMaze'],
    ['exploits', 'noMaze'],
    ['reasonable', 'reasonable'],
    ['alternative', 'alternative'],
    ['tutorial', 'tutorial'],
    ['frugal', 'frugal'],
    ['cheapSamples', 'frugal'],
    ['dare', 'dare'],
    ['crisp', 'crisp'],
    ['oneKind.lancegrass', 'oneKind'],
    ['oneKind.coilvine', 'oneKind'],
  ]

  it('holds a build to the kind of the entry it is registered under, in every family of entries', () => {
    const empty = script('empty', [])
    const trail = routesOf(FURROW, empty)
    for (const [entry, kind] of ROWS) {
      const right: Build = { kind, routes: trail, script: empty }
      expect(checkBuild(FURROW, right, entry, defs), entry).toEqual([])
      for (const [, other] of ROWS.filter(([, k]) => k !== kind)) {
        expect(
          checkBuild(FURROW, { ...right, kind: other }, entry, defs).join(),
          `${other} as ${entry}`,
        ).toMatch(new RegExp(`is a ${other} build, registered under ${entry}, which holds ${kind} builds`))
      }
    }
  })

  it('judges a mislabelled build by the rules of its entry, not by the kind it claims', () => {
    // A walls entry that holds an attacker.
    const lance = script('w', ['B4,4 L3,5'])
    const walls: Build = { kind: 'reasonable', routes: routesOf(FURROW, lance), script: lance }
    for (const entry of ['wallsOnly', 'wallsFound', 'wallExploits'] as const) {
      expect(checkBuild(FURROW, walls, entry, defs).join(), entry).toMatch(/not a wall: place lancegrass/)
    }
    // A no-maze entry that is a maze.
    for (const entry of ['noMaze', 'noMazeFound', 'exploits'] as const) {
      const problems = checkBuild(FURROW, walls, entry, defs).join('\n')
      expect(problems, entry).toMatch(/not a planted attacker: place bramblet/)
      expect(problems, entry).toMatch(/changes the route/)
    }
    // A oneKind entry with a second attacker kind, and one whose single attacker is not its own.
    const twin = script('c', ['L2,4 C4,2'])
    const mixed: Build = { kind: 'reasonable', routes: routesOf(TWIN, twin), script: twin }
    expect(checkBuild(TWIN, mixed, 'oneKind.lancegrass', defs).join()).toMatch(
      /neither Lancegrass nor a wall/,
    )
    const coils = script('c', ['C4,2'])
    const coil: Build = { kind: 'oneKind', routes: routesOf(TWIN, coils), script: coils }
    expect(checkBuild(TWIN, coil, 'oneKind.lancegrass', defs).join()).toMatch(/neither Lancegrass nor a wall/)
    expect(checkBuild(TWIN, coil, 'oneKind.coilvine', defs)).toEqual([])
    // Without an entry, a build is held to the kind it claims.
    expect(checkBuild(FURROW, walls, undefined, defs)).toEqual([])
  })
})

describe('the search with tiers', () => {
  it('a no-maze search on a level that allows tiers raises a plant it planted, and checkBuild accepts it', () => {
    // A seed whose climb keeps an upgrade: the fixtures and the Rng are frozen, so it always does.
    const options = { iterations: 120, seed: 2, noMaze: true, minBites: Infinity, slack: 3, defs }
    const found = search(TWIN, options)
    expect(found.script.calms[0]!.some((p) => p.type === 'upgrade')).toBe(true)
    expect(search(TWIN, options).outcome.hash).toBe(found.outcome.hash)
    const routes = routesOf(TWIN, script('none', []))
    const build: Build = { kind: 'noMaze', routes, script: found.script }
    expect(checkBuild(TWIN, build, 'noMaze', defs)).toEqual([])
    const replay: Outcome = play(TWIN, found.script, { defs, ...found.tactics })
    expect(replay.hash).toBe(found.outcome.hash)
  })

  it('an upgrade in the start list is kept and played', () => {
    const start = [purchase('L2,4'), purchase('^2,4')]
    const found = search(TWIN, { iterations: 0, noMaze: true, minBites: Infinity, defs, start })
    expect(found.script.calms[0]).toEqual(start)
    expect(found.outcome.stats.upgrades).toBe(1)
    expect(play(TWIN, found.script, { defs }).hash).toBe(found.outcome.hash)
  })

  it('a list whose upgrade names a cell no earlier item planted is not a candidate', () => {
    const start = [purchase('^2,4'), purchase('L2,4')]
    expect(() => search(TWIN, { iterations: 0, noMaze: true, minBites: Infinity, defs, start })).toThrow(
      /not legal/,
    )
  })
})

describe('any plant of the tray', () => {
  // Every kind on First Furrow, off its trail (row 4): a wall, the four MVP attackers and the four of
  // slice 1, Lancegrass raised a tier and Hitchburr raised to the top one (so its burrs hop from a host
  // that dies), and in the second calm the wall grown into a Duskbloom.
  const ALL = ['B1,2 B0,0 C1,5 L2,3 H1,3 G6,5 S3,7 A7,1 D6,3 ^2,3 ^1,3 ^1,3', '1,2>D ^3,7']
  // First Furrow's trail is shorter than a burr lasts, so no burr wears off there. These walls bend it
  // into a serpentine of 24 steps: a top-tier Hitchburr by the burrow burrs, the burr wears off on the
  // way, a second Hitchburr burrs again, and a Lancegrass kills, so burrs also hop. A Scatterpod by the
  // burrow keeps pods in flight while the smart policy forecasts, so a forecast that shares the real
  // world's shots changes this game (playsTheSameTwice's replay by hand notices).
  const SERPENTINE = [
    'B2,0 B2,1 B2,2 B2,3 B2,4 B2,5 B2,6 B2,7 B4,4 B4,8 B6,1 B6,2 B6,3 B6,4 B6,5 B6,6 B6,7 B6,8 ' +
      'H0,3 ^0,3 ^0,3 H5,2 L3,0 S0,8',
  ]

  /**
   * Plays `built` twice under each bonus policy and demands the same outcome and event log, then
   * replays each policy's drops as a hand-timed schedule: a game with no forecasts in it must be the
   * same game, so a forecast that leaks into the real world shows. Returns the first game of each.
   */
  function playsTheSameTwice(level: LevelDef, built: BuildScript) {
    const games = []
    for (const bonuses of ['none', 'greedy', 'smart'] as const) {
      const options: PlayOptions = { defs, bonuses }
      const first = logged(level, built, options)
      const second = logged(level, built, options)
      expect(second.outcome, bonuses).toEqual(first.outcome)
      expect(second.log, bonuses).toEqual(first.log)
      expect(play(level, built, options).hash, bonuses).toBe(first.outcome.hash)
      const replay = play(level, built, { defs, drops: first.outcome.drops })
      expect(replay.dropsMissed, bonuses).toBe(0)
      expect(replay.hash, `${bonuses}: its drops replayed by hand`).toBe(first.outcome.hash)
      games.push({ bonuses, ...first })
    }
    return games
  }

  const fired = (log: ReturnType<typeof logged>['log'], type: SimEvent['type']) =>
    log.some((l) => l.event.type === type)

  it('a script that plants all eight kinds plays the same game twice, under every policy', () => {
    const built = script('eight', ALL)
    expect(notation(built)).toEqual(ALL)
    expect(
      new Set(playOrder(built).flatMap(({ purchase: p }) => (p.type === 'place' ? [p.plant] : []))),
    ).toEqual(new Set(EIGHT))
    for (const { bonuses, outcome, log } of playsTheSameTwice(FURROW8, built)) {
      // Not an empty proof: pods and darts fly, burrs bite and hop, and every kind that deals damage
      // dealt some.
      const { stats } = outcome
      expect(stats.shotsFired, bonuses).toBeGreaterThan(0)
      expect(stats.damageBySource.burr, bonuses).toBeGreaterThan(0)
      expect(fired(log, 'burst'), bonuses).toBe(true)
      expect(fired(log, 'burrHopped'), bonuses).toBe(true)
      for (const kind of EIGHT.filter((k) => defs.plants[k].tiers[0]!.attack.kind !== 'none')) {
        if (defs.plants[kind].tiers[0]!.attack.kind === 'slow') continue
        expect(stats.damageByPlant[EIGHT.indexOf(kind)], `${kind}, ${bonuses}`).toBeGreaterThan(0)
      }
    }
  })

  it('a burr that wears off, hops and is stuck again plays the same game twice, under every policy', () => {
    const built = script('serpentine', SERPENTINE)
    expect(routesOf(FURROW8, built)).toEqual([24])
    const games = playsTheSameTwice(FURROW8, built)
    // The replay by hand proves nothing about forecasts unless the smart policy dropped something.
    expect(games.find((g) => g.bonuses === 'smart')!.outcome.drops).not.toEqual([])
    for (const { bonuses, outcome, log } of games) {
      expect(fired(log, 'burrDropped'), bonuses).toBe(true)
      expect(fired(log, 'burrHopped'), bonuses).toBe(true)
      // Burred again: some insect takes a new burr after its first one wore off.
      const wornOff = new Set<number>()
      let again = false
      for (const { event } of log) {
        if (event.type === 'burrDropped') wornOff.add(event.insect)
        else if (event.type === 'burred' && wornOff.has(event.insect)) again = true
      }
      expect(again, bonuses).toBe(true)
      expect(outcome.stats.damageBySource.burr, bonuses).toBeGreaterThan(0)
    }
  })

  it('checkBuild accepts each kind the tray offers and names the one it does not', () => {
    const built = script('eight', ALL)
    const routes = routesOf(FURROW8, built)
    expect(checkBuild(FURROW8, { kind: 'reasonable', routes, script: built }, 'reasonable', defs)).toEqual([])
    // First Furrow itself offers Bramblet and Lancegrass only.
    const dart = script('dart', ['A7,1'])
    expect(
      checkBuild(FURROW, { kind: 'reasonable', routes: routes, script: dart }, 'reasonable', defs).join(),
    ).toMatch(/cannot place arrowleaf at \(7, 1\) before wave 1: tray/)
    // A wall may not be grown into a wall: the notation reads it, the sim refuses it.
    const wallToWall = script('w', ['B1,2 1,2>B'])
    expect(
      checkBuild(FURROW8, { kind: 'reasonable', routes, script: wallToWall }, 'reasonable', defs).join(),
    ).toMatch(/cannot grow \(1, 2\) into bramblet before wave 1/)
  })

  it('a oneKind entry of a new kind holds walls and that kind only', () => {
    const burrs = script('h', ['B1,2 H1,3 H2,5 ^1,3'])
    const build: Build = { kind: 'oneKind', routes: routesOf(FURROW8, burrs), script: burrs }
    expect(checkBuild(FURROW8, build, 'oneKind.hitchburr', defs)).toEqual([])
    const mixed = script('ha', ['H1,3 A7,1'])
    const both: Build = { kind: 'oneKind', routes: routesOf(FURROW8, mixed), script: mixed }
    expect(checkBuild(FURROW8, both, 'oneKind.hitchburr', defs).join()).toMatch(
      /neither Hitchburr nor a wall/,
    )
    expect(checkBuild(FURROW8, both, 'oneKind.arrowleaf', defs).join()).toMatch(
      /neither Arrowleaf nor a wall/,
    )
  })

  it('a no-maze search on a tray of eight lists the new kinds; the result replays and passes checkBuild', () => {
    // A seed whose climb keeps a new kind: the fixtures and the Rng are frozen, so it always does.
    const options = { iterations: 80, seed: 1, noMaze: true, minBites: Infinity, slack: 3, defs }
    const found = search(FURROW8, options)
    const kinds = new Set(found.script.calms[0]!.flatMap((p) => (p.type === 'place' ? [p.plant] : [])))
    expect([...kinds].filter((k) => EIGHT.indexOf(k) >= 4)).not.toEqual([])
    expect(search(FURROW8, options).outcome.hash).toBe(found.outcome.hash)
    const routes = routesOf(FURROW8, script('none', []))
    const build: Build = { kind: 'noMaze', routes, script: found.script }
    expect(checkBuild(FURROW8, build, 'noMaze', defs)).toEqual([])
    expect(play(FURROW8, found.script, { defs, ...found.tactics }).hash).toBe(found.outcome.hash)
  })

  it('a search told to use a plant the tray does not offer refuses to start, naming it', () => {
    expect(() => search(FURROW, { iterations: 1, plants: ['bramblet', 'arrowleaf'], defs })).toThrow(
      /arrowleaf not in the tray of first-furrow/,
    )
  })
})

// --- the drops of slice 2: the Watering Can (mud), Compost Tea (haste) and the Bird Whistle (strike) -----

function effectOf<K extends BonusEffect['kind']>(bonus: BonusId, kind: K): Extract<BonusEffect, { kind: K }> {
  const effect = TEST_DEFS.bonuses[bonus].effect
  if (effect.kind !== kind) throw new Error(`${bonus} is no ${kind}`)
  return effect as Extract<BonusEffect, { kind: K }>
}
const MUD = effectOf('can', 'mud')
const HASTE = effectOf('tea', 'haste')
const STRIKE = effectOf('whistle', 'strike')
const LANCE_HIT = lineOf(LANCE[0]!.attack)

function lineOf(attack: PlantAttack): Extract<PlantAttack, { kind: 'line' }> {
  if (attack.kind !== 'line') throw new Error('Lancegrass strikes in a line')
  return attack
}

/** First Furrow with the MVP tray, these bonuses, three charges each, and these waves. */
function withBonuses(bonuses: BonusId[], waves: LevelDef['waves'], level: LevelDef = FURROW): LevelDef {
  return {
    ...rich(level),
    id: `${level.id}-${bonuses.join('-')}`,
    plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    bonuses: bonuses.map((id) => ({ id, charges: 3 })),
    allowRush: true,
    waves,
  }
}

const bug = (hp: number, bites: number, slow = 1, slowable = true): Threat => ({ hp, bites, slow, slowable })

describe('the drop notation', () => {
  it('every bonus has its letter (W can, T tea, B whistle), and a schedule round-trips', () => {
    const letters: Record<BonusId, string> = { spray: 'S', fire: 'F', can: 'W', tea: 'T', whistle: 'B' }
    expect(Object.keys(letters).sort()).toEqual(Object.keys(TEST_DEFS.bonuses).sort())
    for (const [bonus, code] of Object.entries(letters)) {
      expect(drops(`${code}2@430:12,3`)).toEqual([{ wave: 1, t: 430, bonus, x: 12, y: 3 }])
    }
    const schedule = 'S1@30:3,4 F2@430:12,2 W3@5:0,3 T3@200:2,3 B4@61:4,4'
    expect(dropNotation(drops(schedule))).toBe(schedule)
    expect(() => drops('X1@30:3,4')).toThrow(/bad drop/)
  })
})

describe("the greedy policy's values of the new drops", () => {
  it('mud: every slowable insect in the square by hp and bites, as much as it slows it more', () => {
    const fresh = bug(120, 3)
    expect(mudValue(MUD, [fresh])).toBeCloseTo(3 * 120 * (1 - MUD.factor), 9)
    // Two in the square count twice; mud takes no hp, so there is no cap on it.
    expect(mudValue(MUD, [fresh, bug(1500, 3)])).toBeCloseTo(3 * 1620 * (1 - MUD.factor), 9)
    // Slowed by sap already: only what the mud adds on top counts.
    const sapped = (MUD.factor + 1) / 2
    expect(mudValue(MUD, [bug(120, 3, sapped)])).toBeCloseTo(3 * 120 * (1 - MUD.factor / sapped), 9)
    // Slowed as hard or harder, or never slowed: nothing.
    expect(mudValue(MUD, [bug(120, 3, MUD.factor), bug(120, 3, MUD.factor / 2), bug(120, 3, 1, false)])).toBe(
      0,
    )
    expect(mudValue(MUD, [])).toBe(0)
  })

  it('haste: the attacks it adds while it lasts, one more for a cure, the most bites in reach', () => {
    const once = (attack: PlantAttack, n: number, bites: number) => {
      const { hit, cap } = hitAndCap(attack, n)
      return hit * Math.min(n, cap) * bites
    }
    const extra = ((HASTE.rate - 1) * HASTE.duration) / LANCE_HIT.interval
    const four = [bug(27, 1), bug(120, 3), bug(27, 1), bug(27, 1)]
    const plain: Helped = { attack: LANCE_HIT, hasted: false, cured: false, inCoverage: four }
    expect(hasteValue(HASTE, [plain])).toBeCloseTo(extra * once(LANCE_HIT, 4, 3), 9)
    // Its cap holds the count; the biggest bite in reach weighs every hit.
    expect(once(LANCE_HIT, 4, 3)).toBe(LANCE_HIT.damage * Math.min(4, LANCE_HIT.maxTargets) * 3)
    // Two hastes do not stack: a hasted plant gains only its cure.
    expect(hasteValue(HASTE, [{ ...plain, hasted: true }])).toBe(0)
    expect(hasteValue(HASTE, [{ ...plain, hasted: true, cured: true }])).toBeCloseTo(once(LANCE_HIT, 4, 3), 9)
    expect(hasteValue(HASTE, [{ ...plain, cured: true }])).toBeCloseTo((extra + 1) * once(LANCE_HIT, 4, 3), 9)
    // Nobody in reach, or a plant that has no hit (a slow aura, cured or not): nothing.
    expect(hasteValue(HASTE, [{ ...plain, inCoverage: [] }])).toBe(0)
    const sap = TEST_DEFS.plants.gumweed.tiers[0]!.attack
    expect(hasteValue(HASTE, [{ attack: sap, hasted: false, cured: true, inCoverage: four }])).toBe(0)
    // The plants add up.
    expect(hasteValue(HASTE, [plain, plain])).toBeCloseTo(2 * hasteValue(HASTE, [plain]), 9)
  })

  it('hitAndCap: what one attack takes off one insect and how many it reaches, by attack kind', () => {
    for (const kind of Object.keys(TEST_DEFS.plants) as PlantId[]) {
      for (const tier of TEST_DEFS.plants[kind].tiers) {
        const attack = tier.attack
        const got = hitAndCap(attack, 5)
        if (attack.kind === 'line')
          expect(got).toEqual({ hit: attack.damage, cap: attack.maxTargets, interval: attack.interval })
        else if (attack.kind === 'ring')
          expect(got).toEqual({ hit: attack.damage, cap: attack.targets, interval: attack.interval })
        else if (attack.kind === 'shot') {
          const cap = (attack.splash ?? 0) > 0 ? (attack.maxTargets ?? 5) : 1
          expect(got).toEqual({ hit: attack.damage, cap, interval: attack.interval })
        } else if (attack.kind === 'burr') {
          const hit = attack.perCell * (attack.cells ?? 30)
          expect(got).toEqual({ hit, cap: attack.targets, interval: attack.interval })
        } else expect(got).toEqual({ hit: 0, cap: 0, interval: 0 })
      }
    }
  })

  it('strike: the bites of the insect it takes times the hp it can take off, armour or not', () => {
    expect(strikeValue(STRIKE, bug(STRIKE.damage * 4, 10))).toBe(10 * STRIKE.damage)
    expect(strikeValue(STRIKE, bug(STRIKE.damage / 2, 3))).toBe((3 * STRIKE.damage) / 2)
  })

  /** Plays `level` with the greedy policy and returns the drops it made. */
  const greedyDrops = (level: LevelDef, build = script('none', [])) =>
    play(level, build, { defs, bonuses: 'greedy' }).drops

  it('greedy drops a Bird Whistle on a Shield Bug and never on a lone ant (one floor for every kind)', () => {
    const shield = TEST_DEFS.insects.shield
    const ant = TEST_DEFS.insects.ant
    // The fixture numbers put the two on either side of the floor.
    expect(strikeValue(STRIKE, bug(shield.hp, shield.bites))).toBeGreaterThan(GREEDY_MIN_THREAT - 1)
    expect(strikeValue(STRIKE, bug(ant.hp, ant.bites))).toBeLessThan(GREEDY_MIN_THREAT - 1)
    const struck = greedyDrops(withBonuses(['whistle'], [wave('1S')]))
    expect(struck.map((d) => d.bonus)).toEqual(['whistle'])
    expect(greedyDrops(withBonuses(['whistle'], [wave('1A'), wave('1A')]))).toEqual([])
  })

  it('greedy drops a Watering Can on Shield Bugs and never on an unslowable Rhinoceros Beetle', () => {
    const rhino = TEST_DEFS.insects.rhino
    expect(rhino.abilities.some((a) => a.kind === 'unslowable')).toBe(true)
    expect(greedyDrops(withBonuses(['can'], [wave('3S@0.4')])).map((d) => d.bonus)).toContain('can')
    // Worth far more than the floor by hp and bites, and worth nothing to mud.
    expect(rhino.bites * rhino.hp).toBeGreaterThan(GREEDY_MIN_THREAT * 10)
    expect(greedyDrops(withBonuses(['can'], [wave('1H')]))).toEqual([])
  })

  it('greedy pours Compost Tea on the plant whose reach holds the bugs, and never on bare ground', () => {
    const lance = script('lance', ['L2,3'])
    const poured = greedyDrops(withBonuses(['tea'], [wave('2S@1')]), lance)
    expect(poured.length).toBeGreaterThan(0)
    for (const drop of poured) expect([drop.bonus, drop.x, drop.y]).toEqual(['tea', 2, 3])
    expect(greedyDrops(withBonuses(['tea'], [wave('2S@1')]))).toEqual([])
  })

  it('greedy pours no second Compost Tea on a plant still hasted: two hastes do not stack', () => {
    const world = createWorld(withBonuses(['tea'], [wave('8S@0.4')]), 1, defs)
    step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(world, [{ type: 'call' }])
    const lance = world.plants[0]!
    const reach = coverageOf(world, lance)
    const inReach = () => world.insects.filter((i) => reach.includes(i.cell))
    while (inReach().length === 0) step(world, [])
    const pour = greedyBonus(world)
    expect(pour).toEqual({ type: 'bonus', bonus: 'tea', x: 2, y: 3 })
    step(world, [pour!])
    while (world.bonusCooldown > 0) step(world, [])
    world.events.length = 0
    // The cooldown is over, the haste is not, and the bugs in reach would be worth a pour to a fresh plant.
    expect(lance.haste).toBeGreaterThan(0)
    const fresh: Helped = {
      attack: LANCE_HIT,
      hasted: false,
      cured: false,
      inCoverage: inReach().map((i) => bug(i.hp, TEST_DEFS.insects[i.kind].bites)),
    }
    expect(hasteValue(HASTE, [fresh])).toBeGreaterThan(GREEDY_MIN_THREAT - 1)
    expect(greedyBonus(world)).toBeNull()
  })

  it('greedy makes the one best drop among all kinds on offer; a kind withheld is not tried', () => {
    // A Rhinoceros Beetle in reach of a Lancegrass: a strike on it is worth more than the haste, mud nothing.
    const level = withBonuses(['can', 'tea', 'whistle'], [wave('1H')])
    const world = createWorld(level, 1, defs)
    step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(world, [{ type: 'call' }])
    const lance = world.plants[0]!
    const reach = coverageOf(world, lance)
    while (!world.insects.some((i) => reach.includes(i.cell)) || lance.rooting > 0) step(world, [])
    world.events.length = 0
    const rhino = world.insects[0]!
    const strike = greedyBonus(world)
    expect(strike).toMatchObject({ type: 'bonus', bonus: 'whistle' })
    if (strike?.type !== 'bonus') throw new Error('no drop')
    expect(checkBonus(world, 'whistle', strike.x, strike.y).insect).toBe(rhino.id)
    expect(greedyBonus(world, (bonus) => bonus !== 'whistle')).toEqual({
      type: 'bonus',
      bonus: 'tea',
      x: 2,
      y: 3,
    })
    expect(greedyBonus(world, (bonus) => bonus === 'can')).toBeNull()
  })

  it('greedy pours Compost Tea to cure a plant a Leafcutter wilted, where the haste alone is not worth it', () => {
    const cutter = TEST_DEFS.insects.leafcutter
    const stink = TEST_DEFS.insects.stink
    const lone: Helped = {
      attack: LANCE_HIT,
      hasted: false,
      cured: false,
      inCoverage: [bug(cutter.hp, cutter.bites)],
    }
    // The fixture numbers put a Lancegrass with one bug of two bites in reach below the floor, and cured
    // above it: only the cure makes the pour worth it.
    expect(stink.bites).toBe(cutter.bites)
    expect(hasteValue(HASTE, [lone])).toBeLessThan(GREEDY_MIN_THREAT - 1)
    expect(hasteValue(HASTE, [{ ...lone, cured: true }])).toBeGreaterThan(GREEDY_MIN_THREAT - 1)
    const lanceOnly = script('lance', ['L2,3'])

    // A Stink Bug of as many bites, which does not snip, in reach of the Lancegrass: no pour.
    const control = withBonuses(['tea'], [wave('1K')])
    const unwilted = createWorld(control, 1, defs)
    step(unwilted, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(unwilted, [{ type: 'call' }])
    const fresh = unwilted.plants[0]!
    const freshReach = coverageOf(unwilted, fresh)
    let looks = 0
    for (let t = 0; unwilted.phase === 'wave'; t++) {
      if (t > 3000) throw new Error('the Stink Bug wave never ended')
      if (unwilted.insects.some((i) => freshReach.includes(i.cell)) && fresh.wilt === 0) {
        looks += 1
        expect(greedyBonus(unwilted)).toBeNull()
      }
      unwilted.events.length = 0
      step(unwilted, [])
    }
    expect(looks).toBeGreaterThan(0)
    expect(play(control, lanceOnly, { defs, bonuses: 'greedy' }).drops).toEqual([])

    const level = withBonuses(['tea'], [wave('1L')])
    const world = createWorld(level, 1, defs)
    step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(world, [{ type: 'call' }])
    const lance = world.plants[0]!
    for (let t = 0; lance.wilt === 0; t++) {
      if (t > 3000) throw new Error('the Leafcutter never snipped the Lancegrass')
      world.events.length = 0
      step(world, [])
    }
    expect(world.events).toContainEqual(
      expect.objectContaining({ type: 'wilted', plant: lance.id, cause: 'snip' }),
    )
    const reach = coverageOf(world, lance)
    expect(world.insects.filter((i) => reach.includes(i.cell)).map((i) => i.kind)).toEqual(['leafcutter'])
    expect(checkBonus(world, 'tea', 2, 3).cured).toEqual([lance.id])
    expect(greedyBonus(world)).toEqual({ type: 'bonus', bonus: 'tea', x: 2, y: 3 })
    const poured = play(level, lanceOnly, { defs, bonuses: 'greedy' }).drops
    expect(poured.map((d) => [d.bonus, d.x, d.y])).toEqual([['tea', 2, 3]])
  })
})

describe("the greedy policy's exclusions and tie order for the new drops", () => {
  /** A world of `level` in its first wave, stepped until `ready` holds; its events cleared. */
  function fightUntil(level: LevelDef, ready: (world: World) => boolean, lance = false): World {
    const world = createWorld(level, 1, defs)
    if (lance) step(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 3 }])
    step(world, [{ type: 'call' }])
    for (let t = 0; !ready(world); t++) {
      if (t > 3000) throw new Error('the fight never came to the look the test needs')
      step(world, [])
    }
    world.events.length = 0
    return world
  }
  /** The cell a greedy drop names. */
  const cellOf = (world: World, drop: ReturnType<typeof greedyBonus>): number => {
    if (drop?.type !== 'bonus') throw new Error('no drop')
    return drop.y * world.cols + drop.x
  }
  /** A lone Shield Bug two cells or more into the trail, so that several squares hold its cell. */
  const shieldIn = (world: World) => world.insects.length === 1 && world.insects[0]!.cell % world.cols >= 2

  it('a cloud or a fire already on every insect excludes nobody from mud, haste and strike', () => {
    const level = withBonuses(['spray', 'fire', 'can', 'tea', 'whistle'], [wave('1S')])
    const world = fightUntil(
      level,
      (w) =>
        w.insects.some((i) => coverageOf(w, w.plants[0]!).includes(i.cell)) && w.plants[0]!.rooting === 0,
      true,
    )
    const cloudOrFire: DropAllowance = (bonus) => bonus === 'spray' || bonus === 'fire'
    expect(greedyBonus(world, cloudOrFire)).not.toBeNull()
    // As if a cloud and a fire held every insect (the zones set the flags each tick; greedy only reads them).
    for (const insect of world.insects) {
      insect.inSpray = true
      insect.inFire = true
    }
    expect(greedyBonus(world, cloudOrFire)).toBeNull()
    for (const bonus of ['can', 'tea', 'whistle'] as const) {
      expect(greedyBonus(world, (b) => b === bonus)).toMatchObject({ type: 'bonus', bonus })
    }
  })

  it('strike: of two Shield Bugs worth the same, the one on the lower cell index is taken', () => {
    const shieldHp = TEST_DEFS.insects.shield.hp
    const world = fightUntil(withBonuses(['whistle'], [wave('2S@0.5')]), (w) => {
      const [a, b] = w.insects
      return w.insects.length === 2 && a!.cell !== b!.cell && a!.hp === shieldHp && b!.hp === shieldHp
    })
    const cells = world.insects.map((i) => i.cell).sort((a, b) => a - b)
    const named = cells.map((c) => checkBonus(world, 'whistle', c % world.cols, Math.floor(c / world.cols)))
    expect(new Set(named.map((check) => check.insect)).size).toBe(2)
    expect(cellOf(world, greedyBonus(world))).toBe(cells[0])
  })

  it('mud: of the squares that hold one Shield Bug, all worth the same, the lowest cell index is taken', () => {
    const world = fightUntil(withBonuses(['can'], [wave('1S')]), shieldIn)
    const shield = world.insects[0]!
    const holding: number[] = []
    for (let c = 0; c < world.cols * world.rows; c++) {
      const check = checkBonus(world, 'can', c % world.cols, Math.floor(c / world.cols))
      if (check.ok && check.cells.includes(shield.cell)) holding.push(c)
    }
    expect(holding.length).toBeGreaterThan(1)
    expect(cellOf(world, greedyBonus(world))).toBe(holding[0])
  })

  it('haste: of two Lancegrass side by side, each pour helping both, the lower cell index is taken', () => {
    const world = fightUntil(
      withBonuses(['tea'], [wave('1S')]),
      (w) => w.insects.some((i) => coverageOf(w, w.plants[0]!).includes(i.cell)),
      true,
    )
    step(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 3 }])
    world.events.length = 0
    const [left, right] = world.plants
    const both = new Set([left!.id, right!.id])
    expect(new Set(checkBonus(world, 'tea', 2, 3).plants)).toEqual(both)
    expect(new Set(checkBonus(world, 'tea', 3, 3).plants)).toEqual(both)
    expect(cellOf(world, greedyBonus(world))).toBe(left!.cell)
  })

  it('across kinds: a fire and a strike worth the same on one Shield Bug go by the order of the bonuses', () => {
    const shield = TEST_DEFS.insects.shield
    const fire = effectOf('fire', 'burn')
    // Both take all of a fresh Shield Bug's hp, so both are worth its hp times its bites.
    expect(fire.dps * fire.duration + fire.ablazeDps * fire.ablazeDuration).toBeGreaterThanOrEqual(shield.hp)
    expect(strikeValue(STRIKE, bug(shield.hp, shield.bites))).toBe(shield.hp * shield.bites)
    expect(shield.hp * shield.bites).toBeGreaterThan(GREEDY_MIN_THREAT - 1)
    for (const order of [
      ['fire', 'whistle'],
      ['whistle', 'fire'],
    ] as const) {
      const world = fightUntil(withBonuses([...order], [wave('1S')]), shieldIn)
      expect(world.insects[0]!.hp).toBe(shield.hp)
      expect(greedyBonus(world)).toMatchObject({ type: 'bonus', bonus: order[0] })
    }
  })
})

describe('a bot run with the new bonuses', () => {
  /** A bed with three attackers, Shield Bugs and four of the new insects, and the bonuses named. */
  const fight = (bonuses: BonusId[]) =>
    withBonuses(bonuses, [
      wave('4S@1.5', '6A@0.8+2'),
      wave('1H', '3S@2+3', '1N+2'),
      wave('2L@3', '2K@3+2', '4S@1.5+4'),
    ])
  const build = script('three', ['L2,3 L6,5 C3,5'])
  const ALL: BonusId[] = ['spray', 'fire', 'can', 'tea', 'whistle']
  const NEW: BonusId[] = ['can', 'tea', 'whistle']

  it.each(['none', 'greedy', 'smart'] as const)('plays the same twice under %s', (bonuses) => {
    for (const level of [fight(ALL), fight(NEW)]) {
      const a = play(level, build, { defs, bonuses })
      const b = play(level, build, { defs, bonuses })
      expect(b.hash).toBe(a.hash)
      expect(b.drops).toEqual(a.drops)
      expect([b.won, b.bitesLeft, b.kills, b.ticks]).toEqual([a.won, a.bitesLeft, a.kills, a.ticks])
      if (bonuses === 'none') expect(a.drops).toEqual([])
    }
  })

  it('greedy drops every new kind beside spray and fire, smart every new kind alone', () => {
    const kinds = (o: Outcome) => new Set(o.drops.map((d) => d.bonus))
    const greedy = kinds(play(fight(ALL), build, { defs, bonuses: 'greedy' }))
    for (const bonus of NEW) expect(greedy.has(bonus)).toBe(true)
    const smart = kinds(play(fight(NEW), build, { defs, bonuses: 'smart' }))
    for (const bonus of NEW) expect(smart.has(bonus)).toBe(true)
  })
})

describe("the smart policy's candidates for the new drops", () => {
  const FIVE: BonusId[] = ['spray', 'fire', 'can', 'tea', 'whistle']
  /**
   * A Shield Bug walking the trail of First Furrow (row 4) with ants behind it, three Lancegrass that reach
   * the trail and a Coilvine on (1, 2), whose ring does not, nearer the bug than the third Lancegrass.
   */
  function field(waves = [wave('1S', '3A@0.4+0.5')]): World {
    const world = createWorld(withBonuses(FIVE, waves), 1, defs)
    for (const [plant, x, y] of [
      ['lancegrass', 1, 3],
      ['lancegrass', 2, 5],
      ['lancegrass', 3, 3],
      ['coilvine', 1, 2],
    ] as const)
      step(world, [{ type: 'place', plant, x, y }])
    step(world, [{ type: 'call' }])
    // Until the lead stands in (1, 4) and an ant walks a cell behind it.
    const lead = () => world.insects[0]!
    while (lead().cell !== 4 * FURROW.cols + 1 || !world.insects.some((i) => i.cell !== lead().cell))
      step(world, [])
    world.events.length = 0
    return world
  }

  it("strike: the lead's own cell, and the cell of the leaker with the most hp when that is another", () => {
    const world = field()
    const shield = world.insects.find((i) => i.kind === 'shield')!
    const ant = world.insects.find((i) => i.kind === 'ant' && i.cell !== shield.cell)!
    expect(dropCandidates(world, 'whistle', ant, world.insects)).toEqual([ant.cell, shield.cell])
    expect(dropCandidates(world, 'whistle', shield, world.insects)).toEqual([shield.cell])
    expect(dropCandidates(world, 'whistle', ant, [ant])).toEqual([ant.cell])
  })

  it('mud: one and three cells ahead, and the square holding the most leakers; none for an unslowable lead', () => {
    const world = field()
    const lead = world.insects[0]!
    const ahead = tracePath(world.flow, world.cols, world.rows, lead.to, lead.heading)
    const cells = dropCandidates(world, 'can', lead, world.insects)
    expect(cells.slice(0, 2)).toEqual([ahead[1], ahead[3]])
    const held = (cell: number) => {
      const check = checkBonus(world, 'can', cell % world.cols, Math.floor(cell / world.cols))
      return check.ok ? world.insects.filter((i) => check.cells.includes(i.cell)).length : 0
    }
    let most = 0
    for (let c = 0; c < world.cols * world.rows; c++) most = Math.max(most, held(c))
    expect(most).toBeGreaterThan(0)
    expect(cells.some((cell) => held(cell) === most)).toBe(true)

    const charge = createWorld(withBonuses(FIVE, [wave('1H')]), 1, defs)
    step(charge, [{ type: 'call' }])
    step(charge, [])
    expect(dropCandidates(charge, 'can', charge.insects[0]!, charge.insects)).toEqual([])
  })

  it('haste: the plants reaching its next cells, at most four, nearest first, never one out of reach', () => {
    const world = field()
    const lead = world.insects[0]!
    const way = walkerWay(world, lead).slice(0, 5)
    const d2 = (x: number, y: number) => (x + 0.5 - lead.x) ** 2 + (y + 0.5 - lead.y) ** 2
    const coil = world.plants.find((p) => p.kind === 'coilvine')!
    const far = world.plants.find((p) => p.x === 3 && p.y === 3)!
    // The setting proves something: the Coilvine is nearer than a plant that is chosen, and reaches nothing.
    expect(d2(coil.x, coil.y)).toBeLessThan(d2(far.x, far.y))
    expect(coverageOf(world, coil).some((c) => way.includes(c))).toBe(false)
    const lances = world.plants.filter((p) => p.kind === 'lancegrass')
    const nearest = lances.slice().sort((a, b) => d2(a.x, a.y) - d2(b.x, b.y) || a.id - b.id)
    expect(dropCandidates(world, 'tea', lead, world.insects)).toEqual(nearest.map((p) => p.cell))

    // Two more that reach: four are tried, the nearest.
    const more = field()
    for (const [x, y] of [
      [2, 3],
      [1, 5],
    ])
      expect(checkPlace(more, 'lancegrass', x!, y!).reason).toBeNull()
    for (const [x, y] of [
      [2, 3],
      [1, 5],
    ])
      step(more, [{ type: 'place', plant: 'lancegrass', x: x!, y: y! }])
    const picked = dropCandidates(more, 'tea', more.insects[0]!, more.insects)
    expect(picked.length).toBe(4)
    expect(picked).not.toContain(coil.cell)
    expect(picked).not.toContain(far.cell)
  })
})

describe('a hand-timed drop beside a purchase on the same tick (rule 5)', () => {
  /**
   * A corner whose mud square holds one walkable cell: a Watering Can dropped there makes mud of it, and
   * a Bramblet planted there the same tick leaves the drop no cell, which the sim refuses ('target').
   */
  const POCKET: LevelDef = {
    ...rich(FURROW, 200),
    id: 'mud-pocket',
    cols: 6,
    rows: 4,
    terrain: ['.#....', '##....', '......', '......'],
    entrances: [{ x: 0, y: 3 }],
    apple: { x: 5, y: 3 },
    plants: ['bramblet'],
    bonuses: [{ id: 'can', charges: 1 }],
    allowRush: false,
    waves: [wave('1A')],
  }
  const planted = script('pocket', [''], [{ onCall: 'B0,0' }])
  const can = { wave: 0, t: 1, bonus: 'can' as const, x: 0, y: 0 }

  it('the drop is good on the world before the step, and the purchase alone is taken', () => {
    const world = createWorld(POCKET, 1, defs)
    step(world, [{ type: 'call' }])
    expect(checkBonus(world, 'can', 0, 0)).toMatchObject({ ok: true, cells: [0] })
    expect(checkPlace(world, 'bramblet', 0, 0).reason).toBeNull()
    step(world, [{ type: 'place', plant: 'bramblet', x: 0, y: 0 }])
    expect(checkBonus(world, 'can', 0, 0)).toMatchObject({ ok: false, reason: 'target', cells: [] })
  })

  it('without the purchase the drop is made; a tick later it is missed, not sent', () => {
    const alone = play(POCKET, script('none', []), { defs, drops: [can] })
    expect([alone.drops.length, alone.dropsMissed]).toEqual([1, 0])
    const after = play(POCKET, planted, { defs, drops: [{ ...can, t: 2 }] })
    expect([after.drops.length, after.dropsMissed]).toEqual([0, 1])
  })

  it("a drop the same tick's purchase makes the sim refuse throws", () => {
    expect(() => play(POCKET, planted, { defs, drops: [can] })).toThrow(/bonus rejected at tick \d+: target/)
  })
})
