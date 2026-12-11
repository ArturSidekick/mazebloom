import { describe, expect, it } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { BonusId, GameDefs, InsectId, PlantAttack, PlantId, SimEvent } from '../sim/types.ts'
import {
  BATCH_CAP,
  createEventSoundState,
  eventsToSounds,
  LIMP_PITCH,
  RATE_LIMIT_S,
  rateLimitOf,
  soundForEvent,
  soundsForEvent,
  STREAK_MAX,
  trackDashers,
  upgradePitch,
  VOLLEY_GAP_S,
  type EventSoundState,
} from './events.ts'
import { stepRatio, stepSemitones } from './scale.ts'
import { RECIPES } from './sounds.ts'
import type { SoundId } from './types.ts'

const died: SimEvent = { type: 'died', insect: 1, kind: 'ant', x: 0, y: 0, bounty: 1, source: 'plant' }
const hit = (damage: number, blocked: number, limp = false): SimEvent => ({
  type: 'hit',
  insect: 1,
  plant: 1,
  x: 0,
  y: 0,
  damage,
  blocked,
  limp,
})
const attack = (kind: PlantId, tier = 1, travel = 0): SimEvent => ({
  type: 'attack',
  plant: 1,
  kind,
  tier,
  cell: 0,
  arm: 0,
  reach: 1,
  targets: travel > 0 ? [] : [1],
  x: 0.5,
  y: 0.5,
  shot: travel > 0 ? 1 : -1,
  travel,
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
    const zone = { zone: 1, x: 0, y: 0, radius: 1, cells: [], plants: [], cured: [] }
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
    plants: [],
    cured: [],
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

describe('the shot and burr plants', () => {
  const burst: SimEvent = {
    type: 'burst',
    plant: 1,
    kind: 'scatterpod',
    shot: 1,
    x: 4.5,
    y: 2.5,
    radius: 1,
    targets: [1, 2],
  }
  const burred: SimEvent = { type: 'burred', insect: 1, plant: 2, perCell: 1, hops: 0, cells: 16 }
  const dropped: SimEvent = { type: 'burrDropped', insect: 1, x: 3, y: 2 }
  const hopped: SimEvent = {
    type: 'burrHopped',
    from: 1,
    to: 2,
    x0: 3,
    y0: 2,
    x1: 4,
    y1: 2,
    perCell: 1,
    hops: 1,
  }
  /** A world whose `kind` fights at every tier with this shot. */
  const withShot = (kind: PlantId, shot: Partial<Extract<PlantAttack, { kind: 'shot' }>>): GameDefs => {
    const defs = structuredClone(TEST_DEFS) as GameDefs
    for (const tier of defs.plants[kind].tiers) {
      tier.attack = {
        kind: 'shot',
        minRange: 0,
        maxRange: 3,
        damage: 5,
        interval: 1,
        target: 'toughest',
        wallsBlock: true,
        ...shot,
      }
    }
    return defs
  }

  it('each new event speaks with its sound, at every tier, and the silent ones stay silent', () => {
    for (const tier of [1, 2, 3]) {
      expect(soundForEvent(attack('scatterpod', tier, 36), TEST_DEFS), `pod ${tier}`).toBe('pod')
      expect(soundForEvent(attack('arrowleaf', tier), TEST_DEFS), `dart ${tier}`).toBe('dart')
      expect(soundForEvent(attack('duskbloom', tier), TEST_DEFS), `sting ${tier}`).toBe('sting')
      // a burr plant's blow is heard when the burr sticks, once per insect burred
      expect(soundForEvent(attack('hitchburr', tier), TEST_DEFS), `burr plant ${tier}`).toBeNull()
    }
    expect(soundForEvent(burst, TEST_DEFS)).toBe('podBurst')
    expect(soundForEvent(burred, TEST_DEFS)).toBe('burr')
    expect(soundForEvent(hopped, TEST_DEFS)).toBe('burrHop')
    expect(soundForEvent(dropped, TEST_DEFS)).toBeNull()
  })

  it('a shot sounds like its shape: what flies is flung, a hollow band darts, a full one stings', () => {
    // The sniper given a band that starts at its foot stings; the finisher given a hollow one darts.
    expect(soundForEvent(attack('arrowleaf'), withShot('arrowleaf', { minRange: 0 }))).toBe('sting')
    expect(soundForEvent(attack('duskbloom'), withShot('duskbloom', { minRange: 2 }))).toBe('dart')
    // A lance that shoots is heard as the shot it fires, not as a thrust.
    expect(soundForEvent(attack('lancegrass'), withShot('lancegrass', { minRange: 2 }))).toBe('dart')
    // What the event says flew is a fling, whatever the band; with no flight a mortar's band decides.
    const lobbed = withShot('arrowleaf', { minRange: 3, travel: 0.5 })
    expect(soundForEvent(attack('arrowleaf', 1, 30), lobbed)).toBe('pod')
    expect(soundForEvent(attack('duskbloom', 1, 30), TEST_DEFS)).toBe('pod')
  })

  it('how far a shot lands does not make it a dart: a band from the plant stings at any distance', () => {
    // The fixture finisher strikes at the insect's centre, which can be past whole cells of its band.
    // The attack helper's plant stands on (0, 0), centre (0.5, 0.5).
    type Attack = Extract<SimEvent, { type: 'attack' }>
    const landing = (e: SimEvent, x: number, y: number): SimEvent => ({ ...(e as Attack), x, y })
    expect(soundForEvent(landing(attack('duskbloom', 3), 0.5 + 2.6, 0.5), TEST_DEFS)).toBe('sting')
    expect(soundForEvent(landing(attack('arrowleaf', 1), 0.5, 0.5 + 1.2), TEST_DEFS)).toBe('dart')
  })

  it('a shot that bursts where it is fired is heard by its burst alone', () => {
    // No flight and a splash: the 'burst' of the same tick speaks, the attack does not speak twice.
    const instant = withShot('scatterpod', { minRange: 2, splash: 1, maxTargets: 4 })
    expect(soundForEvent(attack('scatterpod'), instant)).toBeNull()
    const heard = eventsToSounds(
      [attack('scatterpod'), burst, hit(5, 0)],
      createEventSoundState(),
      1,
      instant,
    )
    expect(heard.requests.map((r) => r.id)).toEqual(['podBurst', 'hit'])
  })

  it('a hit on a limping insect is raised a major third, armoured or not', () => {
    expect(stepSemitones(2), 'two scale steps are a major third').toBe(4)
    expect(LIMP_PITCH).toBe(stepRatio(2))
    expect(LIMP_PITCH).toBeCloseTo(2 ** (4 / 12), 12)
    const pitchOf = (e: SimEvent) => eventsToSounds([e], createEventSoundState(), 1, TEST_DEFS).requests[0]
    expect(pitchOf(hit(6, 0, true))).toEqual({ id: 'hit', pitch: LIMP_PITCH, volume: 1 })
    expect(pitchOf(hit(1, 3, true))).toEqual({ id: 'hitArmour', pitch: LIMP_PITCH, volume: 1 })
    expect(pitchOf(hit(6, 0, false))).toEqual({ id: 'hit', pitch: 1, volume: 1 })
    expect(pitchOf(hit(1, 3, false))).toEqual({ id: 'hitArmour', pitch: 1, volume: 1 })
    // A batch holds one hit: when a plain blow took the slot, the finishing blow behind it on the same
    // tick still raises it, so a limp hit is never heard as an ordinary one for coming second.
    const both = (first: SimEvent, second: SimEvent) =>
      eventsToSounds([first, second], createEventSoundState(), 1, TEST_DEFS).requests
    expect(both(hit(6, 0, false), hit(6, 0, true))).toEqual([{ id: 'hit', pitch: LIMP_PITCH, volume: 1 }])
    expect(both(hit(6, 0, true), hit(6, 0, false))).toEqual([{ id: 'hit', pitch: LIMP_PITCH, volume: 1 }])
    expect(both(hit(1, 3, false), hit(1, 3, true))).toEqual([
      { id: 'hitArmour', pitch: LIMP_PITCH, volume: 1 },
    ])
    // a hit from a log older than the field is an ordinary blow
    const { limp: _limp, ...old } = hit(6, 0, true) as Extract<SimEvent, { type: 'hit' }>
    expect(pitchOf(old as SimEvent)?.pitch).toBe(1)
  })

  it('a finishing blow a frame after a plain one is still heard, raised: the hit limit does not eat it', () => {
    // Regression: a plain hit on one frame used to silence the limp hit on the next (17 ms < 40 ms).
    const frame = 1 / 60
    for (const [damage, blocked, id] of [
      [6, 0, 'hit'],
      [1, 3, 'hitArmour'],
    ] as const) {
      const plain = eventsToSounds([hit(damage, blocked)], createEventSoundState(), 1, TEST_DEFS)
      const limp = eventsToSounds([hit(damage, blocked, true)], plain.state, 1 + frame, TEST_DEFS)
      expect(limp.requests, id).toEqual([{ id, pitch: LIMP_PITCH, volume: 1 }])
      // A raised hit counts for the plain limit, so the two streams together are no denser than one
      expect(
        eventsToSounds([hit(damage, blocked)], limp.state, 1 + 2 * frame, TEST_DEFS).requests,
        id,
      ).toEqual([])
      // and finishing blows are held to the common limit among themselves
      expect(
        eventsToSounds([hit(damage, blocked, true)], limp.state, 1 + 2 * frame, TEST_DEFS).requests,
        id,
      ).toEqual([])
      const later = 1 + frame + RATE_LIMIT_S
      expect(eventsToSounds([hit(damage, blocked, true)], limp.state, later, TEST_DEFS).requests, id).toEqual(
        [{ id, pitch: LIMP_PITCH, volume: 1 }],
      )
    }
  })

  it('a hit raised within its batch counts as a finishing blow heard, so the next frame does not raise again', () => {
    const batch = eventsToSounds([hit(6, 0), hit(6, 0, true)], createEventSoundState(), 1, TEST_DEFS)
    expect(batch.requests).toEqual([{ id: 'hit', pitch: LIMP_PITCH, volume: 1 }])
    expect(eventsToSounds([hit(6, 0, true)], batch.state, 1 + 1 / 60, TEST_DEFS).requests).toEqual([])
  })

  it('a fresh state forgets the finishing blows heard (what reset() clears)', () => {
    const state = eventsToSounds([hit(6, 0, true)], createEventSoundState(), 1, TEST_DEFS).state
    expect(eventsToSounds([hit(6, 0, true)], state, 1.01, TEST_DEFS).requests).toEqual([])
    expect(eventsToSounds([hit(6, 0, true)], createEventSoundState(), 1.01, TEST_DEFS).requests).toEqual([
      { id: 'hit', pitch: LIMP_PITCH, volume: 1 },
    ])
  })

  /** The event that asks for each volley sound. */
  const volleyEvent: Record<string, SimEvent> = {
    pod: attack('scatterpod', 1, 36),
    podBurst: burst,
    dart: attack('arrowleaf'),
    sting: attack('duskbloom'),
    burr: burred,
    burrHop: hopped,
  }

  it('a volley sent one batch a frame is held to one sound per its own gap, longer than the common one', () => {
    const volleyIds = Object.keys(VOLLEY_GAP_S) as SoundId[]
    expect(volleyIds.sort()).toEqual(['burr', 'burrHop', 'dart', 'pod', 'podBurst', 'sting'])
    for (const id of volleyIds) {
      const gap = rateLimitOf(id)
      expect(gap, id).toBeGreaterThan(RATE_LIMIT_S)
      const e = volleyEvent[id]!
      expect(soundForEvent(e, TEST_DEFS), id).toBe(id)
      // one second of a field firing this sound on every frame
      let state = createEventSoundState()
      const heardAt: number[] = []
      for (let frame = 0; frame < 60; frame++) {
        const now = 1 + frame / 60
        const r = eventsToSounds([e, e], state, now, TEST_DEFS)
        state = r.state
        if (r.requests.length > 0) heardAt.push(now)
        expect(r.requests.length, `${id}: once per batch`).toBeLessThanOrEqual(1)
      }
      for (let i = 1; i < heardAt.length; i++) {
        expect(heardAt[i]! - heardAt[i - 1]!, `${id}: gap`).toBeGreaterThanOrEqual(gap - 1e-9)
      }
      expect(heardAt.length, id).toBeLessThanOrEqual(Math.floor(1 / gap) + 1)
      // and the volley is still heard: the first frame plays, and so does a frame a gap later
      expect(heardAt[0], id).toBe(1)
      expect(heardAt.length, id).toBeGreaterThanOrEqual(Math.floor(1 / (gap + 1 / 60)))
    }
  })

  it('a volley sound never runs into the next of its kind: its gap is at least its own length', () => {
    for (const [id, gap] of Object.entries(VOLLEY_GAP_S) as [SoundId, number][]) {
      expect(gap, id).toBeGreaterThanOrEqual(RECIPES[id].duration)
    }
  })

  it('other sounds keep the common limit', () => {
    for (const id of ['hit', 'hitArmour', 'pop', 'lance', 'coil'] as const)
      expect(rateLimitOf(id)).toBe(RATE_LIMIT_S)
  })

  it('a fresh state hears a volley sound at once: the gaps are part of what reset() clears', () => {
    let state = eventsToSounds([burred], createEventSoundState(), 1, TEST_DEFS).state
    expect(eventsToSounds([burred], state, 1.01, TEST_DEFS).requests).toEqual([])
    state = createEventSoundState()
    expect(eventsToSounds([burred], state, 1.01, TEST_DEFS).requests.map((r) => r.id)).toEqual(['burr'])
  })

  it('over the cap, burrs, stings and bursts are cut with the swarm, before flings, darts and hops', () => {
    const batch: SimEvent[] = [
      burred,
      attack('duskbloom'),
      burst,
      attack('scatterpod', 1, 36),
      attack('arrowleaf'),
      hopped,
      { type: 'sold', kind: 'gumweed', cell: 0, refund: 5 },
      { type: 'chargeGained', bonus: 'spray' },
    ]
    expect(ids(batch)).toEqual(['burr', 'pod', 'dart', 'burrHop', 'sell', 'charge'])
    // with a bite in the batch the bite stays and one more swarm sound goes
    expect(ids([...batch, bite])).toEqual(['pod', 'dart', 'burrHop', 'sell', 'charge', 'bite'])
  })

  it('a pod that lands on four bugs is one burst and one hit, and a kill pops', () => {
    expect(ids([burst, hit(22, 0), hit(22, 0), hit(22, 2), hit(22, 0), died])).toEqual([
      'podBurst',
      'hit',
      'pop',
    ])
  })
})

describe('the ground insects and the three bonuses of slice 2', () => {
  const used = (bonus: BonusId, plants: number[] = [], cured: number[] = []): SimEvent => ({
    type: 'bonusUsed',
    bonus,
    zone: -1,
    x: 2,
    y: 2,
    radius: 1,
    cells: [],
    plants,
    cured,
  })
  const wilted = (cause: 'snip' | 'stench', plant = 1): SimEvent => ({
    type: 'wilted',
    plant,
    cell: plant,
    ticks: 240,
    cause,
    insect: 3,
  })
  const stench: SimEvent = { type: 'stench', insect: 3, x: 2, y: 2, radius: 1.5, plants: [1, 2] }
  const dashStarted = (insect: number): SimEvent => ({
    type: 'dashStarted',
    insect,
    x: 1.5,
    y: 2.5,
    heading: 1,
    cells: 6,
  })
  const dashEnded = (insect: number): SimEvent => ({ type: 'dashEnded', insect, x: 7.5, y: 2.5 })
  const strike: SimEvent = {
    type: 'strike',
    bonus: 'whistle',
    insect: 4,
    kind: 'rhino',
    x: 3,
    y: 2,
    damage: 250,
  }
  const diedOf = (insect: number, kind: InsectId): SimEvent => ({
    type: 'died',
    insect,
    kind,
    x: 0,
    y: 0,
    bounty: 1,
    source: 'plant',
  })
  const spawned = (kind: InsectId): SimEvent => ({ type: 'spawned', insect: 4, kind, entrance: 0 })
  const bitBy = (insect: number): SimEvent => ({
    type: 'bite',
    insect,
    kind: 'rhino',
    bites: 10,
    bitesLeft: 5,
  })

  it('each new event speaks with its sound, as presentation.md maps it', () => {
    expect(soundForEvent(wilted('snip'), TEST_DEFS)).toBe('snip')
    expect(soundForEvent(stench, TEST_DEFS)).toBe('stench')
    expect(soundForEvent(dashStarted(4), TEST_DEFS)).toBe('dash')
    expect(soundForEvent(dashEnded(4), TEST_DEFS)).toBe('dashEnd')
    expect(soundForEvent(strike, TEST_DEFS)).toBe('peck')
    expect(soundForEvent(used('can'), TEST_DEFS)).toBe('can')
    expect(soundForEvent(used('tea'), TEST_DEFS)).toBe('tea')
    expect(soundForEvent(used('whistle'), TEST_DEFS)).toBe('whistle')
    // the MVP bonuses keep theirs
    expect(soundForEvent(used('spray'), TEST_DEFS)).toBe('spray')
    expect(soundForEvent(used('fire'), TEST_DEFS)).toBe('fire')
  })

  it('a plant wilted by a stench is silent: the stench speaks once for every plant it wilts', () => {
    expect(soundForEvent(wilted('stench'), TEST_DEFS)).toBeNull()
    expect(ids([diedOf(3, 'stink'), stench, wilted('stench', 1), wilted('stench', 2)])).toEqual([
      'pop',
      'stench',
    ])
  })

  it('a bonus sounds like its effect on the world it is dropped in, whatever it is called', () => {
    const swapped = structuredClone(TEST_DEFS) as GameDefs
    const can = swapped.bonuses.can.effect
    swapped.bonuses.can.effect = swapped.bonuses.whistle.effect
    swapped.bonuses.whistle.effect = swapped.bonuses.tea.effect
    swapped.bonuses.tea.effect = can
    expect(soundForEvent(used('can'), swapped)).toBe('whistle')
    expect(soundForEvent(used('whistle'), swapped)).toBe('tea')
    expect(soundForEvent(used('tea'), swapped)).toBe('can')
  })

  it('Compost Tea that ends a wilt is poured, then perks up: once, however many plants it cured', () => {
    expect(soundsForEvent(used('tea', [1, 2, 3]), TEST_DEFS)).toEqual(['tea'])
    expect(soundsForEvent(used('tea', [1, 2, 3], [2]), TEST_DEFS)).toEqual(['tea', 'perkUp'])
    expect(soundsForEvent(used('tea', [1, 2, 3], [1, 2, 3]), TEST_DEFS)).toEqual(['tea', 'perkUp'])
    expect(ids([used('tea', [1, 2], [1, 2])])).toEqual(['tea', 'perkUp'])
    // only a haste cures: another bonus that somehow lists cured plants is heard as itself alone
    expect(soundsForEvent(used('can', [], [1]), TEST_DEFS)).toEqual(['can'])
    // an event from an older log, without the field, cured nothing
    const { cured: _cured, ...old } = used('tea', [1]) as Extract<SimEvent, { type: 'bonusUsed' }>
    expect(soundsForEvent(old as SimEvent, TEST_DEFS)).toEqual(['tea'])
  })

  it('a boss is announced as it walks on and falls with its own sound; other bugs walk on silently and pop', () => {
    expect(TEST_DEFS.insects.rhino.boss).toBe(true)
    expect(soundForEvent(spawned('rhino'), TEST_DEFS)).toBe('bossArrive')
    expect(soundForEvent(diedOf(4, 'rhino'), TEST_DEFS)).toBe('bossFall')
    for (const kind of ['ant', 'leafcutter', 'nurse', 'stink'] as const) {
      expect(TEST_DEFS.insects[kind].boss, kind).toBe(false)
      expect(soundForEvent(spawned(kind), TEST_DEFS), kind).toBeNull()
      expect(soundForEvent(diedOf(4, kind), TEST_DEFS), kind).toBe('pop')
    }
    // by the world's definitions: an ant made a boss is announced, the beetle made plain is not
    const swapped = structuredClone(TEST_DEFS) as GameDefs
    swapped.insects.ant.boss = true
    swapped.insects.rhino.boss = false
    expect(soundForEvent(spawned('ant'), swapped)).toBe('bossArrive')
    expect(soundForEvent(diedOf(4, 'rhino'), swapped)).toBe('pop')
    // a name every object carries is no boss, and never a throw
    const odd = { ...spawned('rhino'), kind: 'constructor' } as unknown as SimEvent
    expect(soundForEvent(odd, TEST_DEFS)).toBeNull()
  })

  it('a boss falling does not climb the kill streak or take a pop away', () => {
    const first = eventsToSounds([died], createEventSoundState(), 1, TEST_DEFS)
    const boss = eventsToSounds([diedOf(4, 'rhino'), died], first.state, 1.1, TEST_DEFS)
    expect(boss.requests).toEqual([
      { id: 'bossFall', pitch: 1, volume: 1 },
      { id: 'pop', pitch: stepRatio(1), volume: 1 },
    ])
  })

  it('the boss sounds and the whistle are never rate-limited or cut', () => {
    const swarm = Array.from({ length: 8 }, () => [hit(3, 0), died, { ...hit(1, 2) }]).flat()
    const batch = [spawned('rhino'), ...swarm, used('whistle'), diedOf(4, 'rhino'), diedOf(5, 'rhino')]
    const heard = ids(batch)
    expect(heard.filter((id) => id === 'bossArrive')).toHaveLength(1)
    expect(heard.filter((id) => id === 'whistle')).toHaveLength(1)
    // two bosses falling on one tick are two falls
    expect(heard.filter((id) => id === 'bossFall')).toHaveLength(2)
    // and a frame later the same sounds are heard again, with no gap
    const state = eventsToSounds(
      [spawned('rhino'), used('whistle')],
      createEventSoundState(),
      1,
      TEST_DEFS,
    ).state
    expect(
      eventsToSounds([spawned('rhino'), used('whistle')], state, 1.001, TEST_DEFS).requests.map((r) => r.id),
    ).toEqual(['bossArrive', 'whistle'])
  })

  it('the whistle and its peck are heard at once, with the bug it kills: the blow lands on the tick', () => {
    // A strike that kills is paid for in step h of the same tick, so its 'died' comes in this batch.
    const batch = [used('whistle'), strike, diedOf(4, 'ant')]
    expect(eventsToSounds(batch, createEventSoundState(), 1, TEST_DEFS).requests).toEqual([
      { id: 'whistle', pitch: 1, volume: 1 },
      { id: 'peck', pitch: 1, volume: 1 },
      { id: 'pop', pitch: 1, volume: 1 },
    ])
    expect(ids([used('whistle'), strike, diedOf(4, 'rhino')])).toEqual(['whistle', 'peck', 'bossFall'])
  })

  it('the new sounds keep the common rate limit, and none is a volley sound', () => {
    for (const id of ['snip', 'stench', 'dash', 'dashEnd', 'can', 'tea', 'perkUp', 'peck'] as const) {
      expect(rateLimitOf(id), id).toBe(RATE_LIMIT_S)
      expect(VOLLEY_GAP_S[id], id).toBeUndefined()
    }
    // two snips 30 ms apart are one sound, 50 ms apart two
    const once = eventsToSounds([wilted('snip')], createEventSoundState(), 1, TEST_DEFS)
    expect(eventsToSounds([wilted('snip')], once.state, 1.03, TEST_DEFS).requests).toEqual([])
    expect(eventsToSounds([wilted('snip')], once.state, 1.05, TEST_DEFS).requests.map((r) => r.id)).toEqual([
      'snip',
    ])
  })

  describe('trackDashers: who is dashing, so the rumble runs from a dash to its end', () => {
    it('a dash starts on dashStarted and ends on dashEnded', () => {
      expect(trackDashers([], [dashStarted(4)])).toEqual([4])
      expect(trackDashers([4], [dashEnded(4)])).toEqual([])
      // a start and its end in one batch: nothing left running
      expect(trackDashers([], [dashStarted(4), dashEnded(4)])).toEqual([])
      // an end and a new start in one batch: still running
      expect(trackDashers([4], [dashEnded(4), dashStarted(4)])).toEqual([4])
    })

    it('ends with the dasher when it dies or bites, which send no dashEnded (rules.md row 96)', () => {
      expect(trackDashers([4], [diedOf(4, 'rhino')])).toEqual([])
      expect(trackDashers([4], [bitBy(4)])).toEqual([])
      // another insect dying or biting ends nobody's dash
      expect(trackDashers([4], [diedOf(5, 'ant'), bitBy(6)])).toEqual([4])
    })

    it('every dash ends when the level is won or lost', () => {
      expect(trackDashers([4, 7], [{ type: 'won', bitesLeft: 3 }])).toEqual([])
      expect(trackDashers([4, 7], [{ type: 'lost', wave: 2 }])).toEqual([])
    })

    it('two dashers are followed apart; one dashStarted twice is one dash', () => {
      let now = trackDashers([], [dashStarted(4), dashStarted(7), dashStarted(4)])
      expect(now).toEqual([4, 7])
      now = trackDashers(now, [dashEnded(4)])
      expect(now).toEqual([7])
      expect(trackDashers(now, [dashEnded(7)])).toEqual([])
    })

    it('does not change the list it is given, and ignores every other event', () => {
      const before = [4]
      const others: SimEvent[] = [
        hit(3, 0),
        stench,
        wilted('snip'),
        strike,
        used('whistle'),
        spawned('rhino'),
      ]
      expect(trackDashers(before, others)).toEqual([4])
      trackDashers(before, [dashEnded(4)])
      expect(before).toEqual([4])
    })

    it('is followed apart from the rate limit: a dash that ends under a muted dashEnd still ends', () => {
      // the second dashEnded is rate-limited as a sound, but the dash it ends is over all the same
      const first = eventsToSounds([dashEnded(4)], createEventSoundState(), 1, TEST_DEFS)
      expect(eventsToSounds([dashEnded(7)], first.state, 1.01, TEST_DEFS).requests).toEqual([])
      expect(trackDashers([7], [dashEnded(7)])).toEqual([])
    })
  })
})
