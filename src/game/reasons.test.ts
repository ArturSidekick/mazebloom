import { describe, expect, it } from 'vitest'
import type { Command } from '../sim/types.ts'
import {
  BONUS_TARGET,
  bonusReasonText,
  FINAL_NOTE,
  growNote,
  HASTE_NO_GAIN,
  KNOWN_REASONS,
  reasonText,
  SELL_NOTE_FULL,
  SELL_NOTE_WAVE,
  undoNote,
  UPGRADE_NOTE_UNDO,
  upgradeNote,
  UPGRADE_NOTE_CAP,
} from './reasons.ts'

// KNOWN_REASONS is built from tables typed by the sim's reason unions (minus 'over'), so a reason added
// to a union fails to compile in reasons.ts until it has words; these tests read that one list.
const COMMANDS = Object.keys(KNOWN_REASONS) as Command['type'][]

// The notes the HUD prints beside a control, as opposed to the toasts.
const NOTES = { SELL_NOTE_WAVE, SELL_NOTE_FULL, FINAL_NOTE, UPGRADE_NOTE_CAP, UPGRADE_NOTE_UNDO }

/** A short plain sentence: a capital first, no full stop, no code word such as 'notWall'. */
function expectPlain(text: string, maxWords: number): void {
  expect(text.split(' ').length, text).toBeLessThanOrEqual(maxWords)
  expect(text, text).toMatch(/^[A-Z]/)
  expect(text.endsWith('.'), text).toBe(false)
  for (const word of text.split(' ')) expect(word, text).not.toMatch(/[a-z][A-Z]/)
}

describe('reasonText', () => {
  it('covers every command the sim has', () => {
    const all: Record<Command['type'], true> = {
      place: true,
      grow: true,
      upgrade: true,
      sell: true,
      bonus: true,
      call: true,
    }
    expect(COMMANDS.toSorted()).toEqual(Object.keys(all).toSorted())
  })

  it('says the agreed words for the refusals a player meets', () => {
    expect(reasonText('place', 'dew')).toBe('Not enough dew')
    expect(reasonText('grow', 'dew')).toBe('Not enough dew')
    expect(reasonText('upgrade', 'dew')).toBe('Not enough dew')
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
    expect(reasonText('upgrade', 'cap')).toBe('Not on this level')
  })

  it('has short plain words for every reason the sim can give', () => {
    for (const command of COMMANDS) {
      expect(KNOWN_REASONS[command].length, command).toBeGreaterThan(0)
      for (const reason of KNOWN_REASONS[command]) {
        const text = reasonText(command, reason)
        expect(text, `${command}/${reason}`).toBeTruthy()
        expectPlain(text!, 6)
      }
    }
  })

  it('says nothing once the level is over, whatever the command', () => {
    for (const command of COMMANDS) {
      expect(KNOWN_REASONS[command] as string[]).not.toContain('over')
      expect(reasonText(command, 'over')).toBeNull()
    }
  })

  it('stays silent about anything it does not know', () => {
    expect(reasonText('place', 'moon')).toBeNull()
    expect(reasonText('place', 'toString')).toBeNull()
    expect(reasonText('upgrade', 'notWall')).toBeNull()
    expect(reasonText('nonsense' as Command['type'], 'dew')).toBeNull()
    expect(reasonText('toString' as Command['type'], 'dew')).toBeNull()
  })
})

describe('bonusReasonText (a bonus refused for its target, per effect)', () => {
  it('a haste asks for a plant, a strike finds no bug in reach, a burn or mud finds no ground', () => {
    expect(bonusReasonText('target', 'haste')).toBe('Drop it on a plant')
    expect(bonusReasonText('target', 'strike')).toBe('No bug in reach')
    expect(bonusReasonText('target', 'burn')).toBe("Can't drop it there")
    expect(bonusReasonText('target', 'mud')).toBe("Can't drop it there")
  })

  it('a haste dropped on a plant that nothing around can use says so, not to drop it on a plant', () => {
    expect(bonusReasonText('target', 'haste', true)).toBe(HASTE_NO_GAIN)
    expect(HASTE_NO_GAIN).not.toBe(BONUS_TARGET.haste)
    expectPlain(HASTE_NO_GAIN, 6)
    // only a haste's words depend on what stood on the cell
    for (const kind of ['cloud', 'burn', 'mud', 'strike'] as const)
      expect(bonusReasonText('target', kind, true), kind).toBe(BONUS_TARGET[kind])
    expect(bonusReasonText('cooldown', 'haste', true)).toBe(reasonText('bonus', 'cooldown'))
  })

  it('words every other reason as reasonText does, and a target of an unknown bonus too', () => {
    for (const reason of [...KNOWN_REASONS.bonus, 'over', 'moon']) {
      expect(bonusReasonText(reason, 'haste'), reason).toBe(
        reason === 'target' ? 'Drop it on a plant' : reasonText('bonus', reason),
      )
    }
    expect(bonusReasonText('target', null)).toBe(reasonText('bonus', 'target'))
  })

  it('are short plain sentences', () => {
    for (const [kind, text] of Object.entries(BONUS_TARGET)) {
      expect(text, kind).toBeTruthy()
      expectPlain(text, 6)
    }
  })
})

describe('the notes in the selection panel', () => {
  it('are short plain sentences', () => {
    for (const [name, text] of Object.entries(NOTES)) {
      expect(text, name).toBeTruthy()
      expectPlain(text, 7)
    }
  })

  it('have the words the HUD contract names', () => {
    expect(FINAL_NOTE).toBe('Final until the wave ends')
    expect(UPGRADE_NOTE_CAP).toBe('Not on this level')
    expect(UPGRADE_NOTE_UNDO).toBe('Undo until you call the wave')
    expect(SELL_NOTE_FULL).toBe('Full refund until you call the wave')
    expect(SELL_NOTE_WAVE).toBe('Roots hold while bugs are about')
  })

  it('say what the toast says, from one source', () => {
    expect(SELL_NOTE_WAVE).toBe(reasonText('sell', 'wave'))
    expect(UPGRADE_NOTE_CAP).toBe(reasonText('upgrade', 'cap'))
  })

  it('tell a grow the purse cannot pay for how much is missing', () => {
    expect(growNote('dew', 15)).toBe('Need 15 more dew')
    expect(growNote('dew', 1)).toBe('Need 1 more dew')
  })

  it('fall back to the toast words for any other refusal of a grow, and say nothing when it is allowed', () => {
    expect(growNote(null, 0)).toBe('')
    expect(growNote('notAttacker', 0)).toBe(reasonText('grow', 'notAttacker'))
    expect(growNote('over', 0)).toBe('')
  })
})

describe('upgradeNote', () => {
  it('tells how much dew is missing, in calm and during a wave', () => {
    expect(upgradeNote('dew', 20, false)).toBe('Need 20 more dew')
    expect(upgradeNote('dew', 20, true)).toBe('Need 20 more dew')
  })

  it('says the cap holds it back', () => {
    expect(upgradeNote('cap', 0, false)).toBe(UPGRADE_NOTE_CAP)
    expect(upgradeNote('cap', 0, true)).toBe(UPGRADE_NOTE_CAP)
  })

  it('reminds that a tier bought in calm can be undone, and leaves the wave to the padlock', () => {
    expect(upgradeNote(null, 0, false)).toBe(UPGRADE_NOTE_UNDO)
    // During a wave the words are SelectionInfo.finalNote, which every layout shows.
    expect(upgradeNote(null, 0, true)).toBe('')
  })

  it('promises no Undo on a plant placed in this calm (row 133: its sale returns everything)', () => {
    expect(upgradeNote(null, 0, false, false)).toBe('')
    expect(upgradeNote(null, 0, false, true)).toBe(UPGRADE_NOTE_UNDO)
    expect(upgradeNote('dew', 20, false, false)).toBe('Need 20 more dew')
    expect(upgradeNote('cap', 0, false, false)).toBe(UPGRADE_NOTE_CAP)
  })

  it('falls back to the toast words for every other refusal and says nothing when the level is over', () => {
    for (const reason of KNOWN_REASONS.upgrade) {
      if (reason === 'dew') continue
      expect(upgradeNote(reason, 0, false), reason).toBe(reasonText('upgrade', reason))
    }
    expect(upgradeNote('over', 0, false)).toBe('')
  })
})

describe('undoNote', () => {
  it('names the wall a grow goes back to', () => {
    expect(undoNote('lancegrass', { kind: 'bramblet', tier: 1 }, 'Bramblet')).toBe('Back to Bramblet')
  })

  it('says the tier an upgrade goes back to', () => {
    expect(undoNote('lancegrass', { kind: 'lancegrass', tier: 1 }, 'Lancegrass')).toBe('Back to tier 1')
    expect(undoNote('lancegrass', { kind: 'lancegrass', tier: 2 }, 'Lancegrass')).toBe('Back to tier 2')
  })

  it('is empty when the press is a sale', () => {
    expect(undoNote('lancegrass', null, '')).toBe('')
  })
})
