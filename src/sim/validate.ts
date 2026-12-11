/**
 * validateDefs: what a set of definitions must hold for the sim to run on it. Run once by the data tests
 * and by the balance harness. createWorld does not call it: a bot makes thousands of worlds on one set.
 */
import { TICK_RATE } from './constants.ts'
import type { BonusEffect, GameDefs, InsectAbility, PlantAttack } from './types.ts'

/** No duration, interval or timer of the definitions may be longer than this many seconds. */
const LONGEST_SECONDS = 600
/** No reach of a plant may be longer than this many cells: larger than any bed, and a cost trap for bots. */
const LONGEST_REACH = 12
/** The most insects one blow may be asked to hit, or one healer to mend. */
const MOST_TARGETS = 99
/**
 * Every insect moves less than this many cells a second: less than half a cell a tick. A snipper is
 * promised its burrow cell (snipTargets starts there), and it moves on the tick it appears, before step d
 * looks beside its cell, so that first move must leave it short of the half-way point. After that a move
 * of less than a cell changes its cell at most once, so it counts and looks beside every cell it enters.
 * A dasher can charge from its first tick, so a dash is held to the same.
 */
const TOO_FAST = TICK_RATE / 2
/** The orders a strike may pick its insect by. */
const STRIKE_ORDERS: readonly string[] = ['nearest', 'toughest', 'weakest']

function isNumber(n: unknown): n is number {
  return typeof n === 'number' && n > -Infinity && n < Infinity
}

function isWhole(n: unknown, least: number): n is number {
  return isNumber(n) && Number.isInteger(n) && n >= least
}

/**
 * Problems with a set of definitions, as human-readable strings. Empty when it is sound.
 */
export function validateDefs(defs: GameDefs): string[] {
  const problems: string[] = []
  const bad = (text: string) => problems.push(text)

  /** A time in seconds: a number, above 0 (or from 0 on, where 0 has a meaning), and not too long. */
  const seconds = (at: string, value: number, zeroOk = false) => {
    if (!isNumber(value) || value < 0 || (value === 0 && !zeroOk)) {
      bad(`${at} ${value} is not a number ${zeroOk ? '>= 0' : 'above 0'}`)
    } else if (value > LONGEST_SECONDS) bad(`${at} ${value} is above ${LONGEST_SECONDS} seconds`)
  }
  const amount = (at: string, value: number) => {
    if (!isNumber(value) || value < 0) bad(`${at} ${value} is not a number >= 0`)
  }
  const whole = (at: string, value: number, least: number) => {
    if (!isWhole(value, least)) bad(`${at} ${value} is not a whole number >= ${least}`)
  }
  const reach = (at: string, value: number) => {
    if (isNumber(value) && value > LONGEST_REACH) bad(`${at} ${value} is above ${LONGEST_REACH} cells`)
  }
  const targets = (at: string, value: number) => {
    whole(at, value, 1)
    if (isNumber(value) && value > MOST_TARGETS) bad(`${at} ${value} is above ${MOST_TARGETS}`)
  }

  const attack = (at: string, a: PlantAttack) => {
    if (a.kind === 'line') {
      // A blow of less than 1 would make `blocked`, the share armour took, negative.
      if (!isNumber(a.damage) || a.damage < 1) bad(`${at}: damage ${a.damage} is not a number >= 1`)
      whole(`${at}: range`, a.range, 1)
      reach(`${at}: range`, a.range)
      seconds(`${at}: interval`, a.interval)
      targets(`${at}: maxTargets`, a.maxTargets)
    } else if (a.kind === 'ring') {
      if (!isNumber(a.damage) || a.damage < 1) bad(`${at}: damage ${a.damage} is not a number >= 1`)
      seconds(`${at}: interval`, a.interval)
      targets(`${at}: targets`, a.targets)
    } else if (a.kind === 'slow') {
      if (!isNumber(a.radius) || a.radius <= 0) bad(`${at}: radius ${a.radius} is not a number above 0`)
      reach(`${at}: radius`, a.radius)
      // A factor near 0 would stall a walker, and a bot run with it, until the tick limit.
      if (!isNumber(a.factor) || a.factor < 0.1 || a.factor > 1) {
        bad(`${at}: factor ${a.factor} is not within 0.1 to 1`)
      }
    } else if (a.kind === 'shot') {
      if (!isNumber(a.damage) || a.damage < 1) bad(`${at}: damage ${a.damage} is not a number >= 1`)
      seconds(`${at}: interval`, a.interval)
      if (!isNumber(a.minRange) || a.minRange < 0) bad(`${at}: minRange ${a.minRange} is not a number >= 0`)
      // A band of no width covers no cell.
      if (!isNumber(a.maxRange) || !(a.maxRange > a.minRange)) {
        bad(`${at}: maxRange ${a.maxRange} is not above minRange ${a.minRange}`)
      }
      reach(`${at}: maxRange`, a.maxRange)
      const splash = a.splash ?? 0
      if (!isNumber(splash) || splash < 0) bad(`${at}: splash ${splash} is not a number >= 0`)
      if (a.travel !== undefined) seconds(`${at}: travel`, a.travel, true)
      // A multiplier below 1 would make limping insects harder to finish, not easier.
      if (a.limp !== undefined && (!isNumber(a.limp) || a.limp < 1)) {
        bad(`${at}: limp ${a.limp} is not a number >= 1`)
      }
      // A cell-aimed shot and a shot in the air land on a point, not on an insect: only a burst can hit there.
      const bursts = isNumber(splash) && splash > 0
      if (a.target === 'fullest' && !bursts) bad(`${at}: the target 'fullest' needs a splash above 0`)
      if (a.travel !== undefined && a.travel > 0 && !bursts)
        bad(`${at}: a travel time needs a splash above 0`)
      if (a.maxTargets !== undefined) {
        targets(`${at}: maxTargets`, a.maxTargets)
        if (!bursts) bad(`${at}: maxTargets needs a splash above 0`)
      }
    } else if (a.kind === 'burr') {
      if (!isNumber(a.range) || a.range <= 0) bad(`${at}: range ${a.range} is not a number above 0`)
      reach(`${at}: range`, a.range)
      seconds(`${at}: interval`, a.interval)
      if (!isNumber(a.perCell) || a.perCell <= 0) bad(`${at}: perCell ${a.perCell} is not a number above 0`)
      targets(`${at}: targets`, a.targets)
      whole(`${at}: hops`, a.hops, 0)
      // Absent means a burr that never wears off; a burr that is worn off before it starts is no burr.
      if (a.cells !== undefined && (!isNumber(a.cells) || a.cells <= 0)) {
        bad(`${at}: cells ${a.cells} is not a number above 0`)
      }
    }
  }

  /** A radius in cells: a number above 0. */
  const radius = (at: string, value: number) => {
    if (!isNumber(value) || value <= 0) bad(`${at} ${value} is not a number above 0`)
  }

  const ability = (at: string, a: InsectAbility) => {
    if (a.kind === 'snip') {
      seconds(`${at} duration`, a.duration)
      // It counts the cells it enters, so it is ready again after a whole number of them.
      whole(`${at} every`, a.every, 1)
    } else if (a.kind === 'stench') {
      radius(`${at} radius`, a.radius)
      seconds(`${at} duration`, a.duration)
    } else if (a.kind === 'heal') {
      radius(`${at} radius`, a.radius)
      if (!isNumber(a.perSecond) || a.perSecond <= 0)
        bad(`${at} perSecond ${a.perSecond} is not a number above 0`)
      targets(`${at} maxTargets`, a.maxTargets)
    } else if (a.kind === 'dash') {
      // A straight is at least two cells: the one it stands on and one ahead.
      whole(`${at} minCells`, a.minCells, 2)
      if (!isNumber(a.speed) || a.speed <= 0) bad(`${at} speed ${a.speed} is not a number above 0`)
      else if (a.speed >= TOO_FAST) bad(`${at} speed ${a.speed} is not below ${TOO_FAST} cells a second`)
    }
  }

  // The cheapest way to grow is from the dearest wall: every attacker must cost more than that, or the
  // grow would be free, leave spentNow at 0 and could not be undone.
  let dearestWall = -Infinity
  for (const def of Object.values(defs.plants)) {
    const cost = def.tiers[0]?.cost
    if (def.wall && isNumber(cost) && cost > dearestWall) dearestWall = cost
  }

  for (const [key, def] of Object.entries(defs.plants)) {
    const at = `plant "${key}"`
    if (def.id !== key) bad(`${at} has the id "${def.id}"`)
    const first = def.tiers[0]
    if (!first || def.tiers.length > 3) {
      bad(`${at} has ${def.tiers.length} tiers, expected 1 to 3`)
      // A plant without a tier has nothing more to judge.
      if (!first) continue
    }
    if (def.tiers.some((tier) => tier.attack.kind !== first.attack.kind)) {
      bad(`${at} has tiers of different attack kinds`)
    }
    if (def.wall) {
      if (def.tiers.length > 1) bad(`${at} is a wall with ${def.tiers.length} tiers, expected 1`)
      if (first.attack.kind !== 'none') bad(`${at} is a wall with the attack "${first.attack.kind}"`)
    } else {
      if (first.attack.kind === 'none') bad(`${at} is no wall and has no attack`)
      if (isNumber(first.cost) && !(first.cost > dearestWall)) {
        bad(`${at} costs ${first.cost}, which is not more than a wall (${dearestWall})`)
      }
    }
    def.tiers.forEach((tier, t) => {
      whole(`${at} tier ${t + 1}: cost`, tier.cost, 1)
      attack(`${at} tier ${t + 1}`, tier.attack)
    })
  }

  for (const [key, def] of Object.entries(defs.insects)) {
    const at = `insect "${key}"`
    if (def.id !== key) bad(`${at} has the id "${def.id}"`)
    if (!isNumber(def.hp) || def.hp <= 0) bad(`${at}: hp ${def.hp} is not a number above 0`)
    if (!isNumber(def.speed) || def.speed <= 0) bad(`${at}: speed ${def.speed} is not a number above 0`)
    else if (def.speed >= TOO_FAST) bad(`${at}: speed ${def.speed} is not below ${TOO_FAST} cells a second`)
    whole(`${at}: bites`, def.bites, 0)
    whole(`${at}: bounty`, def.bounty, 0)
    amount(`${at}: armour`, def.armour)
    const kinds = new Set<string>()
    for (const a of def.abilities) {
      // The sim reads the first ability of a kind (abilityOf): a second would silently do nothing.
      if (kinds.has(a.kind)) bad(`${at} has two abilities of the kind "${a.kind}"`)
      kinds.add(a.kind)
      ability(`${at}: ${a.kind}`, a)
    }
  }

  const effect = (at: string, e: BonusEffect) => {
    if (e.kind === 'cloud') {
      if (!isNumber(e.radius) || e.radius <= 0) bad(`${at}: radius ${e.radius} is not a number above 0`)
      seconds(`${at}: duration`, e.duration)
      amount(`${at}: dps`, e.dps)
    } else if (e.kind === 'burn') {
      whole(`${at}: cells`, e.cells, 1)
      seconds(`${at}: duration`, e.duration)
      amount(`${at}: dps`, e.dps)
      // No afterburn at all is a sound fire.
      seconds(`${at}: ablazeDuration`, e.ablazeDuration, true)
      amount(`${at}: ablazeDps`, e.ablazeDps)
    } else if (e.kind === 'mud') {
      // A square centred on the drop cell has an odd side.
      if (!isWhole(e.size, 1) || e.size > 9 || e.size % 2 !== 1) {
        bad(`${at}: size ${e.size} is not an odd whole number from 1 to 9`)
      }
      seconds(`${at}: duration`, e.duration)
      // As a slow plant's: a factor near 0 would stall a walker.
      if (!isNumber(e.factor) || e.factor < 0.1 || e.factor > 1)
        bad(`${at}: factor ${e.factor} is not within 0.1 to 1`)
    } else if (e.kind === 'haste') {
      seconds(`${at}: duration`, e.duration)
      // Any rate above 1 is legal, whole or not: the cooldown is only ever subtracted from.
      if (!isNumber(e.rate) || e.rate <= 1 || e.rate > 10)
        bad(`${at}: rate ${e.rate} is not above 1 and at most 10`)
    } else if (e.kind === 'strike') {
      radius(`${at}: radius`, e.radius)
      if (!isNumber(e.damage) || e.damage <= 0) bad(`${at}: damage ${e.damage} is not a number above 0`)
      if (!STRIKE_ORDERS.includes(e.target)) bad(`${at}: the target "${String(e.target)}" is no strike order`)
    }
  }
  for (const [key, def] of Object.entries(defs.bonuses)) {
    const at = `bonus "${key}"`
    if (def.id !== key) bad(`${at} has the id "${def.id}"`)
    effect(at, def.effect)
  }

  const r = defs.rules
  if (!isNumber(r.sellRefund) || r.sellRefund < 0 || r.sellRefund > 1) {
    bad(`rules: sellRefund ${r.sellRefund} is not within 0 to 1`)
  }
  // Dew is a whole number at all times, so everything paid in dew is one.
  whole('rules: waveClearBase', r.waveClearBase, 0)
  whole('rules: waveClearPerWave', r.waveClearPerWave, 0)
  whole('rules: rushBonus', r.rushBonus, 0)
  amount('rules: midWaveDetourCap', r.midWaveDetourCap)
  // A jar that is full at 0 would be full for ever.
  whole('rules: jarFull', r.jarFull, 1)
  whole('rules: jarPerWave', r.jarPerWave, 0)
  seconds('rules: rootingSeconds', r.rootingSeconds, true)
  seconds('rules: bonusCooldownSeconds', r.bonusCooldownSeconds, true)
  // At 0 nobody would ever limp; above 1 an insect at full hp would.
  if (!isNumber(r.limpShare) || r.limpShare <= 0 || r.limpShare > 1) {
    bad(`rules: limpShare ${r.limpShare} is not above 0 and at most 1`)
  }
  // 0 is sound: a burr then hops only to an insect on its host's very spot.
  amount('rules: burrHopRadius', r.burrHopRadius)
  return problems
}
