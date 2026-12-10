/**
 * The slim top bar: where you are (level, wave), what you have (apple bites, dew) and the three round
 * controls (pause, speed, sound).
 */
import { appleIcon, dewIcon } from '../render/art/index.ts'
import {
  attrSetter,
  button,
  classSetter,
  decorative,
  el,
  fluid,
  playOnce,
  reducedMotion,
  textSetter,
} from './dom.ts'
import { COUNT_UP_MS, countUp, fraction, nextSpeed, speedLabel } from './format.ts'
import { glyph } from './icons.ts'
import type { HudHandlers, PlayingHud } from './types.ts'

export interface SoundButton {
  root: HTMLButtonElement
  update(muted: boolean): void
}

/** The sound toggle, used by the top bar and by the menu. */
export function soundButton(handlers: HudHandlers): SoundButton {
  const root = button('mb-round mb-sound', glyph('sound'), glyph('muted'))
  root.setAttribute('aria-label', 'Mute sound')
  root.addEventListener('click', () => handlers.toggleMute())
  const setMuted = classSetter(root, 'is-muted')
  const setPressed = attrSetter(root, 'aria-pressed')
  return {
    root,
    update(muted) {
      setMuted(muted)
      setPressed(muted ? 'true' : 'false')
    },
  }
}

export interface TopBar {
  root: HTMLElement
  /** The dew icon, where collected dew flies to. */
  dewIcon: HTMLElement
  /** `fresh` is true on the first frame of a level: values snap into place without animation. */
  update(hud: PlayingHud, fresh: boolean, now: number): void
}

export function createTopBar(handlers: HudHandlers): TopBar {
  const name = el('span', 'mb-top__name')
  const wave = el('b', 'mb-num')
  const where = el('div', 'mb-top__where', name, el('span', 'mb-top__wave', 'Wave ', wave))

  const apple = decorative(fluid(appleIcon(28)))
  const bitesText = decorative(el('span', 'mb-num'))
  const flash = decorative(el('span', 'mb-stat__flash'))
  const bites = el('div', 'mb-stat mb-stat--bites', flash, apple, bitesText)
  bites.setAttribute('role', 'img')

  const dew = decorative(fluid(dewIcon(28)))
  const dewText = decorative(el('span', 'mb-num'))
  const dewStat = el('div', 'mb-stat mb-stat--dew', dew, dewText)
  dewStat.setAttribute('role', 'img')

  const pause = button('mb-round mb-pause', glyph('pause'), glyph('play'))
  pause.addEventListener('click', () => handlers.togglePause())
  const speedText = el('span', 'mb-num')
  const speed = button('mb-round mb-speed', speedText)
  let currentSpeed = 1
  // Step from the speed just asked for, not the one the last frame showed: two presses inside one frame
  // must step twice. The next frame overwrites it with what the shell really runs.
  speed.addEventListener('click', () => {
    currentSpeed = nextSpeed(currentSpeed)
    handlers.setSpeed(currentSpeed)
  })
  const sound = soundButton(handlers)

  const root = el(
    'header',
    'mb-top',
    where,
    el('div', 'mb-top__stats', bites, dewStat),
    el('div', 'mb-top__controls', pause, speed, sound.root),
  )

  const setName = textSetter(name)
  const setWave = textSetter(wave)
  const setBites = textSetter(bitesText)
  const setBitesLabel = attrSetter(bites, 'aria-label')
  const setDew = textSetter(dewText)
  const setDewLabel = attrSetter(dewStat, 'aria-label')
  const setPaused = classSetter(pause, 'is-paused')
  const setPauseLabel = attrSetter(pause, 'aria-label')
  const setSpeed = textSetter(speedText)
  const setSpeedLabel = attrSetter(speed, 'aria-label')

  let lastBites = 0
  let dewTarget = 0
  let dewShown = 0
  let roll: { from: number; to: number; start: number } | null = null

  return {
    root,
    dewIcon: dew,
    update(hud, fresh, now) {
      setName(hud.levelName)
      setWave(fraction(hud.waveNumber, hud.waveCount))

      setBites(fraction(hud.bites, hud.maxBites))
      setBitesLabel(`Apple: ${hud.bites} of ${hud.maxBites} bites left`)
      if (!fresh && hud.bites < lastBites) {
        // a bite: the apple jumps and the counter flashes danger red for a moment
        playOnce(
          apple,
          [{ transform: 'scale(1)' }, { transform: 'scale(1.5) rotate(-12deg)' }, { transform: 'scale(1)' }],
          380,
        )
        playOnce(flash, [{ opacity: 0.9 }, { opacity: 0 }], 520)
      }
      lastBites = hud.bites

      if (fresh || reducedMotion()) {
        roll = null
        dewShown = hud.dew
      } else if (hud.dew !== dewTarget) {
        roll = { from: dewShown, to: hud.dew, start: now }
        playOnce(
          dew,
          [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }],
          260,
        )
      }
      dewTarget = hud.dew
      if (roll) {
        const elapsed = now - roll.start
        dewShown = countUp(roll.from, roll.to, elapsed)
        if (elapsed >= COUNT_UP_MS) roll = null
      }
      setDew(String(dewShown))
      setDewLabel(`Dew: ${hud.dew}`)

      setPaused(hud.paused)
      setPauseLabel(hud.paused ? 'Resume' : 'Pause')
      currentSpeed = hud.speed
      setSpeed(speedLabel(hud.speed))
      setSpeedLabel(`Speed ${hud.speed}x. Change to ${nextSpeed(hud.speed)}x`)
      sound.update(hud.muted)
    },
  }
}
