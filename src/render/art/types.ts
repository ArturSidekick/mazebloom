/**
 * The art contract. All art is vector shapes drawn in code; there are no image files.
 *
 * Every draw function works in CELL UNITS: before calling, the caller translates to the centre of the
 * cell and scales so that 1 unit = one cell. +x is screen right, +y is screen down. A plant should fill
 * roughly the central 0.8 x 0.8 of its cell; nothing may rely on the pixel size except line widths, which
 * use `px` (the size of one CSS pixel in cell units) to stay crisp: lineWidth = Math.max(OUTLINE, 1.5 * px).
 *
 * Draw functions are pure with respect to the canvas state: they save() and restore() around their work
 * and never read the clock; all motion comes from the pose.
 */

export interface PlantPose {
  /** One CSS pixel, in cell units (1 / cell size). */
  px: number
  /** Seconds, free-running; for idle sway. */
  t: number
  /** Attack animation progress: 0 = idle, runs 0 -> 1 over the strike and its recovery. */
  attack: number
  /** Screen angle in radians of the arm a line attacker thrust down (0 = right, clockwise). */
  attackAngle: number
  /** How far the strike reached, in cells (line attackers). */
  reach: number
  /** 1 = just planted during a wave, falling to 0 = rooted and ready. Draw the plant small with a radial timer. */
  rooting: number
  /** Placement pop: 0 = just placed, 1 = settled. Scale 0.7 -> 1.15 -> 1.0 over it. */
  pop: number
  /**
   * 1, 2 or 3. Changes the sprite itself: sturdier at 2, and one more part at 3. The pips that count
   * the tier are not part of the sprite (drawTierPips): they keep their size while the plant pops.
   */
  tier: number
  /**
   * 0..1: how far its cooldown has run (1 = ready to strike again). Slow, heavy plants draw back by it, so
   * their rhythm is read before the blow: the Arrowleaf's leaves cock back as its next dart comes due.
   */
  ready: number
}

export interface InsectPose {
  px: number
  /** Seconds, free-running. */
  t: number
  /** Total cells walked; legs and body wiggle are driven by this, so leg rate follows real speed. */
  walked: number
  /** Health left, 0..1. Health bars are drawn by the renderer, not here. */
  hp: number
  slowed: boolean
  burning: boolean
  sprayed: boolean
  /** Its hp is under the limp share (sim isLimping): an uneven gait and a notched shell. */
  limping: boolean
  /**
   * 0 = no burr; otherwise the share of its burr's wear still left, 1 -> 0 (1 for a burr that never wears
   * off). Drawn as a burr on its back that loses hooks one by one: a count, not a tint.
   */
  burr: number
}

export interface ApplePose {
  px: number
  t: number
  bitesLeft: number
  maxBites: number
  /** Unit vector from the apple toward the nearest insect on screen, or (0, 0) when there is none. */
  lookX: number
  lookY: number
  /** 0..1: how frightened it is (an insect is close). It shivers. */
  fear: number
  /** 1 right after a bite, falling to 0. It flinches. */
  flinch: number
}
