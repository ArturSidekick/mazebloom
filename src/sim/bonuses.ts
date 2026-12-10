/** Dropping bonuses: where a cloud sits and which cells a fire takes. (Zones do their damage in battle.ts.) */
import { secondsToTicks } from './constants.ts'
import { DIR_X, DIR_Y } from './grid.ts'
import type { BonusCheck, BonusId, BonusReason, Command, World } from './types.ts'
import { cellIndex, emit, isCellOf, isOver, reject } from './world.ts'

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

/** Would `{ type: 'bonus', bonus, x, y }` succeed right now, and what would it affect? Pure. */
export function checkBonus(world: World, bonus: BonusId, x: number, y: number): BonusCheck {
  const check: BonusCheck = { ok: false, reason: null, x: x + 0.5, y: y + 0.5, radius: 0, cells: [] }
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
  } else {
    const start = nearestWalkable(world, cellIndex(world, x, y))
    if (start < 0) {
      hasTarget = false
    } else {
      check.cells = burnCells(world, start, effect.cells)
    }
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
  const ticks = secondsToTicks(world.defs.bonuses[bonus].effect.duration)
  // Zones are only ever made here, one per use, so this count never repeats an id.
  const id = world.stats.bonusesUsed
  world.zones.push({
    id,
    bonus,
    x: check.x,
    y: check.y,
    radius: check.radius,
    cells: check.cells,
    ttl: ticks,
    duration: ticks,
  })
  world.charges[bonus] = world.charges[bonus]! - 1
  world.bonusCooldown = secondsToTicks(world.defs.rules.bonusCooldownSeconds)
  world.stats.bonusesUsed += 1
  // Per kind too, under the bonus's place in the tray: the tray check has found it there.
  const tray = world.level.bonuses.findIndex((offered) => offered.id === bonus)
  if (tray >= 0) world.stats.bonusUses[tray]! += 1
  emit(world, {
    type: 'bonusUsed',
    bonus,
    zone: id,
    x: check.x,
    y: check.y,
    radius: check.radius,
    cells: check.cells.slice(),
  })
}
