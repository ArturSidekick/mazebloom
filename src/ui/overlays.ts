/**
 * The two full-screen sheets over a level: paused, and the result (won or lost).
 */
import { APPLE_STAGES, appleBiteStage, drawApple, iconCanvas } from '../render/art/index.ts'
import { attrSetter, button, decorative, el, hiddenSetter, textSetter } from './dom.ts'
import { fraction, resultKillsLine, resultTitle, resultWaveLine } from './format.ts'
import type { HudHandlers, PlayingHud, ResultInfo } from './types.ts'

export interface PausedSheet {
  root: HTMLElement
  /** The control to focus when the sheet opens. */
  primary: HTMLElement
  update(hud: PlayingHud): void
}

function sheet(className: string, label: string, ...children: Node[]): HTMLElement {
  const card = el('div', 'mb-sheet', ...children)
  const root = el('div', `mb-overlay ${className}`, card)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', label)
  root.hidden = true
  return root
}

export function createPaused(handlers: HudHandlers): PausedSheet {
  const where = el('p', 'mb-sheet__sub')
  const resume = button('mb-btn mb-btn--go', 'Resume')
  resume.addEventListener('click', () => handlers.togglePause())
  const restart = button('mb-btn', 'Restart')
  restart.addEventListener('click', () => handlers.restart())
  const menu = button('mb-btn', 'Menu')
  menu.addEventListener('click', () => handlers.toMenu())
  const root = sheet(
    'mb-paused',
    'Paused',
    el('h2', 'mb-sheet__title', 'Paused'),
    where,
    el('div', 'mb-sheet__actions', resume, restart, menu),
  )
  const setWhere = textSetter(where)
  return {
    root,
    primary: resume,
    update(hud) {
      setWhere(`${hud.levelName}, wave ${fraction(hud.waveNumber, hud.waveCount)}`)
    },
  }
}

export interface ResultSheet {
  root: HTMLElement
  /** The control to focus when the sheet opens: Next level when there is one, else Replay. */
  primary(): HTMLElement
  update(result: ResultInfo): void
}

export function createResult(handlers: HudHandlers): ResultSheet {
  const ribbon = el('div', 'mb-ribbon', 'New best')
  const title = el('h2', 'mb-sheet__title')
  const level = el('p', 'mb-sheet__sub')

  const appleSlot = decorative(el('span', 'mb-result__apple'))
  const bitesNum = el('span', 'mb-result__num mb-num')
  const bitesNote = el('span', 'mb-result__note')
  const bites = el('div', 'mb-result__bites', appleSlot, el('div', 'mb-result__count', bitesNum, bitesNote))

  const kills = el('li')
  const wave = el('li')
  const stats = el('ul', 'mb-result__stats', kills, wave)

  const next = button('mb-btn mb-btn--go', 'Next level')
  next.addEventListener('click', () => handlers.nextLevel())
  const replay = button('mb-btn', 'Replay')
  replay.addEventListener('click', () => handlers.restart())
  const menu = button('mb-btn', 'Menu')
  menu.addEventListener('click', () => handlers.toMenu())

  const root = sheet(
    'mb-result',
    'Result',
    ribbon,
    title,
    level,
    el('div', 'mb-result__body', bites, stats),
    el('div', 'mb-sheet__actions', next, replay, menu),
  )

  const setLabel = attrSetter(root, 'aria-label')
  const setOutcome = attrSetter(root, 'data-outcome')
  const setRibbonHidden = hiddenSetter(ribbon)
  const setTitle = textSetter(title)
  const setLevel = textSetter(level)
  const setBitesNum = textSetter(bitesNum)
  const setBitesNote = textSetter(bitesNote)
  const setKills = textSetter(kills)
  const setWave = textSetter(wave)
  const setNextHidden = hiddenSetter(next)
  // Replay is the main action when there is no next level to go to
  const setReplayClass = attrSetter(replay, 'class')

  // The apple is drawn with the bites it really took. One canvas per bite stage, made on demand.
  const apples = new Map<number, HTMLCanvasElement>()
  let stageShown = -1
  let hasNext = false

  return {
    root,
    primary: () => (hasNext ? next : replay),
    update(result) {
      const outcome = resultTitle(result.won)
      setLabel(outcome)
      setOutcome(result.won ? 'won' : 'lost')
      setRibbonHidden(!result.newBest)
      setTitle(outcome)
      setLevel(result.levelName)
      setBitesNum(String(result.bitesLeft))
      setBitesNote(`of ${result.maxBites} bites left`)
      setKills(resultKillsLine(result.kills))
      setWave(resultWaveLine(result))
      hasNext = result.nextLevelId !== null
      setNextHidden(!hasNext)
      setReplayClass(hasNext ? 'mb-btn' : 'mb-btn mb-btn--go')

      const stage = result.won ? appleBiteStage(result.bitesLeft, result.maxBites) : APPLE_STAGES - 1
      if (stage !== stageShown) {
        stageShown = stage
        let apple = apples.get(stage)
        if (!apple) {
          const { bitesLeft, maxBites } = result.won ? result : { bitesLeft: 0, maxBites: 1 }
          apple = iconCanvas(84, (ctx, px) => {
            ctx.translate(0, 0.06)
            ctx.scale(0.88, 0.88)
            drawApple(ctx, {
              px: px / 0.88,
              t: 0,
              bitesLeft,
              maxBites,
              lookX: 0,
              lookY: 0,
              fear: 0,
              flinch: 0,
            })
          })
          apples.set(stage, apple)
        }
        appleSlot.replaceChildren(apple)
      }
    },
  }
}
