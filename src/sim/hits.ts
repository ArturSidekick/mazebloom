/** The Damage rule and the hit formula: how every attack, zone and shot takes hp off an insect. */
import type { DamageSource, Insect, World } from './types.ts'
import { emit } from './world.ts'

/**
 * The one way an insect loses hp. A dead insect is not hurt again, so the first blow that takes it to 0
 * is the one that killed it. Only hp that was there is counted, so the totals by source add up to the hp
 * insects really lost; the hp itself drops by the whole amount, as it always did.
 *
 * `tray` is the tray index (level.plants) of the plant kind that dealt it, for the sources 'plant' (the
 * attacking plant's kind, or the kind that fired a shot) and 'burr' (insect.burrKind); -1 for the rest.
 */
export function damage(world: World, insect: Insect, amount: number, source: DamageSource, tray = -1): void {
  if (insect.hp <= 0) return
  const taken = Math.min(amount, insect.hp)
  insect.hp -= amount
  const stats = world.stats
  stats.damageBySource[source] += taken
  // Every standing plant's kind is in the tray; the test only keeps a hand-broken world from growing a
  // stray entry.
  if (tray >= 0) stats.damageByPlant[tray]! += taken
  if (insect.hp <= 0) insect.deathBy = source
}

/**
 * Whether a live insect limps: its hp below rules.limpShare of its maximum, judged at the moment it
 * matters (just before each hit), so an earlier hit of the same tick can make the next one a limp hit.
 * At exactly the share it does not limp. Pure.
 */
export function isLimping(world: World, insect: Insect): boolean {
  return insect.hp < insect.maxHp * world.defs.rules.limpShare
}

/**
 * The hit formula of a line, a ring or a shot. `limp` is the shot's multiplier against the limping (1
 * for a line, a ring, and a shot without one): it is applied first and armour after it, so
 * raw = damage * limp and dealt = max(1, raw - armour). Limping is judged here, just before the blow,
 * on the hp the insect has now. Emits `hit`, credited to `plant` (its id) and `tray` (its kind's index).
 */
export function hit(
  world: World,
  insect: Insect,
  plant: number,
  amount: number,
  limp: number,
  tray: number,
): void {
  // A multiplier of 1 changes nothing, so such a hit is not a limp hit, whether the 1 was written or not.
  const limping = limp !== 1 && isLimping(world, insect)
  const raw = limping ? amount * limp : amount
  const dealt = Math.max(1, raw - world.defs.insects[insect.kind].armour)
  damage(world, insect, dealt, 'plant', tray)
  emit(world, {
    type: 'hit',
    insect: insect.id,
    plant,
    x: insect.x,
    y: insect.y,
    damage: dealt,
    blocked: raw - dealt,
    limp: limping,
  })
}
