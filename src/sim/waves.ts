/** Calling waves, scheduling their spawns, and what happens when a wave is cleared. */
import { secondsToTicks } from './constants.ts'
import { raisePeaks } from './placement.ts'
import type { BonusId, CallCheck, PendingSpawn, WaveDef, World } from './types.ts'
import { emit, isOver, reject } from './world.ts'

/** Would `{ type: 'call' }` succeed right now, and would it be a rush? Pure. */
export function checkCall(world: World): CallCheck {
  if (isOver(world)) return { ok: false, reason: 'over', rush: false, bonus: 0 }
  if (world.phase === 'calm') return { ok: true, reason: null, rush: false, bonus: 0 }
  const canRush = world.level.allowRush && world.spawningDone && world.wave + 1 < world.level.waves.length
  if (!canRush) return { ok: false, reason: 'fighting', rush: false, bonus: 0 }
  return { ok: true, reason: null, rush: true, bonus: world.defs.rules.rushBonus }
}

/**
 * The wave the next call would start (its groups, and its hpScale when it has one), or null when no wave
 * is left to call. The object is the level's own: read it, do not change it.
 */
export function nextWavePreview(world: World): WaveDef | null {
  if (isOver(world)) return null
  const index = world.phase === 'calm' ? world.wave : world.wave + 1
  return world.level.waves[index] ?? null
}

export function applyCall(world: World): void {
  const check = checkCall(world)
  if (!check.ok) {
    reject(world, 'call', check.reason!, -1, -1)
    return
  }
  if (check.rush) {
    world.wave += 1
    world.dew += check.bonus
    world.stats.dewEarned += check.bonus
    world.stats.rushes += 1
  } else {
    // The calm is over: what was spent in it no longer comes back in full, and every plant is now what
    // an undo in a later calm returns to. Only here does this calm's spending count as committed, and
    // what stands as standing: whatever was undone before the call never did.
    for (const plant of world.plants) {
      world.stats.dewCommitted += plant.spentNow
      plant.spentBefore += plant.spentNow
      plant.spentNow = 0
      plant.kindBefore = plant.kind
      plant.tierBefore = plant.tier
    }
    raisePeaks(world)
    world.phase = 'wave'
  }
  schedule(world, world.wave)
  world.spawningDone = false
  emit(world, { type: 'waveStarted', wave: world.wave, rush: check.rush, bonus: check.bonus })
}

function schedule(world: World, wave: number): void {
  const fresh: PendingSpawn[] = []
  for (const group of world.level.waves[wave]!.groups) {
    // secondsToTicks never gives less than one tick, so both zeros are spelled out: an undelayed group
    // starts on this very tick, and a group without spacing arrives all at once.
    const delay = group.delay > 0 ? secondsToTicks(group.delay) : 0
    const spacing = group.spacing > 0 ? secondsToTicks(group.spacing) : 0
    for (let i = 0; i < group.count; i++) {
      fresh.push({
        tick: world.tick + delay + i * spacing,
        insect: group.insect,
        entrance: group.entrance,
        wave,
      })
    }
  }
  world.waveRemaining[wave] = fresh.length
  // Array.prototype.sort is stable: spawns due on the same tick keep group order, and anything
  // already pending stays ahead of the new wave.
  world.pending = world.pending.concat(fresh).sort((a, b) => a.tick - b.tick)
}

/**
 * Step i. `cleared` holds the waves whose waveRemaining reached 0 during this tick.
 */
export function resolveWaves(world: World, cleared: number[]): void {
  const rules = world.defs.rules
  if (cleared.length > 1) cleared.sort((a, b) => a - b)
  for (let i = 0; i < cleared.length; i++) {
    const wave = cleared[i]!
    const bonus = rules.waveClearBase + rules.waveClearPerWave * (wave + 1)
    const jar = Math.min(rules.jarPerWave, rules.jarFull - world.jar)
    world.dew += bonus
    world.stats.dewEarned += bonus
    world.jar += jar
    world.stats.wavesCleared += 1
    emit(world, { type: 'waveCleared', wave, bonus, jar })
    pourJar(world)
  }
  // Also every tick: a slot may have opened because a bonus was just used.
  pourJar(world)

  if (world.insects.length > 0 || world.pending.length > 0) return
  if (world.wave >= world.level.waves.length - 1) {
    world.phase = 'won'
    world.wave = world.level.waves.length
    emit(world, { type: 'won', bitesLeft: world.bites })
    return
  }
  world.phase = 'calm'
  world.wave += 1
  world.spawningDone = false
  world.zones.length = 0
  // Shots still in the air have nothing left to hit: they vanish without an event, each a wasted shot.
  world.stats.shotsWasted += world.shots.length
  world.shots.length = 0
  world.bonusCooldown = 0
  // Every plant starts the calm whole: no cooldown, no rooting, no wilt, no haste. The totals stay; they
  // only draw a timer, and no timer runs in calm.
  for (const plant of world.plants) {
    plant.cooldown = 0
    plant.rooting = 0
    plant.wilt = 0
    plant.haste = 0
    plant.hasteRate = 1
  }
}

/** A full jar becomes one charge of the offered bonus that is furthest below its cap. */
function pourJar(world: World): void {
  const full = world.defs.rules.jarFull
  while (world.jar >= full) {
    let best: BonusId | null = null
    let bestCharges = 0
    let bestCap = 1
    for (const offered of world.level.bonuses) {
      const charges = world.charges[offered.id] ?? 0
      if (charges >= offered.charges) continue
      // charges / cap < bestCharges / bestCap, cross-multiplied to stay in whole numbers.
      if (best === null || charges * bestCap < bestCharges * offered.charges) {
        best = offered.id
        bestCharges = charges
        bestCap = offered.charges
      }
    }
    if (best === null) return
    world.charges[best] = bestCharges + 1
    world.jar = 0
    emit(world, { type: 'chargeGained', bonus: best })
  }
}
