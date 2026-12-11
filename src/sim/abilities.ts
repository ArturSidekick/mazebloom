/**
 * What insects can do besides walk and bite: their abilities, and the previews the field draws of them
 * (the plants a snipper will cut, the way a walker will take). The previews must be the law, so the
 * battle and the renderer read these same functions: the battle's snip is `firstAttackerBeside`, the
 * very test snipTargets makes at each cell of a way, and its dash test reads the flow field the way
 * dashRuns reads a traced route.
 */
import { TICK_DT, secondsToTicks } from './constants.ts'
import { flowIfBlocked, neighbour, tracePath, UNREACHABLE, type Heading } from './grid.ts'
import type { Insect, InsectAbility, InsectDef, Plant, World } from './types.ts'
import { emit, plantById } from './world.ts'

/**
 * Wilts `plant` for `duration` seconds, the one way a wilt is set (a snip, a stench). Wilts never add up:
 * the longer of the old and the new remains, so a plant already wilted for longer keeps its wilt. A wall
 * is never wilted, so nothing has to say what a wilted wall is. Returns true when the wilt was raised
 * (wilt = wiltTotal = the new ticks); the caller sends the events, since a stench lists its plants first.
 */
export function raiseWilt(world: World, plant: Plant, duration: number): boolean {
  if (!isAttacker(world, plant)) return false
  const ticks = secondsToTicks(duration)
  if (ticks <= plant.wilt) return false
  plant.wilt = ticks
  plant.wiltTotal = ticks
  return true
}

/** The ability of that kind the species has, or null. A species has at most one of each kind. */
export function abilityOf<K extends InsectAbility['kind']>(
  def: InsectDef,
  kind: K,
): Extract<InsectAbility, { kind: K }> | null {
  for (const ability of def.abilities) {
    if (ability.kind === kind) return ability as Extract<InsectAbility, { kind: K }>
  }
  return null
}

/** A plant whose attack kind is not 'none': active, rooting or wilted alike. */
function isAttacker(world: World, plant: Plant): boolean {
  return world.defs.plants[plant.kind].tiers[plant.tier - 1]!.attack.kind !== 'none'
}

/** No attacker beside a cell. */
const NOBODY = -2
/** The ghost of snipTargets: a cell treated as holding an attacker that does not stand yet. */
const GHOST = -1

/**
 * The plant a snipper standing in `cell` cuts: the first of the cells N, E, S, W of it (those on the
 * field) that holds an attacker, or `ghost` when that cell comes first. Its id, GHOST for the ghost, or
 * NOBODY. A wall is passed over: it is never snipped and does not shield the attacker behind it in the
 * order.
 */
function firstAttackerBeside(world: World, cell: number, ghost: number): number {
  const { cols, rows } = world
  for (let h = 0; h < 4; h++) {
    const next = neighbour(cols, rows, cell, h as Heading)
    if (next < 0) continue
    if (next === ghost) return GHOST
    const id = world.plantAt[next]!
    if (id < 0) continue
    const plant = plantById(world, id)
    if (plant && isAttacker(world, plant)) return id
  }
  return NOBODY
}

/**
 * The plants a snipper walking `route` will cut, in order. It stands in route[0] and must still enter
 * `wait` cells before it is ready (0, the default: ready where it stands, as a snipper fresh from its
 * burrow is; for one already walking pass its Insect.snipWait); after a snip it is ready again once it
 * has entered `every` more cells; at each cell where it is ready it cuts the first attacker N, E, S, W
 * of that cell, if there is one. `at` is the index into `route` where it happens. `ghost` is a cell to
 * treat as holding an attacker (the ghost of an attacker about to be placed, or of a grow), or -1 (the
 * default); a cut of the ghost has `plant: -1`.
 *
 * The same count the battle keeps: snipWait drops by one as the snipper's cell changes (step c), and at
 * a cell where it is 0 the snipper cuts the first attacker beside it (step d). Nothing here depends on
 * time, which is why the marks can be the law: slows, mud and a dash do not move a cut. Pure.
 */
export function snipTargets(
  world: World,
  route: readonly number[],
  every: number,
  ghost = -1,
  wait = 0,
): { plant: number; cell: number; at: number }[] {
  const cuts: { plant: number; cell: number; at: number }[] = []
  let left = wait
  for (let at = 0; at < route.length; at++) {
    if (at > 0 && left > 0) left -= 1
    if (left > 0) continue
    const plant = firstAttackerBeside(world, route[at]!, ghost)
    if (plant === NOBODY) continue
    cuts.push({ plant, cell: plant === GHOST ? ghost : plantById(world, plant)!.cell, at })
    left = every
  }
  return cuts
}

/** The flow field with one more cell blocked, remembered per world for its grid version and that cell. */
const blockedFlows = new WeakMap<World, { version: number; blocked: number; flow: Uint16Array }>()

function flowWithBlocked(world: World, blocked: number): Uint16Array {
  const memo = blockedFlows.get(world)
  if (memo && memo.version === world.gridVersion && memo.blocked === blocked) return memo.flow
  const { cols, rows } = world
  // Its own buffer, never world.flow; flowIfBlocked puts the cell's walkable flag back.
  const flow = flowIfBlocked(cols, rows, world.walkable, world.appleCell, blocked, memo?.flow)
  blockedFlows.set(world, { version: world.gridVersion, blocked, flow })
  return flow
}

/**
 * The cells a live walker will be in from now on, the cell it is in (insect.cell) first, the apple
 * last: `from` (only while progress < 0.5), then tracePath(flow, cols, rows, insect.to, insect.heading),
 * which is the step rule from where it stands. With `blocked` >= 0 the same on the flow field as it
 * would be with a plant on that cell (the previewed placement). [] for a flyer, and when the blocked
 * field leaves its `to` without a way (that placement is refused: `insect` or `blocks`). Pure.
 *
 * Also [] when `blocked` is the cell it comes from or goes to: that placement is refused ('insect'),
 * and a way through a plant would be no way. The blocked field is worked out once per grid version and
 * blocked cell, not once per insect: a ghost asks this for every walker in a frame.
 */
export function walkerWay(world: World, insect: Insect, blocked = -1): number[] {
  const { cols, rows } = world
  let flow = world.flow
  if (blocked >= 0) {
    if (blocked === insect.from || blocked === insect.to) return []
    flow = flowWithBlocked(world, blocked)
  }
  if (flow[insect.to] === UNREACHABLE) return []
  const ahead = tracePath(flow, cols, rows, insect.to, insect.heading)
  if (ahead.length === 0) return []
  if (insect.progress < 0.5 && insect.from !== insect.to) ahead.unshift(insect.from)
  return ahead
}

// --- the battle's side: step d, the dash test of steps a and c, and the stench of step h ---------------

/**
 * Step d, snip: a ready snipper (snipWait 0) cuts the first attacker beside its cell. The snip is spent
 * whether or not the wilt was raised (a plant already wilted for longer keeps its wilt and no event is
 * sent); with no attacker beside it nothing happens and it stays ready.
 */
export function snip(world: World, insect: Insect, ability: Extract<InsectAbility, { kind: 'snip' }>): void {
  if (insect.snipWait > 0) return
  const id = firstAttackerBeside(world, insect.cell, -1)
  if (id < 0) return
  insect.snipWait = ability.every
  const plant = plantById(world, id)!
  if (!raiseWilt(world, plant, ability.duration)) return
  emit(world, {
    type: 'wilted',
    plant: plant.id,
    cell: plant.cell,
    ticks: plant.wilt,
    cause: 'snip',
    insect: insect.id,
  })
}

// Scratch lists of the heal pass, reused: step() never re-enters.
const healers: Insect[] = []
const mendable: Insect[] = []

/**
 * Step d, heal. The live healers act strongest first (perSecond descending, then the lower id). Each
 * mends up to its maxTargets insects among the live ones other than itself that are hurt, not yet mended
 * this tick and whose centre is within its radius of its own: the most hurt first (the most hp missing,
 * then the lower id), ranked once on the hp as this healer finds them. Each gains perSecond * TICK_DT, up
 * to its maximum; healedBy names the healer and stats.healed counts what was restored. So an insect is
 * mended by at most one healer per tick, the strongest that picks it.
 */
export function heal(world: World): void {
  const insects = world.insects
  const defs = world.defs.insects
  healers.length = 0
  for (let i = 0; i < insects.length; i++) {
    const insect = insects[i]!
    if (insect.hp <= 0) continue
    const def = defs[insect.kind]
    if (def.abilities.length > 0 && abilityOf(def, 'heal')) healers.push(insect)
  }
  if (healers.length === 0) return
  // Strongest first; the list is in id order and an insertion sort keeps equals in it.
  for (let i = 1; i < healers.length; i++) {
    const healer = healers[i]!
    const power = abilityOf(defs[healer.kind], 'heal')!.perSecond
    let j = i - 1
    while (j >= 0 && abilityOf(defs[healers[j]!.kind], 'heal')!.perSecond < power) {
      healers[j + 1] = healers[j]!
      j -= 1
    }
    healers[j + 1] = healer
  }
  for (const healer of healers) mend(world, healer, abilityOf(defs[healer.kind], 'heal')!)
  healers.length = 0
}

function mend(world: World, healer: Insect, ability: Extract<InsectAbility, { kind: 'heal' }>): void {
  const insects = world.insects
  const r2 = ability.radius * ability.radius
  mendable.length = 0
  for (let i = 0; i < insects.length; i++) {
    const other = insects[i]!
    if (other === healer || other.hp <= 0 || other.hp >= other.maxHp || other.healedBy !== -1) continue
    const dx = other.x - healer.x
    const dy = other.y - healer.y
    if (dx * dx + dy * dy <= r2) mendable.push(other)
  }
  // The first maxTargets by hp missing, then the lower id; ranked before anyone is mended.
  const picked = Math.min(ability.maxTargets, mendable.length)
  for (let t = 0; t < picked; t++) {
    let best = t
    for (let j = t + 1; j < mendable.length; j++) {
      const a = mendable[j]!
      const b = mendable[best]!
      const missing = a.maxHp - a.hp - (b.maxHp - b.hp)
      if (missing > 0 || (missing === 0 && a.id < b.id)) best = j
    }
    const chosen = mendable[best]!
    mendable[best] = mendable[t]!
    mendable[t] = chosen
  }
  for (let t = 0; t < picked; t++) {
    const other = mendable[t]!
    const before = other.hp
    other.hp = Math.min(other.maxHp, other.hp + ability.perSecond * TICK_DT)
    other.healedBy = healer.id
    world.stats.healed += other.hp - before
  }
  mendable.length = 0
}

/**
 * The dash test, at a cell centre: `here` is the cell it stands on and insect.heading the heading it has
 * just chosen there by the step rule. A dash under way ends where it turns ('dashEnded'); then, if it is
 * not dashing, it starts one when at least minCells - 1 steps of its way lie dead ahead: the cells along
 * that heading, each one step closer to the apple than the last, which is exactly where its way goes on
 * straight ('dashStarted', cells counting the one it stands on). `turned` is false at the spawn, where it
 * arrived with no heading.
 */
export function dashTest(
  world: World,
  insect: Insect,
  ability: Extract<InsectAbility, { kind: 'dash' }>,
  here: number,
  turned: boolean,
): void {
  const { cols, rows, flow } = world
  const x = (here % cols) + 0.5
  const y = Math.floor(here / cols) + 0.5
  if (insect.dashing && turned) {
    insect.dashing = false
    emit(world, { type: 'dashEnded', insect: insect.id, x, y })
  }
  if (insect.dashing) return
  const steps = flow[here]!
  let ahead = 0
  let cell = here
  for (;;) {
    cell = neighbour(cols, rows, cell, insect.heading)
    if (cell < 0 || flow[cell] !== steps - (ahead + 1)) break
    ahead += 1
  }
  if (ahead < ability.minCells - 1) return
  insect.dashing = true
  emit(world, { type: 'dashStarted', insect: insect.id, x, y, heading: insect.heading, cells: ahead + 1 })
}

/**
 * Step h, stench: a killed insect with the ability wilts every attacker (plants in id order) whose cell
 * centre is within its radius of the dead insect's centre, where its wilt is shorter. Emits 'stench'
 * listing the plants whose wilt was raised (perhaps none), then one 'wilted' each.
 */
export function stench(
  world: World,
  dead: Insect,
  ability: Extract<InsectAbility, { kind: 'stench' }>,
): void {
  const plants = world.plants
  const r2 = ability.radius * ability.radius
  const raised: number[] = []
  for (let p = 0; p < plants.length; p++) {
    const plant = plants[p]!
    const dx = plant.x + 0.5 - dead.x
    const dy = plant.y + 0.5 - dead.y
    if (dx * dx + dy * dy <= r2 && raiseWilt(world, plant, ability.duration)) raised.push(plant.id)
  }
  emit(world, {
    type: 'stench',
    insect: dead.id,
    x: dead.x,
    y: dead.y,
    radius: ability.radius,
    plants: raised,
  })
  for (const id of raised) {
    const plant = plantById(world, id)!
    emit(world, {
      type: 'wilted',
      plant: id,
      cell: plant.cell,
      ticks: plant.wilt,
      cause: 'stench',
      insect: dead.id,
    })
  }
}
