/**
 * Dropping bonuses: where a cloud sits, which cells a fire or mud takes, which plants a haste helps and
 * which insect a strike takes. (Zones do their work in battle.ts: mud in step b, clouds and fire in e.)
 */
import { secondsToTicks } from './constants.ts'
import { DIR_X, DIR_Y } from './grid.ts'
import { damage } from './hits.ts'
import type { BonusCheck, BonusEffect, BonusId, BonusReason, Command, PlantAttack, World } from './types.ts'
import { cellIndex, emit, isCellOf, isOver, plantById, reject } from './world.ts'

let queue = new Int32Array(0)
let visited = new Uint8Array(0)

/** The walkable cell nearest to `cell` (itself when walkable), or -1 when nothing is walkable. */
function nearestWalkable(world: World, cell: number): number {
  const { cols, walkable } = world
  if (walkable[cell]) return cell
  const x = cell % cols
  const y = (cell - x) / cols
  let best = -1
  let bestD2 = Infinity
  for (let c = 0; c < walkable.length; c++) {
    if (!walkable[c]) continue
    const cx = c % cols
    const cy = (c - cx) / cols
    const d2 = (cx - x) * (cx - x) + (cy - y) * (cy - y)
    // Strictly smaller, scanning upwards: ties go to the lowest cell index.
    if (d2 < bestD2) {
      best = c
      bestD2 = d2
    }
  }
  return best
}

/** Up to `count` walkable cells nearest `start` by walking distance, in the order the fire spreads. */
function burnCells(world: World, start: number, count: number): number[] {
  const { cols, rows, walkable } = world
  const size = cols * rows
  if (queue.length < size) {
    queue = new Int32Array(size)
    visited = new Uint8Array(size)
  }
  visited.fill(0, 0, size)
  const cells: number[] = []
  let head = 0
  let tail = 0
  queue[tail++] = start
  visited[start] = 1
  while (head < tail && cells.length < count) {
    const c = queue[head++]!
    cells.push(c)
    const cx = c % cols
    const cy = (c - cx) / cols
    for (let k = 0; k < 4; k++) {
      const nx = cx + DIR_X[k]!
      const ny = cy + DIR_Y[k]!
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      const n = ny * cols + nx
      if (!walkable[n] || visited[n]) continue
      visited[n] = 1
      queue[tail++] = n
    }
  }
  return cells
}

/**
 * The cells of the `size` x `size` square centred on (x, y) that are on the field and walkable now, row by
 * row. They are fixed at the drop: a plant placed on one later simply makes it unwalkable.
 */
function mudCells(world: World, x: number, y: number, size: number): number[] {
  const { cols, rows, walkable } = world
  const half = (size - 1) / 2
  const cells: number[] = []
  for (let cy = y - half; cy <= y + half; cy++) {
    if (cy < 0 || cy >= rows) continue
    for (let cx = x - half; cx <= x + half; cx++) {
      if (cx < 0 || cx >= cols) continue
      // `+ 0`: with a size of 1 and (x, y) = (-0, -0) the index would be -0, which names cell 0.
      const cell = cy * cols + cx + 0
      if (walkable[cell]) cells.push(cell)
    }
  }
  return cells
}

/** True for the attacks a haste speeds up: those that strike on an interval (a slow aura has none). */
function attacksOnInterval(attack: PlantAttack): boolean {
  return attack.kind === 'line' || attack.kind === 'ring' || attack.kind === 'shot' || attack.kind === 'burr'
}

/**
 * Fills in what a haste dropped on (x, y) would help: the plant on the drop cell, then the plants of its
 * ring row by row, each when it would gain. A plant that attacks on an interval gains (it is hasted, and
 * cured if wilted, rooting or not); any other attacker gains only when it is wilted (a slow plant: cured,
 * not hasted); a wall never gains. Returns whether the drop has a target: a plant on the drop cell, and
 * something listed.
 */
function hasteTargets(world: World, x: number, y: number, check: BonusCheck): boolean {
  const { cols, rows } = world
  const consider = (cell: number) => {
    const id = world.plantAt[cell]!
    if (id < 0) return
    const plant = plantById(world, id)!
    const attack = world.defs.plants[plant.kind].tiers[plant.tier - 1]!.attack
    const wilted = attack.kind !== 'none' && plant.wilt > 0
    if (!attacksOnInterval(attack) && !wilted) return
    check.cells.push(cell)
    check.plants.push(plant.id)
    if (wilted) check.cured.push(plant.id)
  }
  const drop = cellIndex(world, x, y)
  consider(drop)
  for (let cy = y - 1; cy <= y + 1; cy++) {
    if (cy < 0 || cy >= rows) continue
    for (let cx = x - 1; cx <= x + 1; cx++) {
      if (cx < 0 || cx >= cols || (cx === x && cy === y)) continue
      consider(cy * cols + cx)
    }
  }
  return world.plantAt[drop]! >= 0 && check.plants.length > 0
}

/**
 * Index in world.insects of the live insect a strike centred on (cx, cy) takes, or -1 when nobody is
 * within its radius (centre to centre, rim included). nearest: the smallest squared distance to (cx, cy),
 * then toughest; toughest: the highest maxHp, then the smallest distance left; weakest: the lowest hp,
 * then the smallest distance left. Every order ends with the lower id, which is list order.
 */
function strikeTarget(
  world: World,
  effect: Extract<BonusEffect, { kind: 'strike' }>,
  cx: number,
  cy: number,
): number {
  const { insects, flow } = world
  const r2 = effect.radius * effect.radius
  let best = -1
  let bestA = 0
  let bestB = 0
  let bestC = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0) continue
    const dx = insect.x - cx
    const dy = insect.y - cy
    const d2 = dx * dx + dy * dy
    if (d2 > r2) continue
    const left = flow[insect.to]! + 1 - insect.progress
    // A three-part key, smaller is better; a later insect must beat the best strictly (ties: lower id).
    let a: number
    let b: number
    let c: number
    if (effect.target === 'nearest') {
      a = d2
      b = -insect.maxHp
      c = left
    } else if (effect.target === 'toughest') {
      a = -insect.maxHp
      b = left
      c = 0
    } else {
      a = insect.hp
      b = left
      c = 0
    }
    if (best < 0 || a < bestA || (a === bestA && (b < bestB || (b === bestB && c < bestC)))) {
      best = i
      bestA = a
      bestB = b
      bestC = c
    }
  }
  return best
}

/** Would `{ type: 'bonus', bonus, x, y }` succeed right now, and what would it affect? Pure. */
export function checkBonus(world: World, bonus: BonusId, x: number, y: number): BonusCheck {
  const check: BonusCheck = {
    ok: false,
    reason: null,
    x: x + 0.5,
    y: y + 0.5,
    radius: 0,
    cells: [],
    plants: [],
    cured: [],
    insect: -1,
  }
  const refuse = (reason: BonusReason) => {
    check.reason = reason
    return check
  }
  if (isOver(world)) return refuse('over')
  if (!Object.hasOwn(world.charges, bonus)) return refuse('tray')
  if (!isCellOf(world, x, y)) return refuse('bounds')

  // The shape is worked out before the remaining refusals so the UI can preview a drop it cannot make yet.
  const effect = world.defs.bonuses[bonus].effect
  let hasTarget = true
  if (effect.kind === 'cloud') {
    check.radius = effect.radius
  } else if (effect.kind === 'burn') {
    const start = nearestWalkable(world, cellIndex(world, x, y))
    if (start < 0) {
      hasTarget = false
    } else {
      check.cells = burnCells(world, start, effect.cells)
    }
  } else if (effect.kind === 'mud') {
    check.cells = mudCells(world, x, y, effect.size)
    hasTarget = check.cells.length > 0
  } else if (effect.kind === 'haste') {
    hasTarget = hasteTargets(world, x, y, check)
  } else {
    check.radius = effect.radius
    const target = strikeTarget(world, effect, check.x, check.y)
    if (target >= 0) check.insect = world.insects[target]!.id
    hasTarget = target >= 0
  }

  if (world.phase === 'calm') return refuse('calm')
  if ((world.charges[bonus] ?? 0) <= 0) return refuse('charges')
  if (world.bonusCooldown > 0) return refuse('cooldown')
  if (!hasTarget) return refuse('target')
  check.ok = true
  return check
}

export function applyBonus(world: World, command: Extract<Command, { type: 'bonus' }>): void {
  const { bonus, x, y } = command
  const check = checkBonus(world, bonus, x, y)
  if (!check.ok) {
    reject(world, 'bonus', check.reason!, x, y)
    return
  }
  const effect = world.defs.bonuses[bonus].effect
  // Zones are only ever made here, one per use, so this count never repeats an id. A haste and a strike
  // act at once and leave none.
  let zone = -1
  if (effect.kind === 'cloud' || effect.kind === 'burn' || effect.kind === 'mud') {
    zone = world.stats.bonusesUsed
    const ticks = secondsToTicks(effect.duration)
    world.zones.push({
      id: zone,
      bonus,
      x: check.x,
      y: check.y,
      radius: check.radius,
      cells: check.cells,
      ttl: ticks,
      duration: ticks,
    })
  } else if (effect.kind === 'haste') {
    pourHaste(world, check.plants, effect)
  }
  world.charges[bonus] = world.charges[bonus]! - 1
  world.bonusCooldown = secondsToTicks(world.defs.rules.bonusCooldownSeconds)
  world.stats.bonusesUsed += 1
  // Per kind too, under the bonus's place in the tray: the tray check has found it there.
  const tray = world.level.bonuses.findIndex((offered) => offered.id === bonus)
  if (tray >= 0) world.stats.bonusUses[tray]! += 1
  emit(world, {
    type: 'bonusUsed',
    bonus,
    zone,
    x: check.x,
    y: check.y,
    radius: check.radius,
    cells: check.cells.slice(),
    plants: check.plants.slice(),
    cured: check.cured.slice(),
  })
  if (effect.kind === 'strike') strike(world, bonus, check.insect, effect.damage)
}

/**
 * The haste on each plant it helps: the wilt ends (wiltTotal stays, for the drawing), and a plant that
 * attacks on an interval is hasted unless it already runs faster, or as fast for longer: the higher rate
 * wins, at an equal rate the longer time. Never added. Rooting is not wilt and is left alone.
 */
function pourHaste(world: World, plants: readonly number[], effect: Extract<BonusEffect, { kind: 'haste' }>) {
  const ticks = secondsToTicks(effect.duration)
  for (const id of plants) {
    const plant = plantById(world, id)!
    plant.wilt = 0
    const attack = world.defs.plants[plant.kind].tiers[plant.tier - 1]!.attack
    if (!attacksOnInterval(attack)) continue
    if (effect.rate > plant.hasteRate || (effect.rate === plant.hasteRate && ticks > plant.haste)) {
      plant.haste = ticks
      plant.hasteTotal = ticks
      plant.hasteRate = effect.rate
    }
  }
}

/**
 * One blow on insect `id`, at once: `damage` as written, armour ignored (source 'strike'). An insect it
 * kills stays listed until step h of this tick, which pays for it. The event names the effect's number,
 * not what the insect had left.
 */
function strike(world: World, bonus: BonusId, id: number, amount: number): void {
  const insect = world.insects.find((candidate) => candidate.id === id)!
  damage(world, insect, amount, 'strike')
  emit(world, {
    type: 'strike',
    bonus,
    insect: id,
    kind: insect.kind,
    x: insect.x,
    y: insect.y,
    damage: amount,
  })
}
