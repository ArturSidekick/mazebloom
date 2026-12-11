import { describe, expect, it } from 'vitest'
import {
  UNREACHABLE,
  allReachable,
  cellIndex,
  cellX,
  cellY,
  computeFlow,
  flowIfBlocked,
  forEachNeighbour,
  neighbour,
  nextHeading,
  segmentCells,
  tracePath,
  type Heading,
} from './grid.ts'
import { createRng, nextInt } from './rng.ts'

/** Builds a walkable mask from rows of text: '#' blocks, anything else is open. */
function mask(rowsText: string[]): { cols: number; rows: number; walkable: Uint8Array } {
  const rows = rowsText.length
  const cols = rowsText[0]!.length
  const walkable = new Uint8Array(cols * rows)
  rowsText.forEach((line, y) => {
    for (let x = 0; x < cols; x++) walkable[y * cols + x] = line[x] === '#' ? 0 : 1
  })
  return { cols, rows, walkable }
}

/** Slow reference: relax distances until nothing changes. */
function referenceFlow(cols: number, rows: number, walkable: Uint8Array, target: number): number[] {
  const dist = Array.from({ length: cols * rows }, () => Infinity)
  if (!walkable[target]) return dist
  dist[target] = 0
  let changed = true
  while (changed) {
    changed = false
    for (let c = 0; c < cols * rows; c++) {
      if (!walkable[c]) continue
      forEachNeighbour(cols, rows, c, (n) => {
        if (walkable[n] && dist[n]! + 1 < dist[c]!) {
          dist[c] = dist[n]! + 1
          changed = true
        }
      })
    }
  }
  return dist
}

describe('cell addressing', () => {
  it('round-trips x and y', () => {
    const cols = 7
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < cols; x++) {
        const i = cellIndex(cols, x, y)
        expect(cellX(cols, i)).toBe(x)
        expect(cellY(cols, i)).toBe(y)
      }
    }
  })

  it('visits only in-bounds neighbours', () => {
    const seen: number[] = []
    forEachNeighbour(3, 3, 0, (n) => seen.push(n))
    expect(seen.sort()).toEqual([1, 3])
    const centre: number[] = []
    forEachNeighbour(3, 3, 4, (n) => centre.push(n))
    expect(centre.sort()).toEqual([1, 3, 5, 7])
  })
})

describe('computeFlow', () => {
  it('measures steps around a wall', () => {
    const { cols, rows, walkable } = mask(['.....', '.###.', '.....'])
    const target = cellIndex(cols, 2, 2)
    const flow = computeFlow(cols, rows, walkable, target)
    expect(flow[target]).toBe(0)
    // Directly above the wall: must walk around either end (2 across + 2 down + 2 back).
    expect(flow[cellIndex(cols, 2, 0)]).toBe(6)
    expect(flow[cellIndex(cols, 2, 1)]).toBe(UNREACHABLE)
  })

  it('marks sealed regions unreachable', () => {
    const { cols, rows, walkable } = mask(['..#..', '..#..', '..#..'])
    const flow = computeFlow(cols, rows, walkable, cellIndex(cols, 4, 1))
    expect(flow[cellIndex(cols, 0, 0)]).toBe(UNREACHABLE)
    expect(flow[cellIndex(cols, 3, 0)]).toBe(2)
  })

  it('returns all-unreachable when the target itself is blocked', () => {
    const { cols, rows, walkable } = mask(['.#.'])
    const flow = computeFlow(cols, rows, walkable, 1)
    expect(Array.from(flow)).toEqual([UNREACHABLE, UNREACHABLE, UNREACHABLE])
  })

  it('matches a slow reference on random grids', () => {
    const rng = createRng(2026)
    for (let trial = 0; trial < 200; trial++) {
      const cols = 3 + nextInt(rng, 12)
      const rows = 3 + nextInt(rng, 10)
      const walkable = new Uint8Array(cols * rows)
      for (let i = 0; i < walkable.length; i++) walkable[i] = nextInt(rng, 100) < 70 ? 1 : 0
      const target = nextInt(rng, cols * rows)
      walkable[target] = 1
      const flow = computeFlow(cols, rows, walkable, target)
      const ref = referenceFlow(cols, rows, walkable, target)
      for (let i = 0; i < flow.length; i++) {
        expect(flow[i]).toBe(ref[i] === Infinity ? UNREACHABLE : ref[i])
      }
    }
  })

  it('reuses a provided buffer', () => {
    const { cols, rows, walkable } = mask(['...', '...'])
    const buf = new Uint16Array(cols * rows)
    expect(computeFlow(cols, rows, walkable, 0, buf)).toBe(buf)
  })
})

describe('nextHeading and tracePath', () => {
  it('finds neighbours and refuses to leave the grid', () => {
    expect(neighbour(3, 3, 4, 0)).toBe(1)
    expect(neighbour(3, 3, 4, 1)).toBe(5)
    expect(neighbour(3, 3, 4, 2)).toBe(7)
    expect(neighbour(3, 3, 4, 3)).toBe(3)
    expect(neighbour(3, 3, 0, 0)).toBe(-1)
    expect(neighbour(3, 3, 0, 3)).toBe(-1)
    expect(neighbour(3, 3, 8, 1)).toBe(-1)
    expect(neighbour(3, 3, 8, 2)).toBe(-1)
  })

  it('always steps exactly one closer, for any heading', () => {
    const rng = createRng(7)
    for (let trial = 0; trial < 100; trial++) {
      const cols = 4 + nextInt(rng, 10)
      const rows = 4 + nextInt(rng, 8)
      const walkable = new Uint8Array(cols * rows)
      for (let i = 0; i < walkable.length; i++) walkable[i] = nextInt(rng, 100) < 75 ? 1 : 0
      const target = nextInt(rng, cols * rows)
      walkable[target] = 1
      const flow = computeFlow(cols, rows, walkable, target)
      for (let c = 0; c < flow.length; c++) {
        for (let h = 0; h < 4; h++) {
          const next = nextHeading(flow, cols, rows, c, h as Heading)
          if (flow[c] === UNREACHABLE || flow[c] === 0) {
            expect(next).toBe(-1)
          } else {
            expect(next).toBeGreaterThanOrEqual(0)
            const n = neighbour(cols, rows, c, next as Heading)
            expect(flow[n]).toBe(flow[c]! - 1)
            expect(walkable[n]).toBe(1)
          }
        }
      }
    }
  })

  it('keeps its heading when going straight is as short as turning', () => {
    const { cols, rows, walkable } = mask(['...', '...', '...'])
    const flow = computeFlow(cols, rows, walkable, cellIndex(cols, 2, 2))
    const from = cellIndex(cols, 0, 0)
    expect(nextHeading(flow, cols, rows, from, 1)).toBe(1) // heading east: keep going east
    expect(nextHeading(flow, cols, rows, from, 2)).toBe(2) // heading south: keep going south
    // Heading north is impossible here, so the fixed order N, E, S, W picks east.
    expect(nextHeading(flow, cols, rows, from, 0)).toBe(1)
    expect(nextHeading(flow, cols, rows, from, 3)).toBe(1)
  })

  it('traces a route whose length equals the distance', () => {
    const { cols, rows, walkable } = mask(['.....', '.###.', '.....', '.#.#.', '.....'])
    const target = cellIndex(cols, 2, 4)
    const flow = computeFlow(cols, rows, walkable, target)
    const from = cellIndex(cols, 2, 0)
    const path = tracePath(flow, cols, rows, from, 2)
    expect(path[0]).toBe(from)
    expect(path[path.length - 1]).toBe(target)
    expect(path.length).toBe(flow[from]! + 1)
    for (const c of path) expect(walkable[c]).toBe(1)
  })

  it('traces the same route every time', () => {
    const { cols, rows, walkable } = mask(['......', '......', '......', '......'])
    const flow = computeFlow(cols, rows, walkable, cellIndex(cols, 5, 3))
    const a = tracePath(flow, cols, rows, 0, 1)
    const b = tracePath(flow, cols, rows, 0, 1)
    expect(a).toEqual(b)
    // Heading east from the corner: run the whole top row first, then turn south once.
    expect(a).toEqual([0, 1, 2, 3, 4, 5, 11, 17, 23])
  })

  it('returns an empty route from a sealed cell', () => {
    const { cols, rows, walkable } = mask(['.#.'])
    const flow = computeFlow(cols, rows, walkable, 2)
    expect(tracePath(flow, cols, rows, 0, 1)).toEqual([])
  })
})

describe('the maze rule', () => {
  it('flowIfBlocked leaves the mask untouched', () => {
    const { cols, rows, walkable } = mask(['...', '...', '...'])
    const copy = Uint8Array.from(walkable)
    flowIfBlocked(cols, rows, walkable, 8, 4)
    expect(walkable).toEqual(copy)
  })

  it('detects a placement that seals the only gap', () => {
    const { cols, rows, walkable } = mask(['..#..', '.....', '..#..'])
    const target = cellIndex(cols, 4, 1)
    const entrance = cellIndex(cols, 0, 1)
    const gap = cellIndex(cols, 2, 1)
    expect(allReachable(flowIfBlocked(cols, rows, walkable, target, gap), [entrance])).toBe(false)
    expect(allReachable(flowIfBlocked(cols, rows, walkable, target, cellIndex(cols, 1, 0)), [entrance])).toBe(
      true,
    )
  })

  it('no sequence of legal placements can cut an entrance off from the apple', () => {
    const rng = createRng(4242)
    for (let trial = 0; trial < 150; trial++) {
      const cols = 5 + nextInt(rng, 11)
      const rows = 5 + nextInt(rng, 8)
      const walkable = new Uint8Array(cols * rows).fill(1)
      const target = cellIndex(cols, cols - 1, nextInt(rng, rows))
      const entrances = [cellIndex(cols, 0, nextInt(rng, rows)), cellIndex(cols, nextInt(rng, cols - 1), 0)]
      // "Walkers" stand on random open cells and must never be trapped either.
      const walkers = [nextInt(rng, cols * rows), nextInt(rng, cols * rows)].filter((c) => c !== target)
      const mustReach = [...entrances, ...walkers]
      let placed = 0
      for (let attempt = 0; attempt < cols * rows * 3; attempt++) {
        const cell = nextInt(rng, cols * rows)
        if (!walkable[cell] || cell === target || mustReach.includes(cell)) continue
        const flow = flowIfBlocked(cols, rows, walkable, target, cell)
        if (!allReachable(flow, mustReach)) continue // the maze rule rejects it
        walkable[cell] = 0
        placed++
        const now = computeFlow(cols, rows, walkable, target)
        expect(allReachable(now, mustReach)).toBe(true)
      }
      // The rule still lets the player build a real maze, not just a few plants.
      expect(placed).toBeGreaterThan((cols * rows) / 4)
    }
  })
})

describe('Segment cells', () => {
  const COLS = 10
  const at = (x: number, y: number) => cellIndex(COLS, x, y)
  const xy = (cells: number[]) => cells.map((c) => [cellX(COLS, c), cellY(COLS, c)])

  it('runs a straight from the first cell to the last, both included', () => {
    expect(xy(segmentCells(COLS, at(1, 2), at(5, 2)))).toEqual([
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 2],
      [5, 2],
    ])
    expect(xy(segmentCells(COLS, at(3, 4), at(3, 1)))).toEqual([
      [3, 4],
      [3, 3],
      [3, 2],
      [3, 1],
    ])
    expect(segmentCells(COLS, at(6, 6), at(6, 6))).toEqual([at(6, 6)])
  })

  it('steps diagonally through a corner: the two cells that only touch it are not listed', () => {
    expect(xy(segmentCells(COLS, at(0, 0), at(3, 3)))).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ])
    // Slope 1/3 from (0.5, 0.5) to (3.5, 1.5) crosses the corner (2, 1) exactly: (2, 0) and (1, 1) only touch it.
    expect(xy(segmentCells(COLS, at(0, 0), at(3, 1)))).toEqual([
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
    ])
  })

  it('follows a shallow slope cell by cell', () => {
    // From (0.5, 0.5) to (4.5, 1.5): it crosses into row 1 at x = 2.5, the middle of column 2.
    expect(xy(segmentCells(COLS, at(0, 0), at(4, 1)))).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
      [3, 1],
      [4, 1],
    ])
    expect(xy(segmentCells(COLS, at(0, 0), at(4, 2)))).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [3, 1],
      [3, 2],
      [4, 2],
    ])
  })

  it('is the same from either end, and moves one cell at a time', () => {
    const rng = createRng(77)
    for (let trial = 0; trial < 500; trial++) {
      const a = nextInt(rng, COLS * 8)
      const b = nextInt(rng, COLS * 8)
      const forth = segmentCells(COLS, a, b)
      expect(segmentCells(COLS, b, a)).toEqual(forth.slice().reverse())
      expect(forth[0]).toBe(a)
      expect(forth[forth.length - 1]).toBe(b)
      for (let k = 1; k < forth.length; k++) {
        const sx = Math.abs(cellX(COLS, forth[k]!) - cellX(COLS, forth[k - 1]!))
        const sy = Math.abs(cellY(COLS, forth[k]!) - cellY(COLS, forth[k - 1]!))
        expect(sx <= 1 && sy <= 1 && sx + sy >= 1).toBe(true)
      }
    }
  })
})
