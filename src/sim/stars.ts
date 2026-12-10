/**
 * The three stars of a level, where its Dare stands, and whether a command would break it. All pure:
 * they read the world (its level, its plants and world.stats) and change nothing.
 */
import { attackersStanding, checkGrow, checkSell, checkUpgrade, isAttacker } from './placement.ts'
import type { Command, Dare, DareStatus, Plant, Stars, World } from './types.ts'
import { checkCall } from './waves.ts'
import { plantAtCell } from './world.ts'

/** Dew spent in this calm and not yet committed: every plant's spentNow. */
function spentThisCalm(plants: readonly Plant[]): number {
  let sum = 0
  for (const plant of plants) sum += plant.spentNow
  return sum
}

/** Drops the 'maxBonuses' Dare counts so far: of its own bonus when it names one, else of any. */
function countedDrops(world: World, dare: Extract<Dare, { kind: 'maxBonuses' }>): number {
  if (dare.bonus === undefined) return world.stats.bonusesUsed
  const index = world.level.bonuses.findIndex((offered) => offered.id === dare.bonus)
  // validateLevel refuses a Dare about a bonus the tray does not hold; such a bonus is never dropped.
  return index < 0 ? 0 : world.stats.bonusUses[index]!
}

/** The number the Dare reads, the number it is held against, and whether it can no longer be earned. */
function dareRow(world: World, dare: Dare): { value: number; limit: number; broken: boolean } {
  const { stats, plants, level } = world
  if (dare.kind === 'maxPlants') {
    // What stands in calm is not counted until the call: the value may pass the limit while the Dare
    // is still open, and the HUD warns.
    if (dare.attackersOnly) {
      const value = Math.max(stats.peakAttackers, attackersStanding(world))
      return { value, limit: dare.count, broken: stats.peakAttackers > dare.count }
    }
    const value = Math.max(stats.peakPlants, plants.length)
    return { value, limit: dare.count, broken: stats.peakPlants > dare.count }
  }
  if (dare.kind === 'maxBonuses') {
    const value = countedDrops(world, dare)
    return { value, limit: dare.count, broken: value > dare.count }
  }
  if (dare.kind === 'neverSell') {
    return { value: stats.plantsUprooted, limit: 0, broken: stats.plantsUprooted > 0 }
  }
  if (dare.kind === 'maxDew') {
    const value = stats.dewCommitted + spentThisCalm(plants)
    return { value, limit: dare.amount, broken: stats.dewCommitted > dare.amount }
  }
  // minRushes. Rushes still possible: every wave not yet started except, in calm, the one the next call
  // starts. So it breaks when a calm begins with too few waves left, never for one missed window.
  const left = Math.max(0, level.waves.length - 1 - world.wave)
  return { value: stats.rushes, limit: dare.count, broken: stats.rushes + left < dare.count }
}

/**
 * Where the Dare stands right now, for the HUD; null when the level has none. 'broken' when it can no
 * longer be earned in this run (or the level is lost), else 'earned' once the level is won, else 'open'.
 */
export function dareStatus(world: World): DareStatus | null {
  const dare = world.level.dare
  if (dare === undefined) return null
  const { value, limit, broken } = dareRow(world, dare)
  const state = broken || world.phase === 'lost' ? 'broken' : world.phase === 'won' ? 'earned' : 'open'
  return { state, value, limit }
}

/**
 * The stars of the world as it stands. Win: the level is won. Crisp: won with at least level.crispBites
 * bites left. Dare: won, the level has a Dare, and it held. A level that is not won has none.
 */
export function evaluateStars(world: World): Stars {
  const win = world.phase === 'won'
  const crisp = win && world.bites >= world.level.crispBites
  // On a won world a Dare is either earned or broken, and "held" is exactly "not broken".
  const dare = win && dareStatus(world)?.state === 'earned'
  return { win, crisp, dare }
}

/**
 * Would a command like this one break the Dare? True when the Dare is open now and would be broken once
 * the command has been carried out. For the HUD's warning marks: it marks a control and never blocks a
 * command.
 *
 * For 'place' and 'bonus' the cell is not looked at and the command need not be acceptable: a tray slot
 * has no cell, and whether the Dare breaks never hangs on one. The other four mean this very command,
 * and it must be acceptable now. In calm a place, a grow or an upgrade breaks nothing (nothing is
 * committed until the call, and the call's own mark warns); an undo never does; no command breaks
 * 'minRushes' (a calm does).
 */
export function wouldBreakDare(world: World, command: Command): boolean {
  const dare = world.level.dare
  if (dare === undefined || dareStatus(world)!.state !== 'open') return false
  const { stats, plants, level } = world
  const midWave = world.phase === 'wave'

  if (command.type === 'place') {
    if (!midWave || !level.plants.includes(command.plant)) return false
    if (dare.kind === 'maxPlants') {
      if (!dare.attackersOnly) return plants.length + 1 > dare.count
      return isAttacker(world, command.plant, 1) && attackersStanding(world) + 1 > dare.count
    }
    if (dare.kind === 'maxDew') {
      return stats.dewCommitted + world.defs.plants[command.plant].tiers[0]!.cost > dare.amount
    }
    return false
  }
  if (command.type === 'bonus') {
    if (dare.kind !== 'maxBonuses') return false
    if (!level.bonuses.some((offered) => offered.id === command.bonus)) return false
    // A Dare about one bonus is not touched by a drop of another.
    if (dare.bonus !== undefined && dare.bonus !== command.bonus) return false
    return countedDrops(world, dare) + 1 > dare.count
  }
  if (command.type === 'grow') {
    if (!midWave) return false
    const check = checkGrow(world, command.x, command.y, command.into)
    if (!check.ok) return false
    if (dare.kind === 'maxPlants')
      return dare.attackersOnly === true && attackersStanding(world) + 1 > dare.count
    if (dare.kind === 'maxDew') return stats.dewCommitted + check.cost > dare.amount
    return false
  }
  if (command.type === 'upgrade') {
    if (!midWave || dare.kind !== 'maxDew') return false
    const check = checkUpgrade(world, command.x, command.y)
    return check.ok && stats.dewCommitted + check.cost > dare.amount
  }
  if (command.type === 'sell') {
    if (dare.kind !== 'neverSell') return false
    const check = checkSell(world, command.x, command.y)
    if (!check.ok || check.undo) return false
    // Only the sale of a plant that stood through a call is an uprooting.
    const plant = plantAtCell(world, command.x, command.y)
    return plant !== null && plant.spentBefore > 0
  }
  if (command.type === 'call') {
    // From calm only: a rush commits nothing and adds no plant.
    if (world.phase !== 'calm' || !checkCall(world).ok) return false
    if (dare.kind === 'maxPlants') {
      return (dare.attackersOnly ? attackersStanding(world) : plants.length) > dare.count
    }
    if (dare.kind === 'maxDew') return stats.dewCommitted + spentThisCalm(plants) > dare.amount
    return false
  }
  return false
}
