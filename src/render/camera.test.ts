import { describe, expect, it } from 'vitest'
import {
  cellCentreToScreen,
  fieldSize,
  fitCamera,
  gridToScreen,
  headingToScreenAngle,
  headingToScreenVector,
  screenToCell,
  screenToGrid,
} from './camera.ts'

describe('camera', () => {
  it('fits the field inside the area with square cells, centred', () => {
    const area = { x: 0, y: 60, width: 800, height: 500 }
    const cam = fitCamera(12, 9, area)
    expect(cam.transposed).toBe(false)
    expect(cam.cell).toBeGreaterThan(0)
    const size = fieldSize(cam)
    const right = cam.originX + size.width
    const bottom = cam.originY + size.height
    expect(cam.originX).toBeGreaterThanOrEqual(area.x)
    expect(cam.originY).toBeGreaterThanOrEqual(area.y)
    expect(right).toBeLessThanOrEqual(area.x + area.width)
    expect(bottom).toBeLessThanOrEqual(area.y + area.height)
    expect(Math.abs(cam.originX - area.x - (area.x + area.width - right))).toBeLessThanOrEqual(1)
  })

  it('respects the maximum cell size', () => {
    const cam = fitCamera(5, 5, { x: 0, y: 0, width: 4000, height: 4000 }, { maxCell: 80 })
    expect(cam.cell).toBe(80)
  })

  it('round-trips grid and screen coordinates', () => {
    const cam = fitCamera(12, 9, { x: 10, y: 20, width: 900, height: 600 })
    const s = gridToScreen(cam, 3.5, 4.5)
    const g = screenToGrid(cam, s.x, s.y)
    expect(g.x).toBeCloseTo(3.5)
    expect(g.y).toBeCloseTo(4.5)
    expect(screenToCell(cam, s.x, s.y)).toEqual({ x: 3, y: 4 })
    expect(cellCentreToScreen(cam, 4 * 12 + 3)).toEqual(s)
  })

  it('returns null outside the field', () => {
    const cam = fitCamera(12, 9, { x: 0, y: 0, width: 900, height: 600 })
    const size = fieldSize(cam)
    expect(screenToCell(cam, cam.originX - 1, cam.originY + 5)).toBeNull()
    expect(screenToCell(cam, cam.originX + size.width + 1, cam.originY + 5)).toBeNull()
    expect(screenToCell(cam, cam.originX + 5, cam.originY + size.height)).toBeNull()
    expect(screenToCell(cam, cam.originX, cam.originY)).toEqual({ x: 0, y: 0 })
  })
})

describe('transposed camera', () => {
  const phone = { x: 0, y: 90, width: 390, height: 560 }

  it('turns a wide level sideways on a tall screen, and only then', () => {
    const wide = fitCamera(13, 10, phone)
    expect(wide.transposed).toBe(true)
    expect(wide.cell).toBeGreaterThan(fitCamera(13, 10, phone, { transpose: false }).cell)
    expect(fitCamera(13, 10, { x: 0, y: 0, width: 1200, height: 700 }).transposed).toBe(false)
    expect(fitCamera(9, 9, phone).transposed).toBe(false)
  })

  it('still fits inside the area', () => {
    const cam = fitCamera(13, 10, phone)
    const size = fieldSize(cam)
    expect(size.width).toBe(10 * cam.cell)
    expect(size.height).toBe(13 * cam.cell)
    expect(cam.originX + size.width).toBeLessThanOrEqual(phone.x + phone.width)
    expect(cam.originY + size.height).toBeLessThanOrEqual(phone.y + phone.height)
  })

  it('round-trips every cell', () => {
    const cam = fitCamera(13, 10, phone)
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 13; x++) {
        const s = gridToScreen(cam, x + 0.5, y + 0.5)
        expect(screenToCell(cam, s.x, s.y)).toEqual({ x, y })
      }
    }
  })

  it('maps grid x down the screen and grid y across it', () => {
    const cam = fitCamera(13, 10, phone)
    const a = gridToScreen(cam, 0.5, 0.5)
    const alongX = gridToScreen(cam, 5.5, 0.5)
    const alongY = gridToScreen(cam, 0.5, 5.5)
    expect(alongX.x).toBe(a.x)
    expect(alongX.y).toBeGreaterThan(a.y)
    expect(alongY.y).toBe(a.y)
    expect(alongY.x).toBeGreaterThan(a.x)
  })

  it('rotates headings to match', () => {
    const upright = fitCamera(13, 10, phone, { transpose: false })
    const flipped = fitCamera(13, 10, phone, { transpose: true })
    expect(headingToScreenVector(upright, 1)).toEqual({ x: 1, y: 0 }) // east is right
    expect(headingToScreenVector(upright, 2)).toEqual({ x: 0, y: 1 }) // south is down
    expect(headingToScreenVector(flipped, 1)).toEqual({ x: 0, y: 1 }) // east is drawn downwards
    expect(headingToScreenVector(flipped, 2)).toEqual({ x: 1, y: 0 }) // south is drawn rightwards
    expect(headingToScreenAngle(upright, 1)).toBeCloseTo(0)
    expect(headingToScreenAngle(upright, 2)).toBeCloseTo(Math.PI / 2)
    expect(headingToScreenAngle(flipped, 1)).toBeCloseTo(Math.PI / 2)
  })
})
