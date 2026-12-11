/** Placing, growing, upgrading, selling and undoing plants, and the cells a plant covers. */
import { secondsToTicks } from './constants.ts'
import {
  DIR_X,
  DIR_Y,
  UNREACHABLE,
  flowIfBlocked,
  lineOfSight,
  segmentCells,
  tracePath,
  type Heading,
} from './grid.ts'
import {
  TERRAIN_BUILD,
  TERRAIN_OPEN,
  type Command,
  type GameDefs,
  type GrowCheck,
  type GrowReason,
  type PlaceCheck,
  type PlaceReason,
  type Plant,
  type PlantAttack,
  type PlantId,
  type SellCheck,
  type SellReason,
  type UpgradeCheck,
  type UpgradeReason,
  type World,
} from './types.ts'
import { cellIndex, emit, gridChanged, isCellOf, isOver, plantById, plantIndex, reject } from './world.ts'

/** Reused for the "what if this cell were blocked" flow field, so previews do not allocate one each. */
let previewFlow = new Uint16Array(0)

/** The attack a plant of that kind and tier fights with; null for an unknown kind or tier. Pure. */
export function attackOf(defs: GameDefs, plant: PlantId, tier: number): PlantAttack | null {
  // hasOwn, so that names every object carries do not pass for a plant.
  if (!Object.hasOwn(defs.plants, plant)) return null
  // Tiers are 1-based. A fraction, NaN or a tier the plant does not have indexes nothing.
  return defs.plants[plant].tiers[tier - 1]?.attack ?? null
}

/**
 * The highest tier that plant can reach on this level: its own top tier, held to level.maxTier when the
 * level has one. 0 for an id that is no plant. Pure.
 */
export function topTier(world: World, plant: PlantId): number {
  const defs = world.defs.plants
  if (!Object.hasOwn(defs, plant)) return 0
  return Math.min(defs[plant].tiers.length, world.level.maxTier ?? 3)
}

/** An attacker is a plant whose attack kind is not 'none'; a wall is one whose kind is. */
export function isAttacker(world: World, kind: PlantId, tier: number): boolean {
  const attack = attackOf(world.defs, kind, tier)
  return attack !== null && attack.kind !== 'none'
}

/** How many of the plants standing are attackers. */
export function attackersStanding(world: World): number {
  let n = 0
  for (const plant of world.plants) if (isAttacker(world, plant.kind, plant.tier)) n += 1
  return n
}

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
  // Only the live count. The dead are listed between a strike and the deaths step of the same tick (a
  // strike is the one thing that kills in the command step), and a corpse holds no cell and has no way.
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0) continue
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
    if (insects[i]!.hp <= 0) continue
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
  else if (world.dew < world.defs.plants[plant].tiers[0]!.cost) reason = 'dew'
  return { ok: reason === null, reason, routes }
}

/**
 * Books `cost` dew paid for `plant`, whose kind and tier are already what was paid for. In calm it is
 * this calm's spending, which comes back in full. During a wave it is committed at once: it joins the
 * earlier spending, and what that spending paid for (kindBefore, tierBefore) moves with it, so a fight
 * never leaves anything to undo.
 */
function pay(world: World, plant: Plant, cost: number, midWave: boolean): void {
  if (midWave) {
    plant.spentBefore += cost
    plant.kindBefore = plant.kind
    plant.tierBefore = plant.tier
    // Nothing spent in a fight comes back in full, so it counts at once. This calm's spending is
    // counted at the call, by what is then still spent.
    world.stats.dewCommitted += cost
  } else {
    plant.spentNow += cost
  }
  world.dew -= cost
  world.stats.dewSpent += cost
}

/** A plant put in, grown or upgraded during a wave roots for the full time, even if it was rooting already. */
function root(world: World, plant: Plant): void {
  plant.rooting = secondsToTicks(world.defs.rules.rootingSeconds)
  plant.rootingTotal = plant.rooting
}

/**
 * The most plants, and the most attackers, that stood while a wave was being fought: raised at every call
 * and after every placement or grow made during a wave. What stands in calm is not counted until the call.
 */
export function raisePeaks(world: World): void {
  const stats = world.stats
  stats.peakPlants = Math.max(stats.peakPlants, world.plants.length)
  stats.peakAttackers = Math.max(stats.peakAttackers, attackersStanding(world))
}

export function applyPlace(world: World, command: Extract<Command, { type: 'place' }>): void {
  // Each field is read once, so what was checked is what gets planted.
  const { plant: kind, x: givenX, y: givenY } = command
  const check = checkPlace(world, kind, givenX, givenY)
  if (!check.ok) {
    reject(world, 'place', check.reason!, givenX, givenY)
    return
  }
  const midWave = world.phase === 'wave'
  const cell = cellIndex(world, givenX, givenY)
  const x = cell % world.cols
  const y = (cell - x) / world.cols
  // Plants are never un-placed (a sale is counted apart), so this count never repeats an id.
  const id = world.stats.plantsPlaced
  const plant: Plant = {
    id,
    kind,
    tier: 1,
    cell,
    x,
    y,
    cooldown: 0,
    rooting: 0,
    rootingTotal: 0,
    wilt: 0,
    wiltTotal: 0,
    haste: 0,
    hasteRate: 1,
    hasteTotal: 0,
    spentNow: 0,
    spentBefore: 0,
    kindBefore: kind,
    tierBefore: 1,
    lastAttackTick: -1,
    lastArm: -1,
    bornTick: world.tick,
  }
  if (midWave) root(world, plant)
  pay(world, plant, world.defs.plants[kind].tiers[0]!.cost, midWave)
  world.plants.push(plant)
  world.plantAt[cell] = id
  world.walkable[cell] = 0
  world.stats.plantsPlaced += 1
  if (midWave) raisePeaks(world)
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
  const cost = defs[into].tiers[0]!.cost - defs[plant.kind].tiers[0]!.cost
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
  // A grown plant starts at the first tier of what it became.
  plant.tier = 1
  plant.cooldown = 0
  plant.bornTick = world.tick
  if (midWave) root(world, plant)
  // In calm kindBefore stays the wall: that is what an undo returns to.
  pay(world, plant, check.cost, midWave)
  // A grow adds no plant, but it adds an attacker: at once during a wave, at the next call in calm.
  if (midWave) raisePeaks(world)
  emit(world, { type: 'grown', plant: plant.id, from, into, cell: plant.cell, midWave })
}

function refuseUpgrade(reason: UpgradeReason, cost = 0, tier = 0): UpgradeCheck {
  return { ok: false, reason, cost, tier }
}

/**
 * Would `{ type: 'upgrade', x, y }` succeed right now, what would it cost and which tier would the plant
 * reach? Pure. A refusal before a plant is looked at reports cost 0 and tier 0; 'top' reports the tier
 * the plant has; 'cap' and 'dew' report the real cost and the tier above.
 */
export function checkUpgrade(world: World, x: number, y: number): UpgradeCheck {
  if (isOver(world)) return refuseUpgrade('over')
  if (!isCellOf(world, x, y)) return refuseUpgrade('bounds')
  const plant = plantOn(world, x, y)
  if (!plant) return refuseUpgrade('empty')
  // The entry of the next tier: tiers are 1-based, so the plant's tier is that entry's index.
  const next = world.defs.plants[plant.kind].tiers[plant.tier]
  if (!next) return refuseUpgrade('top', 0, plant.tier)
  const tier = plant.tier + 1
  const cap = world.level.maxTier
  if (cap !== undefined && plant.tier >= cap) return refuseUpgrade('cap', next.cost, tier)
  if (world.dew < next.cost) return refuseUpgrade('dew', next.cost, tier)
  return { ok: true, reason: null, cost: next.cost, tier }
}

export function applyUpgrade(world: World, command: Extract<Command, { type: 'upgrade' }>): void {
  const { x, y } = command
  const check = checkUpgrade(world, x, y)
  if (!check.ok) {
    reject(world, 'upgrade', check.reason!, x, y)
    return
  }
  const plant = plantOn(world, x, y)!
  const midWave = world.phase === 'wave'
  plant.tier = check.tier
  plant.cooldown = 0
  plant.bornTick = world.tick
  // Like a grow: ready at once in calm, rooting during a wave. Nothing else about the plant is touched.
  if (midWave) root(world, plant)
  // In calm tierBefore stays what the plant was at the last call: that is what an undo returns to.
  pay(world, plant, check.cost, midWave)
  world.stats.upgrades += 1
  emit(world, {
    type: 'upgraded',
    plant: plant.id,
    kind: plant.kind,
    cell: plant.cell,
    tier: plant.tier,
    cost: check.cost,
    midWave,
  })
}

function refuseSell(reason: SellReason, refund = 0): SellCheck {
  return { ok: false, reason, refund, undo: false, becomes: null }
}

/**
 * Would `{ type: 'sell', x, y }` succeed right now, what would it return, and would it be an undo? Pure.
 *
 * One command, two outcomes. On a plant that stood before this calm and was grown or upgraded in it
 * (spentNow > 0 and spentBefore > 0) it is an undo: this calm's spending comes back in full and the plant
 * stays, as `becomes` says. Otherwise it is a sale: the plant goes, for this calm's spending in full plus
 * the sell share of the rest (one of the two is always 0).
 */
export function checkSell(world: World, x: number, y: number): SellCheck {
  if (isOver(world)) return refuseSell('over')
  if (!isCellOf(world, x, y)) return refuseSell('bounds')
  const plant = plantOn(world, x, y)
  if (!plant) return refuseSell('empty')
  const sale = plant.spentNow + Math.floor(plant.spentBefore * world.defs.rules.sellRefund)
  // Nothing is sold or undone during a wave; what a sale would return is shown all the same.
  if (world.phase === 'wave') return refuseSell('wave', sale)
  if (plant.spentNow > 0 && plant.spentBefore > 0) {
    const becomes = { kind: plant.kindBefore, tier: plant.tierBefore }
    return { ok: true, reason: null, refund: plant.spentNow, undo: true, becomes }
  }
  return { ok: true, reason: null, refund: sale, undo: false, becomes: null }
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
  world.dew += check.refund
  // A refund undoes spending rather than earning, so dew = startDew + dewEarned - dewSpent always holds.
  world.stats.dewSpent -= check.refund
  if (check.becomes) {
    // An undo: the plant is again what it was at the last call. It never leaves its cell, so the route
    // and gridVersion stay; no sale and no uprooting is counted.
    const from = plant.kind
    const fromTier = plant.tier
    plant.kind = check.becomes.kind
    plant.tier = check.becomes.tier
    plant.spentNow = 0
    plant.cooldown = 0
    plant.bornTick = world.tick
    const { kind, tier } = plant
    emit(world, { type: 'reverted', plant: plant.id, cell, from, fromTier, kind, tier, refund: check.refund })
    return
  }
  // splice keeps the array in id order, which the attack order and the id lookup rely on.
  world.plants.splice(index, 1)
  world.plantAt[cell] = -1
  world.walkable[cell] = 1
  world.stats.plantsSold += 1
  // Only a plant that stood through a call is uprooted; one placed in this calm was a free undo.
  if (plant.spentBefore > 0) world.stats.plantsUprooted += 1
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
 * Whether a plant on cell `from` sees cell `to` (index.ts, "Line of sight"): rocks and plants between the
 * two block, soil, water and paving do not, and `to` itself may hold anything. Pure.
 */
export function sees(world: World, from: number, to: number): boolean {
  return lineOfSight(world.cols, world.terrain, world.plantAt, TERRAIN_OPEN, from, to)
}

/**
 * The cells a `plant` of that tier standing on (x, y) could strike or slow, given the grid as it is now:
 * line: every cell of its four arms; ring: its in-bounds neighbours (8 at most); slow: every other cell
 * whose centre is within the radius; shot: its band, and with wallsBlock only the cells it sees; burr:
 * its band from 0; wall: none. Cells are returned whether or not they are walkable, row by row for the
 * last four. Works for an existing plant's cell and for an empty cell (a preview). Pure.
 *
 * This is the one answer to "where does it reach": the battle strikes exactly the insects standing in
 * these cells (reachOf in shots.ts builds a shot plant's mask from this function), so the lit cells of a
 * preview are the cells where an insect is hit.
 *
 * `tier` is required, so that no caller draws the cells of tier 1 for a plant of tier 3 by leaving it
 * out: a ghost passes 1, a standing plant goes through coverageOf.
 */
export function plantCoverage(world: World, plant: PlantId, x: number, y: number, tier: number): number[] {
  const cells: number[] = []
  // An id that is no plant, or a tier the plant does not have, covers nothing.
  const attack = attackOf(world.defs, plant, tier)
  if (!isCellOf(world, x, y) || attack === null) return cells
  const { cols, rows } = world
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
  } else if (attack.kind === 'shot') {
    const band = bandCells(world, x, y, attack.minRange, attack.maxRange)
    if (!attack.wallsBlock) return band
    const from = y * cols + x
    for (const cell of band) if (sees(world, from, cell)) cells.push(cell)
  } else if (attack.kind === 'burr') {
    // Walls never stop a burr: it is stuck on in passing, within reach of the plant itself.
    return bandCells(world, x, y, 0, attack.range)
  }
  return cells
}

/** plantCoverage for a standing plant: reads kind, cell and tier from it. Pure. */
export function coverageOf(world: World, plant: Plant): number[] {
  return plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier)
}

/**
 * The cells of a band around (x, y), row by row: those whose whole-cell distance d from it has
 * min <= d <= max. dx * dx + dy * dy is a whole number, so the test is exact; with min 0 the cell
 * (x, y) itself is in the band.
 */
function bandCells(world: World, x: number, y: number, min: number, max: number): number[] {
  const { cols, rows } = world
  const min2 = min * min
  const max2 = max * max
  const cells: number[] = []
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const d2 = (cx - x) * (cx - x) + (cy - y) * (cy - y)
      if (min2 <= d2 && d2 <= max2) cells.push(cy * cols + cx)
    }
  }
  return cells
}

/**
 * The shape of a plant of that kind and tier on (x, y) before anything blocks it: for a shot or a burr
 * the whole band, for a line the four arms at full range stopping only at the edge of the field, for
 * the other kinds the same cells as plantCoverage. The renderer hatches plantBand less plantCoverage
 * ("what walls are costing this plant"), so it never rebuilds a shape by itself. Pure.
 */
export function plantBand(world: World, plant: PlantId, x: number, y: number, tier: number): number[] {
  const attack = attackOf(world.defs, plant, tier)
  if (!isCellOf(world, x, y) || attack === null) return []
  if (attack.kind === 'shot') return bandCells(world, x, y, attack.minRange, attack.maxRange)
  if (attack.kind === 'burr') return bandCells(world, x, y, 0, attack.range)
  if (attack.kind !== 'line') return plantCoverage(world, plant, x, y, tier)
  const { cols, rows } = world
  const cells: number[] = []
  for (let h = 0; h < 4; h++) {
    // The same count as armLength, with nothing but the edge to stop it.
    for (let k = 1; k - 1 < attack.range; k++) {
      const cx = x + DIR_X[h]! * k
      const cy = y + DIR_Y[h]! * k
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) break
      cells.push(cy * cols + cx)
    }
  }
  return cells
}

/**
 * What a plant on (x, y) would cost the plants that need a clear line: for every standing line attacker
 * and every wallsBlock shot plant, in id order, that would lose cells, the cells it would lose (its
 * coverage now, less its coverage with (x, y) blocked). Empty when the cell blocks nobody. Pure.
 *
 * Blocking one more cell only ever takes cells away, and it takes exactly the covered cells whose
 * segment from the plant runs through (x, y): for a line every arm cell from (x, y) outwards (a line
 * stops before a plant), for a shot every cell that (x, y) hides (the target cell itself may hold
 * anything, so (x, y) is not lost to a shot). So the answer is read off the coverage as it stands,
 * without building a second grid.
 */
export function sightLost(world: World, x: number, y: number): { plant: number; cells: number[] }[] {
  const out: { plant: number; cells: number[] }[] = []
  if (!isCellOf(world, x, y)) return out
  const cols = world.cols
  const blocked = cellIndex(world, x, y)
  for (const plant of world.plants) {
    if (plant.cell === blocked) continue
    const attack = attackOf(world.defs, plant.kind, plant.tier)
    if (attack === null) continue
    const line = attack.kind === 'line'
    if (!line && !(attack.kind === 'shot' && attack.wallsBlock)) continue
    const cells: number[] = []
    for (const cell of coverageOf(world, plant)) {
      if ((line && cell === blocked) || passesThrough(cols, plant.cell, cell, blocked)) cells.push(cell)
    }
    if (cells.length > 0) out.push({ plant: plant.id, cells })
  }
  return out
}

/** True when `cell` is one of the cells strictly between `from` and `to` on segmentCells(from, to). */
function passesThrough(cols: number, from: number, to: number, cell: number): boolean {
  const path = segmentCells(cols, from, to)
  for (let k = 1; k < path.length - 1; k++) if (path[k] === cell) return true
  return false
}
