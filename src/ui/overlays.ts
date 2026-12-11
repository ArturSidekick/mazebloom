/**
 * The two full-screen sheets over a level: paused, and the result (won or lost).
 *
 * The pause sheet is where a phone reads what the bars abbreviate: both goals in words, the Dare's
 * sentence, and the whole next wave, one row per group. The result sheet shows the three stars of the
 * level; a star earned for the first time fills in (a pop, or, under reduced motion, simply filled).
 */
import {
  APPLE_STAGES,
  appleBiteStage,
  dareIcon,
  drawApple,
  iconCanvas,
  insectIcon,
  starIcon,
} from '../render/art/index.ts'
import {
  attrSetter,
  button,
  decorative,
  el,
  fluid,
  hiddenSetter,
  reducedMotion,
  styleSetter,
  textSetter,
} from './dom.ts'
import {
  BOSSES_TITLE,
  bossAria,
  bossBarTraits,
  bossesMoreLabel,
  bossPercent,
  chipLabel,
  chipsKey,
  crispGoalText,
  crispLook,
  dareLook,
  fraction,
  goalsAria,
  listKey,
  NO_WAVE_TEXT,
  openedText,
  resultKillsLine,
  resultTitle,
  resultWaveLine,
  resultWhere,
  STAR_FILL_MS,
  starDelay,
  starRowAria,
  starRows,
  waveTotalText,
  type StarLook,
} from './format.ts'
import { starSlot, traitBadge } from './marks.ts'
import { dialog, scroller } from './sheet.ts'
import type { BossBar, Goals, HudHandlers, PlayingHud, ResultInfo, WaveChip } from './types.ts'

export interface PausedSheet {
  root: HTMLElement
  /** The control to focus when the sheet opens. */
  primary: HTMLElement
  update(hud: PlayingHud): void
}

/** The word a goal's star wears beside its shape when it is no longer simply open. */
const LOOK_TAG: Record<StarLook, string> = { empty: '', filled: 'earned', cracked: 'lost' }

interface AimRow {
  root: HTMLElement
  update(look: StarLook, text: string, count: string, over: boolean): void
}

/** One goal in words: its star, what it asks, and its state as a word too. */
function aimRow(kind: 'crisp' | 'dare', icon: HTMLElement | null): AimRow {
  const star = starSlot(22)
  const text = el('span', 'mb-aim__text')
  const count = el('span', 'mb-aim__count mb-num')
  const tag = el('span', 'mb-aim__tag')
  const root = el('div', `mb-aim mb-aim--${kind}`, star.root, icon, text, count, tag)
  const setText = textSetter(text)
  const setCount = textSetter(count)
  const setCountHidden = hiddenSetter(count)
  const setTag = textSetter(tag)
  const setTagHidden = hiddenSetter(tag)
  const setOver = attrSetter(count, 'data-over')
  return {
    root,
    update(look, words, counter, over) {
      star.set(look)
      setText(words)
      setCount(counter)
      setCountHidden(counter === '')
      setOver(over ? '' : null)
      setTag(LOOK_TAG[look])
      setTagHidden(LOOK_TAG[look] === '')
    },
  }
}

/** One group of the next wave: its insect, its count, its traits with their words, its burrow. */
function waveRow(chip: WaveChip): HTMLElement {
  const traits = chip.traits.map((trait) => traitBadge(trait, 15))
  const row = el(
    'li',
    'mb-waverow',
    decorative(el('span', 'mb-waverow__icon', insectIcon(chip.insect, 30, chip.size))),
    // the count and the name, then the traits and the "new" mark, on one line where they fit, and the
    // marks on a line of their own where they do not: a name is never squeezed under its marks
    decorative(
      el(
        'span',
        'mb-waverow__main',
        el(
          'span',
          'mb-waverow__what',
          el('span', 'mb-waverow__count mb-num', String(chip.count)),
          el('span', 'mb-waverow__name', chip.name),
        ),
        el('span', 'mb-waverow__traits', ...traits, chip.fresh ? el('span', 'mb-new') : null),
      ),
    ),
    decorative(el('span', 'mb-waverow__burrow mb-num', String(chip.entrance))),
  )
  // the row is read as one sentence: "2 Shield Bug (armoured) from burrow 1, new"
  row.setAttribute('aria-label', chipLabel(chip))
  if (chip.fresh) row.dataset.fresh = ''
  return row
}

/** One boss alive: its icon, name, every trait with its word, its state, and its health. */
function bossRow(bar: BossBar): { root: HTMLElement; update(bar: BossBar): void } {
  const state = el('span', 'mb-bossrow__state')
  const percentText = el('span', 'mb-bossrow__pct mb-num')
  const fill = el('span', 'mb-boss__fill')
  const root = el(
    'li',
    'mb-waverow mb-bossrow',
    decorative(el('span', 'mb-waverow__icon', insectIcon(bar.kind, 30))),
    decorative(
      el(
        'span',
        'mb-waverow__main',
        el('span', 'mb-waverow__what', el('span', 'mb-waverow__name', bar.name)),
        // every trait in words but `boss`, which the list's head says
        el('span', 'mb-waverow__traits', ...bossBarTraits(bar.traits).map((t) => traitBadge(t, 15)), state),
      ),
    ),
    decorative(el('span', 'mb-bossrow__health', percentText, el('span', 'mb-boss__track', fill))),
  )
  root.dataset.insect = String(bar.insectId)
  const setState = textSetter(state)
  const setStateHidden = hiddenSetter(state)
  const setPercent = textSetter(percentText)
  const setFill = styleSetter(fill, 'width')
  const setLabel = attrSetter(root, 'aria-label')
  return {
    root,
    update(b) {
      setState(b.state)
      setStateHidden(b.state === '')
      setPercent(`${bossPercent(b.hp)}%`)
      setFill(`${bossPercent(b.hp)}%`)
      // the row is read as one sentence: "Rhinoceros Beetle (boss, charges), 60% health, charging"
      setLabel(bossAria(b))
    },
  }
}

export function createPaused(handlers: HudHandlers): PausedSheet {
  const where = el('p', 'mb-sheet__sub')
  const crisp = aimRow('crisp', null)
  const dareSlot = decorative(el('span', 'mb-aim__icon'))
  const dare = aimRow('dare', dareSlot)
  const aims = el('div', 'mb-aims', crisp.root, dare.root)

  const total = el('span', 'mb-wavelist__total mb-num')
  const head = el('h3', 'mb-wavelist__head', el('span', 'mb-wavelist__title', 'Next wave'), total)
  const rows = el('ul', 'mb-wavelist__rows')
  const none = el('p', 'mb-wavelist__none', NO_WAVE_TEXT)
  // the bosses alive, above the next wave: what the bars on the Call button abbreviate
  const bossHead = el('h3', 'mb-wavelist__head', el('span', 'mb-wavelist__title', BOSSES_TITLE))
  const bossRows = el('ul', 'mb-wavelist__rows mb-bossrows')
  const bossMore = el('p', 'mb-bossrows__more')
  const bossList = el('div', 'mb-bosslist', bossHead, bossRows, bossMore)
  const list = scroller('mb-wavelist', bossList, head, rows, none)

  const resume = button('mb-btn mb-btn--go', 'Resume')
  resume.addEventListener('click', () => handlers.togglePause())
  const restart = button('mb-btn', 'Restart')
  restart.addEventListener('click', () => handlers.restart())
  const menu = button('mb-btn', 'Menu')
  menu.addEventListener('click', () => handlers.toMenu())
  const guide = button('mb-btn mb-btn--tool', 'Field guide')
  guide.addEventListener('click', () => handlers.openGuide())
  const settings = button('mb-btn mb-btn--tool', 'Settings')
  settings.addEventListener('click', () => handlers.openSettings())

  const root = dialog(
    'mb-paused',
    'Paused',
    [
      el('h2', 'mb-sheet__title', 'Paused'),
      where,
      aims,
      list,
      el('div', 'mb-sheet__actions', resume, restart, menu, guide, settings),
    ],
    true,
  )

  const setWhere = textSetter(where)
  const setAimsHidden = hiddenSetter(aims)
  const setAimsLabel = attrSetter(aims, 'aria-label')
  const setTotal = textSetter(total)
  const setHeadHidden = hiddenSetter(head)
  const setNoneHidden = hiddenSetter(none)
  const setBossesHidden = hiddenSetter(bossList)
  const setBossMore = textSetter(bossMore)
  const setBossMoreHidden = hiddenSetter(bossMore)
  let waveKey = '\u0000'
  let bossKey = '\u0000'
  let bossViews: ReturnType<typeof bossRow>[] = []
  let dareKind = ''

  function updateGoals(goals: Goals | null): void {
    setAimsHidden(goals === null)
    if (!goals) return
    setAimsLabel(goalsAria(goals))
    crisp.update(crispLook(goals), crispGoalText(goals.crisp.bites), '', false)
    if (goals.dare.kind !== dareKind) {
      dareKind = goals.dare.kind
      dareSlot.replaceChildren(dareIcon(goals.dare.kind, 20))
    }
    dare.update(dareLook(goals), goals.dare.text, goals.dare.progress, goals.dare.over)
  }

  return {
    root,
    primary: resume,
    update(hud) {
      setWhere(`${hud.levelName}, wave ${fraction(hud.waveNumber, hud.waveCount)}`)
      updateGoals(hud.goals)
      const chips = hud.nextWave ?? []
      const key = chipsKey(hud.nextWave)
      if (key !== waveKey) {
        waveKey = key
        rows.replaceChildren(...chips.map(waveRow))
      }
      const bosses = hud.bosses
      const nextBosses = listKey(bosses.map((b) => `${b.insectId}:${b.kind}:${b.name}:${b.traits.join('+')}`))
      if (nextBosses !== bossKey) {
        bossKey = nextBosses
        bossViews = bosses.map(bossRow)
        bossRows.replaceChildren(...bossViews.map((view) => view.root))
      }
      bosses.forEach((bar, i) => bossViews[i]?.update(bar))
      setBossesHidden(bosses.length === 0)
      setBossMore(hud.bossesMore > 0 ? bossesMoreLabel(hud.bossesMore) : '')
      setBossMoreHidden(hud.bossesMore <= 0)
      setTotal(chips.length > 0 ? waveTotalText(chips) : '')
      setHeadHidden(chips.length === 0)
      setNoneHidden(chips.length > 0)
    },
  }
}

export interface ResultSheet {
  root: HTMLElement
  /** The control to focus when the sheet opens: Next level when there is one, else Replay. */
  primary(): HTMLElement
  /** `opening`: the sheet has just come up, so a star earned for the first time fills in now. */
  update(result: ResultInfo, opening: boolean): void
}

/** A star of the result: the empty stencil, with the filled star on top of it when it is held. */
function starRow(): {
  root: HTMLElement
  fill: HTMLElement
  set: (name: string, state: string, text: string, detail: string, label: string) => void
} {
  // drawn once at the largest size a sheet shows them; hud.css sets the size of the box
  const fill = el('span', 'mb-starrow__fill', fluid(starIcon('filled', 46)))
  const star = decorative(el('span', 'mb-starrow__star', fluid(starIcon('empty', 46)), fill))
  const text = el('span', 'mb-starrow__text')
  const detail = el('span', 'mb-starrow__detail mb-num')
  const tag = el('span', 'mb-starrow__tag')
  const root = el('li', 'mb-starrow', star, decorative(el('span', 'mb-starrow__words', text, detail, tag)))
  const setName = attrSetter(root, 'data-star')
  const setState = attrSetter(root, 'data-state')
  const setText = textSetter(text)
  const setDetail = textSetter(detail)
  const setTag = textSetter(tag)
  const setLabel = attrSetter(root, 'aria-label')
  return {
    root,
    fill,
    set(name, state, words, more, label) {
      setName(name)
      setState(state)
      setText(words)
      setDetail(more)
      // the state in a word beside the shape: "new" for a star earned now, "kept" for one from before
      setTag(state === 'new' ? 'new' : state === 'kept' ? 'kept' : '')
      setLabel(label)
    },
  }
}

export function createResult(handlers: HudHandlers): ResultSheet {
  const ribbon = el('div', 'mb-ribbon', 'New best')
  const title = el('h2', 'mb-sheet__title')
  const level = el('p', 'mb-sheet__sub')

  const starList = el('ul', 'mb-stars')
  const starViews = [starRow(), starRow(), starRow()]
  starList.append(...starViews.map((s) => s.root))

  const appleSlot = decorative(el('span', 'mb-result__apple'))
  const bitesNum = el('span', 'mb-result__num mb-num')
  const bitesNote = el('span', 'mb-result__note')
  const bites = el('div', 'mb-result__bites', appleSlot, el('div', 'mb-result__count', bitesNum, bitesNote))

  const kills = el('li')
  const wave = el('li')
  const stats = el('ul', 'mb-result__stats', kills, wave)

  const totalNum = el('span', 'mb-num')
  const total = el('p', 'mb-result__total', decorative(starIcon('filled', 18)), totalNum)
  const opened = el('p', 'mb-result__opened')

  const next = button('mb-btn mb-btn--go', 'Next level')
  next.addEventListener('click', () => handlers.nextLevel())
  const replay = button('mb-btn', 'Replay')
  replay.addEventListener('click', () => handlers.restart())
  const menu = button('mb-btn', 'Menu')
  menu.addEventListener('click', () => handlers.toMenu())

  const root = dialog('mb-result', 'Result', [
    ribbon,
    title,
    level,
    starList,
    el('div', 'mb-result__body', bites, stats),
    el('div', 'mb-result__foot', total, opened),
    el('div', 'mb-sheet__actions', next, replay, menu),
  ])

  const setLabel = attrSetter(root, 'aria-label')
  const setOutcome = attrSetter(root, 'data-outcome')
  const setRibbonHidden = hiddenSetter(ribbon)
  const setTitle = textSetter(title)
  const setLevel = textSetter(level)
  const setBitesNum = textSetter(bitesNum)
  const setBitesNote = textSetter(bitesNote)
  const setKills = textSetter(kills)
  const setWave = textSetter(wave)
  const setTotal = textSetter(totalNum)
  const setOpened = textSetter(opened)
  const setOpenedHidden = hiddenSetter(opened)
  const setNextHidden = hiddenSetter(next)
  // Replay is the main action when there is no next level to go to
  const setReplayClass = attrSetter(replay, 'class')
  const setCount = attrSetter(starList, 'data-count')
  const starSetters = starViews.map((view) => ({ ...view, hide: hiddenSetter(view.root) }))

  // The apple is drawn with the bites it really took. One canvas per bite stage, made on demand.
  const apples = new Map<number, HTMLCanvasElement>()
  let stageShown = -1
  let hasNext = false

  /** The stars earned in this run for the first time fill in, one after another. */
  function fillNew(states: readonly string[]): void {
    if (reducedMotion()) return
    let k = 0
    states.forEach((state, i) => {
      const fill = starSetters[i]?.fill
      if (state !== 'new' || !fill || typeof fill.animate !== 'function') return
      fill.animate(
        [
          { opacity: 0, transform: 'scale(0.3) rotate(-40deg)' },
          { opacity: 1, transform: 'scale(1.25) rotate(8deg)', offset: 0.6 },
          { opacity: 1, transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: STAR_FILL_MS, delay: starDelay(k++), easing: 'ease-out', fill: 'backwards' },
      )
    })
  }

  return {
    root,
    primary: () => (hasNext ? next : replay),
    update(result, opening) {
      const outcome = resultTitle(result.won)
      setLabel(outcome)
      setOutcome(result.won ? 'won' : 'lost')
      setRibbonHidden(!result.newBest)
      setTitle(outcome)
      setLevel(resultWhere(result))
      setBitesNum(String(result.bitesLeft))
      setBitesNote(`of ${result.maxBites} bites left`)
      setKills(resultKillsLine(result.kills))
      setWave(resultWaveLine(result))

      const rows = starRows(result.stars)
      setCount(String(rows.length))
      starSetters.forEach((view, i) => {
        const row = rows[i]
        view.hide(!row)
        if (row) view.set(row.name, row.state, row.text, row.detail, starRowAria(row))
      })
      if (opening) fillNew(rows.map((row) => row.state))

      setTotal(`${fraction(result.starsTotal, result.starsMax)} stars`)
      setOpened(result.opened ? openedText(result.opened) : '')
      setOpenedHidden(result.opened === null)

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
        appleSlot.replaceChildren(fluid(apple))
      }
    },
  }
}
