/**
 * Where the bed goes in the stage (the room the HUD leaves between its bars). Pure, so it is tested in
 * Node; the shell asks it for the camera every frame.
 */
import { fitCamera, type Camera, type Rect } from '../render/camera.ts'
import { stageBesideCaption } from '../ui/place.ts'

/** Room left around the field, in cells: burrows and the apple's leaf poke out of the bed. */
export const CAMERA_MARGIN = 0.6

/**
 * Cells are never shrunk below this share of their free size to make room for the tutorial caption. On
 * a screen too small for that the bed stays put and the caption lies over its edge; the bubble lets taps
 * through there (hud.css), so it still blocks nothing. place.ts sizes the caption's band so that this
 * does not happen down to a 568 x 320 phone on its side (fit.test.ts).
 */
export const MIN_TUTORIAL_SHRINK = 0.8

/**
 * The camera for a cols x rows level in `stage`. With the tutorial on, the caption bubble hangs from the
 * top of the stage, or stands in a band at its left when the stage is low (the HUD asks the same
 * captionDock). Where the bed would reach under it, the level is fitted clear of it instead, for the
 * whole attempt, so the bed never jumps.
 */
export function fitField(cols: number, rows: number, stage: Rect, tutorial: boolean): Camera {
  const free = fitCamera(cols, rows, stage, { margin: CAMERA_MARGIN })
  if (!tutorial) return free
  const clear = stageBesideCaption(stage)
  const bedLeft = free.originX - CAMERA_MARGIN * free.cell
  const bedTop = free.originY - CAMERA_MARGIN * free.cell
  if (bedLeft >= clear.x && bedTop >= clear.y) return free
  const fitted = fitCamera(cols, rows, clear, { margin: CAMERA_MARGIN })
  return fitted.cell >= free.cell * MIN_TUTORIAL_SHRINK ? fitted : free
}
