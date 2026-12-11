/**
 * The 'burr' attack: what a burr costs its host as it walks (step c), sticking burrs (step g) and the hop
 * from a host that died (step h). See THE RULES in index.ts, the burr clauses of steps c, g and h.
 */
import { damage } from './hits.ts'
import { reachOf } from './shots.ts'
import type { Insect, Plant, PlantAttack, World } from './types.ts'
import { emit } from './world.ts'

type BurrAttack = Extract<PlantAttack, { kind: 'burr' }>

// --- step c: the cost per cell ---------------------------------------------------------------------

/**
 * A burred insect that did not arrive has walked `distance` this tick: it takes burr * d, d being that
 * distance cut to what is left of the burr (armour ignored; source 'burr', credited to the kind that
 * stuck it). A burr that is used up drops here, even when that last stretch killed its host, so step g
 * may burr the insect again on this very tick and step h finds nothing to hop.
 */
export function wearBurr(world: World, insect: Insect, distance: number): void {
  const left = insect.burrLeft
  // -1: a burr whose attack has no `cells` never wears off.
  const d = left >= 0 && distance >= left ? left : distance
  const tray = insect.burrKind === null ? -1 : world.level.plants.indexOf(insect.burrKind)
  damage(world, insect, insect.burr * d, 'burr', tray)
  if (left < 0) return
  // d is either all that was left, which leaves exactly 0, or less than it, which leaves more than 0.
  insect.burrLeft = left - d
  if (insect.burrLeft > 0) return
  insect.burr = 0
  insect.burrHops = 0
  insect.burrLeft = 0
  insect.burrTotal = 0
  insect.burrKind = null
  emit(world, { type: 'burrDropped', insect: insect.id, x: insect.x, y: insect.y })
}

// --- step g: sticking burrs ------------------------------------------------------------------------

/** The insects a burr plant may stick a burr on: index into world.insects and a two-part sort key. */
let candIndex = new Int32Array(64)
let candMajor = new Float64Array(64)
let candMinor = new Float64Array(64)

/**
 * A ready burr plant sticks one burr each on the first `targets` live insects with no burr whose cell it
 * covers, in the order of its attack (toughest: the highest maxHp; weakest: the lowest hp; then the
 * smallest distance left, then the lower id). Each burr's numbers are copied onto its insect now, so a
 * later upgrade does not change it. No damage now. Returns false, and changes nothing, when there is
 * nobody to burr (the plant stays ready). Events: `attack` ((x, y) the first burred insect's centre),
 * then one `burred` each.
 */
export function stickBurrs(world: World, plant: Plant, attack: BurrAttack): boolean {
  const { insects, flow } = world
  if (insects.length === 0) return false
  if (candIndex.length < insects.length) {
    candIndex = new Int32Array(insects.length * 2)
    candMajor = new Float64Array(insects.length * 2)
    candMinor = new Float64Array(insects.length * 2)
  }
  const mask = reachOf(world, plant)
  const toughest = attack.target === 'toughest'
  let n = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0 || insect.burr !== 0 || mask[insect.cell] === 0) continue
    candIndex[n] = i
    candMajor[n] = toughest ? -insect.maxHp : insect.hp
    candMinor[n] = flow[insect.to]! + 1 - insect.progress
    n += 1
  }
  if (n === 0) return false
  const picked = Math.min(attack.targets, n)
  // Selection of the first `picked` in order; candidates are in id order, so the lower id wins a tie.
  for (let t = 0; t < picked; t++) {
    let best = t
    for (let j = t + 1; j < n; j++) {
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

  const targets: number[] = []
  for (let t = 0; t < picked; t++) targets.push(insects[candIndex[t]!]!.id)
  const first = insects[candIndex[0]!]!
  emit(world, {
    type: 'attack',
    plant: plant.id,
    kind: plant.kind,
    tier: plant.tier,
    cell: plant.cell,
    arm: -1,
    reach: 0,
    targets,
    x: first.x,
    y: first.y,
    shot: -1,
    travel: 0,
  })
  const cells = attack.cells ?? -1
  for (let t = 0; t < picked; t++) {
    const insect = insects[candIndex[t]!]!
    insect.burr = attack.perCell
    insect.burrHops = attack.hops
    insect.burrLeft = cells
    insect.burrTotal = cells
    insect.burrKind = plant.kind
    emit(world, {
      type: 'burred',
      insect: insect.id,
      plant: plant.id,
      perCell: attack.perCell,
      hops: attack.hops,
      cells,
    })
  }
  return true
}

// --- step h: the hop -------------------------------------------------------------------------------

/**
 * `host` has just been killed (not bitten: an insect that bites never comes here). If its burr has hops
 * left, the nearest live insect with no burr whose centre is within rules.burrHopRadius of the host's
 * (squared centre distance, rim included, then the lower id) takes it: the same per-cell number, kind,
 * wear left and total, one hop less. A hop never renews a burr. With nobody in reach the burr is lost.
 * Emits `burrHopped`. The dead, the host included, are never live, so they are passed over.
 */
export function hopBurr(world: World, host: Insect): void {
  if (host.burr <= 0 || host.burrHops <= 0) return
  const insects = world.insects
  const radius = world.defs.rules.burrHopRadius
  const r2 = radius * radius
  let heir: Insect | null = null
  let heirD2 = 0
  // Insects are listed in id order, so the first found wins a tie.
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0 || insect.burr !== 0) continue
    const dx = insect.x - host.x
    const dy = insect.y - host.y
    const d2 = dx * dx + dy * dy
    if (d2 > r2 || (heir !== null && d2 >= heirD2)) continue
    heir = insect
    heirD2 = d2
  }
  if (heir === null) return
  heir.burr = host.burr
  heir.burrHops = host.burrHops - 1
  heir.burrLeft = host.burrLeft
  heir.burrTotal = host.burrTotal
  heir.burrKind = host.burrKind
  emit(world, {
    type: 'burrHopped',
    from: host.id,
    to: heir.id,
    x0: host.x,
    y0: host.y,
    x1: heir.x,
    y1: heir.y,
    perCell: heir.burr,
    hops: heir.burrHops,
  })
}
