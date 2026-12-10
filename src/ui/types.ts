/**
 * The contract between the game shell (src/game) and the DOM interface (src/ui).
 *
 * The shell describes what should be on screen as one plain `Screen` value every frame; the HUD renders
 * it (diffing, so calling render() every frame is cheap) and reports what the player does through
 * `HudHandlers`. The HUD holds no game state and never touches the simulation.
 */
import type { Rect } from '../render/camera.ts'
import type { BonusId, InsectId, Phase, PlantId } from '../sim/types.ts'

export interface TrayPlant {
  plant: PlantId
  name: string
  role: string
  blurb: string
  cost: number
  affordable: boolean
  armed: boolean
  /** Keyboard shortcut shown on devices with a keyboard, e.g. "1". */
  hotkey: string
}

export interface TrayBonus {
  bonus: BonusId
  name: string
  blurb: string
  charges: number
  max: number
  armed: boolean
  /** Share of the shared cooldown still to run, 0..1 (0 = ready). */
  cooldown: number
  /** True when it can be picked up right now (a wave is under way, a charge is left, cooldown over). */
  usable: boolean
  hotkey: string
}

/** One group of the upcoming wave: "8 Garden Ants from burrow 1". */
export interface WaveChip {
  insect: InsectId
  name: string
  /** Its body length in cells in the world it comes from (InsectDef.size); the icon is drawn by it. */
  size: number
  count: number
  /** 1-based burrow number. */
  entrance: number
}

export interface SelectionInfo {
  plantId: number
  kind: PlantId
  name: string
  role: string
  blurb: string
  sell: {
    enabled: boolean
    refund: number
    /** Why it is disabled, or a hint such as "Full refund until you call the wave". Empty when none. */
    note: string
  }
  /**
   * Attackers this wall can grow into; empty for plants that cannot grow. `note` says why a switched-off
   * option is off ("Need 15 more dew"); empty when it is on.
   */
  grow: { into: PlantId; name: string; cost: number; enabled: boolean; note: string }[]
  /**
   * Screen position (CSS pixels) of the centre of the plant's cell, and the side of that cell as the
   * camera draws it, so the panel can sit near the plant without covering any of its cell.
   */
  anchor: { x: number; y: number; cell: number }
}

/** A HUD control the tutorial can point at. */
export type UiTarget =
  { kind: 'plant'; plant: PlantId } | { kind: 'bonus'; bonus: BonusId } | { kind: 'call' }

export interface PlayingHud {
  levelName: string
  /**
   * Goes up by one every time a level is started, restarts included. A new attempt is a fresh start for
   * the HUD: counters snap to their values instead of counting or pulsing.
   */
  attempt: number
  dew: number
  bites: number
  maxBites: number
  /** 1-based number of the wave being fought, or of the one about to be called. */
  waveNumber: number
  waveCount: number
  phase: Phase
  /** Insects alive plus those still to appear in the waves under way. */
  bugsLeft: number
  plants: TrayPlant[]
  bonuses: TrayBonus[]
  /** Jar fill, 0..1. */
  jar: number
  /**
   * The big button. 'call': calm, starts the next wave. 'rush': a wave is under way and the next may be
   * called on top of it for `bonus` dew. 'fighting': a wave is under way and nothing can be called.
   * 'over': the level is won or lost (`phase` says which); nothing can be called ever again.
   */
  call: { kind: 'call' | 'rush' | 'fighting' | 'over'; enabled: boolean; bonus: number }
  /** What the next call will bring, or null when no wave is left. */
  nextWave: WaveChip[] | null
  selection: SelectionInfo | null
  speed: number
  paused: boolean
  muted: boolean
  /** A short message such as "Not enough dew". A new id means a new toast (restart its animation). */
  toast: { id: number; text: string; tone: 'info' | 'warn' } | null
  /** A tutorial line, at most about eight words, optionally pointing at a control. */
  caption: { id: number; text: string; target: UiTarget | null; canSkip: boolean } | null
}

export interface LevelCard {
  id: string
  /** 1-based position in the campaign. */
  number: number
  name: string
  blurb: string
  unlocked: boolean
  /** Most bites ever left at a win, or null when never won. */
  bestBites: number | null
  maxBites: number
}

export interface ResultInfo {
  won: boolean
  levelName: string
  bitesLeft: number
  maxBites: number
  kills: number
  /** Wave reached, 1-based (for the "lost on wave 4 of 6" line). */
  waveNumber: number
  waveCount: number
  newBest: boolean
  /** Level to offer as "Next", or null (lost, or this was the last level). */
  nextLevelId: string | null
}

export type Screen =
  | { screen: 'menu'; levels: LevelCard[]; muted: boolean }
  | { screen: 'playing'; hud: PlayingHud }
  | { screen: 'paused'; hud: PlayingHud }
  | { screen: 'result'; hud: PlayingHud; result: ResultInfo }

export interface HudHandlers {
  startLevel(id: string): void
  /**
   * The player pressed a tray item (pointerdown, not click, so a drag can start at once). The shell arms
   * it and follows the same pointer: released over the field it is placed there, released over the
   * tray it simply stays armed. Pressing the armed item again disarms it.
   */
  pressPlant(plant: PlantId, event: PointerEvent): void
  pressBonus(bonus: BonusId, event: PointerEvent): void
  call(): void
  grow(plantId: number, into: PlantId): void
  sell(plantId: number): void
  deselect(): void
  setSpeed(speed: number): void
  togglePause(): void
  toggleMute(): void
  restart(): void
  toMenu(): void
  nextLevel(): void
  skipTutorial(): void
}

export interface Hud {
  /** Show `screen`. Cheap to call every frame: only what changed touches the DOM. */
  render(screen: Screen): void
  /** The rectangle (viewport CSS pixels) left free for the field, between the top bar and the tray. */
  fieldRect(): Rect
  /** Viewport position of the dew counter, for collected dew to fly to; null when it is not shown. */
  dewAnchor(): { x: number; y: number } | null
  /** True when the viewport point is over an interactive part of the HUD (bars, tray, panels, overlays). */
  isOverUi(x: number, y: number): boolean
}
