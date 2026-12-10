/**
 * Short-lived feedback driven by sim events: dust rings, sparks, floating numbers, confetti, flying dew,
 * the leaf bits of a grow or an upgrade, the pips an Undo drops, the screen shake and the hit-stop.
 * Particles live in one fixed pool that is filled once, so nothing is allocated while the game runs and
 * an idle field costs nothing.
 *
 * Reduced motion keeps what carries information and drops the decoration: dew still flies to the
 * counter (from a death, a sale, an Undo), while leaf bits, falling pips, the shake and the hit-stop go.
 *
 * Positions are grid coordinates (they survive a camera change); the camera maps them when drawing.
 */
import type { SimEvent, World } from '../sim/types.ts'
import { drawDew, drawLeafBit, pipRadius, pipX, pipY, tierPips } from './art/index.ts'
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
}

/** Strings for the numbers that float up, made once. */
const NUMBERS: string[] = []
for (let i = 0; i < 100; i++) NUMBERS.push(String(i))

export interface Effects {
  reset(): void
  /** `now` is the renderer's clock in seconds; `reduced` is the player's reduced-motion setting. */
  onEvents(events: readonly SimEvent[], world: World, now: number, reduced: boolean): void
  update(dt: number): void
  draw(ctx: Ctx, view: ViewState): void
  /** The whole-frame offset in CSS pixels; (0, 0) when nothing shakes. */
  shakeX(): number
  shakeY(): number
  /** Seconds of hit-stop asked for since the last call. */
  takeHitStop(): number
  /** 1 right after a bite, falling to 0. */
  flinch(): number
  /** Live particles. */
  count(): number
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
    return p
  }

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
            if (e.blocked > 0) {
              // What got through the armour, so the player sees why the Shield Bug is still walking.
              const n = spawn(NUMBER, e.x, e.y, 0.75)
              if (n) n.value = Math.max(0, Math.min(99, Math.round(e.damage)))
            }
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
      if (live === 0) return
      const cam = view.camera
      const cell = cam.cell
      const ink = inkWidth(cam)
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (let i = 0; i < live; i++) {
        const p = pool[i]!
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
            const size = Math.max(11, 0.3 * cell)
            const y = s.y - (0.3 + 0.5 * easeOut(k)) * cell
            ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4
            setFont(ctx, size)
            ctx.lineWidth = Math.max(2.5, size * 0.28)
            ctx.strokeStyle = PALETTE.ink
            ctx.strokeText(NUMBERS[p.value]!, s.x, y)
            ctx.fillStyle = PALETTE.cream
            ctx.fillText(NUMBERS[p.value]!, s.x, y)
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
            ctx.arc(
              s.x + (pipX(p.size, p.value, px) + drift) * cell,
              s.y + (pipY(px) + fall) * cell,
              r,
              0,
              TAU,
            )
            ctx.fillStyle = PALETTE.sprout
            ctx.fill()
            ctx.strokeStyle = PALETTE.ink
            ctx.lineWidth = Math.max(1, ink * 0.6)
            ctx.stroke()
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
  }
}
