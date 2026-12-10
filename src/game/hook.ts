/**
 * The test hook, `window.__game`: always present, in every build. It lets Playwright (and a curious
 * developer in the console) read the game as plain data, start any level with a known seed, and step the
 * simulation by hand, while real pointer and touch input keeps going through the same code as a player's.
 * Everything it returns is JSON-safe.
 *
 * The frame loop keeps running between two calls from a test, so the tick a queued command lands on is
 * only fixed when command() and advance() are called inside ONE page.evaluate, or after setPaused(true)
 * (advance() ignores the pause). In calm that makes no difference to the outcome; during a wave it does.
 */
import type { BonusId, Command, GameDefs, LevelDef, Phase, PlantId } from '../sim/types.ts'
import type { Screen } from '../ui/types.ts'
import type { SaveData } from './save.ts'

export interface StartOptions {
  /** World seed. The menu picks one at random; pass one for a repeatable game. */
  seed?: number
  /**
   * Force the tutorial on or off. Default: on for the campaign's first level until it has been won or
   * skipped; off for a practice level. A practice level whose id is the tutorial level's gets the
   * tutorial when it is asked for.
   */
  tutorial?: boolean
  /**
   * Play by these definitions instead of the shipping DEFS. Giving them makes the level practice (see
   * GameHook.startLevel).
   */
  defs?: GameDefs
}

export interface GameState {
  screen: Screen['screen']
  /** Level id, or null on the menu. Every field below describes the level in play. */
  level: string | null
  /** The level in play is practice: started from a whole LevelDef or on other definitions. */
  practice: boolean
  seed: number | null
  phase: Phase | null
  tick: number
  dew: number
  bites: number
  maxBites: number
  /** 0-based wave index, as in World.wave. */
  wave: number
  waveCount: number
  spawningDone: boolean
  /** `rooting` is the ticks left before a plant set mid-wave starts to work (0: it is ready). */
  plants: { id: number; kind: PlantId; x: number; y: number; rooting: number }[]
  /** Insects on the field. */
  insects: number
  /** Insects on the field plus those still to appear in the waves under way. */
  bugsLeft: number
  kills: number
  charges: Partial<Record<BonusId, number>>
  jar: number
  /** Steps from each burrow to the apple. */
  routes: number[]
  /** Id of the plant or bonus in hand, or null. */
  armed: PlantId | BonusId | null
  /** Id of the selected plant, or null. */
  selected: number | null
  /** The preview under the pointer, or null. `reason` is the sim's refusal code. */
  ghost: { x: number; y: number; ok: boolean; reason: string | null; grow: boolean } | null
  /** Cells the tutorial is pointing at. */
  hints: { x: number; y: number }[]
  speed: number
  paused: boolean
  muted: boolean
  toast: string | null
  caption: string | null
  /** What the result sheet says, once it is up. */
  result: { won: boolean; bitesLeft: number; newBest: boolean; nextLevelId: string | null } | null
}

export interface GameHook {
  state(): GameState
  /**
   * Starts (or restarts) a level, whatever is unlocked: a campaign level by id, or any level given whole.
   * False when there is no campaign level of that id; throws when a level given whole is not sound.
   *
   * A level given whole, or started with `defs`, is PRACTICE (tests use it to play fixtures, and both
   * arguments are plain JSON so Playwright can pass them): it never writes progress to the save (no
   * best, no unlock, no tutorialDone), offers no Next level, and Replay or Restart start the same level
   * on the same definitions again.
   */
  startLevel(level: string | LevelDef, options?: StartOptions): boolean
  toMenu(): void
  /** Queues a sim command for the next tick, exactly as input does. */
  command(command: Command): void
  /**
   * Steps the simulation synchronously, ignoring pause, speed and hit-stop, with the same event handling
   * as the frame loop. Stops when the level ends. Returns the ticks run.
   */
  advance(ticks: number): number
  /** Viewport coordinates (CSS pixels) of the centre of cell (x, y); null on the menu. */
  cellPoint(x: number, y: number): { x: number; y: number } | null
  setSpeed(speed: number): void
  setPaused(paused: boolean): void
  /** A copy of the saved progress. */
  save(): SaveData
  /** Forgets all progress (and unmutes). */
  resetSave(): void
}

declare global {
  interface Window {
    __game: GameHook
  }
}
