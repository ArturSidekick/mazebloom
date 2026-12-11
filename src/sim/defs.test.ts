/**
 * The defs contract: a world plays by the definitions it was created with (world.defs), not by any
 * module-level numbers. Every number below differs from TEST_DEFS, so a sim file that read a constant
 * instead of world.defs would fail here.
 */
import { describe, expect, it } from 'vitest'
import { secondsToTicks } from './constants.ts'
import { TEST_DEFS, wave } from './fixtures.ts'
import {
  checkCall,
  checkPlace,
  checkSell,
  cloneWorld,
  hashWorld,
  isLimping,
  step,
  validateDefs,
} from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type {
  BonusEffect,
  Command,
  GameDefs,
  InsectAbility,
  LevelDef,
  PlantAttack,
  PlantTier,
  RulesDef,
} from './types.ts'

const RULES: RulesDef = {
  sellRefund: 0.5,
  waveClearBase: 7,
  waveClearPerWave: 3,
  rushBonus: 25,
  rootingSeconds: 3,
  midWaveDetourCap: 2,
  jarFull: 90,
  jarPerWave: 30,
  bonusCooldownSeconds: 1,
  limpShare: 0.25,
  burrHopRadius: 2.5,
}
const ANT = { ...TEST_DEFS.insects.ant, hp: 77, bites: 2 }
const BRAMBLET = {
  ...TEST_DEFS.plants.bramblet,
  tiers: [{ ...TEST_DEFS.plants.bramblet.tiers[0]!, cost: 14 }],
}
const OTHER: GameDefs = {
  ...TEST_DEFS,
  plants: { ...TEST_DEFS.plants, bramblet: BRAMBLET },
  insects: { ...TEST_DEFS.insects, ant: ANT },
  rules: RULES,
}

/** One row of trail from the burrow on the left to the apple on the right, with two open rows below. */
const strip = (...waves: string[][]): LevelDef =>
  drawLevel(['E.......A', '.........', '.........'], { waves: waves.map((groups) => wave(...groups)) })

const CALL: Command = { type: 'call' }

describe('a world plays by its own defs', () => {
  it('keeps the defs it was given, and a clone shares them', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    expect(world.defs).toBe(OTHER)
    expect(cloneWorld(world).defs).toBe(OTHER)
  })

  it('spawns insects with their hp and takes their bites', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    expect(world.insects[0]).toMatchObject({ hp: 77, maxHp: 77 })
    runUntil(world, (w) => w.insects.length === 0)
    expect(world.bites).toBe(20 - 2)
  })

  it('pays the clear bonus and fills the jar by its rules', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    const events = run(world, 1, [CALL])
    runUntil(world, (w, e) => {
      events.push(...e)
      return w.phase === 'calm'
    })
    expect(only(events, 'waveCleared')).toEqual([{ type: 'waveCleared', wave: 0, bonus: 7 + 3, jar: 30 }])
  })

  it('pours a jar at its own size', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    world.charges.spray = 0
    world.jar = 60
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'calm')
    // 60 + 30 reaches the jar of 90 (never 100), so it pours at once.
    expect(world).toMatchObject({ jar: 0, charges: { spray: 1 } })
  })

  it('charges the plant costs and refunds a sale at its sell share', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    step(world, [{ type: 'place', plant: 'bramblet', x: 4, y: 2 }])
    expect(world.dew).toBe(1000 - 14)
    step(world, [CALL])
    runUntil(world, (w) => w.phase === 'calm')
    expect(checkSell(world, 4, 2).refund).toBe(Math.floor(14 * 0.5))
  })

  it('pays its rush bonus', () => {
    const world = createWorld(strip(['1A'], ['1A']), 1, OTHER)
    step(world, [CALL])
    expect(world.spawningDone).toBe(true)
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: 25 })
  })

  it('roots a mid-wave plant for its rooting time', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    step(world, [{ type: 'place', plant: 'lancegrass', x: 4, y: 2 }])
    expect(world.plants[0]).toMatchObject({ rootingTotal: secondsToTicks(3) })
  })

  it('starts the bonus cooldown at its own length', () => {
    const world = createWorld(strip(['1A']), 1, OTHER)
    step(world, [CALL])
    step(world, [{ type: 'bonus', bonus: 'spray', x: 4, y: 2 }])
    // Set on the drop, then one battle tick has already run it down (step e).
    expect(world.bonusCooldown).toBe(secondsToTicks(1) - 1)
  })

  it('allows a mid-wave detour up to its cap, and no further', () => {
    // A bramblet on the trail at (6, 0) sends the walker down a row and back up: 2 steps longer.
    const onTrail = (defs: GameDefs) => {
      const world = createWorld(strip(['1A']), 1, defs)
      step(world, [CALL])
      return checkPlace(world, 'bramblet', 6, 0).reason
    }
    expect(onTrail(OTHER)).toBe(null)
    expect(onTrail(TEST_DEFS)).toBe('reroutes')
  })

  it('judges limping at its own share', () => {
    const limps = (defs: GameDefs) => {
      const world = createWorld(strip(['1A']), 1, defs)
      step(world, [CALL])
      const ant = world.insects[0]!
      // 30 % of its maximum: under the fixture's half, above this quarter.
      ant.hp = ant.maxHp * 0.3
      return isLimping(world, ant)
    }
    expect(limps(OTHER)).toBe(false)
    expect(limps(TEST_DEFS)).toBe(true)
  })

  it('lets a burr hop as far as its own radius', () => {
    // Two ants two cells apart, the first dying of its burr: 2 is beyond 1.5 and within 2.5.
    const hops = (defs: GameDefs) => {
      const world = createWorld(strip(['2A@0']), 1, defs)
      step(world, [CALL])
      world.insects.forEach((insect, i) => {
        const cell = 2 * world.cols + 2 + 2 * i
        Object.assign(insect, { from: cell, to: cell, cell, progress: 0, x: 2.5 + 2 * i, y: 2.5 })
      })
      Object.assign(world.insects[0]!, {
        hp: 0.001,
        burr: 1,
        burrHops: 1,
        burrLeft: -1,
        burrKind: 'hitchburr',
      })
      world.events.length = 0
      step(world)
      return only(world.events, 'burrHopped').length
    }
    expect(hops(OTHER)).toBe(1)
    expect(hops(TEST_DEFS)).toBe(0)
  })
})

describe('defs and the hash', () => {
  it('hashWorld leaves the defs out: equal copies of one set of defs hash alike', () => {
    const copy: GameDefs = structuredClone(TEST_DEFS)
    const a = createWorld(strip(['3A@0.5']), 1, TEST_DEFS)
    const b = createWorld(strip(['3A@0.5']), 1, copy)
    expect(b.defs).not.toBe(a.defs)
    for (let t = 0; t < 300; t++) {
      step(a, t === 0 ? [CALL] : [])
      step(b, t === 0 ? [CALL] : [])
      expect(hashWorld(b)).toBe(hashWorld(a))
    }
  })
})

// ---------------------------------------------------------------------------------------------------
// validateDefs: what a set of definitions must hold for the sim to run on it
// ---------------------------------------------------------------------------------------------------

type Line = Extract<PlantAttack, { kind: 'line' }>
type Ring = Extract<PlantAttack, { kind: 'ring' }>
type Slow = Extract<PlantAttack, { kind: 'slow' }>
type Shot = Extract<PlantAttack, { kind: 'shot' }>
type Burr = Extract<PlantAttack, { kind: 'burr' }>
type Cloud = Extract<BonusEffect, { kind: 'cloud' }>
type Burn = Extract<BonusEffect, { kind: 'burn' }>

/** The tiers of a plant of a copy, and the attack of one of them as the kind it is known to be. */
const tiers = (defs: GameDefs, plant: keyof GameDefs['plants']): PlantTier[] => defs.plants[plant].tiers
const line = (defs: GameDefs, tier = 1) => tiers(defs, 'lancegrass')[tier - 1]!.attack as Line
const ring = (defs: GameDefs, tier = 1) => tiers(defs, 'coilvine')[tier - 1]!.attack as Ring
const slow = (defs: GameDefs, tier = 1) => tiers(defs, 'gumweed')[tier - 1]!.attack as Slow
/** A mortar ('fullest', splash, cap, travel), a sniper (toughest, no splash) and a finisher (limp). */
const pod = (defs: GameDefs, tier = 1) => tiers(defs, 'scatterpod')[tier - 1]!.attack as Shot
const dart = (defs: GameDefs, tier = 1) => tiers(defs, 'arrowleaf')[tier - 1]!.attack as Shot
const sting = (defs: GameDefs, tier = 1) => tiers(defs, 'duskbloom')[tier - 1]!.attack as Shot
const burr = (defs: GameDefs, tier = 1) => tiers(defs, 'hitchburr')[tier - 1]!.attack as Burr
const cloud = (defs: GameDefs) => defs.bonuses.spray.effect as Cloud
const burn = (defs: GameDefs) => defs.bonuses.fire.effect as Burn
type Mud = Extract<BonusEffect, { kind: 'mud' }>
type Haste = Extract<BonusEffect, { kind: 'haste' }>
type Strike = Extract<BonusEffect, { kind: 'strike' }>
const mud = (defs: GameDefs) => defs.bonuses.can.effect as Mud
const haste = (defs: GameDefs) => defs.bonuses.tea.effect as Haste
const strike = (defs: GameDefs) => defs.bonuses.whistle.effect as Strike
/** The one ability of that kind of the species of TEST_DEFS that has it. */
const has = <K extends InsectAbility['kind']>(
  defs: GameDefs,
  kind: K,
): Extract<InsectAbility, { kind: K }> => {
  const holder = { snip: 'leafcutter', stench: 'stink', heal: 'nurse', dash: 'rhino', unslowable: 'rhino' }[
    kind
  ] as keyof GameDefs['insects']
  return defs.insects[holder].abilities.find((a) => a.kind === kind) as Extract<InsectAbility, { kind: K }>
}

/** validateDefs on a copy of TEST_DEFS changed in one place. */
function refusals(change: (defs: GameDefs) => void): string[] {
  const defs = structuredClone(TEST_DEFS)
  change(defs)
  return validateDefs(defs)
}

describe('validateDefs', () => {
  it('TEST_DEFS is sound', () => {
    expect(validateDefs(TEST_DEFS)).toEqual([])
  })

  it('reads the definitions and changes nothing: the frozen fixture passes twice', () => {
    const before = JSON.stringify(TEST_DEFS)
    expect(validateDefs(TEST_DEFS)).toEqual(validateDefs(TEST_DEFS))
    expect(JSON.stringify(TEST_DEFS)).toBe(before)
  })

  it('createWorld does not call it: a world is made on definitions it refuses', () => {
    const defs = structuredClone(TEST_DEFS)
    defs.insects.ant.bounty = 2.5
    expect(validateDefs(defs)).toHaveLength(1)
    expect(() => createWorld(strip(['1A']), 1, defs)).not.toThrow()
  })

  // One refusal per rule. Each change breaks one thing, and exactly one problem names it.
  const refused: [string, (defs: GameDefs) => void, RegExp][] = [
    // Tables.
    [
      'a plant under a key that is not its id',
      (d) => (d.plants.coilvine.id = 'gumweed'),
      /plant "coilvine" has the id "gumweed"/,
    ],
    [
      'an insect under a key that is not its id',
      (d) => (d.insects.rove.id = 'ant'),
      /insect "rove" has the id "ant"/,
    ],
    [
      'a bonus under a key that is not its id',
      (d) => (d.bonuses.fire.id = 'spray'),
      /bonus "fire" has the id "spray"/,
    ],
    // Tiers.
    ['a plant with no tier', (d) => (d.plants.gumweed.tiers = []), /"gumweed" has 0 tiers/],
    [
      'a plant with more than three tiers',
      (d) => tiers(d, 'coilvine').push({ ...tiers(d, 'coilvine')[2]! }),
      /"coilvine" has 4 tiers/,
    ],
    [
      'tiers of different attack kinds on one plant',
      (d) => (tiers(d, 'lancegrass')[1]!.attack = { ...ring(d) }),
      /"lancegrass" has tiers of different attack kinds/,
    ],
    ['a tier that costs nothing', (d) => (tiers(d, 'coilvine')[1]!.cost = 0), /"coilvine" tier 2: cost 0/],
    [
      'a tier cost that is not whole',
      (d) => (tiers(d, 'gumweed')[2]!.cost = 49.5),
      /"gumweed" tier 3: cost 49\.5/,
    ],
    ['a tier cost that is not a number', (d) => (tiers(d, 'lancegrass')[1]!.cost = NaN), /tier 2: cost NaN/],
    // Walls and attackers.
    [
      'a wall with more than one tier',
      (d) => tiers(d, 'bramblet').push({ cost: 5, attack: { kind: 'none' }, note: '' }),
      /"bramblet" is a wall with 2 tiers/,
    ],
    [
      'a wall with an attack',
      (d) => (tiers(d, 'bramblet')[0]!.attack = { ...slow(d) }),
      /"bramblet" is a wall with the attack "slow"/,
    ],
    [
      'a plant that is no wall and has no attack',
      (d) => (d.plants.gumweed.tiers = [{ cost: 50, attack: { kind: 'none' }, note: '' }]),
      /"gumweed" is no wall and has no attack/,
    ],
    [
      'an attacker whose first tier costs the same as the wall: the grow would be free',
      (d) => (tiers(d, 'gumweed')[0]!.cost = 10),
      /"gumweed" costs 10, which is not more than a wall \(10\)/,
    ],
    [
      'an attacker whose first tier costs less than the wall',
      (d) => (tiers(d, 'bramblet')[0]!.cost = 55),
      /"gumweed" costs 50, which is not more than a wall \(55\)/,
    ],
    // Line.
    ['a line with no range', (d) => (line(d).range = 0), /"lancegrass" tier 1: range 0/],
    ['a line with a range that is not whole', (d) => (line(d, 3).range = 5.5), /tier 3: range 5\.5/],
    ['a line that hits nobody', (d) => (line(d).maxTargets = 0), /tier 1: maxTargets 0/],
    [
      'a line with a target count that is not whole',
      (d) => (line(d, 2).maxTargets = 2.5),
      /tier 2: maxTargets 2\.5/,
    ],
    ['a line with more than 99 targets', (d) => (line(d).maxTargets = 100), /maxTargets 100 is above 99/],
    ['a line with a blow of less than 1', (d) => (line(d).damage = 0.5), /"lancegrass" tier 1: damage 0\.5/],
    ['a line with no interval', (d) => (line(d).interval = 0), /"lancegrass" tier 1: interval 0/],
    [
      'a line with a reach above 12 cells',
      (d) => (line(d, 3).range = 13),
      /tier 3: range 13 is above 12 cells/,
    ],
    // Ring.
    ['a ring that hits nobody', (d) => (ring(d).targets = 0), /"coilvine" tier 1: targets 0/],
    [
      'a ring with a target count that is not whole',
      (d) => (ring(d, 3).targets = 1.5),
      /tier 3: targets 1\.5/,
    ],
    ['a ring with more than 99 targets', (d) => (ring(d, 3).targets = 100), /targets 100 is above 99/],
    ['a ring with a blow of less than 1', (d) => (ring(d, 2).damage = 0), /"coilvine" tier 2: damage 0/],
    ['a ring with a negative interval', (d) => (ring(d).interval = -1), /"coilvine" tier 1: interval -1/],
    ['an interval above 600 seconds', (d) => (ring(d).interval = 601), /interval 601 is above 600 seconds/],
    // Slow.
    ['a slow aura of no radius', (d) => (slow(d).radius = 0), /"gumweed" tier 1: radius 0/],
    [
      'a slow aura above 12 cells',
      (d) => (slow(d, 3).radius = 12.5),
      /tier 3: radius 12\.5 is above 12 cells/,
    ],
    [
      'a slow factor under 0.1: it would nearly stop a walker',
      (d) => (slow(d, 2).factor = 0.05),
      /tier 2: factor 0\.05/,
    ],
    [
      'a slow factor above 1: it would speed a walker up',
      (d) => (slow(d).factor = 1.2),
      /tier 1: factor 1\.2/,
    ],
    // Shot.
    ['a shot with a blow of less than 1', (d) => (dart(d).damage = 0.5), /"arrowleaf" tier 1: damage 0\.5/],
    ['a shot with no interval', (d) => (sting(d).interval = 0), /"duskbloom" tier 1: interval 0/],
    ['a band with a negative minimum', (d) => (sting(d).minRange = -1), /tier 1: minRange -1/],
    [
      'a band of no width',
      (d) => (dart(d, 2).maxRange = 3),
      /"arrowleaf" tier 2: maxRange 3 is not above minRange 3/,
    ],
    ['a band beyond 12 cells', (d) => (dart(d, 3).maxRange = 13), /tier 3: maxRange 13 is above 12 cells/],
    ['a negative splash', (d) => (sting(d).splash = -1), /"duskbloom" tier 1: splash -1/],
    ['a negative travel time', (d) => (sting(d).travel = -0.5), /"duskbloom" tier 1: travel -0\.5/],
    ['a flight above 600 seconds', (d) => (pod(d).travel = 601), /travel 601 is above 600 seconds/],
    ['a limp multiplier below 1', (d) => (sting(d, 3).limp = 0.5), /"duskbloom" tier 3: limp 0\.5/],
    [
      "the target 'fullest' without a splash",
      (d) => {
        const a = pod(d)
        delete a.splash
        delete a.travel
        delete a.maxTargets
      },
      /"scatterpod" tier 1: the target 'fullest' needs a splash above 0/,
    ],
    [
      'a travel time without a splash',
      (d) => (dart(d).travel = 0.5),
      /"arrowleaf" tier 1: a travel time needs a splash above 0/,
    ],
    ['a splash cap of 0', (d) => (pod(d).maxTargets = 0), /"scatterpod" tier 1: maxTargets 0/],
    ['a splash cap that is not whole', (d) => (pod(d, 2).maxTargets = 2.5), /tier 2: maxTargets 2\.5/],
    ['a splash cap above 99', (d) => (pod(d, 3).maxTargets = 100), /maxTargets 100 is above 99/],
    [
      'a cap without a splash',
      (d) => (dart(d).maxTargets = 3),
      /"arrowleaf" tier 1: maxTargets needs a splash above 0/,
    ],
    // Burr.
    ['a burr of no reach', (d) => (burr(d).range = 0), /"hitchburr" tier 1: range 0/],
    ['a burr reaching beyond 12 cells', (d) => (burr(d, 2).range = 13), /tier 2: range 13 is above 12 cells/],
    ['a burr with no interval', (d) => (burr(d).interval = 0), /"hitchburr" tier 1: interval 0/],
    ['a burr that costs nothing a cell', (d) => (burr(d).perCell = 0), /"hitchburr" tier 1: perCell 0/],
    ['a burr plant that burrs nobody', (d) => (burr(d).targets = 0), /"hitchburr" tier 1: targets 0/],
    ['a burr target count that is not whole', (d) => (burr(d, 2).targets = 1.5), /tier 2: targets 1\.5/],
    ['a burr plant with more than 99 targets', (d) => (burr(d).targets = 100), /targets 100 is above 99/],
    ['negative hops', (d) => (burr(d, 3).hops = -1), /"hitchburr" tier 3: hops -1/],
    ['hops that are not whole', (d) => (burr(d, 3).hops = 1.5), /"hitchburr" tier 3: hops 1\.5/],
    ['a burr worn off before it starts', (d) => (burr(d).cells = 0), /"hitchburr" tier 1: cells 0/],
    // Insects.
    ['an insect with no hp', (d) => (d.insects.ant.hp = 0), /insect "ant": hp 0/],
    ['an insect that does not move', (d) => (d.insects.rove.speed = 0), /insect "rove": speed 0/],
    ['an insect that moves backwards', (d) => (d.insects.rove.speed = -1), /insect "rove": speed -1/],
    [
      'an insect of half a cell a tick: a snipper would leave its burrow cell before it looked',
      (d) => (d.insects.rove.speed = 30),
      /insect "rove": speed 30 is not below 30 cells a second/,
    ],
    ['bites that are not whole', (d) => (d.insects.shield.bites = 1.5), /insect "shield": bites 1\.5/],
    ['negative bites', (d) => (d.insects.aphid.bites = -1), /insect "aphid": bites -1/],
    [
      'a bounty that is not whole: dew is always a whole number',
      (d) => (d.insects.ant.bounty = 2.5),
      /bounty 2\.5/,
    ],
    ['a negative bounty', (d) => (d.insects.ant.bounty = -2), /insect "ant": bounty -2/],
    ['negative armour', (d) => (d.insects.shield.armour = -6), /insect "shield": armour -6/],
    // Abilities.
    [
      'two abilities of one kind',
      (d) => d.insects.rhino.abilities.push({ kind: 'unslowable' }),
      /insect "rhino" has two abilities of the kind "unslowable"/,
    ],
    [
      'two snips of one kind, whatever their numbers',
      (d) => d.insects.leafcutter.abilities.push({ kind: 'snip', duration: 2, every: 3 }),
      /insect "leafcutter" has two abilities of the kind "snip"/,
    ],
    ['a snip that is ready again after no cell', (d) => (has(d, 'snip').every = 0), /snip every 0/],
    ['a snip counted in half cells', (d) => (has(d, 'snip').every = 4.5), /snip every 4\.5/],
    ['a snip that wilts for no time', (d) => (has(d, 'snip').duration = 0), /snip duration 0/],
    ['a snip that wilts above 600 seconds', (d) => (has(d, 'snip').duration = 601), /snip duration 601/],
    ['a stench of no radius', (d) => (has(d, 'stench').radius = 0), /"stink": stench radius 0/],
    ['a stench that wilts for no time', (d) => (has(d, 'stench').duration = -1), /stench duration -1/],
    ['a heal of no radius', (d) => (has(d, 'heal').radius = -1), /"nurse": heal radius -1/],
    ['a heal that mends nothing', (d) => (has(d, 'heal').perSecond = 0), /heal perSecond 0/],
    ['a healer that mends nobody', (d) => (has(d, 'heal').maxTargets = 0), /heal maxTargets 0/],
    ['a healer with a cap that is not whole', (d) => (has(d, 'heal').maxTargets = 2.5), /maxTargets 2\.5/],
    [
      'a healer that mends more than 99',
      (d) => (has(d, 'heal').maxTargets = 100),
      /maxTargets 100 is above 99/,
    ],
    ['a dash down a straight of one cell', (d) => (has(d, 'dash').minCells = 1), /dash minCells 1/],
    ['a dash straight that is not whole', (d) => (has(d, 'dash').minCells = 3.5), /dash minCells 3\.5/],
    ['a dash that stands still', (d) => (has(d, 'dash').speed = 0), /"rhino": dash speed 0/],
    [
      'a dash of half a cell a tick',
      (d) => (has(d, 'dash').speed = 30),
      /"rhino": dash speed 30 is not below 30 cells a second/,
    ],
    // Mud, haste, strike.
    ['mud on an even square', (d) => (mud(d).size = 2), /bonus "can": size 2/],
    ['mud on a square of no cells', (d) => (mud(d).size = -1), /bonus "can": size -1/],
    ['mud on a square larger than 9', (d) => (mud(d).size = 11), /bonus "can": size 11/],
    ['mud on a square that is not whole', (d) => (mud(d).size = 2.5), /bonus "can": size 2\.5/],
    ['mud that nearly stops a walker', (d) => (mud(d).factor = 0.05), /bonus "can": factor 0\.05/],
    ['mud that speeds a walker up', (d) => (mud(d).factor = 1.5), /bonus "can": factor 1\.5/],
    ['mud that lasts no time', (d) => (mud(d).duration = 0), /bonus "can": duration 0/],
    ['a haste of rate 1: nothing gained', (d) => (haste(d).rate = 1), /bonus "tea": rate 1 /],
    ['a haste that slows', (d) => (haste(d).rate = 0.5), /bonus "tea": rate 0\.5/],
    ['a haste above rate 10', (d) => (haste(d).rate = 10.5), /bonus "tea": rate 10\.5/],
    ['a haste that lasts no time', (d) => (haste(d).duration = 0), /bonus "tea": duration 0/],
    ['a strike that reaches nobody', (d) => (strike(d).radius = 0), /bonus "whistle": radius 0/],
    ['a strike that does no harm', (d) => (strike(d).damage = 0), /bonus "whistle": damage 0/],
    ['a strike that heals', (d) => (strike(d).damage = -5), /bonus "whistle": damage -5/],
    [
      'a strike by an order that is none',
      (d) => (strike(d).target = 'fullest' as Strike['target']),
      /bonus "whistle": the target "fullest" is no strike order/,
    ],
    // Bonuses.
    ['a cloud of no radius', (d) => (cloud(d).radius = 0), /bonus "spray": radius 0/],
    ['a cloud of negative radius', (d) => (cloud(d).radius = -2), /bonus "spray": radius -2/],
    ['a cloud that lasts no time', (d) => (cloud(d).duration = 0), /bonus "spray": duration 0/],
    ['a cloud that heals', (d) => (cloud(d).dps = -1), /bonus "spray": dps -1/],
    [
      'a cloud that lasts above 600 seconds',
      (d) => (cloud(d).duration = 601),
      /duration 601 is above 600 seconds/,
    ],
    ['a fire of no cells', (d) => (burn(d).cells = 0), /bonus "fire": cells 0/],
    ['a fire of half a cell', (d) => (burn(d).cells = 4.5), /bonus "fire": cells 4\.5/],
    [
      'a fire that lasts a time that is not a number',
      (d) => (burn(d).duration = NaN),
      /bonus "fire": duration NaN/,
    ],
    ['a fire that heals', (d) => (burn(d).dps = -30), /bonus "fire": dps -30/],
    [
      'an afterburn of negative length',
      (d) => (burn(d).ablazeDuration = -1),
      /bonus "fire": ablazeDuration -1/,
    ],
    ['an afterburn that heals', (d) => (burn(d).ablazeDps = -1), /bonus "fire": ablazeDps -1/],
    // Rules.
    ['a sell share above 1', (d) => (d.rules.sellRefund = 1.1), /sellRefund 1\.1/],
    ['a negative sell share', (d) => (d.rules.sellRefund = -0.1), /sellRefund -0\.1/],
    ['a wave bonus that is not whole', (d) => (d.rules.waveClearBase = 10.5), /waveClearBase 10\.5/],
    ['a negative bonus per wave', (d) => (d.rules.waveClearPerWave = -2), /waveClearPerWave -2/],
    ['a rush bonus that is not whole', (d) => (d.rules.rushBonus = 0.5), /rushBonus 0\.5/],
    ['a negative detour cap', (d) => (d.rules.midWaveDetourCap = -1), /midWaveDetourCap -1/],
    ['a jar that is full when empty', (d) => (d.rules.jarFull = 0), /jarFull 0/],
    ['a jar share that is not whole', (d) => (d.rules.jarPerWave = 33.3), /jarPerWave 33\.3/],
    ['a negative rooting time', (d) => (d.rules.rootingSeconds = -1), /rootingSeconds -1/],
    [
      'a rooting time above 600 seconds',
      (d) => (d.rules.rootingSeconds = 601),
      /rootingSeconds 601 is above 600/,
    ],
    [
      'a bonus cooldown that is not a number',
      (d) => (d.rules.bonusCooldownSeconds = NaN),
      /bonusCooldownSeconds NaN/,
    ],
    ['a limp share of 0: nobody would ever limp', (d) => (d.rules.limpShare = 0), /limpShare 0/],
    ['a limp share above 1: the unhurt would limp', (d) => (d.rules.limpShare = 1.5), /limpShare 1\.5/],
    ['a negative hop radius', (d) => (d.rules.burrHopRadius = -1), /burrHopRadius -1/],
  ]

  it.each(refused)('refuses %s', (_name, change, message) => {
    const problems = refusals(change)
    expect(problems.join('\n')).toMatch(message)
    expect(problems).toHaveLength(1)
  })

  it('names every broken thing, not only the first', () => {
    const problems = refusals((d) => {
      d.insects.ant.hp = -1
      d.rules.jarFull = 0
      line(d).range = 0
    })
    expect(problems).toHaveLength(3)
  })

  // The edges that are sound: each is the last value a rule lets through.
  const accepted: [string, (defs: GameDefs) => void][] = [
    ['a slow factor of exactly 0.1', (d) => (slow(d).factor = 0.1)],
    ['a slow factor of exactly 1', (d) => (slow(d).factor = 1)],
    ['a reach of exactly 12 cells', (d) => (line(d, 3).range = 12)],
    ['a slow aura of exactly 12 cells', (d) => (slow(d, 3).radius = 12)],
    ['99 targets', (d) => (ring(d, 3).targets = 99)],
    ['a blow of exactly 1', (d) => (line(d).damage = 1)],
    ['a time of exactly 600 seconds', (d) => (cloud(d).duration = 600)],
    [
      'an insect that takes no bite and pays no bounty',
      (d) => Object.assign(d.insects.aphid, { bites: 0, bounty: 0 }),
    ],
    [
      'a damage, a speed and an hp that are not whole',
      (d) => Object.assign(d.insects.ant, { hp: 26.5, speed: 1.25 }),
    ],
    ['a sell share of 0, and of 1', (d) => (d.rules.sellRefund = 0)],
    ['a sell share of 1', (d) => (d.rules.sellRefund = 1)],
    [
      'no rooting, no cooldown, no wave bonus, no rush bonus',
      (d) =>
        Object.assign(d.rules, {
          rootingSeconds: 0,
          bonusCooldownSeconds: 0,
          waveClearBase: 0,
          waveClearPerWave: 0,
          rushBonus: 0,
          jarPerWave: 0,
        }),
    ],
    ['a limp share of exactly 1', (d) => (d.rules.limpShare = 1)],
    ['a hop radius of 0', (d) => (d.rules.burrHopRadius = 0)],
    ['a limp multiplier of exactly 1', (d) => (sting(d).limp = 1)],
    [
      'a shot without a splash, travel or limp',
      (d) => (d.plants.duskbloom.tiers = [{ ...tiers(d, 'duskbloom')[0]!, attack: { ...dart(d) } }]),
    ],
    ['a splash of 0 on a shot aimed at an insect', (d) => (dart(d).splash = 0)],
    ['a travel time of 0 without a splash', (d) => (dart(d).travel = 0)],
    ['a splash cap of 99', (d) => (pod(d).maxTargets = 99)],
    ['a band from 0, and a band of 12', (d) => Object.assign(dart(d, 3), { minRange: 0, maxRange: 12 })],
    ['a burr that never wears off', (d) => delete burr(d).cells],
    ['a burr that never hops', (d) => (burr(d, 3).hops = 0)],
    ['a fire with no afterburn', (d) => Object.assign(burn(d), { ablazeDuration: 0, ablazeDps: 0 })],
    ['a cloud that does no harm', (d) => (cloud(d).dps = 0)],
    ['a snip ready at every cell', (d) => (has(d, 'snip').every = 1)],
    ['a dash down any straight of two cells', (d) => (has(d, 'dash').minCells = 2)],
    ['a healer that mends 99, or one', (d) => (has(d, 'heal').maxTargets = 99)],
    ['a healer that mends one', (d) => (has(d, 'heal').maxTargets = 1)],
    ['a dash slower than the walk it replaces', (d) => (has(d, 'dash').speed = 0.1)],
    ['a walk just short of half a cell a tick', (d) => (d.insects.leafcutter.speed = 29.9)],
    ['a dash just short of half a cell a tick', (d) => (has(d, 'dash').speed = 29.9)],
    [
      'an insect with every ability of slice 2 at once',
      (d) => {
        d.insects.ant.abilities = [
          ...d.insects.rhino.abilities,
          ...d.insects.leafcutter.abilities,
          ...d.insects.stink.abilities,
          ...d.insects.nurse.abilities,
        ]
      },
    ],
    ['mud of one cell, and of nine by nine', (d) => (mud(d).size = 1)],
    ['mud of nine by nine', (d) => (mud(d).size = 9)],
    ['mud of factor exactly 0.1, and exactly 1', (d) => (mud(d).factor = 0.1)],
    ['mud of factor exactly 1', (d) => (mud(d).factor = 1)],
    ['a haste at a rate that is not whole', (d) => (haste(d).rate = 1.5)],
    ['a haste of rate exactly 10', (d) => (haste(d).rate = 10)],
    ['a strike by toughest', (d) => (strike(d).target = 'toughest')],
    [
      'a strike by weakest, for less than a hp',
      (d) => Object.assign(strike(d), { target: 'weakest', damage: 0.5 }),
    ],
    ['an attacker one dew dearer than the wall', (d) => (tiers(d, 'gumweed')[0]!.cost = 11)],
    ['an attacker with one tier only', (d) => (d.plants.coilvine.tiers.length = 1)],
    [
      'definitions without a wall',
      (d) =>
        Object.assign(d.plants.bramblet, {
          wall: false,
          tiers: [{ cost: 10, attack: { ...line(d) }, note: '' }],
        }),
    ],
  ]

  it.each(accepted)('accepts %s', (_name, change) => {
    expect(refusals(change)).toEqual([])
  })
})
