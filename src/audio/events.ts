/**
 * Sim events -> sound requests. Pure: the caller passes the time and gets the next state back, so the
 * whole policy (mapping, rate limits, kill streak) is unit-testable without a browser.
 */
import { PLANTS } from '../data/plants.ts'
import type { SimEvent } from '../sim/types.ts'
import { stepRatio } from './scale.ts'
import type { SoundId } from './types.ts'

export interface SoundRequest {
  id: SoundId
  /** Pitch multiplier (1 = as designed). */
  pitch: number
  /** 0..1 */
  volume: number
}

export interface EventSoundState {
  /** Time (seconds) each id last produced a request. */
  lastPlayed: Partial<Record<SoundId, number>>
  /** Scale steps the next streak pop is raised by (0..STREAK_MAX). */
  streak: number
  /** Time of the last pop that played, or -Infinity. */
  lastPopAt: number
}

/** Same id at most once per this many seconds (except PROTECTED ids). */
export const RATE_LIMIT_S = 0.04
/** Requests per batch. PROTECTED ids count toward it but are never cut (so a flood of bites can exceed it). */
export const BATCH_CAP = 6
/** A pop within this many seconds of the previous one continues the streak. */
export const STREAK_WINDOW_S = 0.5
export const STREAK_MAX = 8

/** Sounds that carry game state the player must hear: never rate-limited, never cut by the cap. */
const PROTECTED: ReadonlySet<SoundId> = new Set<SoundId>(['bite', 'win', 'lose', 'waveStart'])
/** Swarm sounds cut first when a batch is over the cap. */
const EXPENDABLE: ReadonlySet<SoundId> = new Set<SoundId>(['pop', 'hit', 'hitArmour', 'dew'])

export function createEventSoundState(): EventSoundState {
  return { lastPlayed: {}, streak: 0, lastPopAt: -Infinity }
}

/** The sound one event asks for, or null for events that stay silent. */
export function soundForEvent(e: SimEvent): SoundId | null {
  switch (e.type) {
    case 'placed':
      return PLANTS[e.kind]?.wall ? 'placeWall' : 'place'
    case 'grown':
      return 'grow'
    case 'sold':
      return 'sell'
    case 'attack':
      if (e.kind === 'lancegrass') return 'lance'
      if (e.kind === 'coilvine') return 'coil'
      return null
    case 'hit':
      return e.blocked >= e.damage ? 'hitArmour' : 'hit'
    case 'died':
      return 'pop'
    case 'bite':
      return 'bite'
    case 'bonusUsed':
      return e.bonus === 'fire' ? 'fire' : 'spray'
    case 'waveStarted':
      return 'waveStart'
    case 'waveCleared':
      return 'waveClear'
    case 'chargeGained':
      return 'charge'
    case 'won':
      return 'win'
    case 'lost':
      return 'lose'
    case 'rejected':
      return 'error'
    case 'spawned':
      return null
  }
}

export function eventsToSounds(
  events: readonly SimEvent[],
  state: EventSoundState,
  now: number,
): { requests: SoundRequest[]; state: EventSoundState } {
  const lastPlayed = { ...state.lastPlayed }
  let streak = state.streak
  let lastPopAt = state.lastPopAt
  const picked: SoundRequest[] = []

  for (const e of events) {
    const id = soundForEvent(e)
    if (id === null) continue
    if (!PROTECTED.has(id)) {
      const last = lastPlayed[id]
      if (last !== undefined && now - last < RATE_LIMIT_S) continue
    }
    lastPlayed[id] = now
    let pitch = 1
    if (id === 'pop') {
      streak = now - lastPopAt <= STREAK_WINDOW_S ? Math.min(streak + 1, STREAK_MAX) : 0
      lastPopAt = now
      pitch = stepRatio(streak)
    }
    picked.push({ id, pitch, volume: 1 })
  }

  return { requests: capBatch(picked), state: { lastPlayed, streak, lastPopAt } }
}

/**
 * At most BATCH_CAP requests. Protected ones are always kept (and use up the budget first); the rest
 * fill what is left, non-swarm sounds before swarm sounds. Order is kept.
 */
function capBatch(picked: SoundRequest[]): SoundRequest[] {
  if (picked.length <= BATCH_CAP) return picked
  const budget = Math.max(0, BATCH_CAP - picked.filter((r) => PROTECTED.has(r.id)).length)
  const keep = new Set<SoundRequest>()
  for (const r of picked) if (keep.size < budget && !PROTECTED.has(r.id) && !EXPENDABLE.has(r.id)) keep.add(r)
  for (const r of picked) if (keep.size < budget && EXPENDABLE.has(r.id)) keep.add(r)
  return picked.filter((r) => PROTECTED.has(r.id) || keep.has(r))
}
