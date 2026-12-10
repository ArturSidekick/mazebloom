/**
 * Pure text and number helpers for the HUD. No DOM here, so Vitest can cover them in Node.
 */
import type { InsectId } from '../sim/types.ts'
import type { LevelCard, PlayingHud, ResultInfo, TrayBonus, TrayPlant, WaveChip } from './types.ts'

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

/** Everything one burrow sends in the next wave. */
export interface BurrowGroup {
  /** 1-based burrow number. */
  entrance: number
  items: { insect: InsectId; name: string; size: number; count: number }[]
}

/**
 * The next wave arranged for the Call button: one group per burrow in burrow order, insects in the order
 * they first appear, and repeated groups of one insect from one burrow added up.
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
    if (item) item.count += chip.count
    else group.items.push({ insect: chip.insect, name: chip.name, size: chip.size, count: chip.count })
  }
  return groups.sort((a, b) => a.entrance - b.entrance)
}

/** Joins the parts that decide a list's structure; the list is rebuilt only when this changes. */
export function listKey(parts: readonly (string | number | boolean)[]): string {
  return parts.join('|')
}

export function chipsKey(chips: readonly WaveChip[] | null): string {
  if (!chips) return ''
  // the size too: the same wave on other definitions is drawn with other icons
  return listKey(chips.map((c) => `${c.insect}:${c.count}:${c.entrance}:${c.size}`))
}

export function chipLabel(chip: WaveChip): string {
  return `${chip.count} ${chip.name} from burrow ${chip.entrance}`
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
  if (hud.call.kind === 'rush') return `Rush the next wave for ${hud.call.bonus} dew${brings}`
  return `Call wave ${hud.waveNumber}${brings}`
}

export function plantAria(p: TrayPlant): string {
  const state = p.armed ? ', picked up' : p.affordable ? '' : ', not enough dew'
  return `${p.name}, ${p.role}, ${p.cost} dew${state}`
}

export function bonusAria(b: TrayBonus): string {
  const state = b.armed ? ', picked up' : b.usable ? '' : ', not ready'
  return `${b.name}, ${b.charges} of ${b.max} ${plural(b.max, 'charge', 'charges')}${state}`
}

/** The line under a level's name on its card: its best result, or why there is none. */
export function levelStatus(card: Pick<LevelCard, 'unlocked' | 'bestBites' | 'maxBites' | 'number'>): string {
  if (!card.unlocked) return card.number > 1 ? `Win level ${card.number - 1} first` : 'Locked'
  if (card.bestBites === null) return 'Not won yet'
  return fraction(card.bestBites, card.maxBites)
}

export function levelAria(card: LevelCard): string {
  const head = `Level ${card.number}, ${card.name}. ${card.blurb}`
  if (!card.unlocked) return `${head} Locked. ${levelStatus(card)}.`
  if (card.bestBites === null) return `${head} Not won yet.`
  return `${head} Best: ${card.bestBites} of ${card.maxBites} bites left.`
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
