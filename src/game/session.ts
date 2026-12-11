/**
 * One level being played: the world, its clock, the commands waiting for the next tick, and the bits of
 * UI state that belong to the attempt (what is armed, what is selected, the toast, the tutorial).
 *
 * The session is the only place that calls step(). It has no DOM in it: the renderer and the audio
 * engine are passed in, so the whole thing runs in Node with fakes.
 */
import type { AudioEngine } from '../audio/types.ts'
import type { Armed, Renderer } from '../render/types.ts'
import { TICK_DT } from '../sim/constants.ts'
import { createWorld, plantAtCell, plantById, step } from '../sim/index.ts'
import type { BonusEffect, Command, GameDefs, LevelDef, SimEvent, World } from '../sim/types.ts'
import type { PlayingHud } from '../ui/types.ts'
import { advanceClock, createClock, type Clock } from './clock.ts'
import { bonusReasonText, reasonText } from './reasons.ts'
import {
  activeStep,
  createTutorial,
  hintCells,
  skipTutorial,
  tutorialEnded,
  tutorialFor,
  updateTutorial,
  type TutorialState,
} from './tutorial.ts'

/** Seconds a toast stays up. */
export const TOAST_SECONDS = 1.8
/** Seconds between the end of a level and its result sheet, so the last bite or pop can be seen. */
export const RESULT_DELAY_SECONDS = 0.9
/** The dew sound plays when the flying drop lands on the counter (the renderer's flight takes 0.42 s). */
export const DEW_SOUND_DELAY = 0.4
/** At most one dew sound is waiting per this many seconds. */
export const DEW_SOUND_GAP = 0.08
/** advance() hands events on in batches of this many ticks, so a long jump cannot pile them up. */
const ADVANCE_BATCH = 20

export interface SessionDeps {
  renderer: Pick<Renderer, 'reset' | 'onEvents' | 'takeHitStop'>
  audio: Pick<AudioEngine, 'onEvents' | 'play'>
  /** Called once, on the tick the level is won or lost. */
  onOutcome?(outcome: Outcome): void
}

export interface SessionOptions {
  seed: number
  /**
   * The numbers to play by. Required, so that no caller (a test least of all) plays a level on the
   * shipping DEFS by accident: the shell passes DEFS, tests pass their fixtures.
   */
  defs: GameDefs
  /** Show this level's tutorial, if it has one. */
  tutorial: boolean
  /** The arrival keys that tutorial teaches (TAUGHT[level.id], from app.ts); none by default. */
  taught?: readonly string[]
  speed?: number
}

export interface Outcome {
  won: boolean
  bitesLeft: number
}

export type Toast = NonNullable<PlayingHud['toast']>

export interface Session {
  readonly level: LevelDef
  readonly world: World
  readonly clock: Clock
  readonly seed: number
  /** What the player is holding. Set through arm() so the selection is dropped with it. */
  readonly armed: Armed | null
  /** Id of the selected plant, or -1. */
  readonly selected: number
  /** Real seconds since the level started; keeps running while paused. */
  readonly time: number
  readonly toast: Toast | null
  readonly outcome: Outcome | null
  /** True once the result sheet should be up (a moment after the outcome). */
  readonly resultShown: boolean
  /** True while this attempt shows a tutorial (also after its last step). */
  readonly hasTutorial: boolean

  arm(item: Armed | null): void
  select(plantId: number): void
  /** Queue a command for the next tick. */
  command(command: Command): void
  say(text: string, tone: Toast['tone']): void
  caption(): PlayingHud['caption']
  hints(): number[]
  skipTutorial(): void
  /**
   * True once this attempt's tutorial has ended (skipped, played through, or its level won); false when
   * the attempt has none. The shell then marks what it taught seen.
   */
  tutorialEnded(): boolean
  /** The keys this attempt's tutorial teaches; empty without a tutorial. */
  readonly taught: readonly string[]
  /**
   * One frame of real time: runs the ticks that are due and hands their events on. `held`: a card or a
   * sheet lies over the field, so the game stands still behind it (the picture's clock runs on).
   */
  frame(dt: number, reducedMotion: boolean, held?: boolean): void
  /**
   * Steps the sim `ticks` times at once, whatever the pause, speed or hit-stop, with the same event
   * handling as frame(). Stops early when the level ends. Returns the ticks actually run.
   */
  advance(ticks: number): number
}

type BonusCommand = Extract<Command, { type: 'bonus' }>

/** A bonus drop handed to step(), and whether a plant stood on its cell when it was sent. */
interface Drop {
  command: BonusCommand
  onPlant: boolean
}

export function createSession(level: LevelDef, options: SessionOptions, deps: SessionDeps): Session {
  const world = createWorld(level, options.seed, options.defs)
  const clock = createClock()
  if (options.speed !== undefined && options.speed > 0) clock.speed = options.speed
  const steps = options.tutorial ? tutorialFor(level.id) : null
  const tutorial: TutorialState | null = steps ? createTutorial(steps, options.taught ?? []) : null

  let queue: Command[] = []
  let armed: Armed | null = null
  let selected = -1
  let time = 0
  let toast: Toast | null = null
  let toastLeft = 0
  let toastId = 0
  let outcome: Outcome | null = null
  let resultIn = 0
  let resultShown = false
  let hitStop = 0
  /** Times (session seconds) at which a dew sound is due, soonest first. */
  const dewDue: number[] = []
  /**
   * The bonus drops handed to step() whose answer has not been read yet, in the order they were sent.
   * A `rejected` event names no bonus, and a refusal for its target is worded per effect: each answer
   * (bonusUsed or rejected) takes the first drop it fits. Emptied at every flush, which reads them all.
   * `onPlant` is read when the drop is sent, before its tick, because a haste refused there is worded
   * by whether it had a plant to land on, and a plant placed later in a batch must not change that.
   */
  let drops: Drop[] = []

  deps.renderer.reset(world)
  if (tutorial && steps) updateTutorial(tutorial, steps, world, { armed, selected }, 0)

  function say(text: string, tone: Toast['tone']): void {
    toastId += 1
    toast = { id: toastId, text, tone }
    toastLeft = TOAST_SECONDS
  }

  function plantOn(drop: BonusCommand): boolean {
    return plantAtCell(world, drop.x, drop.y) !== null
  }

  function over(): boolean {
    return world.phase === 'won' || world.phase === 'lost'
  }

  /** The drop a bonus answer is about, taken off the list, with its effect; null if unknown. */
  function answeredDrop(
    fits: (drop: BonusCommand) => boolean,
  ): { effect: BonusEffect['kind'] | null; onPlant: boolean } | null {
    const index = drops.findIndex((drop) => fits(drop.command))
    if (index < 0) return null
    const drop = drops[index]!
    drops.splice(index, 1)
    const { bonus } = drop.command
    const effect = Object.hasOwn(world.defs.bonuses, bonus) ? world.defs.bonuses[bonus].effect.kind : null
    return { effect, onPlant: drop.onPlant }
  }

  function react(e: SimEvent): void {
    switch (e.type) {
      case 'rejected': {
        const drop = e.command === 'bonus' ? answeredDrop((d) => d.x === e.x && d.y === e.y) : null
        const text =
          e.command === 'bonus'
            ? bonusReasonText(e.reason, drop?.effect ?? null, drop?.onPlant)
            : reasonText(e.command, e.reason)
        if (text) say(text, 'warn')
        break
      }
      case 'died': {
        const last = dewDue[dewDue.length - 1]
        const due = time + DEW_SOUND_DELAY
        if (e.bounty > 0 && (last === undefined || due - last >= DEW_SOUND_GAP)) dewDue.push(due)
        break
      }
      case 'grown':
        // the panel has done its job; the plant under it is a different one now
        if (e.plant === selected) selected = -1
        break
      case 'bonusUsed':
        answeredDrop((drop) => drop.bonus === e.bonus)
        // one drop per pick-up; a refused drop keeps it in hand for another try
        if (armed?.kind === 'bonus' && armed.bonus === e.bonus) armed = null
        break
      case 'chargeGained':
        say(`Jar full: ${world.defs.bonuses[e.bonus].name} +1`, 'info')
        break
      case 'won':
      case 'lost':
        if (!outcome) {
          outcome = { won: e.type === 'won', bitesLeft: world.bites }
          resultIn = RESULT_DELAY_SECONDS
          armed = null
          selected = -1
          toast = null
          deps.onOutcome?.(outcome)
        }
        break
      default:
        break
    }
  }

  /** Hands the events of the ticks just run to the renderer and the audio, reacts, and empties them. */
  function flush(reducedMotion: boolean): void {
    const events = world.events
    if (events.length > 0) {
      deps.renderer.onEvents(events, world)
      deps.audio.onEvents(events, world.defs)
      for (const e of events) react(e)
      events.length = 0
    }
    drops = []
    if (selected >= 0 && !plantById(world, selected)) selected = -1
    // always read, so a stop asked for under reduced motion does not wait for the setting to change
    const stop = deps.renderer.takeHitStop()
    if (!reducedMotion && stop > hitStop) hitStop = stop
  }

  function tick(dt: number): void {
    const commands = queue
    if (commands.length > 0) {
      queue = []
      for (const command of commands)
        if (command.type === 'bonus') drops.push({ command, onPlant: plantOn(command) })
    }
    step(world, commands)
    if (tutorial && steps) updateTutorial(tutorial, steps, world, { armed, selected }, dt)
  }

  return {
    level,
    world,
    clock,
    seed: options.seed,
    get armed() {
      return armed
    },
    get selected() {
      return selected
    },
    get time() {
      return time
    },
    get toast() {
      return toast
    },
    get outcome() {
      return outcome
    },
    get resultShown() {
      return resultShown
    },
    hasTutorial: tutorial !== null,

    arm(item) {
      if (outcome) return
      armed = item
      if (item) selected = -1
    },
    select(plantId) {
      if (outcome) return
      selected = plantId >= 0 && plantById(world, plantId) ? plantId : -1
    },
    command(command) {
      queue.push(command)
    },
    say,
    caption() {
      const stepNow = steps ? activeStep(tutorial, steps) : null
      if (!stepNow || !tutorial || outcome) return null
      return { id: tutorial.captionId, text: stepNow.caption, target: stepNow.target ?? null, canSkip: true }
    },
    hints() {
      if (!steps || outcome) return []
      return hintCells(activeStep(tutorial, steps), world.cols)
    },
    skipTutorial() {
      if (tutorial) skipTutorial(tutorial)
    },
    tutorialEnded() {
      return tutorial !== null && steps !== null && tutorialEnded(tutorial, steps, world)
    },
    taught: tutorial ? tutorial.taught : [],

    frame(dt, reducedMotion, held = false) {
      const real = dt > 0 ? dt : 0
      time += real
      if (toast) {
        toastLeft -= real
        if (toastLeft <= 0) toast = null
      }
      if (outcome && !resultShown) {
        resultIn -= real
        if (resultIn <= 0) resultShown = true
      }

      let ticks = 0
      if (held) ticks = 0
      else if (hitStop > 0 && !clock.paused) hitStop -= real
      else ticks = advanceClock(clock, real)
      for (let i = 0; i < ticks && !over(); i++) tick(0)
      if (over()) queue.length = 0
      flush(reducedMotion)
      if (tutorial && steps && !clock.paused && !held)
        updateTutorial(tutorial, steps, world, { armed, selected }, real)

      while (dewDue.length > 0 && dewDue[0]! <= time) {
        dewDue.shift()
        deps.audio.play('dew')
      }
    },

    advance(ticks) {
      let run = 0
      for (; run < ticks && !over(); run++) {
        tick(TICK_DT)
        if ((run + 1) % ADVANCE_BATCH === 0) flush(true)
      }
      flush(true)
      if (over()) queue.length = 0
      // a test that jumps to the end should find the result sheet up, not a second away
      if (outcome) resultShown = true
      hitStop = 0
      return run
    },
  }
}
