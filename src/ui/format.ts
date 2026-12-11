/**
 * Pure text and number helpers for the HUD. No DOM here, so Vitest can cover them in Node.
 */
import type { InsectId } from '../sim/types.ts'
import type {
  AreaCard,
  ArrivalCard,
  BossBar,
  Goals,
  IconRef,
  InsectTrait,
  LevelCard,
  MotionSetting,
  PlayingHud,
  ResultInfo,
  Screen,
  SelectionInfo,
  SettingsView,
  StarResult,
  StarSet,
  StatLine,
  TrayBonus,
  TrayPlant,
  UpgradeInfo,
  WaveChip,
} from './types.ts'

/** "3 / 6": the one way the HUD writes "this many out of that many". */
export function fraction(value: number, max: number): string {
  return `${value} / ${max}`
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many
}

export function bugsLeftLabel(count: number): string {
  return `${count} ${plural(count, 'bug', 'bugs')} left`
}

/** The speeds the speed button cycles through. */
export const SPEEDS = [1, 2, 3] as const

/** The speed after `speed` in the cycle; anything unknown goes back to 1. */
export function nextSpeed(speed: number): number {
  const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number])
  return SPEEDS[(i + 1) % SPEEDS.length] ?? 1
}

export function speedLabel(speed: number): string {
  return `${speed}×`
}

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

/** A 0..1 share as a whole percentage, so tiny per-frame changes do not touch the DOM. */
export function percent(share: number): number {
  return Math.round(clamp(share, 0, 1) * 100)
}

/** One entry per charge slot: true = a charge is there. */
export function pips(charges: number, max: number): boolean[] {
  const slots = Math.max(0, Math.floor(Math.max(max, charges)))
  const out: boolean[] = []
  for (let i = 0; i < slots; i++) out.push(i < charges)
  return out
}

/** How long the dew counter takes to roll to a new value. */
export const COUNT_UP_MS = 350

/** The number to show `elapsedMs` into a roll from `from` to `to` (ease-out, whole numbers). */
export function countUp(
  from: number,
  to: number,
  elapsedMs: number,
  durationMs: number = COUNT_UP_MS,
): number {
  if (!(durationMs > 0) || elapsedMs >= durationMs) return to
  const t = clamp(elapsedMs / durationMs, 0, 1)
  const eased = 1 - (1 - t) * (1 - t)
  return Math.round(from + (to - from) * eased)
}

/** The words beside a trait's badge. The HUD owns them, as it owns the labels of its own buttons. */
export const TRAIT_LABELS: Record<InsectTrait, string> = {
  armoured: 'Armoured',
  boss: 'Boss',
  unslowable: 'Never slowed',
  snips: 'Snips plants',
  stench: 'Stinks',
  heals: 'Heals',
  dashes: 'Charges',
}

/**
 * What a bonus must be dropped on, as the description strip says it beside the bonus's name
 * (TrayBonus.aim). A bonus that may land anywhere says nothing: the field is where everything lands.
 */
export const AIM_TEXT: Record<TrayBonus['aim'], string> = {
  field: '',
  plant: 'Drop it on a plant',
  insect: 'Drop it near a bug',
}

/** The aim words of the bonus in hand, or '' when none is in hand or it may land anywhere. */
export function aimText(bonuses: readonly Pick<TrayBonus, 'armed' | 'aim'>[]): string {
  const armed = bonuses.find((b) => b.armed)
  return armed ? AIM_TEXT[armed.aim] : ''
}

/**
 * What the description strip says for PlayingHud.hint: the name, the aim words of the bonus in hand
 * (beside the name), and the blurb. The aim belongs to the HUD (TrayBonus.aim), but the contract's note
 * on the hint can also be read as the shell saying it first in the text; a text that does is cut back to
 * the blurb, so the words stand once and the blurb keeps both its lines.
 */
export function hintStrip(
  hint: { title: string; text: string },
  bonuses: readonly Pick<TrayBonus, 'armed' | 'aim'>[],
): { kind: 'hint'; title: string; aim: string; text: string } {
  const aim = aimText(bonuses)
  return { kind: 'hint', title: hint.title, aim, text: withoutLead(hint.text, aim) }
}

/** `text` without a leading sentence `lead` ("Drop it on a plant. ..."), or as it is. */
function withoutLead(text: string, lead: string): string {
  if (lead === '') return text
  const start = text.trimStart()
  if (start.slice(0, lead.length).toLowerCase() !== lead.toLowerCase()) return text
  const rest = start.slice(lead.length)
  // the whole phrase only: "Drop it on a plants..." is another sentence
  const cut = /^(?:[.:;!,]\s*|\s+|$)/.exec(rest)
  return cut ? rest.slice(cut[0].length) : text
}

/** Where the rush strip lies (stripFit): CSS pixels from the Call button's top edge. */
export interface StripFit {
  top: number
  height: number
}

/** The strip's sizes, the larger first, each with the top it takes when it straddles the edge. */
const STRIP_SIZES: readonly StripFit[] = [
  { top: -6, height: 14 },
  { top: -5, height: 10 },
]

/** Air the strip keeps from the row above and from the title, in CSS pixels. */
const STRIP_AIR = 0.5

/**
 * Where the boss bars lie as a strip on the Call button's top edge, from where the tray's row above the
 * button ends (`above`: from the button's top edge, negative above it; -Infinity when nothing is above)
 * and where its title starts (`title`). The largest size that fits between the two, as near its place
 * on the edge as it can stand. On a phone on its side the column can be so short that the bonus cards
 * end inside the button: the strip then moves down under them. When nothing fits, the small strip keeps
 * clear of the title; the cards then lie over the button itself.
 */
export function stripFit(above: number, title: number): StripFit {
  const low = above + STRIP_AIR
  for (const size of STRIP_SIZES) {
    const high = title - STRIP_AIR - size.height
    if (low <= high) return { top: clamp(size.top, low, high), height: size.height }
  }
  const small = STRIP_SIZES[STRIP_SIZES.length - 1]!
  return { top: Math.min(small.top, title - STRIP_AIR - small.height), height: small.height }
}

/** What a control that wears the cracked star adds to its accessible name. */
export const BREAKS_DARE = 'breaks the Dare'

/** One species from one burrow, as the Call slab draws it. */
export interface BurrowItem {
  insect: InsectId
  name: string
  size: number
  count: number
  /** The species' traits, the most important first; the slab draws the first. */
  traits: InsectTrait[]
  /** The "new" mark. */
  fresh: boolean
}

/** Everything one burrow sends in the next wave. */
export interface BurrowGroup {
  /** 1-based burrow number. */
  entrance: number
  items: BurrowItem[]
}

/**
 * The next wave arranged for the Call button: one group per burrow in burrow order, a species met for the
 * first time first and the others in the order they first appear, and repeated groups of one insect from
 * one burrow added up.
 */
export function groupChips(chips: readonly WaveChip[]): BurrowGroup[] {
  const groups: BurrowGroup[] = []
  for (const chip of chips) {
    let group = groups.find((g) => g.entrance === chip.entrance)
    if (!group) {
      group = { entrance: chip.entrance, items: [] }
      groups.push(group)
    }
    const item = group.items.find((i) => i.insect === chip.insect)
    if (item) {
      item.count += chip.count
      item.fresh ||= chip.fresh
    } else {
      group.items.push({
        insect: chip.insect,
        name: chip.name,
        size: chip.size,
        count: chip.count,
        traits: chip.traits.slice(),
        fresh: chip.fresh,
      })
    }
  }
  // A species met for the first time comes first in its chip: what a chip has no room for is left out
  // from the end and counted in "+N", and the "new" mark is the one cue that must never be.
  for (const group of groups) {
    group.items = [...group.items.filter((i) => i.fresh), ...group.items.filter((i) => !i.fresh)]
  }
  return groups.sort((a, b) => a.entrance - b.entrance)
}

/** The measured widths (CSS pixels) the Call slab's one line of chips is fitted from. */
export interface ChipSizes {
  /** Per burrow: what its chip takes before any species (edges, the burrow's disc). */
  frames: number[]
  /** Per burrow: the width of each species entry, in the order they are drawn. */
  entries: number[][]
  /** The "+N" that ends a chip with species left out. */
  tail: number
  /** The "+N" chip that stands for the burrows left out. */
  more: number
  /** The gap between two chips, and between two parts inside a chip. */
  gap: number
  inner: number
}

export interface ChipFit {
  /** How many species each shown burrow chip draws, for the first `species.length` burrows. */
  species: number[]
  /** Burrows that got no chip: the number on the "+N" chip (0: no such chip). */
  burrowsLeft: number
}

/** The width of burrow `i`'s chip when it draws its first `shown` species. */
function chipWidth(sizes: ChipSizes, i: number, shown: number): number {
  const entries = sizes.entries[i] ?? []
  let width = sizes.frames[i] ?? 0
  for (let k = 0; k < shown; k++) width += (entries[k] ?? 0) + (k > 0 ? sizes.inner : 0)
  return shown < entries.length ? width + sizes.inner + sizes.tail : width
}

function lineWidth(sizes: ChipSizes, species: readonly number[], burrowsLeft: number): number {
  let width = 0
  species.forEach((shown, i) => (width += chipWidth(sizes, i, shown) + (i > 0 ? sizes.gap : 0)))
  if (burrowsLeft > 0) width += sizes.more + (species.length > 0 ? sizes.gap : 0)
  return width
}

/**
 * The smallest a name is drawn, as a share of its own size. A name never breaks inside a word, and a
 * platform's font may run wider than the one a card was drawn for (CI's Linux sans against the Mac's SF):
 * the name is drawn a little smaller instead of cut. Below this share it would stop being readable at a
 * glance, so a far wider face (the HUD spec's probes) ends the name in an ellipsis instead.
 */
export const MIN_NAME_FIT = 0.85

/**
 * The size, as a share of its own, at which a name `natural` pixels wide (at its own size) fits `room`
 * pixels: 1 when it fits already, never under `floor`. A pixel is kept in hand, because glyphs do not
 * shrink exactly with the size and the box is laid out to whole pixels; the share is rounded down to a
 * half percent, so a fit measured twice writes the same value.
 */
export function fitScale(natural: number, room: number, floor = MIN_NAME_FIT): number {
  if (!(natural > 0) || !(room > 0) || natural <= room) return 1
  const scale = Math.floor(((room - 1) / natural) * 200) / 200
  return Math.min(1, Math.max(floor, scale))
}

/**
 * What the Call slab's one line shows in `room` pixels. The slab never grows and a chip never breaks,
 * so what does not fit is left out and counted:
 *  - as many burrows as fit get a chip, each with its first species at least; the others become one
 *    "+N" chip (when not even the first burrow fits beside it, that chip stands alone);
 *  - the room left is dealt out one species at a time, burrow after burrow, and a chip that cannot
 *    draw all of its species ends with "+N".
 * More burrows come before more species: where the bugs come from matters before what else comes.
 */
export function fitChips(sizes: ChipSizes, room: number): ChipFit {
  const burrows = sizes.entries.length
  let species: number[] = []
  for (let shown = burrows; shown >= 0; shown--) {
    species = sizes.entries.slice(0, shown).map((entries) => Math.min(1, entries.length))
    if (lineWidth(sizes, species, burrows - shown) <= room) break
  }
  const burrowsLeft = burrows - species.length
  let grew = true
  while (grew) {
    grew = false
    for (let i = 0; i < species.length; i++) {
      const now = species[i] ?? 0
      if (now >= (sizes.entries[i]?.length ?? 0)) continue
      species[i] = now + 1
      if (lineWidth(sizes, species, burrowsLeft) <= room) grew = true
      else species[i] = now
    }
  }
  return { species, burrowsLeft }
}

/** Joins the parts that decide a list's structure; the list is rebuilt only when this changes. */
export function listKey(parts: readonly (string | number | boolean)[]): string {
  return parts.join('|')
}

export function chipsKey(chips: readonly WaveChip[] | null): string {
  if (!chips) return ''
  // the size too: the same wave on other definitions is drawn with other icons
  return listKey(
    chips.map((c) => `${c.insect}:${c.count}:${c.entrance}:${c.size}:${c.traits.join('+')}:${c.fresh}`),
  )
}

/** "2 Shield Bug (armoured) from burrow 1, new": one group of the wave, for a screen reader. */
export function chipLabel(chip: WaveChip): string {
  const traits = chip.traits.map((t) => TRAIT_LABELS[t].toLowerCase()).join(', ')
  const what = traits ? `${chip.name} (${traits})` : chip.name
  return `${chip.count} ${what} from burrow ${chip.entrance}${chip.fresh ? ', new' : ''}`
}

// ---------------------------------------------------------------------------------------------------
// Boss bars
// ---------------------------------------------------------------------------------------------------

/**
 * A boss's health as a whole percent for its bar: never 0 while it lives (BossBar.hp > 0), so a bar
 * that reads empty is a boss that is gone.
 */
export function bossPercent(hp: number): number {
  const whole = percent(hp)
  return hp > 0 ? Math.max(1, whole) : whole
}

/** "60% health": the words of a boss's bar. */
export function bossHealthText(hp: number): string {
  return `${bossPercent(hp)}% health`
}

/** The traits a boss bar draws beside the name: all but `boss`, which the bar itself already says. */
export function bossBarTraits(traits: readonly InsectTrait[]): InsectTrait[] {
  return traits.filter((t) => t !== 'boss')
}

/** "Rhinoceros Beetle (boss, charges)": a boss by its name and its traits, the name of its bar. */
export function bossName(bar: Pick<BossBar, 'name' | 'traits'>): string {
  const traits = bar.traits.map((t) => TRAIT_LABELS[t].toLowerCase())
  return traits.length > 0 ? `${bar.name} (${traits.join(', ')})` : bar.name
}

/** "60% health, charging": what a boss's bar reads, its state word included. */
export function bossValueText(bar: Pick<BossBar, 'hp' | 'state'>): string {
  return `${bossHealthText(bar.hp)}${bar.state ? `, ${bar.state.toLowerCase()}` : ''}`
}

/** "Rhinoceros Beetle (boss, charges), 60% health, charging": a row of the pause sheet, read out. */
export function bossAria(bar: Pick<BossBar, 'name' | 'hp' | 'traits' | 'state'>): string {
  return `${bossName(bar)}, ${bossValueText(bar)}`
}

/** The head of the pause sheet's list of the bosses alive. */
export const BOSSES_TITLE = 'Bosses on the field'

/** "+2": the bosses alive beyond the bars shown (PlayingHud.bossesMore). */
export function bossesMoreText(more: number): string {
  return more > 0 ? `+${more}` : ''
}

/** "2 more bosses": the same count in words, for a screen reader and the pause sheet. */
export function bossesMoreLabel(more: number): string {
  return `${more} more ${plural(more, 'boss', 'bosses')}`
}

/** Where the boss bars stand on the Call button: in its slab, as a strip along its top edge, or not at all. */
export type BossPlace = 'slab' | 'strip' | null

export function bossPlace(hud: Pick<PlayingHud, 'call' | 'bosses'>): BossPlace {
  if (hud.bosses.length === 0) return null
  if (hud.call.kind === 'fighting') return 'slab'
  if (hud.call.kind === 'rush') return 'strip'
  return null
}

type CallFacts = Pick<PlayingHud, 'call' | 'phase' | 'bugsLeft' | 'waveNumber' | 'nextWave'>

/** What the big button says once the level is over. */
export function overTitle(phase: PlayingHud['phase']): string {
  return phase === 'won' ? 'Level won' : 'Level lost'
}

/** What the big button says. */
export function callTitle(hud: CallFacts): string {
  if (hud.call.kind === 'over') return overTitle(hud.phase)
  if (hud.call.kind === 'fighting') return bugsLeftLabel(hud.bugsLeft)
  if (hud.call.kind === 'rush') return `Rush +${hud.call.bonus}`
  return `Call wave ${hud.waveNumber}`
}

/** The full sentence a screen reader gets for the big button. */
export function callAria(hud: CallFacts): string {
  const brings = hud.nextWave && hud.nextWave.length > 0 ? `: ${hud.nextWave.map(chipLabel).join(', ')}` : ''
  if (hud.call.kind === 'over') return overTitle(hud.phase)
  if (hud.call.kind === 'fighting') return bugsLeftLabel(hud.bugsLeft)
  // the mark's words come before the list of the wave, which can be long
  const dare = hud.call.breaksDare ? `, ${BREAKS_DARE}` : ''
  if (hud.call.kind === 'rush') return `Rush the next wave for ${hud.call.bonus} dew${dare}${brings}`
  return `Call wave ${hud.waveNumber}${dare}${brings}`
}

/** What the marks on a tray slot add to its name: the "new" mark and the cracked star. */
function marksAria(item: { fresh: boolean; breaksDare: boolean }): string {
  return `${item.fresh ? ', new' : ''}${item.breaksDare ? `, ${BREAKS_DARE}` : ''}`
}

export function plantAria(p: TrayPlant): string {
  const state = p.armed ? ', picked up' : p.affordable ? '' : ', not enough dew'
  return `${p.name}, ${p.role}, ${p.cost} dew${state}${marksAria(p)}`
}

export function bonusAria(b: TrayBonus): string {
  const state = b.armed ? ', picked up' : b.usable ? '' : ', not ready'
  return `${b.name}, ${b.charges} of ${b.max} ${plural(b.max, 'charge', 'charges')}${state}${marksAria(b)}`
}

// ---------------------------------------------------------------------------------------------------
// The goals in the top bar
// ---------------------------------------------------------------------------------------------------

/** The three shapes a star is drawn in (render/art, drawStar). */
export type StarLook = 'empty' | 'filled' | 'cracked'

/**
 * The Crisp star in the top bar: gold when the save already holds it, an empty stencil while this run
 * can still earn it, cracked once the apple has lost too many bites.
 */
export function crispLook(goals: Goals): StarLook {
  if (goals.have.crisp) return 'filled'
  return goals.crisp.holding ? 'empty' : 'cracked'
}

/** The Dare star in the top bar: gold when kept or earned, cracked when broken, else an empty stencil. */
export function dareLook(goals: Goals): StarLook {
  if (goals.have.dare || goals.dare.state === 'earned') return 'filled'
  return goals.dare.state === 'broken' ? 'cracked' : 'empty'
}

const LOOK_WORDS: Record<StarLook, string> = { empty: 'open', filled: 'earned', cracked: 'lost' }

/** Both goals in words: "Goals: 17 bites left, open; Win with 9 plants or fewer, 6/9, open." */
export function goalsAria(goals: Goals): string {
  const crisp = `${goals.crisp.bites} ${plural(goals.crisp.bites, 'bite', 'bites')} left, ${LOOK_WORDS[crispLook(goals)]}`
  const count = goals.dare.progress ? `, ${goals.dare.progress}` : ''
  const over = goals.dare.over ? ', over the limit' : ''
  return `Goals: ${crisp}; ${goals.dare.text}${count}${over}, ${LOOK_WORDS[dareLook(goals)]}.`
}

/**
 * The name of the top bar's left block, which is one button: where the player is, the goals, and what
 * a press does. It opens the pause sheet, where the next wave is listed in full, but it does not say
 * "pause": the round button beside it owns that word.
 */
export function whereAria(
  hud: Pick<PlayingHud, 'levelName' | 'levelLabel' | 'waveNumber' | 'waveCount' | 'goals'>,
): string {
  const label = hud.levelLabel ? `${hud.levelLabel} ` : ''
  const goals = hud.goals ? ` ${goalsAria(hud.goals)}` : ''
  return `${label}${hud.levelName}, wave ${hud.waveNumber} of ${hud.waveCount}.${goals} Show the next wave`
}

// ---------------------------------------------------------------------------------------------------
// The selection
// ---------------------------------------------------------------------------------------------------

/** How a tier pip of the selected plant is drawn. */
export type TierPip = 'full' | 'open' | 'capped'

/**
 * The pips under a selected plant's icon, by the field's own count: tier 2 wears one bud, tier 3 two.
 * A tier still to buy is an open ring, and one this level's cap holds back a dashed ring.
 */
export function tierPips(tier: number, tiers: number, cap: number): TierPip[] {
  const out: TierPip[] = []
  for (let t = 2; t <= tiers; t++) out.push(t <= tier ? 'full' : t <= cap ? 'open' : 'capped')
  return out
}

/** "Tier 2 of 3", for the panel's header and the icon's accessible name. */
export function tierText(tier: number, tiers: number): string {
  return `Tier ${tier} of ${tiers}`
}

/**
 * True when the selection shows its tier at all: its kind has tiers, and the plant either has one
 * already or is offered one. Without an offer on a tier 1 plant the rule has not been met yet
 * (SelectionInfo.upgrade), and pips would announce it early.
 */
export function showsTier(s: Pick<SelectionInfo, 'tier' | 'tiers' | 'upgrade'>): boolean {
  return s.tiers > 1 && (s.tier > 1 || s.upgrade !== null)
}

/** The seconds left of a status, counted down in whole seconds so the DOM changes once a second. */
export function statusSeconds(seconds: number): string {
  return `${Math.max(0, Math.ceil(seconds))}s`
}

/** The word on the sell button: an undo takes this calm's spending back and the plant stays. */
export function sellWord(sell: Pick<SelectionInfo['sell'], 'undo'>): string {
  return sell.undo ? 'Undo' : 'Sell'
}

function sentence(parts: readonly string[]): string {
  return parts.filter((p) => p !== '').join('. ')
}

/**
 * The sell button's name. Its note ("Full refund until you call the wave", "Back to tier 1") is not in
 * it: the selection gives the note to the button as its description.
 */
export function sellAria(sell: SelectionInfo['sell']): string {
  return sentence([`${sellWord(sell)} for ${sell.refund} dew`, sell.breaksDare ? `This ${BREAKS_DARE}` : ''])
}

/** `finalNote` is the padlock's sentence (SelectionInfo.finalNote), spoken with every padlocked button. */
export function upgradeAria(upgrade: UpgradeInfo, finalNote: string): string {
  return sentence([
    `Upgrade to tier ${upgrade.toTier} for ${upgrade.cost} dew`,
    upgrade.perk,
    upgrade.note,
    upgrade.final ? finalNote : '',
    upgrade.breaksDare ? `This ${BREAKS_DARE}` : '',
  ])
}

export function growAria(option: SelectionInfo['grow'][number], finalNote: string): string {
  return sentence([
    `Grow into ${option.name} for ${option.cost} dew`,
    option.note,
    option.final ? finalNote : '',
    option.breaksDare ? `This ${BREAKS_DARE}` : '',
  ])
}

// ---------------------------------------------------------------------------------------------------
// Stars
// ---------------------------------------------------------------------------------------------------

/** The three stars of a level, in their fixed order. */
export const STAR_ORDER = ['win', 'crisp', 'dare'] as const
export type StarName = (typeof STAR_ORDER)[number]

/** What the first star asks. The other two are worded by the shell (crispText, dareText). */
export const WIN_TEXT = 'Win'

export function starsEarned(stars: StarSet): number {
  return STAR_ORDER.filter((name) => stars[name]).length
}

/** "4 of 9 stars", for a screen reader; the eye gets a star and fraction(). */
export function starsAria(stars: number, max: number): string {
  return `${stars} of ${max} ${plural(max, 'star', 'stars')}`
}

/** "17 bites left": what the Crisp star asks, where only the number is known (Goals.crisp). */
export function crispGoalText(bites: number): string {
  return `${bites} ${plural(bites, 'bite', 'bites')} left`
}

// ---------------------------------------------------------------------------------------------------
// The level select
// ---------------------------------------------------------------------------------------------------

/** The words of a level card's boss mark (LevelCard.boss), beside its glyph. */
export const BOSS_LEVEL_TEXT = 'A boss walks here'

/** What a level's card is headed with: its label ("1-3"), or its number where it has none. */
export function levelHead(card: Pick<LevelCard, 'label' | 'number'>): string {
  return card.label || String(card.number)
}

/**
 * What a locked level lacks, in the shell's words: its own note ("Win 1-2 first"), or its area's when
 * the whole area is locked (the card's note is then empty). '' for an open level.
 */
export function levelLock(card: Pick<LevelCard, 'unlocked' | 'lockNote'>, areaNote = ''): string {
  if (card.unlocked) return ''
  return card.lockNote || areaNote || 'Locked'
}

/** The line at the foot of a level's card: its best result, or why there is none. */
export function levelStatus(
  card: Pick<LevelCard, 'unlocked' | 'lockNote' | 'bestBites' | 'maxBites'>,
  areaNote = '',
): string {
  if (!card.unlocked) return levelLock(card, areaNote)
  if (card.bestBites === null) return 'Not won yet'
  return fraction(card.bestBites, card.maxBites)
}

/** One star of a level card: what it asks, and whether the save holds it. */
export interface LevelGoal {
  star: StarName
  text: string
  earned: boolean
}

/** The three stars of a level card with their words; a level without a Dare (a test level) has two. */
export function levelGoals(card: Pick<LevelCard, 'stars' | 'crispText' | 'dareText'>): LevelGoal[] {
  const texts: Record<StarName, string> = { win: WIN_TEXT, crisp: card.crispText, dare: card.dareText }
  return STAR_ORDER.filter((star) => texts[star] !== '').map((star) => ({
    star,
    text: texts[star],
    earned: card.stars[star],
  }))
}

/**
 * A level card in words. A locked one names what it lacks; an open one says its best result and each
 * star with its state. `next` is the card the menu points at (MenuView.focus).
 */
export function levelAria(card: LevelCard, areaNote = '', next = false): string {
  const boss = card.boss ? ` ${BOSS_LEVEL_TEXT}.` : ''
  const head = `Level ${levelHead(card)}, ${card.name}. ${card.blurb}${boss}`
  if (!card.unlocked) return `${head} Locked. ${levelLock(card, areaNote)}.`
  const best =
    card.bestBites === null ? 'Not won yet.' : `Best: ${card.bestBites} of ${card.maxBites} bites left.`
  const goals = levelGoals(card)
  const stars = goals.map((g) => `${g.text}, ${g.earned ? 'earned' : 'open'}`).join('; ')
  const count = starsAria(starsEarned(card.stars), goals.length)
  return `${head} ${best} ${count}: ${stars}.${next ? ' Up next.' : ''}`
}

/** "Area 2": the small line over an area's name. */
export function areaKicker(area: Pick<AreaCard, 'number'>): string {
  return `Area ${area.number}`
}

type AreaLock = Pick<AreaCard, 'number' | 'unlocked' | 'lockNote' | 'starsToOpen' | 'winsToOpen'>

/**
 * What a locked area lacks: the shell's words (lockNote, which counts what is still missing), or, should
 * they be empty, what the area asks for at all. '' for an open area.
 */
export function areaLockText(area: AreaLock): string {
  if (area.unlocked) return ''
  if (area.lockNote !== '') return area.lockNote
  const stars = area.starsToOpen > 0 ? `${area.starsToOpen} ${plural(area.starsToOpen, 'star', 'stars')}` : ''
  const wins =
    area.winsToOpen > 0
      ? `${area.winsToOpen} ${plural(area.winsToOpen, 'win', 'wins')} in ${area.number > 1 ? `Area ${area.number - 1}` : 'the area before'}`
      : ''
  const asks = [stars, wins].filter((part) => part !== '').join(' and ')
  return asks === '' ? 'Locked' : `Opens at ${asks}`
}

/** An area's heading in words: its stars, and what a locked one lacks. */
export function areaAria(area: Pick<AreaCard, 'name' | 'stars' | 'starsMax'> & AreaLock): string {
  const head = `${areaKicker(area)}, ${area.name}`
  if (!area.unlocked) return `${head}. Locked. ${areaLockText(area)}.`
  return `${head}. ${starsAria(area.stars, area.starsMax)}.`
}

/** What decides the scroll position of the level select: the card it points at. */
export function menuFocusKey(view: { focus: string | null; focusArea: number | null }): string {
  if (view.focus !== null) return `level:${view.focus}`
  return view.focusArea !== null ? `area:${view.focusArea}` : ''
}

// ---------------------------------------------------------------------------------------------------
// The pause sheet's wave list
// ---------------------------------------------------------------------------------------------------

/** "58 bugs": everything the next call brings, added up. */
export function waveTotalText(chips: readonly WaveChip[]): string {
  const total = chips.reduce((sum, chip) => sum + chip.count, 0)
  return `${total} ${plural(total, 'bug', 'bugs')}`
}

/** What the wave list says when no wave is left to call. */
export const NO_WAVE_TEXT = 'No more waves to come'

// ---------------------------------------------------------------------------------------------------
// Arrival cards and the Field guide
// ---------------------------------------------------------------------------------------------------

/** One name per thing an icon can show: what a list rebuilds by and a drawing is cached under. */
export function refKey(ref: IconRef): string {
  switch (ref.kind) {
    case 'plant':
      return `plant:${ref.plant}`
    case 'insect':
      return `insect:${ref.insect}`
    case 'bonus':
      return `bonus:${ref.bonus}`
    case 'feature':
      return `feature:${ref.feature}`
  }
}

type CardPlace = Pick<Extract<Screen, { screen: 'arrival' }>, 'mode' | 'index' | 'count'>

/**
 * The word on a card's one button. A card the player asked for goes back to where it was opened from;
 * a card owed at a stop leads to the next one, and the last to the game.
 */
export function cardButton(place: CardPlace): string {
  if (place.mode === 'reference') return 'Back'
  return place.index < place.count - 1 ? 'Next' : 'Got it'
}

/** "2 of 3" for a stop that owes several cards; '' for a card on its own. */
export function cardCounter(place: Pick<CardPlace, 'index' | 'count'>): string {
  return place.count > 1 ? `${place.index + 1} of ${place.count}` : ''
}

/** The dialog's name: "New bug: Shield Bug". */
export function cardAria(card: Pick<ArrivalCard, 'kicker' | 'title'>): string {
  return card.kicker ? `${card.kicker}: ${card.title}` : card.title
}

/** A stat line in words: "Damage 10, then 14". */
export function statAria(line: StatLine): string {
  return line.next === null ? `${line.label} ${line.value}` : `${line.label} ${line.value}, then ${line.next}`
}

/** What the Field guide says before anything has been met. */
export const GUIDE_EMPTY_TEXT = 'Nothing met yet. Play a level: what you meet is kept here.'

// ---------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------

/** The slider's steps: whole percent in fives, so a key press is a change that can be heard. */
export const VOLUME_STEP = 5

/** 0..1 as the slider's whole number, 0..100. */
export function volumeValue(volume: number): number {
  return percent(volume)
}

/** The words beside the slider: the level, and that it is silenced while sound is off. */
export function volumeText(view: Pick<SettingsView, 'soundVolume' | 'muted'>): string {
  const level = `${volumeValue(view.soundVolume)}%`
  return view.muted ? `${level}, muted` : level
}

/** The motion choices in the order they are offered. */
export const MOTION_ORDER: readonly MotionSetting[] = ['system', 'reduced', 'full']

/**
 * A motion choice as its word and the small line under it. The system's choice says what the system
 * asks for right now, so "System" is never a guess.
 */
export function motionLabel(motion: MotionSetting, systemReduced: boolean): { word: string; note: string } {
  if (motion === 'system') return { word: 'System', note: systemReduced ? 'reduced' : 'full' }
  return motion === 'reduced' ? { word: 'Reduced', note: 'calm' } : { word: 'Full', note: 'lively' }
}

/** "System: reduced", "Reduced", "Full": a motion choice for a screen reader. */
export function motionAria(motion: MotionSetting, systemReduced: boolean): string {
  const { word, note } = motionLabel(motion, systemReduced)
  return motion === 'system' ? `${word}: ${note}` : word
}

/** The words of "Reset progress": the first press arms it and changes them, the second clears. */
export const RESET_TEXT = 'Reset progress'
export const RESET_ARMED_TEXT = 'Press again to erase everything'
export const RESET_NOTE = 'Erases every star, win and setting.'
export const RESET_ARMED_NOTE = 'This cannot be undone.'

export function resetText(armed: boolean): string {
  return armed ? RESET_ARMED_TEXT : RESET_TEXT
}

export function resetNote(armed: boolean): string {
  return armed ? RESET_ARMED_NOTE : RESET_NOTE
}

// ---------------------------------------------------------------------------------------------------
// The result sheet
// ---------------------------------------------------------------------------------------------------

/**
 * How a star of the result sheet stands: `new` is earned in this run for the first time (it fills, and
 * wears the "new" tag), `again` earned in this run and held before, `kept` held from before though this
 * run missed it (it says "kept"), `open` not held at all (the empty stencil).
 */
export type StarState = 'new' | 'again' | 'kept' | 'open'

export function starState(star: Pick<StarResult, 'earned' | 'before'>): StarState {
  if (star.earned) return star.before ? 'again' : 'new'
  return star.before ? 'kept' : 'open'
}

const STAR_STATE_WORDS: Record<StarState, string> = {
  new: 'earned, new',
  again: 'earned',
  kept: 'kept from before',
  open: 'not earned',
}

export interface StarRow {
  name: StarName
  state: StarState
  text: string
  detail: string
}

/** The stars of a result, in order; a level without a Dare (its text is '') has two. */
export function starRows(stars: ResultInfo['stars']): StarRow[] {
  return STAR_ORDER.filter((name) => name !== 'dare' || stars.dare.text !== '').map((name) => ({
    name,
    state: starState(stars[name]),
    text: stars[name].text || WIN_TEXT,
    detail: stars[name].detail,
  }))
}

/** "17 bites left: not earned. 14 bites left": one star of the result for a screen reader. */
export function starRowAria(row: StarRow): string {
  return sentence([`${row.text}: ${STAR_STATE_WORDS[row.state]}`, row.detail])
}

/** The stars fill one after another, this far apart; the shell times its `star` sound by it. */
export const STAR_STAGGER_MS = 260
/** How long one star takes to fill. */
export const STAR_FILL_MS = 420

/** When star `i` of the newly earned ones starts to fill, counted from the sheet's first frame. */
export function starDelay(i: number): number {
  return 200 + i * STAR_STAGGER_MS
}

/** "1-2 Twin Burrows": the line under the result's title. */
export function resultWhere(r: Pick<ResultInfo, 'label' | 'levelName'>): string {
  return r.label ? `${r.label} ${r.levelName}` : r.levelName
}

/** "New garden open: Greenhouse". */
export function openedText(area: string): string {
  return `New garden open: ${area}`
}

export function resultTitle(won: boolean): string {
  return won ? 'The apple is safe' : 'The apple is gone'
}

export function resultWaveLine(r: Pick<ResultInfo, 'won' | 'waveNumber' | 'waveCount'>): string {
  return r.won
    ? `All ${r.waveCount} ${plural(r.waveCount, 'wave', 'waves')} cleared`
    : `Lost on wave ${r.waveNumber} of ${r.waveCount}`
}

export function resultKillsLine(kills: number): string {
  return `${kills} ${plural(kills, 'bug', 'bugs')} stopped`
}
