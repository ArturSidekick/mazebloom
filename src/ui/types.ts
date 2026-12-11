/**
 * The contract between the game shell (src/game) and the DOM interface (src/ui).
 *
 * The shell describes what should be on screen as one plain `Screen` value every frame; the HUD renders
 * it (diffing, so calling render() every frame is cheap) and reports what the player does through
 * `HudHandlers`. The HUD holds no game state and never touches the simulation.
 *
 * Every text the HUD shows arrives here already worded (the shell formats; the HUD lays out), with two
 * exceptions the HUD owns: the fixed labels of its own buttons, and the icons, which it draws from ids.
 *
 * NEW and CHANGED in a comment say what the full game added to the MVP or moved in it.
 *
 * THE LAYOUT BUDGET (NEW; part of this contract, because every addition below needs a place on a
 * 360 x 640 phone and the field may not pay for it). The proof is the browser suite: at 360 x 640 the
 * field keeps at least 340 x 300 CSS pixels in every HUD state, with the fullest tray the HUD lays out
 * (eight plants, five bonuses), in the platform's font and in both probe fonts; every campaign level,
 * with its own tray, keeps cells of at least 24 CSS pixels; and no control is under 44 CSS pixels.
 * "Narrow" below means a viewport under 430 CSS pixels wide.
 * - THE HEIGHT OF A BAR NEVER DEPENDS ON WHAT IT SHOWS OR ON THE FONT. fieldRect() does not change
 *   during an attempt: nothing that appears, wraps or grows may resize the field.
 * - Top bar, one row as today: level name and wave, bites, dew, three buttons. The goals are two star
 *   glyphs with a short counter ("6/9") beside the wave; the Dare's sentence is shown on the pause
 *   sheet and the level card, never in the bar. The wave counter is a tap target (togglePause): the
 *   pause sheet is where the next wave is listed in full.
 * - Tray: as today, with the crowded layout for more than four plants or two bonuses. The HUD lays out
 *   up to eight plants and five bonuses; a campaign level offers at most six and three
 *   (validateCampaign). A tray card holds its icon, its name and its price and NO info mark: a card is
 *   pressed to arm, so it cannot hold a second tap target.
 * - The description strip: while a tray item is in hand and its ghost is not on the field
 *   (PlayingHud.hint), one line with the item's name, role and blurb lies over the bottom edge of the
 *   field, directly above the tray. It is an overlay: it takes no pointer events, it does not move the
 *   field, and it is gone the moment the ghost is on the field, so it never covers a cell being aimed
 *   at. A tutorial caption takes its place when both are due. The docked selection sheet uses the
 *   same place for the padlock's words (below); a tray item in hand ends the selection, so the two
 *   never meet.
 * - The Call button's slab has a fixed height: its title and ONE line of wave chips. ONE CHIP PER
 *   BURROW (its number, then an icon and a count for each species it sends; the HUD adds up the groups
 *   of one species from one burrow). A chip never breaks onto a second line and the slab never grows:
 *   the HUD measures, shows the species entries that fit and ends the chip with "+N" for the species
 *   left out; when the chips of all burrows do not fit, it shows the whole chips that do and one "+N"
 *   chip for the burrows left out. Chips are drawings on a button and NEVER tap targets: a button
 *   cannot hold buttons, and a tap there calls the wave. Everything the slab leaves out is on the pause
 *   sheet (see Screen 'paused'): every group, one row each, with its labelled traits.
 * - Boss bars take no room of their own: they sit in the Call button's slab while it reads 'fighting'
 *   (it does nothing then) and shrink to a strip along its top edge while a rush is on offer. Two bars
 *   at most; more bosses show as "+N" (PlayingHud.bossesMore). In the slab a bar is the boss's icon,
 *   its name and the bar; on a narrow viewport the traits and the state word are left out. As a strip
 *   it is the bar alone with the icon at its head. Boss bars are not tap targets either (the pause
 *   sheet lists the bosses alive, with traits and state).
 * - The selection is a floating panel beside the plant on wide screens, with everything SelectionInfo
 *   holds. On narrow viewports it is a sheet docked in place of the tray's plant rows (bonuses and Call
 *   stay): THE SAME BOX, never taller, so it never covers the plant, its coverage or a field row. It
 *   holds at most seven controls of at least 44 CSS pixels and no sentence, left to right:
 *     1. the plant's icon wearing its tier pips; a tap opens its card (HudHandlers.inspectSelection);
 *     2. its statuses, stacked: a glyph and the seconds left for each, at most three;
 *     3. EITHER Upgrade (the pips of the tier on offer and its cost) and Sell or Undo (the word, its
 *        glyph and the refund), OR, for a wall, up to five grow options (icon and price) and Sell.
 *   A purchase is ONE tap, in calm and during a wave. During a wave an Upgrade or a grow option wears
 *   a small padlock (UpgradeInfo.final, the grow option's `final`): it cannot be undone, and the hint
 *   says "Final until the wave ends" (SelectionInfo.finalNote). THE HINT IS ON SCREEN WHENEVER A
 *   PADLOCK IS, on every layout: the floating panel prints it under its controls; the docked sheet,
 *   which holds no sentence, shows it in the description strip's place above itself (the padlock,
 *   then the words: one line of fixed height that never wraps) for as long as the sheet shows a
 *   padlock. That strip never lies over the selected plant: when the plant's cell reaches into its
 *   place (SelectionInfo.anchor), it lies along the top edge of the field instead. Like the strip of
 *   a tray item it takes no pointer events and does not move the field, and a tutorial caption takes
 *   its place when both are due.
 *   What the row has no room for is on the plant's card (ArrivalCard.stats and lines): name, role,
 *   blurb, the stat lines with the next tier's values, the perk. A control's own `note` is not
 *   printed on the docked sheet: a control that is switched off still reports its press, and the
 *   shell answers with the note as a toast ("Need 20 more dew"). SelectionInfo.anchor places the
 *   floating panel; the docked sheet reads it only to keep the padlock's strip off the plant.
 * - Marks drawn on the field that carry a rule (tier pips, the timer ring, the cracked star) have a
 *   floor of 5 CSS pixels and are drawn beside the body, not scaled down with the cell.
 */
import type { Rect } from '../render/camera.ts'
import type { BonusId, Dare, FeatureId, InsectId, Phase, PlantId } from '../sim/types.ts'

// ---------------------------------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------------------------------

/**
 * NEW. What an insect can do, as a badge: an icon with a text label, never a colour alone. The shell
 * derives them from InsectDef: armour > 0 gives 'armoured'.
 * From slice 2 also `boss`, and one per ability kind.
 */
export type InsectTrait = 'armoured' | 'boss' | 'unslowable' | 'snips' | 'stench' | 'heals' | 'dashes'

/** NEW. The three stars of a level, in their fixed order. */
export interface StarSet {
  win: boolean
  crisp: boolean
  dare: boolean
}

/** NEW. What an icon shows; the HUD draws it with the art library's icon functions. */
export type IconRef =
  | { kind: 'plant'; plant: PlantId }
  | { kind: 'insect'; insect: InsectId }
  | { kind: 'bonus'; bonus: BonusId }
  | { kind: 'feature'; feature: FeatureId }

// ---------------------------------------------------------------------------------------------------
// The tray (up to 6 plants and 3 bonuses)
// ---------------------------------------------------------------------------------------------------

export interface TrayPlant {
  plant: PlantId
  name: string
  role: string
  blurb: string
  /** Dew to plant it (its first tier). */
  cost: number
  affordable: boolean
  armed: boolean
  /** Keyboard shortcut shown on devices with a keyboard, e.g. "1". */
  hotkey: string
  /**
   * NEW. The slot wears a "new" mark. One rule for every `fresh` of this file: true when the thing's
   * arrival key ("plant:lancegrass") was not in save.seen when this attempt started. The shell takes
   * the keys once per attempt, so the mark stays after the card is closed, is gone on a replay, and
   * shows wherever a player who went round the planned level first meets the thing. LevelDef.arrivals
   * plays no part in it. (The test hook can switch cards and marks off for an attempt, or on for a
   * practice level: StartOptions.cards in game/hook.ts.)
   */
  fresh: boolean
  /**
   * NEW. True when planting it right now would break the Dare: a mid-wave plant past the limit, or its
   * price past the dew limit. From sim.wouldBreakDare(world, { type: 'place', plant, x: -1, y: -1 }):
   * for a placement the sim does not look at the cell or at the dew, so a slot needs none and the mark
   * does not flicker with the pointer. The slot wears the cracked-star mark. A mark, never a block.
   * Like every `breaksDare` of this file it is false while PlayingHud.goals is null (the 'stars' card
   * not yet seen): no mark for a goal the player has not been told.
   */
  breaksDare: boolean
}

export interface TrayBonus {
  bonus: BonusId
  name: string
  blurb: string
  charges: number
  max: number
  armed: boolean
  /** Share of the shared cooldown still to run, 0..1 (0 = ready). */
  cooldown: number
  /** True when it can be picked up right now (a wave is under way, a charge is left, cooldown over). */
  usable: boolean
  hotkey: string
  /** NEW. The "new" mark, by the one rule stated at TrayPlant.fresh (its key unseen when the attempt started). */
  fresh: boolean
  /**
   * NEW. What it must be dropped on, for the description strip: anywhere on the field (spray, fire,
   * watering can), a plant (compost tea), or near an insect (bird whistle: it takes the insect nearest
   * the spot, and the field rings that insect while the bonus is aimed).
   */
  aim: 'field' | 'plant' | 'insect'
  /**
   * NEW. True when one more drop of it would break the Dare: the slot wears the cracked-star mark. From
   * sim.wouldBreakDare(world, { type: 'bonus', bonus, x: -1, y: -1 }), which looks at neither the cell
   * nor the phase, the charges or the cooldown: on a "without Bug Spray" level the slot wears the mark
   * from the first calm on.
   */
  breaksDare: boolean
}

/**
 * One group of the upcoming wave: "8 Garden Ants from burrow 1". The Call slab draws the groups as one
 * chip per burrow (see the layout budget); the pause sheet lists them one row each. Neither is a tap
 * target: what a species is can be read in the Field guide.
 */
export interface WaveChip {
  insect: InsectId
  name: string
  /** Its body length in cells in the world it comes from (InsectDef.size); the icon is drawn by it. */
  size: number
  count: number
  /** 1-based burrow number. */
  entrance: number
  /**
   * NEW. The species' traits, the most important first. The slab draws the first as a bare glyph on a
   * narrow viewport; the pause sheet shows all of them with their labels.
   */
  traits: InsectTrait[]
  /** NEW. The "new" mark, by the one rule stated at TrayPlant.fresh (its key unseen when the attempt started). */
  fresh: boolean
}

// ---------------------------------------------------------------------------------------------------
// The selection panel
// ---------------------------------------------------------------------------------------------------

/** NEW. One number of a plant: "Damage 10", and what the next tier would make it: "14". */
export interface StatLine {
  label: string
  value: string
  /** The value after the upgrade on offer, when it differs; null otherwise. */
  next: string | null
}

/** NEW. Something holding the selected plant back or pushing it on, with the seconds left. */
export interface PlantStatus {
  kind: 'rooting' | 'wilted' | 'hasted'
  /** "Rooting". */
  label: string
  seconds: number
}

/** NEW. The upgrade on offer for the selected plant. */
export interface UpgradeInfo {
  /** The tier it would reach: 2 or 3. */
  toTier: number
  cost: number
  enabled: boolean
  /**
   * True during a wave: a tier bought under fire cannot be taken back (nothing is sold or undone while
   * insects are on the field) and it roots the plant. The button then wears a small padlock, and
   * SelectionInfo.finalNote says "Final until the wave ends". ONE tap buys, in calm and during a wave, on every device:
   * there is no confirming press. In calm it is false, because the purchase can be taken back in full
   * until the wave is called: on a plant that stood before this calm the sell button then reads "Undo";
   * on a plant placed in this calm it reads "Sell" and returns everything.
   */
  final: boolean
  /** True when buying it now would break the Dare (the dew limit): the cracked-star mark. */
  breaksDare: boolean
  /** What the tier adds, from PlantTier.note: "Reaches 6 cells". */
  perk: string
  /**
   * Why it is switched off ("Need 20 more dew", "Not on this level"), or a hint when it is on ("Undo
   * until you call the wave" in calm). Empty when none. During a wave the words of a button that is
   * on are not here but in SelectionInfo.finalNote, which every layout shows. This note the floating
   * panel prints; the docked sheet does not (the shell toasts it when the switched-off button is
   * pressed).
   */
  note: string
}

/**
 * CHANGED: tier, tiers, tierCap, stats, status and upgrade are new. The floating panel (wide screens)
 * shows all of it. The docked sheet (narrow viewports) shows one row of controls and no sentence: see
 * the layout budget for what it draws and what moves to the plant's card.
 */
export interface SelectionInfo {
  plantId: number
  kind: PlantId
  name: string
  role: string
  blurb: string
  /** NEW. Its tier (1-based), how many tiers its kind has, and the highest it can reach on this level. */
  tier: number
  tiers: number
  tierCap: number
  /** NEW. Its numbers at the current tier, at most four lines. Empty for a wall. */
  stats: StatLine[]
  /** NEW. Empty when nothing is acting on it. */
  status: PlantStatus[]
  /**
   * NEW. null when the plant has no higher tier at all (a wall, or already at its top), and also while
   * the tier above has not arrived yet in the save ('feature:tier2' / 'feature:tier3' unseen): a level
   * with tier cap 1 shows no upgrade button for a rule the player has not met. Once the tier has
   * arrived, a plant that this level's cap holds back shows the offer switched off ("Not on this level").
   * While an offer is present the shell shows the cells the next tier would ADD for as long as the
   * plant is selected (ViewState.upgradePreview), so a finger sees them without a hover.
   */
  upgrade: UpgradeInfo | null
  sell: {
    enabled: boolean
    /** Dew the press would return: for an undo, exactly this calm's spending on the plant. */
    refund: number
    /**
     * NEW. True when the press would not remove the plant but take back this calm's grow or upgrades
     * (sim.checkSell(...).undo): the button reads "Undo" instead of "Sell" and wears an undo glyph, not
     * only another word. After it the plant is as it was at the last call and the button is "Sell".
     */
    undo: boolean
    /**
     * Why it is disabled, or a hint: "Full refund until you call the wave" (a plant placed this calm),
     * "Back to tier 1" or "Back to Bramblet" (an undo, from SellCheck.becomes). Empty when none.
     */
    note: string
    /**
     * NEW. True when the press would break the Dare ("Never dig up a plant"): the cracked-star mark.
     * Never true for an undo, which counts for no Dare.
     */
    breaksDare: boolean
  }
  /**
   * Attackers this wall can grow into; empty for plants that cannot grow. `note` says why a switched-off
   * option is off ("Need 15 more dew"); empty when it is on.
   * NEW: `breaksDare`, as on the other controls; `final`, true during a wave (the padlock, as
   * UpgradeInfo.final: a grow under fire cannot be undone).
   */
  grow: {
    into: PlantId
    name: string
    cost: number
    enabled: boolean
    note: string
    final: boolean
    breaksDare: boolean
  }[]
  /**
   * NEW. The words of the padlock: "Final until the wave ends" while any control of this selection
   * has `final: true` (a wave is under way and the plant has an upgrade on offer or grow options,
   * switched on or off), else ''. Shown wherever a padlock is shown: under the controls of the
   * floating panel, and in the description strip's place above the docked sheet (see the layout
   * budget), so a phone player reads the hint and not only the mark. It is also part of the
   * accessible name of each padlocked button.
   */
  finalNote: string
  /**
   * Screen position (CSS pixels) of the centre of the plant's cell, and the side of that cell as the
   * camera draws it, so the floating panel can sit near the plant without covering any of its cell.
   * The docked sheet on narrow viewports reads it for one thing: to keep the strip with the padlock's
   * words off the plant (see the layout budget above).
   */
  anchor: { x: number; y: number; cell: number }
}

/** A HUD control the tutorial can point at. CHANGED: upgrade, sell and grow are new. */
export type UiTarget =
  | { kind: 'plant'; plant: PlantId }
  | { kind: 'bonus'; bonus: BonusId }
  | { kind: 'call' }
  | { kind: 'upgrade' }
  | { kind: 'sell' }
  | { kind: 'grow'; into: PlantId }

// ---------------------------------------------------------------------------------------------------
// The playing HUD
// ---------------------------------------------------------------------------------------------------

/**
 * NEW. The health bar of a boss on the field. It lives in the Call button's slab (see the layout
 * budget) and is not a tap target there; the pause sheet lists the bosses alive. With a mouse or the
 * keyboard, pointing at a bar rings the boss on the field: the HUD reports it with
 * HudHandlers.markBoss and the shell sets ViewState.markedInsect. A desktop extra.
 */
export interface BossBar {
  /** Id of the insect; a new id is a new bar (animate it in). */
  insectId: number
  kind: InsectId
  name: string
  /** Health left, 0..1, as a share of this insect's own maximum (Insect.maxHp). */
  hp: number
  /** Shown with their labels on the pause sheet; in the slab only on wide screens, as glyphs. */
  traits: InsectTrait[]
  /** A short state word to show beside the name ("Charging"), or ''. Left out of the slab on a narrow viewport. */
  state: string
}

/**
 * NEW. The two stars still to play for, shown in the top bar as two star glyphs with a short counter.
 * null until the 'stars' card has been seen (so never during a first run, whose tutorial must not be
 * argued with by a goal the player has not been told about).
 */
export interface Goals {
  crisp: {
    /** Bites that must be left: 17 on most levels (LevelDef.crispBites). */
    bites: number
    /** False once the apple has fewer bites than that. */
    holding: boolean
  }
  dare: {
    /** NEW in the revision. The kind of Dare, so the HUD can draw its icon without parsing the text. */
    kind: Dare['kind']
    /** "Win with 9 plants or fewer". Shown in full on the pause sheet and the level card only. */
    text: string
    /**
     * As DareStatus.state. 'broken' is drawn as a cracked star and 'earned' as a filled one: a shape,
     * never a colour alone.
     */
    state: 'open' | 'broken' | 'earned'
    /** The short counter for the top bar, "6/9", or '' for a Dare without one worth showing. */
    progress: string
    /** True when the count is over its limit but can still be undone (calm): draw it as a warning. */
    over: boolean
  }
  /** Stars this level already has in the save: those are drawn filled in from the start. */
  have: StarSet
}

/** CHANGED: levelLabel, hint, goals and the Dare mark on `call` are new. */
export interface PlayingHud {
  levelName: string
  /** NEW. "1-3" for a campaign level: its area, then its place in the area. */
  levelLabel: string
  /**
   * Goes up by one every time a level is started, restarts included. A new attempt is a fresh start for
   * the HUD: counters snap to their values instead of counting or pulsing.
   */
  attempt: number
  dew: number
  bites: number
  maxBites: number
  /** 1-based number of the wave being fought, or of the one about to be called. */
  waveNumber: number
  waveCount: number
  phase: Phase
  /** Insects alive plus those still to appear in the waves under way. */
  bugsLeft: number
  plants: TrayPlant[]
  bonuses: TrayBonus[]
  /** Jar fill, 0..1. */
  jar: number
  /**
   * The big button. 'call': calm, starts the next wave. 'rush': a wave is under way and the next may be
   * called on top of it for `bonus` dew. 'fighting': a wave is under way and nothing can be called.
   * 'over': the level is won or lost (`phase` says which); nothing can be called ever again.
   */
  call: {
    kind: 'call' | 'rush' | 'fighting' | 'over'
    enabled: boolean
    bonus: number
    /**
     * NEW. True when calling now would break the Dare: this calm's plants or spending are over its limit
     * and the call commits them. The button wears the cracked-star mark.
     */
    breaksDare: boolean
  }
  /** What the next call will bring, or null when no wave is left. */
  nextWave: WaveChip[] | null
  selection: SelectionInfo | null
  /**
   * NEW. The description strip (see the layout budget), or null. The shell sets it while a tray item is
   * in hand and no ghost of it is on the field: `title` is the item's name and role ("Lancegrass,
   * Piercer"; a bonus has no role: "Bug Spray"), `text` its blurb.
   * From slice 2 a bonus that must be dropped on a plant or near an insect says so first ("Drop it on
   * a plant.").
   */
  hint: { title: string; text: string } | null
  /** NEW. The first two bosses alive, oldest first; usually none. */
  bosses: BossBar[]
  /** NEW. Bosses alive beyond those two (rushed boss waves): shown as "+N". */
  bossesMore: number
  /**
   * NEW. null until the 'stars' card has been seen (see Goals): until save.seen holds 'feature:stars',
   * on a practice level as on a campaign level. Also null on a level without a Dare (a test level;
   * every campaign level has one), and on a level whose crispBites is above its appleBites the Crisp
   * goal is simply not holding from the start.
   */
  goals: Goals | null
  speed: number
  paused: boolean
  muted: boolean
  /** A short message such as "Not enough dew". A new id means a new toast (restart its animation). */
  toast: { id: number; text: string; tone: 'info' | 'warn' } | null
  /** A tutorial line, at most about eight words, optionally pointing at a control. */
  caption: { id: number; text: string; target: UiTarget | null; canSkip: boolean } | null
}

// ---------------------------------------------------------------------------------------------------
// Arrival cards
// ---------------------------------------------------------------------------------------------------

/**
 * NEW. A "new arrival" card: one thing the player meets for the first time. Which cards a level owes is
 * derived from what it contains less what the save has seen, and they are paced (sim/index.ts,
 * "Arrival cards"): at most two full cards at one stop; a species' card at the stop before its first
 * wave, which is the calm before that wave or, when the wave is rushed, the moment between the press
 * and the call. The same card is also the reference card the Field guide (Screen 'guide') and
 * HudHandlers.inspectSelection open.
 */
export interface ArrivalCard {
  /** Stable key, also what the save remembers: "plant:lancegrass", "insect:shield", "feature:rush". */
  key: string
  icon: IconRef
  /** "New plant", "New bug", "New bonus", "New rule". */
  kicker: string
  /** "Lancegrass". */
  title: string
  /** Its role or one-word nature: "Piercer", "Armoured". '' when none. */
  tag: string
  /** One to three short lines; the first is the def's blurb. */
  lines: string[]
  /** For insects: the badges that will mark it on wave chips. Empty otherwise. */
  traits: InsectTrait[]
  /**
   * Empty on a 'new' card and on a card opened from the Field guide. On the card of the selected plant
   * (HudHandlers.inspectSelection): its numbers at its own tier, at most four lines, each with the next
   * tier's value where an upgrade is on offer (SelectionInfo.stats, word for word). That card's `tag`
   * reads "Tier 2 of 3" and its `lines` are the blurb, the perk of the upgrade on offer and the notes
   * of its buttons: everything the docked sheet has no room for.
   */
  stats: StatLine[]
  /**
   * Empty on an ordinary card. On the "Also new here" card (title "Also new here"; `icon` is the first
   * entry's) the things owed beyond the two full cards of this stop, one line each. A tap on an entry
   * calls HudHandlers.inspect(entry.icon).
   */
  also: { key: string; icon: IconRef; title: string; line: string }[]
}

// ---------------------------------------------------------------------------------------------------
// Level select
// ---------------------------------------------------------------------------------------------------

/** CHANGED: label, lockNote, stars, the two star texts and arrivals are new. */
export interface LevelCard {
  id: string
  /** 1-based position in the campaign. */
  number: number
  /** NEW. "1-3": its area, then its place in the area. */
  label: string
  name: string
  blurb: string
  unlocked: boolean
  /** NEW. Why it is locked ("Win 1-2 first"); '' when unlocked or when its whole area is locked. */
  lockNote: string
  /** NEW. Stars earned so far. */
  stars: StarSet
  /** NEW. "17 bites left" and "Win with 9 plants or fewer": what the second and third star ask. */
  crispText: string
  dareText: string
  /** Most bites ever left at a win, or null when never won. */
  bestBites: number | null
  maxBites: number
  /** NEW. What the level introduces, as small icons on the card. */
  arrivals: IconRef[]
  /** NEW. True when a boss walks on this level. */
  boss: boolean
}

/** NEW. One of the areas on the level select. */
export interface AreaCard {
  /** 1-based. */
  number: number
  name: string
  blurb: string
  unlocked: boolean
  /**
   * What opens it (AreaDef): stars over the whole campaign AND levels won in the area before. Both
   * must hold; both are 0 for the first area.
   */
  starsToOpen: number
  winsToOpen: number
  /**
   * While it is locked, what is still missing, worded by the shell: "Earn 3 more stars", "Win 1 more
   * level in Kitchen Garden", or both joined ("Earn 3 more stars and win 1 more level in Kitchen
   * Garden"). '' when open.
   */
  lockNote: string
  /** Stars earned in this area, and how many it holds (three a level). */
  stars: number
  starsMax: number
  /** Its levels, in order. Listed also while the area is locked (drawn dimmed). */
  levels: LevelCard[]
}

// ---------------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------------

/** NEW. One star on the result sheet. */
export interface StarResult {
  /** Earned in this run. */
  earned: boolean
  /** Already in the save before this run (draw it as kept, without the fanfare). */
  before: boolean
  /** "Win", "17 bites left", "Win with 9 plants or fewer". */
  text: string
  /** How this run did against it: "18 bites left", "11 plants", ''. */
  detail: string
}

/** CHANGED: label, stars, starsTotal, starsMax and opened are new; nextLevelId changed its meaning. */
export interface ResultInfo {
  won: boolean
  levelName: string
  /** NEW. "1-3". */
  label: string
  bitesLeft: number
  maxBites: number
  kills: number
  /** Wave reached, 1-based (for the "lost on wave 4 of 6" line). */
  waveNumber: number
  waveCount: number
  newBest: boolean
  /**
   * NEW. The three stars, in order. On a loss none is earned; `before` still shows what is kept.
   * A practice level has no record: every `before` is false. A level without a Dare (a test level)
   * gives `dare` as { earned: false, before: false, text: '', detail: '' } and the sheet draws two
   * stars.
   */
  stars: { win: StarResult; crisp: StarResult; dare: StarResult }
  /** NEW. Stars over the whole campaign after this run, and how many there are (three a level). */
  starsTotal: number
  starsMax: number
  /**
   * NEW. Name of the area this run opened ("Greenhouse"), or null: the run supplied the last thing
   * missing, a star for the total or the third win in the area before.
   */
  opened: string | null
  /**
   * Level to offer as "Next", or null. CHANGED in meaning: no longer "the level after this one" but
   * nextLevel(save, levels, areas, thisLevelId) of src/game/save.ts, taken after this win is recorded:
   * the first open, unwon level further on, else the first one anywhere, else null (nothing open is
   * left to win; the sheet then offers the level select, which focuses the locked area). Null on a loss.
   */
  nextLevelId: string | null
}

// ---------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------

/** NEW. */
export type MotionSetting = 'system' | 'reduced' | 'full'

/**
 * NEW. The settings sheet. Reset progress is here (owner's ruling): a button with a second confirming
 * press. The first press arms it (`resetArmed`: the button reads "Press again to erase everything");
 * the shell disarms it after 5 seconds, when another control of the sheet is used and when the sheet
 * is closed. The second press clears the save and returns to the menu.
 */
export interface SettingsView {
  /** 0..1. */
  soundVolume: number
  muted: boolean
  motion: MotionSetting
  /** What the system asks for right now, to label the 'system' choice ("System: reduced"). */
  systemReduced: boolean
  /** The speed a level starts at, and the speeds on offer. */
  speed: number
  speeds: number[]
  /** True after the first press of "Reset progress" and until it is disarmed (see above). */
  resetArmed: boolean
}

/**
 * NEW. One line of the Field guide: a thing the player has met (its arrival key is in save.seen).
 * A tap calls HudHandlers.inspect(entry.icon), which opens its card as a reference.
 */
export interface GuideEntry {
  /** The arrival key: "plant:lancegrass". */
  key: string
  icon: IconRef
  /** "Lancegrass". */
  title: string
  /** "Piercer", "Armoured", "Bonus", "Rule". */
  tag: string
}

/**
 * NEW. The Field guide: everything met so far, grouped. Opened from the menu and from the pause sheet.
 * A group with no entry is left out; with nothing met at all the list says so in one line.
 */
export interface GuideView {
  groups: { title: 'Plants' | 'Bugs' | 'Bonuses' | 'Rules'; entries: GuideEntry[] }[]
}

// ---------------------------------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------------------------------

/**
 * NEW. What the level select shows. `focus` and `focusArea` are menuFocus(save, ...) of
 * src/game/save.ts: the level to scroll to and highlight (the one just left while it is unwon, else the
 * next one to play), or, when no open level is left to win and an area is still locked, that area's
 * card, whose lockNote says what is missing. At most one of the two is set; both are null when every
 * level is won.
 */
export interface MenuView {
  areas: AreaCard[]
  stars: number
  starsMax: number
  focus: string | null
  /** 1-based number of the area card to scroll to instead, or null. */
  focusArea: number | null
  muted: boolean
}

/**
 * CHANGED: the menu lists areas instead of levels; 'arrival', 'guide' and 'settings' are new.
 * - menu: the level select (the fields of MenuView, flat, as today). It has a "Field guide" button
 *   (openGuide) and a settings button (openSettings).
 * - arrival: card `index` (0-based) of `count`, over a dimmed backdrop. `over` says which: 'field'
 *   (`hud` is the field behind it, `menu` is null) or 'menu' (`menu` is the level select behind it,
 *   `hud` is null). `mode` 'new': the cards owed at this stop. Over the field the stops are: before the
 *   first calm; at the start of a later calm; between the press of a rush and its call (the game is
 *   paused behind the cards and the call is sent when the last one is closed); and, for the 'stars'
 *   card, after a win and before its result sheet. Over the menu: the 'stars' card, whenever the
 *   level select comes up while it is owed (the save holds a win and has not seen it: a migrated v1
 *   save when the game is opened). `mode` 'reference': one card the
 *   player asked for (index 0 of 1); the game is paused behind it and nothing is marked seen. Closing
 *   a reference card returns to where it was opened from (the Field guide, or the field).
 * - paused: the pause sheet. Besides its buttons (resume, restart, menu, settings, Field guide) it
 *   shows, all from `hud`: the Dare's sentence (goals.dare.text); and THE NEXT WAVE as a list, one row
 *   per WaveChip (icon, name, count, burrow, every trait with its label, the "new" mark). This is
 *   where a phone reads what the Call slab has no room to say. The rows are not tap targets. The wave
 *   counter in the top bar is a second door to the sheet: a tap there calls togglePause().
 * - guide: the Field guide. `over` says what is behind it and where "back" leads; `hud` is the field
 *   behind it when it was opened from the pause sheet, else null.
 * - settings: `over` and `hud` as for the guide.
 * The pause sheet also lists the bosses alive, one row per BossBar (traits with labels, state).
 */
export type Screen =
  | ({ screen: 'menu' } & MenuView)
  | {
      screen: 'arrival'
      over: 'field' | 'menu'
      hud: PlayingHud | null
      menu: MenuView | null
      card: ArrivalCard
      index: number
      count: number
      mode: 'new' | 'reference'
    }
  | { screen: 'playing'; hud: PlayingHud }
  | { screen: 'paused'; hud: PlayingHud }
  | { screen: 'result'; hud: PlayingHud; result: ResultInfo }
  | { screen: 'guide'; guide: GuideView; over: 'menu' | 'paused'; hud: PlayingHud | null }
  | { screen: 'settings'; settings: SettingsView; over: 'menu' | 'paused'; hud: PlayingHud | null }

export interface HudHandlers {
  startLevel(id: string): void
  /**
   * The player pressed a tray item (pointerdown, not click, so a drag can start at once). The shell arms
   * it and follows the same pointer: released over the field it is placed there, released over the
   * tray it simply stays armed. Pressing the armed item again disarms it.
   */
  pressPlant(plant: PlantId, event: PointerEvent): void
  pressBonus(bonus: BonusId, event: PointerEvent): void
  /**
   * The Call button was pressed. When the press is a rush and the wave it would start owes species
   * cards (sim/index.ts, "Arrival cards"), the shell shows them first, with the game paused
   * behind them (Screen 'arrival', over 'field', mode 'new'), and sends the call when the last one is
   * closed.
   */
  call(): void
  /**
   * grow, upgrade and sell are also reported when the control is drawn switched off (`enabled` false)
   * on the docked sheet: the shell then sends no command and shows the control's `note` as a toast.
   */
  grow(plantId: number, into: PlantId): void
  /**
   * NEW. The upgrade button was pressed. One press buys, in calm and during a wave, with a finger, a
   * mouse or the keyboard (UpgradeInfo.final says when it cannot be undone).
   */
  upgrade(plantId: number): void
  /**
   * NEW. The pointer or the keyboard focus is on the upgrade button of this plant (null: it left). A
   * desktop extra: the shell may brighten the preview meanwhile. The added cells themselves are shown
   * whenever a plant with an upgrade on offer is selected, hover or not.
   */
  previewUpgrade(plantId: number | null): void
  /**
   * NEW. The pointer is over the bar of this boss, or the keyboard focus is on it (null: it left). The
   * shell rings that insect on the field (ViewState.markedInsect) for as long. Like previewUpgrade it
   * is a desktop extra and never a tap: a bar is not a tap target, and a touch never reports it. The
   * shell drops the mark by itself when the boss dies or the level ends.
   */
  markBoss(insectId: number | null): void
  /**
   * The sell button was pressed, whichever word it wears. The shell sends the one `sell` command; the
   * sim undoes this calm's spending or sells the plant (SelectionInfo.sell.undo says which it will be).
   */
  sell(plantId: number): void
  deselect(): void
  setSpeed(speed: number): void
  togglePause(): void
  toggleMute(): void
  restart(): void
  toMenu(): void
  nextLevel(): void
  skipTutorial(): void
  /** NEW. The player closed the arrival card on screen (the next one follows, or play goes on). */
  dismissArrival(): void
  /**
   * NEW. The player asked what something is: a tap on an entry of the Field guide or of an "Also new
   * here" card. The shell shows that card as a reference (Screen 'arrival', mode 'reference', over
   * whatever was behind the guide). Tray cards, wave chips, rows of the pause sheet and boss bars are
   * not tap targets for this (see the layout budget).
   */
  inspect(ref: IconRef): void
  /**
   * NEW. The icon of the selection (the first control of the docked sheet, the header of the floating
   * panel) was tapped. The shell shows the card of the selected plant as a reference: its species card
   * with ArrivalCard.stats filled in for this plant's tier. It takes no argument because an IconRef
   * names a kind, not a plant on the field; the shell knows the selection.
   */
  inspectSelection(): void
  /** NEW. The Field guide: open from the menu or the pause sheet, close back to where it came from. */
  openGuide(): void
  closeGuide(): void
  /** NEW. Settings: open from the menu or the pause sheet, close back to where it came from. */
  openSettings(): void
  closeSettings(): void
  setSoundVolume(volume: number): void
  setMotion(motion: MotionSetting): void
  setDefaultSpeed(speed: number): void
  /**
   * NEW. "Reset progress" was pressed. The first press arms it (SettingsView.resetArmed); the second,
   * while it is armed, clears the save (both keys), puts every setting back to its default and returns
   * to the menu of a fresh game.
   */
  resetProgress(): void
}

export interface Hud {
  /** Show `screen`. Cheap to call every frame: only what changed touches the DOM. */
  render(screen: Screen): void
  /** The rectangle (viewport CSS pixels) left free for the field, between the top bar and the tray. */
  fieldRect(): Rect
  /** Viewport position of the dew counter, for collected dew to fly to; null when it is not shown. */
  dewAnchor(): { x: number; y: number } | null
  /** True when the viewport point is over an interactive part of the HUD (bars, tray, panels, overlays). */
  isOverUi(x: number, y: number): boolean
}
