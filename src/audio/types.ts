/**
 * The audio contract. Every sound is synthesized with the Web Audio API; there are no audio files.
 */
import type { GameDefs, SimEvent } from '../sim/types.ts'

/** Sounds the UI can ask for directly. Battle sounds come from sim events (see AudioEngine.onEvents). */
export type SoundId =
  | 'tap' // a button
  | 'arm' // picking a plant or bonus from the tray
  | 'error' // a refused action
  | 'place' // an attacker planted
  | 'placeWall' // a wall planted
  | 'grow' // a wall grown into an attacker
  | 'sell'
  | 'lance' // Lancegrass thrust
  | 'coil' // Coilvine lash
  | 'hit' // a hit landing
  | 'hitArmour' // a hit mostly absorbed by armour
  | 'pop' // an insect bursts
  | 'bite' // the apple is bitten
  | 'spray'
  | 'fire'
  | 'waveStart'
  | 'waveClear'
  | 'charge' // the jar became a bonus charge
  | 'dew' // dew collected
  | 'win'
  | 'lose'
  | 'upgrade' // NEW. a plant raised a tier (pitch up one step for tier 3)
  | 'undo' // NEW. this calm's grow or upgrade taken back: a soft rising pluck
  | 'star' // NEW. a star lands on the result sheet (pitch rises per star)
  | 'arrival' // NEW. an arrival card opens
  | 'areaOpen' // NEW. an area unlocks
  | 'pod' // NEW. Scatterpod's fling
  | 'podBurst' // NEW. a pod bursts
  | 'dart' // NEW. Arrowleaf's shot
  | 'sting' // NEW. Duskbloom's hit
  | 'burr' // NEW. a burr sticks
  | 'burrHop' // NEW. a burr jumps to a neighbour
  | 'snip' // NEW. a Leafcutter cuts a plant
  | 'stench' // NEW. a Stink Bug's cloud
  | 'dash' // NEW. a charge begins (a low rumble runs until it ends)
  | 'dashEnd' // NEW. a charge skids to a stop
  | 'bossArrive' // NEW. a boss appears
  | 'bossFall' // NEW. a boss dies
  | 'can' // NEW. Watering Can
  | 'tea' // NEW. Compost Tea
  | 'perkUp' // NEW. Compost Tea ended a wilt
  | 'whistle' // NEW. Bird Whistle: the call
  | 'peck' // NEW. Bird Whistle: the blow

export interface PlayOptions {
  /** Playback pitch multiplier (1 = as designed). */
  pitch?: number
  /** 0..1 on top of the sound's own level. */
  volume?: number
}

export interface AudioEngine {
  /**
   * Browsers only allow sound after a user gesture. Call this from the first pointerdown / keydown;
   * calling it again is harmless. Before it is called every other method is a silent no-op.
   */
  unlock(): void
  setMuted(muted: boolean): void
  isMuted(): boolean
  /** NEW. 0..1, on top of mute. */
  setSoundVolume(volume: number): void
  /**
   * NEW. An attempt begins or is left: a level starts or restarts, or the player goes to the menu.
   * Stops every looping sound, and clears the kill streak and the rate limits, so the first pop of the
   * next attempt is not pitched or muted by the last one. Volumes and mute are kept. The shell calls it
   * wherever it calls Renderer.reset(world), and in toMenu.
   */
  reset(): void
  play(id: SoundId, options?: PlayOptions): void
  /**
   * Turns a batch of sim events into sound. It rate-limits (a pack of aphids dying must not become
   * noise), varies pitch slightly, and raises pitch along a kill streak. `defs` are the definitions of
   * the world the events came from (world.defs): they say which plant is a wall and what a bonus does.
   */
  onEvents(events: readonly SimEvent[], defs: GameDefs): void
  /** Silence everything while the game is paused or the tab is hidden, and come back afterwards. */
  suspend(): void
  resume(): void
}
