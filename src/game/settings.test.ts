import { describe, expect, it } from 'vitest'
import { SPEEDS } from '../ui/format.ts'
import {
  defaultSave,
  loadSave,
  SAVE_KEY,
  SAVE_KEY_V1,
  writeSave,
  type SaveData,
  type StorageLike,
} from './save.ts'
import {
  closeSheet,
  eraseProgress,
  isArmed,
  motionReduced,
  openSheet,
  pressReset,
  RESET_ARM_MS,
  setMotion,
  setMuted,
  setSoundVolume,
  setStartSpeed,
  settingsView,
  type SheetState,
} from './settings.ts'
import { TEST_CAMPAIGN, TEST_DEFS } from './testkit.ts'

function memory(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
  }
}

/** The sheet armed at time 1000. */
function armed(): SheetState {
  return pressReset(openSheet(), 1000).sheet
}

describe('the settings change the save', () => {
  it('the volume slider sets the sound volume, clamped to 0..1', () => {
    expect(setSoundVolume(defaultSave(), 0.4).save.settings.soundVolume).toBe(0.4)
    expect(setSoundVolume(defaultSave(), 3).save.settings.soundVolume).toBe(1)
    expect(setSoundVolume(defaultSave(), -1).save.settings.soundVolume).toBe(0)
    const save = defaultSave()
    expect(setSoundVolume(save, Number.NaN).save).toBe(save)
  })

  it('the motion choice sets the motion', () => {
    for (const motion of ['system', 'reduced', 'full'] as const) {
      expect(setMotion(defaultSave(), motion).save.settings.motion).toBe(motion)
    }
    const save = defaultSave()
    expect(setMotion(save, 'wild' as never).save).toBe(save)
  })

  it('the starting speed takes a speed the game offers, and nothing else', () => {
    for (const speed of SPEEDS) expect(setStartSpeed(defaultSave(), speed).save.settings.speed).toBe(speed)
    const save = defaultSave()
    for (const speed of [0, 2.5, 7, Number.NaN])
      expect(setStartSpeed(save, speed).save, String(speed)).toBe(save)
  })

  it('mute is kept in the settings', () => {
    expect(setMuted(defaultSave(), true).save.settings.muted).toBe(true)
  })

  it('a change returns a new save and leaves the rest as it was', () => {
    const before: SaveData = { ...defaultSave(), seen: ['plant:bramblet'] }
    const after = setSoundVolume(before, 0.5).save
    expect(after).toEqual({ ...before, settings: { ...before.settings, soundVolume: 0.5 } })
    expect(before.settings.soundVolume).toBe(1)
  })

  it('a changed setting survives a write and a load', () => {
    const storage = memory()
    let save = setSoundVolume(defaultSave(), 0.3).save
    save = setMotion(save, 'reduced').save
    save = setStartSpeed(save, 3).save
    writeSave(storage, save)
    expect(loadSave(storage, TEST_CAMPAIGN, TEST_DEFS, {}).settings).toEqual({
      soundVolume: 0.3,
      muted: false,
      motion: 'reduced',
      speed: 3,
    })
  })
})

describe('the settings sheet as it is shown', () => {
  it('shows the save`s settings, the speeds on offer and whether reset is armed', () => {
    const save = setStartSpeed(setSoundVolume(defaultSave(), 0.5).save, 2).save
    expect(settingsView(save, openSheet(), 0, true)).toEqual({
      soundVolume: 0.5,
      muted: false,
      motion: 'system',
      systemReduced: true,
      speed: 2,
      speeds: [...SPEEDS],
      resetArmed: false,
    })
    expect(settingsView(save, armed(), 1000, false).resetArmed).toBe(true)
    expect(settingsView(save, armed(), 1000 + RESET_ARM_MS, false).resetArmed).toBe(false)
  })

  it('motion is reduced by choice, or by the system when the choice is system', () => {
    expect(motionReduced('reduced', false)).toBe(true)
    expect(motionReduced('full', true)).toBe(false)
    expect(motionReduced('system', true)).toBe(true)
    expect(motionReduced('system', false)).toBe(false)
  })
})

describe('reset progress asks for a second press', () => {
  it('the first press arms the button and clears nothing', () => {
    const press = pressReset(openSheet(), 1000)
    expect(press.clear).toBe(false)
    expect(isArmed(press.sheet, 1000)).toBe(true)
  })

  it('a second press within 5 seconds clears', () => {
    const press = pressReset(armed(), 1000 + RESET_ARM_MS - 1)
    expect(press.clear).toBe(true)
    expect(isArmed(press.sheet, 1000 + RESET_ARM_MS - 1)).toBe(false)
  })

  it('it disarms after 5 seconds of passed-in time, and a press then only arms again', () => {
    expect(isArmed(armed(), 1000 + RESET_ARM_MS - 1)).toBe(true)
    expect(isArmed(armed(), 1000 + RESET_ARM_MS)).toBe(false)
    const late = pressReset(armed(), 1000 + RESET_ARM_MS)
    expect(late.clear).toBe(false)
    expect(isArmed(late.sheet, 1000 + RESET_ARM_MS)).toBe(true)
    expect(pressReset(late.sheet, 1000 + RESET_ARM_MS + 10).clear).toBe(true)
  })

  it('it disarms when another control of the sheet is used, even one that changes nothing', () => {
    const save = defaultSave()
    const controls = [
      setSoundVolume(save, 0.2),
      setSoundVolume(save, Number.NaN),
      setMotion(save, 'full'),
      setStartSpeed(save, 2),
      setStartSpeed(save, 9),
      setMuted(save, true),
    ]
    for (const change of controls) {
      expect(isArmed(change.sheet, 1000)).toBe(false)
      expect(pressReset(change.sheet, 1001).clear).toBe(false)
    }
  })

  it('it disarms when the sheet is closed, and a reopened sheet starts disarmed', () => {
    expect(isArmed(closeSheet(), 1000)).toBe(false)
    expect(pressReset(closeSheet(), 1001).clear).toBe(false)
    expect(isArmed(openSheet(), 1000)).toBe(false)
  })

  it('a time that runs backwards does not count as armed', () => {
    expect(isArmed(armed(), 999)).toBe(false)
  })

  it('the second press clears both save keys and restores every default', () => {
    const storage = memory({
      [SAVE_KEY]: JSON.stringify({ levels: { a1: { bestBites: 12 } }, settings: { muted: true, speed: 2 } }),
      [SAVE_KEY_V1]: JSON.stringify({ best: { a1: 12 }, muted: true }),
      other: 'kept',
    })
    const save = eraseProgress(storage)
    expect(save).toEqual(defaultSave())
    expect(save.settings.muted).toBe(false)
    expect(storage.data).toEqual({ other: 'kept' })
    expect(loadSave(storage, TEST_CAMPAIGN, TEST_DEFS, {})).toEqual(defaultSave())
  })

  it('erasing where nothing can be stored still gives a fresh save', () => {
    expect(eraseProgress(null)).toEqual(defaultSave())
  })
})
