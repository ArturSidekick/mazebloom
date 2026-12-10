/**
 * The settings sheet: sound volume (a native slider, beside the mute toggle), motion and the speed a
 * level starts at (native radio groups: one tab stop each, the arrow keys choose), and "Reset
 * progress", which asks for a second press. The sheet holds no setting of its own: every control
 * reports its change and shows what the next SettingsView says.
 */
import { glyph } from './icons.ts'
import { attrSetter, button, decorative, el, styleSetter, textSetter } from './dom.ts'
import {
  listKey,
  MOTION_ORDER,
  motionAria,
  motionLabel,
  resetNote,
  resetText,
  speedLabel,
  VOLUME_STEP,
  volumeText,
  volumeValue,
} from './format.ts'
import { dialog, scroller } from './sheet.ts'
import { soundButton } from './topbar.ts'
import type { HudHandlers, MotionSetting, SettingsView } from './types.ts'

export interface SettingsSheet {
  root: HTMLElement
  /** The control to focus when the sheet opens: the volume slider. */
  primary: HTMLElement
  update(view: SettingsView): void
}

interface Choice {
  root: HTMLElement
  input: HTMLInputElement
  word: HTMLElement
  note: HTMLElement
  /** Checks or unchecks it, touching the input only when the model's answer changes. */
  check(on: boolean): void
}

/**
 * One choice of a radio group. The native radio is the visible box of the choice (hud.css draws it),
 * so it is the tap target, the focus ring and the checked mark at once; the words lie on top of it
 * and let every press through.
 */
function choice(group: string, value: string): Choice {
  const input = el('input', 'mb-choice__box')
  input.type = 'radio'
  input.name = group
  input.value = value
  const word = el('span', 'mb-choice__word')
  const note = el('span', 'mb-choice__note')
  const root = el('label', 'mb-choice', input, decorative(el('span', 'mb-choice__words', word, note)))
  let last: boolean | undefined
  return {
    root,
    input,
    word,
    note,
    check(on) {
      if (on === last && input.checked === on) return
      last = on
      input.checked = on
    },
  }
}

function fieldset(title: string, ...children: Node[]): HTMLFieldSetElement {
  return el('fieldset', 'mb-set', el('legend', 'mb-set__head', title), ...children)
}

export function createSettings(handlers: HudHandlers): SettingsSheet {
  // sound: the mute toggle, the slider, and the level in words
  const sound = soundButton(handlers)
  const slider = el('input', 'mb-slider')
  slider.type = 'range'
  slider.min = '0'
  slider.max = '100'
  slider.step = String(VOLUME_STEP)
  slider.setAttribute('aria-label', 'Sound volume')
  slider.addEventListener('input', () => handlers.setSoundVolume(Number(slider.value) / 100))
  const level = el('span', 'mb-set__value mb-num')
  const soundSet = el(
    'section',
    'mb-set',
    el('h3', 'mb-set__head', 'Sound'),
    el('div', 'mb-set__row', sound.root, slider, decorative(level)),
  )

  // motion: the system's choice says what the system asks for right now
  const motions = MOTION_ORDER.map((motion) => {
    const c = choice('mb-motion', motion)
    c.input.addEventListener('change', () => {
      if (c.input.checked) handlers.setMotion(motion as MotionSetting)
    })
    return { motion, ...c }
  })
  const motionSet = fieldset('Motion', el('div', 'mb-choices', ...motions.map((m) => m.root)))

  // the speed a level starts at, from the speeds on offer
  const speedRow = el('div', 'mb-choices')
  const speedSet = fieldset('Starting speed', speedRow)
  let speeds: { speed: number; choice: Choice }[] = []
  let speedsKey = '\u0000'

  // reset progress: the first press arms it and changes its words, the second clears
  const resetWords = el('span', 'mb-reset__words')
  const reset = button('mb-btn mb-reset', glyph('cross', 18), resetWords)
  reset.addEventListener('click', () => handlers.resetProgress())
  const note = el('p', 'mb-reset__note')
  note.id = 'mb-reset-note'
  reset.setAttribute('aria-describedby', note.id)
  const resetSet = el('section', 'mb-set mb-set--reset', el('h3', 'mb-set__head', 'Progress'), reset, note)

  const back = button('mb-btn mb-btn--go', 'Back')
  back.addEventListener('click', () => handlers.closeSettings())

  const root = dialog(
    'mb-settings',
    'Settings',
    [
      el('h2', 'mb-sheet__title', 'Settings'),
      scroller('mb-settings__body', soundSet, motionSet, speedSet, resetSet),
      el('div', 'mb-sheet__actions', back),
    ],
    true,
  )

  const setLevel = textSetter(level)
  const setFill = styleSetter(slider, '--fill')
  const setValueText = attrSetter(slider, 'aria-valuetext')
  const setQuiet = attrSetter(soundSet, 'data-muted')
  const setResetWords = textSetter(resetWords)
  const setArmed = attrSetter(reset, 'data-armed')
  const setNote = textSetter(note)
  let volume: number | undefined
  let systemReduced: boolean | undefined

  return {
    root,
    primary: slider,
    update(view) {
      sound.update(view.muted)
      const value = volumeValue(view.soundVolume)
      // only a change of the model moves the knob, so a slow answer never fights a finger dragging it
      if (value !== volume) {
        volume = value
        slider.value = String(value)
      }
      setFill(`${value}%`)
      setLevel(volumeText(view))
      setValueText(volumeText(view))
      setQuiet(view.muted ? '' : null)

      if (view.systemReduced !== systemReduced) {
        systemReduced = view.systemReduced
        for (const m of motions) {
          const words = motionLabel(m.motion, view.systemReduced)
          m.word.textContent = words.word
          m.note.textContent = words.note
          m.input.setAttribute('aria-label', motionAria(m.motion, view.systemReduced))
        }
      }
      for (const m of motions) m.check(m.motion === view.motion)

      const nextSpeeds = listKey(view.speeds)
      if (nextSpeeds !== speedsKey) {
        speedsKey = nextSpeeds
        speeds = view.speeds.map((speed) => {
          const c = choice('mb-speed', String(speed))
          c.word.textContent = speedLabel(speed)
          c.input.setAttribute('aria-label', `${speedLabel(speed)} speed`)
          c.input.addEventListener('change', () => {
            if (c.input.checked) handlers.setDefaultSpeed(speed)
          })
          return { speed, choice: c }
        })
        speedRow.replaceChildren(...speeds.map((s) => s.choice.root))
      }
      for (const s of speeds) s.choice.check(s.speed === view.speed)

      setResetWords(resetText(view.resetArmed))
      setArmed(view.resetArmed ? '' : null)
      setNote(resetNote(view.resetArmed))
    },
  }
}
