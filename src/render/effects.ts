/**
 * Short-lived feedback driven by sim events: dust rings, sparks, floating numbers, confetti, flying dew,
 * the leaf bits of a grow or an upgrade, the pips an Undo drops, the screen shake and the hit-stop. And
 * what the plants of the full game throw: a dart or a sting streaking to its bug, a pod's burst with a
 * seed to every bug it hit (and a dull puff when it hit none), a burr arcing onto a bug or hopping on
 * from a dead one, the husk it drops when it wears off and the specks it sheds cell by cell.
 * Particles live in one fixed pool that is filled once, so nothing is allocated while the game runs and
 * an idle field costs nothing.
 *
 * Reduced motion keeps what carries information and drops the decoration: dew still flies to the
 * counter (from a death, a sale, an Undo), while leaf bits, falling pips, the shake and the hit-stop go.
 *
 * Positions are grid coordinates (they survive a camera change); the camera maps them when drawing.
 */
import { plantById } from '../sim/index.ts'
import type { SimEvent, World } from '../sim/types.ts'
import {
  MARK_FLOOR_PX,
  drawBurr,
  drawDew,
  drawLeafBit,
  pipRadius,
  pipX,
  pipY,
  tierPips,
} from './art/index.ts'
import { easeOut, hash01 } from './art/shared.ts'
import { gridToScreen } from './camera.ts'
import { TAU, crossPath, inkWidth, setFont, strokeInked, type Ctx } from './draw.ts'
import { PALETTE } from './palette.ts'
import { FLINCH_SECONDS } from './pose.ts'
import type { ViewState } from './types.ts'

export const MAX_PARTICLES = 256
export const SHAKE_PIXELS = 6
export const SHAKE_SECONDS = 0.15
export const HIT_STOP_SECONDS = 0.04
/** With reduced motion, a run of bites shows at most one effect per this many seconds. */
export const BITE_COALESCE_SECONDS = 0.3
/** Seconds a dew drop takes to fly to the HUD. */
export const DEW_SECONDS = 0.42

const RING = 0
const PUFF = 1
const SPARK = 2
const NUMBER = 3
const LEAF = 4
const DEW = 5
const CHUNK = 6
const BURST = 7
const CROSS = 8
/** A leaf bit thrown by a grow or an upgrade. */
const BIT = 9
/** A bud pip that an Undo took back, dropping off the plant's base. */
const PIP = 10
/** A dart (far) or a sting (near) from a plant to the bug it hit: from (x, y) to (tx, ty). */
const STREAK = 11
/** A pod's burst: a ring of husk and seed out to `size` cells; `flag` 1 = it hit nobody, a dull puff. */
const POD_BURST = 12
/** One seed streaking from a burst's centre to a bug it hit. */
const SEED = 13
/** A burr in flight, plant to bug or dead bug to the next: an arc from (x, y) to (tx, ty). */
const BURR_ARC = 14
/** A burr landing on a bug: its hooks close on it. */
const STICK = 15
/** The husk of a burr that wore off, lying on the ground for a moment. */
const HUSK = 16
/** A speck of husk shed for a cell walked with a burr. */
const SPECK = 17

/** Seconds a burr takes from the plant to the bug, and from a dead bug to the next. */
export const BURR_FLIGHT_SECONDS = 0.12
export const BURR_HOP_SECONDS = 0.15
/** A limping bug's number is drawn this much larger, with a double tick beside it. */
export const LIMP_NUMBER_SCALE = 1.4

/**
 * Where the numbers of blows landing together sit, in steps of NUMBER_STEP_X and NUMBER_STEP_Y of the
 * number's size, round the point of the first of them: on it, then right, left, and a row above. The sim
 * puts a burst's blows on the cell's centre line, a fraction of a cell apart, so drawn each on its own
 * point the four numbers of one burst ran together into one string. Six places: the most a burst hits.
 */
export const NUMBER_SLOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, -1],
  [1, -1],
  [-1, -1],
]
/** Two digits and the ink round them, with a gap: numbers side by side do not touch. */
export const NUMBER_STEP_X = 2
export const NUMBER_STEP_Y = 1.25
/** The steps of a crowd that holds a limping bug's number: larger, with its double tick after it. */
export const WIDE_STEP_X = 2.9
export const WIDE_STEP_Y = 1.6
/** Number flags: a limping bug's blow, and a member of a crowd that holds one (spaced wider). */
const LIMP_FLAG = 1
const WIDE_FLAG = 2
/** A new number joins a crowd of numbers this young (seconds of rise) whose anchor is this near (cells). */
const NUMBER_CROWD_SECONDS = 0.3
const NUMBER_CROWD_CELLS = 0.8

/** Leaf bits a grow or an upgrade throws; none with reduced motion, where the ring alone says it. */
export const UPGRADE_BITS = 6
/** They leave from the plant's rim, in cells from its centre: a leaf over the leaves is not seen. */
const UPGRADE_BITS_FROM = 0.34

interface Particle {
  kind: number
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  rot: number
  spin: number
  size: number
  value: number
  seed: number
  /** Where the particle is going, for those that run from one point to another. */
  tx: number
  ty: number
  /** One more bit a kind may use (a number's limp, a burst's emptiness, a burr's hops). */
  flag: number
}

/** The husk of a worn burr and the specks of a walked one lie on the ground, under the insects. */
const onGround = (kind: number): boolean => kind === HUSK || kind === SPECK

/** Strings for the numbers that float up, made once. */
const NUMBERS: string[] = []
for (let i = 0; i < 100; i++) NUMBERS.push(String(i))

export interface Effects {
  reset(): void
  /** `now` is the renderer's clock in seconds; `reduced` is the player's reduced-motion setting. */
  onEvents(events: readonly SimEvent[], world: World, now: number, reduced: boolean): void
  update(dt: number): void
  /** Everything but what lies on the ground: drawn over the plants and insects. */
  draw(ctx: Ctx, view: ViewState): void
  /**
   * What lies on the ground (a burr's husk and the specks it sheds): drawn before the insects, so that a
   * status effect never paints over a bug's body (CLAUDE.md, Reading a fight).
   */
  drawGround(ctx: Ctx, view: ViewState): void
  /** The whole-frame offset in CSS pixels; (0, 0) when nothing shakes. */
  shakeX(): number
  shakeY(): number
  /** Seconds of hit-stop asked for since the last call. */
  takeHitStop(): number
  /** 1 right after a bite, falling to 0. */
  flinch(): number
  /** Live particles. */
  count(): number
  /** A burred bug walked into a new cell at grid point (x, y): a speck of husk drops. */
  speck(x: number, y: number): void
  /** A pod that never burst (the field went calm under it) lands at (x, y) as a dull puff. */
  dud(x: number, y: number): void
}

/** The seeds of a burst: brown, every other one paler, so the ring reads as grain and not as sparks. */
function seedColour(seed: number): string {
  return seed % 2 === 0 ? PALETTE.wood : PALETTE.woodLight
}

/** The head of a dart at (tx, ty), pointing away from (x, y). */
function dartHead(ctx: Ctx, x: number, y: number, tx: number, ty: number, size: number, ink: number): void {
  const len = Math.hypot(tx - x, ty - y)
  if (!(len > 0)) return
  const ux = (tx - x) / len
  const uy = (ty - y) / len
  ctx.beginPath()
  ctx.moveTo(tx + ux * size * 0.4, ty + uy * size * 0.4)
  ctx.lineTo(tx - ux * size * 0.6 - uy * size * 0.4, ty - uy * size * 0.6 + ux * size * 0.4)
  ctx.lineTo(tx - ux * size * 0.35, ty - uy * size * 0.35)
  ctx.lineTo(tx - ux * size * 0.6 + uy * size * 0.4, ty - uy * size * 0.6 - ux * size * 0.4)
  ctx.closePath()
  ctx.fillStyle = PALETTE.leafLight
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = Math.max(1, ink * 0.5)
  ctx.stroke()
}

export function createEffects(): Effects {
  const pool: Particle[] = []
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pool.push({
      kind: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      life: 0,
      rot: 0,
      spin: 0,
      size: 0,
      value: 0,
      seed: 0,
      tx: 0,
      ty: 0,
      flag: 0,
    })
  }
  let live = 0
  let serial = 0
  let clock = 0
  let shake = 0
  let hitStop = 0
  let flinch = 0
  let lastBite = -Infinity

  /** Takes a particle from the pool, or null when the pool is full (the effect is simply skipped). */
  function spawn(kind: number, x: number, y: number, life: number): Particle | null {
    if (live >= MAX_PARTICLES) return null
    const p = pool[live++]!
    p.kind = kind
    p.x = x
    p.y = y
    p.vx = 0
    p.vy = 0
    p.age = 0
    p.life = life
    p.rot = 0
    p.spin = 0
    p.size = 1
    p.value = 0
    p.seed = serial++
    p.tx = x
    p.ty = y
    p.flag = 0
    return p
  }

  /**
   * The first place of NUMBER_SLOTS that no young number near `n` holds: a burst's numbers, and those of
   * blows that land a moment apart on the same bugs, spread out instead of piling up.
   */
  function placeNumber(n: Particle): void {
    // The crowd it may join: numbers whose anchor (tx, ty) is near its own point and whose crowd is still
    // young. A crowd's clock is the rise it has made (age + rot, the same for all of it), so a crowd is
    // closed a moment after its first blow: blows that keep coming on a spot, or march along a file of
    // bugs, start crowds of their own and never draw a number far from its bug or high above it.
    const near = NUMBER_CROWD_CELLS * NUMBER_CROWD_CELLS
    let mate: Particle | null = null
    for (let i = 0; i < live && !mate; i++) {
      const p = pool[i]!
      if (p === n || p.kind !== NUMBER || p.age + p.rot >= NUMBER_CROWD_SECONDS) continue
      if ((p.tx - n.x) * (p.tx - n.x) + (p.ty - n.y) * (p.ty - n.y) <= near) mate = p
    }
    n.size = 0
    if (!mate) return
    let taken = 0
    let wide = (n.flag & LIMP_FLAG) !== 0
    for (let i = 0; i < live; i++) {
      const p = pool[i]!
      if (p === n || p.kind !== NUMBER || p.tx !== mate.tx || p.ty !== mate.ty) continue
      if (p.age + p.rot >= NUMBER_CROWD_SECONDS) continue
      taken |= 1 << p.size
      if ((p.flag & LIMP_FLAG) !== 0) wide = true
    }
    let slot = 0
    while (slot < NUMBER_SLOTS.length && (taken & (1 << slot)) !== 0) slot++
    // A full crowd takes no more: the number stands on its own point.
    if (slot === NUMBER_SLOTS.length) return
    n.size = slot
    n.tx = mate.tx
    n.ty = mate.ty
    // It rises with the crowd (rot: seconds of rise it starts with), so the places keep their distance.
    n.rot = mate.age + mate.rot
    if (!wide) return
    // A limping bug's number is larger and wears a double tick after it: the whole crowd spreads wider.
    n.flag |= WIDE_FLAG
    for (let i = 0; i < live; i++) {
      const p = pool[i]!
      if (p.kind === NUMBER && p.tx === n.tx && p.ty === n.ty && p.age + p.rot < NUMBER_CROWD_SECONDS) {
        p.flag |= WIDE_FLAG
      }
    }
  }

  /** A particle that runs from (x, y) to (tx, ty) over its life. */
  function line(kind: number, x: number, y: number, tx: number, ty: number, life: number): Particle | null {
    const p = spawn(kind, x, y, life)
    if (p) {
      p.tx = tx
      p.ty = ty
    }
    return p
  }

  /** Where insect `id` stands now, into `out` (its grid centre); false when it is not on the field. */
  function insectAt(world: World, id: number, out: { x: number; y: number }): boolean {
    for (let i = 0; i < world.insects.length; i++) {
      const insect = world.insects[i]!
      if (insect.id !== id) continue
      out.x = insect.x
      out.y = insect.y
      return true
    }
    return false
  }

  /**
   * Whether a hit from `plantId` was a shot's: those always show their number, because a burst's
   * numbers are how many bugs it caught and a dart's is what a heavy blow is worth.
   */
  function fromShot(world: World, plantId: number): boolean {
    const plant = plantById(world, plantId)
    if (!plant) return false
    return world.defs.plants[plant.kind]?.tiers[plant.tier - 1]?.attack.kind === 'shot'
  }

  const where = { x: 0, y: 0 }

  /** `from` starts each piece that many cells out along its own way: at a plant's rim, not under it. */
  function scatter(
    kind: number,
    x: number,
    y: number,
    pieces: number,
    speed: number,
    life: number,
    from = 0,
  ): void {
    const turn = hash01(serial, 1) * TAU
    for (let i = 0; i < pieces; i++) {
      const p = spawn(kind, x, y, life * (0.8 + 0.4 * hash01(serial, 2)))
      if (!p) return
      const a = turn + (i / pieces) * TAU + (hash01(p.seed, 3) - 0.5) * 0.8
      const v = speed * (0.6 + 0.7 * hash01(p.seed, 4))
      p.vx = Math.cos(a) * v
      p.vy = Math.sin(a) * v
      p.x += Math.cos(a) * from
      p.y += Math.sin(a) * from
      p.rot = hash01(p.seed, 5) * TAU
      p.spin = (hash01(p.seed, 6) - 0.5) * 16
      p.value = i
    }
  }

  function centre(world: World, cell: number, out: Particle | null): void {
    if (!out) return
    out.x = (cell % world.cols) + 0.5
    out.y = Math.floor(cell / world.cols) + 0.5
  }

  /** Draws the particles that lie on the ground (`ground`), or all the others. */
  function paint(ctx: Ctx, view: ViewState, ground: boolean): void {
    if (live === 0) return
    const cam = view.camera
    const cell = cam.cell
    const ink = inkWidth(cam)
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (let i = 0; i < live; i++) {
      const p = pool[i]!
      if (onGround(p.kind) !== ground) continue
      const k = p.age / p.life
      const s = gridToScreen(cam, p.x, p.y)
      ctx.globalAlpha = 1
      switch (p.kind) {
        case RING: {
          const r = (0.3 + 0.42 * easeOut(k)) * cell
          const w = Math.max(1, (1 - k) * 0.1 * cell)
          ctx.beginPath()
          ctx.arc(s.x, s.y, r, 0, TAU)
          ctx.globalAlpha = 0.4 * (1 - k)
          ctx.strokeStyle = PALETTE.inkSoft
          ctx.lineWidth = w + 2
          ctx.stroke()
          ctx.globalAlpha = 1 - k
          ctx.strokeStyle = PALETTE.cream
          ctx.lineWidth = w
          ctx.stroke()
          break
        }
        case PUFF: {
          const out = (0.12 + 0.34 * easeOut(k)) * cell
          const r = Math.max(0.5, 0.15 * (1 - 0.5 * k) * cell)
          ctx.beginPath()
          for (let j = 0; j < 5; j++) {
            const a = hash01(p.seed, 1) * TAU + (j / 5) * TAU
            const x = s.x + Math.cos(a) * out
            const y = s.y + Math.sin(a) * out
            ctx.moveTo(x + r, y)
            ctx.arc(x, y, r, 0, TAU)
          }
          ctx.globalAlpha = 0.9 * (1 - k)
          ctx.fillStyle = PALETTE.cream
          ctx.fill()
          ctx.strokeStyle = PALETTE.inkSoft
          ctx.lineWidth = 1
          ctx.stroke()
          break
        }
        case SPARK: {
          const inner = (0.05 + 0.08 * k) * cell
          const outer = (0.12 + 0.14 * k) * cell
          ctx.beginPath()
          for (let j = 0; j < 4; j++) {
            const a = p.rot + (j / 4) * TAU
            ctx.moveTo(s.x + Math.cos(a) * inner, s.y + Math.sin(a) * inner)
            ctx.lineTo(s.x + Math.cos(a) * outer, s.y + Math.sin(a) * outer)
          }
          ctx.globalAlpha = 1 - k * k
          strokeInked(ctx, PALETTE.cream, Math.max(1.5, 0.045 * cell), Math.max(1, ink * 0.5))
          break
        }
        case NUMBER: {
          const limp = (p.flag & LIMP_FLAG) !== 0
          const wide = (p.flag & WIDE_FLAG) !== 0
          const base = Math.max(11, 0.3 * cell)
          const size = base * (limp ? LIMP_NUMBER_SCALE : 1)
          // Spread in screen space round the crowd's anchor, so a turned board spreads them the same way.
          const [col, row] = NUMBER_SLOTS[p.size] ?? NUMBER_SLOTS[0]!
          const anchor = gridToScreen(cam, p.tx, p.ty)
          const nx = anchor.x + col * (wide ? WIDE_STEP_X : NUMBER_STEP_X) * base
          const rise = Math.min(1, (p.age + p.rot) / p.life)
          const y =
            anchor.y - (0.3 + 0.5 * easeOut(rise)) * cell + row * (wide ? WIDE_STEP_Y : NUMBER_STEP_Y) * base
          ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4
          setFont(ctx, size)
          ctx.lineWidth = Math.max(2.5, size * 0.28)
          ctx.strokeStyle = PALETTE.ink
          ctx.strokeText(NUMBERS[p.value]!, nx, y)
          ctx.fillStyle = PALETTE.cream
          ctx.fillText(NUMBERS[p.value]!, nx, y)
          if (limp) {
            // The double tick: two short slashes after the number, "twice", a shape and not a tint.
            const x = nx + NUMBERS[p.value]!.length * size * 0.33 + size * 0.2
            ctx.beginPath()
            for (let j = 0; j < 2; j++) {
              const cx = x + j * size * 0.28
              ctx.moveTo(cx - size * 0.1, y + size * 0.3)
              ctx.lineTo(cx + size * 0.1, y - size * 0.3)
            }
            strokeInked(ctx, PALETTE.cream, Math.max(2, size * 0.13), Math.max(1, size * 0.07))
          }
          break
        }
        case LEAF: {
          ctx.globalAlpha = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45
          ctx.beginPath()
          ctx.ellipse(s.x, s.y, 0.075 * cell, 0.036 * cell, p.rot, 0, TAU)
          ctx.fillStyle = p.value % 2 === 0 ? PALETTE.leafLight : PALETTE.sprout
          ctx.fill()
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(1, ink * 0.5)
          ctx.stroke()
          break
        }
        case DEW: {
          const anchor = view.dewAnchor
          if (!anchor) break
          // Out of the bug, up and over to the counter: an arc, quick at the start.
          const e = k * k * (3 - 2 * k)
          const x = s.x + (anchor.x - s.x) * e
          const y = s.y + (anchor.y - s.y) * e - Math.sin(k * Math.PI) * 0.9 * cell
          const size = cell * (0.46 - 0.16 * k)
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(size, size)
          drawDew(ctx, 1 / size)
          ctx.restore()
          break
        }
        case CHUNK: {
          ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4
          const r = 0.1 * cell
          ctx.beginPath()
          ctx.arc(s.x, s.y, r, p.rot, p.rot + Math.PI)
          ctx.closePath()
          ctx.fillStyle = PALETTE.appleFlesh
          ctx.fill()
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(1, ink * 0.6)
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(s.x, s.y, r, p.rot, p.rot + Math.PI)
          ctx.strokeStyle = PALETTE.apple
          ctx.lineWidth = Math.max(1.5, 0.045 * cell)
          ctx.stroke()
          break
        }
        case BURST: {
          const r = Math.max(1, p.size * (0.25 + 0.75 * easeOut(k)) * cell)
          ctx.globalAlpha = 1 - k
          ctx.beginPath()
          ctx.arc(s.x, s.y, r, 0, TAU)
          for (let j = 0; j < 8; j++) {
            const a = (j / 8) * TAU + hash01(p.seed, 1)
            ctx.moveTo(s.x + Math.cos(a) * r * 1.06, s.y + Math.sin(a) * r * 1.06)
            ctx.lineTo(s.x + Math.cos(a) * r * 1.22, s.y + Math.sin(a) * r * 1.22)
          }
          strokeInked(
            ctx,
            p.value === 0 ? PALETTE.spray : PALETTE.flameHot,
            Math.max(2, (1 - k) * 0.12 * cell),
            Math.max(1, ink * 0.5),
          )
          break
        }
        case BIT: {
          ctx.globalAlpha = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45
          ctx.save()
          ctx.translate(s.x, s.y)
          ctx.scale(cell, cell)
          drawLeafBit(ctx, 1 / cell, p.rot)
          ctx.restore()
          break
        }
        case PIP: {
          // It starts where the pip sat, at the base of the cell, and falls away shrinking.
          const px = 1 / cell
          const r = pipRadius(px) * cell * (1 - 0.4 * k)
          const drift = (hash01(p.seed, 1) - 0.5) * 0.4 * k
          const fall = (0.15 + 0.5 * k) * k
          ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5
          ctx.beginPath()
          ctx.arc(s.x + (pipX(p.size, p.value, px) + drift) * cell, s.y + (pipY(px) + fall) * cell, r, 0, TAU)
          ctx.fillStyle = PALETTE.sprout
          ctx.fill()
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(1, ink * 0.6)
          ctx.stroke()
          break
        }
        case STREAK: {
          const to = gridToScreen(cam, p.tx, p.ty)
          ctx.globalAlpha = 1 - k * k
          ctx.beginPath()
          if (p.flag === 1) {
            // A dart: a long thin line to the bug with a head at its end, gone in a fifth of a second.
            const back = Math.max(0, 1 - 2.2 * k)
            ctx.moveTo(s.x + (to.x - s.x) * (1 - back), s.y + (to.y - s.y) * (1 - back))
            ctx.lineTo(to.x, to.y)
            strokeInked(ctx, PALETTE.leafLight, Math.max(1.5, 0.05 * cell), Math.max(1, ink * 0.45))
            dartHead(ctx, s.x, s.y, to.x, to.y, Math.max(MARK_FLOOR_PX, 0.16 * cell), ink)
          } else {
            // A sting: a short flick that whips in over the last part of the way.
            const from = 0.55 + 0.3 * k
            const bend = 0.12 * cell
            const mx = s.x + (to.x - s.x) * from
            const my = s.y + (to.y - s.y) * from
            const len = Math.hypot(to.x - s.x, to.y - s.y) || 1
            ctx.moveTo(mx, my)
            ctx.quadraticCurveTo(
              (mx + to.x) / 2 - ((to.y - s.y) / len) * bend,
              (my + to.y) / 2 + ((to.x - s.x) / len) * bend,
              to.x,
              to.y,
            )
            strokeInked(ctx, PALETTE.cream, Math.max(1.5, 0.045 * cell), Math.max(1, ink * 0.45))
          }
          break
        }
        case POD_BURST: {
          const r = Math.max(2, p.size * (0.3 + 0.7 * easeOut(k)) * cell)
          ctx.globalAlpha = 1 - k
          if (p.flag === 1) {
            // Nobody in it: a dull grey puff, smaller and soft, so a waste reads as a waste.
            ctx.beginPath()
            for (let j = 0; j < 6; j++) {
              const a = hash01(p.seed, 1) * TAU + (j / 6) * TAU
              const x = s.x + Math.cos(a) * r * 0.55
              const y = s.y + Math.sin(a) * r * 0.55
              const pr = Math.max(1, r * 0.3)
              ctx.moveTo(x + pr, y)
              ctx.arc(x, y, pr, 0, TAU)
            }
            ctx.fillStyle = PALETTE.strawDark
            ctx.fill()
            ctx.strokeStyle = PALETTE.inkSoft
            ctx.lineWidth = 1
            ctx.stroke()
            break
          }
          // Husk and seed flung out to the edge of the splash: the ring the landing mark promised.
          ctx.beginPath()
          ctx.arc(s.x, s.y, r, 0, TAU)
          strokeInked(ctx, PALETTE.cream, Math.max(2, (1 - k) * 0.1 * cell), Math.max(1, ink * 0.5))
          ctx.beginPath()
          for (let j = 0; j < 10; j++) {
            const a = (j / 10) * TAU + hash01(p.seed, 2)
            const d = r * (0.55 + 0.4 * hash01(p.seed, j + 3))
            const pr = Math.max(1.2, 0.035 * cell)
            const x = s.x + Math.cos(a) * d
            const y = s.y + Math.sin(a) * d
            ctx.moveTo(x + pr, y)
            ctx.arc(x, y, pr, 0, TAU)
          }
          ctx.fillStyle = seedColour(p.seed)
          ctx.fill()
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(1, ink * 0.4)
          ctx.stroke()
          break
        }
        case SEED: {
          const to = gridToScreen(cam, p.tx, p.ty)
          const e = easeOut(Math.min(1, k * 1.6))
          const x = s.x + (to.x - s.x) * e
          const y = s.y + (to.y - s.y) * e
          ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3
          ctx.beginPath()
          ctx.moveTo(s.x + (to.x - s.x) * e * 0.4, s.y + (to.y - s.y) * e * 0.4)
          ctx.lineTo(x, y)
          strokeInked(ctx, PALETTE.cream, Math.max(1.2, 0.03 * cell), Math.max(1, ink * 0.35))
          ctx.beginPath()
          ctx.arc(x, y, Math.max(MARK_FLOOR_PX / 2, 0.05 * cell), 0, TAU)
          ctx.fillStyle = PALETTE.wood
          ctx.fill()
          ctx.strokeStyle = PALETTE.ink
          ctx.lineWidth = Math.max(1, ink * 0.4)
          ctx.stroke()
          break
        }
        case BURR_ARC: {
          // Out of the plant (or off the dead bug) and onto the next, over a low arc.
          const to = gridToScreen(cam, p.tx, p.ty)
          const x = s.x + (to.x - s.x) * k
          const y = s.y + (to.y - s.y) * k - Math.sin(k * Math.PI) * (p.flag === 1 ? 0.45 : 0.3) * cell
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(cell, cell)
          ctx.rotate(k * 4)
          drawBurr(ctx, 1 / cell, 1)
          ctx.restore()
          break
        }
        case STICK: {
          // The hooks close on the bug: four ticks closing in, then gone.
          const r = (0.42 - 0.22 * easeOut(k)) * cell
          const len = Math.max(MARK_FLOOR_PX, 0.1 * cell)
          ctx.globalAlpha = 1 - k
          ctx.beginPath()
          for (let j = 0; j < 4; j++) {
            const a = TAU / 8 + (j / 4) * TAU
            ctx.moveTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r)
            ctx.lineTo(s.x + Math.cos(a) * (r - len), s.y + Math.sin(a) * (r - len))
          }
          strokeInked(ctx, PALETTE.burr, Math.max(1.5, 0.035 * cell), Math.max(1, ink * 0.4))
          break
        }
        case HUSK: {
          // It drops off and lies still a moment, then fades: the bug walks on bare.
          ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3
          const fall = Math.min(1, k * 5)
          ctx.save()
          ctx.translate(s.x, s.y + (0.08 + 0.1 * fall) * cell)
          ctx.scale(cell, cell)
          ctx.rotate(p.rot + fall)
          drawBurr(ctx, 1 / cell, 0)
          ctx.restore()
          break
        }
        case SPECK: {
          ctx.globalAlpha = k < 0.5 ? 0.9 : 0.9 * (1 - (k - 0.5) / 0.5)
          const r = Math.max(1.2, 0.03 * cell)
          ctx.beginPath()
          ctx.ellipse(s.x, s.y, r, r * 0.6, p.rot, 0, TAU)
          ctx.fillStyle = PALETTE.burr
          ctx.fill()
          break
        }
        case CROSS: {
          // Flashes three times, or with reduced motion simply shows and fades.
          if (p.value === 1 && k < 0.7 && Math.floor(p.age / 0.07) % 2 === 1) break
          ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3
          ctx.beginPath()
          crossPath(ctx, s.x, s.y, 0.24 * cell)
          strokeInked(ctx, PALETTE.danger, Math.max(3, 0.11 * cell), ink * 0.8)
          break
        }
        default:
          break
      }
    }
    ctx.restore()
  }

  return {
    reset() {
      live = 0
      shake = 0
      hitStop = 0
      flinch = 0
      lastBite = -Infinity
    },

    onEvents(events, world, now, reduced) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!
        switch (e.type) {
          case 'placed':
            centre(world, e.cell, spawn(RING, 0, 0, 0.34))
            break
          case 'grown':
          case 'upgraded': {
            // The pop itself is the plant's (its bornTick moved) and, for an upgrade, the new pip's
            // (entities.ts). Here: the ring of a placement, and leaf bits flung from the crown.
            centre(world, e.cell, spawn(RING, 0, 0, 0.34))
            if (reduced) break
            const x = (e.cell % world.cols) + 0.5
            const y = Math.floor(e.cell / world.cols) + 0.5
            scatter(BIT, x, y, UPGRADE_BITS, 2.2, 0.55, UPGRADE_BITS_FROM)
            break
          }
          case 'sold': {
            centre(world, e.cell, spawn(PUFF, 0, 0, 0.42))
            // The dew flies home with reduced motion too, as it does from a death: it says where the
            // money went, and it is gone in under half a second.
            if (e.refund > 0) centre(world, e.cell, spawn(DEW, 0, 0, DEW_SECONDS))
            break
          }
          case 'reverted': {
            // The plant pops back into what it was at the last call (its bornTick moved); the dew
            // that was spent flies home, and the pips it lost drop off its base.
            centre(world, e.cell, spawn(RING, 0, 0, 0.34))
            const x = (e.cell % world.cols) + 0.5
            const y = Math.floor(e.cell / world.cols) + 0.5
            // With reduced motion too, as from a sale or a death.
            if (e.refund > 0) spawn(DEW, x, y, DEW_SECONDS)
            if (reduced) break
            // A grow taken back loses every pip the attacker had; an upgrade taken back, the ones above
            // the tier it returns to.
            const kept = e.from === e.kind ? tierPips(e.tier) : 0
            const had = tierPips(e.fromTier)
            for (let k = had; k > kept; k--) {
              const pip = spawn(PIP, x, y, 0.45)
              if (!pip) break
              // Which pip it was and of how many: it falls from the spot it sat in. It stays on its
              // cell and falls on the screen when drawn, so it falls downward on a turned board too.
              pip.value = k - 1
              pip.size = had
            }
            break
          }
          case 'hit': {
            const spark = spawn(SPARK, e.x, e.y, 0.16)
            if (spark) spark.rot = hash01(spark.seed, 1) * TAU
            // What got through the armour, so the player sees why the Shield Bug is still walking; every
            // shot's blow (a burst's numbers count the bugs it caught); and a blow on a limping bug,
            // larger and with a double tick: the finisher's double damage, seen.
            if (e.blocked > 0 || e.limp || fromShot(world, e.plant)) {
              const n = spawn(NUMBER, e.x, e.y, 0.75)
              if (n) {
                n.value = Math.max(0, Math.min(99, Math.round(e.damage)))
                n.flag = e.limp ? LIMP_FLAG : 0
                // its place among the numbers around it (NUMBER_SLOTS), round their anchor (tx, ty)
                placeNumber(n)
              }
            }
            break
          }
          case 'attack': {
            const attack = world.defs.plants[e.kind]?.tiers[e.tier - 1]?.attack
            if (!attack) break
            const plant = plantById(world, e.plant)
            if (!plant) break
            const px = plant.x + 0.5
            const py = plant.y + 0.5
            if (attack.kind === 'burr') {
              // Each burr arcs from the plant onto its bug; the bug wears it from then on.
              for (let t = 0; t < e.targets.length; t++) {
                if (!insectAt(world, e.targets[t]!, where)) continue
                line(BURR_ARC, px, py, where.x, where.y, BURR_FLIGHT_SECONDS)
              }
            } else if (
              attack.kind === 'shot' &&
              e.travel <= 0 &&
              !(attack.splash !== undefined && attack.splash > 0)
            ) {
              // An instant shot with no splash: a streak to the impact point. A plant whose band is hollow
              // (it cannot strike close by) shoots far, a dart; one whose band starts at the plant strikes
              // near, a sting. Told by the band, not by how far this bug stood: a bug inside a band cell
              // can stand half a cell past the reach. The sound tells them the same way (audio/events.ts).
              const streak = line(STREAK, px, py, e.x, e.y, 0.2)
              if (streak) streak.flag = attack.minRange > 0 ? 1 : 0
            }
            // A pod in the air is drawn from world.shots; an instant burst by its own event.
            break
          }
          case 'burst': {
            const ring = spawn(POD_BURST, e.x, e.y, e.targets.length > 0 ? 0.4 : 0.5)
            if (ring) {
              ring.size = e.radius > 0 ? e.radius : 0.5
              ring.flag = e.targets.length > 0 ? 0 : 1
            }
            // One seed to each bug it hit: the bugs in the ring the cap left out get none.
            for (let t = 0; t < e.targets.length; t++) {
              if (!insectAt(world, e.targets[t]!, where)) continue
              line(SEED, e.x, e.y, where.x, where.y, 0.22)
            }
            break
          }
          case 'burred': {
            if (insectAt(world, e.insect, where)) spawn(STICK, where.x, where.y, 0.25)
            break
          }
          case 'burrDropped': {
            // The last husk falls off and lies on the ground: the bug is bare, and may be burred again.
            const husk = spawn(HUSK, e.x, e.y, 1.3)
            if (husk) husk.rot = hash01(husk.seed, 1) * TAU
            break
          }
          case 'burrHopped': {
            const hop = line(BURR_ARC, e.x0, e.y0, e.x1, e.y1, BURR_HOP_SECONDS)
            if (hop) hop.flag = 1
            break
          }
          case 'died':
            // A pack of aphids dies together: fewer pieces each, or the field fills with leaves.
            scatter(LEAF, e.x, e.y, e.kind === 'aphid' ? 4 : 5, 1.7, 0.5)
            spawn(DEW, e.x, e.y, DEW_SECONDS)
            break
          case 'bite': {
            if (reduced && now - lastBite < BITE_COALESCE_SECONDS) break
            lastBite = now
            flinch = 1
            const chunk = spawn(CHUNK, 0, 0, 0.5)
            if (chunk) {
              centre(world, world.appleCell, chunk)
              const a = hash01(chunk.seed, 1) * TAU
              chunk.vx = Math.cos(a) * 2.2
              chunk.vy = Math.sin(a) * 2.2
              chunk.spin = (hash01(chunk.seed, 2) - 0.5) * 20
            }
            if (!reduced) {
              shake = SHAKE_SECONDS
              // A pack arriving together is one impact, not a stack of pauses.
              hitStop = Math.max(hitStop, HIT_STOP_SECONDS)
            }
            break
          }
          case 'bonusUsed': {
            const burst = spawn(BURST, e.x, e.y, 0.38)
            if (burst) {
              burst.size = e.radius > 0 ? e.radius : 0.9
              burst.value = e.radius > 0 ? 0 : 1
              // A fire opens on the cell it starts from, which may not be the drop cell.
              if (e.radius <= 0 && e.cells.length > 0) centre(world, e.cells[0]!, burst)
            }
            break
          }
          case 'rejected': {
            if (e.command !== 'place' && e.command !== 'bonus') break
            if (!Number.isInteger(e.x) || !Number.isInteger(e.y)) break
            if (e.x < 0 || e.y < 0 || e.x >= world.cols || e.y >= world.rows) break
            const cross = spawn(CROSS, e.x + 0.5, e.y + 0.5, 0.5)
            if (cross) cross.value = reduced ? 0 : 1
            break
          }
          default:
            break
        }
      }
    },

    update(dt) {
      if (!(dt > 0)) return
      clock += dt
      shake = Math.max(0, shake - dt)
      flinch = Math.max(0, flinch - dt / FLINCH_SECONDS)
      const drag = Math.max(0, 1 - 4.5 * dt)
      for (let i = live - 1; i >= 0; i--) {
        const p = pool[i]!
        p.age += dt
        if (p.age >= p.life) {
          // Swap the dead particle with the last live one; the pool keeps every object.
          live--
          pool[i] = pool[live]!
          pool[live] = p
          continue
        }
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vx *= drag
        p.vy *= drag
        p.rot += p.spin * dt
      }
    },

    draw(ctx, view) {
      paint(ctx, view, false)
    },

    drawGround(ctx, view) {
      paint(ctx, view, true)
    },

    shakeX() {
      if (shake <= 0) return 0
      return Math.sin(clock * 113) * SHAKE_PIXELS * (shake / SHAKE_SECONDS)
    },

    shakeY() {
      if (shake <= 0) return 0
      return Math.cos(clock * 97) * SHAKE_PIXELS * 0.7 * (shake / SHAKE_SECONDS)
    },

    takeHitStop() {
      const seconds = hitStop
      hitStop = 0
      return seconds
    },

    flinch: () => flinch,
    count: () => live,

    speck(x, y) {
      const speck = spawn(SPECK, x, y, 0.9)
      if (speck) speck.rot = hash01(speck.seed, 1) * TAU
    },

    dud(x, y) {
      const puff = spawn(POD_BURST, x, y, 0.5)
      if (puff) {
        puff.size = 0.5
        puff.flag = 1
      }
    },
  }
}
