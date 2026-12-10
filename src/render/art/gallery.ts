/**
 * The art review page (dev/gallery.html): every sprite on straw at several cell sizes and in every pose.
 * A development tool, not part of the game; the art library never imports it.
 *
 *   dev/gallery.html                 animated live
 *   dev/gallery.html?t=1.3           time frozen at 1.3 s, for repeatable screenshots
 *   dev/gallery.html?only=insects    one section (plants, wall, insects, shapes, apple, props, icons, scene)
 *   dev/gallery.html?size=32         one cell size
 */
import { BONUS_IDS, BONUSES } from '../../data/bonuses.ts'
import { INSECT_IDS, INSECTS } from '../../data/insects.ts'
import { PLANT_IDS, PLANTS } from '../../data/plants.ts'
import type { InsectId, PlantId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import {
  APPLE_STAGES,
  appleIcon,
  bonusIcon,
  dewIcon,
  drawApple,
  drawBonusIcon,
  drawBurrow,
  drawDew,
  drawInsect,
  drawPlant,
  drawRock,
  insectIcon,
  plantIcon,
} from './index.ts'
import type { InsectPose, PlantPose } from './types.ts'

type Ctx = CanvasRenderingContext2D

interface Tile {
  label: string
  /** Size in cells. */
  w: number
  h: number
  /** Where the origin (the centre of the sprite's cell) sits in the tile, in cells. Default: the middle. */
  ox?: number
  oy?: number
  /** Show the sprite as a flat ink shape, to judge the silhouette alone. */
  silhouette?: boolean
  draw: (ctx: Ctx, px: number, t: number) => void
}

interface Section {
  id: string
  title: string
  note: string
  tiles: Tile[]
  sizes?: number[]
}

const params = new URLSearchParams(location.search)
const frozen = params.has('t')
const frozenT = Number(params.get('t') ?? 0) || 0
const only = params.get('only')
const onlySize = Number(params.get('size') ?? 0) || 0
const SIZES = [32, 48, 64, 96]

/** Loops 0..1 with a rest between, live; holds `still` when time is frozen. */
function cycle(t: number, period: number, still: number): number {
  if (frozen) return still
  return Math.min(1, ((t % period) / period) * 1.6)
}

function plantPose(px: number, t: number, over: Partial<PlantPose> = {}): PlantPose {
  return { px, t, attack: 0, attackAngle: 0, reach: 0, rooting: 0, pop: 1, ...over }
}

function insectPose(kind: InsectId, px: number, t: number, over: Partial<InsectPose> = {}): InsectPose {
  const walked = t * INSECTS[kind].speed
  return { px, t, walked, hp: 1, slowed: false, burning: false, sprayed: false, ...over }
}

// --- plants ----------------------------------------------------------------------------------------

function plantTiles(kind: PlantId): Tile[] {
  const name = PLANTS[kind].name
  const tiles: Tile[] = [
    { label: `${name} idle`, w: 1.3, h: 1.3, draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t)) },
  ]
  if (kind === 'lancegrass') {
    tiles.push({
      label: 'thrust, reach 2',
      w: 3.6,
      h: 1.3,
      ox: 0.65,
      draw: (ctx, px, t) =>
        drawPlant(ctx, kind, plantPose(px, t, { attack: cycle(t, 1.4, 0.3), attackAngle: 0, reach: 2 })),
    })
    tiles.push({
      label: 'thrust down, reach 1',
      w: 1.3,
      h: 2.4,
      oy: 0.65,
      draw: (ctx, px, t) =>
        drawPlant(
          ctx,
          kind,
          plantPose(px, t, { attack: cycle(t, 1.4, 0.2), attackAngle: Math.PI / 2, reach: 1 }),
        ),
    })
  }
  if (kind === 'coilvine') {
    for (const still of [0.03, 0.2, 0.4, 0.58, 0.8]) {
      tiles.push({
        label: `lash ${still}`,
        w: 2.6,
        h: 2.6,
        draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t, { attack: cycle(t, 1.8, still) })),
      })
    }
  }
  if (kind === 'bramblet' || kind === 'gumweed') {
    // Neither strikes (a wall, an aura), so an attack pose must leave them exactly as they idle.
    tiles.push({
      label: 'attack 0.5 (no strike)',
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t, { attack: 0.5, reach: 2 })),
    })
  }
  tiles.push({
    label: 'rooting 0.65',
    w: 1.3,
    h: 1.3,
    draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t, { rooting: 1 - cycle(t, 3, 0.35) / 1.0001 })),
  })
  tiles.push({
    label: 'rooting 0.2',
    w: 1.3,
    h: 1.3,
    draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t, { rooting: 0.2 })),
  })
  tiles.push({
    label: 'popping 0.4',
    w: 1.3,
    h: 1.3,
    draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t, { pop: cycle(t, 1.2, 0.4) })),
  })
  return tiles
}

function lanceStrip(): Tile[] {
  return [0.03, 0.08, 0.3, 0.5, 0.75, 0.9].map((attack) => ({
    label: `attack ${attack}`,
    w: 4.6,
    h: 1.1,
    ox: 0.6,
    draw: (ctx: Ctx, px: number, t: number) =>
      drawPlant(ctx, 'lancegrass', plantPose(px, t, { attack, attackAngle: 0, reach: 3 })),
  }))
}

// --- the wall --------------------------------------------------------------------------------------

function wallTiles(): Tile[] {
  const at = (ctx: Ctx, x: number, y: number, draw: () => void): void => {
    ctx.save()
    ctx.translate(x, y)
    draw()
    ctx.restore()
  }
  return [
    {
      label: 'three Bramblets in a row',
      w: 3.4,
      h: 1.4,
      ox: 0.7,
      draw: (ctx, px, t) => {
        for (let i = 0; i < 3; i++)
          at(ctx, i, 0, () => drawPlant(ctx, 'bramblet', plantPose(px, t + i * 1.7)))
      },
    },
    {
      label: 'a corner of hedge',
      w: 3.4,
      h: 3.4,
      ox: 0.7,
      oy: 0.7,
      draw: (ctx, px, t) => {
        const cells = [0, 0, 1, 0, 2, 0, 2, 1, 2, 2, 0, 2]
        for (let i = 0; i < cells.length; i += 2) {
          at(ctx, cells[i]!, cells[i + 1]!, () => drawPlant(ctx, 'bramblet', plantPose(px, t + i)))
        }
        at(ctx, 1, 1, () => drawInsect(ctx, 'ant', INSECTS.ant.size, insectPose('ant', px, t)))
      },
    },
    {
      label: 'all four side by side',
      w: 4.4,
      h: 1.4,
      ox: 0.7,
      draw: (ctx, px, t) => {
        PLANT_IDS.forEach((kind, i) => at(ctx, i, 0, () => drawPlant(ctx, kind, plantPose(px, t + i))))
      },
    },
  ]
}

// --- insects ---------------------------------------------------------------------------------------

function insectTiles(kind: InsectId): Tile[] {
  const name = INSECTS[kind].name
  const tiles: Tile[] = []
  for (let i = 0; i < 4; i++) {
    tiles.push({
      label: i === 0 ? `${name} walking` : `step ${i + 1}`,
      w: 1.2,
      h: 1,
      draw: (ctx, px, t) =>
        drawInsect(
          ctx,
          kind,
          INSECTS[kind].size,
          insectPose(kind, px, t, { walked: i * 0.07 + (frozen ? 0 : t * INSECTS[kind].speed) }),
        ),
    })
  }
  const states: [string, Partial<InsectPose>][] = [
    ['slowed', { slowed: true }],
    ['burning', { burning: true }],
    ['sprayed', { sprayed: true }],
    ['all three', { slowed: true, burning: true, sprayed: true }],
  ]
  for (const [label, over] of states) {
    tiles.push({
      label,
      w: 1.6,
      h: 1,
      ox: 0.95,
      draw: (ctx, px, t) => drawInsect(ctx, kind, INSECTS[kind].size, insectPose(kind, px, t, over)),
    })
  }
  // The hard case: a sprayed bug is always seen against the pale cloud that sprayed it.
  tiles.push({
    label: 'sprayed, in the cloud',
    w: 1.6,
    h: 1,
    ox: 0.95,
    draw: (ctx, px, t) => {
      ctx.globalAlpha = 0.78
      ctx.fillStyle = PALETTE.spray
      ctx.fillRect(-2, -2, 4, 4)
      ctx.globalAlpha = 1
      drawInsect(ctx, kind, INSECTS[kind].size, insectPose(kind, px, t, { sprayed: true }))
    },
  })
  return tiles
}

function shapeTiles(): Tile[] {
  const tiles: Tile[] = INSECT_IDS.map((kind) => ({
    label: INSECTS[kind].name,
    w: 1.1,
    h: 1,
    silhouette: true,
    draw: (ctx: Ctx, px: number, t: number) =>
      drawInsect(ctx, kind, INSECTS[kind].size, insectPose(kind, px, t)),
  }))
  for (const kind of PLANT_IDS) {
    tiles.push({
      label: PLANTS[kind].name,
      w: 1.2,
      h: 1.2,
      silhouette: true,
      draw: (ctx, px, t) => drawPlant(ctx, kind, plantPose(px, t)),
    })
  }
  tiles.push({
    label: 'a pack of aphids',
    w: 3,
    h: 1.2,
    draw: (ctx, px, t) => {
      for (let i = 0; i < 16; i++) {
        ctx.save()
        ctx.translate(
          -1.2 + (i % 8) * 0.34 + ((i * 7) % 3) * 0.04,
          -0.2 + Math.floor(i / 8) * 0.42 + (i % 3) * 0.05,
        )
        drawInsect(ctx, 'aphid', INSECTS.aphid.size, insectPose('aphid', px, t + i * 0.31))
        ctx.restore()
      }
    },
  })
  return tiles
}

// --- the apple -------------------------------------------------------------------------------------

function appleTiles(): Tile[] {
  const max = 20
  const lefts = [20, 18, 13, 8, 3, 0]
  const tiles: Tile[] = lefts.map((bitesLeft, stage) => ({
    label:
      stage === 0
        ? 'whole'
        : stage === APPLE_STAGES - 1
          ? 'stage 5: core (0)'
          : `stage ${stage} (${bitesLeft})`,
    w: 1.3,
    h: 1.4,
    oy: 0.78,
    draw: (ctx: Ctx, px: number, t: number) =>
      drawApple(ctx, { px, t, bitesLeft, maxBites: max, lookX: 0, lookY: 0, fear: 0, flinch: 0 }),
  }))
  const more: [string, number, number, number, number, number][] = [
    ['looks left', 20, -1, 0, 0, 0],
    ['looks down-right', 13, 0.7, 0.7, 0, 0],
    ['frightened', 13, -0.8, -0.6, 1, 0],
    ['half afraid', 20, 1, 0, 0.5, 0],
    ['flinching', 8, 0, 0, 0.6, 1],
    ['flinch fading 0.25', 8, 1, 0, 0.6, 0.25],
  ]
  for (const [label, bitesLeft, lookX, lookY, fear, flinch] of more) {
    tiles.push({
      label,
      w: 1.3,
      h: 1.4,
      oy: 0.78,
      draw: (ctx, px, t) => drawApple(ctx, { px, t, bitesLeft, maxBites: max, lookX, lookY, fear, flinch }),
    })
  }
  return tiles
}

// --- props -----------------------------------------------------------------------------------------

function propTiles(): Tile[] {
  const tiles: Tile[] = [1, 2, 3, 4, 5, 6].map((seed) => ({
    label: `rock ${seed}`,
    w: 1.2,
    h: 1.2,
    draw: (ctx: Ctx, px: number) => drawRock(ctx, px, seed),
  }))
  tiles.push({ label: 'burrow', w: 1.3, h: 1.3, draw: (ctx, px, t) => drawBurrow(ctx, px, t) })
  for (const bonus of BONUS_IDS) {
    tiles.push({
      label: BONUSES[bonus].name,
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) => drawBonusIcon(ctx, bonus, px, t),
    })
  }
  tiles.push({ label: 'dew', w: 1.2, h: 1.2, draw: (ctx, px) => drawDew(ctx, px) })
  return tiles
}

// --- a small bed, to judge everything together -------------------------------------------------------

const SCENE_COLS = 9
const SCENE_ROWS = 5

function sceneTile(): Tile {
  const plants: [PlantId, number, number][] = [
    ['bramblet', 2, 0],
    ['bramblet', 2, 1],
    ['bramblet', 2, 2],
    ['lancegrass', 2, 3],
    ['bramblet', 4, 4],
    ['bramblet', 4, 3],
    ['coilvine', 4, 2],
    ['bramblet', 4, 1],
    ['gumweed', 6, 1],
    ['bramblet', 6, 0],
    ['lancegrass', 6, 2],
    ['bramblet', 6, 3],
  ]
  const bugs: [InsectId, number, number, number, Partial<InsectPose>][] = [
    ['ant', 1, 1, Math.PI / 2, {}],
    ['ant', 1, 2.1, Math.PI / 2, {}],
    ['rove', 1.4, 4, 0, {}],
    ['shield', 3, 3.6, -Math.PI / 2, {}],
    ['ant', 3, 1.5, -Math.PI / 2, { burning: true }],
    ['rove', 4.2, 0, 0, { sprayed: true }],
    ['shield', 5, 1.2, Math.PI / 2, { slowed: true }],
    ['ant', 7, 4, 0, { slowed: true }],
    ['aphid', 5, 2.6, Math.PI / 2, {}],
    ['aphid', 5.2, 3.1, Math.PI / 2, {}],
    ['aphid', 4.85, 3.4, Math.PI / 2, {}],
    ['aphid', 5.1, 3.8, Math.PI / 2, {}],
    ['aphid', 5.6, 4.05, 0, {}],
    ['aphid', 6.1, 3.95, 0, {}],
  ]
  return {
    label: 'a bed',
    w: SCENE_COLS + 1,
    h: SCENE_ROWS + 1,
    ox: 1,
    oy: 1,
    draw: (ctx, px, t) => {
      const at = (x: number, y: number, turn: number, draw: () => void): void => {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(turn)
        draw()
        ctx.restore()
      }
      for (let y = 0; y < SCENE_ROWS; y++) {
        for (let x = 0; x < SCENE_COLS; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.straw : PALETTE.strawLight
          ctx.fillRect(x - 0.5, y - 0.5, 1, 1)
        }
      }
      at(0, 2, 0, () => drawBurrow(ctx, px, t))
      at(0, 0, 0, () => drawRock(ctx, px, 3))
      at(7, 0, 0, () => drawRock(ctx, px, 5))
      at(8, 4, 0, () => drawRock(ctx, px, 8))
      plants.forEach(([kind, x, y], i) => {
        const attack =
          kind === 'lancegrass' && x === 6 ? cycle(t, 1.2, 0.3) : kind === 'coilvine' ? cycle(t, 1.6, 0.4) : 0
        at(x, y, 0, () =>
          drawPlant(ctx, kind, plantPose(px, t + i * 0.9, { attack, attackAngle: Math.PI, reach: 1 })),
        )
      })
      for (const [kind, x, y, turn, over] of bugs) {
        at(x, y, turn, () => drawInsect(ctx, kind, INSECTS[kind].size, insectPose(kind, px, t + x + y, over)))
      }
      at(8, 2, 0, () =>
        drawApple(ctx, { px, t, bitesLeft: 14, maxBites: 20, lookX: -0.9, lookY: 0.4, fear: 0.4, flinch: 0 }),
      )
    },
  }
}

// --- the page --------------------------------------------------------------------------------------

const SECTIONS: Section[] = [
  {
    id: 'plants',
    title: 'Plants',
    note: 'Faceless and radially symmetric. The silhouette hints at the range: square wall, plus, coil, halo.',
    tiles: PLANT_IDS.flatMap(plantTiles),
  },
  {
    id: 'lance',
    title: 'Lancegrass thrust, frame by frame',
    note: 'Out on the first frame, hold, then home past rest and back, across attack 0..1 (reach 3).',
    tiles: lanceStrip(),
    sizes: [48],
  },
  {
    id: 'wall',
    title: 'Hedges and neighbours',
    note: 'Bramblets must read as one wall; the four plants must not be confused with each other.',
    tiles: wallTiles(),
  },
  {
    id: 'insects',
    title: 'Insects',
    note: 'Facing +x. Ink bodies, one accent each; told apart by shape and gait.',
    tiles: INSECT_IDS.flatMap(insectTiles),
  },
  {
    id: 'shapes',
    title: 'Silhouettes',
    note: 'Ink only: can you still tell who is who?',
    tiles: shapeTiles(),
  },
  {
    id: 'apple',
    title: 'The apple',
    note: 'The only thing with eyes. Whole, then five bite stages (the fifth is the core, at 0 bites left); then moods.',
    tiles: appleTiles(),
  },
  { id: 'props', title: 'Rocks, burrow, bonuses, dew', note: '', tiles: propTiles() },
  {
    id: 'scene',
    title: 'Together',
    note: 'A mock bed (not a real level) to judge weights and contrast side by side.',
    tiles: [sceneTile()],
    sizes: [32, 48, 64],
  },
]

const painters: ((t: number) => void)[] = []

function addTile(row: HTMLElement, tile: Tile, size: number): void {
  const ratio = Math.max(1, window.devicePixelRatio || 1)
  const figure = document.createElement('figure')
  figure.style.cssText = 'margin:0;display:flex;flex-direction:column;gap:2px'
  const canvas = document.createElement('canvas')
  const cssW = Math.round(tile.w * size)
  const cssH = Math.round(tile.h * size)
  canvas.width = Math.round(cssW * ratio)
  canvas.height = Math.round(cssH * ratio)
  canvas.style.cssText = `width:${cssW}px;height:${cssH}px;border-radius:4px`
  const caption = document.createElement('figcaption')
  caption.textContent = tile.label
  caption.style.cssText = `font-size:10px;max-width:${Math.max(cssW, 40)}px;color:${PALETTE.inkSoft}`
  figure.append(canvas, caption)
  row.append(figure)

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ox = tile.ox ?? tile.w / 2
  const oy = tile.oy ?? tile.h / 2
  const k = size * ratio
  const ground = (): void => {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = PALETTE.straw
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // Cell edges, so sizes can be judged against the cell.
    ctx.strokeStyle = PALETTE.strawDark
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = (ox - 0.5) % 1; x < tile.w; x++) {
      ctx.moveTo(Math.round(x * k) + 0.5, 0)
      ctx.lineTo(Math.round(x * k) + 0.5, canvas.height)
    }
    for (let y = (oy - 0.5) % 1; y < tile.h; y++) {
      ctx.moveTo(0, Math.round(y * k) + 0.5)
      ctx.lineTo(canvas.width, Math.round(y * k) + 0.5)
    }
    ctx.stroke()
  }
  painters.push((t) => {
    ctx.globalCompositeOperation = 'source-over'
    if (tile.silhouette) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    } else {
      ground()
    }
    ctx.setTransform(k, 0, 0, k, ox * k, oy * k)
    tile.draw(ctx, 1 / size, t)
    if (tile.silhouette) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = PALETTE.ink
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = PALETTE.straw
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
  })
}

function addIcons(root: HTMLElement): void {
  const heading = document.createElement('h2')
  heading.textContent = 'HUD icons'
  root.append(heading)
  for (const size of [20, 28, 40, 56]) {
    const row = document.createElement('div')
    row.style.cssText = `display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:6px 0;padding:8px;border-radius:6px;background:${PALETTE.cream}`
    const tag = document.createElement('span')
    tag.textContent = `${size} px`
    tag.style.cssText = 'font-size:11px;width:44px'
    row.append(tag)
    for (const kind of PLANT_IDS) row.append(plantIcon(kind, size))
    for (const kind of INSECT_IDS) row.append(insectIcon(kind, size))
    for (const bonus of BONUS_IDS) row.append(bonusIcon(bonus, size))
    row.append(dewIcon(size), appleIcon(size))
    root.append(row)
  }
}

function build(): void {
  const root = document.getElementById('gallery')
  if (!root) return
  document.body.style.cssText = `margin:0;padding:16px 20px 40px;background:${PALETTE.creamDark};color:${PALETTE.ink};font:13px/1.4 system-ui,sans-serif`
  for (const section of SECTIONS) {
    if (only && only !== section.id) continue
    const heading = document.createElement('h2')
    heading.textContent = section.title
    heading.style.cssText = 'margin:18px 0 2px;font-size:16px'
    const note = document.createElement('p')
    note.textContent = section.note
    note.style.cssText = `margin:0 0 6px;color:${PALETTE.inkSoft}`
    root.append(heading, note)
    for (const size of section.sizes ?? SIZES) {
      if (onlySize && onlySize !== size) continue
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;margin:0 0 10px'
      const tag = document.createElement('span')
      tag.textContent = `${size} px`
      tag.style.cssText = 'font-size:11px;width:44px;align-self:center'
      row.append(tag)
      for (const tile of section.tiles) addTile(row, tile, size)
      root.append(row)
    }
  }
  if (!only || only === 'icons') addIcons(root)

  if (frozen) {
    for (const paint of painters) paint(frozenT)
    return
  }
  const frame = (now: number): void => {
    for (const paint of painters) paint(now / 1000)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

build()
