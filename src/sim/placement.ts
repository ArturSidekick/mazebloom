/** Placing, growing and selling plants, and the cells a plant covers. */
import { secondsToTicks } from './constants.ts'
import { DIR_X, DIR_Y, UNREACHABLE, flowIfBlocked, tracePath, type Heading } from './grid.ts'
import {
  TERRAIN_BUILD,
  TERRAIN_OPEN,
  type Command,
  type GrowCheck,
  type GrowReason,
  type PlaceCheck,
  type PlaceReason,
  type Plant,
  type PlantId,
  type SellCheck,
  type SellReason,
  type World,
} from './types.ts'
import { cellIndex, emit, gridChanged, isCellOf, isOver, plantById, plantIndex, reject } from './world.ts'

/** Reused for the "what if this cell were blocked" flow field, so previews do not allocate one each. */
let previewFlow = new Uint16Array(0)

function refusePlace(reason: PlaceReason): PlaceCheck {
  return { ok: false, reason, routes: null }
}

/** Would `{ type: 'place', plant, x, y }` succeed right now, and what would the routes become? Pure. */
export function checkPlace(world: World, plant: PlantId, x: number, y: number): PlaceCheck {
  if (isOver(world)) return refusePlace('over')
  if (!world.level.plants.includes(plant)) return refusePlace('tray')
  if (!isCellOf(world, x, y)) return refusePlace('bounds')
  const { cols, rows, insects } = world
  const cell = cellIndex(world, x, y)
  if (!(world.terrain[cell]! & TERRAIN_BUILD)) return refusePlace('terrain')
  if (world.plantAt[cell]! >= 0) return refusePlace('occupied')
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.from === cell || insect.to === cell) return refusePlace('insect')
  }

  if (previewFlow.length !== cols * rows) previewFlow = new Uint16Array(cols * rows)
  const flow = flowIfBlocked(cols, rows, world.walkable, world.appleCell, cell, previewFlow)

  let cut = false
  const routes = world.entranceCells.map((entrance, i) => {
    const route = tracePath(flow, cols, rows, entrance, world.entranceHeadings[i]!)
    if (route.length > 0) return route
    cut = true
    return null
  })
  const cap = world.defs.rules.midWaveDetourCap
  let lengthens = false
  for (let i = 0; i < insects.length; i++) {
    const to = insects[i]!.to
    if (flow[to] === UNREACHABLE) cut = true
    else if (flow[to]! - world.flow[to]! > cap) lengthens = true
  }
  // Roots hold for the insects still to come as well: while a burrow has spawns due, the way from it
  // may not grow, or a wave could be stretched for free by walling in behind the first walker.
  const { pending, entranceCells } = world
  for (let i = 0; i < pending.length; i++) {
    const entrance = entranceCells[pending[i]!.entrance]!
    if (flow[entrance] !== UNREACHABLE && flow[entrance]! - world.flow[entrance]! > cap) {
      lengthens = true
    }
  }

  let reason: PlaceReason | null = null
  if (cut) reason = 'blocks'
  else if (lengthens) reason = 'reroutes'
  else if (world.dew < world.defs.plants[plant].cost) reason = 'dew'
  return { ok: reason === null, reason, routes }
}

export function applyPlace(world: World, command: Extract<Command, { type: 'place' }>): void {
  // Each field is read once, so what was checked is what gets planted.
  const { plant: kind, x: givenX, y: givenY } = command
  const check = checkPlace(world, kind, givenX, givenY)
  if (!check.ok) {
    reject(world, 'place', check.reason!, givenX, givenY)
    return
  }
  const cost = world.defs.plants[kind].cost
  const midWave = world.phase === 'wave'
  const rooting = midWave ? secondsToTicks(world.defs.rules.rootingSeconds) : 0
  const cell = cellIndex(world, givenX, givenY)
  const x = cell % world.cols
  const y = (cell - x) / world.cols
  // Plants are never un-placed (a sale is counted apart), so this count never repeats an id.
  const id = world.stats.plantsPlaced
  world.plants.push({
    id,
    kind,
    cell,
    x,
    y,
    cooldown: 0,
    rooting,
    rootingTotal: rooting,
    spentNow: midWave ? 0 : cost,
    spentBefore: midWave ? cost : 0,
    lastAttackTick: -1,
    lastArm: -1,
    bornTick: world.tick,
  })
  world.plantAt[cell] = id
  world.walkable[cell] = 0
  world.dew -= cost
  world.stats.dewSpent += cost
  world.stats.plantsPlaced += 1
  gridChanged(world)
  emit(world, { type: 'placed', plant: id, kind, cell, midWave })
}

function refuseGrow(reason: GrowReason, cost = 0): GrowCheck {
  return { ok: false, reason, cost }
}

function plantOn(world: World, x: number, y: number): Plant | null {
  const id = world.plantAt[cellIndex(world, x, y)]!
  return id < 0 ? null : plantById(world, id)
}

/** Would `{ type: 'grow', x, y, into }` succeed right now, and what would it cost? Pure. */
export function checkGrow(world: World, x: number, y: number, into: PlantId): GrowCheck {
  if (isOver(world)) return refuseGrow('over')
  if (!isCellOf(world, x, y)) return refuseGrow('bounds')
  const plant = plantOn(world, x, y)
  if (!plant) return refuseGrow('empty')
  const defs = world.defs.plants
  if (!defs[plant.kind].wall) return refuseGrow('notWall')
  if (!world.level.plants.includes(into) || defs[into].wall) return refuseGrow('notAttacker')
  const cost = defs[into].cost - defs[plant.kind].cost
  if (world.dew < cost) return refuseGrow('dew', cost)
  return { ok: true, reason: null, cost }
}

export function applyGrow(world: World, command: Extract<Command, { type: 'grow' }>): void {
  const { x, y, into } = command
  const check = checkGrow(world, x, y, into)
  if (!check.ok) {
    reject(world, 'grow', check.reason!, x, y)
    return
  }
  const plant = plantOn(world, x, y)!
  const from = plant.kind
  const midWave = world.phase === 'wave'
  plant.kind = into
  plant.cooldown = 0
  plant.bornTick = world.tick
  if (midWave) {
    plant.rooting = secondsToTicks(world.defs.rules.rootingSeconds)
    plant.rootingTotal = plant.rooting
    plant.spentBefore += check.cost
  } else {
    plant.spentNow += check.cost
  }
  world.dew -= check.cost
  world.stats.dewSpent += check.cost
  emit(world, { type: 'grown', plant: plant.id, from, into, cell: plant.cell, midWave })
}

function refuseSell(reason: SellReason, refund = 0): SellCheck {
  return { ok: false, reason, refund }
}

/** Would `{ type: 'sell', x, y }` succeed right now, and what would it return? Pure. */
export function checkSell(world: World, x: number, y: number): SellCheck {
  if (isOver(world)) return refuseSell('over')
  if (!isCellOf(world, x, y)) return refuseSell('bounds')
  const plant = plantOn(world, x, y)
  if (!plant) return refuseSell('empty')
  const refund = plant.spentNow + Math.floor(plant.spentBefore * world.defs.rules.sellRefund)
  if (world.phase === 'wave') return refuseSell('wave', refund)
  return { ok: true, reason: null, refund }
}

export function applySell(world: World, command: Extract<Command, { type: 'sell' }>): void {
  const { x, y } = command
  const check = checkSell(world, x, y)
  if (!check.ok) {
    reject(world, 'sell', check.reason!, x, y)
    return
  }
  const cell = cellIndex(world, x, y)
  const index = plantIndex(world, world.plantAt[cell]!)
  const plant = world.plants[index]!
  // splice keeps the array in id order, which the attack order and the id lookup rely on.
  world.plants.splice(index, 1)
  world.plantAt[cell] = -1
  world.walkable[cell] = 1
  world.dew += check.refund
  // A refund undoes spending rather than earning, so dew = startDew + dewEarned - dewSpent always holds.
  world.stats.dewSpent -= check.refund
  world.stats.plantsSold += 1
  gridChanged(world)
  emit(world, { type: 'sold', kind: plant.kind, cell, refund: check.refund })
}

/**
 * How many cells the arm of a line attacker on (x, y) reaches in direction `heading`: up to `range`,
 * stopping before the first cell that is off the field, a rock or a plant.
 */
export function armLength(world: World, x: number, y: number, heading: Heading, range: number): number {
  const { cols, rows, terrain, plantAt } = world
  const dx = DIR_X[heading]
  const dy = DIR_Y[heading]
  let n = 0
  while (n < range) {
    const cx = x + dx * (n + 1)
    const cy = y + dy * (n + 1)
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) break
    const cell = cy * cols + cx
    if (!(terrain[cell]! & TERRAIN_OPEN) || plantAt[cell]! >= 0) break
    n += 1
  }
  return n
}

/**
 * The cells a `plant` standing on (x, y) could strike or slow, given the grid as it is now:
 * line: every cell of its four arms; ring: its in-bounds neighbours (8 at most); slow: every other cell
 * whose centre is within the radius; wall: none. Cells are returned whether or not they are walkable.
 * Works for an existing plant's cell and for an empty cell (a preview). Pure.
 */
export function plantCoverage(world: World, plant: PlantId, x: number, y: number): number[] {
  const cells: number[] = []
  // An id that is no plant covers nothing. hasOwn, so that names every object carries do not pass.
  const defs = world.defs.plants
  if (!isCellOf(world, x, y) || !Object.hasOwn(defs, plant)) return cells
  const { cols, rows } = world
  const attack = defs[plant].attack
  if (attack.kind === 'line') {
    for (let h = 0; h < 4; h++) {
      const length = armLength(world, x, y, h as Heading, attack.range)
      for (let k = 1; k <= length; k++) cells.push((y + DIR_Y[h]! * k) * cols + x + DIR_X[h]! * k)
    }
  } else if (attack.kind === 'ring') {
    for (let cy = y - 1; cy <= y + 1; cy++) {
      for (let cx = x - 1; cx <= x + 1; cx++) {
        if (cx === x && cy === y) continue
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) cells.push(cy * cols + cx)
      }
    }
  } else if (attack.kind === 'slow') {
    const r2 = attack.radius * attack.radius
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        if (cx === x && cy === y) continue
        if ((cx - x) * (cx - x) + (cy - y) * (cy - y) <= r2) cells.push(cy * cols + cx)
      }
    }
  }
  return cells
}
