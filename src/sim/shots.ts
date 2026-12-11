/**
 * The 'shot' attack: aiming (step g), bursts, and shots in the air landing (step f). See THE RULES in
 * index.ts, "Shots land" and the shot row of "Plants".
 */
import { secondsToTicks } from './constants.ts'
import { hit } from './hits.ts'
import { plantCoverage } from './placement.ts'
import type { Plant, PlantAttack, PlantId, World } from './types.ts'
import { emit } from './world.ts'

type ShotAttack = Extract<PlantAttack, { kind: 'shot' }>

// --- the reach memo ----------------------------------------------------------------------------------

/** What a standing plant covers, as one flag per cell, and the grid, kind and tier it was worked out for. */
interface Reach {
  gridVersion: number
  kind: PlantId
  tier: number
  mask: Uint8Array
}

/**
 * The reach of each standing plant, remembered until its grid, kind or tier changes (index.ts, "The sight
 * memo"). Keyed by the Plant object itself: every world, and every clone of one, has plant
 * objects of its own, so two worlds can never read each other's memo, whatever their ids and grid
 * versions. Derived data, like the scratch buffers: not part of any World, never cloned or hashed, and
 * it may be thrown away at any moment without changing a single result.
 */
let reachMemo = new WeakMap<Plant, Reach>()

/** Throws the reach memo away. Nothing changes but the time the next attacks take. */
export function forgetReach(): void {
  reachMemo = new WeakMap()
}

/**
 * The cells a standing plant strikes, as a mask over the field: 1 exactly where coverageOf(world, plant)
 * holds the cell. It is built from plantCoverage itself, so the cells a preview lights and the cells
 * where the battle hits cannot drift apart. Line of sight is worked out once per grid change, not once
 * per attack.
 */
export function reachOf(world: World, plant: Plant): Uint8Array {
  const size = world.cols * world.rows
  const memo = reachMemo.get(plant)
  if (
    memo !== undefined &&
    memo.gridVersion === world.gridVersion &&
    memo.kind === plant.kind &&
    memo.tier === plant.tier &&
    memo.mask.length === size
  ) {
    return memo.mask
  }
  const mask = memo !== undefined && memo.mask.length === size ? memo.mask.fill(0) : new Uint8Array(size)
  for (const cell of plantCoverage(world, plant.kind, plant.x, plant.y, plant.tier)) mask[cell] = 1
  reachMemo.set(plant, { gridVersion: world.gridVersion, kind: plant.kind, tier: plant.tier, mask })
  return mask
}

// --- scratch -----------------------------------------------------------------------------------------

/** Per cell, for 'fullest': live insects counted there, and the smallest distance left among them. */
let cellCount = new Int32Array(0)
let cellNear = new Float64Array(0)
const touched: number[] = []

/** The insects of the burst being resolved: insect index, aimed flag and squared distance from the impact. */
let burstIndex = new Int32Array(64)
let burstFirst = new Uint8Array(64)
let burstD2 = new Float64Array(64)

function sizeScratch(world: World): void {
  const cells = world.cols * world.rows
  if (cellCount.length < cells) {
    cellCount = new Int32Array(cells)
    cellNear = new Float64Array(cells)
  }
  const insects = world.insects.length
  if (burstIndex.length < insects) {
    burstIndex = new Int32Array(insects * 2)
    burstFirst = new Uint8Array(insects * 2)
    burstD2 = new Float64Array(insects * 2)
  }
}

// --- aiming ------------------------------------------------------------------------------------------

/**
 * The live insect a 'toughest' or 'weakest' shot aims at among those standing in a covered cell, as an
 * index into world.insects, or -1. toughest: the highest maxHp; weakest: the lowest hp; then the smallest
 * distance left, then the lower id (insects are listed in id order, so the first found wins a tie).
 */
function aimAtInsect(world: World, mask: Uint8Array, toughest: boolean): number {
  const { insects, flow } = world
  let best = -1
  let bestMajor = 0
  let bestMinor = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0 || mask[insect.cell] === 0) continue
    const major = toughest ? -insect.maxHp : insect.hp
    const minor = flow[insect.to]! + 1 - insect.progress
    if (best < 0 || major < bestMajor || (major === bestMajor && minor < bestMinor)) {
      best = i
      bestMajor = major
      bestMinor = minor
    }
  }
  return best
}

/**
 * The covered cell a 'fullest' shot aims at, or -1: the most live insects whose cell it is, ties to the
 * cell holding the insect with the smallest distance left, then the lower cell index.
 */
function aimAtCell(world: World, mask: Uint8Array): number {
  const { insects, flow } = world
  touched.length = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    const cell = insect.cell
    if (insect.hp <= 0 || mask[cell] === 0) continue
    const left = flow[insect.to]! + 1 - insect.progress
    if (cellCount[cell] === 0) {
      touched.push(cell)
      cellNear[cell] = left
    } else if (left < cellNear[cell]!) {
      cellNear[cell] = left
    }
    cellCount[cell]! += 1
  }
  let best = -1
  for (let k = 0; k < touched.length; k++) {
    const cell = touched[k]!
    if (best < 0) {
      best = cell
      continue
    }
    const more = cellCount[cell]! - cellCount[best]!
    const nearer = cellNear[cell]! - cellNear[best]!
    if (more > 0 || (more === 0 && (nearer < 0 || (nearer === 0 && cell < best)))) best = cell
  }
  for (let k = 0; k < touched.length; k++) cellCount[touched[k]!] = 0
  return best
}

// --- bursts ------------------------------------------------------------------------------------------

/**
 * Leaves in burstIndex the insects a burst at (x, y) hits, in the order they are hit, and returns how
 * many: the live insects whose centre is within `splash` of the point, the aimed insect first (`aimed`, an
 * index into world.insects, or -1 when the burst has none), then nearest the point (squared centre
 * distance), then the lower id; only the first `maxTargets` when that is above 0.
 */
function gatherBurst(
  world: World,
  x: number,
  y: number,
  splash: number,
  maxTargets: number,
  aimed: number,
): number {
  const insects = world.insects
  const r2 = splash * splash
  let n = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0) continue
    const dx = insect.x - x
    const dy = insect.y - y
    const d2 = dx * dx + dy * dy
    if (i !== aimed && d2 > r2) continue
    burstIndex[n] = i
    burstFirst[n] = i === aimed ? 0 : 1
    burstD2[n] = d2
    n += 1
  }
  const hits = maxTargets > 0 && maxTargets < n ? maxTargets : n
  // Selection of the first `hits` in order: few insects stand in one burst.
  for (let t = 0; t < hits; t++) {
    let best = t
    for (let j = t + 1; j < n; j++) {
      const first = burstFirst[j]! - burstFirst[best]!
      const nearer = burstD2[j]! - burstD2[best]!
      if (
        first < 0 ||
        (first === 0 && (nearer < 0 || (nearer === 0 && burstIndex[j]! < burstIndex[best]!)))
      ) {
        best = j
      }
    }
    if (best === t) continue
    const index = burstIndex[t]!
    const flag = burstFirst[t]!
    const d2 = burstD2[t]!
    burstIndex[t] = burstIndex[best]!
    burstFirst[t] = burstFirst[best]!
    burstD2[t] = burstD2[best]!
    burstIndex[best] = index
    burstFirst[best] = flag
    burstD2[best] = d2
  }
  return hits
}

/** The ids of the first `n` insects of burstIndex. */
function burstTargets(world: World, n: number): number[] {
  const targets: number[] = []
  for (let t = 0; t < n; t++) targets.push(world.insects[burstIndex[t]!]!.id)
  return targets
}

/** Hits the first `n` insects of burstIndex in order, each by the hit formula on its own armour and hp. */
function hitBurst(world: World, n: number, plant: number, amount: number, limp: number, tray: number): void {
  for (let t = 0; t < n; t++) hit(world, world.insects[burstIndex[t]!]!, plant, amount, limp, tray)
}

/** A burst nobody was in is a shot spent for nothing. */
function countWaste(world: World, n: number): void {
  if (n === 0) world.stats.shotsWasted += 1
}

// --- step g: a shot ----------------------------------------------------------------------------------

/**
 * A ready shot plant aims and fires, if some live insect stands in a cell it covers. Returns false, and
 * changes nothing, when there is none (the plant stays ready). Events: `attack`; then for an instant
 * shot with a splash `burst`, then one `hit` per insect hit; for an instant shot without one, the `hit`
 * of the aimed insect; for a shot with a travel time nothing more (it lands in step f).
 */
export function shoot(world: World, plant: Plant, attack: ShotAttack): boolean {
  if (world.insects.length === 0) return false
  sizeScratch(world)
  const mask = reachOf(world, plant)
  let aimed = -1
  let x: number
  let y: number
  if (attack.target === 'fullest') {
    const cell = aimAtCell(world, mask)
    if (cell < 0) return false
    const cx = cell % world.cols
    x = cx + 0.5
    y = (cell - cx) / world.cols + 0.5
  } else {
    aimed = aimAtInsect(world, mask, attack.target === 'toughest')
    if (aimed < 0) return false
    x = world.insects[aimed]!.x
    y = world.insects[aimed]!.y
  }

  const travel = attack.travel !== undefined && attack.travel > 0 ? secondsToTicks(attack.travel) : 0
  const splash = attack.splash ?? 0
  const maxTargets = attack.maxTargets ?? 0
  const limp = attack.limp ?? 1
  const base = {
    type: 'attack',
    plant: plant.id,
    kind: plant.kind,
    tier: plant.tier,
    cell: plant.cell,
    arm: -1,
    reach: 0,
  } as const

  if (travel > 0) {
    // In the air: every number it will land with is copied now, so nothing that happens to the plant
    // meanwhile (an upgrade, a sale) changes it. Its impact point is fixed: it does not home.
    const id = world.stats.shotsFired
    world.stats.shotsFired += 1
    world.shots.push({
      id,
      plant: plant.id,
      kind: plant.kind,
      tier: plant.tier,
      x0: plant.x + 0.5,
      y0: plant.y + 0.5,
      x,
      y,
      launchTick: world.tick,
      landTick: world.tick + travel,
      damage: attack.damage,
      splash,
      maxTargets,
      limp,
    })
    emit(world, { ...base, targets: [], x, y, shot: id, travel })
    return true
  }

  const tray = world.level.plants.indexOf(plant.kind)
  if (splash > 0 || aimed < 0) {
    // A burst on the spot. (A cell-aimed shot always bursts: with no splash it reaches only an insect
    // standing exactly on the cell's centre. validateDefs refuses 'fullest' without a splash.)
    const n = gatherBurst(world, x, y, splash, maxTargets, aimed)
    const targets = burstTargets(world, n)
    emit(world, { ...base, targets, x, y, shot: -1, travel: 0 })
    emit(world, {
      type: 'burst',
      plant: plant.id,
      kind: plant.kind,
      shot: -1,
      x,
      y,
      radius: splash,
      targets: targets.slice(),
    })
    countWaste(world, n)
    hitBurst(world, n, plant.id, attack.damage, limp, tray)
    return true
  }

  const target = world.insects[aimed]!
  emit(world, { ...base, targets: [target.id], x, y, shot: -1, travel: 0 })
  hit(world, target, plant.id, attack.damage, limp, tray)
  return true
}

// --- step f: shots land ------------------------------------------------------------------------------

/**
 * Every shot whose landing tick has come goes off where it was aimed, in the order they were fired, as a
 * burst with the numbers it was fired with: no aimed insect, so nearest the impact point first. Who is
 * nearest is judged now. It is removed from world.shots; a burst with nobody in it is a wasted shot.
 */
export function landShots(world: World): void {
  const shots = world.shots
  if (shots.length === 0) return
  sizeScratch(world)
  let kept = 0
  for (let s = 0; s < shots.length; s++) {
    const shot = shots[s]!
    if (shot.landTick > world.tick) {
      shots[kept++] = shot
      continue
    }
    const n = gatherBurst(world, shot.x, shot.y, shot.splash, shot.maxTargets, -1)
    const targets = burstTargets(world, n)
    emit(world, {
      type: 'burst',
      plant: shot.plant,
      kind: shot.kind,
      shot: shot.id,
      x: shot.x,
      y: shot.y,
      radius: shot.splash,
      targets,
    })
    countWaste(world, n)
    // Credited to the kind that fired it, even if that plant has since been sold or changed.
    hitBurst(world, n, shot.plant, shot.damage, shot.limp, world.level.plants.indexOf(shot.kind))
  }
  shots.length = kept
}
