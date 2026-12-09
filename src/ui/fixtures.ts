/**
 * The HUD review page (dev/hud.html): the real HUD over a plain straw field, fed hand-written screens.
 * A development tool, not part of the game; nothing in the game imports it.
 *
 *   dev/hud.html?state=menu | calm | wave | rush | selection | selection-wall | toast | caption |
 *                      paused | won | lost
 *   &ax=0.5&ay=0.4     where the selected plant stands, as a share of the free field (selection states)
 *
 * The selected plant's cell is drawn as large as the camera would draw it on the smallest level, which
 * is the worst case for the selection panel. Like the shell, the page builds a fresh Screen and calls
 * render() every frame. Handlers only log; the log, the HUD and a few setters are on
 * window.mazebloomHud for the Playwright spec and for poking around.
 */
import { BONUSES } from '../data/bonuses.ts'
import { INSECTS } from '../data/insects.ts'
import { LEVELS } from '../data/levels.ts'
import { PLANT_IDS, PLANTS } from '../data/plants.ts'
import { fitCamera, type Rect } from '../render/camera.ts'
import { PALETTE } from '../render/palette.ts'
import type { BonusId, InsectId, PlantId } from '../sim/types.ts'
import { createHud } from './hud.ts'
import type {
  Hud,
  HudHandlers,
  LevelCard,
  PlayingHud,
  ResultInfo,
  Screen,
  SelectionInfo,
  TrayBonus,
  TrayPlant,
  WaveChip,
} from './types.ts'

export const STATES = [
  'menu',
  'calm',
  'wave',
  'rush',
  'selection',
  'selection-wall',
  'toast',
  'caption',
  'paused',
  'won',
  'lost',
] as const
export type StateId = (typeof STATES)[number]

export interface LogEntry {
  name: string
  args: unknown[]
}

const params = new URLSearchParams(location.search)
const anchorShare = { x: Number(params.get('ax') ?? 0.5), y: Number(params.get('ay') ?? 0.42) }

function plant(id: PlantId, dew: number, armed: PlantId | null): TrayPlant {
  const def = PLANTS[id]
  return {
    plant: id,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    cost: def.cost,
    affordable: def.cost <= dew,
    armed: id === armed,
    hotkey: String(PLANT_IDS.indexOf(id) + 1),
  }
}

function bonus(id: BonusId, patch: Partial<TrayBonus>): TrayBonus {
  const def = BONUSES[id]
  return {
    bonus: id,
    name: def.name,
    blurb: def.blurb,
    charges: 2,
    max: 3,
    armed: false,
    cooldown: 0,
    usable: false,
    hotkey: id === 'spray' ? 'Q' : 'W',
    ...patch,
  }
}

function chip(insect: InsectId, count: number, entrance: number): WaveChip {
  return { insect, name: INSECTS[insect].name, count, entrance }
}

/** The busiest wave the campaign has: six groups from two burrows. */
const BIG_WAVE: WaveChip[] = [
  chip('shield', 2, 1),
  chip('aphid', 20, 1),
  chip('ant', 10, 1),
  chip('shield', 2, 2),
  chip('ant', 14, 2),
  chip('rove', 8, 2),
]

function playing(patch: Partial<PlayingHud> = {}): PlayingHud {
  const dew = patch.dew ?? 185
  return {
    levelName: 'Twin Burrows',
    dew,
    bites: 17,
    maxBites: 20,
    waveNumber: 10,
    waveCount: 12,
    phase: 'calm',
    bugsLeft: 0,
    plants: PLANT_IDS.map((id) => plant(id, dew, null)),
    bonuses: [bonus('spray', { charges: 2, max: 3 }), bonus('fire', { charges: 1, max: 2 })],
    jar: 0.4,
    call: { kind: 'call', enabled: true, bonus: 0 },
    nextWave: BIG_WAVE.slice(),
    selection: null,
    speed: 1,
    paused: false,
    muted: false,
    toast: null,
    caption: null,
    ...patch,
  }
}

function fighting(patch: Partial<PlayingHud> = {}): PlayingHud {
  const dew = patch.dew ?? 42
  return playing({
    dew,
    phase: 'wave',
    bugsLeft: 23,
    speed: 2,
    plants: PLANT_IDS.map((id) => plant(id, dew, null)),
    bonuses: [
      bonus('spray', { charges: 1, max: 3, cooldown: 0.65, usable: false }),
      bonus('fire', { charges: 1, max: 2, cooldown: 0.65, usable: false }),
    ],
    jar: 0.75,
    call: { kind: 'fighting', enabled: false, bonus: 0 },
    ...patch,
  })
}

function selection(kind: PlantId, anchor: { x: number; y: number }): SelectionInfo {
  const def = PLANTS[kind]
  if (def.wall) {
    return {
      plantId: 7,
      kind,
      name: def.name,
      role: def.role,
      blurb: def.blurb,
      sell: { enabled: true, refund: 10, note: 'Full refund until you call the wave' },
      grow: [
        { into: 'lancegrass', name: 'Lancegrass', cost: 50, enabled: true },
        { into: 'coilvine', name: 'Coilvine', cost: 65, enabled: true },
        { into: 'gumweed', name: 'Gumweed', cost: 40, enabled: false },
      ],
      anchor,
    }
  }
  return {
    plantId: 3,
    kind,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    sell: { enabled: false, refund: 45, note: 'Roots hold while bugs are on the field' },
    grow: [],
    anchor,
  }
}

const LEVEL_CARDS: LevelCard[] = LEVELS.map((level, i) => ({
  id: level.id,
  number: i + 1,
  name: level.name,
  blurb: level.blurb,
  unlocked: i < 2,
  bestBites: i === 0 ? 17 : null,
  maxBites: level.appleBites,
}))

function result(won: boolean): ResultInfo {
  return won
    ? {
        won: true,
        levelName: 'Twin Burrows',
        bitesLeft: 14,
        maxBites: 20,
        kills: 212,
        waveNumber: 7,
        waveCount: 7,
        newBest: true,
        nextLevelId: 'rockery',
      }
    : {
        won: false,
        levelName: 'Twin Burrows',
        bitesLeft: 0,
        maxBites: 20,
        kills: 131,
        waveNumber: 5,
        waveCount: 7,
        newBest: false,
        nextLevelId: null,
      }
}

/** Builds the screen for `state`. `field` is the free rectangle, for placing the selected plant. */
export function buildScreen(state: StateId, field: Rect): Screen {
  const anchor = {
    x: Math.round(field.x + field.width * anchorShare.x),
    y: Math.round(field.y + field.height * anchorShare.y),
  }
  switch (state) {
    case 'menu':
      return { screen: 'menu', levels: LEVEL_CARDS.map((c) => ({ ...c })), muted: false }
    case 'calm':
      return {
        screen: 'playing',
        hud: playing({ plants: PLANT_IDS.map((id) => plant(id, 185, 'coilvine')) }),
      }
    case 'wave':
      return { screen: 'playing', hud: fighting() }
    case 'rush':
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          bugsLeft: 4,
          call: { kind: 'rush', enabled: true, bonus: 15 },
          bonuses: [
            bonus('spray', { charges: 2, max: 3, usable: true, armed: true }),
            bonus('fire', { charges: 0, max: 2, usable: false }),
          ],
          nextWave: [chip('rove', 8, 1), chip('ant', 12, 2)],
        }),
      }
    case 'selection':
      return { screen: 'playing', hud: fighting({ selection: selection('coilvine', anchor) }) }
    case 'selection-wall':
      return { screen: 'playing', hud: playing({ selection: selection('bramblet', anchor) }) }
    case 'toast':
      return {
        screen: 'playing',
        hud: playing({ dew: 35, toast: { id: 1, text: 'Not enough dew', tone: 'warn' } }),
      }
    case 'caption':
      return {
        screen: 'playing',
        hud: playing({
          levelName: 'First Furrow',
          waveNumber: 1,
          waveCount: 6,
          dew: 110,
          bites: 20,
          plants: [plant('bramblet', 110, null), plant('lancegrass', 110, null)],
          bonuses: [bonus('spray', { charges: 2, max: 2 })],
          jar: 0,
          nextWave: [chip('ant', 6, 1)],
          caption: {
            id: 1,
            text: 'Pick up a Lancegrass and plant it by the trail.',
            target: { kind: 'plant', plant: 'lancegrass' },
            canSkip: true,
          },
        }),
      }
    case 'paused':
      return { screen: 'paused', hud: fighting({ paused: true }) }
    case 'won':
      return {
        screen: 'result',
        hud: playing({
          phase: 'won',
          bites: 14,
          waveNumber: 7,
          waveCount: 7,
          nextWave: null,
          call: { kind: 'call', enabled: false, bonus: 0 },
        }),
        result: result(true),
      }
    case 'lost':
      return {
        screen: 'result',
        hud: fighting({ phase: 'lost', bites: 0, waveNumber: 5, waveCount: 7 }),
        result: result(false),
      }
  }
}

/** The largest cell a real level gets in `field`: the smallest level of the campaign, fitted by the camera. */
export function cellSize(field: Rect): number {
  return Math.max(...LEVELS.map((level) => fitCamera(level.cols, level.rows, field).cell))
}

declare global {
  interface Window {
    mazebloomHud?: {
      hud: Hud
      log: LogEntry[]
      states: readonly StateId[]
      /** Switch to another fixture state. */
      show(state: StateId): void
      /** Overrides merged into the playing HUD on every frame from now on (cleared by show). */
      tweak(patch: Partial<PlayingHud>): void
      /** Resolves after the next rendered frame. */
      frame(): Promise<void>
      /** Side of the selected plant's cell as drawn on the backdrop, in CSS pixels. */
      cell(): number
    }
  }
}

function boot(): void {
  const root = document.querySelector<HTMLElement>('#ui')
  const canvas = document.querySelector<HTMLCanvasElement>('#field')
  if (!root || !canvas) throw new Error('missing #ui or #field')

  const log: LogEntry[] = []
  const handlers = new Proxy({} as HudHandlers, {
    get:
      (_target, name) =>
      (...args: unknown[]): void => {
        // events are logged by type only; they cannot be passed through Playwright
        log.push({ name: String(name), args: args.map((a) => (a instanceof Event ? `[${a.type}]` : a)) })
      },
  })
  const hud = createHud(root, handlers)

  const asked = params.get('state')
  let state: StateId = STATES.find((s) => s === asked) ?? 'calm'
  let patch: Partial<PlayingHud> = {}
  let waiters: (() => void)[] = []

  // The backdrop: straw, the free field as a dashed frame, and the selected plant's cell.
  let drawn = ''
  function backdrop(field: Rect, screen: Screen): void {
    const anchor = screen.screen === 'menu' ? null : (screen.hud.selection?.anchor ?? null)
    const key = [
      innerWidth,
      innerHeight,
      field.x,
      field.y,
      field.width,
      field.height,
      anchor?.x,
      anchor?.y,
    ].join()
    if (key === drawn) return
    drawn = key
    const ratio = Math.max(1, devicePixelRatio || 1)
    canvas!.width = Math.round(innerWidth * ratio)
    canvas!.height = Math.round(innerHeight * ratio)
    const ctx = canvas!.getContext('2d')
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.fillStyle = PALETTE.straw
    ctx.fillRect(0, 0, innerWidth, innerHeight)
    ctx.strokeStyle = PALETTE.strawDark
    ctx.lineWidth = 2
    ctx.setLineDash([8, 6])
    ctx.strokeRect(field.x + 4, field.y + 4, field.width - 8, field.height - 8)
    if (anchor) {
      const half = cellSize(field) / 2
      ctx.setLineDash([])
      ctx.fillStyle = PALETTE.leafLight
      ctx.strokeStyle = PALETTE.ink
      ctx.fillRect(anchor.x - half, anchor.y - half, half * 2, half * 2)
      ctx.strokeRect(anchor.x - half, anchor.y - half, half * 2, half * 2)
    }
  }

  function frame(): void {
    const screen = buildScreen(state, hud.fieldRect())
    if (screen.screen !== 'menu') Object.assign(screen.hud, patch)
    hud.render(screen)
    backdrop(hud.fieldRect(), screen)
    document.documentElement.dataset.ready = '1'
    const done = waiters
    waiters = []
    for (const resolve of done) resolve()
    requestAnimationFrame(frame)
  }

  window.mazebloomHud = {
    hud,
    log,
    states: STATES,
    show(next) {
      state = next
      patch = {}
    },
    tweak(next) {
      patch = { ...patch, ...next }
    },
    frame: () => new Promise((resolve) => waiters.push(resolve)),
    cell: () => cellSize(hud.fieldRect()),
  }
  requestAnimationFrame(frame)
}

boot()
