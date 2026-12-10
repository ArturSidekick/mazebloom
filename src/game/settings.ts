/**
 * The settings sheet (headless): sound volume, motion and the starting speed change the save, and
 * "Reset progress" asks for a second press. The time is always passed in (milliseconds on any steady
 * clock, such as performance.now()), so the module reads no clock and the tests need none.
 *
 * Reset progress: the first press arms the button and clears nothing. It disarms 5 seconds later, when
 * any other control of the sheet is used and when the sheet is closed; a press after that only arms it
 * again. The second press, while armed, erases both save keys and puts every setting back.
 */
import type { MotionSetting, SettingsView } from '../ui/types.ts'
import { SPEEDS } from '../ui/format.ts'
import { clearSave, defaultSave, isOfferedSpeed, type SaveData, type StorageLike } from './save.ts'

/** How long the armed button waits for its second press. */
export const RESET_ARM_MS = 5000

/** The sheet's own state: when Reset progress was armed, or null. */
export interface SheetState {
  armedAt: number | null
}

/** A change made on the sheet: the new save and the sheet, disarmed. */
export interface SheetChange {
  save: SaveData
  sheet: SheetState
}

/** The sheet as it opens: nothing armed. */
export function openSheet(): SheetState {
  return { armedAt: null }
}

/** The sheet as it closes: closing disarms. */
export function closeSheet(): SheetState {
  return { armedAt: null }
}

/** Armed, and its 5 seconds not yet over at `now`. */
export function isArmed(sheet: SheetState, now: number): boolean {
  return sheet.armedAt !== null && now - sheet.armedAt >= 0 && now - sheet.armedAt < RESET_ARM_MS
}

function withSettings(save: SaveData, patch: Partial<SaveData['settings']>): SaveData {
  return { ...save, settings: { ...save.settings, ...patch } }
}

/** The volume slider: 0..1, clamped. A value that is not a number changes nothing but still disarms. */
export function setSoundVolume(save: SaveData, volume: number): SheetChange {
  const next = Number.isFinite(volume)
    ? withSettings(save, { soundVolume: Math.min(1, Math.max(0, volume)) })
    : save
  return { save: next, sheet: openSheet() }
}

/** The motion choice. An unknown word changes nothing but still disarms. */
export function setMotion(save: SaveData, motion: MotionSetting): SheetChange {
  const known = motion === 'system' || motion === 'reduced' || motion === 'full'
  return { save: known ? withSettings(save, { motion }) : save, sheet: openSheet() }
}

/** The speed a level starts at: one of the speeds on offer. Any other changes nothing but still disarms. */
export function setStartSpeed(save: SaveData, speed: number): SheetChange {
  return { save: isOfferedSpeed(speed) ? withSettings(save, { speed }) : save, sheet: openSheet() }
}

/** Sound on or off. A control of the sheet like the others, so it disarms too. */
export function setMuted(save: SaveData, muted: boolean): SheetChange {
  return { save: withSettings(save, { muted }), sheet: openSheet() }
}

/**
 * "Reset progress" was pressed at `now`. While armed, the press clears (`clear` true: the shell then
 * calls eraseProgress, resets the audio and goes to the menu of a fresh game); otherwise it arms.
 */
export function pressReset(sheet: SheetState, now: number): { sheet: SheetState; clear: boolean } {
  if (isArmed(sheet, now)) return { sheet: openSheet(), clear: true }
  return { sheet: { armedAt: now }, clear: false }
}

/**
 * The second press's work on the save: both keys removed (with only v2 gone, the migration would bring
 * the old progress back) and a fresh save in memory, every setting at its default and nothing muted.
 */
export function eraseProgress(storage: StorageLike | null): SaveData {
  clearSave(storage)
  return defaultSave()
}

/** Whether the game moves less: the player's choice, or the system's when the choice is 'system'. */
export function motionReduced(motion: MotionSetting, systemReduced: boolean): boolean {
  return motion === 'reduced' || (motion === 'system' && systemReduced)
}

/** What the sheet shows at `now`. `systemReduced`: what prefers-reduced-motion asks for right now. */
export function settingsView(
  save: SaveData,
  sheet: SheetState,
  now: number,
  systemReduced: boolean,
): SettingsView {
  return {
    soundVolume: save.settings.soundVolume,
    muted: save.settings.muted,
    motion: save.settings.motion,
    systemReduced,
    speed: save.settings.speed,
    speeds: [...SPEEDS],
    resetArmed: isArmed(sheet, now),
  }
}
