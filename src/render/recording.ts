/**
 * A stand-in for a 2D canvas context, for tests: Node has no canvas. It accepts every method and every
 * property, remembers what was called, and notes what a real context would choke on or what our own
 * rules forbid (a colour that is not in the palette, an unbalanced save/restore).
 */
import { INSECT_ACCENT, PALETTE } from './palette.ts'

export interface Call {
  name: string
  args: unknown[]
}

export interface Recording {
  ctx: CanvasRenderingContext2D
  calls: Call[]
  /** save() calls not yet matched by restore(). */
  depth: number
  /** Every value assigned to fillStyle or strokeStyle. */
  colours: Set<string>
  problems: string[]
  /** How many times `name` was called. */
  count(name: string): number
  clear(): void
}

const ALLOWED = new Set<string>([...Object.values(PALETTE), ...Object.values(INSECT_ACCENT)])

export function recorder(): Recording {
  const state: Record<string, unknown> = { globalAlpha: 1, lineWidth: 1, lineDashOffset: 0 }
  const rec: Recording = {
    ctx: undefined as unknown as CanvasRenderingContext2D,
    calls: [],
    depth: 0,
    colours: new Set(),
    problems: [],
    count: (name) => rec.calls.reduce((n, c) => n + (c.name === name ? 1 : 0), 0),
    clear() {
      rec.calls.length = 0
    },
  }
  const method =
    (name: string) =>
    (...args: unknown[]): unknown => {
      rec.calls.push({ name, args })
      for (const arg of args) {
        if (typeof arg === 'number' && !Number.isFinite(arg)) rec.problems.push(`${name}(${args.join(', ')})`)
      }
      // A real canvas throws on a negative radius.
      if (name === 'arc' && (args[2] as number) < 0) rec.problems.push(`arc radius ${String(args[2])}`)
      if (name === 'arcTo' && (args[4] as number) < 0) rec.problems.push(`arcTo radius ${String(args[4])}`)
      if (name === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) {
        rec.problems.push(`ellipse radii ${String(args[2])}, ${String(args[3])}`)
      }
      if (name === 'save') rec.depth++
      if (name === 'restore') {
        rec.depth--
        if (rec.depth < 0) rec.problems.push('restore without save')
      }
      if (name === 'measureText') return { width: String(args[0]).length * 7 }
      return undefined
    }
  const methods = new Map<string, ReturnType<typeof method>>()
  rec.ctx = new Proxy(
    {},
    {
      get(_target, prop) {
        const name = String(prop)
        if (name in state) return state[name]
        let fn = methods.get(name)
        if (!fn) {
          fn = method(name)
          methods.set(name, fn)
        }
        return fn
      },
      set(_target, prop, value) {
        const name = String(prop)
        state[name] = value
        if (name === 'fillStyle' || name === 'strokeStyle') {
          // Logged like a call ("set fillStyle"), so a test can tell which colour a fill was made in.
          rec.calls.push({ name: `set ${name}`, args: [value] })
          rec.colours.add(String(value))
          if (!ALLOWED.has(String(value)))
            rec.problems.push(`${name} = ${String(value)} is not in the palette`)
        }
        if (name === 'globalAlpha' || name === 'lineWidth' || name === 'lineDashOffset') {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            rec.problems.push(`${name} = ${String(value)}`)
          } else if (name === 'globalAlpha' && (value < 0 || value > 1)) {
            rec.problems.push(`globalAlpha = ${value} is outside 0..1`)
          } else if (name === 'lineWidth' && value <= 0) {
            rec.problems.push(`lineWidth = ${value}`)
          }
        }
        return true
      },
    },
  ) as CanvasRenderingContext2D
  return rec
}

export interface FakeCanvas {
  canvas: HTMLCanvasElement
  /** What was drawn on the canvas itself. */
  rec: Recording
  /** Recordings of the offscreen canvases created through its document, in order of creation. */
  offscreen: Recording[]
}

/** A canvas good enough for createRenderer: a size, a context, and a document that makes more of them. */
export function fakeCanvas(): FakeCanvas {
  const rec = recorder()
  const offscreen: Recording[] = []
  const make = (r: Recording): HTMLCanvasElement =>
    ({
      width: 300,
      height: 150,
      getContext: () => r.ctx,
      ownerDocument: {
        createElement: () => {
          const child = recorder()
          offscreen.push(child)
          return make(child)
        },
      },
    }) as unknown as HTMLCanvasElement
  return { canvas: make(rec), rec, offscreen }
}
