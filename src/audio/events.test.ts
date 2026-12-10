import { describe, expect, it } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { GameDefs, SimEvent } from '../sim/types.ts'
import {
  BATCH_CAP,
  createEventSoundState,
  eventsToSounds,
  soundForEvent,
  STREAK_MAX,
  upgradePitch,
  type EventSoundState,
} from './events.ts'
import { stepRatio } from './scale.ts'

const died: SimEvent = { type: 'died', insect: 1, kind: 'ant', x: 0, y: 0, bounty: 1, source: 'plant' }
const hit = (damage: number, blocked: number): SimEvent => ({
  type: 'hit',
  insect: 1,
  plant: 1,
  x: 0,
  y: 0,
  damage,
  blocked,
})
const attack = (kind: 'lancegrass' | 'coilvine' | 'bramblet' | 'gumweed', tier = 1): SimEvent => ({
  type: 'attack',
  plant: 1,
  kind,
  tier,
  cell: 0,
  arm: 0,
  reach: 1,
  targets: [1],
})
const bite: SimEvent = { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 3 }
const upgraded = (tier: number): SimEvent => ({
  type: 'upgraded',
  plant: 1,
  kind: 'lancegrass',
  cell: 0,
  tier,
  cost: 10,
  midWave: false,
})
const reverted: SimEvent = {
  type: 'reverted',
  plant: 1,
  cell: 0,
  from: 'coilvine',
  fromTier: 1,
  kind: 'bramblet',
  tier: 1,
  refund: 30,
}

function ids(events: SimEvent[], state = createEventSoundState(), now = 10) {
  return eventsToSounds(events, state, now, TEST_DEFS).requests.map((r) => r.id)
}

describe('soundForEvent', () => {
  it('maps every event kind', () => {
    expect(
      soundForEvent({ type: 'placed', plant: 1, kind: 'bramblet', cell: 0, midWave: false }, TEST_DEFS),
    ).toBe('placeWall')
    expect(
      soundForEvent({ type: 'placed', plant: 1, kind: 'lancegrass', cell: 0, midWave: false }, TEST_DEFS),
    ).toBe('place')
    expect(
      soundForEvent(
        { type: 'grown', plant: 1, from: 'bramblet', into: 'coilvine', cell: 0, midWave: true },
        TEST_DEFS,
      ),
    ).toBe('grow')
    expect(soundForEvent(upgraded(2), TEST_DEFS)).toBe('upgrade')
    expect(soundForEvent({ type: 'sold', kind: 'gumweed', cell: 0, refund: 5 }, TEST_DEFS)).toBe('sell')
    expect(soundForEvent(reverted, TEST_DEFS)).toBe('undo')
    expect(soundForEvent(attack('lancegrass'), TEST_DEFS)).toBe('lance')
    expect(soundForEvent(attack('coilvine'), TEST_DEFS)).toBe('coil')
    expect(soundForEvent(attack('gumweed'), TEST_DEFS)).toBeNull()
    expect(soundForEvent(attack('bramblet'), TEST_DEFS)).toBeNull()
    expect(soundForEvent(hit(3, 1), TEST_DEFS)).toBe('hit')
    expect(soundForEvent(hit(1, 1), TEST_DEFS)).toBe('hitArmour')
    expect(soundForEvent(hit(1, 4), TEST_DEFS)).toBe('hitArmour')
    expect(soundForEvent(died, TEST_DEFS)).toBe('pop')
    expect(soundForEvent(bite, TEST_DEFS)).toBe('bite')
    const zone = { zone: 1, x: 0, y: 0, radius: 1, cells: [] }
    expect(soundForEvent({ type: 'bonusUsed', bonus: 'spray', ...zone }, TEST_DEFS)).toBe('spray')
    expect(soundForEvent({ type: 'bonusUsed', bonus: 'fire', ...zone }, TEST_DEFS)).toBe('fire')
    expect(soundForEvent({ type: 'waveStarted', wave: 0, rush: false, bonus: 0 }, TEST_DEFS)).toBe(
      'waveStart',
    )
    expect(soundForEvent({ type: 'waveCleared', wave: 0, bonus: 0, jar: 1 }, TEST_DEFS)).toBe('waveClear')
    expect(soundForEvent({ type: 'chargeGained', bonus: 'fire' }, TEST_DEFS)).toBe('charge')
    expect(soundForEvent({ type: 'won', bitesLeft: 2 }, TEST_DEFS)).toBe('win')
    expect(soundForEvent({ type: 'lost', wave: 3 }, TEST_DEFS)).toBe('lose')
    expect(soundForEvent({ type: 'rejected', command: 'place', reason: 'dew', x: 0, y: 0 }, TEST_DEFS)).toBe(
      'error',
    )
    expect(soundForEvent({ type: 'spawned', insect: 1, kind: 'ant', entrance: 0 }, TEST_DEFS)).toBeNull()
  })
})

describe('sounds follow the definitions of the world they come from', () => {
  // The shipping wall made an attacker and an attacker made a wall; fire made a cloud, spray a burn.
  const defs = structuredClone(TEST_DEFS) as GameDefs
  defs.plants.bramblet.wall = false
  defs.plants.lancegrass.wall = true
  defs.bonuses.fire.effect = { kind: 'cloud', radius: 2, duration: 4, dps: 5 }
  defs.bonuses.spray.effect = { kind: 'burn', cells: 5, duration: 4, dps: 5, ablazeDuration: 1, ablazeDps: 1 }
  const placed = (kind: 'bramblet' | 'lancegrass'): SimEvent => ({
    type: 'placed',
    plant: 1,
    kind,
    cell: 0,
    midWave: false,
  })
  const used = (bonus: 'spray' | 'fire'): SimEvent => ({
    type: 'bonusUsed',
    bonus,
    zone: 1,
    x: 0,
    y: 0,
    radius: 0,
    cells: [],
  })

  it('a plant is placed with the wall sound only where it is a wall', () => {
    expect(soundForEvent(placed('bramblet'), defs)).toBe('place')
    expect(soundForEvent(placed('lancegrass'), defs)).toBe('placeWall')
    const heard = eventsToSounds([placed('bramblet'), placed('lancegrass')], createEventSoundState(), 1, defs)
    expect(heard.requests.map((r) => r.id)).toEqual(['place', 'placeWall'])
  })

  it('a blow sounds like the attack the plant has there', () => {
    // A hedge that thrusts, a lance that whips round, a coil that only slows.
    const odd = structuredClone(TEST_DEFS) as GameDefs
    odd.plants.bramblet.tiers[0]!.attack = { kind: 'line', damage: 5, range: 2, interval: 1, maxTargets: 1 }
    odd.plants.lancegrass.tiers[0]!.attack = { kind: 'ring', damage: 5, interval: 1, targets: 2 }
    odd.plants.coilvine.tiers[0]!.attack = { kind: 'slow', radius: 1.5, factor: 0.5 }
    expect(soundForEvent(attack('bramblet'), odd)).toBe('lance')
    expect(soundForEvent(attack('lancegrass'), odd)).toBe('coil')
    expect(soundForEvent(attack('coilvine'), odd)).toBeNull()
    // and on the fixtures the hedge strikes nothing, so it is silent
    expect(soundForEvent(attack('bramblet'), TEST_DEFS)).toBeNull()
  })

  it('a blow sounds like the attack of the tier the plant struck at', () => {
    // A lance whose second tier whips round: only the tier the event names tells the two blows apart.
    const tiered = structuredClone(TEST_DEFS) as GameDefs
    tiered.plants.lancegrass.tiers[1]!.attack = { kind: 'ring', damage: 5, interval: 1, targets: 2 }
    expect(soundForEvent(attack('lancegrass', 1), tiered)).toBe('lance')
    expect(soundForEvent(attack('lancegrass', 2), tiered)).toBe('coil')
    expect(soundForEvent(attack('lancegrass', 3), tiered)).toBe('lance')
  })

  it('a blow at a tier the plant does not have is silent', () => {
    // the wall has one tier; no plant has a tier 0, a fourth tier or a fractional one
    expect(soundForEvent(attack('bramblet', 2), TEST_DEFS)).toBeNull()
    expect(soundForEvent(attack('lancegrass', 0), TEST_DEFS)).toBeNull()
    expect(soundForEvent(attack('lancegrass', 4), TEST_DEFS)).toBeNull()
    expect(soundForEvent(attack('lancegrass', 1.5), TEST_DEFS)).toBeNull()
    expect(soundForEvent(attack('lancegrass', NaN), TEST_DEFS)).toBeNull()
  })

  it('a name every object carries is no plant and no bonus: silent or plain, never a throw', () => {
    // defs.plants.toString is an inherited function, not a plant; the sim's attackOf says the same
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      const blow = { ...attack('lancegrass'), kind: name } as unknown as SimEvent
      expect(soundForEvent(blow, TEST_DEFS), name).toBeNull()
      const planted = { ...placed('lancegrass'), kind: name } as unknown as SimEvent
      expect(soundForEvent(planted, TEST_DEFS), name).toBe('place')
      const bonus = { ...used('fire'), bonus: name } as unknown as SimEvent
      expect(soundForEvent(bonus, TEST_DEFS), name).toBe('spray')
    }
  })

  it('a plant definition without tiers is silent when it strikes, not a throw', () => {
    const stale = structuredClone(TEST_DEFS) as GameDefs
    delete (stale.plants.lancegrass as { tiers?: unknown }).tiers
    expect(soundForEvent(attack('lancegrass'), stale)).toBeNull()
  })

  it('a bonus sounds like the effect it has there', () => {
    expect(soundForEvent(used('fire'), defs)).toBe('spray')
    expect(soundForEvent(used('spray'), defs)).toBe('fire')
  })
})

describe('eventsToSounds', () => {
  it('does not mutate the state it is given', () => {
    const state = createEventSoundState()
    const snapshot = structuredClone(state)
    eventsToSounds([died, hit(2, 0), bite], state, 5, TEST_DEFS)
    expect(state).toEqual(snapshot)
  })

  it('plays one of the same id per batch and per 40 ms', () => {
    expect(ids([died, died, died])).toEqual(['pop'])
    let state = eventsToSounds([hit(2, 0)], createEventSoundState(), 1, TEST_DEFS).state
    expect(eventsToSounds([hit(2, 0)], state, 1.03, TEST_DEFS).requests).toEqual([])
    state = eventsToSounds([hit(2, 0)], state, 1.03, TEST_DEFS).state
    expect(eventsToSounds([hit(2, 0)], state, 1.041, TEST_DEFS).requests.map((r) => r.id)).toEqual(['hit'])
  })

  it('never drops bite, win, lose or waveStart', () => {
    const waveStart: SimEvent = { type: 'waveStarted', wave: 1, rush: true, bonus: 5 }
    expect(ids([bite, bite, bite])).toEqual(['bite', 'bite', 'bite'])
    expect(ids([waveStart, waveStart])).toEqual(['waveStart', 'waveStart'])
    const s = eventsToSounds([{ type: 'won', bitesLeft: 1 }], createEventSoundState(), 1, TEST_DEFS).state
    expect(eventsToSounds([{ type: 'won', bitesLeft: 1 }], s, 1.001, TEST_DEFS).requests).toHaveLength(1)
  })

  it('caps a batch at 6, cutting swarm sounds first and keeping protected ones', () => {
    const many: SimEvent[] = [
      died,
      hit(3, 0),
      hit(1, 2),
      attack('lancegrass'),
      attack('coilvine'),
      { type: 'sold', kind: 'gumweed', cell: 0, refund: 5 },
      { type: 'chargeGained', bonus: 'spray' },
      { type: 'rejected', command: 'place', reason: 'dew', x: 0, y: 0 },
      bite,
      { type: 'lost', wave: 2 },
    ]
    const out = ids(many)
    expect(out).toHaveLength(BATCH_CAP)
    expect(out).toEqual(['lance', 'coil', 'sell', 'charge', 'bite', 'lose'])
    // with no protected sounds, swarm sounds fill what non-swarm ones leave
    expect(ids(many.slice(0, 7))).toEqual(['pop', 'hit', 'lance', 'coil', 'sell', 'charge'])
  })

  it('raises pop pitch one scale step per streak kill, up to 8, then resets after a pause', () => {
    let state: EventSoundState = createEventSoundState()
    const pitches: number[] = []
    for (let i = 0; i < 11; i++) {
      const r = eventsToSounds([died], state, 1 + i * 0.3, TEST_DEFS)
      state = r.state
      pitches.push(r.requests[0]?.pitch ?? NaN)
    }
    expect(pitches.slice(0, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(stepRatio))
    expect(pitches[9]).toBe(stepRatio(STREAK_MAX))
    expect(pitches[10]).toBe(stepRatio(STREAK_MAX))
    // exactly 0.5 s still continues the streak; a longer gap resets it
    const atEdge = eventsToSounds([died], state, 1 + 10 * 0.3 + 0.5, TEST_DEFS)
    expect(atEdge.state.streak).toBe(STREAK_MAX)
    const after = eventsToSounds([died], atEdge.state, 1 + 10 * 0.3 + 0.5 + 0.51, TEST_DEFS)
    expect(after.requests[0]?.pitch).toBe(1)
    expect(after.state.streak).toBe(0)
  })

  it('raises the upgrade sound one scale step for tier 3', () => {
    expect(upgradePitch(2)).toBe(1)
    expect(upgradePitch(3)).toBe(stepRatio(1))
    expect(upgradePitch(Number.NaN)).toBe(1)
    const pitchOf = (tier: number) =>
      eventsToSounds([upgraded(tier)], createEventSoundState(), 1, TEST_DEFS).requests[0]?.pitch
    expect(pitchOf(2)).toBe(1)
    expect(pitchOf(3)).toBe(stepRatio(1))
  })

  it('an undo is heard as one, whatever the plant goes back to', () => {
    const r = eventsToSounds([reverted], createEventSoundState(), 1, TEST_DEFS)
    expect(r.requests).toEqual([{ id: 'undo', pitch: 1, volume: 1 }])
  })

  it('gives non-pop sounds a neutral pitch and full volume', () => {
    const r = eventsToSounds([hit(2, 0), bite], createEventSoundState(), 0, TEST_DEFS)
    for (const req of r.requests) {
      expect(req.pitch).toBe(1)
      expect(req.volume).toBe(1)
    }
  })
})
