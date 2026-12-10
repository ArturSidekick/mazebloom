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
import type {
  BonusId,
  Command,
  DareStatus,
  GameDefs,
  LevelDef,
  Phase,
  PlantId,
  Stars,
  WorldStats,
} from '../sim/types.ts'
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
  /**
   * NEW. Arrival cards and "new" marks for this attempt.
   * Default: on for a campaign level (the cards it still owes this save, the `stars` card before the
   * result sheet of the save's first win, a "new" mark on what the save had not seen); off for a
   * practice level.
   * Off: the attempt shows no card at all (not the level's, and not the `stars` card at its win), marks
   * nothing new and marks nothing seen. A card the save still owes stays owed: the `stars` card is then
   * shown the next time the level select comes up.
   * Forced on for a practice level: every card the level contains is owed on every start and everything
   * is marked new, whatever the save has seen; closing a card marks nothing seen (practice never writes
   * the save), so a second start shows the same cards again.
   * Replay and Restart keep the attempt's choice, as they keep its seed and its `tutorial` choice. A
   * level the shell starts itself (a tap in the level select, Next level) takes the default.
   * What a tutorial teaches is marked seen when the tutorial of a campaign attempt ends, whatever
   * `cards` says: that is the tutorial's doing, not a card's.
   */
  cards?: boolean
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
  /**
   * `rooting` is the ticks left before a plant set mid-wave starts to work (0: it is ready). NEW: `tier`
   * (1-based), and `spentNow`, the dew an Undo or a sale in this calm returns in full.
   */
  plants: {
    id: number
    kind: PlantId
    tier: number
    x: number
    y: number
    rooting: number
    spentNow: number
  }[]
  /** Insects on the field. */
  insects: number
  /** Insects on the field plus those still to appear in the waves under way. */
  bugsLeft: number
  kills: number
  /** NEW. world.stats as it stands (plain numbers and arrays), or null on the menu. */
  stats: WorldStats | null
  /** NEW. evaluateStars(world) and dareStatus(world) as they stand, or null on the menu. */
  stars: Stars | null
  dare: DareStatus | null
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
  /** NEW. The description strip's text (PlayingHud.hint: title and text joined by ": "), or null. */
  hint: string | null
  /** NEW. Key of the arrival card on screen ("plant:lancegrass"), or null. */
  card: string | null
  /**
   * What the result sheet says, once it is up. NEW: `stars`, the stars this run earned. Null while the
   * `stars` card covers a first win: then `phase` is 'won', `screen` 'arrival', `card` 'feature:stars'.
   */
  result: {
    won: boolean
    bitesLeft: number
    newBest: boolean
    nextLevelId: string | null
    stars: Stars
  } | null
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
   * CHANGED: "progress" is now the level's record (its stars and best bites), `seen` and `tutorial`.
   * A practice level reads the save and never writes it: the goals show in its top bar when the save's
   * `seen` holds 'feature:stars' (putSave can stand that in), and its result sheet shows the stars of
   * the run, none of them counted as held before.
   */
  startLevel(level: string | LevelDef, options?: StartOptions): boolean
  toMenu(): void
  /** Queues a sim command for the next tick, exactly as input does. */
  command(command: Command): void
  /**
   * Steps the simulation synchronously, ignoring pause, speed and hit-stop, with the same event handling
   * as the frame loop. Stops when the level ends. Returns the ticks run.
   * NEW: a card on screen does not stop it, and command() queues past a card. Cards are raised by the
   * shell at its stops and by presses of the HUD (a rush pressed while a stop's cards are owed is held
   * until they are closed); this hook never raises one and never waits for one. A test that needs an
   * exact tick starts its level with `cards: false`.
   * The cards of a stop come up on the first FRAME that finds the level standing at that stop, never
   * inside advance(): a test that steps over a stop within one call (or one page.evaluate) passes it
   * with no card, and those cards stay owed (a later attempt shows them). The one card decided in the
   * event handling is the `stars` card: state() straight after the winning advance() already reads
   * screen 'arrival' and a null result.
   */
  advance(ticks: number): number
  /** Viewport coordinates (CSS pixels) of the centre of cell (x, y); null on the menu. */
  cellPoint(x: number, y: number): { x: number; y: number } | null
  setSpeed(speed: number): void
  setPaused(paused: boolean): void
  /** A copy of the saved progress. */
  save(): SaveData
  /**
   * NEW. Replaces the saved progress with `raw`, read as loadSave reads stored text (sanitized field by
   * field; a v1 shape is migrated), writes it, and returns to the menu. Tests use it to stand in a
   * campaign position (three wins and five stars) without playing to it, or a save that has read the
   * stars card (`{ seen: ['feature:stars'] }`: no level id, so a mechanic spec may write it).
   */
  putSave(raw: unknown): void
  /** Forgets all progress and every setting: clearSave removes both keys. */
  resetSave(): void
}

declare global {
  interface Window {
    __game: GameHook
  }
}
