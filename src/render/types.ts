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
    }
  | { kind: 'bonus'; bonus: BonusId; x: number; y: number; check: BonusCheck }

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
