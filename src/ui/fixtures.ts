/**
 * The HUD review page (dev/hud.html): the real HUD over a plain straw field, fed hand-written screens.
 * A development tool, not part of the game; nothing in the game imports it.
 *
 *   dev/hud.html?state=menu | calm | wave | rush | selection | selection-wall | selection-many | toast |
 *                      caption | paused | won | lost | crowded-calm | crowded-wave | goals |
 *                      goals-broken | selection-upgrade | selection-upgrade-wave | selection-grow-wave |
 *                      selection-undo | hint | four-species | arrival | arrival-also | arrival-stats |
 *                      arrival-stars | guide | guide-menu | settings | settings-reset-armed |
 *                      paused-wave-list | menu-areas | won-stars | selection-dare-wave |
 *                      selection-dare-upgrade | selection-capped | goals-over | lost-kept |
 *                      menu-area-next | selection-scatterpod | selection-hitchburr |
 *                      selection-arrowleaf | selection-duskbloom | boss-wave | bosses-crowded |
 *                      boss-rush | paused-bosses | selection-wilted | selection-hasted | hint-tea |
 *                      hint-whistle | arrival-boss | wave-new-bugs
 *   &ax=0.5&ay=0.4     where the selected plant stands, as a share of the free field (selection states)
 *   &cell=64           the side of the selected plant's cell, as the shell's camera would give it
 *   &tray=crowded      any state with the fullest tray the HUD lays out: eight plants, five bonuses
 *   &grow=5            how many grow options the selected wall offers (selection-wall and
 *                      selection-grow-wave; five is the most the docked sheet holds)
 *   &plant=hitchburr   whose card arrival-stats shows (any attacker; Lancegrass when not given), and
 *   &tier=1            at which tier, with the next tier's values beside its own where there is one
 *                      (also the tier of selection-scatterpod and the other new plants' states)
 *   &stats=[...]       the stat lines of the selected plant and of the card, as JSON StatLine[]: to
 *                      try another wording than the page's own (see statsOf) in the real layout
 *   &longname          the first boss bar of bosses-crowded and boss-rush has a name far longer than
 *                      any of the game's, which the bar ends in an ellipsis
 *
 * Without &cell the selected plant's cell is as large as the camera would draw it on the smallest level,
 * which is the worst case for the selection panel. The other states have the tray of a level of the
 * MVP: its four plants. The crowded states fill the tray as the full game may: every plant of the game
 * (eight) and its five bonuses. The game data is not touched. The stat lines of the
 * selections and cards are the page's own, in the shell's manner (game/screen.ts, statLines) and in
 * the words slice 1 gives the shot and burr plants ("Range 3 to 5.5", "Splash 1, up to 4 bugs", "Burr
 * 1 a cell for 16 cells"), each new plant shown at the tier whose offer changes its longest line.
 * &stats tries any other wording. Like the shell, the page builds a fresh Screen and calls
 * render() every frame. Handlers only log; the log, the HUD and a few setters are on
 * window.mazebloomHud for the Playwright spec and for poking around. One exception: the controls of the
 * settings sheet also change the page's own SettingsView, as the shell's save would, so the slider, the
 * choices and the arming of "Reset progress" can be tried by hand. No handler ever changes the screen.
 */
import { BONUSES } from '../data/bonuses.ts'
import { INSECTS } from '../data/insects.ts'
import { LEVELS } from '../data/levels.ts'
import { PLANT_IDS, PLANTS } from '../data/plants.ts'
import { fitCamera, type Rect } from '../render/camera.ts'
import {
  FINAL_NOTE,
  growNote,
  SELL_NOTE_FULL,
  SELL_NOTE_WAVE,
  undoNote,
  upgradeNote,
} from '../game/reasons.ts'
import { PALETTE } from '../render/palette.ts'
import type { Arrival, BonusId, InsectAbility, InsectId, PlantId, PlantTier } from '../sim/types.ts'
import { MOTION_ATTRIBUTE } from './dom.ts'
import { SPEEDS, tierText } from './format.ts'
import { createHud } from './hud.ts'
import type {
  AreaCard,
  ArrivalCard,
  BossBar,
  Goals,
  GuideView,
  Hud,
  HudHandlers,
  IconRef,
  InsectTrait,
  LevelCard,
  MenuView,
  MotionSetting,
  PlayingHud,
  ResultInfo,
  Screen,
  SelectionInfo,
  SettingsView,
  StarResult,
  StatLine,
  TrayBonus,
  TrayPlant,
  UpgradeInfo,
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
  'selection-many',
  'crowded-calm',
  'crowded-wave',
  'goals',
  'goals-broken',
  'selection-upgrade',
  'selection-upgrade-wave',
  'selection-grow-wave',
  'selection-undo',
  'hint',
  'four-species',
  'arrival',
  'arrival-also',
  'arrival-stats',
  'arrival-stars',
  'guide',
  'guide-menu',
  'settings',
  'settings-reset-armed',
  'paused-wave-list',
  'menu-areas',
  'won-stars',
  'selection-dare-wave',
  'selection-dare-upgrade',
  'selection-capped',
  'goals-over',
  'lost-kept',
  'menu-area-next',
  'selection-scatterpod',
  'selection-hitchburr',
  'selection-arrowleaf',
  'selection-duskbloom',
  'boss-wave',
  'bosses-crowded',
  'boss-rush',
  'paused-bosses',
  'selection-wilted',
  'selection-hasted',
  'hint-tea',
  'hint-whistle',
  'arrival-boss',
  'wave-new-bugs',
] as const
export type StateId = (typeof STATES)[number]

export interface LogEntry {
  name: string
  args: unknown[]
}

/** A name longer than any the game has: a bar ends it in an ellipsis and never wraps (&longname). */
const LONG_BOSS_NAME = 'Great Horned Rhinoceros Beetle of the Lower Rockery'

const params = new URLSearchParams(location.search)
const anchorShare = { x: Number(params.get('ax') ?? 0.5), y: Number(params.get('ay') ?? 0.42) }
const askedCell = Number(params.get('cell') ?? NaN)
const crowdedTray = params.get('tray') === 'crowded'
const askedGrow = Number(params.get('grow') ?? 0)
const askedPlant = PLANT_IDS.find((id) => id === params.get('plant') && !PLANTS[id].wall) ?? 'lancegrass'
const askedTier = Number(params.get('tier') ?? 2)
const askedStats = parseStats(params.get('stats'))
const longName = params.has('longname') ? LONG_BOSS_NAME : 'Rhinoceros Beetle'

/** &stats: a JSON list of stat lines, or null when absent or not one. */
function parseStats(text: string | null): StatLine[] | null {
  if (text === null) return null
  try {
    const value: unknown = JSON.parse(text)
    const isLine = (x: unknown): x is StatLine =>
      typeof x === 'object' &&
      x !== null &&
      typeof (x as StatLine).label === 'string' &&
      typeof (x as StatLine).value === 'string' &&
      ((x as StatLine).next === null || typeof (x as StatLine).next === 'string')
    return Array.isArray(value) && value.every(isLine) ? value : null
  } catch {
    return null
  }
}

/** The tray of a level of the MVP, which every state shows unless it fills the tray. */
const LEVEL_TRAY: readonly PlantId[] = ['bramblet', 'lancegrass', 'coilvine', 'gumweed']

/** The attackers a wall can grow into, in the order of the game's data. */
const ATTACKERS: readonly PlantId[] = PLANT_IDS.filter((id) => !PLANTS[id].wall)

function plant(id: PlantId, dew: number, armed: PlantId | null): TrayPlant {
  const def = PLANTS[id]
  return {
    plant: id,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    cost: priceOf(id),
    affordable: priceOf(id) <= dew,
    armed: id === armed,
    hotkey: String(PLANT_IDS.indexOf(id) + 1),
    fresh: false,
    breaksDare: false,
  }
}

/** Dew to plant it: its first tier. */
function priceOf(id: PlantId): number {
  return PLANTS[id].tiers[0]?.cost ?? 0
}

/** Every plant of the game, eight of them: the fullest tray the HUD lays out. */
function eightPlants(dew: number, armed: PlantId | null): TrayPlant[] {
  return PLANT_IDS.map((id) => plant(id, dew, armed))
}

/** The bonuses in the order of the game's data, and the keys the shell gives them. */
const BONUS_IDS = Object.keys(BONUSES) as BonusId[]
const BONUS_KEYS = ['Q', 'W', 'E', 'R', 'T']

/** The five bonuses of the game, in the order of its data: the fullest tray the HUD lays out. */
function fiveBonuses(patch: Partial<TrayBonus>): TrayBonus[] {
  return BONUS_IDS.map((id, i) => bonus(id, { charges: i % 3, max: 2 + (i % 2), ...patch }))
}

/** What a bonus must be dropped on, as the shell words TrayBonus.aim from its effect. */
function aimOf(id: BonusId): TrayBonus['aim'] {
  const kind = BONUSES[id].effect.kind
  return kind === 'haste' ? 'plant' : kind === 'strike' ? 'insect' : 'field'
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
    hotkey: BONUS_KEYS[BONUS_IDS.indexOf(id)] ?? '',
    fresh: false,
    aim: aimOf(id),
    breaksDare: false,
    ...patch,
  }
}

/** A species' badges as the shell derives them (InsectDef): boss first, then its abilities, then armour. */
function traitsOf(id: InsectId): InsectTrait[] {
  const def = INSECTS[id]
  const traits: InsectTrait[] = def.boss ? ['boss'] : []
  for (const ability of def.abilities) traits.push(ABILITY_TRAITS[ability.kind])
  if (def.armour > 0) traits.push('armoured')
  return traits
}

const ABILITY_TRAITS: Record<InsectAbility['kind'], InsectTrait> = {
  unslowable: 'unslowable',
  snip: 'snips',
  stench: 'stench',
  heal: 'heals',
  dash: 'dashes',
}

/** A boss on the field, as the shell gives it to the HUD. */
function bossBar(insectId: number, hp: number, state = '', patch: Partial<BossBar> = {}): BossBar {
  return {
    insectId,
    kind: 'rhino',
    name: INSECTS.rhino.name,
    hp,
    traits: traitsOf('rhino'),
    state,
    ...patch,
  }
}

function chip(insect: InsectId, count: number, entrance: number, fresh = false): WaveChip {
  const def = INSECTS[insect]
  return {
    insect,
    name: def.name,
    size: def.size,
    count,
    entrance,
    traits: traitsOf(insect),
    fresh,
  }
}

/**
 * A busy wave: six groups from two burrows, three species each. The busiest the Call slab can be asked
 * to show is FULL_WAVE below (the state `four-species`).
 */
const BIG_WAVE: WaveChip[] = [
  chip('shield', 2, 1),
  chip('aphid', 20, 1),
  chip('ant', 10, 1),
  chip('shield', 2, 2),
  chip('ant', 14, 2),
  chip('rove', 8, 2),
]

/**
 * The fullest wave: four burrows (the most a campaign level may have), four species from each. No slab
 * has room for it; it shows what the slab leaves out and counts ("+N"), on one line of a fixed height.
 */
const FULL_WAVE: WaveChip[] = [1, 2, 3, 4].flatMap((entrance) => [
  chip('ant', 12, entrance),
  chip('rove', 8, entrance),
  chip('shield', 3, entrance, entrance === 1),
  chip('aphid', 20, entrance),
])

const DARE_TEXT = 'Win with 9 plants or fewer'

function goals(patch: Partial<Goals> = {}): Goals {
  return {
    crisp: { bites: 17, holding: true },
    dare: { kind: 'maxPlants', text: DARE_TEXT, state: 'open', progress: '6/9', over: false },
    have: { win: true, crisp: false, dare: false },
    ...patch,
  }
}

function playing(patch: Partial<PlayingHud> = {}): PlayingHud {
  const dew = patch.dew ?? 185
  return {
    levelName: 'Twin Burrows',
    levelLabel: '1-2',
    attempt: 1,
    dew,
    bites: 17,
    maxBites: 20,
    waveNumber: 10,
    waveCount: 12,
    phase: 'calm',
    bugsLeft: 0,
    plants: LEVEL_TRAY.map((id) => plant(id, dew, null)),
    bonuses: [bonus('spray', { charges: 2, max: 3 }), bonus('fire', { charges: 1, max: 2 })],
    jar: 0.4,
    call: { kind: 'call', enabled: true, bonus: 0, breaksDare: false },
    nextWave: BIG_WAVE.slice(),
    selection: null,
    hint: null,
    bosses: [],
    bossesMore: 0,
    goals: null,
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
    plants: LEVEL_TRAY.map((id) => plant(id, dew, null)),
    bonuses: [
      bonus('spray', { charges: 1, max: 3, cooldown: 0.65, usable: false }),
      bonus('fire', { charges: 1, max: 2, cooldown: 0.65, usable: false }),
    ],
    jar: 0.75,
    call: { kind: 'fighting', enabled: false, bonus: 0, breaksDare: false },
    ...patch,
  })
}

type Anchor = SelectionInfo['anchor']
type GrowOption = SelectionInfo['grow'][number]

function option(into: string, name: string, cost: number, short: number, final = false): GrowOption {
  const enabled = short <= 0
  return {
    into: into as PlantId,
    name,
    cost,
    enabled,
    note: enabled ? '' : growNote('dew', short),
    final,
    breaksDare: false,
  }
}

/** What a selection is unless a state says otherwise: a tier 1 plant with no offer, standing in calm. */
function selected(kind: PlantId, anchor: Anchor, patch: Partial<SelectionInfo>): SelectionInfo {
  const def = PLANTS[kind]
  return {
    plantId: 3,
    kind,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    tier: 1,
    tiers: def.tiers.length,
    tierCap: 1,
    stats: [],
    status: [],
    upgrade: null,
    sell: { enabled: true, refund: priceOf(kind), undo: false, note: SELL_NOTE_FULL, breaksDare: false },
    grow: [],
    finalNote: '',
    anchor,
    ...patch,
  }
}

function selection(kind: PlantId, anchor: Anchor, many = false, wave = false): SelectionInfo {
  if (PLANTS[kind].wall) {
    const grow: GrowOption[] = [
      option('lancegrass', 'Lancegrass', 50, 0, wave),
      option('coilvine', 'Coilvine', 65, 0, wave),
      option('gumweed', 'Gumweed', 40, 15, wave),
    ]
    if (many || askedGrow > grow.length) {
      // every other attacker of the game, the dearest out of reach
      const wall = priceOf(kind)
      grow.push(
        ...ATTACKERS.filter((id) => !grow.some((g) => g.into === id)).map((id) => {
          const price = priceOf(id) - wall
          return option(id, PLANTS[id].name, price, Math.max(0, price - 95), wave)
        }),
      )
    }
    if (!many && askedGrow > 0) grow.length = Math.min(grow.length, askedGrow)
    return selected(kind, anchor, {
      plantId: 7,
      sell: wave
        ? { enabled: false, refund: 7, undo: false, note: SELL_NOTE_WAVE, breaksDare: false }
        : { enabled: true, refund: 10, undo: false, note: SELL_NOTE_FULL, breaksDare: false },
      grow,
      finalNote: wave ? FINAL_NOTE : '',
    })
  }
  return selected(kind, anchor, {
    stats: statsOf(kind, 1, 1),
    sell: { enabled: false, refund: 45, undo: false, note: SELL_NOTE_WAVE, breaksDare: false },
  })
}

type Attack = PlantTier['attack']

/** A number of a plant and, where the tier on offer changes it, that tier's number. */
function line(label: string, a: number, b: number | undefined, unit = ''): StatLine {
  return { label, value: `${a}${unit}`, next: b === undefined || b === a ? null : `${b}${unit}` }
}

/** A worded line ("Range 3 to 5.5"), with the next tier's words where they differ. */
function words(label: string, now: string, then: string | null): StatLine {
  return { label, value: now, next: then === null || then === now ? null : then }
}

/** The selection's stat lines stop at four, as the shell's (game/screen.ts, MAX_STAT_LINES). */
const MAX_LINES = 4

/** "Double", "Triple", "1.5 times"; '' for a multiplier of 1, which is no multiplier. */
function limpWords(limp = 1): string {
  if (limp <= 1) return ''
  if (limp === 2) return 'Double'
  if (limp === 3) return 'Triple'
  return `${limp} times`
}

/**
 * A shot plant's lines in the shell's words (game/screen.ts, shotLines): Damage, Every, Range, then
 * Splash and Limping where the current or the offered tier has them; past four lines Every goes first.
 */
function shotLines(now: Extract<Attack, { kind: 'shot' }>, then: Attack | null): StatLine[] {
  const next = then?.kind === 'shot' ? then : null
  const range = (a: typeof now): string =>
    a.minRange > 0 ? `${a.minRange} to ${a.maxRange}` : `up to ${a.maxRange}`
  const splash = (a: typeof now): string =>
    a.maxTargets === undefined ? `${a.splash ?? 0}` : `${a.splash ?? 0}, up to ${a.maxTargets} bugs`
  const hasSplash = (now.splash ?? 0) > 0 || (next?.splash ?? 0) > 0
  const hasLimp = limpWords(now.limp) !== '' || (next !== null && limpWords(next.limp) !== '')
  const lines = [
    line('Damage', now.damage, next?.damage),
    line('Every', now.interval, next?.interval, 's'),
    words('Range', range(now), next && range(next)),
    ...(hasSplash ? [words('Splash', splash(now), next && splash(next))] : []),
    ...(hasLimp
      ? [words('Limping', limpWords(now.limp) || 'None', next && (limpWords(next.limp) || 'None'))]
      : []),
  ]
  return lines.length > MAX_LINES ? lines.filter((l) => l.label !== 'Every') : lines
}

/**
 * A burr plant's lines in the shell's words (game/screen.ts, burrLines): Burr, Every, Reach, then Hops
 * and Bugs only where the current or the offered tier has them (no hop and one bug are the plain case).
 */
function burrLines(now: Extract<Attack, { kind: 'burr' }>, then: Attack | null): StatLine[] {
  const next = then?.kind === 'burr' ? then : null
  const burr = (a: typeof now): string =>
    a.cells === undefined ? `${a.perCell} a cell` : `${a.perCell} a cell for ${a.cells} cells`
  const hops = now.hops > 0 || (next?.hops ?? 0) > 0
  const bugs = now.targets !== 1 || (next !== null && next.targets !== 1)
  const lines = [
    words('Burr', burr(now), next && burr(next)),
    line('Every', now.interval, next?.interval, 's'),
    line('Reach', now.range, next?.range),
    ...(hops ? [line('Hops', now.hops, next?.hops)] : []),
    ...(bugs ? [line('Bugs', now.targets, next?.targets)] : []),
  ]
  return lines.length > MAX_LINES ? lines.filter((l) => l.label !== 'Every') : lines
}

/** The numbers of a plant at `tier`, with the tier `next`'s where they differ: the lines of its card. */
function statsOf(kind: PlantId, tier: number, next: number): StatLine[] {
  const now = PLANTS[kind].tiers[tier - 1]?.attack
  const then = next === tier ? null : (PLANTS[kind].tiers[next - 1]?.attack ?? null)
  switch (now?.kind) {
    case 'line': {
      const b = then?.kind === 'line' ? then : null
      return [
        line('Damage', now.damage, b?.damage),
        line('Reach', now.range, b?.range),
        line('Every', now.interval, b?.interval, 's'),
        line('Pierces', now.maxTargets, b?.maxTargets),
      ]
    }
    case 'ring': {
      const b = then?.kind === 'ring' ? then : null
      return [
        line('Damage', now.damage, b?.damage),
        line('Every', now.interval, b?.interval, 's'),
        line('Bugs', now.targets, b?.targets),
      ]
    }
    case 'slow': {
      const b = then?.kind === 'slow' ? then : null
      const pace = (factor: number): number => Math.round(factor * 100)
      return [
        line('Pace', pace(now.factor), b ? pace(b.factor) : undefined, '%'),
        line('Radius', now.radius, b?.radius),
      ]
    }
    case 'shot':
      return shotLines(now, then)
    case 'burr':
      return burrLines(now, then)
    default:
      return []
  }
}

/** The next tier of a plant at `tier`, on offer and affordable (there must be one). */
function upgradeOffer(tier: number, wave: boolean, kind: PlantId = 'lancegrass'): UpgradeInfo {
  const offer = PLANTS[kind].tiers[tier]!
  return {
    toTier: tier + 1,
    cost: offer.cost,
    enabled: true,
    final: wave,
    breaksDare: false,
    perk: offer.note,
    note: upgradeNote(null, 0, wave),
  }
}

/** A plant (a Lancegrass unless said) at `tier` with the next tier on offer, in calm or under fire. */
function upgradable(
  anchor: Anchor,
  tier: number,
  wave: boolean,
  patch: Partial<SelectionInfo>,
  kind: PlantId = 'lancegrass',
): SelectionInfo {
  const def = PLANTS[kind]
  return selected(kind, anchor, {
    tier,
    tierCap: def.tiers.length,
    stats: askedStats ?? statsOf(kind, tier, tier + 1),
    upgrade: def.tiers[tier] ? upgradeOffer(tier, wave, kind) : null,
    sell: wave
      ? { enabled: false, refund: 45, undo: false, note: SELL_NOTE_WAVE, breaksDare: false }
      : { enabled: true, refund: 45, undo: false, note: '', breaksDare: false },
    finalNote: wave ? FINAL_NOTE : '',
    ...patch,
  })
}

/**
 * The tier each new plant is shown at on the review page: the one whose offer changes its longest line
 * (Hitchburr's burr, Scatterpod's splash, Arrowleaf's range, Duskbloom's limp).
 */
const SHOWN_AT: Partial<Record<PlantId, number>> = { scatterpod: 2, hitchburr: 1, arrowleaf: 2, duskbloom: 2 }

/** The tier a plant's selection state shows: &tier where the page is given one, else SHOWN_AT's. */
function shownTier(kind: PlantId): number {
  const tiers = PLANTS[kind].tiers.length
  if (!params.has('tier')) return SHOWN_AT[kind] ?? 1
  return Math.min(Math.max(1, Math.floor(askedTier) || 1), tiers)
}

const NO_STARS = { win: false, crisp: false, dare: false }

function refOf(arrival: Arrival): IconRef {
  switch (arrival.kind) {
    case 'plant':
      return { kind: 'plant', plant: arrival.id }
    case 'insect':
      return { kind: 'insect', insect: arrival.id }
    case 'bonus':
      return { kind: 'bonus', bonus: arrival.id }
    case 'feature':
      return { kind: 'feature', feature: arrival.id }
  }
}

function levelCard(i: number, patch: Partial<LevelCard> = {}): LevelCard {
  const level = LEVELS[i]!
  return {
    id: level.id,
    number: i + 1,
    label: `1-${i + 1}`,
    name: level.name,
    blurb: level.blurb,
    unlocked: i < 2,
    lockNote: i < 2 ? '' : `Win 1-${i} first`,
    stars: i === 0 ? { win: true, crisp: true, dare: false } : NO_STARS,
    crispText: `${level.crispBites} bites left`,
    dareText: DARE_TEXT,
    bestBites: i === 0 ? 17 : null,
    maxBites: level.appleBites,
    arrivals: (level.arrivals ?? []).map(refOf),
    boss: false,
    ...patch,
  }
}

/** A level the campaign does not have (yet), to fill an area of the level select as the full game will. */
function fakeLevel(area: number, place: number, name: string, patch: Partial<LevelCard> = {}): LevelCard {
  return {
    id: `fixture-${area}-${place}`,
    number: (area - 1) * 5 + place,
    label: `${area}-${place}`,
    name,
    blurb: 'A level that exists only on the HUD review page.',
    unlocked: false,
    lockNote: '',
    stars: NO_STARS,
    crispText: '17 bites left',
    dareText: 'Win without Bug Spray',
    bestBites: null,
    maxBites: 20,
    arrivals: [],
    boss: false,
    ...patch,
  }
}

/** The campaign as the level select shows it: one area, the first two levels open, two stars earned. */
const AREA_CARDS: AreaCard[] = [
  {
    number: 1,
    name: 'Kitchen Garden',
    blurb: 'One bed, one apple. Learn to bend the trail.',
    unlocked: true,
    starsToOpen: 0,
    winsToOpen: 0,
    lockNote: '',
    stars: 2,
    starsMax: LEVELS.length * 3,
    levels: LEVELS.map((_, i) => levelCard(i)),
  },
]

const menuView = (): MenuView => ({
  areas: AREA_CARDS.map((area) => ({ ...area, levels: area.levels.map((c) => ({ ...c })) })),
  stars: 2,
  starsMax: LEVELS.length * 3,
  focus: LEVELS[1]?.id ?? null,
  focusArea: null,
  muted: false,
})

const ALL_STARS = { win: true, crisp: true, dare: true }
const WIN_ONLY = { win: true, crisp: false, dare: false }

/** The second area of the full game, still locked: its levels are listed, dimmed. */
function greenhouse(starsToOpen: number, lockNote: string): AreaCard {
  return {
    number: 2,
    name: 'Greenhouse',
    blurb: 'Warm, damp and crowded. Bugs come in numbers.',
    unlocked: false,
    starsToOpen,
    winsToOpen: 3,
    lockNote,
    stars: 0,
    starsMax: 15,
    levels: ['Glasshouse Door', 'Seed Trays', 'Vine Arch', 'Damp Corner', 'Hothouse'].map((name, i) =>
      fakeLevel(2, i + 1, name),
    ),
  }
}

function kitchenGarden(levels: LevelCard[]): AreaCard {
  const stars = levels.reduce(
    (sum, l) => sum + [l.stars.win, l.stars.crisp, l.stars.dare].filter(Boolean).length,
    0,
  )
  return {
    number: 1,
    name: 'Kitchen Garden',
    blurb: 'One bed, one apple. Learn to bend the trail.',
    unlocked: true,
    starsToOpen: 0,
    winsToOpen: 0,
    lockNote: '',
    stars,
    starsMax: 15,
    levels,
  }
}

/**
 * The level select of the full game: an area of five with two levels open at once, every look of a
 * level card (three stars, one star, open and unwon, locked with its reason), and a second area that
 * is still locked and says what it lacks. Two open levels are unwon, so the menu points at the first
 * of them (focus), as menuFocus does.
 */
function areasView(): MenuView {
  const first: LevelCard[] = [
    levelCard(0, { stars: ALL_STARS, bestBites: 19 }),
    levelCard(1, { stars: WIN_ONLY, bestBites: 14 }),
    levelCard(2, { unlocked: true, lockNote: '' }),
    // a boss walks here: the level card wears the boss badge, its glyph and its word
    fakeLevel(1, 4, 'Stone Steps', {
      unlocked: true,
      dareText: 'Never dig up a plant',
      boss: true,
      arrivals: [{ kind: 'insect', insect: 'rhino' }],
    }),
    fakeLevel(1, 5, 'Long Border', { lockNote: 'Win 1-3 or 1-4 first' }),
  ]
  return {
    areas: [kitchenGarden(first), greenhouse(5, 'Earn 1 more star and win 1 more level in Kitchen Garden')],
    stars: 4,
    starsMax: 30,
    focus: first[2]!.id,
    focusArea: null,
    muted: false,
  }
}

/**
 * Every level of the first area won, and the second still short of stars: no open level is left to
 * win, so the menu points at the locked area (focusArea), far down the list.
 */
function areaNextView(): MenuView {
  const first: LevelCard[] = [
    levelCard(0, { stars: ALL_STARS, bestBites: 19 }),
    levelCard(1, { stars: WIN_ONLY, bestBites: 14 }),
    levelCard(2, { unlocked: true, lockNote: '', stars: WIN_ONLY, bestBites: 9 }),
    fakeLevel(1, 4, 'Stone Steps', { unlocked: true, stars: WIN_ONLY, bestBites: 11 }),
    fakeLevel(1, 5, 'Long Border', { unlocked: true, stars: WIN_ONLY, bestBites: 6 }),
  ]
  const area = kitchenGarden(first)
  return {
    areas: [area, greenhouse(area.stars + 2, 'Earn 2 more stars')],
    stars: area.stars,
    starsMax: 30,
    focus: null,
    focusArea: 2,
    muted: false,
  }
}

// ---------------------------------------------------------------------------------------------------
// Arrival cards, the Field guide, settings
// ---------------------------------------------------------------------------------------------------

function card(patch: Partial<ArrivalCard> & Pick<ArrivalCard, 'key' | 'icon' | 'title'>): ArrivalCard {
  return { kicker: 'New rule', tag: '', lines: [], traits: [], stats: [], also: [], ...patch }
}

/** A species with a trait: the fullest ordinary card. */
const SHIELD_CARD = card({
  key: 'insect:shield',
  icon: { kind: 'insect', insect: 'shield' },
  kicker: 'New bug',
  title: INSECTS.shield.name,
  tag: 'Armoured',
  lines: [INSECTS.shield.blurb, 'Marked with a shield wherever a wave lists it.'],
  traits: ['armoured'],
})

const RUSH_REF: IconRef = { kind: 'feature', feature: 'rush' }

/** What one stop owes beyond its two full cards, as one list. */
const ALSO_CARD = card({
  key: 'also',
  icon: { kind: 'plant', plant: 'gumweed' },
  kicker: 'New',
  title: 'Also new here',
  also: [
    {
      key: 'plant:gumweed',
      icon: { kind: 'plant', plant: 'gumweed' },
      title: PLANTS.gumweed.name,
      line: PLANTS.gumweed.blurb,
    },
    {
      key: 'bonus:fire',
      icon: { kind: 'bonus', bonus: 'fire' },
      title: BONUSES.fire.name,
      line: BONUSES.fire.blurb,
    },
    {
      key: 'feature:rush',
      icon: RUSH_REF,
      title: 'Rush',
      line: 'Call the next wave early for a little dew.',
    },
  ],
})

/**
 * The card of the selected plant (inspectSelection): everything the docked sheet has no room for. A
 * Lancegrass at tier 2 unless the page is asked for another attacker (&plant) or tier (&tier).
 */
function statsCard(): ArrivalCard {
  const kind = askedPlant
  const def = PLANTS[kind]
  const tier = Math.min(Math.max(1, Math.floor(askedTier) || 2), def.tiers.length)
  const next = Math.min(tier + 1, def.tiers.length)
  return card({
    key: `plant:${kind}`,
    icon: { kind: 'plant', plant: kind },
    kicker: 'Plant',
    title: def.name,
    tag: tierText(tier, def.tiers.length),
    // the perk of the tier on offer, where there is one: a plant at its top tier has none
    lines: [
      def.blurb,
      next > tier ? (def.tiers[next - 1]?.note ?? '') : '',
      FINAL_NOTE,
      SELL_NOTE_WAVE,
    ].filter((line) => line !== ''),
    stats: askedStats ?? statsOf(kind, tier, next),
  })
}

/** The card of the shell after the first win: what the three stars are. */
const STARS_CARD = card({
  key: 'feature:stars',
  icon: { kind: 'feature', feature: 'stars' },
  title: 'Three stars',
  tag: 'Rule',
  lines: [
    'Every level has three stars to earn.',
    'Win it. Win it with most of the apple left. Win it the hard way: its Dare.',
    'Stars open new gardens.',
  ],
})

function guide(): GuideView {
  return {
    groups: [
      {
        title: 'Plants',
        entries: PLANT_IDS.map((id) => ({
          key: `plant:${id}`,
          icon: { kind: 'plant', plant: id },
          title: PLANTS[id].name,
          tag: PLANTS[id].role,
        })),
      },
      {
        title: 'Bugs',
        entries: (['ant', 'rove', 'shield'] as const).map((id) => ({
          key: `insect:${id}`,
          icon: { kind: 'insect', insect: id },
          title: INSECTS[id].name,
          tag: INSECTS[id].armour > 0 ? 'Armoured' : 'Bug',
        })),
      },
      {
        title: 'Bonuses',
        entries: (['spray', 'fire'] as const).map((id) => ({
          key: `bonus:${id}`,
          icon: { kind: 'bonus', bonus: id },
          title: BONUSES[id].name,
          tag: 'Bonus',
        })),
      },
      {
        title: 'Rules',
        entries: [
          { key: 'feature:rush', icon: RUSH_REF, title: 'Rush', tag: 'Rule' },
          { key: 'feature:stars', icon: STARS_CARD.icon, title: 'Three stars', tag: 'Rule' },
        ],
      },
    ],
  }
}

/**
 * The settings as the page holds them. The sheet's controls change this one object (see boot), as the
 * shell's save would, so the same value comes back in the next frame's SettingsView.
 */
const settingsNow: SettingsView = {
  soundVolume: 0.8,
  muted: false,
  motion: 'system',
  systemReduced: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  speed: 1,
  speeds: SPEEDS.slice(),
  resetArmed: false,
}

/** What a control of the settings sheet does to the page's SettingsView; any other control disarms. */
function applySetting(name: string, args: unknown[]): void {
  const [value] = args
  if (name === 'resetProgress') {
    settingsNow.resetArmed = !settingsNow.resetArmed
    return
  }
  if (name === 'setSoundVolume' && typeof value === 'number') settingsNow.soundVolume = value
  else if (name === 'setMotion' && typeof value === 'string') {
    settingsNow.motion = value as MotionSetting
    // as the shell does: the HUD reads the player's choice from <html> (dom.ts, MOTION_ATTRIBUTE)
    if (value === 'system') document.documentElement.removeAttribute(MOTION_ATTRIBUTE)
    else document.documentElement.setAttribute(MOTION_ATTRIBUTE, value)
  } else if (name === 'setDefaultSpeed' && typeof value === 'number') settingsNow.speed = value
  else if (name === 'toggleMute') settingsNow.muted = !settingsNow.muted
  else return
  settingsNow.resetArmed = false
}

function star(earned: boolean, text: string, detail: string, before = false): StarResult {
  return { earned, before, text, detail }
}

/** A second win of a level: Win kept from before, Crisp and the Dare earned now, and an area opened. */
function resultStars(): ResultInfo {
  return {
    ...result(true),
    bitesLeft: 18,
    newBest: true,
    stars: {
      win: star(true, 'Win', '', true),
      crisp: star(true, '17 bites left', '18 bites left'),
      dare: star(true, DARE_TEXT, '8 plants'),
    },
    starsTotal: 5,
    starsMax: 30,
    opened: 'Greenhouse',
  }
}

function result(won: boolean): ResultInfo {
  return won
    ? {
        won: true,
        levelName: 'Twin Burrows',
        label: '1-2',
        bitesLeft: 14,
        maxBites: 20,
        kills: 212,
        waveNumber: 7,
        waveCount: 7,
        newBest: true,
        stars: {
          win: star(true, 'Win', ''),
          crisp: star(false, '17 bites left', '14 bites left'),
          dare: star(true, DARE_TEXT, '8 plants'),
        },
        starsTotal: 4,
        starsMax: LEVELS.length * 3,
        opened: null,
        nextLevelId: 'rockery',
      }
    : {
        won: false,
        levelName: 'Twin Burrows',
        label: '1-2',
        bitesLeft: 0,
        maxBites: 20,
        kills: 131,
        waveNumber: 5,
        waveCount: 7,
        newBest: false,
        stars: {
          win: star(false, 'Win', ''),
          crisp: star(false, '17 bites left', ''),
          dare: star(false, DARE_TEXT, ''),
        },
        starsTotal: 2,
        starsMax: LEVELS.length * 3,
        opened: null,
        nextLevelId: null,
      }
}

/** Builds the screen for `state`. `field` is the free rectangle, for placing the selected plant. */
export function buildScreen(state: StateId, field: Rect): Screen {
  const anchor: Anchor = {
    x: Math.round(field.x + field.width * anchorShare.x),
    y: Math.round(field.y + field.height * anchorShare.y),
    cell: cellSize(field),
  }
  switch (state) {
    case 'menu':
      return { screen: 'menu', ...menuView() }
    case 'menu-areas':
      return { screen: 'menu', ...areasView() }
    case 'menu-area-next':
      return { screen: 'menu', ...areaNextView() }
    case 'selection-dare-wave': {
      // A wall under fire on a Dare level: every grow option is final and would break the Dare, so each
      // wears the padlock and the cracked star at once; Sell is held by the roots and would break it too.
      // (The review page shows every mark together; a real Dare cracks under one kind of act.)
      const wall = selection('bramblet', anchor, false, true)
      return {
        screen: 'playing',
        hud: fighting({
          dew: 50,
          plants: LEVEL_TRAY.map((id) => ({ ...plant(id, 50, null), breaksDare: true })),
          selection: {
            ...wall,
            grow: wall.grow.map((g) => ({ ...g, breaksDare: true })),
            sell: { ...wall.sell, breaksDare: true },
          },
        }),
      }
    }
    case 'selection-dare-upgrade':
      // the Upgrade under fire, final, out of reach and breaking the Dare: padlock, crack and note at once
      return {
        screen: 'playing',
        hud: fighting({
          dew: 5,
          selection: upgradable(anchor, 1, true, {
            status: [{ kind: 'rooting', label: 'Rooting', seconds: 1.2 }],
            upgrade: {
              ...upgradeOffer(1, true),
              enabled: false,
              breaksDare: true,
              note: upgradeNote('dew', upgradeOffer(1, true).cost - 5, true),
            },
            sell: { enabled: false, refund: 45, undo: false, note: SELL_NOTE_WAVE, breaksDare: true },
          }),
        }),
      }
    case 'selection-capped':
      // tier 2 on a level that holds tier 3 back: the Upgrade is off and says why, the pip is dashed
      return {
        screen: 'playing',
        hud: playing({
          selection: upgradable(anchor, 2, false, {
            tierCap: 2,
            upgrade: { ...upgradeOffer(2, false), enabled: false, note: upgradeNote('cap', 0, false) },
          }),
        }),
      }
    case 'goals-over':
      // a plant past the Dare's limit in calm: it can still be sold, so the count is a warning
      return {
        screen: 'playing',
        hud: playing({
          goals: goals({
            dare: { kind: 'maxPlants', text: DARE_TEXT, state: 'open', progress: '10/9', over: true },
          }),
          plants: LEVEL_TRAY.map((id) => ({ ...plant(id, 185, null), breaksDare: true })),
          call: { kind: 'call', enabled: true, bonus: 0, breaksDare: true },
        }),
      }
    case 'lost-kept': {
      // a loss on a level won before: Win and Crisp are kept from an earlier run, the Dare was never had
      const lost = result(false)
      return {
        screen: 'result',
        hud: fighting({
          phase: 'lost',
          bites: 0,
          waveNumber: 5,
          waveCount: 7,
          nextWave: null,
          call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
        }),
        result: {
          ...lost,
          stars: {
            win: star(false, 'Win', '', true),
            crisp: star(false, '17 bites left', '', true),
            dare: star(false, DARE_TEXT, ''),
          },
        },
      }
    }
    case 'arrival':
      // the first of the three cards a stop owes, over the field before the first calm
      return {
        screen: 'arrival',
        over: 'field',
        hud: playing({ waveNumber: 1 }),
        menu: null,
        card: SHIELD_CARD,
        index: 0,
        count: 3,
        mode: 'new',
      }
    case 'arrival-also':
      return {
        screen: 'arrival',
        over: 'field',
        hud: playing({ waveNumber: 1 }),
        menu: null,
        card: ALSO_CARD,
        index: 2,
        count: 3,
        mode: 'new',
      }
    case 'arrival-stats':
      // the selected plant's card, asked for under fire: the game is paused behind it
      return {
        screen: 'arrival',
        over: 'field',
        hud: fighting({ dew: 96, paused: true }),
        menu: null,
        card: statsCard(),
        index: 0,
        count: 1,
        mode: 'reference',
      }
    case 'arrival-stars':
      // the card of the shell, over the level select (a migrated save, or a win played without cards)
      return {
        screen: 'arrival',
        over: 'menu',
        hud: null,
        menu: menuView(),
        card: STARS_CARD,
        index: 0,
        count: 1,
        mode: 'new',
      }
    case 'guide':
      return { screen: 'guide', guide: guide(), over: 'paused', hud: fighting({ paused: true }) }
    case 'guide-menu':
      return { screen: 'guide', guide: guide(), over: 'menu', hud: null }
    case 'settings':
      return {
        screen: 'settings',
        settings: { ...settingsNow, speeds: settingsNow.speeds.slice() },
        over: 'paused',
        hud: fighting({ paused: true }),
      }
    case 'settings-reset-armed':
      // the page starts this state armed (boot); a press of the button disarms and arms it like any other
      return {
        screen: 'settings',
        settings: { ...settingsNow, speeds: settingsNow.speeds.slice() },
        over: 'menu',
        hud: null,
      }
    case 'paused-wave-list':
      // the whole of the fullest wave, and both goals in words: what the top bar and the slab abbreviate
      return {
        screen: 'paused',
        hud: playing({ paused: true, goals: goals(), nextWave: FULL_WAVE.map((c) => ({ ...c })) }),
      }
    case 'won-stars':
      return {
        screen: 'result',
        hud: playing({
          phase: 'won',
          bites: 18,
          waveNumber: 7,
          waveCount: 7,
          nextWave: null,
          goals: goals({
            dare: { kind: 'maxPlants', text: DARE_TEXT, state: 'earned', progress: '8/9', over: false },
            have: { win: true, crisp: true, dare: true },
          }),
          call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
        }),
        result: resultStars(),
      }
    case 'calm':
      return {
        screen: 'playing',
        hud: playing({ plants: LEVEL_TRAY.map((id) => plant(id, 185, 'coilvine')) }),
      }
    case 'wave':
      return { screen: 'playing', hud: fighting() }
    case 'rush':
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          bugsLeft: 4,
          call: { kind: 'rush', enabled: true, bonus: 15, breaksDare: false },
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
    case 'selection-many':
      return { screen: 'playing', hud: playing({ selection: selection('bramblet', anchor, true) }) }
    case 'crowded-calm':
      return {
        screen: 'playing',
        hud: playing({ dew: 110, plants: eightPlants(110, 'coilvine'), bonuses: fiveBonuses({}) }),
      }
    case 'crowded-wave':
      return {
        screen: 'playing',
        hud: fighting({
          plants: eightPlants(42, null),
          bonuses: fiveBonuses({ cooldown: 0.4 }).map((b, i) =>
            i === 0 ? { ...b, usable: true, cooldown: 0 } : b,
          ),
          jar: 0.6,
        }),
      }
    case 'goals':
      // the 'stars' card has been seen: both open goals in the top bar, and the "new" marks of an
      // attempt that meets a plant, a bonus and a bug for the first time
      return {
        screen: 'playing',
        hud: playing({
          goals: goals(),
          plants: LEVEL_TRAY.map((id) => ({ ...plant(id, 185, null), fresh: id === 'gumweed' })),
          bonuses: [
            bonus('spray', { charges: 2, max: 3 }),
            bonus('fire', { charges: 1, max: 2, fresh: true }),
          ],
          nextWave: [chip('shield', 2, 1, true), chip('ant', 10, 1), chip('ant', 14, 2), chip('rove', 8, 2)],
        }),
      }
    case 'goals-broken':
      // under fire with both stars lost: too many bites taken, a plant too many; whatever would break
      // the Dare (again) wears the cracked star
      return {
        screen: 'playing',
        hud: fighting({
          bites: 15,
          goals: goals({
            crisp: { bites: 17, holding: false },
            dare: { kind: 'maxPlants', text: DARE_TEXT, state: 'broken', progress: '10/9', over: false },
            have: NO_STARS,
          }),
          plants: LEVEL_TRAY.map((id) => ({ ...plant(id, 42, null), breaksDare: true })),
          // (the review page shows every mark at once: a real Dare cracks under one kind of act)
          bonuses: [
            bonus('spray', { charges: 1, max: 3, cooldown: 0.65, breaksDare: true }),
            bonus('fire', { charges: 1, max: 2, cooldown: 0.65 }),
          ],
          bugsLeft: 4,
          call: { kind: 'rush', enabled: true, bonus: 15, breaksDare: true },
          nextWave: [chip('rove', 8, 1), chip('ant', 12, 2)],
        }),
      }
    case 'selection-upgrade':
      return { screen: 'playing', hud: playing({ selection: upgradable(anchor, 1, false, {}) }) }
    case 'selection-scatterpod':
    case 'selection-hitchburr':
    case 'selection-arrowleaf':
    case 'selection-duskbloom': {
      // a plant of slice 1 in calm, its next tier on offer: its longest stat lines and what they become
      const kind = state.slice('selection-'.length) as PlantId
      return {
        screen: 'playing',
        hud: playing({
          plants: eightPlants(185, null),
          selection: upgradable(anchor, shownTier(kind), false, {}, kind),
        }),
      }
    }
    case 'selection-upgrade-wave':
      // a tier bought under fire is final: the padlock on the button and its words
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          selection: upgradable(anchor, 2, true, {
            status: [{ kind: 'rooting', label: 'Rooting', seconds: 2.4 }],
          }),
        }),
      }
    case 'selection-grow-wave':
      return {
        screen: 'playing',
        hud: fighting({ dew: 96, selection: selection('bramblet', anchor, false, true) }),
      }
    case 'selection-undo':
      // a wall that stood through a call, grown in this calm: one press takes the grow back
      return {
        screen: 'playing',
        hud: playing({
          selection: upgradable(anchor, 1, false, {
            sell: {
              enabled: true,
              refund: 50,
              undo: true,
              note: undoNote('lancegrass', { kind: 'bramblet', tier: 1 }, PLANTS.bramblet.name),
              breaksDare: false,
            },
          }),
        }),
      }
    case 'hint':
      // a tray plant in hand, its ghost not on the field yet: the strip says what it is
      return {
        screen: 'playing',
        hud: playing({
          plants: LEVEL_TRAY.map((id) => plant(id, 185, 'lancegrass')),
          hint: {
            title: `${PLANTS.lancegrass.name}, ${PLANTS.lancegrass.role}`,
            text: PLANTS.lancegrass.blurb,
          },
        }),
      }
    case 'four-species':
      return { screen: 'playing', hud: playing({ nextWave: FULL_WAVE.map((c) => ({ ...c })) }) }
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
    case 'boss-wave':
      // one boss under fire, charging: its bar stands in the fought slab, in the line of the chips
      return { screen: 'playing', hud: fighting({ bosses: [bossBar(41, 0.62, 'Charging')] }) }
    case 'bosses-crowded':
      // a rushed boss wave: two bars and "+1", and the fullest tray at once (with &tray=crowded)
      return {
        screen: 'playing',
        hud: fighting({
          bosses: [bossBar(41, 0.62, 'Charging', { name: longName }), bossBar(57, 0.18)],
          bossesMore: 1,
        }),
      }
    case 'boss-rush':
      // a rush on offer while two bosses walk: the bars shrink to a strip along the button's top edge,
      // clear of the cracked star
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          bugsLeft: 6,
          call: { kind: 'rush', enabled: true, bonus: 15, breaksDare: true },
          bosses: [bossBar(41, 0.62, 'Charging', { name: longName }), bossBar(57, 0.18)],
          bossesMore: 2,
          nextWave: [chip('rhino', 1, 1, true), chip('ant', 12, 2)],
        }),
      }
    case 'paused-bosses':
      // the pause sheet lists the bosses alive with every trait in words, and counts the rest
      return {
        screen: 'paused',
        hud: fighting({
          paused: true,
          bosses: [bossBar(41, 0.62, 'Charging'), bossBar(57, 0.18)],
          bossesMore: 1,
          nextWave: [chip('rhino', 1, 1), chip('nurse', 2, 2), chip('ant', 12, 2)],
        }),
      }
    case 'selection-wilted':
      // cut by a Leafcutter: the plant blocks and does not fight; a tier bought now also roots it
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          selection: upgradable(anchor, 1, true, {
            status: [
              { kind: 'wilted', label: 'Wilted', seconds: 4.2 },
              { kind: 'rooting', label: 'Rooting', seconds: 1.6 },
            ],
          }),
        }),
      }
    case 'selection-hasted':
      // all three statuses at once (a wilt the tea did not reach is not a real case; the page shows
      // the three glyphs together); with &grow=5 on a wall the statuses stand on the icon's edge
      return {
        screen: 'playing',
        hud: fighting({
          dew: 96,
          selection: upgradable(anchor, 2, true, {
            status: [
              { kind: 'hasted', label: 'Hasted', seconds: 6.5 },
              { kind: 'wilted', label: 'Wilted', seconds: 2.1 },
              { kind: 'rooting', label: 'Rooting', seconds: 0.8 },
            ],
          }),
        }),
      }
    case 'hint-tea':
    case 'hint-whistle': {
      // a bonus that must land on a plant or near a bug: the strip says so beside its name
      const id: BonusId = state === 'hint-tea' ? 'tea' : 'whistle'
      return {
        screen: 'playing',
        hud: fighting({
          bonuses: fiveBonuses({ usable: true, charges: 2 }).map((b) => ({ ...b, armed: b.bonus === id })),
          hint: { title: BONUSES[id].name, text: BONUSES[id].blurb },
        }),
      }
    }
    case 'arrival-boss':
      // a boss's card: every trait it has, each a badge with its word
      return {
        screen: 'arrival',
        over: 'field',
        hud: playing({ waveNumber: 4 }),
        menu: null,
        card: card({
          key: 'insect:rhino',
          icon: { kind: 'insect', insect: 'rhino' },
          kicker: 'New bug',
          title: INSECTS.rhino.name,
          tag: 'Boss',
          lines: [INSECTS.rhino.blurb],
          traits: traitsOf('rhino'),
        }),
        index: 0,
        count: 1,
        mode: 'new',
      }
    case 'wave-new-bugs':
      // the four bugs of slice 2 in the next wave: the slab draws each one's first trait as a glyph
      return {
        screen: 'playing',
        hud: playing({
          nextWave: [
            chip('leafcutter', 3, 1, true),
            chip('nurse', 2, 1),
            chip('stink', 4, 2),
            chip('rhino', 1, 2, true),
          ],
        }),
      }
    case 'won':
      return {
        screen: 'result',
        hud: playing({
          phase: 'won',
          bites: 14,
          waveNumber: 7,
          waveCount: 7,
          nextWave: null,
          call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
        }),
        result: result(true),
      }
    case 'lost':
      return {
        screen: 'result',
        hud: fighting({
          phase: 'lost',
          bites: 0,
          waveNumber: 5,
          waveCount: 7,
          nextWave: null,
          call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
        }),
        result: result(false),
      }
  }
}

/** The fullest tray under whatever `hud` shows (&tray=crowded): eight plants, five bonuses. */
function crowd(hud: PlayingHud): Pick<PlayingHud, 'plants' | 'bonuses'> {
  const armed = hud.plants.find((p) => p.armed)?.plant ?? null
  const wave = hud.phase === 'wave'
  // the marks of the state's own tray carry over, so that they are seen on crowded cards too
  const fresh = hud.plants.some((p) => p.fresh)
  const breaksDare = hud.plants.some((p) => p.breaksDare)
  return {
    plants: eightPlants(hud.dew, armed).map((p, i) => ({ ...p, fresh: fresh && i % 3 === 0, breaksDare })),
    bonuses: fiveBonuses(wave ? { cooldown: 0.4 } : {}).map((b, i) => ({
      ...b,
      // the bonus in hand stays in hand (the hint states): the strip says what it must be dropped on
      armed: hud.bonuses.some((own) => own.bonus === b.bonus && own.armed),
      fresh: (hud.bonuses[i]?.fresh ?? false) || (fresh && i === 4),
      breaksDare: hud.bonuses[i]?.breaksDare ?? false,
    })),
  }
}

/**
 * The selected plant's cell: as asked with &cell, else the largest cell a real level gets in `field`
 * (the smallest level of the campaign, fitted by the camera).
 */
export function cellSize(field: Rect): number {
  if (askedCell > 0) return askedCell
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
      /**
       * Overrides merged into the Screen itself on every frame from now on (cleared by show): its card,
       * guide, settings, result, areas and so on, by the names of the Screen in types.ts.
       */
      patchScreen(patch: Record<string, unknown>): void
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
        if (state === 'settings' || state === 'settings-reset-armed') applySetting(String(name), args)
      },
  })
  const hud = createHud(root, handlers)

  const asked = params.get('state')
  let state: StateId = STATES.find((s) => s === asked) ?? 'calm'
  let patch: Partial<PlayingHud> = {}
  let screenPatch: Record<string, unknown> = {}
  let waiters: (() => void)[] = []
  settingsNow.resetArmed = state === 'settings-reset-armed'
  // A sheet opened from the level select has no menu of its own to draw: the one behind it is the one
  // drawn last. The shell has always shown the menu first; so does this page.
  hud.render(buildScreen('menu', hud.fieldRect()))

  // The backdrop: straw, the free field as a dashed frame, and the selected plant's cell.
  let drawn = ''
  function backdrop(field: Rect, screen: Screen): void {
    const anchor = 'hud' in screen ? (screen.hud?.selection?.anchor ?? null) : null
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
      const half = anchor.cell / 2
      ctx.setLineDash([])
      ctx.fillStyle = PALETTE.leafLight
      ctx.strokeStyle = PALETTE.ink
      ctx.fillRect(anchor.x - half, anchor.y - half, half * 2, half * 2)
      ctx.strokeRect(anchor.x - half, anchor.y - half, half * 2, half * 2)
    }
  }

  function frame(): void {
    const screen = buildScreen(state, hud.fieldRect())
    if ('hud' in screen && screen.hud) {
      if (crowdedTray) Object.assign(screen.hud, crowd(screen.hud))
      Object.assign(screen.hud, patch)
    }
    Object.assign(screen, screenPatch)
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
      screenPatch = {}
      settingsNow.resetArmed = next === 'settings-reset-armed'
    },
    tweak(next) {
      patch = { ...patch, ...next }
    },
    patchScreen(next) {
      screenPatch = { ...screenPatch, ...next }
    },
    frame: () => new Promise((resolve) => waiters.push(resolve)),
    cell: () => cellSize(hud.fieldRect()),
  }
  requestAnimationFrame(frame)
}

boot()
