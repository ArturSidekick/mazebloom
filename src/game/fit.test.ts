import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'
import { fitCamera, gridToScreen, type Rect } from '../render/camera.ts'
import { captionDock, stageBesideCaption } from '../ui/place.ts'
import { CAMERA_MARGIN, fitField } from './fit.ts'

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })

/**
 * Stages measured in the real game (the room between the top bar and the tray), from the smallest
 * landscape phone up: 568 x 320, 640 x 360, 667 x 375, 740 x 360, 844 x 390, and the portrait and
 * desktop sizes the suite checks.
 */
const STAGES: Record<string, Rect> = {
  '568x320': rect(0, 55, 374, 265),
  '640x360': rect(0, 55, 446, 305),
  '667x375': rect(0, 55, 473, 320),
  '740x360': rect(0, 55, 546, 305),
  '844x390': rect(0, 55, 650, 335),
  '360x640': rect(0, 57, 360, 397),
  '390x844': rect(0, 57, 390, 601),
  '1280x800': rect(0, 59, 1280, 601),
}

const FIRST = LEVELS[0]!

/** Every cell's square, on screen. */
function cellSquares(cols: number, rows: number, stage: Rect, tutorial: boolean): Rect[] {
  const cam = fitField(cols, rows, stage, tutorial)
  const out: Rect[] = []
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const p = gridToScreen(cam, x, y)
      const q = gridToScreen(cam, x + 1, y + 1)
      out.push(rect(Math.min(p.x, q.x), Math.min(p.y, q.y), cam.cell, cam.cell))
    }
  }
  return out
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('fitField', () => {
  it('without a tutorial, fits the level into the whole stage', () => {
    for (const stage of Object.values(STAGES)) {
      expect(fitField(FIRST.cols, FIRST.rows, stage, false)).toEqual(
        fitCamera(FIRST.cols, FIRST.rows, stage, { margin: CAMERA_MARGIN }),
      )
    }
  })

  it('with the tutorial, no cell of the bed lies in the band the caption takes, down to 568 x 320', () => {
    for (const [name, stage] of Object.entries(STAGES)) {
      const free = stageBesideCaption(stage)
      const band =
        captionDock(stage) === 'side'
          ? rect(stage.x, stage.y, free.x - stage.x, stage.height)
          : rect(stage.x, stage.y, stage.width, free.y - stage.y)
      for (const square of cellSquares(FIRST.cols, FIRST.rows, stage, true)) {
        expect(overlaps(square, band), `${name}: a cell under the caption`).toBe(false)
      }
    }
  })

  it('keeps the cells large enough to play on while it makes room', () => {
    for (const [name, stage] of Object.entries(STAGES)) {
      const plain = fitField(FIRST.cols, FIRST.rows, stage, false).cell
      const taught = fitField(FIRST.cols, FIRST.rows, stage, true).cell
      expect(taught, name).toBeGreaterThanOrEqual(24)
      expect(taught, name).toBeGreaterThanOrEqual(Math.floor(plain * 0.8))
    }
  })
})
