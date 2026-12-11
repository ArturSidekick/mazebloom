/**
 * The contract between the game shell (src/game, src/ui) and the canvas renderer (src/render).
 * The shell owns input, the camera and the HUD; the renderer owns every pixel on the canvas.
 */
import type { BonusCheck, BonusId, PlaceCheck, PlantId, SimEvent, World } from '../sim/types.ts'
import type { Camera } from './camera.ts'

/** What the player is holding. */
export type Armed = { kind: 'plant'; plant: PlantId } | { kind: 'bonus'; bonus: BonusId }

/**
 * The armed item hovering over a cell of the field.
 * - plant: `check` says whether it may be planted and what the routes would become; `coverage` is the
 *   cells it would strike from there (sim.plantCoverage). `grow` is true when the cell holds a wall that
 *   this plant would be grown from (then `check` is irrelevant and `growOk` says whether it is allowed).
 * - bonus: `check` carries the centre, radius and burning cells to light up.
 * NEW: `breaksDare` on both kinds; a plant ghost is always tier 1 (coverage = plantCoverage(..., 1)).
 * NEW: `blinds` on a plant ghost.
 * NEW: a bonus ghost's `check` also carries the plants a haste would help and the insect a strike
 * would take (BonusCheck.plants, cured, insect).
 */
export type Ghost =
  | {
      kind: 'plant'
      plant: PlantId
      x: number
      y: number
      check: PlaceCheck
      coverage: number[]
      grow: boolean
      growOk: boolean
      /**
       * NEW. What this plant would cost the plants that need a clear line (sim.sightLost(world, x, y)):
       * for each standing line attacker or wallsBlock shot plant that would lose cells, those cells.
       * The renderer crosses the cells out and rings the plant, the way the trail badge shows
       * "before > after". Empty for most cells. It is shown while ANY plant is aimed, a wall included:
       * that is the moment the decision is made.
       */
      blinds: { plant: number; cells: number[] }[]
      /**
       * NEW. True when placing it here would go through AND break the Dare:
       * check.ok && sim.wouldBreakDare(world, { type: 'place', plant, x, y }), or for a grow
       * growOk && sim.wouldBreakDare(world, { type: 'grow', x, y, into: plant }). The ghost then wears
       * the cracked star, so the mark the tray slot shows is also where the finger is. Never set on a
       * ghost the sim would refuse: that one already wears its cross and reason. False, like the HUD's
       * marks, until the 'stars' card has been seen (PlayingHud.goals is null).
       */
      breaksDare: boolean
    }
  | {
      kind: 'bonus'
      bonus: BonusId
      x: number
      y: number
      check: BonusCheck
      /** NEW. check.ok && sim.wouldBreakDare(world, { type: 'bonus', bonus, x, y }): the cracked star at the drop point. */
      breaksDare: boolean
    }

export interface ViewState {
  camera: Camera
  /** Seconds since the level started, in real time. Keeps running while paused; drives idle animation. */
  time: number
  paused: boolean
  /** The player asked for less motion: no shake, no hit-stop, no flashing; keep gentle fades. */
  reducedMotion: boolean
  ghost: Ghost | null
  /** True when the ghost follows a finger rather than a mouse: also draw the item in a bubble above it. */
  touch: boolean
  /** Pointer position in CSS pixels, or null when it is not over the field. */
  pointer: { x: number; y: number } | null
  /** Id of the selected plant (draw its coverage and a selection ring), or -1. */
  selectedPlant: number
  /**
   * NEW. The next tier's coverage of the selected plant, or null. The shell sets it for as long as a
   * plant with an upgrade on offer is selected (not only on hover: a finger has none), from
   * plantCoverage(world, kind, x, y, tier + 1). The renderer draws the plant's current coverage as
   * usual and OUTLINES the cells the upgrade would add, so a longer blade or a wider aura is seen
   * before it is paid for. HudHandlers.previewUpgrade only brightens it.
   */
  upgradePreview: number[] | null
  /**
   * NEW. Id of the insect to ring, or -1. Two sources, the first that applies: while a strike bonus is
   * aimed, the insect it would take right now (ghost.check.insect, refreshed every frame: the bird takes
   * the insect nearest the drop cell's centre, so the ring is how the player aims); otherwise the boss
   * the HUD last named through HudHandlers.markBoss (the pointer is over its bar, or the keyboard focus
   * is on it: a desktop extra, on a phone the bars are not touch targets). The shell sets it back to -1
   * when markBoss(null) arrives, and by itself when that insect is no longer alive.
   */
  markedInsect: number
  /** Cells to pulse as a hint (the tutorial points at them). */
  hintCells: number[]
  /** Draw the route trail from each entrance and its step count. */
  showTrail: boolean
  /** Screen position (CSS pixels) of the HUD's dew counter, so collected dew can fly to it; null to skip. */
  dewAnchor: { x: number; y: number } | null
}

export interface Renderer {
  /** The canvas's CSS size or the device pixel ratio changed. */
  resize(cssWidth: number, cssHeight: number, dpr: number): void
  /** A level starts or restarts: drop every particle, animation and cache tied to the old world. */
  reset(world: World): void
  /**
   * What just happened in the sim, in order. Called after each batch of ticks and before draw(), while
   * the events are still in world.events' order. The renderer turns them into pops, particles, floating
   * numbers, shakes. It must not keep references to the event objects' arrays beyond the call.
   */
  onEvents(events: readonly SimEvent[], world: World): void
  /** Draw one frame. `dt` is real seconds since the previous frame (0 while the tab was hidden). */
  draw(world: World, view: ViewState, dt: number): void
  /**
   * Seconds the shell should hold the simulation still for impact (a bite), since the last call.
   * Returns 0 almost always. Reading it resets it.
   */
  takeHitStop(): number
}
