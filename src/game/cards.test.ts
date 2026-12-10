import { describe, expect, it } from 'vitest'
import { arrivalKey, levelContents } from '../sim/index.ts'
import type { Arrival, LevelDef } from '../sim/types.ts'
import {
  atMenu,
  cardOnScreen,
  closeCard,
  FULL_CARDS_PER_STOP,
  isFresh,
  levelEnded,
  itemKeys,
  noCards,
  openReference,
  paceStop,
  pressCall,
  raiseStarsAtWin,
  raiseStop,
  STARS_KEY,
  startAttempt,
  starsOwed,
  type Cards,
  type CardItem,
} from './cards.ts'
import { defaultSave, markSeen, migrateV1, recordWin, type SaveData } from './save.ts'
import { TEST_CAMPAIGN, TEST_DEFS, wave } from './testkit.ts'

const DEFS = TEST_DEFS
const plant = (id: 'bramblet' | 'lancegrass' | 'coilvine' | 'gumweed'): Arrival => ({ kind: 'plant', id })
const insect = (id: 'ant' | 'rove' | 'shield' | 'aphid'): Arrival => ({ kind: 'insect', id })
const SPRAY: Arrival = { kind: 'bonus', id: 'spray' }
const RUSH: Arrival = { kind: 'feature', id: 'rush' }

/**
 * Three stops: stop 0 owes five things (three plants, the spray, the ant), stop 1 the Rove Beetle and
 * the rush, stop 2 the Shield Bug and the Aphid.
 */
const STOPS: LevelDef = {
  ...TEST_CAMPAIGN[0]!,
  id: 'stops',
  name: 'Stops',
  plants: ['bramblet', 'lancegrass', 'coilvine'],
  bonuses: [{ id: 'spray', charges: 1 }],
  waves: [wave('1A'), wave('1A', '1R'), wave('1S', '1P')],
}
const STOP_0 = [plant('bramblet'), plant('lancegrass'), plant('coilvine'), SPRAY, insect('ant')]
const STOP_1 = [insect('rove'), RUSH]
const STOP_2 = [insect('shield'), insect('aphid')]
const keys = (arrivals: Arrival[]) => arrivals.map(arrivalKey)

function campaign(save: SaveData = defaultSave(), cards?: boolean, taught?: readonly string[]): Cards {
  return startAttempt({ level: STOPS, defs: DEFS, save, practice: false, cards, taught })
}

function practice(save: SaveData = defaultSave(), cards?: boolean): Cards {
  return startAttempt({ level: STOPS, defs: DEFS, save, practice: true, cards })
}

/** Closes every card on screen; the save as it stands after, and what the last close said. */
function closeAll(cards: Cards, save: SaveData) {
  let state = { cards, save, sendCall: false, ended: null as ReturnType<typeof closeCard>['ended'] }
  while (cardOnScreen(state.cards)) state = closeCard(state.cards, state.save)
  return state
}

/** The items on screen, one by one, as their keys. */
function shown(cards: Cards): string[][] {
  return (cards.up?.items ?? []).map(itemKeys)
}

describe('the cards of one stop: two full cards, the rest as one list', () => {
  it('paces what one stop owes', () => {
    expect(FULL_CARDS_PER_STOP).toBe(2)
    expect(paceStop([])).toEqual([])
    expect(paceStop([SPRAY])).toEqual([{ kind: 'one', arrival: SPRAY }])
    expect(paceStop(STOP_1)).toEqual(STOP_1.map((arrival): CardItem => ({ kind: 'one', arrival })))
    expect(paceStop([...STOP_1, SPRAY])).toEqual([
      { kind: 'one', arrival: STOP_1[0] },
      { kind: 'one', arrival: STOP_1[1] },
      { kind: 'also', entries: [SPRAY] },
    ])
    expect(paceStop(STOP_0)).toEqual([
      { kind: 'one', arrival: STOP_0[0] },
      { kind: 'one', arrival: STOP_0[1] },
      { kind: 'also', entries: STOP_0.slice(2) },
    ])
  })
})

describe('the cards owed at each stop of an attempt', () => {
  it('nothing is up when the attempt starts: stop 0 comes up on the first frame in calm', () => {
    const start = campaign()
    expect(cardOnScreen(start)).toBeNull()
    const up = raiseStop(start, 'calm', 0)
    expect(shown(up)).toEqual([[keys(STOP_0)[0]!], [keys(STOP_0)[1]!], keys(STOP_0.slice(2))])
    expect(cardOnScreen(up)).toEqual({
      item: { kind: 'one', arrival: STOP_0[0] },
      index: 0,
      count: 3,
      mode: 'new',
      over: 'field',
    })
  })

  it('each card is marked seen when it is closed, the entries of the list when the list is closed', () => {
    let state = { cards: raiseStop(campaign(), 'calm', 0), save: defaultSave() }
    state = closeCard(state.cards, state.save)
    expect(state.save.seen).toEqual(keys(STOP_0.slice(0, 1)))
    expect(cardOnScreen(state.cards)?.index).toBe(1)
    state = closeCard(state.cards, state.save)
    expect(state.save.seen).toEqual(keys(STOP_0.slice(0, 2)))
    expect(cardOnScreen(state.cards)?.item).toEqual({ kind: 'also', entries: STOP_0.slice(2) })
    const last = closeCard(state.cards, state.save)
    expect(last.save.seen).toEqual(keys(STOP_0))
    expect(cardOnScreen(last.cards)).toBeNull()
    expect(last.ended?.stop).toBe(0)
    expect(last.sendCall).toBe(false)
  })

  it('a stop comes up once: not again after its cards are closed, and not twice while up', () => {
    const up = raiseStop(campaign(), 'calm', 0)
    expect(raiseStop(up, 'calm', 0)).toBe(up)
    const closed = closeAll(up, defaultSave())
    expect(raiseStop(closed.cards, 'calm', 0)).toBe(closed.cards)
  })

  it('a later stop comes up at the start of its calm, never during a wave', () => {
    const after0 = closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
    expect(raiseStop(after0.cards, 'wave', 0)).toBe(after0.cards)
    expect(raiseStop(after0.cards, 'won', 3)).toBe(after0.cards)
    // stop 1 is owed and not yet raised: only a calm brings it up
    for (const phase of ['wave', 'won', 'lost'] as const) {
      expect(raiseStop(after0.cards, phase, 1), phase).toBe(after0.cards)
    }
    const up = raiseStop(after0.cards, 'calm', 1)
    expect(shown(up)).toEqual(keys(STOP_1).map((key) => [key]))
    const after1 = closeAll(up, after0.save)
    expect(after1.save.seen).toEqual([...keys(STOP_0), ...keys(STOP_1)])
  })

  it('a stop with nothing owed shows nothing', () => {
    const save = markSeen(defaultSave(), keys(STOP_1))
    const cards = campaign(save)
    expect(raiseStop(cards, 'calm', 1)).toBe(cards)
  })

  it('a stop passed without a frame shows nothing later, and its cards stay owed', () => {
    const after0 = closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
    // the next frame finds the level at stop 2: stop 1 was stepped over inside one advance()
    const up = raiseStop(after0.cards, 'calm', 2)
    expect(shown(up)).toEqual(keys(STOP_2).map((key) => [key]))
    const after2 = closeAll(up, after0.save)
    expect(after2.save.seen).not.toContain(arrivalKey(insect('rove')))
    // a later attempt shows them
    const again = raiseStop(campaign(after2.save), 'calm', 1)
    expect(shown(again)).toEqual(keys(STOP_1).map((key) => [key]))
  })

  it('a replay owes only what is still unseen', () => {
    const after0 = closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
    const replay = campaign(after0.save)
    expect(raiseStop(replay, 'calm', 0)).toBe(replay)
  })

  it('what a running tutorial teaches gets no card', () => {
    const taught = keys([plant('bramblet'), SPRAY, insect('ant')])
    const up = raiseStop(campaign(defaultSave(), undefined, taught), 'calm', 0)
    expect(shown(up)).toEqual(keys([plant('lancegrass'), plant('coilvine')]).map((key) => [key]))
  })
})

describe('a rush held behind a card, and sent when it closes', () => {
  /** The attempt in wave 0, with stop 0's cards closed. */
  function fighting() {
    return closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
  }

  it('a rush that reaches a stop with cards owed shows them first and holds the call', () => {
    const { cards, save } = fighting()
    const press = pressCall(cards, 'wave', 0, { ok: true, rush: true })
    expect(press.send).toBe(false)
    expect(press.cards.up?.why).toBe('rush')
    expect(press.cards.up?.stop).toBe(1)
    expect(shown(press.cards)).toEqual(keys(STOP_1).map((key) => [key]))
    const first = closeCard(press.cards, save)
    expect(first.sendCall).toBe(false)
    const last = closeCard(first.cards, first.save)
    expect(last.sendCall).toBe(true)
    expect(last.save.seen).toEqual([...keys(STOP_0), ...keys(STOP_1)])
    expect(last.cards.heldCall).toBe(false)
  })

  it('a rush with nothing owed at its stop is sent at once', () => {
    const { cards } = fighting()
    const seen = markSeen(defaultSave(), [...keys(STOP_0), ...keys(STOP_1)])
    const known = closeAll(raiseStop(campaign(seen), 'calm', 0), seen).cards
    expect(pressCall(known, 'wave', 0, { ok: true, rush: true })).toEqual({ cards: known, send: true })
    // and a stop whose cards were raised already is not raised again
    const raised = closeAll(pressCall(cards, 'wave', 0, { ok: true, rush: true }).cards, defaultSave()).cards
    expect(pressCall(raised, 'wave', 0, { ok: true, rush: true }).send).toBe(true)
  })

  it('a refused call is passed on and raises nothing', () => {
    const { cards } = fighting()
    expect(pressCall(cards, 'wave', 0, { ok: false, rush: false })).toEqual({ cards, send: true })
  })

  it('a press while a card is up sends nothing', () => {
    const up = raiseStop(campaign(), 'calm', 0)
    expect(pressCall(up, 'calm', 0, { ok: true, rush: false })).toEqual({ cards: up, send: false })
  })

  it('a call from calm whose stop the frame has not raised yet holds it the same way', () => {
    const after0 = fighting()
    const press = pressCall(after0.cards, 'calm', 1, { ok: true, rush: false })
    expect(press.send).toBe(false)
    expect(press.cards.up?.stop).toBe(1)
    expect(closeAll(press.cards, after0.save).sendCall).toBe(true)
  })

  it('a card opened from the list is a reference: closing it returns to the list and sends nothing', () => {
    const save = markSeen(defaultSave(), keys(STOP_0))
    const level: LevelDef = { ...STOPS, waves: [wave('1A'), wave('1R', '1S', '1P')] }
    const cards = startAttempt({ level, defs: DEFS, save, practice: false })
    const press = pressCall(cards, 'wave', 0, { ok: true, rush: true })
    // stop 1 owes the rove, the shield, the aphid and the rush: two full cards and a list of two
    let state = closeCard(press.cards, save)
    state = closeCard(state.cards, state.save)
    const list = cardOnScreen(state.cards)
    expect(list?.item).toEqual({ kind: 'also', entries: [insect('aphid'), RUSH] })
    const opened = openReference(state.cards, insect('aphid'))
    expect(cardOnScreen(opened)).toEqual({
      item: { kind: 'one', arrival: insect('aphid') },
      index: 0,
      count: 1,
      mode: 'reference',
      over: 'field',
    })
    const back = closeCard(opened, state.save)
    expect(back.save).toBe(state.save)
    expect(back.sendCall).toBe(false)
    expect(cardOnScreen(back.cards)).toEqual(list)
    const last = closeCard(back.cards, back.save)
    expect(last.sendCall).toBe(true)
    expect(last.save.seen).toContain('insect:aphid')
  })
})

describe('the stars card', () => {
  const firstWin = (save = defaultSave()) =>
    recordWin(save, STOPS, { win: true, crisp: false, dare: false }, 10).save

  it('is owed whenever the save holds a win and has not seen it', () => {
    expect(starsOwed(defaultSave())).toBe(false)
    expect(starsOwed(firstWin())).toBe(true)
    expect(starsOwed(markSeen(firstWin(), [STARS_KEY]))).toBe(false)
  })

  it('comes up over the field before the result sheet of a first win, and is marked seen when closed', () => {
    const save = firstWin()
    const won = raiseStarsAtWin(campaign(), save)
    expect(cardOnScreen(won)).toEqual({
      item: { kind: 'one', arrival: { kind: 'feature', id: 'stars' } },
      index: 0,
      count: 1,
      mode: 'new',
      over: 'field',
    })
    const closed = closeCard(won, save)
    expect(closed.ended?.why).toBe('stars')
    expect(closed.save.seen).toEqual([STARS_KEY])
    expect(cardOnScreen(closed.cards)).toBeNull()
  })

  it('is shown at most once: not at a later win, and not at the level select', () => {
    const closed = closeCard(raiseStarsAtWin(campaign(), firstWin()), firstWin())
    const later = raiseStarsAtWin(campaign(closed.save), closed.save)
    expect(cardOnScreen(later)).toBeNull()
    expect(atMenu(closed.save).up).toBeNull()
  })

  it('comes up at a win only when that win is the save`s first: a later win leaves it to the level select', () => {
    // A win played with cards off, then "Next level" (cards on) with no level select in between.
    const other: LevelDef = { ...STOPS, id: 'other', name: 'Other' }
    const before = recordWin(defaultSave(), other, { win: true, crisp: false, dare: false }, 10).save
    expect(starsOwed(before)).toBe(true)
    const save = firstWin(before)
    const won = raiseStarsAtWin(campaign(before), save)
    expect(cardOnScreen(won)).toBeNull()
    // it stays owed, and the next level select shows it
    expect(starsOwed(save)).toBe(true)
    expect(cardOnScreen(atMenu(save))?.over).toBe('menu')
  })

  it('does not come up at a replay win of a level already won, though still owed: the level select shows it', () => {
    const before = firstWin()
    const again = recordWin(before, STOPS, { win: true, crisp: true, dare: false }, 20)
    expect(again.gained.win).toBe(false)
    expect(cardOnScreen(raiseStarsAtWin(campaign(before), again.save))).toBeNull()
    expect(cardOnScreen(atMenu(again.save))?.over).toBe('menu')
  })

  it('does not come up at a first win of a save that has seen it already, nor at the level select after', () => {
    // A save that read the card and holds no win: one stood in whole (the hook's putSave), or a save
    // whose records an older campaign held and this one does not.
    const seen = markSeen(defaultSave(), [STARS_KEY])
    const save = firstWin(seen)
    expect(cardOnScreen(raiseStarsAtWin(campaign(seen), save))).toBeNull()
    expect(atMenu(save).up).toBeNull()
  })

  it('a first win after losses is still the first: each retry starts from a save with no win', () => {
    const lost = levelEnded(campaign())
    expect(cardOnScreen(lost)).toBeNull()
    expect(cardOnScreen(raiseStarsAtWin(campaign(), firstWin()))?.over).toBe('field')
  })

  it('takes the place of a stop`s cards still up at the win, which stay unseen, and drops a held call', () => {
    const after0 = closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
    const held = pressCall(after0.cards, 'wave', 0, { ok: true, rush: true }).cards
    expect(held.heldCall).toBe(true)
    expect(held.up?.stop).toBe(1)
    const save = firstWin(after0.save)
    const won = raiseStarsAtWin(held, save)
    expect(cardOnScreen(won)?.item).toEqual({ kind: 'one', arrival: { kind: 'feature', id: 'stars' } })
    const closed = closeCard(won, save)
    expect(closed.sendCall).toBe(false)
    expect(closed.save.seen).toEqual([...keys(STOP_0), STARS_KEY])
  })

  it('a win with the stars card seen leaves no card up, and a stop`s cards up at the win stay unseen', () => {
    const save = markSeen(firstWin(), [STARS_KEY])
    const up = raiseStop(campaign(save), 'calm', 0)
    const won = raiseStarsAtWin(up, save)
    expect(cardOnScreen(won)).toBeNull()
    expect(closeCard(won, save)).toEqual({ cards: won, save, sendCall: false, ended: null })
  })

  it('a loss drops the cards up and a held call: nothing is shown or sent', () => {
    const after0 = closeAll(raiseStop(campaign(), 'calm', 0), defaultSave())
    const held = pressCall(after0.cards, 'wave', 0, { ok: true, rush: true }).cards
    const lost = levelEnded(openReference(held, insect('rove')))
    expect(cardOnScreen(lost)).toBeNull()
    expect(lost.heldCall).toBe(false)
    const closed = closeCard(lost, after0.save)
    expect(closed).toEqual({ cards: lost, save: after0.save, sendCall: false, ended: null })
  })

  it('comes up at the level select otherwise: a migrated v1 save with a win, when the game opens', () => {
    const migrated = migrateV1({ best: { [STOPS.id]: 12 } }, [STOPS], DEFS, {})
    const menu = atMenu(migrated)
    expect(cardOnScreen(menu)).toEqual({
      item: { kind: 'one', arrival: { kind: 'feature', id: 'stars' } },
      index: 0,
      count: 1,
      mode: 'new',
      over: 'menu',
    })
    const closed = closeCard(menu, migrated)
    expect(closed.save.seen).toContain(STARS_KEY)
    expect(atMenu(closed.save).up).toBeNull()
  })

  it('is not shown at the level select of a save with no win', () => {
    expect(atMenu(defaultSave())).toEqual(noCards())
  })

  it('a reference card opened at the level select is over the menu', () => {
    expect(cardOnScreen(openReference(atMenu(defaultSave()), SPRAY))?.over).toBe('menu')
  })

  it('an attempt with cards off holds it back to the next level select', () => {
    const save = firstWin()
    expect(cardOnScreen(raiseStarsAtWin(campaign(defaultSave(), false), save))).toBeNull()
    expect(cardOnScreen(atMenu(save))?.item).toEqual({
      kind: 'one',
      arrival: { kind: 'feature', id: 'stars' },
    })
  })

  it('practice never shows it', () => {
    expect(cardOnScreen(raiseStarsAtWin(practice(defaultSave(), true), firstWin()))).toBeNull()
  })
})

describe('the attempt`s new keys', () => {
  const contained = keys(levelContents(STOPS, DEFS))

  it('are what the save had not seen when the attempt started, and stay so while cards close', () => {
    const save = markSeen(defaultSave(), keys([plant('bramblet')]))
    const cards = campaign(save)
    expect(cards.attempt?.fresh).toEqual(contained.filter((key) => key !== 'plant:bramblet'))
    expect(isFresh(cards, 'plant:lancegrass')).toBe(true)
    expect(isFresh(cards, 'plant:bramblet')).toBe(false)
    const closed = closeAll(raiseStop(cards, 'calm', 0), save)
    expect(isFresh(closed.cards, 'plant:lancegrass')).toBe(true)
  })

  it('include what a running tutorial teaches: the mark reads the save alone', () => {
    const cards = campaign(defaultSave(), undefined, ['plant:bramblet'])
    expect(isFresh(cards, 'plant:bramblet')).toBe(true)
  })

  it('are none at the level select', () => {
    expect(isFresh(noCards(), 'plant:bramblet')).toBe(false)
  })
})

describe('with cards off', () => {
  const off = campaign(defaultSave(), false)

  it('nothing is shown', () => {
    expect(raiseStop(off, 'calm', 0)).toBe(off)
    expect(raiseStop(off, 'calm', 1)).toBe(off)
    expect(pressCall(off, 'wave', 0, { ok: true, rush: true })).toEqual({ cards: off, send: true })
    expect(
      cardOnScreen(
        raiseStarsAtWin(
          off,
          recordWin(defaultSave(), STOPS, { win: true, crisp: false, dare: false }, 5).save,
        ),
      ),
    ).toBeNull()
  })

  it('nothing is marked new', () => {
    expect(off.attempt?.fresh).toEqual([])
    expect(isFresh(off, 'plant:bramblet')).toBe(false)
  })

  it('nothing is marked seen', () => {
    const save = defaultSave()
    const closed = closeCard(off, save)
    expect(closed.save).toBe(save)
  })

  it('is the default for practice', () => {
    const cards = practice()
    expect(cards.attempt?.on).toBe(false)
    expect(raiseStop(cards, 'calm', 0)).toBe(cards)
  })

  it('on is the default for a campaign level', () => {
    expect(campaign().attempt?.on).toBe(true)
  })
})

describe('forced on for a practice level', () => {
  const seenAll = markSeen(defaultSave(), keys(levelContents(STOPS, DEFS)))

  it('owes every card the level contains whatever the save has seen, and marks everything new', () => {
    const cards = practice(seenAll, true)
    expect(cards.attempt?.fresh).toEqual(keys(levelContents(STOPS, DEFS)))
    expect(shown(raiseStop(cards, 'calm', 0))).toEqual([
      [keys(STOP_0)[0]!],
      [keys(STOP_0)[1]!],
      keys(STOP_0.slice(2)),
    ])
  })

  it('leaves the save untouched, so a second start shows the same cards again', () => {
    const save = defaultSave()
    const closed = closeAll(raiseStop(practice(save, true), 'calm', 0), save)
    expect(closed.save).toBe(save)
    expect(save).toEqual(defaultSave())
    const rush = pressCall(closed.cards, 'wave', 0, { ok: true, rush: true })
    expect(rush.send).toBe(false)
    expect(closeAll(rush.cards, save)).toMatchObject({ save, sendCall: true })
    const second = raiseStop(practice(closed.save, true), 'calm', 0)
    expect(shown(second)).toEqual(shown(raiseStop(practice(save, true), 'calm', 0)))
  })
})
