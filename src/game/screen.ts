/**
 * Builds what the HUD shows (a `Screen`) from the world and the shell's own UI state. Pure: no DOM, no
 * clock, nothing remembered between calls, so it is built afresh every frame and tested in Node.
 *
 * Every number comes from the world: unit numbers from world.defs, rule numbers from world.defs.rules,
 * never from src/data or the rule aliases of constants.ts, so a level played on other definitions (a
 * test fixture, a practice level) shows its own.
 */
import type { Armed } from '../render/types.ts'
import { secondsToTicks } from '../sim/constants.ts'
import { checkCall, checkGrow, checkSell, nextWavePreview, plantById } from '../sim/index.ts'
import type { LevelDef, World } from '../sim/types.ts'
import type {
  LevelCard,
  PlayingHud,
  ResultInfo,
  Screen,
  SelectionInfo,
  TrayBonus,
  TrayPlant,
  WaveChip,
} from '../ui/types.ts'
import { growNote, SELL_NOTE_FULL, SELL_NOTE_WAVE } from './reasons.ts'
import { isUnlocked, type SaveData } from './save.ts'

/** Everything the HUD shows that the world does not know. */
export interface UiState {
  armed: Armed | null
  /** Id of the selected plant, or -1. */
  selected: number
  /**
   * Where the selected plant's cell is on screen and how large it is drawn (CSS pixels); the camera
   * knows, the world does not.
   */
  selectionAnchor: { x: number; y: number; cell: number } | null
  speed: number
  paused: boolean
  muted: boolean
  toast: PlayingHud['toast']
  caption: PlayingHud['caption']
  /** Counts the levels started in this run of the app, restarts included. */
  attempt: number
}

/** What the shell adds to a finished level for the result sheet. */
export interface ResultMeta {
  newBest: boolean
  nextLevelId: string | null
}

export const PLANT_HOTKEYS = ['1', '2', '3', '4'] as const
export const BONUS_HOTKEYS = ['Q', 'W'] as const

function trayPlants(world: World, armed: Armed | null): TrayPlant[] {
  return world.level.plants.map((id, i) => {
    const def = world.defs.plants[id]
    return {
      plant: id,
      name: def.name,
      role: def.role,
      blurb: def.blurb,
      cost: def.cost,
      affordable: def.cost <= world.dew,
      armed: armed?.kind === 'plant' && armed.plant === id,
      hotkey: PLANT_HOTKEYS[i] ?? '',
    }
  })
}

function trayBonuses(world: World, armed: Armed | null): TrayBonus[] {
  const cooldownTicks = secondsToTicks(world.defs.rules.bonusCooldownSeconds)
  return world.level.bonuses.map((offered, i) => {
    const def = world.defs.bonuses[offered.id]
    const charges = world.charges[offered.id] ?? 0
    return {
      bonus: offered.id,
      name: def.name,
      blurb: def.blurb,
      charges,
      max: offered.charges,
      armed: armed?.kind === 'bonus' && armed.bonus === offered.id,
      cooldown: Math.max(0, Math.min(1, world.bonusCooldown / cooldownTicks)),
      usable: world.phase === 'wave' && charges > 0 && world.bonusCooldown <= 0,
      hotkey: BONUS_HOTKEYS[i] ?? '',
    }
  })
}

function waveChips(world: World): WaveChip[] | null {
  const groups = nextWavePreview(world)
  if (!groups) return null
  return groups.map((group) => ({
    insect: group.insect,
    name: world.defs.insects[group.insect].name,
    size: world.defs.insects[group.insect].size,
    count: group.count,
    entrance: group.entrance + 1,
  }))
}

function callButton(world: World): PlayingHud['call'] {
  // a finished level has its own look: not a call that happens to be off, nor "no waves left"
  if (world.phase === 'won' || world.phase === 'lost') return { kind: 'over', enabled: false, bonus: 0 }
  const check = checkCall(world)
  if (world.phase === 'wave') {
    return check.ok && check.rush
      ? { kind: 'rush', enabled: true, bonus: check.bonus }
      : { kind: 'fighting', enabled: false, bonus: 0 }
  }
  return { kind: 'call', enabled: check.ok, bonus: 0 }
}

function selectionInfo(world: World, ui: UiState): SelectionInfo | null {
  const plant = ui.selected < 0 ? null : plantById(world, ui.selected)
  if (!plant || !ui.selectionAnchor) return null
  const plants = world.defs.plants
  const def = plants[plant.kind]
  const sell = checkSell(world, plant.x, plant.y)
  let note = ''
  if (sell.reason === 'wave') note = SELL_NOTE_WAVE
  else if (sell.ok && plant.spentNow > 0 && plant.spentBefore === 0) note = SELL_NOTE_FULL
  const grow = !def.wall
    ? []
    : world.level.plants
        .filter((id) => !plants[id].wall)
        .map((into) => {
          const check = checkGrow(world, plant.x, plant.y, into)
          const cost = check.ok || check.reason === 'dew' ? check.cost : plants[into].cost - def.cost
          return {
            into,
            name: plants[into].name,
            cost,
            enabled: check.ok,
            note: growNote(check.reason, Math.max(0, cost - world.dew)),
          }
        })
  return {
    plantId: plant.id,
    kind: plant.kind,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    sell: { enabled: sell.ok, refund: sell.refund, note },
    grow,
    anchor: { x: ui.selectionAnchor.x, y: ui.selectionAnchor.y, cell: ui.selectionAnchor.cell },
  }
}

/** The 1-based wave to show: the one being fought or about to be called, the last one once won. */
export function waveNumber(world: World): number {
  return Math.min(world.wave + 1, world.level.waves.length)
}

/** Insects alive plus those still to appear in the waves under way. */
export function bugsLeft(world: World): number {
  let left = 0
  for (const count of world.waveRemaining) left += count
  return left
}

export function playingHud(world: World, ui: UiState): PlayingHud {
  const level = world.level
  return {
    levelName: level.name,
    attempt: ui.attempt,
    dew: world.dew,
    bites: world.bites,
    maxBites: level.appleBites,
    waveNumber: waveNumber(world),
    waveCount: level.waves.length,
    phase: world.phase,
    bugsLeft: bugsLeft(world),
    plants: trayPlants(world, ui.armed),
    bonuses: trayBonuses(world, ui.armed),
    jar: Math.max(0, Math.min(1, world.jar / world.defs.rules.jarFull)),
    call: callButton(world),
    nextWave: waveChips(world),
    selection: selectionInfo(world, ui),
    speed: ui.speed,
    paused: ui.paused,
    muted: ui.muted,
    toast: ui.toast,
    caption: ui.caption,
  }
}

export function resultInfo(world: World, meta: ResultMeta): ResultInfo {
  const won = world.phase === 'won'
  return {
    won,
    levelName: world.level.name,
    bitesLeft: world.bites,
    maxBites: world.level.appleBites,
    kills: world.stats.kills,
    waveNumber: waveNumber(world),
    waveCount: world.level.waves.length,
    newBest: won && meta.newBest,
    nextLevelId: won ? meta.nextLevelId : null,
  }
}

/**
 * The screen for a level being played: the result sheet once `result` is given, the paused sheet while
 * paused, otherwise the plain HUD.
 */
export function playScreen(world: World, ui: UiState, result: ResultMeta | null): Screen {
  const hud = playingHud(world, ui)
  if (result) return { screen: 'result', hud, result: resultInfo(world, result) }
  return ui.paused ? { screen: 'paused', hud } : { screen: 'playing', hud }
}

export function levelCards(levels: readonly LevelDef[], save: SaveData): LevelCard[] {
  const ids = levels.map((level) => level.id)
  return levels.map((level, i) => ({
    id: level.id,
    number: i + 1,
    name: level.name,
    blurb: level.blurb,
    unlocked: isUnlocked(save, ids, level.id),
    bestBites: save.best[level.id] ?? null,
    maxBites: level.appleBites,
  }))
}

export function menuScreen(levels: readonly LevelDef[], save: SaveData): Screen {
  return { screen: 'menu', levels: levelCards(levels, save), muted: save.muted }
}
