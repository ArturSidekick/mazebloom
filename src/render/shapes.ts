/**
 * Grid geometry the renderer needs and the camera does not: the outline of a group of cells (so a pond
 * is one shape, not squares), and paths that run a little to one side of a route. Pure maths in grid
 * coordinates; nothing here knows about the screen.
 */

/**
 * The boundary of the union of `cells` as closed loops of grid corners [x0, y0, x1, y1, ...], corners
 * only, traced with the inside on the right. Cells that touch only at a corner get separate loops, and a
 * hole gets a loop of its own running the other way round.
 */
export function regionLoops(cells: readonly number[], cols: number, rows: number): number[][] {
  const inside = new Uint8Array(cols * rows)
  for (const c of cells) if (c >= 0 && c < inside.length) inside[c] = 1
  const has = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < cols && y < rows && inside[y * cols + x] === 1

  // One flag per directed boundary edge, keyed by its start corner and its direction (N, E, S, W).
  const vcols = cols + 1
  const edge = new Uint8Array(vcols * (rows + 1) * 4)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!has(x, y)) continue
      if (!has(x, y - 1)) edge[(y * vcols + x) * 4 + 1] = 1
      if (!has(x + 1, y)) edge[(y * vcols + x + 1) * 4 + 2] = 1
      if (!has(x, y + 1)) edge[((y + 1) * vcols + x + 1) * 4 + 3] = 1
      if (!has(x - 1, y)) edge[((y + 1) * vcols + x) * 4] = 1
    }
  }

  const DX = [0, 1, 0, -1]
  const DY = [-1, 0, 1, 0]
  const loops: number[][] = []
  for (let start = 0; start < edge.length; start++) {
    if (!edge[start]) continue
    const loop: number[] = []
    const startDir = start % 4
    let v = (start - startDir) / 4
    let dir = startDir
    for (;;) {
      edge[v * 4 + dir] = 0
      const x = (v % vcols) + DX[dir]!
      const y = Math.floor(v / vcols) + DY[dir]!
      v = y * vcols + x
      // Turning right first keeps the walk hugging one cell where two meet at a corner.
      let next = -1
      for (const turn of [1, 0, 3]) {
        const d = (dir + turn) % 4
        if (edge[v * 4 + d]) {
          next = d
          break
        }
      }
      const closing = next < 0
      if ((closing ? startDir : next) !== dir) loop.push(x, y)
      if (closing) break
      dir = next
    }
    loops.push(loop)
  }
  return loops
}

/**
 * Moves every corner of a closed right-angled loop `inset` cells toward the inside (the right-hand side
 * of the direction of travel). Returns a new list of the same length.
 */
export function insetLoop(loop: readonly number[], inset: number): number[] {
  const n = loop.length / 2
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const px = loop[((i + n - 1) % n) * 2]!
    const py = loop[((i + n - 1) % n) * 2 + 1]!
    const x = loop[i * 2]!
    const y = loop[i * 2 + 1]!
    const nx = loop[((i + 1) % n) * 2]!
    const ny = loop[((i + 1) % n) * 2 + 1]!
    const ax = Math.sign(x - px)
    const ay = Math.sign(y - py)
    const bx = Math.sign(nx - x)
    const by = Math.sign(ny - y)
    // The inside of an edge heading (dx, dy) lies toward (-dy, dx).
    out.push(x + inset * (-ay - by), y + inset * (ax + bx))
  }
  return out
}

/**
 * The centres of a route's cells as a path in grid coordinates. Writes x, y pairs into `out` and
 * returns the number of points.
 */
export function routePolyline(route: readonly number[], cols: number, out: number[]): number {
  out.length = 0
  for (let i = 0; i < route.length; i++) {
    const c = route[i]!
    const x = c % cols
    out.push(x + 0.5, (c - x) / cols + 0.5)
  }
  return route.length
}

/** Length of a path of x, y pairs. */
export function polylineLength(points: readonly number[], count: number): number {
  let total = 0
  for (let i = 1; i < count; i++) {
    total += Math.abs(points[i * 2]! - points[i * 2 - 2]!) + Math.abs(points[i * 2 + 1]! - points[i * 2 - 1]!)
  }
  return total
}

/** Values written per mark by marchAlong: x, y, direction x, direction y, segment. */
export const MARK_STRIDE = 5

/**
 * Marks every `spacing` cells along a right-angled path, starting `phase` cells in (0 <= phase), between
 * `from` and `to` cells from its start. Within `round` cells of a corner a mark swings round a quarter
 * circle instead of snapping from one heading to the next (0 = square corners; at most half the shortest
 * stretch). Writes MARK_STRIDE values per mark into `out`: its position and unit direction in grid
 * space, and its segment (the index of the point its stretch starts from). Returns the number of marks.
 */
export function marchAlong(
  points: readonly number[],
  count: number,
  spacing: number,
  phase: number,
  from: number,
  to: number,
  round: number,
  out: number[],
): number {
  out.length = 0
  if (!(spacing > 0) || count < 2) return 0
  let marks = 0
  // The first mark at or after `from`.
  let next = phase + Math.max(0, Math.ceil((from - phase) / spacing - 1e-9)) * spacing
  let walked = 0
  for (let i = 1; i < count && next <= to; i++) {
    const ax = points[i * 2 - 2]!
    const ay = points[i * 2 - 1]!
    const bx = points[i * 2]!
    const by = points[i * 2 + 1]!
    const length = Math.abs(bx - ax) + Math.abs(by - ay)
    if (length <= 0) continue
    const ux = (bx - ax) / length
    const uy = (by - ay) / length
    while (next <= walked + length && next <= to) {
      const into = next - walked
      const left = length - into
      let x = ax + ux * into
      let y = ay + uy * into
      let dx = ux
      let dy = uy
      if (round > 0 && left < round && i + 1 < count) {
        // Entering the corner at this stretch's end: the first half of the quarter turn.
        const nx = Math.sign(points[i * 2 + 2]! - bx)
        const ny = Math.sign(points[i * 2 + 3]! - by)
        if (nx !== ux || ny !== uy) {
          const turn = ((round - left) / (2 * round)) * (Math.PI / 2)
          const sin = Math.sin(turn)
          const cos = Math.cos(turn)
          x = bx - round * ux + round * nx + round * (ux * sin - nx * cos)
          y = by - round * uy + round * ny + round * (uy * sin - ny * cos)
          dx = ux * cos + nx * sin
          dy = uy * cos + ny * sin
        }
      } else if (round > 0 && into < round && i > 1) {
        // Leaving the corner at this stretch's start: the second half.
        const px = Math.sign(ax - points[i * 2 - 4]!)
        const py = Math.sign(ay - points[i * 2 - 3]!)
        if (px !== ux || py !== uy) {
          const turn = ((into + round) / (2 * round)) * (Math.PI / 2)
          const sin = Math.sin(turn)
          const cos = Math.cos(turn)
          x = ax - round * px + round * ux + round * (px * sin - ux * cos)
          y = ay - round * py + round * uy + round * (py * sin - uy * cos)
          dx = px * cos + ux * sin
          dy = py * cos + uy * sin
        }
      }
      out.push(x, y, dx, dy, i - 1)
      marks++
      next += spacing
    }
    walked += length
  }
  return marks
}
