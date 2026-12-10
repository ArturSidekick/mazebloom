/**
 * The harness itself (play.ts, builds.ts, search.ts): how a script is played, its transforms, which
 * refusal waits and which throws, the event sink, maxDrops, upgrades. Mechanic tests: they run on the
 * frozen fixtures (TEST_LEVELS on TEST_DEFS, handed in through PlayOptions.defs), never on the shipping
 * numbers, and derive every price from TEST_DEFS. The gates and the shipping builds are gates.test.ts's.
 */
import { describe, expect, it } from 'vitest'
import { createWorld, step } from '../sim/index.ts'
import { TEST_DEFS, TEST_LEVELS } from '../sim/fixtures.ts'
import type { LevelDef, SimEvent, World } from '../sim/types.ts'
import {
  AS_FOUND,
  checkBuild,
  lateOf,
  lazyOf,
  notation,
  playOrder,
  purchase,
  script,
  waveNotation,
  withoutSales,
  type Build,
  type BuildEntry,
  type Played,
} from './builds.ts'
import {
  inCalm,
  midWave,
  play,
  scaledLevel,
  totalDew,
  type BuildScript,
  type Outcome,
  type PlayOptions,
} from './play.ts'
import { search } from './search.ts'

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
