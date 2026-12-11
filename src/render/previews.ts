/**
 * What the field shows of the new insects before they act (presentation.md, the derived table): the
 * scissors on the plants a Leafcutter will cut and the rails on the straights a Rhinoceros Beetle will
 * charge. Both are promises, so neither is worked out here: the marks are exactly what the sim's own
 * snipTargets, walkerWay and dashRuns say, on the same grid the sim will play (slice-2.md, section 7,
 * item 1). This file only chooses whom to ask and on which routes:
 *
 * - due: an entrance passes the due test for an ability when a pending insect of a kind with it comes
 *   from there, or one is in the next wave while that wave can be called (in calm, and during a wave
 *   while a rush is on offer). Its burrow's route is asked, from a fresh count.
 * - walking: every live insect of such a kind, along its own way from where it is (walkerWay), with its
 *   own count (snipWait); a beetle already charging also shows the straight it is on, from its own cell
 *   along its heading up to its turn (not along the way's first step, which past the half-step may be the
 *   next leg's).
 * - with a plant ghost up whose previewed routes are known, both lists are those of the previewed grid:
 *   the due ones on ghost.check.routes, the walking ones on walkerWay(world, insect, ghostCell). For the
 *   snips the ghost's cell counts as an attacker when the aimed plant is one, so a new attacker is seen
 *   to take the mark from an old one before the tap. A grow ghost counts only when the grow can be made
 *   (growOk): one the sim would refuse leaves the grid as it is.
 *
 * Marks are shown whether or not the trail is: in a fight the shell hides the trail unless a plant is in
 * hand, and the scissors and rails must still say what the walking insects will do (rules.md, row 75).
 */
import { abilityOf, dashRuns, nextWavePreview, checkCall, snipTargets, walkerWay } from '../sim/index.ts'
import { neighbour } from '../sim/grid.ts'
import type { Heading } from '../sim/grid.ts'
import type { InsectAbility, InsectDef, InsectId, World } from '../sim/types.ts'
import type { Ghost } from './types.ts'

/** The sim's preview functions; a test may stand its own in to see exactly what is asked. */
export interface PreviewApi {
  snipTargets: typeof snipTargets
  walkerWay: typeof walkerWay
  dashRuns: typeof dashRuns
}

export const SIM_PREVIEWS: PreviewApi = { snipTargets, walkerWay, dashRuns }

/**
 * For each entrance, the kinds with an ability of `kind` it is due to send (the due test): a pending
 * insect of that kind from there, or one in the next wave's groups while that wave can be called (in
 * calm, or during a wave while a rush is on offer). Empty lists for the other entrances.
 */
export function dueKinds(world: World, kind: InsectAbility['kind']): InsectId[][] {
  const due: InsectId[][] = world.entranceCells.map(() => [])
  const add = (id: InsectId, entrance: number): void => {
    const list = due[entrance]
    if (!list || list.includes(id)) return
    const def = world.defs.insects[id] as InsectDef | undefined
    if (def && abilityOf(def, kind) !== null) list.push(id)
  }
  for (const spawn of world.pending) add(spawn.insect, spawn.entrance)
  const callable = world.phase === 'calm' || (world.phase === 'wave' && checkCall(world).rush)
  const next = callable ? nextWavePreview(world) : null
  if (next) for (const group of next.groups) if (group.count > 0) add(group.insect, group.entrance)
  return due
}

/** The routes to judge the due insects on: the previewed ones while a plant ghost that moves them is up. */
function routesFor(world: World, ghost: Ghost | null): readonly (readonly number[] | null)[] {
  if (ghost && ghost.kind === 'plant' && !ghost.grow && ghost.check.routes) return ghost.check.routes
  return world.routes
}

/** The cell a walker's way is judged with blocked: the aimed placement's, or -1. */
function blockedBy(world: World, ghost: Ghost | null): number {
  if (!ghost || ghost.kind !== 'plant' || ghost.grow || !ghost.check.routes) return -1
  return ghost.y * world.cols + ghost.x
}

/**
 * Whether a ghost changes what the marks say: a placement whose previewed routes are known (the trail is
 * previewed for it, refused or not), or a grow the sim would make. A grow it would refuse (dew, tier) leaves
 * the plant as it stands, and its ghost already wears the refusal.
 */
function movesMarks(ghost: Ghost): ghost is Extract<Ghost, { kind: 'plant' }> {
  if (ghost.kind !== 'plant') return false
  return ghost.grow ? ghost.growOk : ghost.check.routes !== null
}

export interface SnipMarks {
  /** Ids of the plants that wear the scissors. */
  plants: number[]
  /** Ids of plants that wear them on the grid as it stands but would lose them to the ghost: struck. */
  struck: number[]
  /** True when the ghost itself would be cut: the mark goes on the ghost. */
  ghost: boolean
}

/** The union of the due and the walking lists of plants cut on the grid `ghost` previews (or the live one). */
function snipped(world: World, ghost: Ghost | null, api: PreviewApi, out: Set<number>): void {
  const routes = routesFor(world, ghost)
  const blocked = blockedBy(world, ghost)
  // A ghost of an attacker (a placement, or a grow that can be made) stands in for a plant on its cell.
  let ghostCell = -1
  if (ghost && movesMarks(ghost) && !world.defs.plants[ghost.plant].wall)
    ghostCell = ghost.y * world.cols + ghost.x
  const due = dueKinds(world, 'snip')
  for (let i = 0; i < due.length; i++) {
    const route = routes[i]
    if (!route) continue
    // A fresh count from the burrow, once for each cut length it sends (one, in practice).
    const asked: number[] = []
    for (const id of due[i]!) {
      const snip = abilityOf(world.defs.insects[id], 'snip')
      if (!snip || asked.includes(snip.every)) continue
      asked.push(snip.every)
      for (const cut of api.snipTargets(world, route, snip.every, ghostCell)) out.add(cut.plant)
    }
  }
  for (const insect of world.insects) {
    if (!(insect.hp > 0)) continue
    const snip = abilityOf(world.defs.insects[insect.kind], 'snip')
    if (!snip) continue
    const way = api.walkerWay(world, insect, blocked)
    if (way.length === 0) continue
    for (const cut of api.snipTargets(world, way, snip.every, ghostCell, insect.snipWait)) out.add(cut.plant)
  }
}

/** Which plants wear the scissors, on the grid as it stands or as the ghost would leave it. */
export function snipMarks(world: World, ghost: Ghost | null, api: PreviewApi = SIM_PREVIEWS): SnipMarks {
  const now = new Set<number>()
  snipped(world, null, api, now)
  if (!ghost || !movesMarks(ghost))
    return { plants: [...now].filter((id) => id >= 0), struck: [], ghost: false }
  const then = new Set<number>()
  snipped(world, ghost, api, then)
  return {
    plants: [...then].filter((id) => id >= 0),
    struck: [...now].filter((id) => id >= 0 && !then.has(id)),
    ghost: then.has(-1),
  }
}

/** One straight a dasher will charge: its cells in walking order (two at least). */
export type Rail = number[]

/** The cells of `route` from index `from` to `to`, both included. */
function cellsOf(route: readonly number[], from: number, to: number): number[] {
  const out: number[] = []
  for (let k = Math.max(0, from); k <= to && k < route.length; k++) out.push(route[k]!)
  return out
}

/**
 * The cells of `way` from its start for as long as it keeps stepping along `heading`: the straight a
 * charge under way is on, to where it turns. Taken from the insect's heading and not from the way's
 * first step: once past the half-step the way starts at the cell it is entering, and there it may
 * already turn onto a leg the charge never runs (the dash ends on that cell).
 */
export function straightAhead(
  way: readonly number[],
  cols: number,
  rows: number,
  heading: Heading,
): number[] {
  if (way.length === 0) return []
  let end = 0
  while (end + 1 < way.length && neighbour(cols, rows, way[end]!, heading) === way[end + 1]) end++
  return way.slice(0, end + 1)
}

/** The straights to rail, on the grid as it stands or as the ghost would leave it. */
export function dashRails(world: World, ghost: Ghost | null, api: PreviewApi = SIM_PREVIEWS): Rail[] {
  const rails: Rail[] = []
  const seen = new Set<string>()
  const add = (cells: number[]): void => {
    if (cells.length < 2) return
    const key = cells.join(',')
    if (seen.has(key)) return
    seen.add(key)
    rails.push(cells)
  }
  const routes = routesFor(world, ghost)
  const blocked = blockedBy(world, ghost)
  const due = dueKinds(world, 'dash')
  for (let i = 0; i < due.length; i++) {
    const route = routes[i]
    if (!route) continue
    const asked: number[] = []
    for (const id of due[i]!) {
      const dash = abilityOf(world.defs.insects[id], 'dash')
      if (!dash || asked.includes(dash.minCells)) continue
      asked.push(dash.minCells)
      for (const run of api.dashRuns(route, world.cols, dash.minCells)) add(cellsOf(route, run.from, run.to))
    }
  }
  for (const insect of world.insects) {
    if (!(insect.hp > 0)) continue
    const dash = abilityOf(world.defs.insects[insect.kind], 'dash')
    if (!dash) continue
    const way = api.walkerWay(world, insect, blocked)
    if (way.length === 0) continue
    // A charge under way runs to its turn, whatever its length.
    const going = insect.dashing ? straightAhead(way, world.cols, world.rows, insect.heading) : []
    add(going)
    const next = way.indexOf(insect.to, 1)
    const ahead = next >= 0 ? way.slice(next) : way
    for (const run of api.dashRuns(ahead, world.cols, dash.minCells)) {
      const cells = cellsOf(ahead, run.from, run.to)
      // The rest of the charge under way, seen again from its next cell: the same rail, not a second.
      if (going.length > 1 && going.at(-1) === cells.at(-1) && going.includes(cells[0]!)) continue
      add(cells)
    }
  }
  return rails
}

/**
 * Both previews, worked out again only when something they rest on moved: the grid, the phase, the wave,
 * the spawns still due, the plants that attack or are wilted, the ghost (and whether its grow can be
 * made), or a snipper's or dasher's cell, half-step, count or charge. A frame between two
 * such changes (and a paused game) asks the sim nothing. A world whose species neither snip nor dash
 * pays a pointer compare.
 */
export interface Previews {
  get(world: World, ghost: Ghost | null): { snips: SnipMarks; rails: Rail[] }
  reset(): void
}

const NONE: { snips: SnipMarks; rails: Rail[] } = Object.freeze({
  snips: Object.freeze({ plants: [], struck: [], ghost: false }) as SnipMarks,
  rails: [],
}) as { snips: SnipMarks; rails: Rail[] }

export function createPreviews(api: PreviewApi = SIM_PREVIEWS): Previews {
  let key = ''
  let keyWorld: World | null = null
  let last = NONE
  let defs: World['defs'] | null = null
  /** Kinds of these defs that snip or dash. */
  let movers: InsectId[] = []
  return {
    get(world, ghost) {
      if (world.defs !== defs) {
        defs = world.defs
        movers = (Object.keys(world.defs.insects) as InsectId[]).filter((id) => {
          const d = world.defs.insects[id]
          return abilityOf(d, 'snip') !== null || abilityOf(d, 'dash') !== null
        })
        keyWorld = null
      }
      if (movers.length === 0) return NONE
      let k = `${world.gridVersion}|${world.phase}|${world.wave}|${world.spawningDone ? 1 : 0}|${world.pending.length}|`
      // A grow or its Undo changes a plant's kind without the grid; a wilted plant may be passed over.
      let attackers = 0
      let wilted = 0
      for (let i = 0; i < world.plants.length; i++) {
        const plant = world.plants[i]!
        if (!world.defs.plants[plant.kind].wall) attackers++
        if (plant.wilt > 0) wilted++
      }
      k += `${attackers}:${wilted}|`
      if (ghost && ghost.kind === 'plant') {
        k += `${ghost.plant}:${ghost.x}:${ghost.y}:${ghost.grow ? 1 : 0}:${ghost.growOk ? 1 : 0}:${ghost.check.routes ? 1 : 0}|`
      }
      for (let i = 0; i < world.insects.length; i++) {
        const insect = world.insects[i]!
        if (!(insect.hp > 0) || !movers.includes(insect.kind)) continue
        // Past the half-step its way starts at `to` (walkerWay drops `from`), so the marks move then too.
        const half = insect.progress >= 0.5 && insect.from !== insect.to ? 1 : 0
        k += `${insect.id}:${insect.to}:${half}:${insect.snipWait}:${insect.dashing ? 1 : 0},`
      }
      if (keyWorld === world && k === key) return last
      keyWorld = world
      key = k
      last = { snips: snipMarks(world, ghost, api), rails: dashRails(world, ghost, api) }
      return last
    },
    reset() {
      keyWorld = null
      key = ''
      last = NONE
    },
  }
}
