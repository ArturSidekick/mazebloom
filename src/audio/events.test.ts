import { describe, expect, it } from 'vitest'
import type { SimEvent } from '../sim/types.ts'
import {
  BATCH_CAP,
  createEventSoundState,
  eventsToSounds,
  soundForEvent,
  STREAK_MAX,
  type EventSoundState,
} from './events.ts'
import { stepRatio } from './scale.ts'

const died: SimEvent = { type: 'died', insect: 1, kind: 'ant', x: 0, y: 0, bounty: 1, source: 'plant' }
const hit = (damage: number, blocked: number): SimEvent => ({
  type: 'hit',
  insect: 1,
  x: 0,
  y: 0,
  damage,
  blocked,
})
const attack = (kind: 'lancegrass' | 'coilvine' | 'bramblet' | 'gumweed'): SimEvent => ({
  type: 'attack',
  plant: 1,
  kind,
  cell: 0,
  arm: 0,
  reach: 1,
  targets: [1],
})
const bite: SimEvent = { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 3 }

function ids(events: SimEvent[], state = createEventSoundState(), now = 10) {
  return eventsToSounds(events, state, now).requests.map((r) => r.id)
}

describe('soundForEvent', () => {
  it('maps every event kind', () => {
    expect(soundForEvent({ type: 'placed', plant: 1, kind: 'bramblet', cell: 0, midWave: false })).toBe(
      'placeWall',
    )
    expect(soundForEvent({ type: 'placed', plant: 1, kind: 'lancegrass', cell: 0, midWave: false })).toBe(
      'place',
    )
    expect(
      soundForEvent({ type: 'grown', plant: 1, from: 'bramblet', into: 'coilvine', cell: 0, midWave: true }),
    ).toBe('grow')
    expect(soundForEvent({ type: 'sold', kind: 'gumweed', cell: 0, refund: 5 })).toBe('sell')
    expect(soundForEvent(attack('lancegrass'))).toBe('lance')
    expect(soundForEvent(attack('coilvine'))).toBe('coil')
    expect(soundForEvent(attack('gumweed'))).toBeNull()
    expect(soundForEvent(attack('bramblet'))).toBeNull()
    expect(soundForEvent(hit(3, 1))).toBe('hit')
    expect(soundForEvent(hit(1, 1))).toBe('hitArmour')
    expect(soundForEvent(hit(1, 4))).toBe('hitArmour')
    expect(soundForEvent(died)).toBe('pop')
    expect(soundForEvent(bite)).toBe('bite')
    const zone = { zone: 1, x: 0, y: 0, radius: 1, cells: [] }
    expect(soundForEvent({ type: 'bonusUsed', bonus: 'spray', ...zone })).toBe('spray')
    expect(soundForEvent({ type: 'bonusUsed', bonus: 'fire', ...zone })).toBe('fire')
    expect(soundForEvent({ type: 'waveStarted', wave: 0, rush: false, bonus: 0 })).toBe('waveStart')
    expect(soundForEvent({ type: 'waveCleared', wave: 0, bonus: 0, jar: 1 })).toBe('waveClear')
    expect(soundForEvent({ type: 'chargeGained', bonus: 'fire' })).toBe('charge')
    expect(soundForEvent({ type: 'won', bitesLeft: 2 })).toBe('win')
    expect(soundForEvent({ type: 'lost', wave: 3 })).toBe('lose')
    expect(soundForEvent({ type: 'rejected', command: 'place', reason: 'dew', x: 0, y: 0 })).toBe('error')
    expect(soundForEvent({ type: 'spawned', insect: 1, kind: 'ant', entrance: 0 })).toBeNull()
  })
})

describe('eventsToSounds', () => {
  it('does not mutate the state it is given', () => {
    const state = createEventSoundState()
    const snapshot = structuredClone(state)
    eventsToSounds([died, hit(2, 0), bite], state, 5)
    expect(state).toEqual(snapshot)
  })

  it('plays one of the same id per batch and per 40 ms', () => {
    expect(ids([died, died, died])).toEqual(['pop'])
    let state = eventsToSounds([hit(2, 0)], createEventSoundState(), 1).state
    expect(eventsToSounds([hit(2, 0)], state, 1.03).requests).toEqual([])
    state = eventsToSounds([hit(2, 0)], state, 1.03).state
    expect(eventsToSounds([hit(2, 0)], state, 1.041).requests.map((r) => r.id)).toEqual(['hit'])
  })

  it('never drops bite, win, lose or waveStart', () => {
    const waveStart: SimEvent = { type: 'waveStarted', wave: 1, rush: true, bonus: 5 }
    expect(ids([bite, bite, bite])).toEqual(['bite', 'bite', 'bite'])
    expect(ids([waveStart, waveStart])).toEqual(['waveStart', 'waveStart'])
    const s = eventsToSounds([{ type: 'won', bitesLeft: 1 }], createEventSoundState(), 1).state
    expect(eventsToSounds([{ type: 'won', bitesLeft: 1 }], s, 1.001).requests).toHaveLength(1)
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
      const r = eventsToSounds([died], state, 1 + i * 0.3)
      state = r.state
      pitches.push(r.requests[0]?.pitch ?? NaN)
    }
    expect(pitches.slice(0, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(stepRatio))
    expect(pitches[9]).toBe(stepRatio(STREAK_MAX))
    expect(pitches[10]).toBe(stepRatio(STREAK_MAX))
    // exactly 0.5 s still continues the streak; a longer gap resets it
    const atEdge = eventsToSounds([died], state, 1 + 10 * 0.3 + 0.5)
    expect(atEdge.state.streak).toBe(STREAK_MAX)
    const after = eventsToSounds([died], atEdge.state, 1 + 10 * 0.3 + 0.5 + 0.51)
    expect(after.requests[0]?.pitch).toBe(1)
    expect(after.state.streak).toBe(0)
  })

  it('gives non-pop sounds a neutral pitch and full volume', () => {
    const r = eventsToSounds([hit(2, 0), bite], createEventSoundState(), 0)
    for (const req of r.requests) {
      expect(req.pitch).toBe(1)
      expect(req.volume).toBe(1)
    }
  })
})
