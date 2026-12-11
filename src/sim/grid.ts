/**
 * Grid maths and the maze rule.
 *
 * Cells are addressed by index = y * cols + x. Insects walk 4-connected. A "flow field" stores, for every
 * cell, the number of steps to the target (the apple); an insect simply steps to a neighbour whose
 * distance is one less. Recomputing the field after every grid change keeps routing trivial and exact.
 *
 * Everything here is pure and allocation-light so the UI can call it every frame for previews.
 */

/** Distance value of a cell that cannot reach the target. */
export const UNREACHABLE = 0xffff

/**
 * Headings, in the fixed tie-break order used everywhere: 0 north (y - 1), 1 east (x + 1),
 * 2 south (y + 1), 3 west (x - 1).
 */
export type Heading = 0 | 1 | 2 | 3
export const DIR_X = [0, 1, 0, -1] as const
export const DIR_Y = [-1, 0, 1, 0] as const
const DX = DIR_X
const DY = DIR_Y

/** The cell one step from `index` in direction `heading`, or -1 when that leaves the grid. */
export function neighbour(cols: number, rows: number, index: number, heading: Heading): number {
  const x = (index % cols) + DX[heading]
  const y = Math.floor(index / cols) + DY[heading]
  if (x < 0 || y < 0 || x >= cols || y >= rows) return -1
  return y * cols + x
}

export function cellIndex(cols: number, x: number, y: number): number {
  return y * cols + x
}

export function cellX(cols: number, index: number): number {
  return index % cols
}

export function cellY(cols: number, index: number): number {
  return Math.floor(index / cols)
}

export function inBounds(cols: number, rows: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < cols && y < rows
}

/** Calls `fn` with the index of each in-bounds 4-neighbour of `index`. */
export function forEachNeighbour(cols: number, rows: number, index: number, fn: (n: number) => void): void {
  const x = index % cols
  const y = (index - x) / cols
  for (let k = 0; k < 4; k++) {
    const nx = x + DX[k]!
    const ny = y + DY[k]!
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
    fn(ny * cols + nx)
  }
}

/** Breadth-first queue reused across calls: previews and bots recompute the field constantly. */
let flowQueue = new Int32Array(0)

/**
 * Breadth-first distances from `target` over walkable cells.
 * @param walkable 1 where an insect may walk, 0 where it may not (rocks, plants, ...).
 * @param out optional buffer to reuse; must have cols * rows entries.
 */
export function computeFlow(
  cols: number,
  rows: number,
  walkable: Uint8Array,
  target: number,
  out: Uint16Array = new Uint16Array(cols * rows),
): Uint16Array {
  out.fill(UNREACHABLE)
  if (!walkable[target]) return out
  if (flowQueue.length < cols * rows) flowQueue = new Int32Array(cols * rows)
  const queue = flowQueue
  let head = 0
  let tail = 0
  out[target] = 0
  queue[tail++] = target
  while (head < tail) {
    const c = queue[head++]!
    const cx = c % cols
    const cy = (c - cx) / cols
    const d = out[c]! + 1
    for (let k = 0; k < 4; k++) {
      const nx = cx + DX[k]!
      const ny = cy + DY[k]!
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      const n = ny * cols + nx
      if (!walkable[n] || out[n] !== UNREACHABLE) continue
      out[n] = d
      queue[tail++] = n
    }
  }
  return out
}

/**
 * The step rule, shared by insects and by the route preview so the preview never lies:
 * step to a neighbour that is exactly one closer to the target, keeping the current heading when that
 * is possible, otherwise the first of north, east, south, west.
 * Returns the heading to take, or -1 when `from` is the target or cannot reach it.
 */
export function nextHeading(
  flow: Uint16Array,
  cols: number,
  rows: number,
  from: number,
  heading: Heading,
): Heading | -1 {
  const d = flow[from]!
  if (d === UNREACHABLE || d === 0) return -1
  const ahead = neighbour(cols, rows, from, heading)
  if (ahead >= 0 && flow[ahead] === d - 1) return heading
  for (let k = 0; k < 4; k++) {
    const n = neighbour(cols, rows, from, k as Heading)
    if (n >= 0 && flow[n] === d - 1) return k as Heading
  }
  return -1
}

/**
 * Cells from `from` to the target (both included) along the exact route an insect starting at `from`
 * with `heading` will walk; empty if unreachable.
 */
export function tracePath(
  flow: Uint16Array,
  cols: number,
  rows: number,
  from: number,
  heading: Heading,
): number[] {
  if (flow[from] === UNREACHABLE) return []
  const path = [from]
  let cur = from
  let h = heading
  while (flow[cur] !== 0) {
    const next = nextHeading(flow, cols, rows, cur, h)
    if (next < 0) return []
    h = next as Heading
    cur = neighbour(cols, rows, cur, h)
    path.push(cur)
  }
  return path
}

/**
 * The cells the straight segment from the centre of cell `a` to the centre of cell `b` passes through,
 * `a` first, `b` last. Whole numbers only, so it is exact and the same from either end (reversed).
 * Where the segment passes exactly through a corner it steps diagonally: the two cells that only touch
 * that corner are not listed, which is how a shot squeezes between two plants touching diagonally.
 */
export function segmentCells(cols: number, a: number, b: number): number[] {
  const ax = a % cols
  const ay = (a - ax) / cols
  const bx = b % cols
  const by = (b - bx) / cols
  const dx = bx - ax
  const dy = by - ay
  const nx = dx < 0 ? -dx : dx
  const ny = dy < 0 ? -dy : dy
  const sx = dx < 0 ? -1 : dx > 0 ? 1 : 0
  const sy = dy < 0 ? -1 : dy > 0 ? 1 : 0
  let x = ax
  let y = ay
  let i = 0
  let j = 0
  const out = [a]
  while (i < nx || j < ny) {
    // Which border the segment crosses next: the vertical one at i + 1/2 steps (u) or the horizontal
    // one at j + 1/2 steps (v), compared without a division. Equal means a corner.
    let stepX: boolean
    let stepY: boolean
    if (j >= ny) {
      stepX = true
      stepY = false
    } else if (i >= nx) {
      stepX = false
      stepY = true
    } else {
      const u = (2 * i + 1) * ny
      const v = (2 * j + 1) * nx
      stepX = u <= v
      stepY = u >= v
    }
    if (stepX) {
      x += sx
      i += 1
    }
    if (stepY) {
      y += sy
      j += 1
    }
    out.push(y * cols + x)
  }
  return out
}

/**
 * Line of sight from cell `a` to cell `b`: true when every cell of segmentCells(cols, a, b) other than
 * `a` and `b` themselves has the `open` flag in `terrain` and holds no plant (`plantAt` < 0). `b` may
 * hold anything, and a cell always sees itself. The same walk as segmentCells, without building the list:
 * a sighted plant asks this for up to 124 cells at a time.
 */
export function lineOfSight(
  cols: number,
  terrain: Uint8Array,
  plantAt: Int32Array,
  open: number,
  a: number,
  b: number,
): boolean {
  const ax = a % cols
  const ay = (a - ax) / cols
  const bx = b % cols
  const by = (b - bx) / cols
  const dx = bx - ax
  const dy = by - ay
  const nx = dx < 0 ? -dx : dx
  const ny = dy < 0 ? -dy : dy
  const sx = dx < 0 ? -1 : dx > 0 ? 1 : 0
  const sy = dy < 0 ? -1 : dy > 0 ? 1 : 0
  let x = ax
  let y = ay
  let i = 0
  let j = 0
  while (i < nx || j < ny) {
    let stepX: boolean
    let stepY: boolean
    if (j >= ny) {
      stepX = true
      stepY = false
    } else if (i >= nx) {
      stepX = false
      stepY = true
    } else {
      const u = (2 * i + 1) * ny
      const v = (2 * j + 1) * nx
      stepX = u <= v
      stepY = u >= v
    }
    if (stepX) {
      x += sx
      i += 1
    }
    if (stepY) {
      y += sy
      j += 1
    }
    // The last cell is the target, which may hold anything.
    if (i >= nx && j >= ny) return true
    const cell = y * cols + x
    if (!(terrain[cell]! & open) || plantAt[cell]! >= 0) return false
  }
  return true
}

/** True when every cell in `cells` can reach the target of `flow`. */
export function allReachable(flow: Uint16Array, cells: Iterable<number>): boolean {
  for (const c of cells) {
    if (flow[c] === UNREACHABLE) return false
  }
  return true
}

/**
 * The flow field as it would be if `cell` were blocked. `walkable` is left unchanged.
 * This is the heart of the maze rule: a placement is legal only if every entrance and every
 * walking insect can still reach the apple in the returned field.
 */
export function flowIfBlocked(
  cols: number,
  rows: number,
  walkable: Uint8Array,
  target: number,
  cell: number,
  out?: Uint16Array,
): Uint16Array {
  const before = walkable[cell]!
  walkable[cell] = 0
  const flow = computeFlow(cols, rows, walkable, target, out)
  walkable[cell] = before
  return flow
}

/**
 * The straights of `route` a dasher walking it dashes: index ranges into `route`, first and last cell of
 * each maximal run of cells in one row or column that is at least `minCells` cells long.
 *
 * Two runs share their corner cell: it is the last cell of one straight and the first of the next, as
 * the dash test at that centre ends one dash and may start the next. A straight may end on the apple.
 * Two cells of `route` that are not neighbours (no route the sim traces has them) end a straight. Pure.
 */
export function dashRuns(
  route: readonly number[],
  cols: number,
  minCells: number,
): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = []
  if (route.length < 2) return runs
  let start = 0
  let along = stepHeading(cols, route[0]!, route[1]!)
  for (let i = 1; i < route.length; i++) {
    const next = i + 1 < route.length ? stepHeading(cols, route[i]!, route[i + 1]!) : -1
    if (next === along && next >= 0) continue
    if (along >= 0 && i - start + 1 >= minCells) runs.push({ from: start, to: i })
    start = i
    along = next
  }
  return runs
}

/** The heading of one step from cell `a` to its neighbour `b`, or -1 when they are no neighbours. */
function stepHeading(cols: number, a: number, b: number): Heading | -1 {
  const d = b - a
  if (d === -cols) return 0
  if (d === cols) return 2
  // A step east or west stays in its row.
  if (d === 1) return b % cols === 0 ? -1 : 1
  if (d === -1) return a % cols === 0 ? -1 : 3
  return -1
}
