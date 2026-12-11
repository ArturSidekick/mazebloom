/**
 * The SMART bonus policy: the strongest bonus player the gates know. It is what a build that should
 * LOSE is judged against, so it errs on the side of being too good.
 *
 * The sim is deterministic, so the policy can know what a player learns by replaying a level: which
 * insects will reach the apple if nothing more is dropped. It plays the fight ahead on a copy of the
 * world (a "forecast"), holds every charge until one of those insects is a few seconds from its bite,
 * then tries a handful of drops on copies and keeps the one that saves the most bites. A charge is not
 * spent on a single bite unless the apple is about to be lost, the jar would overflow, or no later wave
 * is left to keep it for.
 *
 * A bot that buys or rushes during a fight (play.ts, Tactics) hands the policy its Pilot, and the
 * forecast replays those purchases and calls too. Without that the forecast is of a fight that will not
 * happen.
 */
import { secondsToTicks } from '../sim/constants.ts'
import { tracePath } from '../sim/grid.ts'
import { abilityOf, checkBonus, cloneWorld, coverageOf, step, walkerWay } from '../sim/index.ts'
import type { BonusId, Command, Insect, World } from '../sim/types.ts'

/** The policy looks at the field this often (ticks). */
export const SMART_EVERY = 6

/** A leaker is looked at twice: this long before its bite, and once more at the last moment. */
const EARLY_TICKS = secondsToTicks(5)
const LATE_TICKS = secondsToTicks(2.5)

/** Bites a drop has to save to be worth a charge that could still be kept for later. */
const MIN_SAVE = 2

/** No fight comes near this many ticks. */
const MAX_ROLLOUT = 60_000

const NO_COMMANDS: Command[] = []

/**
 * Whatever else changes the world during a fight, apart from the bonuses: the bot's own purchases and
 * calls. `fight` returns the commands for the coming tick of the world it is handed and may only look
 * at that world; `clone` returns an independent copy in the same state.
 */
export interface Pilot {
  clone(): Pilot
  fight(world: World): Command[]
}

interface Forecast {
  /** Tick of its bite, for every insect that reaches the apple if nothing more is dropped. */
  biteTick: Map<number, number>
  bitesTaken: number
  kills: number
  lost: boolean
}

/**
 * Plays the fight to its end on a copy. The coming tick gets `own` (what the pilot already decided for
 * it) and `first` (the drop to try, if any); after that the pilot's clone plays on, and nothing more is
 * dropped.
 */
function forecast(
  world: World,
  pilot: Pilot | null,
  own: Command[],
  first: Command | null,
  counter: { stepped: number },
): Forecast {
  const copy = cloneWorld(world)
  copy.events.length = 0
  const ahead = pilot ? pilot.clone() : null
  const biteTick = new Map<number, number>()
  let lost = false
  let commands = first ? [...own, first] : own
  for (let t = 0; t < MAX_ROLLOUT && copy.phase === 'wave'; t++) {
    step(copy, commands)
    counter.stepped += 1
    for (const event of copy.events) {
      if (event.type === 'bite') biteTick.set(event.insect, copy.tick)
      else if (event.type === 'lost') lost = true
    }
    copy.events.length = 0
    if (copy.phase !== 'wave') break
    commands = ahead ? ahead.fight(copy) : NO_COMMANDS
  }
  return {
    biteTick,
    bitesTaken: world.bites - copy.bites,
    kills: copy.stats.kills - world.stats.kills,
    lost,
  }
}

/** True when `a` is the better end of the fight. */
function better(a: Forecast, b: Forecast): boolean {
  if (a.lost !== b.lost) return !a.lost
  if (a.bitesTaken !== b.bitesTaken) return a.bitesTaken < b.bitesTaken
  return a.kills > b.kills
}

/** Every charge is at its cap and the jar fills on the next clear: a charge held now is a charge lost. */
function jarWouldOverflow(world: World): boolean {
  if (world.jar + world.defs.rules.jarPerWave < world.defs.rules.jarFull) return false
  for (const offered of world.level.bonuses) {
    if ((world.charges[offered.id] ?? 0) < offered.charges) return false
  }
  return true
}

/**
 * The cells worth trying for `bonus` against `lead`, the leaker nearest its bite: on its way to the apple,
 * and where the leakers on the field stand thickest right now (levels.md, "Drop policies"). The forecast
 * judges every one of them, so they need no value, only a sensible place:
 *  - cloud: one and two cells ahead on its way, and the cell whose cloud holds the most leaker hp;
 *  - burn: its next cell, and two and four cells ahead;
 *  - mud: one and three cells ahead, and the cell whose square holds the most leakers that can be
 *    slowed; none when the lead cannot be slowed;
 *  - haste: the plants the sim would take it on whose coverage holds the lead's cell or one of the next
 *    four of its way, at most four, nearest the lead first, then the lower plant id;
 *  - strike: the lead's own cell, and the cell of the leaker with the most hp when that is another.
 * "Ahead" counts as the cloud and the burn always have: ahead[0] is the cell the lead walks to.
 */
export function dropCandidates(world: World, bonus: BonusId, lead: Insect, leaking: Insect[]): number[] {
  const { cols, rows } = world
  const effect = world.defs.bonuses[bonus].effect
  const ahead = tracePath(world.flow, cols, rows, lead.to, lead.heading)
  const cells: number[] = []
  const add = (cell: number | undefined) => {
    if (cell !== undefined && !cells.includes(cell)) cells.push(cell)
  }
  switch (effect.kind) {
    case 'cloud': {
      add(ahead[Math.min(1, ahead.length - 1)])
      add(ahead[Math.min(2, ahead.length - 1)])
      // The cell whose cloud holds the most leaker hit points right now, anywhere on the field.
      const cap = effect.dps * effect.duration
      const r2 = effect.radius * effect.radius
      let best = -1
      let bestValue = 0
      for (let c = 0; c < cols * rows; c++) {
        const cx = (c % cols) + 0.5
        const cy = Math.floor(c / cols) + 0.5
        let value = 0
        for (const insect of leaking) {
          const dx = insect.x - cx
          const dy = insect.y - cy
          if (dx * dx + dy * dy <= r2) value += Math.min(insect.hp, cap)
        }
        if (value > bestValue) {
          bestValue = value
          best = c
        }
      }
      if (best >= 0) add(best)
      break
    }
    case 'burn':
      add(ahead[0])
      add(ahead[Math.min(2, ahead.length - 1)])
      add(ahead[Math.min(4, ahead.length - 1)])
      break
    case 'mud':
      if (!slowable(world, lead)) break
      add(ahead[Math.min(1, ahead.length - 1)])
      add(ahead[Math.min(3, ahead.length - 1)])
      add(thickestMud(world, bonus, leaking))
      break
    case 'haste':
      for (const cell of hasteCells(world, bonus, lead)) add(cell)
      break
    case 'strike': {
      add(lead.cell)
      let most: Insect | null = null
      for (const insect of leaking) if (most === null || insect.hp > most.hp) most = insect
      if (most !== null && most !== lead) add(most.cell)
      break
    }
  }
  return cells
}

/** Mud slows it: not an unslowable insect (and from slice 5, not a flyer). */
function slowable(world: World, insect: Insect): boolean {
  return abilityOf(world.defs.insects[insect.kind], 'unslowable') === null
}

/** The drop cell whose mud square holds the most leakers that can be slowed (the first wins a tie). */
function thickestMud(world: World, bonus: BonusId, leaking: Insect[]): number | undefined {
  const { cols, rows } = world
  let best: number | undefined
  let most = 0
  for (let c = 0; c < cols * rows; c++) {
    const x = c % cols
    const check = checkBonus(world, bonus, x, (c - x) / cols)
    if (!check.ok) continue
    let count = 0
    for (const insect of leaking) if (slowable(world, insect) && check.cells.includes(insect.cell)) count += 1
    if (count > most) {
      most = count
      best = c
    }
  }
  return best
}

/** At most four plant cells to pour a haste on, whose plants reach the lead now or on its next four cells. */
function hasteCells(world: World, bonus: BonusId, lead: Insect): number[] {
  const way = walkerWay(world, lead).slice(0, 5)
  const near: { cell: number; id: number; d2: number }[] = []
  for (const plant of world.plants) {
    if (!checkBonus(world, bonus, plant.x, plant.y).ok) continue
    const cover = coverageOf(world, plant)
    if (!way.some((cell) => cover.includes(cell))) continue
    const dx = plant.x + 0.5 - lead.x
    const dy = plant.y + 0.5 - lead.y
    near.push({ cell: plant.cell, id: plant.id, d2: dx * dx + dy * dy })
  }
  near.sort((a, b) => a.d2 - b.d2 || a.id - b.id)
  return near.slice(0, 4).map((p) => p.cell)
}

export interface SmartOptions {
  /** Counts every step() the forecasts make on copies (gate T counts the work a game costs). */
  counter?: { stepped: number }
  /** Whether a drop of this kind is still allowed (PlayOptions.maxDrops); absent = every kind. */
  may?: (bonus: BonusId) => boolean
}

/**
 * A fresh policy for one game. Call it during a fight (every SMART_EVERY ticks is plenty); it returns the
 * drop to make now, or null. It keeps its forecast between calls, so one policy must see one game only.
 * A bot that changes the world during a fight passes its `pilot` (already past the coming tick) and
 * `own`, the commands the pilot decided for the coming tick; nothing else may change the world.
 */
export function createSmartBonus(
  options: SmartOptions = {},
): (world: World, pilot?: Pilot, own?: Command[]) => Command | null {
  const counter = options.counter ?? { stepped: 0 }
  const may = options.may ?? (() => true)
  let known: Forecast | null = null
  let knownWave = -1
  /** Per leaker: how many of its two looks it has had. */
  const looked = new Map<number, number>()

  return (world, pilot, own = NO_COMMANDS) => {
    // A rush or a purchase on this tick is in every forecast below, so the last one stays true.
    if (world.phase !== 'wave' || world.bonusCooldown > 0) return null
    let ready = false
    for (const offered of world.level.bonuses) {
      if ((world.charges[offered.id] ?? 0) > 0 && may(offered.id)) ready = true
    }
    if (!ready) return null
    if (known === null || knownWave !== world.wave) {
      known = forecast(world, pilot ?? null, own, null, counter)
      knownWave = world.wave
    }
    if (known.biteTick.size === 0) return null

    // The leaker nearest its bite whose next look is due.
    let lead: Insect | null = null
    let leadBite = 0
    const leaking: Insect[] = []
    for (const insect of world.insects) {
      const bite = known.biteTick.get(insect.id)
      if (bite === undefined) continue
      leaking.push(insect)
      const looks = looked.get(insect.id) ?? 0
      const left = bite - world.tick
      const due = looks === 0 ? left <= EARLY_TICKS : looks === 1 ? left <= LATE_TICKS : false
      if (due && (lead === null || bite < leadBite)) {
        lead = insect
        leadBite = bite
      }
    }
    if (lead === null) return null
    looked.set(lead.id, (looked.get(lead.id) ?? 0) + 1)

    let best: Command | null = null
    let bestEnd = known
    for (const offered of world.level.bonuses) {
      if ((world.charges[offered.id] ?? 0) <= 0 || !may(offered.id)) continue
      for (const cell of dropCandidates(world, offered.id, lead, leaking)) {
        const x = cell % world.cols
        const y = (cell - x) / world.cols
        if (!checkBonus(world, offered.id, x, y).ok) continue
        const drop: Command = { type: 'bonus', bonus: offered.id, x, y }
        const end = forecast(world, pilot ?? null, own, drop, counter)
        if (better(end, bestEnd)) {
          best = drop
          bestEnd = end
        }
      }
    }
    if (best === null) return null

    const lastWave = world.wave >= world.level.waves.length - 1
    const urgent = known.lost || lastWave || jarWouldOverflow(world)
    const saved = known.bitesTaken - bestEnd.bitesTaken
    if (!urgent && saved < MIN_SAVE) return null
    // A drop that only adds kills is taken when the apple is otherwise lost: the next one may save it.
    if (saved <= 0 && !(known.lost && bestEnd.kills > known.kills)) return null
    known = null
    return best
  }
}
