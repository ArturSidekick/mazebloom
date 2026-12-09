import { describe, expect, it } from 'vitest'
import { fakeCanvas } from './recording.ts'
import { WALL_FRAMES, WALL_LOOP_SECONDS, createWallSprites, wallFrame } from './sprites.ts'

describe('wallFrame', () => {
  it('runs through every frame once per sway and wraps', () => {
    const seen: number[] = []
    for (let i = 0; i < WALL_FRAMES; i++) seen.push(wallFrame(((i + 0.5) / WALL_FRAMES) * WALL_LOOP_SECONDS))
    expect(seen).toEqual([...Array(WALL_FRAMES).keys()])
    expect(wallFrame(0)).toBe(0)
    expect(wallFrame(WALL_LOOP_SECONDS * 3 + 0.01)).toBe(0)
    expect(wallFrame(-0.01)).toBe(WALL_FRAMES - 1)
  })
})

describe('wall sprites', () => {
  it('paints the strip once per cell size and pixel ratio, then only copies', () => {
    const fake = fakeCanvas()
    const walls = createWallSprites(() => fake.canvas.ownerDocument.createElement('canvas'))
    for (let i = 0; i < 40; i++) expect(walls.draw(fake.rec.ctx, 100 + i, 80, 48, 2, i * 0.3)).toBe(true)
    expect(walls.builds()).toBe(1)
    expect(fake.rec.calls.every((c) => c.name === 'drawImage')).toBe(true)
    expect(fake.offscreen[0]!.problems).toEqual([])
    expect(fake.offscreen[0]!.depth).toBe(0)
    walls.draw(fake.rec.ctx, 100, 80, 40, 2, 0)
    walls.draw(fake.rec.ctx, 100, 80, 40, 3, 0)
    walls.draw(fake.rec.ctx, 100, 80, 40, 3, 1)
    expect(walls.builds()).toBe(3)
  })

  it('copies one frame, one to one, onto whole device pixels', () => {
    const fake = fakeCanvas()
    const walls = createWallSprites(() => fake.canvas.ownerDocument.createElement('canvas'))
    // An odd cell at a fractional pixel ratio: the worst case for alignment.
    walls.draw(fake.rec.ctx, 117.5, 62.5, 35, 2.625, 1.2)
    const [, sx, sy, sw, sh, dx, dy, dw, dh] = fake.rec.calls[0]!.args as number[]
    expect(sx! % sw!).toBe(0)
    expect(sy).toBe(0)
    expect(sw).toBe(sh)
    expect(dw! * 2.625).toBeCloseTo(sw!)
    expect(dh! * 2.625).toBeCloseTo(sh!)
    expect(dx! * 2.625).toBeCloseTo(Math.round(dx! * 2.625))
    expect(dy! * 2.625).toBeCloseTo(Math.round(dy! * 2.625))
    // And centred on the cell to within half a device pixel.
    expect(Math.abs(dx! + dw! / 2 - 117.5) * 2.625).toBeLessThanOrEqual(0.5 + 1e-9)
  })

  it('says so when it has no canvas to paint on', () => {
    const fake = fakeCanvas()
    const walls = createWallSprites(() => null)
    expect(walls.draw(fake.rec.ctx, 100, 80, 48, 2, 0)).toBe(false)
    expect(fake.rec.calls).toHaveLength(0)
  })
})
