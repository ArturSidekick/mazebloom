/**
 * Sim events -> sound requests. Pure: the caller passes the time and gets the next state back, so the
 * whole policy (mapping, rate limits, kill streak) is unit-testable without a browser. What a plant or a
 * bonus sounds like follows the definitions of the world the events came from (world.defs), so a level
 * played on other numbers is heard by them.
 */
import type { GameDefs, SimEvent } from '../sim/types.ts'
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

/**
 * The upgrade sound climbs with the tier it reaches: as designed for tier 2, one scale step up for tier 3
 * and each tier above, so the last step of a plant is heard as the higher one.
 */
export function upgradePitch(tier: number): number {
  return Number.isFinite(tier) ? stepRatio(Math.max(0, tier - 2)) : 1
}

export function createEventSoundState(): EventSoundState {
  return { lastPlayed: {}, streak: 0, lastPopAt: -Infinity }
}

/**
 * An entry of a definition table, or undefined. hasOwn, as the sim's attackOf does, so that a name every
 * object carries ('toString', 'constructor') does not pass for a plant or a bonus.
 */
function own<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

/** The sound one event asks for, or null for events that stay silent. `defs` are its world's. */
export function soundForEvent(e: SimEvent, defs: GameDefs): SoundId | null {
  switch (e.type) {
    case 'placed':
      return own(defs.plants, e.kind)?.wall ? 'placeWall' : 'place'
    case 'grown':
      return 'grow'
    case 'upgraded':
      return 'upgrade'
    case 'sold':
      return 'sell'
    case 'reverted':
      return 'undo'
    case 'attack': {
      // By the shape of the blow, as the field shows it: a line thrusts, a ring whips round. A plant
      // given another attack by its world is heard by that one, and an aura has no moment to sound.
      // Read at the tier the plant struck at (the event says which), never at tier 1, so the sound is
      // always that of the attack that landed. A tier the plant does not have is silent, and so is a
      // definition without tiers: it must not throw and take the rest of the batch (a bite) with it.
      const shape = own(defs.plants, e.kind)?.tiers?.[e.tier - 1]?.attack?.kind
      if (shape === 'line') return 'lance'
      if (shape === 'ring') return 'coil'
      return null
    }
    case 'hit':
      return e.blocked >= e.damage ? 'hitArmour' : 'hit'
    case 'died':
      return 'pop'
    case 'bite':
      return 'bite'
    case 'bonusUsed':
      // By the effect, as the field draws it: a burn crackles, a cloud hisses.
      return own(defs.bonuses, e.bonus)?.effect?.kind === 'burn' ? 'fire' : 'spray'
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
  defs: GameDefs,
): { requests: SoundRequest[]; state: EventSoundState } {
  const lastPlayed = { ...state.lastPlayed }
  let streak = state.streak
  let lastPopAt = state.lastPopAt
  const picked: SoundRequest[] = []

  for (const e of events) {
    const id = soundForEvent(e, defs)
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
    if (e.type === 'upgraded') pitch = upgradePitch(e.tier)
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
