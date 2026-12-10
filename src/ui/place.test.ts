import { describe, expect, it } from 'vitest'
import { fitCamera, type Rect } from '../render/camera.ts'
import { TEST_LEVELS } from '../sim/fixtures.ts'
import {
  arrowToward,
  CAPTION_SIDE_BAND,
  CAPTION_SIDE_BAND_MIN,
  CAPTION_TOP_BAND,
  captionDock,
  captionSideBand,
  clearanceForCell,
  DOCK_GROW_MAX,
  selectionMode,
  STRIP_BAND,
  stripDock,
  TAIL_ROOM,
  EDGE_MARGIN,
  panelBounds,
  panelMaxHeight,
  placePanel,
  stageBesideCaption,
  type Placement,
  type Size,
} from './place.ts'

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })

/** Distance from a point to a rectangle (0 when inside). */
function gap(p: { x: number; y: number }, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width))
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height))
  return Math.max(dx, dy)
}

function box(spot: Placement, size: Size): Rect {
  return rect(spot.x, spot.y, size.width, size.height)
}

function inside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

// a desktop: top bar 58 px, tray 140 px
const SCREEN = rect(0, 0, 1280, 800)
const FIELD = rect(0, 58, 1280, 602)
const PANEL: Size = { width: 292, height: 300 }
/**
 * The largest cell any of the frozen fixture beds gets in `field`: the worst case for the panel among
 * boards of the sizes the screens below were measured with. The fixtures, not the campaign: the literal
 * screens and panels here go with these boards, and a new shipping level (a small one has huge cells)
 * must not move them.
 */
function cellIn(field: Rect): number {
  return Math.max(...TEST_LEVELS.map((level) => fitCamera(level.cols, level.rows, field).cell))
}

/** The clearance the HUD uses for a plant on a level fitted into `field`. */
const clearIn = (field: Rect): number => clearanceForCell(cellIn(field))
const CLEAR = clearIn(FIELD)

describe('clearanceForCell', () => {
  it('clears half of the cell the camera really drew, plus the tail', () => {
    expect(clearanceForCell(48)).toBe(24 + TAIL_ROOM)
    // whatever size the shell says: nothing is assumed about the level or the camera
    expect(clearanceForCell(150)).toBe(75 + TAIL_ROOM)
    expect(clearanceForCell(18)).toBe(9 + TAIL_ROOM)
  })

  it('keeps the panel off a cell larger than the free field could suggest', () => {
    // a cell the size of a third of a phone's field: no estimate from the field would have guessed it
    const field = rect(0, 57, 390, 601)
    const anchor = { x: 195, y: 300 }
    const cell = 130
    const panel = { width: 292, height: 160 }
    const spot = placePanel(anchor, panel, field, rect(0, 0, 390, 844), clearanceForCell(cell))
    expect(gap(anchor, box(spot, panel))).toBeGreaterThanOrEqual(cell / 2 + TAIL_ROOM - 1e-6)
  })
})

describe('placePanel', () => {
  it('sits above the plant when there is room, centred on it', () => {
    const spot = placePanel({ x: 640, y: 500 }, PANEL, FIELD, SCREEN, CLEAR)
    expect(spot.side).toBe('above')
    expect(spot.y + PANEL.height).toBe(500 - CLEAR)
    expect(spot.x).toBe(640 - PANEL.width / 2)
    expect(spot.tail).toBe(PANEL.width / 2)
    expect(spot.clear).toBe(true)
  })

  it('goes below a plant near the top bar', () => {
    const spot = placePanel({ x: 640, y: 120 }, PANEL, FIELD, SCREEN, CLEAR)
    expect(spot.side).toBe('below')
    expect(spot.y).toBe(120 + CLEAR)
  })

  it('slides along the edge near a corner, and the tail still points at the plant', () => {
    const anchor = { x: 30, y: 500 }
    const spot = placePanel(anchor, PANEL, FIELD, SCREEN, CLEAR)
    expect(spot.side).toBe('above')
    expect(spot.x).toBe(EDGE_MARGIN)
    // the tail cannot sit on the rounded corner, so it stops short of the plant's x
    expect(spot.tail).toBeGreaterThanOrEqual(20)
    expect(spot.tail).toBeLessThan(PANEL.width / 2)
  })

  it('goes beside the plant where the field is too low for above or below', () => {
    // a low landscape phone: top bar 54 px, tray column on the right
    const screen = rect(0, 0, 844, 390)
    const field = rect(0, 54, 650, 336)
    const panel = { width: 268, height: 290 }
    const right = placePanel({ x: 200, y: 220 }, panel, field, screen, clearIn(field))
    expect(right.side).toBe('right')
    expect(right.x).toBe(200 + clearIn(field))
    expect(inside(box(right, panel), field)).toBe(true)
    const left = placePanel({ x: 520, y: 220 }, panel, field, screen, clearIn(field))
    expect(left.side).toBe('left')
    expect(left.x + panel.width).toBe(520 - clearIn(field))
    expect(inside(box(left, panel), field)).toBe(true)
  })

  it('may lie over a bar, but never over the cell, when the free field is too small', () => {
    // 360 x 640: no side of a mid-field plant has room for the panel inside the field
    const screen = rect(0, 0, 360, 640)
    const field = rect(0, 57, 360, 398)
    const panel = { width: 292, height: 276 }
    const anchor = { x: 180, y: 240 }
    const spot = placePanel(anchor, panel, field, screen, clearIn(field))
    expect(spot.clear).toBe(true)
    expect(inside(box(spot, panel), screen)).toBe(true)
    expect(inside(box(spot, panel), field)).toBe(false)
    expect(gap(anchor, box(spot, panel))).toBeGreaterThanOrEqual(clearIn(field) - 1e-6)
  })

  it('lies over the tray, not over the top bar, when a mid-field plant leaves no room in the field', () => {
    // 390 x 844 with a 57 px top bar and a 186 px tray: the wall the tutorial asks the player to tap
    const screen = rect(0, 0, 390, 844)
    const field = rect(0, 57, 390, 601)
    const panel = { width: 292, height: 305 }
    const anchor = { x: 195, y: 357 }
    // above would fit on the screen too, but only by covering the whole top bar
    expect(anchor.y - clearIn(field) - panel.height).toBeGreaterThanOrEqual(EDGE_MARGIN)
    const spot = placePanel(anchor, panel, field, screen, clearIn(field))
    expect(spot.side).toBe('below')
    expect(spot.clear).toBe(true)
    expect(spot.y).toBeGreaterThanOrEqual(field.y)
    expect(inside(box(spot, panel), screen)).toBe(true)
  })

  it('keeps off the bars across the push axis even when it had to leave the field along it', () => {
    // right of the plant only fits by overlapping the tray column; vertically it stays under the top bar
    const screen = rect(0, 0, 844, 390)
    const field = rect(0, 54, 650, 336)
    const panel = { width: 300, height: 300 }
    const spot = placePanel({ x: 325, y: 220 }, panel, field, screen, clearIn(field))
    expect(spot.side).toBe('right')
    expect(spot.y).toBeGreaterThanOrEqual(field.y + EDGE_MARGIN)
    expect(spot.y + panel.height).toBeLessThanOrEqual(field.y + field.height - EDGE_MARGIN)
  })

  it('admits defeat only when the panel fits nowhere clear, and still stays on screen', () => {
    const screen = rect(0, 0, 320, 300)
    const panel = { width: 292, height: 280 }
    const spot = placePanel({ x: 160, y: 150 }, panel, screen, screen, clearIn(screen))
    expect(spot.clear).toBe(false)
    expect(inside(box(spot, panel), screen)).toBe(true)
  })

  it('never leaves the screen or covers the cell, wherever the plant stands', () => {
    const cases: { screen: Rect; field: Rect; panel: Size }[] = [
      { screen: SCREEN, field: FIELD, panel: PANEL },
      { screen: rect(0, 0, 390, 844), field: rect(0, 57, 390, 610), panel: { width: 292, height: 300 } },
      { screen: rect(0, 0, 360, 640), field: rect(0, 57, 360, 398), panel: { width: 292, height: 276 } },
      { screen: rect(0, 0, 844, 390), field: rect(0, 54, 650, 336), panel: { width: 268, height: 290 } },
    ]
    for (const { screen, field, panel } of cases) {
      for (let fx = 0.04; fx < 1; fx += 0.115) {
        for (let fy = 0.04; fy < 1; fy += 0.115) {
          const anchor = { x: field.x + field.width * fx, y: field.y + field.height * fy }
          const spot = placePanel(anchor, panel, field, screen, clearIn(field))
          const where = `${screen.width}x${screen.height} at ${fx.toFixed(2)},${fy.toFixed(2)}`
          expect(inside(box(spot, panel), screen), where).toBe(true)
          expect(spot.clear, where).toBe(true)
          expect(gap(anchor, box(spot, panel)), where).toBeGreaterThanOrEqual(clearIn(field) - 1e-6)
          // the tail stays on the edge it belongs to
          const along = spot.side === 'above' || spot.side === 'below' ? panel.width : panel.height
          expect(spot.tail, where).toBeGreaterThan(0)
          expect(spot.tail, where).toBeLessThan(along)
        }
      }
    }
  })

  it('honours a custom clearance', () => {
    const spot = placePanel({ x: 640, y: 500 }, PANEL, FIELD, SCREEN, 80)
    expect(spot.y + PANEL.height).toBe(420)
  })
})

describe('the floating panel never lies on the top bar', () => {
  // a low landscape phone: top bar 55 px, the fullest tray a column on the right
  const screen = rect(0, 0, 844, 390)
  const stage = rect(0, 55, 484, 335)

  it('may lie over the tray, never above the stage', () => {
    expect(panelBounds(screen, stage)).toEqual(rect(0, 55, 844, 335))
    // a phone held upright: the tray below the stage is in bounds, the top bar is not
    expect(panelBounds(rect(0, 0, 500, 900), rect(0, 60, 500, 600))).toEqual(rect(0, 60, 500, 840))
  })

  it('is never taller than its bounds hold', () => {
    expect(panelMaxHeight(panelBounds(screen, stage))).toBe(335 - 2 * EDGE_MARGIN)
    expect(panelMaxHeight(rect(0, 0, 100, 10))).toBe(0)
  })

  it('stands below the top bar beside a plant in the middle of a stage too narrow for it', () => {
    // the panel cannot fit beside the plant inside the stage, so it lies over the tray; and a panel
    // as tall as its bounds allow is clamped into them, not into the whole window
    const bounds = panelBounds(screen, stage)
    const panel = { width: 268, height: panelMaxHeight(bounds) }
    const anchor = { x: 242, y: 196 }
    const spot = placePanel(anchor, panel, stage, bounds, clearanceForCell(30))
    expect(spot.y).toBeGreaterThanOrEqual(stage.y)
    expect(spot.y + panel.height).toBeLessThanOrEqual(screen.y + screen.height)
    expect(spot.clear).toBe(true)
    // before: with the whole window as bounds, the same panel rose over the top bar
    const taller = { width: 268, height: 330 }
    const old = placePanel(anchor, taller, stage, screen, clearanceForCell(30))
    expect(old.y).toBeLessThan(stage.y)
  })
})

describe('arrowToward', () => {
  const bubble = rect(100, 70, 300, 60)

  it('points down at a control in a tray below, leaning toward it', () => {
    const arrow = arrowToward(bubble, rect(300, 700, 80, 70))
    expect(arrow.edge).toBe('bottom')
    expect(arrow.offset).toBe(340 - 100)
  })

  it('points sideways at a control in a tray column on the right', () => {
    const arrow = arrowToward(rect(100, 70, 440, 60), rect(660, 66, 84, 70))
    expect(arrow.edge).toBe('right')
    expect(arrow.offset).toBeGreaterThan(0)
    expect(arrow.offset).toBeLessThan(60)
  })

  it('points up or left when that is where the control is', () => {
    expect(arrowToward(rect(100, 400, 300, 60), rect(200, 10, 44, 44)).edge).toBe('top')
    expect(arrowToward(rect(400, 70, 300, 60), rect(10, 80, 44, 44)).edge).toBe('left')
  })

  it('keeps the arrow off the corners', () => {
    const far = arrowToward(bubble, rect(900, 700, 80, 70))
    expect(far.edge).toBe('bottom')
    expect(far.offset).toBeLessThanOrEqual(300 - 22)
    const near = arrowToward(bubble, rect(0, 700, 40, 70))
    expect(near.offset).toBeGreaterThanOrEqual(22)
  })
})

describe('captionDock', () => {
  it('hangs the caption from the top of a tall or roomy stage', () => {
    expect(captionDock(rect(0, 57, 390, 601))).toBe('top')
    expect(captionDock(rect(0, 57, 360, 397))).toBe('top')
    expect(captionDock(rect(0, 59, 1280, 601))).toBe('top')
  })

  it('stands it at the left of a low, wide stage, where a square bed keeps more room', () => {
    // phones on their side: 844 x 390 and 667 x 375, beside a 194 px tray column
    expect(captionDock(rect(0, 55, 650, 335))).toBe('side')
    expect(captionDock(rect(0, 55, 473, 320))).toBe('side')
  })

  it('keeps it on top of a low stage that is not wide enough for the band', () => {
    expect(captionDock(rect(0, 55, 420, 400))).toBe('top')
  })

  it('narrows the band to the room a square bed leaves, on the smallest phones on their side', () => {
    // 844 x 390: room to spare, the full band
    expect(captionSideBand(rect(0, 55, 650, 335))).toBe(CAPTION_SIDE_BAND)
    // 640 x 360 and 667 x 375: exactly the room beside a square bed
    expect(captionSideBand(rect(0, 55, 446, 305))).toBe(141)
    expect(captionSideBand(rect(0, 55, 473, 320))).toBe(153)
    // 568 x 320: never narrower than the words need
    expect(captionSideBand(rect(0, 55, 374, 265))).toBe(CAPTION_SIDE_BAND_MIN)
    expect(captionDock(rect(0, 55, 374, 265))).toBe('side')
    expect(stageBesideCaption(rect(0, 55, 446, 305))).toEqual(rect(141, 55, 305, 305))
  })

  it('leaves the rest of the stage for the bed', () => {
    const tall = rect(0, 57, 390, 601)
    expect(stageBesideCaption(tall)).toEqual(rect(0, 57 + CAPTION_TOP_BAND, 390, 601 - CAPTION_TOP_BAND))
    const low = rect(10, 55, 650, 335)
    expect(stageBesideCaption(low)).toEqual(rect(10 + CAPTION_SIDE_BAND, 55, 650 - CAPTION_SIDE_BAND, 335))
  })
})

describe('the selection layout', () => {
  it('docks the selection in the tray on a narrow screen and floats it beside the plant on a wide one', () => {
    expect(selectionMode(true, 0)).toBe('dock')
    expect(selectionMode(false, 0)).toBe('float')
    expect(selectionMode(false, 3)).toBe('float')
  })

  it('docks a wall with as many grow options as the row holds, and floats one with more', () => {
    expect(selectionMode(true, DOCK_GROW_MAX)).toBe('dock')
    expect(selectionMode(true, DOCK_GROW_MAX + 1)).toBe('float')
  })
})

describe("the strip with the padlock's words", () => {
  const stage = rect(0, 57, 360, 340)
  const cell = 34
  const bottom = stage.y + stage.height

  it('lies along the bottom edge, above the docked sheet, while the plant stands clear of it', () => {
    expect(stripDock({ y: stage.y + cell / 2, cell }, stage)).toBe('bottom')
    expect(stripDock({ y: stage.y + stage.height / 2, cell }, stage)).toBe('bottom')
  })

  it('moves to the top edge when the selected plant stands in the last row', () => {
    expect(stripDock({ y: bottom - cell / 2, cell }, stage)).toBe('top')
  })

  it('never lies over the selected plant, whichever row of the bed it stands in', () => {
    for (let row = 0; row * cell + cell <= stage.height; row++) {
      const anchor = { y: stage.y + row * cell + cell / 2, cell }
      const dock = stripDock(anchor, stage)
      const band =
        dock === 'bottom' ? rect(0, bottom - STRIP_BAND, 360, STRIP_BAND) : rect(0, stage.y, 360, STRIP_BAND)
      const plantTop = anchor.y - cell / 2
      const plantBottom = anchor.y + cell / 2
      const overlap = Math.min(plantBottom, band.y + band.height) - Math.max(plantTop, band.y)
      expect(overlap, `row ${row}`).toBeLessThanOrEqual(0)
    }
  })

  it('turns exactly where the cell would reach into the band', () => {
    expect(stripDock({ y: bottom - STRIP_BAND - cell / 2, cell }, stage)).toBe('bottom')
    expect(stripDock({ y: bottom - STRIP_BAND - cell / 2 + 1, cell }, stage)).toBe('top')
  })
})
