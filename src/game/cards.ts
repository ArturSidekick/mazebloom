/**
 * Which arrival card is up (headless). A card introduces one plant, insect, bonus or rule; which cards
 * an attempt owes is derived from what its level contains less what the save has seen (owedArrivals),
 * and each falls on a stop: 0 before the first calm, n >= 1 before the wave with index n. The shell
 * asks this module at three moments and does what it answers:
 *
 * - every frame (never inside the test hook's advance()): raiseStop, with the world's phase and wave;
 * - on a press of Call: pressCall, with checkCall's answer. A rush that reaches a stop whose cards are
 *   still owed is held: the cards come first, and the call is sent when the last one is closed;
 * - on the win, in the event handling: raiseStarsAtWin, after recordWin. The `stars` card is the one
 *   card decided there, so it is up even when the test hook stepped the sim to the win. It comes up
 *   there only at the save's first win; a later win leaves a card still owed to the level select.
 *
 * And at the level select: atMenu, which raises the `stars` card whenever it is owed.
 *
 * At one stop at most two full cards are shown; the rest come as one "Also new here" list. A full card
 * is marked seen when it is closed, the entries of a list when the list is closed. An attempt with cards
 * off shows nothing, marks nothing new and marks nothing seen. Practice with cards forced on owes every
 * card its level contains on every start, marks everything new and never touches the save.
 */
import { arrivalKey, arrivalStops, levelContents } from '../sim/index.ts'
import type { Arrival, GameDefs, LevelDef, Phase } from '../sim/types.ts'
import { markSeen, owedArrivals, type SaveData } from './save.ts'

/** The shell's card after a first win: what the three stars are. */
export const STARS_ARRIVAL: Arrival = { kind: 'feature', id: 'stars' }
export const STARS_KEY = arrivalKey(STARS_ARRIVAL)

/** Full cards shown at one stop; whatever more is owed there comes as one "Also new here" list. */
export const FULL_CARDS_PER_STOP = 2

/** One card on screen: a full card, or the "Also new here" list of what one stop owes beyond two. */
export type CardItem = { kind: 'one'; arrival: Arrival } | { kind: 'also'; entries: Arrival[] }

/** Cards on screen, one after the other. */
export interface CardRun {
  /** 'stop': a stop reached by a calm or the start; 'rush': a stop reached by a held call; 'stars'. */
  why: 'stop' | 'rush' | 'stars'
  /** What is behind them: the field of the attempt, or the level select. */
  over: 'field' | 'menu'
  /** The stop they belong to, or null for the `stars` card. */
  stop: number | null
  items: CardItem[]
  /** 0-based: the item on screen. */
  index: number
}

/** What one attempt owes and remembers. */
export interface Attempt {
  /** Cards are shown on this attempt (StartOptions.cards). */
  on: boolean
  /** A practice level: closing a card marks nothing (practice never writes the save). */
  practice: boolean
  /**
   * The save held no win when the attempt started, so a win of this attempt is the save's first: the
   * one win the `stars` card comes up at (a replay or a restart is a new attempt, from the save then).
   */
  winless: boolean
  /**
   * Keys that wear the "new" mark for the whole attempt: what the save had not seen when it started.
   * Taken once, so a mark does not vanish the moment its card is closed. Empty with cards off.
   */
  fresh: string[]
  /** The cards owed when the attempt started, each with its stop. */
  owed: { stop: number; arrival: Arrival }[]
  /** Stops whose cards have been raised in this attempt: each comes up once. */
  raised: number[]
}

export interface Cards {
  /** The attempt in play, or null at the level select. */
  attempt: Attempt | null
  /** The cards on screen, or null. */
  up: CardRun | null
  /** A call pressed while its stop's cards were owed: sent when the last of them is closed. */
  heldCall: boolean
  /**
   * A card the player asked for (an entry of an "Also new here" list), over the run: closing it
   * returns to the list. It marks nothing seen and moves nothing on.
   */
  reference: Arrival | null
}

/** What is on screen, for Screen 'arrival': `index` of `count`. */
export interface CardOnScreen {
  item: CardItem
  index: number
  count: number
  mode: 'new' | 'reference'
  over: 'field' | 'menu'
}

/** No attempt and no card. */
export function noCards(): Cards {
  return { attempt: null, up: null, heldCall: false, reference: null }
}

/**
 * The cards of one stop as they are shown: the first two as full cards, the rest as one list (one
 * entry or more).
 */
export function paceStop(arrivals: readonly Arrival[]): CardItem[] {
  const full = arrivals.slice(0, FULL_CARDS_PER_STOP).map((arrival): CardItem => ({ kind: 'one', arrival }))
  const rest = arrivals.slice(FULL_CARDS_PER_STOP)
  return rest.length > 0 ? [...full, { kind: 'also', entries: rest }] : full
}

export interface AttemptStart {
  level: LevelDef
  defs: GameDefs
  save: SaveData
  /** A practice level (started whole or on other definitions). */
  practice: boolean
  /** StartOptions.cards. Default: on for a campaign level, off for practice. */
  cards?: boolean
  /** What the tutorial running on this attempt teaches (TAUGHT[level.id]); empty when none runs. */
  taught?: readonly string[]
}

function holdsWin(save: SaveData): boolean {
  return Object.keys(save.levels).length > 0
}

/** A new attempt (a start, a restart or a replay), with nothing on screen yet: stop 0 comes up on a frame. */
export function startAttempt(start: AttemptStart): Cards {
  const on = start.cards ?? !start.practice
  const taught = start.taught ?? []
  const contained = levelContents(start.level, start.defs).map(arrivalKey)
  const winless = !holdsWin(start.save)
  let attempt: Attempt
  if (!on) attempt = { on, practice: start.practice, winless, fresh: [], owed: [], raised: [] }
  else if (start.practice) {
    // Forced on: whatever the save has seen, every card is owed and everything is new.
    const owed = arrivalStops(start.level, start.defs).filter(
      (entry) => !taught.includes(arrivalKey(entry.arrival)),
    )
    attempt = { on, practice: true, winless, fresh: contained, owed, raised: [] }
  } else {
    const owed = owedArrivals(start.level, start.defs, start.save.seen, taught)
    // The mark reads the save alone: what a running tutorial teaches is new too, though it gets no card.
    const fresh = contained.filter((key) => !start.save.seen.includes(key))
    attempt = { on, practice: false, winless, fresh, owed, raised: [] }
  }
  return { attempt, up: null, heldCall: false, reference: null }
}

/** True when `key` wears the "new" mark on this attempt (TrayPlant.fresh, TrayBonus.fresh, WaveChip.fresh). */
export function isFresh(cards: Cards, key: string): boolean {
  return cards.attempt?.fresh.includes(key) ?? false
}

function owedAt(attempt: Attempt, stop: number): Arrival[] {
  return attempt.owed.filter((entry) => entry.stop === stop).map((entry) => entry.arrival)
}

/** The cards of `stop` up over the field, or null when the attempt shows none there now. */
function raise(cards: Cards, stop: number, why: 'stop' | 'rush'): Cards | null {
  const attempt = cards.attempt
  if (!attempt?.on || cards.up || attempt.raised.includes(stop)) return null
  const arrivals = owedAt(attempt, stop)
  if (arrivals.length === 0) return null
  return {
    ...cards,
    attempt: { ...attempt, raised: [...attempt.raised, stop] },
    up: { why, over: 'field', stop, items: paceStop(arrivals), index: 0 },
  }
}

/**
 * Every frame: the level stands at a stop in calm (the stop is the wave the next call starts), and
 * that stop's cards come up once. Returns `cards` itself when nothing changes.
 */
export function raiseStop(cards: Cards, phase: Phase, wave: number): Cards {
  if (phase !== 'calm') return cards
  return raise(cards, wave, 'stop') ?? cards
}

/**
 * Call was pressed. `check` is checkCall(world). A call that will go through and reaches a stop whose
 * cards are still owed is held: the cards come up (a rush reaches the stop after the wave being fought;
 * a call from calm reaches the stop of that calm, normally raised already by the frame) and `send` is
 * false; the shell sends the call when closeCard says so. Otherwise `send` says whether to send it now:
 * a refused call is passed on as it is, and raises nothing.
 */
export function pressCall(
  cards: Cards,
  phase: Phase,
  wave: number,
  check: { ok: boolean; rush: boolean },
): { cards: Cards; send: boolean } {
  if (cards.up || cards.reference) return { cards, send: false }
  if (!check.ok) return { cards, send: true }
  const stop = check.rush || phase === 'wave' ? wave + 1 : wave
  const raised = raise(cards, stop, check.rush ? 'rush' : 'stop')
  if (!raised) return { cards, send: true }
  return { cards: { ...raised, heldCall: true }, send: false }
}

/** The `stars` card is owed whenever the save holds a win and has not seen it. */
export function starsOwed(save: SaveData): boolean {
  return holdsWin(save) && !save.seen.includes(STARS_KEY)
}

function starsRun(over: 'field' | 'menu'): CardRun {
  return { why: 'stars', over, stop: null, items: [{ kind: 'one', arrival: STARS_ARRIVAL }], index: 0 }
}

/**
 * The level ended (won or lost; the test hook's advance() can step to the end past cards on screen):
 * whatever stop cards are up are dropped unseen, so they stay owed, and a held call is dropped with
 * them. Call it on a loss; a win calls it through raiseStarsAtWin.
 */
export function levelEnded(cards: Cards): Cards {
  return { ...cards, up: null, heldCall: false, reference: null }
}

/**
 * The level was won (`save` already holds the win: call it after recordWin). The level ends
 * (levelEnded), and on a campaign attempt with cards on the `stars` card comes up before the result
 * sheet when this win is the save's first. Any other win leaves a card still owed to the level select
 * (save.md, section 1: "after a first win it is shown over the field ...; otherwise it is shown over
 * the menu"): that is a win after one played with cards off, reached through "Next level" with no level
 * select in between. Practice never shows it: it is the campaign's card, and practice could never mark
 * it seen.
 */
export function raiseStarsAtWin(cards: Cards, save: SaveData): Cards {
  const ended = levelEnded(cards)
  const attempt = ended.attempt
  if (!attempt?.on || attempt.practice || !attempt.winless || !starsOwed(save)) return ended
  return { ...ended, up: starsRun('field') }
}

/**
 * The level select comes up: no attempt any more, and the `stars` card over it while it is owed (a
 * migrated v1 save when the game opens; a win played with cards off). Cards off never hold it back.
 */
export function atMenu(save: SaveData): Cards {
  return { ...noCards(), up: starsOwed(save) ? starsRun('menu') : null }
}

/** An entry of the "Also new here" list was tapped: its card, as a reference, over the list. */
export function openReference(cards: Cards, arrival: Arrival): Cards {
  return { ...cards, reference: arrival }
}

/** The card on screen, or null when none is. */
export function cardOnScreen(cards: Cards): CardOnScreen | null {
  const up = cards.up
  if (cards.reference) {
    return {
      item: { kind: 'one', arrival: cards.reference },
      index: 0,
      count: 1,
      mode: 'reference',
      // With no run up, what is behind is the attempt's field, or the menu when there is no attempt.
      over: up?.over ?? (cards.attempt ? 'field' : 'menu'),
    }
  }
  const item = up?.items[up.index]
  if (!up || !item) return null
  return { item, index: up.index, count: up.items.length, mode: 'new', over: up.over }
}

/** The keys an item marks seen when it is closed. */
export function itemKeys(item: CardItem): string[] {
  return item.kind === 'one' ? [arrivalKey(item.arrival)] : item.entries.map(arrivalKey)
}

/** What closing a card leads to. */
export interface Closed {
  cards: Cards
  /** The save with the closed card marked seen (the same object when nothing is marked). */
  save: SaveData
  /** Send the held call now: the last card in front of it was closed. */
  sendCall: boolean
  /** The run whose last card was just closed (a `stars` run: show the result sheet now), or null. */
  ended: CardRun | null
}

/**
 * The player closed the card on screen. A reference card goes back to what is under it. Otherwise the
 * card is marked seen (not on practice: practice never writes the save) and the next one follows; after
 * the last, a held call is released.
 */
export function closeCard(cards: Cards, save: SaveData): Closed {
  if (cards.reference) return { cards: { ...cards, reference: null }, save, sendCall: false, ended: null }
  const up = cards.up
  const item = up?.items[up.index]
  if (!up || !item) return { cards, save, sendCall: false, ended: null }
  const marks = up.over === 'menu' || cards.attempt?.practice === false
  const next = marks ? markSeen(save, itemKeys(item)) : save
  if (up.index + 1 < up.items.length) {
    return {
      cards: { ...cards, up: { ...up, index: up.index + 1 } },
      save: next,
      sendCall: false,
      ended: null,
    }
  }
  return { cards: { ...cards, up: null, heldCall: false }, save: next, sendCall: cards.heldCall, ended: up }
}
