/**
 * Builds what the HUD shows (a `Screen` and its parts) from the world, the save and the shell's own UI
 * state. Pure: no DOM, no clock, nothing remembered between calls, so it is built afresh every frame
 * and tested in Node.
 *
 * Every number comes from the world: unit numbers from world.defs, rule numbers from world.defs.rules,
 * never from src/data or the rule aliases of constants.ts, so a level played on other definitions (a
 * test fixture, a practice level) shows its own. What the shell needs of the campaign (its levels, its
 * areas, the definitions the level select is worded from) is handed in by app.ts.
 */
import type { Armed, Ghost } from '../render/types.ts'
import { secondsToTicks, TICK_DT } from '../sim/constants.ts'
import {
  arrivalKey,
  attackOf,
  checkCall,
  checkGrow,
  checkSell,
  checkUpgrade,
  dareStatus,
  evaluateStars,
  levelLabel,
  nextWavePreview,
  plantById,
  plantCoverage,
  topTier,
  wouldBreakDare,
} from '../sim/index.ts'
import type {
  AreaDef,
  Arrival,
  BonusId,
  Dare,
  DareStatus,
  FeatureId,
  GameDefs,
  InsectAbility,
  InsectId,
  LevelDef,
  Plant,
  PlantAttack,
  World,
} from '../sim/types.ts'
import { crispGoalText, plural, WIN_TEXT } from '../ui/format.ts'
import type {
  AreaCard,
  ArrivalCard,
  BossBar,
  Goals,
  GuideEntry,
  GuideView,
  IconRef,
  InsectTrait,
  LevelCard,
  MenuView,
  PlantStatus,
  PlayingHud,
  ResultInfo,
  Screen,
  SelectionInfo,
  StarResult,
  StarSet,
  StatLine,
  TrayBonus,
  TrayPlant,
  UpgradeInfo,
  WaveChip,
} from '../ui/types.ts'
import { FINAL_NOTE, growNote, SELL_NOTE_FULL, SELL_NOTE_WAVE, undoNote, upgradeNote } from './reasons.ts'
import { areaLack, isAreaOpen, isLevelOpen, menuFocus, starsOf, starTotal, type SaveData } from './save.ts'

/** Everything the HUD shows that the world does not know. */
export interface UiState {
  armed: Armed | null
  /** Id of the selected plant, or -1. */
  selected: number
  /**
   * Where the selected plant's cell is on screen and how large it is drawn (CSS pixels); the camera
   * knows, the world does not. Null hides the selection (paused, or a card lies over the field).
   */
  selectionAnchor: { x: number; y: number; cell: number } | null
  speed: number
  paused: boolean
  muted: boolean
  toast: PlayingHud['toast']
  caption: PlayingHud['caption']
  /** Counts the levels started in this run of the app, restarts included. */
  attempt: number
  /** "1-3" for a campaign level (levelLabel), '' for practice. */
  label: string
  /** Arrival keys that wear the "new" mark on this attempt (cards.ts, isFresh). */
  fresh: readonly string[]
  /**
   * save.seen: the goals and the cracked-star marks show once it holds 'feature:stars' (and the
   * attempt did not start with a tutorial), and a tier is offered once its card has been seen.
   */
  seen: readonly string[]
  /**
   * This attempt started with a tutorial (still so after Skip or its last step). Its goals and
   * cracked-star marks wait for another attempt: the tutorial's own build breaks its level's Dare, a
   * player who met the stars on another level first must not watch the lesson break one, and goals
   * that came in mid-attempt could show a Dare already broken (CLAUDE.md, Three stars).
   */
  tutorial: boolean
  /** Stars the save holds for this level; none for practice. */
  have: StarSet
  /** A ghost of the item in hand is on the field: the description strip gives way to it. */
  ghostOnField: boolean
}

/** What the shell adds to a finished level for the result sheet. */
export interface ResultMeta {
  newBest: boolean
  /** nextLevel(save, levels, areas, id) after the win is recorded; null for practice. */
  nextLevelId: string | null
  /** Stars the save held for this level before the run; none for practice. */
  before: StarSet
  /** Stars over the whole campaign after the run, and how many there are. */
  starsTotal: number
  starsMax: number
  /** Name of the area this run opened, or null. */
  opened: string | null
}

/** One digit per tray slot: a tray holds up to eight plants. */
export const PLANT_HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const
/** One letter per bonus slot, along the keyboard's top row: a tray holds up to five bonuses. */
export const BONUS_HOTKEYS = ['Q', 'W', 'E', 'R', 'T'] as const
/** Boss bars the Call slab holds; the bosses alive beyond them are counted (PlayingHud.bossesMore). */
export const BOSS_BARS = 2
/** The state word of a boss bar while its boss is charging (Insect.dashing). */
export const CHARGING = 'Charging'

export const NO_STARS: StarSet = { win: false, crisp: false, dare: false }

/** The key of the shell's own card after the first win, and of the tier cards. */
const STARS_KEY = arrivalKey({ kind: 'feature', id: 'stars' })

/** The key ArrivalCard.key carries on the "Also new here" list: no arrival has it. */
export const ALSO_KEY = 'also'
export const ALSO_TITLE = 'Also new here'

// ---------------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------------

/** What a Dare asks, as the pause sheet, the level card and the result sheet say it. */
export function dareText(dare: Dare, defs: GameDefs): string {
  switch (dare.kind) {
    case 'maxPlants': {
      const what = dare.attackersOnly
        ? plural(dare.count, 'attacker', 'attackers')
        : plural(dare.count, 'plant', 'plants')
      return `Win with ${dare.count} ${what} or fewer`
    }
    case 'maxDew':
      return `Spend ${dare.amount} dew or less`
    case 'maxBonuses': {
      const name =
        dare.bonus !== undefined && Object.hasOwn(defs.bonuses, dare.bonus)
          ? defs.bonuses[dare.bonus].name
          : null
      if (dare.count === 0) return name ? `Win without ${name}` : 'Win without bonuses'
      return name
        ? `Use ${name} at most ${dare.count} ${plural(dare.count, 'time', 'times')}`
        : `Use at most ${dare.count} ${plural(dare.count, 'bonus', 'bonuses')}`
    }
    case 'neverSell':
      return 'Never dig up a plant'
    case 'minRushes':
      return `Rush at least ${dare.count} ${plural(dare.count, 'wave', 'waves')}`
  }
}

/** The top bar's short counter ("6/9"); '' for a Dare whose count says nothing worth a glance. */
export function dareProgress(dare: Dare, status: DareStatus): string {
  return dare.kind === 'neverSell' ? '' : `${status.value}/${status.limit}`
}

/** How a run did against its Dare, for the result sheet: "8 plants", "310 dew". */
export function dareDetail(dare: Dare, status: DareStatus): string {
  const n = status.value
  switch (dare.kind) {
    case 'maxPlants':
      return `${n} ${dare.attackersOnly ? plural(n, 'attacker', 'attackers') : plural(n, 'plant', 'plants')}`
    case 'maxDew':
      return `${n} dew`
    case 'maxBonuses':
      return `${n} ${plural(n, 'drop', 'drops')}`
    case 'neverSell':
      return n === 0 ? 'None dug up' : `${n} dug up`
    case 'minRushes':
      return `${n} ${plural(n, 'rush', 'rushes')}`
  }
}

/** The badge of each ability kind. */
const ABILITY_TRAITS: Record<InsectAbility['kind'], InsectTrait> = {
  unslowable: 'unslowable',
  snip: 'snips',
  stench: 'stench',
  heal: 'heals',
  dash: 'dashes',
}

/**
 * The badges an insect wears on wave chips, boss bars and its card, in the order the HUD draws them (a
 * chip draws its first as the glyph): 'boss', then one per ability in the order of InsectDef.abilities,
 * then 'armoured' for armour > 0.
 */
export function traitsOf(defs: GameDefs, insect: InsectId): InsectTrait[] {
  const def = defs.insects[insect]
  const traits: InsectTrait[] = def.boss ? ['boss'] : []
  for (const ability of def.abilities) {
    const trait = ABILITY_TRAITS[ability.kind]
    if (!traits.includes(trait)) traits.push(trait)
  }
  if (def.armour > 0) traits.push('armoured')
  return traits
}

/**
 * What a bonus must be dropped on (TrayBonus.aim), from what it does: a haste works on a plant, a strike
 * takes the bug nearest the spot, everything else lands anywhere on the field.
 */
export function aimOf(defs: GameDefs, bonus: BonusId): TrayBonus['aim'] {
  const kind = defs.bonuses[bonus].effect.kind
  return kind === 'haste' ? 'plant' : kind === 'strike' ? 'insect' : 'field'
}

/** Where a bonus card says to drag it, by its aim. */
const DRAG_WORDS: Record<TrayBonus['aim'], string> = {
  field: 'Drag it onto the field during a wave.',
  plant: 'Drag it onto a plant during a wave.',
  insect: 'Drag it near a bug during a wave.',
}

export function iconOf(arrival: Arrival): IconRef {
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

export function arrivalOf(ref: IconRef): Arrival {
  switch (ref.kind) {
    case 'plant':
      return { kind: 'plant', id: ref.plant }
    case 'insect':
      return { kind: 'insect', id: ref.insect }
    case 'bonus':
      return { kind: 'bonus', id: ref.bonus }
    case 'feature':
      return { kind: 'feature', id: ref.feature }
  }
}

/** The words of the cards that are rules, not things: the shell words them (FeatureId). */
function featureWords(id: FeatureId, defs: GameDefs): { title: string; lines: string[] } {
  switch (id) {
    case 'rush':
      return {
        title: 'Rush',
        lines: [
          'Call the next wave while one is still on the field.',
          `Each rush pays ${defs.rules.rushBonus} dew at once.`,
        ],
      }
    case 'paving':
      return {
        title: 'Paving',
        lines: ['Bugs walk over flagstones, but nothing can be planted on them.', 'Lines reach across them.'],
      }
    case 'tier2':
      return {
        title: 'Tier 2',
        lines: [
          'Select a plant and press Upgrade to raise it a tier.',
          'In calm an upgrade can be undone until you call the wave.',
        ],
      }
    case 'tier3':
      return {
        title: 'Tier 3',
        lines: ['A plant can now reach its third tier.', 'Upgrade it once more for its strongest form.'],
      }
    case 'stars':
      return {
        title: 'Three stars',
        lines: [
          'Every level has three stars to earn.',
          'Win it. Win it with most of the apple left. Win it the hard way: its Dare.',
          'Stars open new gardens.',
        ],
      }
  }
}

const KICKERS: Record<Arrival['kind'], { new: string; reference: string }> = {
  plant: { new: 'New plant', reference: 'Plant' },
  insect: { new: 'New bug', reference: 'Bug' },
  bonus: { new: 'New bonus', reference: 'Bonus' },
  feature: { new: 'New rule', reference: 'Rule' },
}

/** What a thing is called and its one-word nature, for a card's head and an entry of the guide. */
function titleAndTag(arrival: Arrival, defs: GameDefs): { title: string; tag: string } {
  switch (arrival.kind) {
    case 'plant':
      return { title: defs.plants[arrival.id].name, tag: defs.plants[arrival.id].role }
    case 'insect': {
      const def = defs.insects[arrival.id]
      return { title: def.name, tag: def.boss ? 'Boss' : def.armour > 0 ? 'Armoured' : 'Bug' }
    }
    case 'bonus':
      return { title: defs.bonuses[arrival.id].name, tag: 'Bonus' }
    case 'feature':
      return { title: featureWords(arrival.id, defs).title, tag: 'Rule' }
  }
}

/** True when the definitions know the thing (a key from another roster is not drawn). */
export function knows(defs: GameDefs, arrival: Arrival): boolean {
  switch (arrival.kind) {
    case 'plant':
      return Object.hasOwn(defs.plants, arrival.id)
    case 'insect':
      return Object.hasOwn(defs.insects, arrival.id)
    case 'bonus':
      return Object.hasOwn(defs.bonuses, arrival.id)
    case 'feature':
      return true
  }
}

function linesOf(arrival: Arrival, defs: GameDefs): string[] {
  switch (arrival.kind) {
    case 'plant': {
      const def = defs.plants[arrival.id]
      const first = def.tiers[0]
      return first ? [def.blurb, `Plant it for ${first.cost} dew.`] : [def.blurb]
    }
    case 'insect': {
      const def = defs.insects[arrival.id]
      if (def.armour <= 0) return [def.blurb]
      const armour = `Armoured: every hit of a plant loses ${def.armour}.`
      // a wave chip draws the first badge as its glyph: a boss or a bug with an ability wears another
      if (traitsOf(defs, arrival.id)[0] !== 'armoured') return [def.blurb, armour]
      return [def.blurb, armour, 'Marked with a shield wherever a wave lists it.']
    }
    case 'bonus':
      return [defs.bonuses[arrival.id].blurb, DRAG_WORDS[aimOf(defs, arrival.id)]]
    case 'feature':
      return featureWords(arrival.id, defs).lines
  }
}

/** An arrival card: 'new' at a stop, 'reference' when the player asked for it (the guide, a list). */
export function arrivalCard(arrival: Arrival, defs: GameDefs, mode: 'new' | 'reference'): ArrivalCard {
  const { title, tag } = titleAndTag(arrival, defs)
  return {
    key: arrivalKey(arrival),
    icon: iconOf(arrival),
    kicker: KICKERS[arrival.kind][mode],
    title,
    tag,
    lines: linesOf(arrival, defs),
    traits: arrival.kind === 'insect' ? traitsOf(defs, arrival.id) : [],
    stats: [],
    also: [],
  }
}

/** The "Also new here" card: what one stop owes beyond its two full cards, one line each. */
export function alsoCard(entries: readonly Arrival[], defs: GameDefs): ArrivalCard {
  const known = entries.filter((arrival) => knows(defs, arrival))
  const first = known[0]
  return {
    key: ALSO_KEY,
    icon: first ? iconOf(first) : { kind: 'feature', feature: 'stars' },
    kicker: 'New',
    title: ALSO_TITLE,
    tag: '',
    lines: [],
    traits: [],
    stats: [],
    also: known.map((arrival) => ({
      key: arrivalKey(arrival),
      icon: iconOf(arrival),
      title: titleAndTag(arrival, defs).title,
      line: linesOf(arrival, defs)[0] ?? '',
    })),
  }
}

/**
 * The card of the selected plant (HudHandlers.inspectSelection): everything the docked sheet has no
 * room for. Its numbers at its tier with the next tier's beside them, and the notes of its buttons.
 */
export function selectionCard(selection: SelectionInfo): ArrivalCard {
  const lines = [
    selection.blurb,
    selection.upgrade?.perk ?? '',
    selection.finalNote,
    selection.upgrade?.note ?? '',
    selection.sell.note,
  ].filter((line) => line !== '')
  return {
    key: arrivalKey({ kind: 'plant', id: selection.kind }),
    icon: { kind: 'plant', plant: selection.kind },
    kicker: 'Plant',
    title: selection.name,
    tag: `Tier ${selection.tier} of ${selection.tiers}`,
    lines: [...new Set(lines)],
    traits: [],
    stats: selection.stats.map((line) => ({ ...line })),
    also: [],
  }
}

const GUIDE_GROUPS: { kind: Arrival['kind']; title: GuideView['groups'][number]['title'] }[] = [
  { kind: 'plant', title: 'Plants' },
  { kind: 'insect', title: 'Bugs' },
  { kind: 'bonus', title: 'Bonuses' },
  { kind: 'feature', title: 'Rules' },
]

const FEATURES: readonly FeatureId[] = ['rush', 'paving', 'tier2', 'tier3', 'stars']

/** Every thing the definitions hold, in the order of the definitions: the guide's order. */
function everything(defs: GameDefs): Arrival[] {
  return [
    ...Object.values(defs.plants).map((def): Arrival => ({ kind: 'plant', id: def.id })),
    ...Object.values(defs.insects).map((def): Arrival => ({ kind: 'insect', id: def.id })),
    ...Object.values(defs.bonuses).map((def): Arrival => ({ kind: 'bonus', id: def.id })),
    ...FEATURES.map((id): Arrival => ({ kind: 'feature', id })),
  ]
}

/** The Field guide: what `seen` holds, grouped, each group in the order of the definitions. */
export function guideView(seen: readonly string[], defs: GameDefs): GuideView {
  const met = new Set(seen)
  const entries = everything(defs).filter((arrival) => met.has(arrivalKey(arrival)))
  const groups: GuideView['groups'] = []
  for (const group of GUIDE_GROUPS) {
    const list: GuideEntry[] = entries
      .filter((arrival) => arrival.kind === group.kind)
      .map((arrival) => ({ key: arrivalKey(arrival), icon: iconOf(arrival), ...titleAndTag(arrival, defs) }))
    if (list.length > 0) groups.push({ title: group.title, entries: list })
  }
  return { groups }
}

// ---------------------------------------------------------------------------------------------------
// The playing HUD
// ---------------------------------------------------------------------------------------------------

/**
 * The goals and every cracked-star mark show once the 'stars' card has been seen, and never on an
 * attempt that started with a tutorial. Exported for the shell, whose ghost on the field wears the same mark.
 */
export function starsKnown(ui: Pick<UiState, 'seen' | 'tutorial'>): boolean {
  return !ui.tutorial && ui.seen.includes(STARS_KEY)
}

function trayPlants(world: World, ui: UiState, dare: boolean): TrayPlant[] {
  return world.level.plants.map((id, i) => {
    const def = world.defs.plants[id]
    const cost = def.tiers[0]?.cost ?? 0
    return {
      plant: id,
      name: def.name,
      role: def.role,
      blurb: def.blurb,
      cost,
      affordable: cost <= world.dew,
      armed: ui.armed?.kind === 'plant' && ui.armed.plant === id,
      hotkey: PLANT_HOTKEYS[i] ?? '',
      fresh: ui.fresh.includes(arrivalKey({ kind: 'plant', id })),
      breaksDare: dare && wouldBreakDare(world, { type: 'place', plant: id, x: -1, y: -1 }),
    }
  })
}

function trayBonuses(world: World, ui: UiState, dare: boolean): TrayBonus[] {
  const cooldownTicks = secondsToTicks(world.defs.rules.bonusCooldownSeconds)
  return world.level.bonuses.map((offered, i) => {
    const def = world.defs.bonuses[offered.id]
    const charges = world.charges[offered.id] ?? 0
    return {
      bonus: offered.id,
      name: def.name,
      blurb: def.blurb,
      charges,
      max: offered.charges,
      armed: ui.armed?.kind === 'bonus' && ui.armed.bonus === offered.id,
      cooldown: cooldownTicks > 0 ? Math.max(0, Math.min(1, world.bonusCooldown / cooldownTicks)) : 0,
      usable: world.phase === 'wave' && charges > 0 && world.bonusCooldown <= 0,
      hotkey: BONUS_HOTKEYS[i] ?? '',
      fresh: ui.fresh.includes(arrivalKey({ kind: 'bonus', id: offered.id })),
      aim: aimOf(world.defs, offered.id),
      breaksDare: dare && wouldBreakDare(world, { type: 'bonus', bonus: offered.id, x: -1, y: -1 }),
    }
  })
}

function waveChips(world: World, ui: UiState): WaveChip[] | null {
  const wave = nextWavePreview(world)
  if (!wave) return null
  return wave.groups.map((group) => {
    const def = world.defs.insects[group.insect]
    return {
      insect: group.insect,
      name: def.name,
      size: def.size,
      count: group.count,
      entrance: group.entrance + 1,
      traits: traitsOf(world.defs, group.insect),
      fresh: ui.fresh.includes(arrivalKey({ kind: 'insect', id: group.insect })),
    }
  })
}

/**
 * The bosses alive while a wave is fought, oldest (lowest id) first: the first BOSS_BARS as bars, and how
 * many more there are. None outside a wave: no boss lives in calm, and once the level is over its bars
 * have nothing left to say (a lost world may still list insects, dead ones too).
 */
export function bossBars(world: World): { bosses: BossBar[]; more: number } {
  if (world.phase !== 'wave') return { bosses: [], more: 0 }
  const alive = world.insects
    .filter((insect) => insect.hp > 0 && world.defs.insects[insect.kind].boss)
    .sort((a, b) => a.id - b.id)
  const bosses = alive.slice(0, BOSS_BARS).map((insect): BossBar => ({
    insectId: insect.id,
    kind: insect.kind,
    name: world.defs.insects[insect.kind].name,
    hp: insect.maxHp > 0 ? Math.max(0, Math.min(1, insect.hp / insect.maxHp)) : 0,
    traits: traitsOf(world.defs, insect.kind),
    state: insect.dashing ? CHARGING : '',
  }))
  return { bosses, more: alive.length - bosses.length }
}

function callButton(world: World, dare: boolean): PlayingHud['call'] {
  // a finished level has its own look: not a call that happens to be off, nor "no waves left"
  if (world.phase === 'won' || world.phase === 'lost') {
    return { kind: 'over', enabled: false, bonus: 0, breaksDare: false }
  }
  const check = checkCall(world)
  const breaksDare = dare && wouldBreakDare(world, { type: 'call' })
  if (world.phase === 'wave') {
    return check.ok && check.rush
      ? { kind: 'rush', enabled: true, bonus: check.bonus, breaksDare }
      : { kind: 'fighting', enabled: false, bonus: 0, breaksDare: false }
  }
  return { kind: 'call', enabled: check.ok, bonus: 0, breaksDare }
}

// --- the selection ------------------------------------------------------------------------------------

/** SelectionInfo.stats and the selection's card hold at most this many lines. */
export const MAX_STAT_LINES = 4

type ShotAttack = Extract<PlantAttack, { kind: 'shot' }>
type BurrAttack = Extract<PlantAttack, { kind: 'burr' }>

const line = (label: string, a: number, b: number | undefined, unit = ''): StatLine => ({
  label,
  value: `${a}${unit}`,
  next: b === undefined || b === a ? null : `${b}${unit}`,
})

/** A line worded rather than counted ("3 to 5.5"), with the other attack's words where they differ. */
const words = (label: string, now: string, then: string | null): StatLine => ({
  label,
  value: now,
  next: then === null || then === now ? null : then,
})

/** "3 to 5.5" for a band with a hollow, "up to 2.5" for one that reaches the plant's own cell. */
function rangeWords(a: ShotAttack): string {
  return a.minRange > 0 ? `${a.minRange} to ${a.maxRange}` : `up to ${a.maxRange}`
}

/** "1, up to 4 bugs" with a cap, "1" without one. */
function splashWords(a: ShotAttack): string {
  return a.maxTargets === undefined ? `${a.splash ?? 0}` : `${a.splash ?? 0}, up to ${a.maxTargets} bugs`
}

/** How much more a limping bug takes: "Double", "Triple", "1.5 times"; '' for no multiplier at all. */
function limpWords(a: ShotAttack): string {
  const limp = a.limp ?? 1
  // a multiplier of 1 is no multiplier (the sim's hit.limp is false for it), so it earns no line
  if (limp <= 1) return ''
  if (limp === 2) return 'Double'
  if (limp === 3) return 'Triple'
  return `${limp} times`
}

/** "1 a cell for 16 cells"; "1 a cell" for a burr that never wears off. */
function burrWords(a: BurrAttack): string {
  return a.cells === undefined ? `${a.perCell} a cell` : `${a.perCell} a cell for ${a.cells} cells`
}

/**
 * The lines of a shot: Damage, Every, Range, then Splash and Limping where either attack has them.
 * Past the four lines the panel holds, the interval goes first: the band, the burst and the limp are
 * what the plant is.
 */
function shotLines(now: ShotAttack, then: ShotAttack | null): StatLine[] {
  const splash = (now.splash ?? 0) > 0 || (then?.splash ?? 0) > 0
  const limp = limpWords(now) !== '' || (then !== null && limpWords(then) !== '')
  const lines = [
    line('Damage', now.damage, then?.damage),
    line('Every', now.interval, then?.interval, 's'),
    words('Range', rangeWords(now), then && rangeWords(then)),
    ...(splash ? [words('Splash', splashWords(now), then && splashWords(then))] : []),
    ...(limp ? [words('Limping', limpWords(now) || 'None', then && (limpWords(then) || 'None'))] : []),
  ]
  return lines.length > MAX_STAT_LINES ? lines.filter((l) => l.label !== 'Every') : lines
}

/**
 * The lines of a burr: Burr, Every, Reach, then Hops and Bugs where either attack has them (no hop and
 * one bug a burr are the plain case, not worth a line). Past four lines the interval goes first.
 */
function burrLines(now: BurrAttack, then: BurrAttack | null): StatLine[] {
  const hops = now.hops > 0 || (then?.hops ?? 0) > 0
  const bugs = now.targets !== 1 || (then !== null && then.targets !== 1)
  const lines = [
    words('Burr', burrWords(now), then && burrWords(then)),
    line('Every', now.interval, then?.interval, 's'),
    line('Reach', now.range, then?.range),
    ...(hops ? [line('Hops', now.hops, then?.hops)] : []),
    ...(bugs ? [line('Bugs', now.targets, then?.targets)] : []),
  ]
  return lines.length > MAX_STAT_LINES ? lines.filter((l) => l.label !== 'Every') : lines
}

/**
 * "Damage 14", "Reach 4", "Range 3 to 5.5"...: a plant's numbers at one attack, with the other
 * attack's where it differs. At most MAX_STAT_LINES lines.
 */
export function statLines(now: PlantAttack, next: PlantAttack | null): StatLine[] {
  switch (now.kind) {
    case 'none':
      return []
    case 'line': {
      const then = next?.kind === 'line' ? next : null
      return [
        line('Damage', now.damage, then?.damage),
        line('Reach', now.range, then?.range),
        line('Every', now.interval, then?.interval, 's'),
        line('Pierces', now.maxTargets, then?.maxTargets),
      ]
    }
    case 'ring': {
      const then = next?.kind === 'ring' ? next : null
      return [
        line('Damage', now.damage, then?.damage),
        line('Every', now.interval, then?.interval, 's'),
        line('Bugs', now.targets, then?.targets),
      ]
    }
    case 'slow': {
      const then = next?.kind === 'slow' ? next : null
      const pace = (factor: number): number => Math.round(factor * 100)
      return [
        line('Pace', pace(now.factor), then ? pace(then.factor) : undefined, '%'),
        line('Radius', now.radius, then?.radius),
      ]
    }
    case 'shot':
      return shotLines(now, next?.kind === 'shot' ? next : null)
    case 'burr':
      return burrLines(now, next?.kind === 'burr' ? next : null)
  }
}

/** A tier is offered once its card has been met (seen in the save, or introduced on this attempt). */
function tierKnown(ui: Pick<UiState, 'seen' | 'fresh'>, tier: number): boolean {
  if (tier !== 2 && tier !== 3) return false
  const key = arrivalKey({ kind: 'feature', id: tier === 2 ? 'tier2' : 'tier3' })
  return ui.seen.includes(key) || ui.fresh.includes(key)
}

/**
 * The tier above the plant's, when it is on offer at all (SelectionInfo.upgrade is not null): the kind
 * has it and its card has been met. The cap of this level does not hide it: a capped offer is shown
 * switched off.
 */
function offeredTier(world: World, plant: Plant, ui: Pick<UiState, 'seen' | 'fresh'>): number | null {
  const next = world.defs.plants[plant.kind].tiers[plant.tier]
  return next && tierKnown(ui, plant.tier + 1) ? plant.tier + 1 : null
}

function upgradeInfo(world: World, plant: Plant, toTier: number, dare: boolean): UpgradeInfo {
  const next = world.defs.plants[plant.kind].tiers[toTier - 1]!
  const check = checkUpgrade(world, plant.x, plant.y)
  const wave = world.phase === 'wave'
  return {
    toTier,
    cost: next.cost,
    enabled: check.ok,
    final: wave,
    breaksDare: dare && check.ok && wouldBreakDare(world, { type: 'upgrade', x: plant.x, y: plant.y }),
    perk: next.note,
    note: upgradeNote(check.reason, Math.max(0, next.cost - world.dew), wave, plant.spentBefore > 0),
  }
}

function sellInfo(world: World, plant: Plant, dare: boolean): SelectionInfo['sell'] {
  const check = checkSell(world, plant.x, plant.y)
  let note = ''
  if (check.reason === 'wave') note = SELL_NOTE_WAVE
  else if (check.undo && check.becomes) {
    note = undoNote(plant.kind, check.becomes, world.defs.plants[check.becomes.kind].name)
  } else if (check.ok && plant.spentNow > 0 && plant.spentBefore === 0) note = SELL_NOTE_FULL
  return {
    enabled: check.ok,
    refund: check.refund,
    undo: check.undo,
    note,
    breaksDare: dare && wouldBreakDare(world, { type: 'sell', x: plant.x, y: plant.y }),
  }
}

function growOptions(world: World, plant: Plant, dare: boolean): SelectionInfo['grow'] {
  const plants = world.defs.plants
  const def = plants[plant.kind]
  if (!def.wall) return []
  const wave = world.phase === 'wave'
  const wallCost = def.tiers[0]?.cost ?? 0
  return world.level.plants
    .filter((id) => !plants[id].wall)
    .map((into) => {
      const check = checkGrow(world, plant.x, plant.y, into)
      const cost =
        check.ok || check.reason === 'dew' ? check.cost : (plants[into].tiers[0]?.cost ?? 0) - wallCost
      return {
        into,
        name: plants[into].name,
        cost,
        enabled: check.ok,
        note: growNote(check.reason, Math.max(0, cost - world.dew)),
        final: wave,
        breaksDare: dare && check.ok && wouldBreakDare(world, { type: 'grow', x: plant.x, y: plant.y, into }),
      }
    })
}

/** Seconds left of a timer in ticks, rounded up to a tenth: a status never reads 0 while it runs. */
function secondsLeft(ticks: number): number {
  return Math.ceil(ticks * TICK_DT * 10) / 10
}

/**
 * What holds the plant back or pushes it on: rooting and wilt (it blocks and does not fight), then haste
 * (its cooldown runs faster). A hasted plant can be wilted again, so all three may show at once.
 */
export function statusOf(plant: Plant): PlantStatus[] {
  const status: PlantStatus[] = []
  if (plant.rooting > 0)
    status.push({ kind: 'rooting', label: 'Rooting', seconds: secondsLeft(plant.rooting) })
  if (plant.wilt > 0) status.push({ kind: 'wilted', label: 'Wilted', seconds: secondsLeft(plant.wilt) })
  if (plant.haste > 0) status.push({ kind: 'hasted', label: 'Hasted', seconds: secondsLeft(plant.haste) })
  return status
}

/**
 * Everything the panel says about `plant`, placed at `anchor`. Exported for the shell, which reads a
 * control's state when the docked sheet reports a press of a switched-off one.
 */
export function selectionOf(
  world: World,
  plant: Plant,
  ui: Pick<UiState, 'seen' | 'fresh' | 'tutorial'>,
  anchor: SelectionInfo['anchor'],
): SelectionInfo {
  const def = world.defs.plants[plant.kind]
  const dare = starsKnown(ui) && world.level.dare !== undefined
  const toTier = offeredTier(world, plant, ui)
  const upgrade = toTier === null ? null : upgradeInfo(world, plant, toTier, dare)
  const now = attackOf(world.defs, plant.kind, plant.tier)
  const next = toTier === null ? null : attackOf(world.defs, plant.kind, toTier)
  const grow = growOptions(world, plant, dare)
  const final = world.phase === 'wave' && (upgrade !== null || grow.length > 0)
  return {
    plantId: plant.id,
    kind: plant.kind,
    name: def.name,
    role: def.role,
    blurb: def.blurb,
    tier: plant.tier,
    tiers: def.tiers.length,
    tierCap: topTier(world, plant.kind),
    stats: now ? statLines(now, next) : [],
    status: statusOf(plant),
    upgrade,
    sell: sellInfo(world, plant, dare),
    grow,
    finalNote: final ? FINAL_NOTE : '',
    anchor: { x: anchor.x, y: anchor.y, cell: anchor.cell },
  }
}

function selectionInfo(world: World, ui: UiState): SelectionInfo | null {
  const plant = ui.selected < 0 ? null : plantById(world, ui.selected)
  if (!plant || !ui.selectionAnchor) return null
  return selectionOf(world, plant, ui, ui.selectionAnchor)
}

/**
 * The cells the next tier of the selected plant would strike (ViewState.upgradePreview), or null: set
 * whenever a plant with an upgrade on offer is selected, so a finger sees them without a hover.
 */
export function upgradePreview(
  world: World,
  selected: number,
  ui: Pick<UiState, 'seen' | 'fresh'>,
): number[] | null {
  const plant = selected < 0 ? null : plantById(world, selected)
  if (!plant) return null
  const toTier = offeredTier(world, plant, ui)
  // a tier the level caps away is never bought here: its cells are not outlined as if it could be
  if (toTier === null || checkUpgrade(world, plant.x, plant.y).reason === 'cap') return null
  return plantCoverage(world, plant.kind, plant.x, plant.y, toTier)
}

// --- the top bar ---------------------------------------------------------------------------------------

/**
 * The two stars still to play for; null until the 'stars' card has been seen, on an attempt that
 * started with a tutorial, or without a Dare.
 */
export function goalsOf(world: World, ui: Pick<UiState, 'seen' | 'tutorial' | 'have'>): Goals | null {
  const dare = world.level.dare
  const status = dareStatus(world)
  if (!starsKnown(ui) || dare === undefined || status === null) return null
  const limits = dare.kind === 'maxPlants' || dare.kind === 'maxDew' || dare.kind === 'maxBonuses'
  return {
    crisp: { bites: world.level.crispBites, holding: world.bites >= world.level.crispBites },
    dare: {
      kind: dare.kind,
      text: dareText(dare, world.defs),
      state: status.state,
      progress: dareProgress(dare, status),
      over: limits && status.state === 'open' && status.value > status.limit,
    },
    have: { ...ui.have },
  }
}

/**
 * The description strip: the item in hand while its ghost is not on the field. A bonus's text is its
 * blurb alone: the HUD says what it must be dropped on in its own pill, from TrayBonus.aim.
 */
function hintOf(world: World, ui: UiState): PlayingHud['hint'] {
  const item = ui.armed
  if (!item || ui.ghostOnField) return null
  if (item.kind === 'plant') {
    const def = world.defs.plants[item.plant]
    return { title: `${def.name}, ${def.role}`, text: def.blurb }
  }
  const def = world.defs.bonuses[item.bonus]
  return { title: def.name, text: def.blurb }
}

/** True while the insect with this id is on the field and alive (a lost world may list dead ones). */
export function insectAlive(world: World, id: number): boolean {
  return id >= 0 && world.insects.some((insect) => insect.id === id && insect.hp > 0)
}

/**
 * ViewState.markedInsect: while a strike bonus is aimed on the field, the insect it would take right now
 * (its ghost's check.insect, -1 when nobody is in reach: the ring is how the player aims, so no other
 * ring may stand in for it); otherwise `boss`, the insect the HUD named through markBoss, while it lives.
 */
export function markedInsect(world: World, ghost: Ghost | null, boss: number): number {
  if (ghost?.kind === 'bonus' && Object.hasOwn(world.defs.bonuses, ghost.bonus)) {
    if (world.defs.bonuses[ghost.bonus].effect.kind === 'strike') return ghost.check.insect
  }
  return insectAlive(world, boss) ? boss : -1
}

/** The 1-based wave to show: the one being fought or about to be called, the last one once won. */
export function waveNumber(world: World): number {
  return Math.min(world.wave + 1, world.level.waves.length)
}

/** Insects alive plus those still to appear in the waves under way. */
export function bugsLeft(world: World): number {
  let left = 0
  for (const count of world.waveRemaining) left += count
  return left
}

export function playingHud(world: World, ui: UiState): PlayingHud {
  const level = world.level
  const goals = goalsOf(world, ui)
  const dare = goals !== null
  const bosses = bossBars(world)
  return {
    levelName: level.name,
    levelLabel: ui.label,
    attempt: ui.attempt,
    dew: world.dew,
    bites: world.bites,
    maxBites: level.appleBites,
    waveNumber: waveNumber(world),
    waveCount: level.waves.length,
    phase: world.phase,
    bugsLeft: bugsLeft(world),
    plants: trayPlants(world, ui, dare),
    bonuses: trayBonuses(world, ui, dare),
    jar: Math.max(0, Math.min(1, world.jar / world.defs.rules.jarFull)),
    call: callButton(world, dare),
    nextWave: waveChips(world, ui),
    selection: selectionInfo(world, ui),
    hint: hintOf(world, ui),
    bosses: bosses.bosses,
    bossesMore: bosses.more,
    goals,
    speed: ui.speed,
    paused: ui.paused,
    muted: ui.muted,
    toast: ui.toast,
    caption: ui.caption,
  }
}

// --- the result sheet ------------------------------------------------------------------------------------

function starResults(world: World, before: StarSet): ResultInfo['stars'] {
  const won = world.phase === 'won'
  const stars = evaluateStars(world)
  const level = world.level
  const status = dareStatus(world)
  const star = (earned: boolean, kept: boolean, text: string, detail: string): StarResult => ({
    earned,
    before: kept,
    text,
    detail,
  })
  return {
    win: star(stars.win, before.win, WIN_TEXT, ''),
    crisp: star(
      stars.crisp,
      before.crisp,
      crispGoalText(level.crispBites),
      won ? crispGoalText(world.bites) : '',
    ),
    dare:
      level.dare === undefined || status === null
        ? star(false, false, '', '')
        : star(
            stars.dare,
            before.dare,
            dareText(level.dare, world.defs),
            won ? dareDetail(level.dare, status) : '',
          ),
  }
}

export function resultInfo(world: World, meta: ResultMeta, label = ''): ResultInfo {
  const won = world.phase === 'won'
  return {
    won,
    levelName: world.level.name,
    label,
    bitesLeft: world.bites,
    maxBites: world.level.appleBites,
    kills: world.stats.kills,
    waveNumber: waveNumber(world),
    waveCount: world.level.waves.length,
    newBest: won && meta.newBest,
    stars: starResults(world, meta.before),
    starsTotal: meta.starsTotal,
    starsMax: meta.starsMax,
    opened: won ? meta.opened : null,
    nextLevelId: won ? meta.nextLevelId : null,
  }
}

/**
 * The screen for a level being played: the result sheet once `result` is given, the paused sheet while
 * paused, otherwise the plain HUD.
 */
export function playScreen(world: World, ui: UiState, result: ResultMeta | null): Screen {
  const hud = playingHud(world, ui)
  if (result) return { screen: 'result', hud, result: resultInfo(world, result, ui.label) }
  return ui.paused ? { screen: 'paused', hud } : { screen: 'playing', hud }
}

// ---------------------------------------------------------------------------------------------------
// The level select
// ---------------------------------------------------------------------------------------------------

/** "1-1", "1-1 or 1-2", "1-1, 1-2 and 1-3". */
function listWords(words: readonly string[], last: string): string {
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} ${last} ${words[words.length - 1]}`
}

/**
 * Why a level of an open area is locked: more than one level before it in its area is unwon, and all
 * but one of them must be won. "Win 1-1 or 1-2 first"; "Win 2 of 1-1, 1-2 and 1-3 first".
 */
function levelLockNote(levels: readonly LevelDef[], save: SaveData, level: LevelDef): string {
  const before: string[] = []
  for (const other of levels) {
    if (other.id === level.id) break
    if (other.area === level.area && !Object.hasOwn(save.levels, other.id)) {
      before.push(levelLabel(levels, other.id))
    }
  }
  const need = before.length - 1
  if (need <= 0) return ''
  if (need === 1) return `Win ${listWords(before, 'or')} first`
  return `Win ${need} of ${listWords(before, 'and')} first`
}

/** What a locked area still lacks, in words: "Earn 3 more stars and win 1 more level in Kitchen Garden". */
function areaLockNote(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  save: SaveData,
  area: AreaDef,
): string {
  const lack = areaLack(save, levels, areas, area.number)
  const previous = areas.find((other) => other.number === area.number - 1)
  const parts: string[] = []
  if (lack.stars > 0) parts.push(`earn ${lack.stars} more ${plural(lack.stars, 'star', 'stars')}`)
  if (lack.wins > 0) {
    const where = previous ? ` in ${previous.name}` : ''
    parts.push(`win ${lack.wins} more ${plural(lack.wins, 'level', 'levels')}${where}`)
  }
  const note = parts.join(' and ')
  return note.charAt(0).toUpperCase() + note.slice(1)
}

function starCount(stars: StarSet): number {
  return (stars.win ? 1 : 0) + (stars.crisp ? 1 : 0) + (stars.dare ? 1 : 0)
}

/** True when a boss walks on the level: some wave sends a kind the definitions call a boss. */
export function hasBoss(level: LevelDef, defs: GameDefs): boolean {
  return level.waves.some((wave) =>
    wave.groups.some((group) => Object.hasOwn(defs.insects, group.insect) && defs.insects[group.insect].boss),
  )
}

/** The level cards of the campaign, in campaign order. */
export function levelCards(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  defs: GameDefs,
  save: SaveData,
): LevelCard[] {
  return levels.map((level, i) => {
    const unlocked = isLevelOpen(save, levels, areas, level.id)
    const areaOpen = isAreaOpen(save, levels, areas, level.area)
    const record = Object.hasOwn(save.levels, level.id) ? save.levels[level.id] : undefined
    return {
      id: level.id,
      number: i + 1,
      label: levelLabel(levels, level.id),
      name: level.name,
      blurb: level.blurb,
      unlocked,
      lockNote: unlocked || !areaOpen ? '' : levelLockNote(levels, save, level),
      stars: starsOf(save, level.id),
      crispText: crispGoalText(level.crispBites),
      dareText: level.dare ? dareText(level.dare, defs) : '',
      bestBites: record?.bestBites ?? null,
      maxBites: level.appleBites,
      arrivals: (level.arrivals ?? []).filter((arrival) => knows(defs, arrival)).map(iconOf),
      boss: hasBoss(level, defs),
    }
  })
}

/** The level select: the areas with their levels, the star total and what to scroll to. */
export function menuView(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  defs: GameDefs,
  save: SaveData,
  cameFrom: string | null,
): MenuView {
  const cards = levelCards(levels, areas, defs, save)
  const focus = menuFocus(save, levels, areas, cameFrom)
  const areaCards: AreaCard[] = areas.map((area) => {
    const inArea = cards.filter((_, i) => levels[i]!.area === area.number)
    const unlocked = isAreaOpen(save, levels, areas, area.number)
    return {
      number: area.number,
      name: area.name,
      blurb: area.blurb,
      unlocked,
      starsToOpen: area.starsToOpen,
      winsToOpen: area.winsToOpen,
      lockNote: unlocked ? '' : areaLockNote(levels, areas, save, area),
      stars: inArea.reduce((sum, card) => sum + starCount(card.stars), 0),
      starsMax: inArea.length * 3,
      levels: inArea,
    }
  })
  return {
    areas: areaCards,
    stars: starTotal(save, levels),
    starsMax: levels.length * 3,
    focus: focus.level,
    focusArea: focus.area,
    muted: save.settings.muted,
  }
}

export function menuScreen(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  defs: GameDefs,
  save: SaveData,
  cameFrom: string | null = null,
): Screen {
  return { screen: 'menu', ...menuView(levels, areas, defs, save, cameFrom) }
}

/** Names of the areas open on `save`, for telling which one a win has just opened. */
export function openAreas(levels: readonly LevelDef[], areas: readonly AreaDef[], save: SaveData): string[] {
  return areas.filter((area) => isAreaOpen(save, levels, areas, area.number)).map((area) => area.name)
}
