/**
 * The art review page (dev/gallery.html): every sprite on straw at several cell sizes and in every pose.
 * A development tool, not part of the game; the art library never imports it.
 *
 *   dev/gallery.html                 animated live
 *   dev/gallery.html?t=1.3           time frozen at 1.3 s, for repeatable screenshots
 *   dev/gallery.html?only=insects    one section (plants, tiers, lance, wall, insects, shapes, apple,
 *                                    props, marks, wilt, fieldmarks, star, scene, icons)
 *   dev/gallery.html?size=32         one cell size
 *   dev/gallery.html?grey=1          the whole page in grey: is anything told by colour alone?
 *
 * The tiers and the marks are shown from a 24 px cell up, the smallest the layout allows.
 */
import { BONUS_IDS, BONUSES } from '../../data/bonuses.ts'
import { INSECT_IDS, INSECTS } from '../../data/insects.ts'
import { PLANT_IDS, PLANTS } from '../../data/plants.ts'
import type { Dare, FeatureId, InsectId, PlantId } from '../../sim/types.ts'
import { PALETTE } from '../palette.ts'
import {
  APPLE_STAGES,
  appleIcon,
  bonusIcon,
  dareIcon,
  dewIcon,
  drawApple,
  drawBonusIcon,
  BURR_HOOKS,
  drawBird,
  drawBurr,
  drawCureTick,
  drawDashRail,
  drawHasteDrops,
  drawMud,
  drawSnipMark,
  drawWiltMark,
  drawBurrow,
  drawDew,
  drawInsect,
  drawLandingMark,
  drawLeafBit,
  drawPaving,
  drawPlant,
  drawPod,
  drawRock,
  drawShadow,
  drawStar,
  drawTierPips,
  featureIcon,
  insectIcon,
  lockIcon,
  plantIcon,
  starIcon,
  traitIcon,
  type TraitIconId,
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
/** For what must still read on the smallest phone: a 24 px cell is the least the layout allows. */
const SMALL_SIZES = [24, 32, 48, 96]

/** Loops 0..1 with a rest between, live; holds `still` when time is frozen. */
function cycle(t: number, period: number, still: number): number {
  if (frozen) return still
  return Math.min(1, ((t % period) / period) * 1.6)
}

function plantPose(px: number, t: number, over: Partial<PlantPose> = {}): PlantPose {
  return {
    px,
    t,
    attack: 0,
    attackAngle: 0,
    reach: 0,
    rooting: 0,
    pop: 1,
    tier: 1,
    ready: 1,
    wilt: 0,
    haste: 0,
    ...over,
  }
}

function insectPose(kind: InsectId, px: number, t: number, over: Partial<InsectPose> = {}): InsectPose {
  const walked = t * INSECTS[kind].speed
  return {
    px,
    t,
    walked,
    hp: 1,
    slowed: false,
    burning: false,
    sprayed: false,
    limping: false,
    burr: 0,
    healed: false,
    dashing: false,
    carrying: false,
    ...over,
  }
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
  if (kind === 'scatterpod' || kind === 'hitchburr' || kind === 'duskbloom') {
    // A shot or a burr toward the lower right: the pod squashes toward it, the burr on that side is
    // thrown and grows back, the petals flare.
    for (const still of [0.1, 0.35, 0.7]) {
      tiles.push({
        label: `strike ${still}`,
        w: 1.3,
        h: 1.3,
        draw: (ctx, px, t) =>
          drawPlant(ctx, kind, plantPose(px, t, { attack: cycle(t, 1.2, still), attackAngle: Math.PI / 4 })),
      })
    }
  }
  if (kind === 'arrowleaf') {
    // It draws back as its cooldown runs (ready 0 -> 1), and on the blow the leaf toward the target
    // is thrown out while the rest spring back.
    for (const ready of [0, 0.5, 1]) {
      tiles.push({
        label: `ready ${ready}`,
        w: 1.3,
        h: 1.3,
        draw: (ctx, px, t) =>
          drawPlant(ctx, kind, plantPose(px, t, { ready: frozen ? ready : (t % 2.5) / 2.5 })),
      })
    }
    tiles.push({
      label: 'loosed, toward the right',
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) =>
        drawPlant(ctx, kind, plantPose(px, t, { ready: 0, attack: cycle(t, 1, 0.2), attackAngle: 0 })),
    })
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

// --- tiers -----------------------------------------------------------------------------------------

/** A plant as the field shows it: the sprite of its tier, then the pips that count the tier. */
function tiered(ctx: Ctx, kind: PlantId, tier: number, px: number, t: number, over: Partial<PlantPose> = {}) {
  drawPlant(ctx, kind, plantPose(px, t, { tier, ...over }))
  drawTierPips(ctx, tier, px, over.pop ?? 1)
}

function tierTiles(): Tile[] {
  const tiles: Tile[] = []
  for (const kind of PLANT_IDS) {
    // As many tiers as the plant has: the wall has one.
    PLANTS[kind].tiers.forEach((_, i) => {
      const tier = i + 1
      tiles.push({
        label: tier === 1 ? `${PLANTS[kind].name} 1` : `tier ${tier}`,
        w: 1.3,
        h: 1.3,
        draw: (ctx, px, t) => tiered(ctx, kind, tier, px, t),
      })
    })
  }
  return tiles
}

function tierPoseTiles(): Tile[] {
  const at = (ctx: Ctx, x: number, y: number, draw: () => void): void => {
    ctx.save()
    ctx.translate(x, y)
    draw()
    ctx.restore()
  }
  return [
    {
      label: 'tier 3 thrust, reach 6',
      w: 7.4,
      h: 1.3,
      ox: 0.65,
      draw: (ctx, px, t) =>
        tiered(ctx, 'lancegrass', 3, px, t, { attack: cycle(t, 1.4, 0.3), attackAngle: 0, reach: 6 }),
    },
    ...[0.03, 0.3, 0.58, 0.8].map((still): Tile => ({
      label: `tier 3 lash ${still}: two ends`,
      w: 2.6,
      h: 2.6,
      draw: (ctx, px, t) => tiered(ctx, 'coilvine', 3, px, t, { attack: cycle(t, 1.8, still) }),
    })),
    {
      label: 'tier 2 rooting 0.65',
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) => tiered(ctx, 'gumweed', 2, px, t, { rooting: 0.65 }),
    },
    {
      label: 'tier 3 rooting 0.2',
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) => tiered(ctx, 'lancegrass', 3, px, t, { rooting: 0.2 }),
    },
    {
      label: 'new pip popping 0.3',
      w: 1.3,
      h: 1.3,
      draw: (ctx, px, t) => tiered(ctx, 'coilvine', 3, px, t, { pop: cycle(t, 1.2, 0.3) }),
    },
    {
      // Pips are drawn after every sprite, so a neighbour planted later never covers them.
      label: 'tier 3 in a hedge',
      w: 3.3,
      h: 2.3,
      ox: 0.65,
      oy: 0.65,
      draw: (ctx, px, t) => {
        const row: [PlantId, number][] = [
          ['lancegrass', 3],
          ['gumweed', 3],
          ['coilvine', 3],
        ]
        row.forEach(([kind, tier], i) =>
          at(ctx, i, 0, () => drawPlant(ctx, kind, plantPose(px, t, { tier }))),
        )
        for (let i = 0; i < 3; i++) at(ctx, i, 1, () => drawPlant(ctx, 'bramblet', plantPose(px, t + i)))
        row.forEach(([, tier], i) => at(ctx, i, 0, () => drawTierPips(ctx, tier, px)))
      },
    },
    // A tier-3 Gumweed under a row of plants: none of its droplets may read as a pip of the plant above
    // (one on its top edge once made a tier 1 there look like a tier 2). The field draws sprites in
    // planting order and every pip after them; both orders are shown.
    ...([true, false] as const).map((gumFirst): Tile => ({
      label: gumFirst ? 'under, Gumweeds planted first' : 'under, Gumweeds planted last',
      w: 3.3,
      h: 2.3,
      ox: 0.65,
      oy: 0.65,
      draw: (ctx, px, t) => {
        const above: [PlantId, number][] = [
          ['lancegrass', 1],
          ['lancegrass', 2],
          ['coilvine', 1],
        ]
        const gums = (): void => {
          for (let i = 0; i < 3; i++) {
            at(ctx, i, 1, () => drawPlant(ctx, 'gumweed', plantPose(px, t + i, { tier: 3 })))
          }
        }
        if (gumFirst) gums()
        above.forEach(([kind, tier], i) =>
          at(ctx, i, 0, () => drawPlant(ctx, kind, plantPose(px, t, { tier }))),
        )
        if (!gumFirst) gums()
        above.forEach(([, tier], i) => at(ctx, i, 0, () => drawTierPips(ctx, tier, px)))
        for (let i = 0; i < 3; i++) at(ctx, i, 1, () => drawTierPips(ctx, 3, px))
      },
    })),
  ]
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
      label: 'all eight side by side',
      w: 8.4,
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
    ['limping', { limping: true }],
    ['burred, whole', { burr: 1 }],
    ['burred, worn to 0.3', { burr: 0.3 }],
    ['limping, burred, slowed', { limping: true, burr: 0.6, slowed: true }],
    ['healed', { healed: true }],
    ['dashing', { dashing: true }],
  ]
  // Only a snipper carries a piece of leaf between its snips; open jaws are the ready pose above.
  if (kind === 'leafcutter') states.push(['carrying a leaf', { carrying: true }])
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

// --- marks: pips, paving, leaf bits ----------------------------------------------------------------

function markTiles(): Tile[] {
  const at = (ctx: Ctx, x: number, y: number, draw: () => void): void => {
    ctx.save()
    ctx.translate(x, y)
    draw()
    ctx.restore()
  }
  const tiles: Tile[] = [1, 2, 3].map((tier) => ({
    label: `pips of tier ${tier}`,
    w: 1.2,
    h: 1.2,
    draw: (ctx: Ctx, px: number) => drawTierPips(ctx, tier, px),
  }))
  for (const seed of [1, 2, 3, 4]) {
    tiles.push({
      label: `paving ${seed}`,
      w: 1,
      h: 1,
      draw: (ctx, px) => drawPaving(ctx, px, seed),
    })
  }
  tiles.push({
    // The three grounds side by side: straw, a path of flagstones an ant walks, a rock.
    label: 'straw, paving, rock',
    w: 5,
    h: 2,
    ox: 0.5,
    oy: 0.5,
    draw: (ctx, px, t) => {
      for (let y = 0; y < 2; y++) {
        for (let x = 1; x <= 3; x++) at(ctx, x, y, () => drawPaving(ctx, px, y * 5 + x + 20))
      }
      at(ctx, 4, 0, () => drawRock(ctx, px, 3))
      at(ctx, 4, 1, () => drawRock(ctx, px, 5))
      at(ctx, 0, 1, () => drawPlant(ctx, 'bramblet', plantPose(px, t)))
      at(ctx, 1.5, 0, () => drawInsect(ctx, 'ant', INSECTS.ant.size, insectPose('ant', px, t)))
      at(ctx, 2.6, 1, () => drawInsect(ctx, 'aphid', INSECTS.aphid.size, insectPose('aphid', px, t)))
    },
  })
  // The marks of slice 1: a burr wearing down hook by hook, then the husk it drops.
  for (let hooks = BURR_HOOKS; hooks >= 0; hooks -= hooks > 4 ? 2 : 1) {
    tiles.push({
      label: hooks === 0 ? 'husk' : `burr ${hooks} hooks`,
      w: 0.8,
      h: 0.8,
      draw: (ctx, px) => drawBurr(ctx, px, hooks / BURR_HOOKS),
    })
  }
  for (const [label, radius, close, pips] of [
    ['landing, splash 1, 4 bugs, opening', 1, 0.2, 4],
    ['landing, closed', 1, 1, 4],
    ['landing, splash 1.5, 6 bugs', 1.5, 0.7, 6],
    ['landing, no cap', 1, 0.7, 0],
  ] as const) {
    tiles.push({
      label,
      w: radius * 2 + 0.6,
      h: radius * 2 + 0.6,
      draw: (ctx, px) => drawLandingMark(ctx, px, radius, close, pips),
    })
  }
  // On the smallest bugs, at the smallest cell: the burr and the notch keep their floor.
  for (const kind of INSECT_IDS) {
    for (const [label, over] of [
      ['limping', { limping: true }],
      ['burred', { burr: 0.75 }],
    ] as const) {
      tiles.push({
        label: `${INSECTS[kind].name} ${label}`,
        w: 1,
        h: 1,
        draw: (ctx, px, t) => drawInsect(ctx, kind, INSECTS[kind].size, insectPose(kind, px, t, over)),
      })
    }
  }
  tiles.push({
    label: 'pod in the air, over its shadow',
    w: 1.4,
    h: 1.8,
    oy: 1.2,
    draw: (ctx, px, t) => {
      drawShadow(ctx, px, 0.3)
      ctx.save()
      ctx.translate(0, -0.7)
      drawPod(ctx, px, frozen ? 0.6 : t * 5)
      ctx.restore()
    },
  })
  for (const spin of [0, 0.9, 2.2]) {
    tiles.push({
      label: `leaf bit ${spin}`,
      w: 0.8,
      h: 0.8,
      draw: (ctx, px) => drawLeafBit(ctx, px, spin),
    })
  }
  return tiles
}

// --- the star --------------------------------------------------------------------------------------

function starTiles(): Tile[] {
  return (['filled', 'empty', 'cracked'] as const).map((state) => ({
    label: state,
    w: 1.2,
    h: 1.2,
    draw: (ctx: Ctx, px: number) => drawStar(ctx, px, state),
  }))
}

// --- slice 2: wilt and haste, and the marks of the new insects and bonuses -------------------------

/** Every attacker healthy, wilted (and wilted while rooting: the rooting ring wins), hasted, and cured. */
function wiltTiles(): Tile[] {
  const tiles: Tile[] = []
  for (const kind of PLANT_IDS) {
    if (PLANTS[kind].wall) continue
    const name = PLANTS[kind].name
    const plain = (
      label: string,
      over: Partial<PlantPose>,
      extra?: (ctx: Ctx, px: number, t: number) => void,
    ): Tile => ({
      label,
      w: 1.2,
      h: 1.2,
      draw: (ctx, px, t) => {
        drawPlant(ctx, kind, plantPose(px, t, over))
        extra?.(ctx, px, t)
      },
    })
    tiles.push(plain(`${name}`, {}))
    tiles.push(plain('wilted 0.8', { wilt: 0.8 }))
    tiles.push(plain('wilted 0.3', { wilt: 0.3 }))
    tiles.push(plain('wilted, rooting', { wilt: 0.6, rooting: 0.5 }))
    tiles.push(plain('tea would cure it', { wilt: 0.6 }, (ctx, px) => drawCureTick(ctx, px)))
    for (const share of [1, 0.5, 0.2]) {
      tiles.push(
        plain(`hasted ${share}, still`, { haste: share }, (ctx, px, t) =>
          drawHasteDrops(ctx, px, share, t, true),
        ),
      )
    }
    tiles.push(
      plain('hasted, moving', { haste: 0.9 }, (ctx, px, t) => drawHasteDrops(ctx, px, 0.9, t, frozen)),
    )
  }
  return tiles
}

/** The marks of slice 2 at the field's sizes: scissors, rails, mud, the bird. */
function fieldMarkTiles(): Tile[] {
  const tiles: Tile[] = [
    {
      label: 'snip mark beside a Lancegrass',
      // Room for the blades, which run out past the cell's corner on a small cell.
      w: 1.7,
      h: 1.7,
      ox: 0.6,
      oy: 0.6,
      draw: (ctx, px, t) => {
        drawPlant(ctx, 'lancegrass', plantPose(px, t))
        drawSnipMark(ctx, px, false)
      },
    },
    {
      label: 'snip mark struck: a ghost takes it',
      // Room for the blades, which run out past the cell's corner on a small cell.
      w: 1.7,
      h: 1.7,
      ox: 0.6,
      oy: 0.6,
      draw: (ctx, px, t) => {
        drawPlant(ctx, 'coilvine', plantPose(px, t))
        drawSnipMark(ctx, px, true)
      },
    },
    {
      label: 'snip mark on a wilted plant',
      // Room for the blades, which run out past the cell's corner on a small cell.
      w: 1.7,
      h: 1.7,
      ox: 0.6,
      oy: 0.6,
      draw: (ctx, px, t) => {
        drawPlant(ctx, 'gumweed', plantPose(px, t, { wilt: 0.5 }))
        drawSnipMark(ctx, px, false)
      },
    },
    {
      label: 'snip mark on a plant still rooting (its cream ring)',
      w: 1.7,
      h: 1.7,
      ox: 0.6,
      oy: 0.6,
      draw: (ctx, px, t) => {
        drawPlant(ctx, 'bramblet', plantPose(px, t, { rooting: 0.6 }))
        drawSnipMark(ctx, px, false)
      },
    },
    {
      label: 'dash rails, 5 cells',
      w: 5.4,
      h: 1.2,
      ox: 0.7,
      draw: (ctx, px) => drawDashRail(ctx, px, 5),
    },
    {
      label: 'rails turned down, 4 cells',
      w: 1.2,
      h: 4.4,
      oy: 0.7,
      draw: (ctx, px) => {
        ctx.rotate(Math.PI / 2)
        drawDashRail(ctx, px, 4)
      },
    },
    {
      label: 'mud, 3 x 3',
      w: 3.4,
      h: 3.4,
      ox: 0.7,
      oy: 0.7,
      draw: (ctx, px, t) => {
        for (let y = 0; y < 3; y++) {
          for (let x = 0; x < 3; x++) {
            ctx.save()
            ctx.translate(x, y)
            drawMud(ctx, px, t + x * 0.7 + y * 0.3, 1)
            ctx.restore()
          }
        }
        ctx.save()
        ctx.translate(1, 1)
        drawInsect(ctx, 'ant', INSECTS.ant.size, insectPose('ant', px, t, { slowed: true }))
        ctx.restore()
      },
    },
    { label: 'mud fading 0.4', w: 1.2, h: 1.2, draw: (ctx, px, t) => drawMud(ctx, px, t, 0.4) },
    { label: 'wilt mark alone', w: 1.2, h: 1.2, draw: (ctx, px) => drawWiltMark(ctx, px, 0.7) },
  ]
  for (const swoop of [0, 0.25, 0.5, 0.75, 1]) {
    tiles.push({
      label: `bird, swoop ${swoop}`,
      w: 1.8,
      h: 1.8,
      draw: (ctx, px, t) => drawBird(ctx, px, frozen ? swoop : (t % 1.2) / 1.2),
    })
  }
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
    note: 'Faceless and radially symmetric. The silhouette hints at the range: square wall, plus, coil, halo; a pod far inside its seed ring, a rosette of burrs, hollow-centred arrows, a wide bloom in a tight halo.',
    tiles: PLANT_IDS.flatMap(plantTiles),
  },
  {
    id: 'tiers',
    title: 'Tiers',
    note: 'Every tier of every plant. The pips at the base are the count (none, one, two); the sprite’s own change is flavour. Told apart at 24 px, in grey too.',
    tiles: tierTiles(),
    sizes: SMALL_SIZES,
  },
  {
    id: 'tiers',
    title: 'Tiers at work',
    note: 'A tier-3 thrust and lash, a tiered plant rooting (the pips keep their size), a new pip popping in, pips over a hedge planted later, and plants of tier 1 and 2 over tier-3 Gumweeds: count the pips above, the droplets must not join them.',
    tiles: tierPoseTiles(),
    sizes: [24, 48],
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
    note: 'Facing +x. Ink bodies, one accent each; told apart by shape and gait. Healed: plus marks beside it; dashing: long and low, dust behind; a Leafcutter carries a leaf piece between snips, jaws open when it may snip.',
    tiles: INSECT_IDS.flatMap(insectTiles),
    sizes: SMALL_SIZES,
  },
  {
    id: 'shapes',
    title: 'Silhouettes',
    note: 'Ink only: can you still tell who is who?',
    tiles: shapeTiles(),
    sizes: SMALL_SIZES,
  },
  {
    id: 'apple',
    title: 'The apple',
    note: 'The only thing with eyes. Whole, then five bite stages (the fifth is the core, at 0 bites left); then moods.',
    tiles: appleTiles(),
  },
  { id: 'props', title: 'Rocks, burrow, bonuses, dew', note: '', tiles: propTiles() },
  {
    id: 'marks',
    title: 'Tier pips, paving, burrs, landing rings, leaf bits',
    note: 'Marks keep a floor of 5 px on screen. Paving is flat ground told by its bond of stones: no shadow and no lump, unlike a rock. A burr counts its wear in hooks, one lost at a time; a landing ring counts in seed pips the bugs its burst can hit.',
    tiles: markTiles(),
    sizes: [24, 32, 48],
  },
  {
    id: 'wilt',
    title: 'Wilt and haste',
    note: 'A wilted plant droops, flattens and loses its highlight; a dry leaf sits at its top right and its one timer ring runs down (while it roots, the rooting ring is that ring). A hasted plant has no ring: droplets on its left flank count down three, two, one. With tea aimed, an up-tick says the wilt would end.',
    tiles: wiltTiles(),
    sizes: [24, 48],
  },
  {
    id: 'fieldmarks',
    title: 'Scissors, rails, mud, the bird',
    note: 'Scissors beside a plant a Leafcutter will cut (struck through where a ghost would take the mark); rails along a straight a beetle will charge, an arrowhead at the far end and no chevron; a 3 x 3 patch of mud; the blackbird of the Bird Whistle, no eye and no red.',
    tiles: fieldMarkTiles(),
    sizes: SMALL_SIZES,
  },
  {
    id: 'star',
    title: 'The star',
    note: 'Three states told apart by shape: one solid piece, a stencil of corners, two pieces hanging open.',
    tiles: starTiles(),
    sizes: [24, 32, 48, 96],
  },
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
    // Every plant at every tier it has, as the selection panel and the Upgrade button show them.
    for (const kind of PLANT_IDS)
      PLANTS[kind].tiers.forEach((_, i) => row.append(plantIcon(kind, size, i + 1)))
    for (const kind of INSECT_IDS) row.append(insectIcon(kind, size))
    for (const bonus of BONUS_IDS) row.append(bonusIcon(bonus, size))
    row.append(dewIcon(size), appleIcon(size))
    root.append(row)
  }
}

// The marks of the full game. Each list names every member of its union: one left out does not compile.
const FEATURE_LABELS: Record<FeatureId, string> = {
  rush: 'rush',
  paving: 'paving',
  tier2: 'tier 2',
  tier3: 'tier 3',
  stars: 'stars',
}
const TRAIT_LABELS: Record<TraitIconId, string> = {
  armoured: 'armoured',
  boss: 'boss',
  unslowable: 'never slowed',
  snips: 'snips',
  stench: 'stench',
  heals: 'heals',
  dashes: 'dashes',
}
const DARE_LABELS: Record<Dare['kind'], string> = {
  maxPlants: 'max plants',
  maxBonuses: 'max bonuses',
  neverSell: 'never sell',
  maxDew: 'max dew',
  minRushes: 'min rushes',
}

/** The sizes the HUD draws them at: beside a number, on a button, on a card, as a card's picture. */
const MARK_SIZES = [16, 20, 24, 44]

function markIcons(): [string, (size: number) => HTMLCanvasElement][] {
  const keys = <K extends string>(labels: Record<K, string>): K[] => Object.keys(labels) as K[]
  return [
    ['star filled', (size) => starIcon('filled', size)],
    ['star empty', (size) => starIcon('empty', size)],
    ['star cracked', (size) => starIcon('cracked', size)],
    ['padlock', (size) => lockIcon(size)],
    ...keys(FEATURE_LABELS).map((id): [string, (size: number) => HTMLCanvasElement] => [
      `feature: ${FEATURE_LABELS[id]}`,
      (size) => featureIcon(id, size),
    ]),
    ...keys(TRAIT_LABELS).map((id): [string, (size: number) => HTMLCanvasElement] => [
      `trait: ${TRAIT_LABELS[id]}`,
      (size) => traitIcon(id, size),
    ]),
    ...keys(DARE_LABELS).map((id): [string, (size: number) => HTMLCanvasElement] => [
      `dare: ${DARE_LABELS[id]}`,
      (size) => dareIcon(id, size),
    ]),
    // The neighbours they must not be taken for: the dew counter's drop beside a dew Dare.
    ['(dew counter)', (size) => dewIcon(size)],
  ]
}

/** Every new mark at every HUD size, on each ground the HUD or the field may set it on. */
function addMarks(root: HTMLElement): void {
  const heading = document.createElement('h2')
  heading.textContent = 'Stars, padlock, features, traits, Dares'
  heading.style.cssText = 'margin:18px 0 2px;font-size:16px'
  const note = document.createElement('p')
  note.textContent =
    'At the sizes the HUD uses. Each must be told from its neighbours at 16 px, in grey as well as in colour. ' +
    'The empty star is not shown on the Call and Sell buttons: the HUD sets it only on paper and card ' +
    '(the goals, the pause sheet, the result sheet), and on a dark ground its stencil is lost in grey.'
  note.style.cssText = `margin:0 0 6px;color:${PALETTE.inkSoft}`
  root.append(heading, note)
  const icons = markIcons()
  // The last three are buttons a mark may be set on: a bonus slot, the Call button, the Sell button.
  const grounds: [string, string, string][] = [
    ['paper', PALETTE.cream, PALETTE.ink],
    ['card', PALETTE.creamDark, PALETTE.ink],
    ['straw', PALETTE.straw, PALETTE.ink],
    ['bonus', PALETTE.tealLight, PALETTE.ink],
    ['call', PALETTE.leaf, PALETTE.cream],
    ['sell', PALETTE.wood, PALETTE.cream],
  ]
  // The grounds whose words are cream: the dark buttons.
  const dark = new Set(grounds.filter(([, , text]) => text === PALETTE.cream).map(([name]) => name))
  for (const [name, colour, text] of grounds) {
    const table = document.createElement('div')
    table.dataset['ground'] = name
    table.style.cssText = `display:grid;grid-template-columns:52px repeat(${icons.length},48px);gap:6px 4px;align-items:center;justify-items:center;margin:6px 0;padding:8px;border-radius:6px;width:max-content;max-width:100%;box-sizing:border-box;overflow-x:auto;background:${colour};color:${text}`
    const corner = document.createElement('span')
    corner.textContent = name
    corner.style.cssText = 'font-size:11px;font-weight:600;justify-self:start'
    table.append(corner)
    for (const [label] of icons) {
      const caption = document.createElement('span')
      caption.textContent = label
      caption.style.cssText = 'font-size:9px;line-height:1.1;text-align:center'
      table.append(caption)
    }
    for (const size of MARK_SIZES) {
      const tag = document.createElement('span')
      tag.textContent = `${size} px`
      tag.style.cssText = 'font-size:11px;justify-self:start'
      table.append(tag)
      for (const [label, make] of icons) {
        table.append(dark.has(name) && label === 'star empty' ? document.createElement('span') : make(size))
      }
    }
    root.append(table)
  }
  // As the top bar sets them: a star, what the Dare counts and its counter, beside the dew counter.
  const bar = document.createElement('div')
  bar.dataset['bar'] = 'top'
  bar.style.cssText = `display:flex;gap:14px;align-items:center;margin:6px 0;padding:6px 10px;border-radius:6px;width:max-content;max-width:100%;box-sizing:border-box;overflow-x:auto;white-space:nowrap;font:600 13px system-ui,sans-serif;background:${PALETTE.cream}`
  const group = (...parts: (HTMLElement | string)[]): HTMLElement => {
    const span = document.createElement('span')
    span.style.cssText = 'display:inline-flex;gap:3px;align-items:center'
    span.append(...parts)
    return span
  }
  bar.append(
    group(dewIcon(20), '140'),
    group(starIcon('empty', 16), '17'),
    group(starIcon('empty', 16), dareIcon('maxPlants', 16), '6/9'),
    group(starIcon('cracked', 16), dareIcon('maxDew', 16), '320/300'),
    group(starIcon('filled', 16), dareIcon('maxBonuses', 16), '1/2'),
    group(starIcon('empty', 16), dareIcon('neverSell', 16)),
    group(starIcon('empty', 16), dareIcon('minRushes', 16), '1/3'),
    group(lockIcon(16), 'Final until the wave ends'),
    group(traitIcon('armoured', 16), 'Armoured'),
  )
  root.append(bar)
}

function build(): void {
  const root = document.getElementById('gallery')
  if (!root) return
  document.body.style.cssText = `margin:0;padding:16px 20px 40px;background:${PALETTE.creamDark};color:${PALETTE.ink};font:13px/1.4 system-ui,sans-serif`
  // The grey proof: whatever two things still differ here differ by shape.
  if (params.get('grey') === '1') document.documentElement.style.filter = 'grayscale(1)'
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
  if (!only || only === 'icons') {
    addIcons(root)
    addMarks(root)
  }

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
