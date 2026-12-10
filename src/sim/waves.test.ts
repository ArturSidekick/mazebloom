import { describe, expect, it } from 'vitest'
import { TEST_LEVELS, TEST_RULES, wave } from './fixtures.ts'
import { checkCall, nextWavePreview, step } from './index.ts'
import { createWorld, drawLevel, only, run, runUntil } from './testkit.ts'
import type { Command, LevelDef, SimEvent, WaveDef, World } from './types.ts'

const CALL: Command = { type: 'call' }

/** Five steps from burrow to apple: an ant needs 250 ticks. */
const strip = (waves: WaveDef[], over: Partial<LevelDef> = {}) => drawLevel(['E....A'], { waves, ...over })
const ants = (n: number) => Array.from({ length: n }, () => wave('1A'))

const calm = (w: World) => w.phase !== 'wave'

/** Steps until the phase leaves 'wave', returning each event with the tick it happened on. */
function fight(world: World, commands: Command[] = [CALL]): { tick: number; event: SimEvent }[] {
  const log: { tick: number; event: SimEvent }[] = []
  for (let i = 0; i < 20000; i++) {
    const tick = world.tick
    step(world, i === 0 ? commands : undefined)
    for (const event of world.events) log.push({ tick, event })
    world.events.length = 0
    if (world.phase !== 'wave') return log
  }
  throw new Error('the wave never ended')
}

describe('calling a wave from calm', () => {
  it('is always possible, and is not a rush', () => {
    const world = createWorld(strip(ants(2)))
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: false, bonus: 0 })
  })

  it('starts wave `world.wave`, emits waveStarted and puts the first insect on the field that very tick', () => {
    const world = createWorld(strip(ants(2)))
    run(world, 5)
    step(world, [CALL])
    expect(world.events).toEqual([
      { type: 'waveStarted', wave: 0, rush: false, bonus: 0 },
      { type: 'spawned', insect: 0, kind: 'ant', entrance: 0 },
    ])
    expect(world.phase).toBe('wave')
    expect(world.wave).toBe(0)
    expect(world.tick).toBe(6)
    expect(world.insects).toHaveLength(1)
  })

  it('nothing moves or spawns in calm; only the tick advances', () => {
    const world = createWorld(strip(ants(2)))
    const before = JSON.stringify({ ...world, tick: 0 })
    run(world, 100)
    expect(world.tick).toBe(100)
    expect(JSON.stringify({ ...world, tick: 0 })).toBe(before)
  })
})

describe('spawn timing', () => {
  it('schedules group delay + i * spacing after the call, in ticks, soonest first', () => {
    const world = createWorld(strip([wave('2A@0.5', '2R@0.25+1', '1S+0.5')]))
    run(world, 10)
    step(world, [CALL])
    // The first ant (tick 10) is already out. Ant and bug share tick 40: group order decides.
    expect(world.pending).toEqual([
      { tick: 40, insect: 'ant', entrance: 0, wave: 0 },
      { tick: 40, insect: 'shield', entrance: 0, wave: 0 },
      { tick: 70, insect: 'rove', entrance: 0, wave: 0 },
      { tick: 85, insect: 'rove', entrance: 0, wave: 0 },
    ])
    expect(world.waveRemaining).toEqual([5])
    expect(only(world.events, 'spawned')).toEqual([{ type: 'spawned', insect: 0, kind: 'ant', entrance: 0 }])
    world.events.length = 0

    const spawns: [number, string, number][] = []
    for (let t = 0; t < 80; t++) {
      const tick = world.tick
      step(world)
      for (const e of only(world.events, 'spawned')) spawns.push([tick, e.kind, e.insect])
      world.events.length = 0
    }
    expect(spawns).toEqual([
      [40, 'ant', 1],
      [40, 'shield', 2],
      [70, 'rove', 3],
      [85, 'rove', 4],
    ])
    expect(world.pending).toEqual([])
  })

  it('a group with spacing 0 comes out all at once, on its delay tick, with ids in order', () => {
    const groups = [
      { insect: 'rove' as const, count: 3, spacing: 0, delay: 0.5, entrance: 0 },
      { insect: 'ant' as const, count: 2, spacing: 0, delay: 0, entrance: 0 },
    ]
    const world = createWorld(strip([{ groups }]))
    run(world, 10)
    step(world, [CALL])
    expect(only(world.events, 'spawned').map((e) => [e.insect, e.kind])).toEqual([
      [0, 'ant'],
      [1, 'ant'],
    ])
    expect(world.pending.map((p) => [p.tick, p.insect])).toEqual([
      [40, 'rove'],
      [40, 'rove'],
      [40, 'rove'],
    ])
    expect(world.spawningDone).toBe(false)
    expect(world.waveRemaining).toEqual([5])
    // The two ants walk as one: same place, apart only in id and lane.
    expect(world.insects[1]).toEqual({ ...world.insects[0]!, id: 1, lane: world.insects[1]!.lane })

    run(world, 29)
    expect(world.insects.length).toBe(2)
    world.events.length = 0
    step(world)
    expect(world.tick).toBe(41)
    expect(only(world.events, 'spawned').map((e) => [e.insect, e.kind])).toEqual([
      [2, 'rove'],
      [3, 'rove'],
      [4, 'rove'],
    ])
    expect(world.pending).toEqual([])
    expect(world.spawningDone).toBe(true)
  })

  it("First Furrow's first wave, '6A@1.2', spawns an ant every 72 ticks from the call", () => {
    const world = createWorld(TEST_LEVELS[0]!)
    const spawns = fight(world).flatMap((l) => (l.event.type === 'spawned' ? [l.tick] : []))
    expect(spawns).toEqual([0, 72, 144, 216, 288, 360])
  })

  it("First Furrow's second wave, '10A@1.0' and '6A@0.8+8'", () => {
    const world = createWorld(TEST_LEVELS[0]!)
    world.wave = 1
    run(world, 3)
    step(world, [CALL])
    const ticks = world.pending.map((p) => p.tick - 3)
    // Nine more ants 60 ticks apart; the second group starts after 8 s = 480 ticks, 48 apart. Pending
    // spawns are kept in tick order, so the groups interleave: 480 twice (group order), 528 before 540.
    expect(ticks).toEqual([60, 120, 180, 240, 300, 360, 420, 480, 480, 528, 540, 576, 624, 672, 720])
    expect(world.waveRemaining[1]).toBe(16)
  })

  it('sends each group out of its own entrance', () => {
    const world = createWorld(drawLevel(['E...', '...A', 'E...'], { waves: [wave('1A/E2', '1R/E1')] }))
    step(world, [CALL])
    expect(world.insects.map((i) => [i.kind, i.entrance, i.from])).toEqual([
      ['ant', 1, 8],
      ['rove', 0, 0],
    ])
  })

  it('spawningDone turns true on the tick the last insect of the wave appears', () => {
    const world = createWorld(strip([wave('2A@0.5'), wave('1A')]))
    expect(world.spawningDone).toBe(false)
    step(world, [CALL])
    for (let t = 1; t <= 30; t++) {
      expect(world.spawningDone).toBe(false)
      step(world)
    }
    expect(world.insects).toHaveLength(2)
    expect(world.spawningDone).toBe(true)
    runUntil(world, calm)
    expect(world.spawningDone).toBe(false)
  })

  it("waveRemaining counts the wave's insects not yet spawned plus those alive", () => {
    const world = createWorld(strip([wave('3A@1'), wave('1A')]))
    step(world, [CALL])
    expect(world.waveRemaining).toEqual([3, 0])
    while (world.phase === 'wave') {
      expect(world.waveRemaining[0]).toBe(world.pending.length + world.insects.length)
      step(world)
    }
    expect(world.waveRemaining).toEqual([0, 0])
  })
})

describe('rushing', () => {
  it("is refused with 'fighting' where the level does not allow it", () => {
    const world = createWorld(strip(ants(3), { allowRush: false }))
    step(world, [CALL])
    expect(world.spawningDone).toBe(true)
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
    world.events.length = 0
    step(world, [CALL])
    expect(world.events).toEqual([{ type: 'rejected', command: 'call', reason: 'fighting', x: -1, y: -1 }])
    expect(world.wave).toBe(0)
  })

  it("is refused with 'fighting' while the current wave is still spawning", () => {
    const world = createWorld(strip([wave('2A@1'), wave('1A')]))
    step(world, [CALL])
    expect(checkCall(world).reason).toBe('fighting')
    run(world, 60)
    expect(checkCall(world).ok).toBe(true)
  })

  it("is refused with 'fighting' when no wave is left", () => {
    const world = createWorld(strip(ants(2)))
    run(world, 1, [CALL])
    run(world, 1, [CALL])
    expect(world.wave).toBe(1)
    expect(checkCall(world)).toEqual({ ok: false, reason: 'fighting', rush: false, bonus: 0 })
  })

  it('starts the next wave on top of the current one and pays rules.rushBonus at once', () => {
    const world = createWorld(strip(ants(3)))
    run(world, 10, [CALL])
    const dew = world.dew
    expect(checkCall(world)).toEqual({ ok: true, reason: null, rush: true, bonus: TEST_RULES.rushBonus })
    step(world, [CALL])
    expect(world.events).toEqual([
      { type: 'waveStarted', wave: 1, rush: true, bonus: 15 },
      { type: 'spawned', insect: 1, kind: 'ant', entrance: 0 },
    ])
    expect(world.dew).toBe(dew + 15)
    expect(world.stats.dewEarned).toBe(15)
    expect(world.wave).toBe(1)
    expect(world.phase).toBe('wave')
    expect(world.insects.map((i) => i.wave)).toEqual([0, 1])
    expect(world.waveRemaining).toEqual([1, 1, 0])
  })

  it('overlapping waves are each cleared, and paid, separately', () => {
    const world = createWorld(strip(ants(3)))
    run(world, 30, [CALL])
    const dew = world.dew
    const log = fight(world, [CALL])
    const cleared = log.filter((l) => l.event.type === 'waveCleared')
    expect(cleared.map((l) => l.event)).toEqual([
      { type: 'waveCleared', wave: 0, bonus: 12, jar: 40 },
      { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 },
    ])
    // The second ant was called 30 ticks after the first and arrives 30 ticks after it.
    expect(cleared[1]!.tick - cleared[0]!.tick).toBe(30)
    expect(world.dew).toBe(dew + 15 + 12 + 14)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(2)
    expect(world.jar).toBe(80)
  })

  it('two waves emptied on the same tick clear in wave order', () => {
    const world = createWorld(strip([wave('1A'), wave('1R'), wave('1A')]))
    run(world, 1, [CALL])
    // Set the rove off so it reaches the apple on the same tick as the ant: both leave together.
    const ant = world.insects[0]!
    runUntil(world, () => (5 - ant.walked) / 1.2 <= 5 / 2.6 + 1 / 60)
    const log = fight(world, [CALL])
    const bites = log.filter((l) => l.event.type === 'bite')
    expect(bites.map((l) => l.tick)).toEqual([bites[0]!.tick, bites[0]!.tick])
    expect(
      only(
        log.map((l) => l.event),
        'waveCleared',
      ).map((e) => e.wave),
    ).toEqual([0, 1])
    // One rush, and both waves are counted though they went on one tick.
    expect(world.stats).toMatchObject({ rushes: 1, wavesCleared: 2 })
  })
})

describe('the end of a wave', () => {
  it('pays WAVE_CLEAR_BASE + WAVE_CLEAR_PER_WAVE * (index + 1), whether the insects died or got through', () => {
    const world = createWorld(strip(ants(4)))
    for (const [index, bonus] of [
      [0, 12],
      [1, 14],
      [2, 16],
    ] as const) {
      const dew = world.dew
      const log = fight(world)
      expect(
        only(
          log.map((l) => l.event),
          'waveCleared',
        ),
      ).toEqual([{ type: 'waveCleared', wave: index, bonus, jar: expect.any(Number) }])
      expect(world.dew).toBe(dew + bonus)
    }
    expect(world.stats.dewEarned).toBe(12 + 14 + 16)
  })

  it('returns to calm before the next wave, clearing zones and the bonus cooldown', () => {
    const world = createWorld(strip(ants(2)))
    run(world, 240, [CALL, { type: 'bonus', bonus: 'spray', x: 0, y: 0 }])
    run(world, 5, [{ type: 'bonus', bonus: 'fire', x: 0, y: 0 }])
    expect(world.zones).toHaveLength(2)
    expect(world.bonusCooldown).toBeGreaterThan(0)
    runUntil(world, calm)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(1)
    expect(world.zones).toEqual([])
    expect(world.bonusCooldown).toBe(0)
    expect(world.spawningDone).toBe(false)
    expect(world.insects).toEqual([])
    expect(world.pending).toEqual([])
    expect(nextWavePreview(world)?.groups).toBe(world.level.waves[1]!.groups)
  })

  it('does not return to calm while an insect is alive or still to spawn', () => {
    const world = createWorld(strip([wave('1A', '1A+10'), wave('1A')]))
    step(world, [CALL])
    runUntil(world, (w) => w.insects.length === 0)
    // The first ant is gone; the second has not spawned yet.
    expect(world.phase).toBe('wave')
    expect(world.waveRemaining).toEqual([1, 0])
    runUntil(world, calm)
    expect(world.waveRemaining).toEqual([0, 0])
  })

  it('wins after the last wave: won is emitted, wave = waves.length, and the world stops', () => {
    const world = createWorld(strip(ants(2)))
    fight(world)
    const log = fight(world)
    expect(log.slice(-3).map((l) => l.event)).toEqual([
      { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 18 },
      { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 },
      { type: 'won', bitesLeft: 18 },
    ])
    expect(world.phase).toBe('won')
    expect(world.wave).toBe(2)
    expect(nextWavePreview(world)).toBeNull()

    const tick = world.tick
    step(world, [CALL, { type: 'sell', x: 1, y: 0 }, { type: 'grow', x: 1, y: 0, into: 'lancegrass' }])
    step(world, [{ type: 'bonus', bonus: 'spray', x: 1, y: 0 }])
    expect(world.tick).toBe(tick)
    expect(world.events.map((e) => e.type === 'rejected' && [e.command, e.reason])).toEqual([
      ['call', 'over'],
      ['sell', 'over'],
      ['grow', 'over'],
      ['bonus', 'over'],
    ])
    expect(checkCall(world)).toEqual({ ok: false, reason: 'over', rush: false, bonus: 0 })
  })

  it('rushing into the last wave still wins only when everything is gone', () => {
    const world = createWorld(strip(ants(2)))
    run(world, 30, [CALL])
    const log = fight(world, [CALL])
    expect(log.map((l) => l.event.type).filter((t) => t === 'waveCleared' || t === 'won')).toEqual([
      'waveCleared',
      'waveCleared',
      'won',
    ])
  })
})

describe('nextWavePreview', () => {
  it('shows the wave the next call would start', () => {
    const level = strip([wave('1A'), wave('1R'), wave('1P')])
    const world = createWorld(level)
    expect(nextWavePreview(world)?.groups).toBe(level.waves[0]!.groups)
    step(world, [CALL])
    expect(nextWavePreview(world)?.groups).toBe(level.waves[1]!.groups)
    step(world, [CALL])
    expect(nextWavePreview(world)?.groups).toBe(level.waves[2]!.groups)
    step(world, [CALL])
    expect(nextWavePreview(world)).toBeNull()
    world.phase = 'lost'
    expect(nextWavePreview(world)).toBeNull()
  })

  it('returns the level’s own wave in calm: the very object, its hpScale with it', () => {
    const level = strip([{ ...wave('1A'), hpScale: 2 }, wave('1R')])
    const world = createWorld(level)
    expect(nextWavePreview(world)).toBe(level.waves[0])
    expect(nextWavePreview(world)).toEqual({ groups: wave('1A').groups, hpScale: 2 })
    // A wave without a scale comes without the field, not with a 1 written in.
    step(world, [CALL])
    runUntil(world, calm)
    expect(world.phase).toBe('calm')
    expect(nextWavePreview(world)).toBe(level.waves[1])
    expect(nextWavePreview(world)).not.toHaveProperty('hpScale')
  })

  it('returns the level’s own wave during a wave: the one a rush would start', () => {
    const level = strip([wave('2A@1'), { ...wave('3P@0.2'), hpScale: 1.5 }, wave('1S')])
    const world = createWorld(level)
    step(world, [CALL])
    // Whether or not the rush is possible yet: it is a preview, not a permission.
    expect(checkCall(world).ok).toBe(false)
    expect(nextWavePreview(world)).toBe(level.waves[1])
    runUntil(world, (w) => w.spawningDone)
    expect(checkCall(world).ok).toBe(true)
    expect(nextWavePreview(world)).toBe(level.waves[1])
    step(world, [CALL])
    expect(nextWavePreview(world)).toBe(level.waves[2])
    runUntil(world, (w) => w.spawningDone)
    step(world, [CALL])
    // The last wave is on: nothing is left to call.
    expect(world.wave).toBe(2)
    expect(nextWavePreview(world)).toBeNull()
  })

  it('is null once the level is won', () => {
    const world = createWorld(strip([wave('1A')]))
    step(world, [CALL])
    runUntil(world, calm)
    expect(world.phase).toBe('won')
    expect(nextWavePreview(world)).toBeNull()
  })

  it('reads the world and hands out nothing of its own to change', () => {
    const level = strip([wave('1A'), wave('1R')])
    const world = createWorld(level)
    const before = JSON.stringify(world)
    nextWavePreview(world)
    nextWavePreview(world)
    expect(JSON.stringify(world)).toBe(before)
    // The level is frozen by the fixture's wave(): a sim that wrote to the wave would have thrown.
    expect(nextWavePreview(world)).toBe(world.level.waves[0])
  })
})

describe('the jar', () => {
  const SPRAY: Command = { type: 'bonus', bonus: 'spray', x: 5, y: 0 }
  const FIRE: Command = { type: 'bonus', bonus: 'fire', x: 5, y: 0 }
  const gained = (log: { event: SimEvent }[]) =>
    only(
      log.map((l) => l.event),
      'chargeGained',
    ).map((e) => e.bonus)

  it('fills by rules.jarPerWave per cleared wave, up to rules.jarFull, and waits while every slot is full', () => {
    const world = createWorld(strip(ants(6)))
    const added: number[] = []
    for (let i = 0; i < 4; i++) {
      const log = fight(world)
      added.push(
        only(
          log.map((l) => l.event),
          'waveCleared',
        )[0]!.jar,
      )
      expect(gained(log)).toEqual([])
    }
    expect(added).toEqual([TEST_RULES.jarPerWave, TEST_RULES.jarPerWave, 20, 0])
    expect(world.jar).toBe(TEST_RULES.jarFull)
    expect(world.charges).toEqual({ spray: 2, fire: 1 })
  })

  it('a full jar becomes a charge as soon as a slot has room', () => {
    const world = createWorld(strip(ants(6)))
    for (let i = 0; i < 3; i++) fight(world)
    expect(world.jar).toBe(100)
    step(world, [CALL, SPRAY])
    expect(world.events.slice(-2)).toEqual([
      { type: 'spawned', insect: 3, kind: 'ant', entrance: 0 },
      { type: 'chargeGained', bonus: 'spray' },
    ])
    expect(world.charges).toEqual({ spray: 2, fire: 1 })
    expect(world.jar).toBe(0)
  })

  it('pours into the bonus with the lowest charges / cap', () => {
    const world = createWorld(strip(ants(6)))
    run(world, 120, [CALL, SPRAY])
    const first = fight(world, [FIRE])
    expect(world.charges).toEqual({ spray: 1, fire: 0 })
    expect(gained(first)).toEqual([])
    expect(gained(fight(world))).toEqual([])
    expect(world.jar).toBe(80)
    // Spray is at 1 of 2, fire at 0 of 1: fire is emptier.
    const third = fight(world)
    expect(third.slice(-2).map((l) => l.event)).toEqual([
      { type: 'waveCleared', wave: 2, bonus: 16, jar: 20 },
      { type: 'chargeGained', bonus: 'fire' },
    ])
    expect(world.charges).toEqual({ spray: 1, fire: 1 })
    expect(world.jar).toBe(0)
    fight(world)
    expect(world.jar).toBe(40)
  })

  it('breaks a tie in tray order', () => {
    const world = createWorld(strip(ants(3)))
    world.charges = { spray: 0, fire: 0 }
    world.jar = 80
    expect(gained(fight(world))).toEqual(['spray'])
    expect(world.charges).toEqual({ spray: 1, fire: 0 })
    // Now spray is at 1/2 and fire at 0/1.
    world.jar = 80
    expect(gained(fight(world))).toEqual(['fire'])
  })

  it('may pour between two waves cleared on the same tick', () => {
    const world = createWorld(strip([wave('1A'), wave('1R'), wave('1A')]))
    world.charges = { spray: 0, fire: 0 }
    world.jar = 80
    run(world, 1, [CALL])
    const ant = world.insects[0]!
    runUntil(world, () => (5 - ant.walked) / 1.2 <= 5 / 2.6 + 1 / 60)
    const log = fight(world, [CALL]).map((l) => l.event)
    expect(log.filter((e) => e.type === 'waveCleared' || e.type === 'chargeGained')).toEqual([
      { type: 'waveCleared', wave: 0, bonus: 12, jar: 20 },
      { type: 'chargeGained', bonus: 'spray' },
      { type: 'waveCleared', wave: 1, bonus: 14, jar: 40 },
    ])
    expect(world.jar).toBe(40)
  })

  it('a bonus offered with no charges never takes the jar', () => {
    const world = createWorld(strip(ants(2), { bonuses: [{ id: 'spray', charges: 0 }] }))
    world.jar = 80
    expect(gained(fight(world))).toEqual([])
    expect(world.jar).toBe(100)
  })
})
