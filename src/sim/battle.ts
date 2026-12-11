/** One tick of battle: steps a to i of THE RULES in index.ts, in that order. */
import { TICK_DT, secondsToTicks } from './constants.ts'
import { abilityOf, dashTest, heal, snip, stench } from './abilities.ts'
import { hopBurr, stickBurrs, wearBurr } from './burrs.ts'
import { DIR_X, DIR_Y, neighbour, nextHeading, type Heading } from './grid.ts'
import { damage, hit } from './hits.ts'
import { armLength } from './placement.ts'
import { nextRange } from './rng.ts'
import { landShots, shoot } from './shots.ts'
import type { Insect, PendingSpawn, Plant, World } from './types.ts'
import { resolveWaves } from './waves.ts'
import { emit } from './world.ts'

// Scratch buffers, shared by every world: step() never re-enters and each use resets what it reads.
// They only grow, so a long session settles into no allocation at all.

/** Insects bucketed by cell: first insect index per cell, then a chain through `nextInCell`. */
let cellHead = new Int32Array(0)
let nextInCell = new Int32Array(64)

/** Per cell: the strongest fire burning there this tick, and how long it leaves an insect ablaze. */
let burnDps = new Float64Array(0)
let burnAblaze = new Int32Array(0)

/** Per cell: the strongest mud on it this tick (1 = none). Filled afresh by every tick that has mud. */
let mudFactor = new Float64Array(0)

/** Candidates of the attack being resolved: insect index and a two-part sort key (smaller is better). */
let candIndex = new Int32Array(64)
let candMajor = new Float64Array(64)
let candMinor = new Float64Array(64)
let candCount = 0

/** Waves whose last insect went this tick. */
const cleared: number[] = []

function sizeScratch(world: World): void {
  const cells = world.cols * world.rows
  if (cellHead.length < cells) {
    cellHead = new Int32Array(cells)
    burnDps = new Float64Array(cells)
    burnAblaze = new Int32Array(cells)
    mudFactor = new Float64Array(cells)
  }
  const insects = world.insects.length + world.pending.length
  if (nextInCell.length < insects) {
    const capacity = insects * 2
    nextInCell = new Int32Array(capacity)
    candIndex = new Int32Array(capacity)
    candMajor = new Float64Array(capacity)
    candMinor = new Float64Array(capacity)
  }
}

export function battleTick(world: World): void {
  sizeScratch(world)
  cleared.length = 0
  spawnDue(world)
  applySlows(world)
  if (!moveInsects(world)) return
  useAbilities(world)
  countCrowd(world)
  applyZones(world)
  landShots(world)
  plantsAttack(world)
  resolveDeaths(world)
  resolveWaves(world, cleared)
}

// --- a. spawn ------------------------------------------------------------------------------------------

function spawnDue(world: World): void {
  const pending = world.pending
  let due = 0
  while (due < pending.length && pending[due]!.tick <= world.tick) {
    spawn(world, pending[due]!)
    due += 1
  }
  if (due === 0) return
  pending.splice(0, due)
  for (let i = 0; i < pending.length; i++) {
    if (pending[i]!.wave === world.wave) return
  }
  world.spawningDone = true
}

function spawn(world: World, due: PendingSpawn): void {
  const { cols, rows } = world
  const from = world.entranceCells[due.entrance]!
  const def = world.defs.insects[due.insect]
  // Insects that ever appeared: a count that only grows, so it never repeats an id.
  const id = world.stats.spawned
  world.stats.spawned += 1
  const first = nextHeading(world.flow, cols, rows, from, world.entranceHeadings[due.entrance]!)
  // The maze rule keeps every entrance connected, so `first` is a real heading; the fallback only
  // keeps a hand-broken world from crashing.
  const heading = first < 0 ? world.entranceHeadings[due.entrance]! : (first as Heading)
  // Its own maximum for life: the species' hp times its wave's scale. One multiplication, and not even
  // that on a wave without a scale, so such a wave is unchanged to the last bit.
  const scale = world.level.waves[due.wave]!.hpScale
  const hp = scale === undefined ? def.hp : def.hp * scale
  const insect: Insect = {
    id,
    kind: due.insect,
    hp,
    maxHp: hp,
    x: (from % cols) + 0.5,
    y: Math.floor(from / cols) + 0.5,
    from,
    to: first < 0 ? from : neighbour(cols, rows, from, heading),
    progress: 0,
    heading,
    cell: from,
    slow: 1,
    ablaze: 0,
    inSpray: false,
    inFire: false,
    healedBy: -1,
    dashing: false,
    // A snipper is ready from its first cell.
    snipWait: 0,
    // No burr: every burr number 0 (-1 would mean a burr that never wears off).
    burr: 0,
    burrHops: 0,
    burrLeft: 0,
    burrTotal: 0,
    burrKind: null,
    deathBy: null,
    wave: due.wave,
    entrance: due.entrance,
    lane: nextRange(world.rng, -1, 1),
    walked: 0,
  }
  world.insects.push(insect)
  emit(world, { type: 'spawned', insect: id, kind: due.insect, entrance: due.entrance })
  // A dasher takes the dash test once as it appears, at the burrow's centre, after its 'spawned'.
  if (first >= 0 && def.abilities.length > 0) {
    const dash = abilityOf(def, 'dash')
    if (dash) dashTest(world, insect, dash, from, false)
  }
}

// --- b. speed ------------------------------------------------------------------------------------------

function applySlows(world: World): void {
  const { insects, plants } = world
  const defs = world.defs.plants
  for (let i = 0; i < insects.length; i++) insects[i]!.slow = 1
  for (let p = 0; p < plants.length; p++) {
    const plant = plants[p]!
    const attack = defs[plant.kind].tiers[plant.tier - 1]!.attack
    // Only an active plant slows: a rooting or a wilted Gumweed holds back nobody.
    if (attack.kind !== 'slow' || plant.rooting > 0 || plant.wilt > 0) continue
    const r2 = attack.radius * attack.radius
    const px = plant.x + 0.5
    const py = plant.y + 0.5
    for (let i = 0; i < insects.length; i++) {
      const insect = insects[i]!
      const dx = insect.x - px
      const dy = insect.y - py
      if (dx * dx + dy * dy <= r2 && attack.factor < insect.slow) insect.slow = attack.factor
    }
  }
  applyMud(world)
  // Last, whatever sap and mud found: an unslowable insect is immune to both, and only to those.
  const insectDefs = world.defs.insects
  for (let i = 0; i < insects.length; i++) {
    const def = insectDefs[insects[i]!.kind]
    if (def.abilities.length > 0 && abilityOf(def, 'unslowable')) insects[i]!.slow = 1
  }
}

/**
 * Mud is a slow like sap, by cell rather than by circle: an insect whose cell is mud in one or more
 * zones moves at the smallest of their factors and of the sap it stands in. Nothing stacks.
 */
function applyMud(world: World): void {
  const { insects, zones } = world
  const bonuses = world.defs.bonuses
  let anyMud = false
  for (let z = 0; z < zones.length; z++) {
    const effect = bonuses[zones[z]!.bonus].effect
    if (effect.kind !== 'mud') continue
    if (!anyMud) {
      mudFactor.fill(1, 0, world.cols * world.rows)
      anyMud = true
    }
    const cells = zones[z]!.cells
    for (let k = 0; k < cells.length; k++) {
      const cell = cells[k]!
      if (effect.factor < mudFactor[cell]!) mudFactor[cell] = effect.factor
    }
  }
  if (!anyMud) return
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    const factor = mudFactor[insect.cell]!
    if (factor < insect.slow) insect.slow = factor
  }
}

// --- c. move -------------------------------------------------------------------------------------------

/** Returns false when a bite ended the level. */
function moveInsects(world: World): boolean {
  const { insects, flow, cols, rows, appleCell } = world
  const defs = world.defs.insects
  const count = insects.length
  let kept = 0
  for (let i = 0; i < count; i++) {
    const insect = insects[i]!
    // The dead do not move, bite or wear a burr; they stay listed for step h, which pays and hops for
    // them. A strike kills in the command step, before this one.
    if (insect.hp <= 0) {
      insects[kept++] = insect
      continue
    }
    const def = defs[insect.kind]
    const dash = def.abilities.length > 0 ? abilityOf(def, 'dash') : null
    // The dash replaces the base speed only; a non-dasher's distance is the MVP formula, to the bit.
    const distance = (insect.dashing && dash ? dash.speed : def.speed) * insect.slow * TICK_DT
    insect.progress += distance
    insect.walked += distance
    const cellBefore = insect.cell
    let arrived = false
    while (insect.progress >= 1) {
      if (insect.to === appleCell) {
        arrived = true
        break
      }
      const heading = nextHeading(flow, cols, rows, insect.to, insect.heading)
      insect.from = insect.to
      if (heading < 0) {
        // Cannot happen while the maze rule holds. Wait at the cell centre rather than walk through walls.
        insect.progress = 0
        break
      }
      insect.progress -= 1
      const arrivedWith = insect.heading
      insect.heading = heading as Heading
      insect.to = neighbour(cols, rows, insect.from, insect.heading)
      // At a cell centre. The new speed counts from the next tick: this tick's distance is spent as it was.
      if (dash) dashTest(world, insect, dash, insect.from, heading !== arrivedWith)
    }

    if (arrived) {
      world.bites = Math.max(0, world.bites - def.bites)
      world.stats.leaks += 1
      // What it still had when it bit: a finer measure of a leak than the bites.
      world.stats.hpLeaked += insect.hp
      leaveWave(world, insect.wave)
      emit(world, {
        type: 'bite',
        insect: insect.id,
        kind: insect.kind,
        bites: def.bites,
        bitesLeft: world.bites,
      })
      if (world.bites === 0) {
        for (let j = i + 1; j < count; j++) insects[kept++] = insects[j]!
        insects.length = kept
        world.phase = 'lost'
        emit(world, { type: 'lost', wave: world.wave })
        return false
      }
      continue
    }

    const fx = insect.from % cols
    const fy = (insect.from - fx) / cols
    const tx = insect.to % cols
    const ty = (insect.to - tx) / cols
    insect.x = fx + (tx - fx) * insect.progress + 0.5
    insect.y = fy + (ty - fy) * insect.progress + 0.5
    insect.cell = insect.progress < 0.5 ? insect.from : insect.to
    // A snipper counts the cells it enters; one more makes it ready again (step d reads it).
    if (insect.cell !== cellBefore && insect.snipWait > 0) insect.snipWait -= 1
    // After the arrival test: an insect that reaches the apple bites, whatever its burr would have taken.
    if (insect.burr > 0) wearBurr(world, insect, distance)
    insects[kept++] = insect
  }
  insects.length = kept
  return true
}

function leaveWave(world: World, wave: number): void {
  const left = world.waveRemaining[wave]! - 1
  world.waveRemaining[wave] = left
  if (left === 0) cleared.push(wave)
}

// --- d. abilities and the crowd --------------------------------------------------------------------------

/**
 * Every insect's healedBy is cleared; then each live insect in id order uses its snip; then the healers
 * mend (abilities.ts). A tick the losing bite ended never comes here.
 */
function useAbilities(world: World): void {
  const insects = world.insects
  const defs = world.defs.insects
  let healing = false
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    insect.healedBy = -1
    if (insect.hp <= 0) continue
    const def = defs[insect.kind]
    if (def.abilities.length === 0) continue
    const cut = abilityOf(def, 'snip')
    if (cut) snip(world, insect, cut)
    if (!healing && abilityOf(def, 'heal')) healing = true
  }
  // The heal pass is skipped when no live insect can heal.
  if (healing) heal(world)
}

/**
 * The most live insects the field has held, taken after the move and before anything of this tick hurts
 * one. A tick the losing bite ended never comes here.
 */
function countCrowd(world: World): void {
  const insects = world.insects
  let live = 0
  for (let i = 0; i < insects.length; i++) if (insects[i]!.hp > 0) live += 1
  if (live > world.stats.peakInsects) world.stats.peakInsects = live
}

// --- e. zones ------------------------------------------------------------------------------------------

function applyZones(world: World): void {
  const { insects, zones } = world
  const bonuses = world.defs.bonuses

  let anyCloud = false
  let anyBurn = false
  for (let z = 0; z < zones.length; z++) {
    const zone = zones[z]!
    const effect = bonuses[zone.bonus].effect
    if (effect.kind === 'cloud') {
      anyCloud = true
      continue
    }
    // Mud acts in step b, not here. (Haste and strike leave no zone.)
    if (effect.kind !== 'burn') continue
    anyBurn = true
    const ablaze = secondsToTicks(effect.ablazeDuration)
    for (let k = 0; k < zone.cells.length; k++) {
      const cell = zone.cells[k]!
      if (effect.dps > burnDps[cell]!) {
        burnDps[cell] = effect.dps
        burnAblaze[cell] = ablaze
      }
    }
  }

  // An insect does not remember which fire lit it; with several burn bonuses the hottest afterburn counts.
  let ablazeDps = 0
  for (const offered of world.level.bonuses) {
    const effect = bonuses[offered.id].effect
    if (effect.kind === 'burn') ablazeDps = Math.max(ablazeDps, effect.ablazeDps)
  }

  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    insect.inSpray = false
    insect.inFire = false
    // A burr may have killed it in step c: the dead are not hurt again, and do not burn on.
    if (insect.hp <= 0) continue

    if (anyCloud) {
      let dps = 0
      for (let z = 0; z < zones.length; z++) {
        const zone = zones[z]!
        const effect = bonuses[zone.bonus].effect
        if (effect.kind !== 'cloud') continue
        const dx = insect.x - zone.x
        const dy = insect.y - zone.y
        if (dx * dx + dy * dy <= zone.radius * zone.radius && effect.dps > dps) dps = effect.dps
      }
      if (dps > 0) {
        insect.inSpray = true
        damage(world, insect, dps * TICK_DT, 'spray')
      }
    }

    const burning = anyBurn ? burnDps[insect.cell]! : 0
    if (burning > 0) {
      insect.inFire = true
      insect.ablaze = burnAblaze[insect.cell]!
      damage(world, insect, burning * TICK_DT, 'fire')
    } else if (insect.ablaze > 0) {
      insect.inFire = true
      insect.ablaze -= 1
      damage(world, insect, ablazeDps * TICK_DT, 'fire')
    }
  }

  let kept = 0
  for (let z = 0; z < zones.length; z++) {
    const zone = zones[z]!
    if (anyBurn) {
      for (let k = 0; k < zone.cells.length; k++) burnDps[zone.cells[k]!] = 0
    }
    zone.ttl -= 1
    if (zone.ttl > 0) zones[kept++] = zone
  }
  zones.length = kept
  if (world.bonusCooldown > 0) world.bonusCooldown -= 1
}

// --- g. plants -----------------------------------------------------------------------------------------

function plantsAttack(world: World): void {
  const { plants, insects } = world
  const plantDefs = world.defs.plants
  let bucketed = false
  for (let p = 0; p < plants.length; p++) {
    const plant = plants[p]!
    runTimers(plant)
    if (plant.rooting > 0 || plant.wilt > 0 || plant.cooldown > 0 || insects.length === 0) continue
    const attack = plantDefs[plant.kind].tiers[plant.tier - 1]!.attack
    if (attack.kind === 'shot') {
      // With nobody in reach it stays ready, so it fires on the first tick a target is there.
      if (!shoot(world, plant, attack)) continue
      plant.cooldown = secondsToTicks(attack.interval)
      plant.lastAttackTick = world.tick
      plant.lastArm = -1
      continue
    }
    if (attack.kind === 'burr') {
      if (!stickBurrs(world, plant, attack)) continue
      plant.cooldown = secondsToTicks(attack.interval)
      plant.lastAttackTick = world.tick
      plant.lastArm = -1
      continue
    }
    if (attack.kind !== 'line' && attack.kind !== 'ring') continue
    if (!bucketed) {
      bucketInsects(world)
      bucketed = true
    }

    let arm: Heading | -1 = -1
    let picked = 0
    if (attack.kind === 'line') {
      arm = busiestArm(world, plant, attack.range)
      if (arm === -1) continue
      picked = Math.min(attack.maxTargets, candCount)
    } else {
      gatherRing(world, plant)
      picked = Math.min(attack.targets, candCount)
    }
    if (picked === 0) continue
    sortBest(picked)

    const targets: number[] = []
    let reach = 0
    for (let t = 0; t < picked; t++) {
      const insect = insects[candIndex[t]!]!
      targets.push(insect.id)
      if (arm !== -1) {
        const cx = insect.cell % world.cols
        const cy = (insect.cell - cx) / world.cols
        const cells = (cx - plant.x) * DIR_X[arm]! + (cy - plant.y) * DIR_Y[arm]!
        if (cells > reach) reach = cells
      }
    }
    // Where the plant's kind sits in the tray: the index its damage is booked under.
    const tray = world.level.plants.indexOf(plant.kind)
    plant.cooldown = secondsToTicks(attack.interval)
    plant.lastAttackTick = world.tick
    plant.lastArm = arm
    emit(world, {
      type: 'attack',
      plant: plant.id,
      kind: plant.kind,
      tier: plant.tier,
      cell: plant.cell,
      arm,
      reach,
      targets,
      // A line or a ring strikes from where it stands: (x, y) is the plant's centre, and it fires no Shot.
      x: plant.x + 0.5,
      y: plant.y + 0.5,
      shot: -1,
      travel: 0,
    })
    // Only a shot carries a limp multiplier: a line or a ring hits the limping like anyone (1).
    for (let t = 0; t < picked; t++) hit(world, insects[candIndex[t]!]!, plant.id, attack.damage, 1, tray)
  }
}

/**
 * A plant's timers for one battle tick, in the order of the rule. Rooting and wilt are separate clocks and
 * the cooldown keeps running under both, so a plant is usually ready the moment it is active again. The
 * cooldown is only ever subtracted from and held at 0: a haste whose rate is not whole leaves a fraction
 * in it, and the same subtractions in the same order give the same fraction on every machine. A haste of
 * H ticks gives exactly H fast rundowns; what is left after it runs down by 1 as always.
 */
function runTimers(plant: Plant): void {
  if (plant.rooting > 0) plant.rooting -= 1
  if (plant.wilt > 0) plant.wilt -= 1
  plant.cooldown = Math.max(0, plant.cooldown - plant.hasteRate)
  if (plant.haste > 0) {
    plant.haste -= 1
    if (plant.haste === 0) plant.hasteRate = 1
  }
}

/** Chains every insect (dead ones too; they are skipped when read) under the cell holding its centre. */
function bucketInsects(world: World): void {
  const insects = world.insects
  cellHead.fill(-1, 0, world.cols * world.rows)
  // Back to front, so each chain reads in id order.
  for (let i = insects.length - 1; i >= 0; i--) {
    const cell = insects[i]!.cell
    nextInCell[i] = cellHead[cell]!
    cellHead[cell] = i
  }
}

/**
 * Finds the arm of `plant` holding the most live insects (ties: N, E, S, W) and leaves them as the
 * candidates, keyed by distance from the plant. Returns -1 when every arm is empty.
 */
function busiestArm(world: World, plant: Plant, range: number): Heading | -1 {
  const { cols, insects } = world
  let best: Heading | -1 = -1
  let bestCount = 0
  let bestLength = 0
  for (let h = 0; h < 4; h++) {
    const length = armLength(world, plant.x, plant.y, h as Heading, range)
    let count = 0
    for (let k = 1; k <= length; k++) {
      const cell = (plant.y + DIR_Y[h]! * k) * cols + plant.x + DIR_X[h]! * k
      for (let i = cellHead[cell]!; i >= 0; i = nextInCell[i]!) {
        if (insects[i]!.hp > 0) count += 1
      }
    }
    if (count > bestCount) {
      best = h as Heading
      bestCount = count
      bestLength = length
    }
  }
  candCount = 0
  if (best === -1) return -1
  const px = plant.x + 0.5
  const py = plant.y + 0.5
  for (let k = 1; k <= bestLength; k++) {
    const cell = (plant.y + DIR_Y[best]! * k) * cols + plant.x + DIR_X[best]! * k
    for (let i = cellHead[cell]!; i >= 0; i = nextInCell[i]!) {
      const insect = insects[i]!
      if (insect.hp <= 0) continue
      const dx = insect.x - px
      const dy = insect.y - py
      candIndex[candCount] = i
      candMajor[candCount] = 0
      candMinor[candCount] = dx * dx + dy * dy
      candCount += 1
    }
  }
  return best
}

/**
 * Leaves the live insects in the 8 cells around `plant` as candidates: toughest (the highest maximum hp,
 * which follows the hp really there on a scaled wave), then nearest the apple.
 */
function gatherRing(world: World, plant: Plant): void {
  const { cols, rows, insects, flow } = world
  candCount = 0
  for (let cy = plant.y - 1; cy <= plant.y + 1; cy++) {
    if (cy < 0 || cy >= rows) continue
    for (let cx = plant.x - 1; cx <= plant.x + 1; cx++) {
      if (cx < 0 || cx >= cols || (cx === plant.x && cy === plant.y)) continue
      for (let i = cellHead[cy * cols + cx]!; i >= 0; i = nextInCell[i]!) {
        const insect = insects[i]!
        if (insect.hp <= 0) continue
        candIndex[candCount] = i
        candMajor[candCount] = -insect.maxHp
        candMinor[candCount] = flow[insect.to]! + 1 - insect.progress
        candCount += 1
      }
    }
  }
}

/** Moves the best `n` candidates to the front, best first. Ties go to the lower insect index (= lower id). */
function sortBest(n: number): void {
  for (let t = 0; t < n; t++) {
    let best = t
    for (let j = t + 1; j < candCount; j++) {
      const major = candMajor[j]! - candMajor[best]!
      const minor = candMinor[j]! - candMinor[best]!
      if (major < 0 || (major === 0 && (minor < 0 || (minor === 0 && candIndex[j]! < candIndex[best]!)))) {
        best = j
      }
    }
    if (best === t) continue
    const index = candIndex[t]!
    const major = candMajor[t]!
    const minor = candMinor[t]!
    candIndex[t] = candIndex[best]!
    candMajor[t] = candMajor[best]!
    candMinor[t] = candMinor[best]!
    candIndex[best] = index
    candMajor[best] = major
    candMinor[best] = minor
  }
}

// --- h. deaths -----------------------------------------------------------------------------------------

function resolveDeaths(world: World): void {
  const insects = world.insects
  const defs = world.defs.insects
  const count = insects.length
  let dead = 0
  // Every death is resolved before any insect leaves the list, so a hop sees the whole field. A dead
  // insect is never live, so being listed a moment longer changes nothing it could be picked for.
  for (let i = 0; i < count; i++) {
    const insect = insects[i]!
    if (insect.hp > 0) continue
    dead += 1
    const def = defs[insect.kind]
    const bounty = def.bounty
    world.dew += bounty
    world.stats.dewEarned += bounty
    world.stats.kills += 1
    leaveWave(world, insect.wave)
    emit(world, {
      type: 'died',
      insect: insect.id,
      kind: insect.kind,
      x: insect.x,
      y: insect.y,
      bounty,
      // Nothing reaches 0 hp but through the Damage rule, which names what did it; the fallback only
      // keeps a world whose hp was edited by hand from sending a source that is none.
      source: insect.deathBy ?? 'plant',
    })
    // A stench and a hop are resolved when their insect is: two deaths on one tick act in id order.
    if (def.abilities.length > 0) {
      const smell = abilityOf(def, 'stench')
      if (smell) stench(world, insect, smell)
    }
    hopBurr(world, insect)
  }
  if (dead === 0) return
  let kept = 0
  for (let i = 0; i < count; i++) {
    const insect = insects[i]!
    if (insect.hp > 0) insects[kept++] = insect
  }
  insects.length = kept
}
