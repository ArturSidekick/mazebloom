/**
 * The tutorial: a list of steps as DATA and a small engine that walks through them.
 *
 * A step is a caption, optional cells to pulse, an optional HUD control to point at, and two conditions
 * over the world. It never blocks input: the player may ignore it, do things out of order or skip it,
 * and every condition is written so that a step the player has walked past simply ends.
 *
 * The engine shows at most one step at a time: the earliest step that has not been shown yet and whose
 * start condition holds. A step whose moment never comes (no crowd to spray) is passed over, not waited
 * for, and may still come up later.
 */
import { checkGrow, plantAtCell } from '../sim/index.ts'
import type { Cell, World } from '../sim/types.ts'
import type { Armed } from '../render/types.ts'
import type { UiTarget } from '../ui/types.ts'

/** What the player is holding and looking at: the part of the shell's UI state a step may ask about. */
export interface TutorialUi {
  armed: Armed | null
  /** Id of the selected plant, or -1. */
  selected: number
}

/** What a step's conditions are asked over. */
export interface TutorialContext {
  world: World
  ui: TutorialUi
  /** Seconds the step has been on screen (0 while it is only a candidate). */
  shown: number
  /** How things stood when the step came up (now, while it is only a candidate). */
  since: TutorialMark
}

/** A few counters noted when a step comes up, so "done" can mean "since then". */
export interface TutorialMark {
  tick: number
  wave: number
  bonusesUsed: number
  plantsPlaced: number
}

export interface TutorialStep {
  id: string
  /** At most eight words. */
  caption: string
  /** Cells to pulse on the field. */
  hint?: Cell[]
  /** The HUD control to point at. */
  target?: UiTarget
  /** May the step come up now? */
  start(ctx: TutorialContext): boolean
  /** Is it over? */
  done(ctx: TutorialContext): boolean
}

export interface TutorialState {
  /** Index of the step on screen, or -1. */
  active: number
  /** Per step: it has been shown and is over. */
  finished: boolean[]
  /** Seconds the active step has been on screen. */
  shown: number
  /** How things stood when the active step came up. */
  since: TutorialMark
  /** Goes up with every new caption, so the HUD can pop it in. */
  captionId: number
  skipped: boolean
  /**
   * The arrival keys this tutorial teaches (TAUGHT[level.id], handed in by app.ts: the shell may not
   * import src/data). The shell marks them seen when the tutorial ends (tutorialEnded), played through
   * or skipped; while it runs, their cards are not shown.
   */
  taught: readonly string[]
}

export const NO_UI: TutorialUi = { armed: null, selected: -1 }

export const MAX_CAPTION_WORDS = 8

/** Seconds the closing remark stays up when the player does nothing. */
const REMARK_SECONDS = 6
/** A crowd worth a spray. */
const CROWD = 5

/** In the calm before wave `index` (0-based)? */
function inCalm(world: World, index: number): boolean {
  return world.phase === 'calm' && world.wave === index
}

function wallOn(world: World, x: number, y: number): boolean {
  return plantAtCell(world, x, y)?.kind === 'bramblet'
}

/** Could the plant on (x, y) grow into something right now (dew and all)? */
function canGrowNow(world: World, x: number, y: number): boolean {
  return world.level.plants.some((into) => checkGrow(world, x, y, into).ok)
}

/** First Furrow: the fence has gaps at rows 1, 4 and 8, and the trail runs straight through (4, 4). */
export const FIRST_FURROW_TUTORIAL: TutorialStep[] = [
  {
    id: 'block',
    caption: 'Bugs take the shortest way. Block it.',
    hint: [{ x: 4, y: 4 }],
    target: { kind: 'plant', plant: 'bramblet' },
    start: ({ world }) => inCalm(world, 0),
    done: ({ world }) => !inCalm(world, 0) || plantAtCell(world, 4, 4) !== null,
  },
  {
    id: 'lance',
    caption: 'Lancegrass stabs along its row and column.',
    hint: [{ x: 3, y: 5 }],
    target: { kind: 'plant', plant: 'lancegrass' },
    start: ({ world }) => inCalm(world, 0),
    done: ({ world }) => !inCalm(world, 0) || world.plants.some((p) => p.kind === 'lancegrass'),
  },
  {
    id: 'call',
    caption: 'Ready? Call the wave.',
    target: { kind: 'call' },
    start: ({ world }) => inCalm(world, 0),
    done: ({ world }) => !inCalm(world, 0),
  },
  {
    id: 'grow',
    caption: 'Walls can grow. Tap it, then Grow.',
    hint: [{ x: 4, y: 4 }],
    // only where the wall of step one still stands, and only while the player can pay for a Grow:
    // an instruction that cannot be followed would only puzzle (found in a playthrough)
    start: ({ world }) => inCalm(world, 1) && wallOn(world, 4, 4) && canGrowNow(world, 4, 4),
    done: ({ world }) => !inCalm(world, 1) || !wallOn(world, 4, 4) || !canGrowNow(world, 4, 4),
  },
  {
    id: 'spray',
    caption: 'Drag the spray onto a crowd.',
    target: { kind: 'bonus', bonus: 'spray' },
    // "wave 2 or later" is wave index 1 and up
    start: ({ world }) =>
      world.phase === 'wave' &&
      world.wave >= 1 &&
      world.insects.length >= CROWD &&
      (world.charges.spray ?? 0) > 0,
    done: ({ world, since }) => world.phase !== 'wave' || world.stats.bonusesUsed > since.bonusesUsed,
  },
  {
    id: 'cover',
    caption: 'Cover the trail. Longer is not always better.',
    start: ({ world }) => inCalm(world, 2),
    done: ({ world, shown }) => !inCalm(world, 2) || shown >= REMARK_SECONDS,
  },
]

function mark(world: World): TutorialMark {
  return {
    tick: world.tick,
    wave: world.wave,
    bonusesUsed: world.stats.bonusesUsed,
    plantsPlaced: world.stats.plantsPlaced,
  }
}

/** The tutorials there are, by the id of the level they are written for (also their id in the save). */
export const TUTORIALS: Readonly<Record<string, readonly TutorialStep[]>> = {
  'first-furrow': FIRST_FURROW_TUTORIAL,
}

/** The tutorial written for `levelId`, or null. */
export function tutorialFor(levelId: string): readonly TutorialStep[] | null {
  return Object.hasOwn(TUTORIALS, levelId) ? TUTORIALS[levelId]! : null
}

export function createTutorial(
  steps: readonly TutorialStep[],
  taught: readonly string[] = [],
): TutorialState {
  return {
    active: -1,
    finished: steps.map(() => false),
    shown: 0,
    since: { tick: 0, wave: 0, bonusesUsed: 0, plantsPlaced: 0 },
    captionId: 0,
    skipped: false,
    taught: [...taught],
  }
}

/**
 * The tutorial has ended: skipped, played through to its last step, or its level won. From then on
 * what it taught counts as met (the shell marks state.taught seen once) and the save remembers it.
 * A level lost before the last step does not end it: the next attempt runs it again.
 */
export function tutorialEnded(state: TutorialState, steps: readonly TutorialStep[], world: World): boolean {
  if (state.skipped || world.phase === 'won') return true
  return steps.length > 0 && state.finished[steps.length - 1] === true
}

/**
 * Moves the tutorial on. Call it after every simulation tick (dt = 0) and once per frame with the real
 * seconds that passed; calling it more often is harmless.
 */
export function updateTutorial(
  state: TutorialState,
  steps: readonly TutorialStep[],
  world: World,
  ui: TutorialUi,
  dt: number,
): void {
  if (state.skipped) return
  if (state.active >= 0 && dt > 0) state.shown += dt
  // Bounded: every pass either finishes a step for good or stops.
  for (let pass = 0; pass <= steps.length; pass++) {
    const current = steps[state.active]
    if (current) {
      if (!current.done({ world, ui, shown: state.shown, since: state.since })) return
      state.finished[state.active] = true
      state.active = -1
    }
    const now = mark(world)
    const candidate: TutorialContext = { world, ui, shown: 0, since: now }
    const next = steps.findIndex((step, i) => !state.finished[i] && step.start(candidate))
    if (next < 0) return
    state.active = next
    state.shown = 0
    state.since = now
    state.captionId += 1
  }
}

export function skipTutorial(state: TutorialState): void {
  state.skipped = true
  state.active = -1
}

/** The step on screen, or null. */
export function activeStep(state: TutorialState | null, steps: readonly TutorialStep[]): TutorialStep | null {
  if (!state || state.skipped) return null
  return steps[state.active] ?? null
}

/** Cell indices to pulse for the step on screen. */
export function hintCells(step: TutorialStep | null, cols: number): number[] {
  if (!step?.hint) return []
  return step.hint.map((cell) => cell.y * cols + cell.x)
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => word !== '').length
}
