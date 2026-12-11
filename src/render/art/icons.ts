/**
 * Sprites as small canvases for the DOM HUD (plant cards, wave previews, the bonus tray, the dew
 * counter). They are still pictures of the same draw functions, so the HUD can never drift from the field.
 * The marks of the full game are here too: stars, the padlock, and a picture for each rule, trait and
 * Dare. The renderer draws every icon; the HUD only places them.
 *
 * The one place outside the dev pages where the renderer reads src/data: the menu has no world, so its
 * insect portrait takes the shipping body size. Every caller that has a world passes the size from it
 * (the tray is told it with each wave), and src/render/isolation.test.ts holds the renderer to that.
 */
import { INSECTS } from '../../data/insects.ts'
import type { BonusId, Dare, FeatureId, InsectId, PlantId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import { drawApple } from './apple.ts'
import { drawInsect } from './insects.ts'
import { drawPlant } from './plants.ts'
import { dewPath, drawBonusIcon, drawDew, drawScissors, drawStar, drawTierPips } from './props.ts'
import {
  TAU,
  buildScallop,
  circle,
  detailW,
  fill,
  fillInk,
  lineW,
  roundRect,
  stroke,
  traceScallop,
  type Ctx,
} from './shared.ts'

/**
 * Draws one icon. The context is set up like a cell on the field: the origin is the centre of the icon
 * and 1 unit is its full width. `px` is one CSS pixel in those units, for line widths.
 */
export type IconDraw = (ctx: Ctx, px: number) => void

/** A square canvas `sizeCssPx` wide on the page, with a backing store sized for the device pixel ratio. */
export function iconCanvas(sizeCssPx: number, draw: IconDraw): HTMLCanvasElement {
  const ratio = Math.max(1, globalThis.devicePixelRatio || 1)
  const canvas = document.createElement('canvas')
  const side = Math.max(1, Math.round(sizeCssPx * ratio))
  canvas.width = side
  canvas.height = side
  canvas.style.width = `${sizeCssPx}px`
  canvas.style.height = `${sizeCssPx}px`
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(side, 0, 0, side, side / 2, side / 2)
    draw(ctx, 1 / sizeCssPx)
  }
  return canvas
}

/** Draws at `k` times size about the centre, keeping `px` honest so outlines stay the same weight. */
function scaled(k: number, dy: number, draw: IconDraw): IconDraw {
  return (ctx, px) => {
    ctx.save()
    ctx.translate(0, dy)
    ctx.scale(k, k)
    draw(ctx, px / k)
    ctx.restore()
  }
}

/**
 * A plant as the field draws it at `tier`: the tier's own sprite with its bud pips. Left out, tier 1.
 */
export function plantIcon(kind: PlantId, size: number, tier = 1): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.94, 0, (ctx, px) => {
      drawPlant(ctx, kind, {
        px,
        t: 0,
        attack: 0,
        attackAngle: 0,
        reach: 0,
        rooting: 0,
        pop: 1,
        tier,
        ready: 1,
        wilt: 0,
        haste: 0,
      })
      drawTierPips(ctx, tier, px)
    }),
  )
}

/**
 * Insects are drawn to fill the icon whatever their size on the field, heading up and to the right.
 * `body` is the body length in cells (InsectDef.size of the world shown); it sets how heavy the lines
 * are drawn, which is visible at chip size. Left out, it is the shipping roster's: for the menu only.
 */
export function insectIcon(kind: InsectId, size: number, body = INSECTS[kind].size): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.62 / body, 0, (ctx, px) => {
      ctx.rotate(-0.4)
      drawInsect(ctx, kind, body, {
        px,
        t: 0,
        walked: 0.07,
        hp: 1,
        slowed: false,
        burning: false,
        sprayed: false,
        limping: false,
        burr: 0,
        healed: false,
        dashing: false,
        carrying: false,
      })
    }),
  )
}

export function bonusIcon(bonus: BonusId, size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.92, 0.02, (ctx, px) => drawBonusIcon(ctx, bonus, px, 0)),
  )
}

export function dewIcon(size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(1.05, 0.02, (ctx, px) => drawDew(ctx, px)),
  )
}

export function appleIcon(size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.88, 0.06, (ctx, px) =>
      drawApple(ctx, { px, t: 0, bitesLeft: 1, maxBites: 1, lookX: 0, lookY: 0, fear: 0, flinch: 0 }),
    ),
  )
}

// ---------------------------------------------------------------------------------------------------
// Marks of the full game: stars, the padlock, and one small picture for each rule, trait and Dare.
// They are read at 16 px beside a number, so each is one bold shape with the ink outline, told from
// the others by its silhouette. Colour only supports: none of them is red.

/** The house style for an icon drawn here: round joins and caps, and the canvas state put back. */
function inked(draw: IconDraw): IconDraw {
  return (ctx, px) => {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    draw(ctx, px)
    ctx.restore()
  }
}

/** A line of colour with the ink outline round it, like the stick of the match. */
function band(ctx: Ctx, colour: string, width: number, outline: number): void {
  stroke(ctx, PALETTE.ink, width + 2 * outline)
  stroke(ctx, colour, width)
}

/** Rush: two chevrons, the marching chevrons of the trail coming on faster. */
const chevrons: IconDraw = (ctx, px) => {
  ctx.beginPath()
  for (const x of [-0.17, 0.19]) {
    ctx.moveTo(x - 0.13, -0.3)
    ctx.lineTo(x + 0.13, 0)
    ctx.lineTo(x - 0.13, 0.3)
  }
  band(ctx, PALETTE.tealLight, Math.max(0.09, 1.4 * px), lineW(px))
}

/** Paving: four flagstones in a staggered bond, the joints darker than the stones. */
const flagstones: IconDraw = (ctx, px) => {
  const w = lineW(px)
  const joint = Math.max(0.05, 1.1 * px)
  const edge = 0.42
  roundRect(ctx, -edge, -edge, 2 * edge, 2 * edge, 0.1)
  fillInk(ctx, PALETTE.pavingDark, w)
  const lo = -edge + w / 2 + joint * 0.6
  const hi = -lo
  const stone = (x0: number, y0: number, x1: number, y1: number, colour: string): void => {
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 0.035)
    fill(ctx, colour)
  }
  const half = joint / 2
  stone(lo, lo, 0.09 - half, -half, PALETTE.pavingLight)
  stone(0.09 + half, lo, hi, -half, PALETTE.paving)
  stone(lo, half, -0.1 - half, hi, PALETTE.paving)
  stone(-0.1 + half, half, hi, hi, PALETTE.pavingLight)
}

const ROSETTE = buildScallop(6, 0.19, 0.37, 2, -Math.PI / 2)

/**
 * A tier: a plant seen from above with the bud pips of that tier at its base, one for tier 2 and two
 * for tier 3, as on the field. The count is the readout, so the pips are as bold as the plant.
 */
function tierMark(pips: number): IconDraw {
  return (ctx, px) => {
    const w = lineW(px)
    ctx.save()
    ctx.translate(0, -0.13)
    traceScallop(ctx, ROSETTE)
    fillInk(ctx, PALETTE.leafLight, w)
    circle(ctx, 0, 0, 0.075)
    fill(ctx, PALETTE.leafDark)
    ctx.restore()
    const spread = pips > 1 ? 0.19 : 0
    for (let i = 0; i < pips; i++) {
      circle(ctx, (i * 2 - (pips - 1)) * spread, 0.335, 0.095)
      fillInk(ctx, PALETTE.sprout, w)
    }
  }
}

/** Stars: one star in front and two smaller behind it, the three goals of a level. */
const threeStars: IconDraw = (ctx, px) => {
  const star = (x: number, y: number, k: number, turn: number): void => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(turn)
    ctx.scale(k, k)
    drawStar(ctx, px / k, 'filled')
    ctx.restore()
  }
  star(-0.255, -0.2, 0.44, -0.3)
  star(0.255, -0.2, 0.44, 0.3)
  star(0, 0.12, 0.68, 0)
}

/** Armoured: a shield, lit on one half. */
const shield: IconDraw = (ctx, px) => {
  const path = (): void => {
    ctx.beginPath()
    ctx.moveTo(-0.33, -0.38)
    ctx.lineTo(0.33, -0.38)
    ctx.bezierCurveTo(0.34, 0.04, 0.22, 0.3, 0, 0.44)
    ctx.bezierCurveTo(-0.22, 0.3, -0.34, 0.04, -0.33, -0.38)
    ctx.closePath()
  }
  path()
  fill(ctx, PALETTE.rock)
  ctx.save()
  path()
  ctx.clip()
  ctx.fillStyle = PALETTE.rockLight
  ctx.fillRect(-0.5, -0.5, 0.5, 1)
  ctx.restore()
  path()
  stroke(ctx, PALETTE.ink, lineW(px))
}

/** A leaf from (bx, by) to its tip, `half` wide on each side at the middle. */
function leaf(ctx: Ctx, bx: number, by: number, tx: number, ty: number, half: number): void {
  const len = Math.sqrt((tx - bx) * (tx - bx) + (ty - by) * (ty - by))
  const nx = (-(ty - by) / len) * half * 2
  const ny = ((tx - bx) / len) * half * 2
  const mx = (bx + tx) / 2
  const my = (by + ty) / 2
  ctx.beginPath()
  ctx.moveTo(bx, by)
  ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty)
  ctx.quadraticCurveTo(mx - nx, my - ny, bx, by)
  ctx.closePath()
}

/** A limit on plants: a seedling in its mound of soil. */
const seedling: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.beginPath()
  ctx.moveTo(0, 0.3)
  ctx.lineTo(0, 0)
  stroke(ctx, PALETTE.ink, Math.max(0.08, 1.6 * px))
  ctx.beginPath()
  ctx.ellipse(0, 0.42, 0.3, 0.15, 0, Math.PI, Math.PI * 2)
  ctx.closePath()
  fillInk(ctx, PALETTE.wood, w)
  leaf(ctx, 0, 0.04, -0.4, -0.34, 0.12)
  fillInk(ctx, PALETTE.leafLight, w)
  leaf(ctx, 0, 0.04, 0.4, -0.34, 0.12)
  fillInk(ctx, PALETTE.leafLight, w)
}

/** A limit on bonuses: the jar they are kept in, with its lid on. */
const jar: IconDraw = (ctx, px) => {
  const w = lineW(px)
  roundRect(ctx, -0.26, -0.18, 0.52, 0.6, 0.12)
  fillInk(ctx, PALETTE.tealLight, w)
  ctx.beginPath()
  ctx.moveTo(-0.13, 0)
  ctx.lineTo(-0.13, 0.22)
  stroke(ctx, PALETTE.spray, 0.06)
  roundRect(ctx, -0.21, -0.42, 0.42, 0.24, 0.06)
  fillInk(ctx, PALETTE.teal, w)
}

/** Never dig up a plant: the trowel that would do it. */
const trowel: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.rotate(Math.PI / 4)
  ctx.beginPath()
  ctx.moveTo(0, -0.2)
  ctx.lineTo(0, 0)
  stroke(ctx, PALETTE.ink, Math.max(0.09, 1.8 * px))
  roundRect(ctx, -0.08, -0.56, 0.16, 0.38, 0.075)
  fillInk(ctx, PALETTE.woodLight, w)
  ctx.beginPath()
  ctx.moveTo(0, 0.54)
  ctx.quadraticCurveTo(-0.25, 0.32, -0.2, 0)
  ctx.lineTo(0.2, 0)
  ctx.quadraticCurveTo(0.25, 0.32, 0, 0.54)
  ctx.closePath()
  fillInk(ctx, PALETTE.rockLight, w)
  ctx.beginPath()
  ctx.moveTo(0, 0.1)
  ctx.lineTo(0, 0.34)
  stroke(ctx, PALETTE.rock, 0.05)
}

/**
 * A limit on dew: a drop that is half spent. It sits in the top bar beside the dew counter, whose drop
 * is full, so the level line is what tells the two apart.
 */
const dewGauge: IconDraw = (ctx, px) => {
  const level = 0.07
  dewPath(ctx)
  fill(ctx, PALETTE.cream)
  ctx.save()
  dewPath(ctx)
  ctx.clip()
  ctx.fillStyle = PALETTE.dew
  ctx.fillRect(-0.5, level, 1, 0.6)
  ctx.beginPath()
  ctx.moveTo(-0.5, level)
  ctx.lineTo(0.5, level)
  stroke(ctx, PALETTE.ink, detailW(px))
  ctx.restore()
  dewPath(ctx)
  stroke(ctx, PALETTE.ink, lineW(px))
}

/** The padlock: a brass body, an ink shackle with daylight through it, a keyhole. */
const padlock: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.translate(0, -0.04)
  ctx.beginPath()
  ctx.moveTo(-0.17, 0.02)
  ctx.lineTo(-0.17, -0.14)
  ctx.arc(0, -0.14, 0.17, Math.PI, Math.PI * 2)
  ctx.lineTo(0.17, 0.02)
  // Steel with a thin ink edge, so the shackle is seen on a dark button as well as on paper.
  const bar = Math.max(0.15, 2.7 * px)
  stroke(ctx, PALETTE.ink, bar)
  stroke(ctx, PALETTE.rockLight, bar - 2 * Math.max(0.035, 0.8 * px))
  roundRect(ctx, -0.29, -0.03, 0.58, 0.46, 0.09)
  fillInk(ctx, PALETTE.gum, w)
  circle(ctx, 0, 0.15, Math.max(0.055, 0.9 * px))
  fill(ctx, PALETTE.ink)
  ctx.beginPath()
  ctx.moveTo(0, 0.15)
  ctx.lineTo(0, 0.29)
  stroke(ctx, PALETTE.ink, Math.max(0.05, 1.1 * px))
}

/** One drawing per feature; a feature added to the union does not compile until it has one. */
const FEATURE_ICONS: Record<FeatureId, IconDraw> = {
  rush: chevrons,
  paving: flagstones,
  tier2: tierMark(1),
  tier3: tierMark(2),
  stars: threeStars,
}

/**
 * The traits an insect's badge can show. It is the HUD's InsectTrait (src/ui/types.ts), written out
 * here because the renderer may not import the HUD: a trait added there fails to compile where the
 * HUD passes it to traitIcon, until it is added here with its drawing.
 */
export type TraitIconId = 'armoured' | 'boss' | 'unslowable' | 'snips' | 'stench' | 'heals' | 'dashes'

/** A boss: a three-pointed crown with a bead on each point. Gold, as a prize is; never red. */
const crown: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.beginPath()
  ctx.moveTo(-0.36, 0.3)
  ctx.lineTo(-0.4, -0.2)
  ctx.lineTo(-0.18, 0.02)
  ctx.lineTo(0, -0.3)
  ctx.lineTo(0.18, 0.02)
  ctx.lineTo(0.4, -0.2)
  ctx.lineTo(0.36, 0.3)
  ctx.closePath()
  fillInk(ctx, PALETTE.star, w)
  ctx.beginPath()
  ctx.moveTo(-0.3, 0.17)
  ctx.lineTo(0.3, 0.17)
  stroke(ctx, PALETTE.ink, detailW(px))
  ctx.beginPath()
  for (const [x, y] of [
    [-0.4, -0.27],
    [0, -0.37],
    [0.4, -0.27],
  ] as const) {
    ctx.moveTo(x + 0.07, y)
    ctx.arc(x, y, 0.07, 0, TAU)
  }
  fillInk(ctx, PALETTE.flameHot, detailW(px))
}

/** Never slowed: a drop of gum struck through with an ink bar. A shape, so not red. */
const unslowed: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.beginPath()
  ctx.moveTo(0, -0.38)
  ctx.bezierCurveTo(0.1, -0.16, 0.3, 0.0, 0.3, 0.14)
  ctx.arc(0, 0.14, 0.3, 0, Math.PI)
  ctx.bezierCurveTo(-0.3, 0.0, -0.1, -0.16, 0, -0.38)
  ctx.closePath()
  fillInk(ctx, PALETTE.gum, w)
  ctx.beginPath()
  ctx.moveTo(-0.38, 0.38)
  ctx.lineTo(0.38, -0.38)
  band(ctx, PALETTE.cream, Math.max(0.07, 1.4 * px), w)
}

/** Snips: the open scissors the field sets beside a plant a Leafcutter will cut. */
const snips: IconDraw = (ctx, px) => {
  ctx.scale(0.92, 0.92)
  drawScissors(ctx, lineW(px) / 0.92)
}

/** Stench: three curls of smell rising, side by side. */
const curls: IconDraw = (ctx, px) => {
  ctx.beginPath()
  for (const x of [-0.24, 0, 0.24]) {
    ctx.moveTo(x, 0.38)
    ctx.bezierCurveTo(x - 0.16, 0.18, x + 0.16, 0.02, x, -0.14)
    ctx.bezierCurveTo(x - 0.1, -0.24, x + 0.04, -0.38, x + 0.1, -0.32)
  }
  band(ctx, PALETTE.wilt, Math.max(0.08, 1.6 * px), lineW(px))
}

/** Heals: a plus sign made of two leaf bits, as on the Nurse Ant's back. */
const mends: IconDraw = (ctx, px) => {
  const w = lineW(px)
  leaf(ctx, 0, -0.42, 0, 0.42, 0.11)
  fillInk(ctx, PALETTE.leafLight, w)
  leaf(ctx, -0.42, 0, 0.42, 0, 0.11)
  fillInk(ctx, PALETTE.leafLight, w)
}

/** Dashes: a bold arrow with three streaks of dust behind it. */
const charge: IconDraw = (ctx, px) => {
  const w = lineW(px)
  ctx.beginPath()
  for (const y of [-0.18, 0, 0.18]) {
    ctx.moveTo(-0.44, y)
    ctx.lineTo(-0.16, y)
  }
  stroke(ctx, PALETTE.ink, Math.max(0.05, 1.3 * px))
  ctx.beginPath()
  ctx.moveTo(-0.08, -0.12)
  ctx.lineTo(0.12, -0.12)
  ctx.lineTo(0.12, -0.3)
  ctx.lineTo(0.44, 0)
  ctx.lineTo(0.12, 0.3)
  ctx.lineTo(0.12, 0.12)
  ctx.lineTo(-0.08, 0.12)
  ctx.closePath()
  fillInk(ctx, PALETTE.cream, w)
}

const TRAIT_ICONS: Record<TraitIconId, IconDraw> = {
  armoured: shield,
  boss: crown,
  unslowable: unslowed,
  snips,
  stench: curls,
  heals: mends,
  dashes: charge,
}

/** One drawing per kind of Dare: what the Dare counts. A rush Dare wears the mark of the rush rule. */
const DARE_ICONS: Record<Dare['kind'], IconDraw> = {
  maxPlants: seedling,
  maxBonuses: jar,
  neverSell: trowel,
  maxDew: dewGauge,
  minRushes: chevrons,
}

/** The picture of a rule or terrain on its arrival card and in the Field guide. */
export function featureIcon(feature: FeatureId, size: number): HTMLCanvasElement {
  return iconCanvas(size, scaled(0.94, 0, inked(FEATURE_ICONS[feature])))
}

/** The badge of something an insect can do; the HUD always sets its label beside it. */
export function traitIcon(trait: TraitIconId, size: number): HTMLCanvasElement {
  return iconCanvas(size, scaled(0.94, 0, inked(TRAIT_ICONS[trait])))
}

/**
 * A star of a level. The three states differ by shape (see drawStar): `cracked` is the mark of a Dare
 * that is broken, or that the control wearing it would break.
 */
export function starIcon(state: 'empty' | 'filled' | 'cracked', size: number): HTMLCanvasElement {
  return iconCanvas(
    size,
    scaled(0.94, 0, (ctx, px) => drawStar(ctx, px, state)),
  )
}

/** What a level's Dare counts, for the goal in the top bar and the Dare's sentence. */
export function dareIcon(kind: Dare['kind'], size: number): HTMLCanvasElement {
  return iconCanvas(size, scaled(0.94, 0, inked(DARE_ICONS[kind])))
}

/** The padlock of a purchase that is final until the wave ends; it also opens the line that says so. */
export function lockIcon(size: number): HTMLCanvasElement {
  return iconCanvas(size, scaled(0.94, 0, inked(padlock)))
}
