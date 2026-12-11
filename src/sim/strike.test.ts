/**
 * Strike (the strike row of the bonus command in index.ts; interaction rows 60, 91, 136, 137). The Bird
 * Whistle of TEST_DEFS strikes the insect nearest the drop cell's centre within 1.5 cells for 250; a
 * test that needs another order or blow spreads its own defs (the sim never asks which bonus it is).
 */
import { describe, expect, it } from 'vitest'
import { TEST_DEFS, TEST_RULES, wave } from './fixtures.ts'
import { checkBonus, step } from './index.ts'
import { createWorld, drawLevel, only } from './testkit.ts'
import type { BonusDef, Command, GameDefs, Insect, LevelDef, SimEvent, World } from './types.ts'

const WHISTLE = TEST_DEFS.bonuses.whistle
const STRIKE = WHISTLE.effect as Extract<BonusDef['effect'], { kind: 'strike' }>

const bed = (over: Partial<LevelDef> = {}) =>
  drawLevel(
    [
      '............',
      '............',
      '............',
      'E..........A',
      '............',
      '............',
      '............',
    ],
    {
      bonuses: [
        { id: 'whistle', charges: 3 },
        { id: 'spray', charges: 3 },
      ],
      startDew: 5000,
      ...over,
    },
  )

function defsWith(strike: Partial<typeof STRIKE>): GameDefs {
  return {
    ...TEST_DEFS,
    bonuses: { ...TEST_DEFS.bonuses, whistle: { ...WHISTLE, effect: { ...STRIKE, ...strike } } },
    rules: { ...TEST_RULES, bonusCooldownSeconds: 0 },
  }
}

const whistle = (x: number, y: number): Command => ({ type: 'bonus', bonus: 'whistle', x, y })

/** The wave called: its spacing-0 insects stand at the burrow, in id order. */
function arena(groups: string[], defs: GameDefs = TEST_DEFS, over: Partial<LevelDef> = {}): World {
  const world = createWorld(bed({ waves: [wave(...groups)], ...over }), 1, defs)
  step(world, [{ type: 'call' }])
  world.events.length = 0
  return world
}

function park(world: World, i: number, x: number, y: number): Insect {
  const insect = world.insects[i]!
  const cell = y * world.cols + x
  insect.from = insect.to = insect.cell = cell
  insect.progress = 0
  insect.x = x + 0.5
  insect.y = y + 0.5
  return insect
}

function tick(world: World, commands: Command[] = []): SimEvent[] {
  for (const insect of world.insects) if (insect.from === insect.to) insect.progress = 0
  world.events.length = 0
  step(world, commands)
  return world.events.slice()
}

describe('whom a strike takes (row 136)', () => {
  it('the insect whose centre is nearest the centre of the drop cell, however tough the others', () => {
    const world = arena(['1S@0', '1A@0'])
    park(world, 0, 6, 3)
    const ant = park(world, 1, 5, 3)
    expect(checkBonus(world, 'whistle', 5, 3)).toEqual({
      ok: true,
      reason: null,
      x: 5.5,
      y: 3.5,
      radius: STRIKE.radius,
      cells: [],
      plants: [],
      cured: [],
      insect: ant.id,
    })
  })

  it('ties go to the highest maximum hp', () => {
    const world = arena(['1A@0', '1S@0'])
    park(world, 0, 4, 3)
    const shield = park(world, 1, 6, 3)
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(shield.id)
  })

  it('then to the smallest distance left, then to the lower id', () => {
    const world = arena(['2A@0'])
    park(world, 0, 4, 3)
    const ahead = park(world, 1, 6, 3)
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(ahead.id)
    // (5, 2) and (5, 4) are as far from the apple on (11, 3).
    const first = park(world, 0, 5, 2)
    park(world, 1, 5, 4)
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(first.id)
  })

  it('the radius includes its rim; one hair beyond it nobody is in reach', () => {
    const world = arena(['1A@0'])
    const ant = park(world, 0, 5, 3)
    ant.x = 5.5 + STRIKE.radius
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(ant.id)
    ant.x = 5.5 + STRIKE.radius + 1e-9
    expect(checkBonus(world, 'whistle', 5, 3)).toMatchObject({ ok: false, reason: 'target', insect: -1 })
  })

  it('the toughest order: the highest maximum hp in reach, wherever it stands in it', () => {
    const world = arena(['1A@0', '1S@0'], defsWith({ target: 'toughest' }))
    park(world, 0, 5, 3)
    const shield = park(world, 1, 6, 4)
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(shield.id)
  })

  it('the weakest order: the lowest hp left', () => {
    const world = arena(['2S@0'], defsWith({ target: 'weakest' }))
    park(world, 0, 5, 3)
    const hurt = park(world, 1, 6, 4)
    hurt.hp = 50
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(hurt.id)
  })

  it('the dead are not taken', () => {
    const world = arena(['2A@0'])
    park(world, 0, 5, 3).hp = 0
    const live = park(world, 1, 6, 3)
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(live.id)
  })
})

describe('checkBonus for a strike: refusals and previews', () => {
  it('target: nobody within the radius; the drop is refused and books nothing', () => {
    const world = arena(['1A@0'])
    park(world, 0, 1, 3)
    expect(checkBonus(world, 'whistle', 8, 3)).toEqual({
      ok: false,
      reason: 'target',
      x: 8.5,
      y: 3.5,
      radius: STRIKE.radius,
      cells: [],
      plants: [],
      cured: [],
      insect: -1,
    })
    const events = tick(world, [whistle(8, 3)])
    expect(only(events, 'rejected')).toEqual([
      { type: 'rejected', command: 'bonus', reason: 'target', x: 8, y: 3 },
    ])
    expect([world.charges.whistle, world.stats.bonusesUsed, world.bonusCooldown]).toEqual([3, 0, 0])
  })

  it('the radius is previewed in calm, and the insect it would take while the cooldown runs', () => {
    const world = createWorld(bed({ waves: [wave('2A@0')] }))
    expect(checkBonus(world, 'whistle', 5, 3)).toMatchObject({
      reason: 'calm',
      radius: STRIKE.radius,
      insect: -1,
    })
    step(world, [{ type: 'call' }])
    park(world, 0, 5, 3)
    park(world, 1, 6, 3)
    tick(world, [whistle(6, 3)])
    expect(checkBonus(world, 'whistle', 5, 3)).toMatchObject({
      reason: 'cooldown',
      insect: world.insects[0]!.id,
    })
  })
})

describe('a strike applied (rows 60, 91)', () => {
  it('lands at once, as written, armour ignored', () => {
    const world = arena(['1S@0'], defsWith({ damage: 50 }))
    const shield = park(world, 0, 5, 3)
    const events = tick(world, [whistle(5, 3)])
    expect(events.filter((e) => e.type === 'bonusUsed' || e.type === 'strike')).toEqual([
      {
        type: 'bonusUsed',
        bonus: 'whistle',
        zone: -1,
        x: 5.5,
        y: 3.5,
        radius: STRIKE.radius,
        cells: [],
        plants: [],
        cured: [],
      },
      { type: 'strike', bonus: 'whistle', insect: shield.id, kind: 'shield', x: 5.5, y: 3.5, damage: 50 },
    ])
    expect(shield.hp).toBe(TEST_DEFS.insects.shield.hp - 50)
    expect(world.stats.damageBySource.strike).toBe(50)
    expect(world.zones).toEqual([])
    expect([world.charges.whistle, world.stats.bonusesUsed]).toEqual([2, 1])
    expect(world.stats.bonusUses).toEqual([1, 0])
  })

  it('a struck insect that dies does so in step h of that tick: it neither moves nor bites first', () => {
    const world = arena(['1A@0'])
    const ant = park(world, 0, 10, 3)
    // On its last step, about to bite.
    ant.to = 3 * world.cols + 11
    ant.progress = 0.999
    const events = tick(world, [whistle(10, 3)])
    expect(events.map((e) => e.type)).toEqual(['bonusUsed', 'strike', 'died', 'waveCleared', 'won'])
    const strike = only(events, 'strike')[0]!
    // The event names the blow as written, not the 27 hp it had; the totals count only what was there.
    expect(strike.damage).toBe(STRIKE.damage)
    expect(only(events, 'died')[0]).toMatchObject({
      insect: ant.id,
      source: 'strike',
      x: strike.x,
      y: strike.y,
    })
    expect(world.stats.damageBySource.strike).toBe(TEST_DEFS.insects.ant.hp)
    expect([world.stats.kills, world.stats.leaks, world.bites]).toEqual([1, 0, 20])
  })

  it('struck dead, then another bug bites the last bite in the same step: the dead stays listed, uncounted', () => {
    const world = arena(['2A@0'], TEST_DEFS, { appleBites: 1, crispBites: 1 })
    const struck = park(world, 0, 5, 3)
    const biter = park(world, 1, 10, 3)
    biter.to = 3 * world.cols + 11
    biter.progress = 0.999
    const events = tick(world, [whistle(5, 3)])
    expect(events.map((e) => e.type)).toEqual(['bonusUsed', 'strike', 'bite', 'lost'])
    expect(world.phase).toBe('lost')
    expect(world.insects).toEqual([struck])
    expect(struck.hp).toBeLessThanOrEqual(0)
    expect(struck.deathBy).toBe('strike')
    expect(world.stats.kills).toBe(0)
  })

  it('a struck corpse holds no cell: a plant may go where it lies in the same command list', () => {
    const world = arena(['2A@0'], TEST_DEFS, { plants: ['lancegrass'] })
    park(world, 0, 5, 0)
    const lance: Command = { type: 'place', plant: 'lancegrass', x: 5, y: 0 }
    expect(only(tick(world, [lance]), 'rejected')).toMatchObject([{ reason: 'insect' }])
    const events = tick(world, [whistle(5, 0), lance])
    expect(only(events, 'rejected')).toEqual([])
    expect(only(events, 'placed')).toHaveLength(1)
    expect(only(events, 'died')).toHaveLength(1)
  })

  it('the target is chosen on the positions of the tick the command is applied (row 137)', () => {
    const world = arena(['2A@0'])
    park(world, 0, 5, 3)
    const second = park(world, 1, 6, 3)
    second.x = 6.2
    expect(checkBonus(world, 'whistle', 5, 3).insect).toBe(world.insects[0]!.id)
    // The first walks off before the drop: the blow takes whoever is nearest then.
    park(world, 0, 7, 3)
    expect(only(tick(world, [whistle(5, 3)]), 'strike')[0]!.insect).toBe(second.id)
  })
})
