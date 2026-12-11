/**
 * Shots in the air (world.shots): each pod on its arc from the plant to the impact point, its shadow
 * sliding along the ground under it, and on the impact point the landing ring that closes as it comes
 * down, with a seed pip for every bug the burst can hit. The player always sees where a pod will burst,
 * how wide, and how many bugs it can catch.
 *
 * A shot that leaves world.shots without a 'burst' (the field went calm under it) is a dud: it finishes
 * its arc from the numbers last seen and lands as a dull puff, so no pod vanishes in mid-air and no
 * landing ring is left open. So is every shot still listed once the level is won or lost: the sim stops
 * there and clears nothing, so those shots would otherwise hang on their last tick for good. The
 * pairing is by the shot's id, never by the order of events.
 *
 * Positions are grid coordinates; the camera maps them when drawing. The arc's height is on the screen
 * (up is up on a turned board too), and its size follows the cell.
 */
import { TICK_RATE } from '../sim/constants.ts'
import type { Shot, SimEvent, World } from '../sim/types.ts'
import { drawLandingMark, drawPod, drawShadow } from './art/index.ts'
import type { Camera } from './camera.ts'
import { gridToScreen } from './camera.ts'
import type { Ctx } from './draw.ts'

/** How high a pod flies, in cells: a lob that rises with the distance it covers. */
export function arcHeight(cells: number): number {
  return 0.45 + 0.16 * cells
}

/** The share of its flight a shot has flown at `tick`, 0 at launch and 1 on the tick it lands. */
export function flown(shot: Shot, tick: number): number {
  const span = shot.landTick - shot.launchTick
  if (!(span > 0)) return 1
  return Math.max(0, Math.min(1, (tick - shot.launchTick) / span))
}

/** What the layer remembers of a shot, so that one that vanishes can finish its arc as a dud. */
interface Memo {
  id: number
  x0: number
  y0: number
  x: number
  y: number
  splash: number
  pips: number
  /** Seconds the whole flight takes. */
  seconds: number
  /** How far it has flown, 0..1. */
  k: number
  /** The frame it was last seen in world.shots; -1 once it is a dud. */
  frame: number
}

/** Where a dud comes down; the renderer's effects puff there. */
export interface DudSink {
  dud(x: number, y: number): void
}

export interface ShotLayer {
  reset(): void
  /** Notes which shots burst, by id: those are not duds. */
  onEvents(events: readonly SimEvent[]): void
  /**
   * Updates what is in the air (and turns vanished shots into duds) and draws the landing rings, on the
   * ground under the insects. `dt` is real seconds, 0 while paused: a dud's flight follows it.
   */
  drawGround(ctx: Ctx, world: World, cam: Camera, dt: number, sink: DudSink): void
  /** The pods themselves and their shadows, over everything on the field. */
  drawAir(ctx: Ctx, cam: Camera): void
  /** Pods in the air this frame, the duds among them; for tests. */
  inAir(): number
}

export function createShots(): ShotLayer {
  const memos: Memo[] = []
  const burst = new Set<number>()
  // Duds that came down while the finished world still lists their shot: never launched again.
  const down = new Set<number>()
  let frame = 0

  /** `over`: the level is won or lost, so the sim no longer moves the shot and it flies on as a dud. */
  function remember(shot: Shot, tick: number, over: boolean): void {
    if (down.has(shot.id)) return
    let memo: Memo | undefined
    for (let i = 0; i < memos.length; i++) if (memos[i]!.id === shot.id) memo = memos[i]
    // A dud flies by the clock from here on: the frozen tick must not pull it back.
    if (memo && memo.frame < 0) return
    if (!memo) {
      memo = {
        id: shot.id,
        x0: shot.x0,
        y0: shot.y0,
        x: shot.x,
        y: shot.y,
        splash: shot.splash,
        pips: shot.maxTargets,
        seconds: (shot.landTick - shot.launchTick) / TICK_RATE,
        k: 0,
        frame,
      }
      memos.push(memo)
    }
    memo.k = flown(shot, tick)
    memo.frame = over ? -1 : frame
  }

  return {
    reset() {
      memos.length = 0
      burst.clear()
      down.clear()
    },

    onEvents(events) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!
        if (e.type === 'burst' && e.shot >= 0) burst.add(e.shot)
      }
    },

    drawGround(ctx, world, cam, dt, sink) {
      frame++
      // A finished level clears nothing and is never stepped again (rules.md row 14): its shots stay
      // listed on their last tick for good, so each is a dud from the moment the level is over.
      const over = world.phase === 'won' || world.phase === 'lost'
      for (let i = 0; i < world.shots.length; i++) remember(world.shots[i]!, world.tick, over)
      // A landed dud is remembered only while its shot is still listed, so the set never grows.
      for (const id of down) if (!world.shots.some((shot) => shot.id === id)) down.delete(id)
      for (let i = memos.length - 1; i >= 0; i--) {
        const memo = memos[i]!
        if (memo.frame === frame) continue
        if (memo.frame >= 0 && burst.has(memo.id)) {
          // It landed and burst: the burst's own effect takes over.
          memos.splice(i, 1)
          continue
        }
        // Gone without a burst: a dud. It flies on by the clock and lands as a dull puff.
        memo.frame = -1
        memo.k = memo.seconds > 0 ? Math.min(1, memo.k + dt / memo.seconds) : 1
        if (memo.k >= 1) {
          sink.dud(memo.x, memo.y)
          if (over) down.add(memo.id)
          memos.splice(i, 1)
        }
      }
      burst.clear()
      if (memos.length === 0) return
      const px = 1 / cam.cell
      for (let i = 0; i < memos.length; i++) {
        const memo = memos[i]!
        const p = gridToScreen(cam, memo.x, memo.y)
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.scale(cam.cell, cam.cell)
        drawLandingMark(ctx, px, memo.splash, memo.k, memo.pips)
        ctx.restore()
      }
    },

    drawAir(ctx, cam) {
      if (memos.length === 0) return
      const px = 1 / cam.cell
      for (let i = 0; i < memos.length; i++) {
        const memo = memos[i]!
        const k = memo.k
        const gx = memo.x0 + (memo.x - memo.x0) * k
        const gy = memo.y0 + (memo.y - memo.y0) * k
        const ground = gridToScreen(cam, gx, gy)
        const cells = Math.hypot(memo.x - memo.x0, memo.y - memo.y0)
        const lift = 4 * k * (1 - k)
        const up = lift * arcHeight(cells) * cam.cell
        ctx.save()
        ctx.translate(ground.x, ground.y)
        ctx.scale(cam.cell, cam.cell)
        drawShadow(ctx, px, 0.32 * (1 - 0.45 * lift))
        ctx.translate(0, -up / cam.cell)
        drawPod(ctx, px, k * 7 + memo.id)
        ctx.restore()
      }
    },

    inAir: () => memos.length,
  }
}
