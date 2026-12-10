/**
 * The slim top bar: where you are (level, wave), what you play for (the two open stars), what you have
 * (apple bites, dew) and the three round controls (pause, speed, sound).
 *
 * The left block is one button, the second door to the pause sheet: the wave counter alone is a line of
 * 12 px type, and a tap target must be 44 px. So the level's name, the wave and the goals are pressed
 * as one, and the sheet they open is where each of them is said in full (the wave as a list, the Dare
 * as a sentence).
 */
import { appleIcon, dareIcon, dewIcon } from '../render/art/index.ts'
import type { Dare } from '../sim/types.ts'
import {
  attrSetter,
  button,
  classSetter,
  decorative,
  el,
  fluid,
  hiddenSetter,
  playOnce,
  reducedMotion,
  textSetter,
} from './dom.ts'
import {
  COUNT_UP_MS,
  countUp,
  crispLook,
  dareLook,
  fraction,
  nextSpeed,
  speedLabel,
  whereAria,
} from './format.ts'
import { glyph } from './icons.ts'
import { starSlot } from './marks.ts'
import type { Goals, HudHandlers, PlayingHud } from './types.ts'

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

/** A star changed its shape (cracked, or earned): it jumps once. The new shape is the message. */
function pulse(node: Element): void {
  playOnce(node, [{ transform: 'scale(1)' }, { transform: 'scale(1.6)' }, { transform: 'scale(1)' }], 320)
}

interface GoalsRow {
  root: HTMLElement
  /** `quiet`: nothing pulses (the first frame of an attempt, or the goals have only just appeared). */
  update(goals: Goals, quiet: boolean): void
}

/**
 * The two stars still to play for: Crisp with the bites it asks for, the Dare with the picture of what
 * it counts and its short counter. Each star says its state by its shape (stencil, gold, cracked).
 */
function goalsRow(): GoalsRow {
  // drawn for the desktop's size; hud.css sets the smaller one of a phone
  const crispStar = starSlot(18)
  const crispNum = el('span', 'mb-num')
  const crispWhat = el('span', 'mb-goal__what', fluid(appleIcon(16)))
  const crisp = el('span', 'mb-goal mb-goal--crisp', crispStar.root, crispWhat, crispNum)

  const dareStar = starSlot(18)
  const dareWhat = el('span', 'mb-goal__what')
  const dareNum = el('span', 'mb-goal__count mb-num')
  const dare = el('span', 'mb-goal mb-goal--dare', dareStar.root, dareWhat, dareNum)

  const root = decorative(el('span', 'mb-goals', crisp, dare))
  const setCrispNum = textSetter(crispNum)
  const setDareNum = textSetter(dareNum)
  const setDareNumHidden = hiddenSetter(dareNum)
  // over its limit while that can still be undone: the counter stands in a ringed plate, a shape
  const setOver = classSetter(dare, 'is-over')
  const dareIcons = new Map<Dare['kind'], HTMLCanvasElement>()
  let dareKind: Dare['kind'] | null = null
  return {
    root,
    update(goals, quiet) {
      const crispChanged = crispStar.set(crispLook(goals))
      setCrispNum(String(goals.crisp.bites))
      const dareChanged = dareStar.set(dareLook(goals))
      if (goals.dare.kind !== dareKind) {
        dareKind = goals.dare.kind
        let icon = dareIcons.get(dareKind)
        if (!icon) {
          icon = fluid(dareIcon(dareKind, 16))
          dareIcons.set(dareKind, icon)
        }
        dareWhat.replaceChildren(icon)
      }
      setDareNum(goals.dare.progress)
      setDareNumHidden(goals.dare.progress === '')
      setOver(goals.dare.over)
      if (quiet) return
      if (crispChanged) pulse(crispStar.root)
      if (dareChanged) pulse(dareStar.root)
    },
  }
}

export function createTopBar(handlers: HudHandlers): TopBar {
  const label = el('span', 'mb-top__label mb-num')
  const name = el('span', 'mb-top__name')
  const wave = el('b', 'mb-num')
  const goals = goalsRow()
  // The goals are a sibling of the wave line, not part of it: its text stays "Wave 3 / 6".
  const where = button(
    'mb-top__where',
    el('span', 'mb-top__title', label, name),
    el('span', 'mb-top__wave', 'Wave ', wave),
    goals.root,
  )
  where.addEventListener('click', () => handlers.togglePause())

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
  const setLabel = textSetter(label)
  const setLabelHidden = hiddenSetter(label)
  const setWave = textSetter(wave)
  const setWhereLabel = attrSetter(where, 'aria-label')
  const setGoalsHidden = hiddenSetter(goals.root)
  // hud.css gives the block a third line for the goals on a narrow screen
  const setHasGoals = attrSetter(where, 'data-goals')
  let hadGoals = false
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
      setLabel(hud.levelLabel)
      setLabelHidden(hud.levelLabel === '')
      setWave(fraction(hud.waveNumber, hud.waveCount))
      setWhereLabel(whereAria(hud))
      setGoalsHidden(hud.goals === null)
      setHasGoals(hud.goals ? '' : null)
      if (hud.goals) goals.update(hud.goals, fresh || !hadGoals)
      hadGoals = hud.goals !== null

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
