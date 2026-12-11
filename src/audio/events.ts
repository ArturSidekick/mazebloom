/**
 * Sim events -> sound requests. Pure: the caller passes the time and gets the next state back, so the
 * whole policy (mapping, rate limits, kill streak) is unit-testable without a browser. What a plant or a
 * bonus sounds like follows the definitions of the world the events came from (world.defs), so a level
 * played on other numbers is heard by them.
 */
import type { BonusEffect, GameDefs, PlantAttack, SimEvent } from '../sim/types.ts'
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
  /**
   * Time each id last sounded a finishing blow (raised to LIMP_PITCH). A limp hit is rate-limited against
   * these alone, so a plain hit a frame earlier cannot silence it.
   */
  lastRaised: Partial<Record<SoundId, number>>
  /** Scale steps the next streak pop is raised by (0..STREAK_MAX). */
  streak: number
  /** Time of the last pop that played, or -Infinity. */
  lastPopAt: number
}

/** Same id at most once per this many seconds (except PROTECTED ids and those in VOLLEY_GAP_S). */
export const RATE_LIMIT_S = 0.04
/**
 * Longer gaps for the sounds of plants that fire in volleys. Twenty sighted plants on a crowd fire a
 * shot every few ticks, and a row of Hitchburrs burrs a whole column in a breath: at the common 40 ms
 * that is twenty-five pods or stings a second, which is a hiss, not a fight. Each gap is at least the
 * sound's own length, so one has rung out before the next of its kind starts and a volley is heard as
 * a quick patter of separate strikes (the sting, the shortest, still at most ten a second).
 */
export const VOLLEY_GAP_S: Readonly<Partial<Record<SoundId, number>>> = {
  pod: 0.14,
  podBurst: 0.16,
  dart: 0.1,
  sting: 0.1,
  burr: 0.1,
  burrHop: 0.14,
}
/** Requests per batch. PROTECTED ids count toward it but are never cut (so a flood of bites can exceed it). */
export const BATCH_CAP = 6
/** A pop within this many seconds of the previous one continues the streak. */
export const STREAK_WINDOW_S = 0.5
export const STREAK_MAX = 8

/** Sounds that carry game state the player must hear: never rate-limited, never cut by the cap. */
const PROTECTED: ReadonlySet<SoundId> = new Set<SoundId>([
  'bite',
  'win',
  'lose',
  'waveStart',
  'bossArrive',
  'bossFall',
  'whistle',
])
/** Swarm sounds cut first when a batch is over the cap. */
const EXPENDABLE: ReadonlySet<SoundId> = new Set<SoundId>([
  'pop',
  'hit',
  'hitArmour',
  'dew',
  'burr',
  'sting',
  'podBurst',
])

/** The smallest gap between two requests of one id, in seconds (PROTECTED ids have none). */
export function rateLimitOf(id: SoundId): number {
  return VOLLEY_GAP_S[id] ?? RATE_LIMIT_S
}

/**
 * A blow on a limping insect (the limp multiplier applied) is raised a major third: four semitones,
 * which is two steps of the shared pentatonic scale, so the finishing blow stays in tune with the rest.
 */
export const LIMP_PITCH = stepRatio(2)

/**
 * The upgrade sound climbs with the tier it reaches: as designed for tier 2, one scale step up for tier 3
 * and each tier above, so the last step of a plant is heard as the higher one.
 */
export function upgradePitch(tier: number): number {
  return Number.isFinite(tier) ? stepRatio(Math.max(0, tier - 2)) : 1
}

export function createEventSoundState(): EventSoundState {
  return { lastPlayed: {}, lastRaised: {}, streak: 0, lastPopAt: -Infinity }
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
      const attack = own(defs.plants, e.kind)?.tiers?.[e.tier - 1]?.attack
      if (attack?.kind === 'line') return 'lance'
      if (attack?.kind === 'ring') return 'coil'
      if (attack?.kind === 'shot') return shotSound(attack, e.travel)
      // A burr is heard when it sticks (the 'burred' event), once per insect it lands on.
      return null
    }
    case 'burst':
      return 'podBurst'
    case 'burred':
      return 'burr'
    case 'burrHopped':
      return 'burrHop'
    case 'burrDropped':
      return null
    case 'hit':
      return e.blocked >= e.damage ? 'hitArmour' : 'hit'
    case 'died':
      // A boss falls with its own sound instead of the pop of every other bug.
      return own(defs.insects, e.kind)?.boss === true ? 'bossFall' : 'pop'
    case 'bite':
      return 'bite'
    case 'wilted':
      // A snip is heard as the cut; a stench wilts several plants at once and its 'stench' event speaks
      // for all of them, once.
      return e.cause === 'snip' ? 'snip' : null
    case 'stench':
      return 'stench'
    case 'dashStarted':
      return 'dash'
    case 'dashEnded':
      return 'dashEnd'
    case 'strike':
      // At once, with the whistle: the blow lands in the sim on this tick, and a bug it kills pops in
      // this same batch, so a peck held back for the drawn swoop would come after the bug had burst.
      return 'peck'
    case 'bonusUsed':
      return bonusSound(own(defs.bonuses, e.bonus)?.effect?.kind)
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
      // Only a boss is announced; a wave's crowd walks in quietly.
      return own(defs.insects, e.kind)?.boss === true ? 'bossArrive' : null
  }
}

/**
 * Every sound one event asks for, in order: its own (soundForEvent) and, for Compost Tea that ended a
 * wilt, the perk-up after the pour, once however many plants it cured.
 */
export function soundsForEvent(e: SimEvent, defs: GameDefs): SoundId[] {
  const id = soundForEvent(e, defs)
  const ids: SoundId[] = id === null ? [] : [id]
  // Array.isArray: an event from an older log has no `cured` and cured nothing.
  if (e.type === 'bonusUsed' && id === 'tea' && Array.isArray(e.cured) && e.cured.length > 0)
    ids.push('perkUp')
  return ids
}

/**
 * A bonus by its effect, as the field draws it: a burn crackles, a cloud hisses, mud is watered in, a
 * haste is poured, a strike is called with a whistle. A kind this table does not know is heard as spray.
 */
function bonusSound(kind: BonusEffect['kind'] | undefined): SoundId {
  switch (kind) {
    case 'burn':
      return 'fire'
    case 'mud':
      return 'can'
    case 'haste':
      return 'tea'
    case 'strike':
      return 'whistle'
    default:
      return 'spray'
  }
}

/**
 * The insects dashing after `events`, from those dashing before them. A dash is heard as a rumble that
 * runs from its 'dashStarted' to its 'dashEnded', or to the end the sim does not announce: the dasher's
 * 'died' or 'bite', or the level's 'won' or 'lost', which end every dash at once (rules.md, row 96).
 * The engine runs this on every batch, also muted or paused, and apart from the rate limits and the
 * batch cap, which may drop a sound but must never drop the end of a rumble.
 */
export function trackDashers(dashing: readonly number[], events: readonly SimEvent[]): number[] {
  let now = [...dashing]
  for (const e of events) {
    switch (e.type) {
      case 'dashStarted':
        if (!now.includes(e.insect)) now.push(e.insect)
        break
      case 'dashEnded':
      case 'died':
      case 'bite':
        now = now.filter((id) => id !== e.insect)
        break
      case 'won':
      case 'lost':
        now = []
        break
      default:
        break
    }
  }
  return now
}

type ShotAttack = Extract<PlantAttack, { kind: 'shot' }>

/**
 * A shot by its shape. One that flies (the event's travel, the flight that was launched) is flung: the
 * pod. One that lands at once with a splash is silent here, because its 'burst' on the same tick speaks
 * for it. One that lands at once on one insect is a dart or a sting by the band it covers: a hollow
 * band (it cannot reach close by) shoots far, a dart; a band that starts at the plant strikes near, a
 * sting.
 */
function shotSound(attack: ShotAttack, travel: number): SoundId | null {
  if (travel > 0) return 'pod'
  if (attack.splash !== undefined && attack.splash > 0) return null
  return attack.minRange > 0 ? 'dart' : 'sting'
}

export function eventsToSounds(
  events: readonly SimEvent[],
  state: EventSoundState,
  now: number,
  defs: GameDefs,
): { requests: SoundRequest[]; state: EventSoundState } {
  const lastPlayed = { ...state.lastPlayed }
  const lastRaised = { ...state.lastRaised }
  let streak = state.streak
  let lastPopAt = state.lastPopAt
  const picked: SoundRequest[] = []
  /** The request each id made in this batch, so a later event of the batch can still shape it. */
  const inBatch: Partial<Record<SoundId, SoundRequest>> = {}

  /** The request one sound of `e` makes, or null when the rate limit holds it back (or it raised another). */
  const requestFor = (e: SimEvent, id: SoundId): SoundRequest | null => {
    // `=== true`: a hit from an older log, without the field, is an ordinary blow.
    const limp = e.type === 'hit' && e.limp === true
    if (!PROTECTED.has(id)) {
      const same = inBatch[id]
      if (limp && same) {
        // One hit a batch, but a finishing blow on the same tick as a plain one raises the one heard:
        // the third must not hang on which plant the sim happened to list first.
        same.pitch = LIMP_PITCH
        lastRaised[id] = now
        return null
      }
      // A finishing blow is held back only by finishing blows: a plain hit a frame before it must not
      // swallow the one blow the player needs to hear. It still stamps lastPlayed below, so the next
      // plain hit waits it out as it would any hit: at most one blow slips in between two plain ones.
      const last = limp ? lastRaised[id] : lastPlayed[id]
      if (last !== undefined && now - last < rateLimitOf(id)) return null
    }
    lastPlayed[id] = now
    if (limp) lastRaised[id] = now
    let pitch = 1
    if (id === 'pop') {
      streak = now - lastPopAt <= STREAK_WINDOW_S ? Math.min(streak + 1, STREAK_MAX) : 0
      lastPopAt = now
      pitch = stepRatio(streak)
    }
    if (e.type === 'upgraded') pitch = upgradePitch(e.tier)
    if (limp) pitch = LIMP_PITCH
    const request: SoundRequest = { id, pitch, volume: 1 }
    inBatch[id] = request
    return request
  }

  for (const e of events) {
    for (const id of soundsForEvent(e, defs)) {
      const request = requestFor(e, id)
      if (request) picked.push(request)
    }
  }

  return { requests: capBatch(picked), state: { lastPlayed, lastRaised, streak, lastPopAt } }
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
