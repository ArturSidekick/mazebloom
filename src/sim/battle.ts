/** One tick of battle: steps a to g of THE RULES in index.ts, in that order. */
import { TICK_DT, secondsToTicks } from './constants.ts'
import { DIR_X, DIR_Y, neighbour, nextHeading, type Heading } from './grid.ts'
import { armLength } from './placement.ts'
import { nextRange } from './rng.ts'
import type { DamageSource, Insect, PendingSpawn, Plant, World } from './types.ts'
import { resolveWaves } from './waves.ts'
import { emit } from './world.ts'

// Scratch buffers, shared by every world: step() never re-enters and each use resets what it reads.
// They only grow, so a long session settles into no allocation at all.

/** Per insect index: what brought it to 0 hp this tick (index into SOURCES). */
let killSource = new Uint8Array(64)
const SOURCES: readonly DamageSource[] = ['plant', 'spray', 'fire']
const BY_PLANT = 0
const BY_SPRAY = 1
const BY_FIRE = 2

/** Insects bucketed by cell: first insect index per cell, then a chain through `nextInCell`. */
let cellHead = new Int32Array(0)
let nextInCell = new Int32Array(64)

/** Per cell: the strongest fire burning there this tick, and how long it leaves an insect ablaze. */
let burnDps = new Float64Array(0)
let burnAblaze = new Int32Array(0)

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
  }
  const insects = world.insects.length + world.pending.length
  if (killSource.length < insects) {
    const capacity = insects * 2
    killSource = new Uint8Array(capacity)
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
  applyZones(world)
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
  // Every insect ever spawned is alive, killed or leaked, so this count never repeats an id.
  const id = world.stats.kills + world.stats.leaks + world.insects.length
  const first = nextHeading(world.flow, cols, rows, from, world.entranceHeadings[due.entrance]!)
  // The maze rule keeps every entrance connected, so `first` is a real heading; the fallback only
  // keeps a hand-broken world from crashing.
  const heading = first < 0 ? world.entranceHeadings[due.entrance]! : (first as Heading)
  const insect: Insect = {
    id,
    kind: due.insect,
    hp: def.hp,
    maxHp: def.hp,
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
    wave: due.wave,
    entrance: due.entrance,
    lane: nextRange(world.rng, -1, 1),
    walked: 0,
  }
  world.insects.push(insect)
  emit(world, { type: 'spawned', insect: id, kind: due.insect, entrance: due.entrance })
}

// --- b. slows ------------------------------------------------------------------------------------------

function applySlows(world: World): void {
  const { insects, plants } = world
  const defs = world.defs.plants
  for (let i = 0; i < insects.length; i++) insects[i]!.slow = 1
  for (let p = 0; p < plants.length; p++) {
    const plant = plants[p]!
    const attack = defs[plant.kind].attack
    if (attack.kind !== 'slow' || plant.rooting > 0) continue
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
    const def = defs[insect.kind]
    const distance = def.speed * insect.slow * TICK_DT
    insect.progress += distance
    insect.walked += distance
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
      insect.heading = heading as Heading
      insect.to = neighbour(cols, rows, insect.from, insect.heading)
    }

    if (arrived) {
      world.bites = Math.max(0, world.bites - def.bites)
      world.stats.leaks += 1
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

// --- d. zones ------------------------------------------------------------------------------------------

function damage(index: number, insect: Insect, amount: number, source: number): void {
  if (insect.hp <= 0) return
  insect.hp -= amount
  if (insect.hp <= 0) killSource[index] = source
}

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
        damage(i, insect, dps * TICK_DT, BY_SPRAY)
      }
    }

    const burning = anyBurn ? burnDps[insect.cell]! : 0
    if (burning > 0) {
      insect.inFire = true
      insect.ablaze = burnAblaze[insect.cell]!
      damage(i, insect, burning * TICK_DT, BY_FIRE)
    } else if (insect.ablaze > 0) {
      insect.inFire = true
      insect.ablaze -= 1
      damage(i, insect, ablazeDps * TICK_DT, BY_FIRE)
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

// --- e. plants -----------------------------------------------------------------------------------------

function plantsAttack(world: World): void {
  const { plants, insects } = world
  const { plants: plantDefs, insects: insectDefs } = world.defs
  let bucketed = false
  for (let p = 0; p < plants.length; p++) {
    const plant = plants[p]!
    if (plant.rooting > 0) plant.rooting -= 1
    if (plant.cooldown > 0) plant.cooldown -= 1
    if (plant.rooting > 0 || plant.cooldown > 0 || insects.length === 0) continue
    const attack = plantDefs[plant.kind].attack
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
    plant.cooldown = secondsToTicks(attack.interval)
    plant.lastAttackTick = world.tick
    plant.lastArm = arm
    emit(world, { type: 'attack', plant: plant.id, kind: plant.kind, cell: plant.cell, arm, reach, targets })
    for (let t = 0; t < picked; t++) {
      const index = candIndex[t]!
      const insect = insects[index]!
      const dealt = Math.max(1, attack.damage - insectDefs[insect.kind].armour)
      damage(index, insect, dealt, BY_PLANT)
      emit(world, {
        type: 'hit',
        insect: insect.id,
        x: insect.x,
        y: insect.y,
        damage: dealt,
        blocked: attack.damage - dealt,
      })
    }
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

/** Leaves the live insects in the 8 cells around `plant` as candidates: toughest species, then nearest the apple. */
function gatherRing(world: World, plant: Plant): void {
  const { cols, rows, insects, flow } = world
  const defs = world.defs.insects
  candCount = 0
  for (let cy = plant.y - 1; cy <= plant.y + 1; cy++) {
    if (cy < 0 || cy >= rows) continue
    for (let cx = plant.x - 1; cx <= plant.x + 1; cx++) {
      if (cx < 0 || cx >= cols || (cx === plant.x && cy === plant.y)) continue
      for (let i = cellHead[cy * cols + cx]!; i >= 0; i = nextInCell[i]!) {
        const insect = insects[i]!
        if (insect.hp <= 0) continue
        candIndex[candCount] = i
        candMajor[candCount] = -defs[insect.kind].hp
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

// --- f. deaths -----------------------------------------------------------------------------------------

function resolveDeaths(world: World): void {
  const insects = world.insects
  const defs = world.defs.insects
  const count = insects.length
  let kept = 0
  for (let i = 0; i < count; i++) {
    const insect = insects[i]!
    if (insect.hp > 0) {
      insects[kept++] = insect
      continue
    }
    const bounty = defs[insect.kind].bounty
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
      source: SOURCES[killSource[i]!]!,
    })
  }
  insects.length = kept
}
