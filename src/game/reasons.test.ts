import { describe, expect, it } from 'vitest'
import type { BonusReason, CallReason, Command, GrowReason, PlaceReason, SellReason } from '../sim/types.ts'
import { growNote, KNOWN_REASONS, reasonText, SELL_NOTE_WAVE } from './reasons.ts'

// Every reason the sim's types allow. A new reason added there fails to compile here until it is listed.
const PLACE: Record<PlaceReason, true> = {
  over: true,
  tray: true,
  bounds: true,
  terrain: true,
  occupied: true,
  insect: true,
  blocks: true,
  reroutes: true,
  dew: true,
}
const GROW: Record<GrowReason, true> = {
  over: true,
  bounds: true,
  empty: true,
  notWall: true,
  notAttacker: true,
  dew: true,
}
const SELL: Record<SellReason, true> = { over: true, bounds: true, empty: true, wave: true }
const BONUS: Record<BonusReason, true> = {
  over: true,
  tray: true,
  bounds: true,
  calm: true,
  charges: true,
  cooldown: true,
  target: true,
}
const CALL: Record<CallReason, true> = { over: true, fighting: true }

const ALL: Record<Command['type'], string[]> = {
  place: Object.keys(PLACE),
  grow: Object.keys(GROW),
  sell: Object.keys(SELL),
  bonus: Object.keys(BONUS),
  call: Object.keys(CALL),
}

describe('reasonText', () => {
  it('says the agreed words for the refusals a player meets', () => {
    expect(reasonText('place', 'dew')).toBe('Not enough dew')
    expect(reasonText('grow', 'dew')).toBe('Not enough dew')
    expect(reasonText('place', 'blocks')).toBe('Bugs need a way through')
    expect(reasonText('place', 'reroutes')).toBe('No re-routing mid-wave')
    expect(reasonText('place', 'insect')).toBe('A bug is in the way')
    expect(reasonText('place', 'terrain')).toBe("Can't plant there")
    expect(reasonText('place', 'bounds')).toBe("Can't plant there")
    expect(reasonText('place', 'occupied')).toBe('Already planted')
    expect(reasonText('bonus', 'calm')).toBe('Save it for the bugs')
    expect(reasonText('bonus', 'charges')).toBe('No charges left')
    expect(reasonText('bonus', 'cooldown')).toBe('Still cooling down')
    expect(reasonText('sell', 'wave')).toBe('Roots hold while bugs are about')
  })

  it('has short words for every reason the sim can give, except "over"', () => {
    for (const command of Object.keys(ALL) as Command['type'][]) {
      for (const reason of ALL[command]) {
        const text = reasonText(command, reason)
        if (reason === 'over') {
          expect(text).toBeNull()
          continue
        }
        expect(text, `${command}/${reason}`).toBeTruthy()
        expect(text!.split(' ').length, text!).toBeLessThanOrEqual(6)
        expect(text!.endsWith('.')).toBe(false)
      }
    }
  })

  it('knows no reason the sim does not have', () => {
    for (const command of Object.keys(ALL) as Command['type'][]) {
      for (const reason of KNOWN_REASONS[command]) expect(ALL[command]).toContain(reason)
    }
  })

  it('stays silent about anything it does not know', () => {
    expect(reasonText('place', 'moon')).toBeNull()
    expect(reasonText('place', 'toString')).toBeNull()
    expect(reasonText('nonsense' as Command['type'], 'dew')).toBeNull()
  })
})

describe('the notes in the selection panel', () => {
  it('say what the toast says, from one source', () => {
    expect(SELL_NOTE_WAVE).toBe(reasonText('sell', 'wave'))
    expect(SELL_NOTE_WAVE).toBe('Roots hold while bugs are about')
  })

  it('tell a grow the purse cannot pay for how much is missing', () => {
    expect(growNote('dew', 15)).toBe('Need 15 more dew')
    expect(growNote('dew', 1)).toBe('Need 1 more dew')
  })

  it('fall back to the toast words for any other refusal, and say nothing when it is allowed', () => {
    expect(growNote(null, 0)).toBe('')
    expect(growNote('notAttacker', 0)).toBe(reasonText('grow', 'notAttacker'))
    expect(growNote('over', 0)).toBe('')
  })
})
