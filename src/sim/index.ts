/**
 * Public surface of the simulation. Everything outside src/sim imports from here (and from types.ts,
 * constants.ts, grid.ts, rng.ts), never from the sim's internal files.
 *
 * THE RULES (this comment is the specification; the tests pin it down)
 *
 * Numbers: a world plays by world.defs (GameDefs), fixed when it is created: createWorld(level, seed,
 * defs) defaults to the shipping DEFS of src/data/defs.ts. Plant, insect and bonus numbers below come
 * from defs.plants, defs.insects and defs.bonuses; the shared rule numbers are written rules.name and
 * come from defs.rules (RulesDef). The sim's own tests run on a frozen copy (fixtures.ts), so retuning
 * src/data never touches them.
 *
 * step(world, commands) does exactly this, in this order:
 *  1. If the phase is 'won' or 'lost': every command of a known type is rejected with reason 'over' and
 *     nothing else happens (the tick does not advance).
 *  2. Commands are applied in array order. Each is validated by the matching check* function; a refused
 *     command changes nothing and emits a 'rejected' event carrying the reason.
 *  3. If the phase is 'wave', one tick of battle is simulated:
 *     a. Spawn every pending insect whose tick has come (pending order). It appears at the centre of
 *        its entrance cell with the entrance heading, from = to-be-left entrance cell, and takes its
 *        first step by the step rule. Emits 'spawned'.
 *     b. Slows: each insect's `slow` = the smallest factor among rooted slow plants whose aura holds its
 *        centre (1 if none).
 *     c. Move: progress += speed * slow * TICK_DT. On reaching the centre of `to` the remainder carries
 *        over into the next step. Arriving at the apple cell: the apple loses the insect's bites (not
 *        below 0), 'bite' is emitted, the insect is removed (no bounty, counts as a leak). If bites
 *        reach 0 the phase becomes 'lost' at once, 'lost' is emitted and the tick ends.
 *        Otherwise the next step is chosen by the step rule (grid.nextHeading).
 *     d. Zones: every insect inside an active cloud takes dps * TICK_DT; every insect whose cell is
 *        burning takes dps * TICK_DT and its `ablaze` timer is refilled; an insect not in a burning cell
 *        with ablaze > 0 takes ablazeDps * TICK_DT and the timer runs down. Several clouds (or fires)
 *        over one insect do not stack: the strongest applies. Then every zone's ttl drops by one and
 *        expired zones are removed.
 *     e. Plants, in id order: rooting and cooldown run down by one. A rooted, ready attacker with at
 *        least one target attacks at once (so a fast insect is never skipped) and its cooldown is set to
 *        its interval. Each hit deals max(1, damage - armour). Emits one 'attack' and one 'hit' per
 *        target. Hits land immediately; a later plant in the same tick sees the reduced hp.
 *     f. Deaths, in insect id order: every insect at hp <= 0 is removed, its bounty is paid and 'died' is
 *        emitted with the source of the killing blow.
 *     g. Waves: each started wave whose waveRemaining just reached 0 is cleared: pay
 *        rules.waveClearBase + rules.waveClearPerWave * (index + 1), add rules.jarPerWave to the jar
 *        (capped at rules.jarFull), emit 'waveCleared'. While the jar is full and some offered bonus is
 *        below its cap, the jar empties into one charge of the bonus with the lowest charges / cap (ties:
 *        tray order) and 'chargeGained' is emitted.
 *        When no insect is alive and none is pending: if that was the last wave the phase becomes 'won'
 *        ('won' is emitted, wave = waves.length); otherwise the phase becomes 'calm', wave advances to
 *        the next index, zones are removed and every plant's cooldown, rooting and the bonus cooldown
 *        are reset to 0.
 *  4. tick += 1.
 *
 * In 'calm' only steps 2 and 4 happen: nothing moves, nothing spawns.
 *
 * Placement (checkPlace), reasons tested in this order: over, tray, bounds, terrain (not buildable, an
 * entrance, or the apple), occupied, insect (some insect has from === cell or to === cell), blocks (in
 * the flow field with the cell blocked, some entrance or some insect's `to` cell cannot reach the apple),
 * reroutes (for some live insect, newFlow[to] - flow[to] > rules.midWaveDetourCap, or the same for the
 * entrance cell of some spawn still pending), dew.
 * A placed plant blocks at once. Placed in calm it is ready at once and its cost is recorded in
 * spentNow; placed during a wave it roots for rules.rootingSeconds and its cost goes to spentBefore.
 *
 * Growing a wall into an attacker costs the price difference, never changes the route, and is always
 * allowed when affordable; during a wave the grown plant roots for rules.rootingSeconds. The plant keeps
 * its id and cell.
 *
 * Selling is possible only in calm and returns spentNow + floor(spentBefore * rules.sellRefund).
 *
 * Calling: in calm it starts wave `world.wave`: every plant's spentNow is folded into spentBefore, all
 * the wave's spawns are scheduled (group delay + i * spacing after the current tick, the first insect
 * of an undelayed group on the very next battle tick, a group with spacing 0 all on one tick) and the
 * phase becomes 'wave'. During a wave it is
 * a rush, allowed only when level.allowRush, spawningDone and another wave remains: the next wave is
 * scheduled on top of the current one and rules.rushBonus dew is paid at once. Emits 'waveStarted'.
 *
 * Bonuses can be dropped only during a wave, when a charge is left and the shared cooldown is over.
 * The drop cell is the cell (x, y); a burn dropped on a non-walkable cell starts from the nearest
 * walkable cell instead (smallest squared distance between cell centres, ties by lowest cell index).
 *
 * Determinism: only + - * / Math.sqrt, Math.floor, Math.min/max and the Rng. No Math.random, no
 * Math.sin/cos/pow, no Date, no iteration over object key order that could vary.
 *
 * DECISIONS (where the rules above were silent, the simplest reading was chosen and pinned by tests)
 *  - Scheduling: a spawn's tick is callTick + delayTicks + i * spacingTicks and it appears in the battle
 *    tick of the step whose world.tick equals it. delayTicks is 0 for an undelayed group, otherwise
 *    secondsToTicks(delay); spacingTicks is 0 for spacing 0, otherwise secondsToTicks(spacing), so a
 *    spacing is rounded to ticks once and not per insect. step(world, [call]) already leaves the first
 *    insect of an undelayed group on the field (it also takes its first move). Insects spawned on the
 *    same tick get ids in pending order and start on the same spot.
 *  - Coordinates that are not whole numbers name no cell: reason 'bounds'. -0 is the whole number 0: it
 *    names cell 0 and is written as 0 into plants, zones and events ('rejected' included).
 *  - Reasons are tested in a fixed order for every check, not only for checkPlace. checkGrow: over,
 *    bounds, empty, notWall, notAttacker, dew. checkSell: over, bounds, empty, wave. checkBonus: over,
 *    tray, bounds, calm, charges, cooldown, target. checkCall: over, fighting.
 *  - 'insect': an insect holds both its `from` and its `to` cell for the whole step, also once its
 *    centre has crossed into `to`.
 *  - 'reroutes' covers the insects on the field and the ones still due: while a burrow has a spawn
 *    pending, the way from it may not grow. Once a wave has finished spawning, a plant behind the last
 *    walker may lengthen the way from the burrow again (nobody is left to be delayed by it).
 *  - Ids: World carries no counters, so ids are derived from counts that only grow. A plant's id is
 *    stats.plantsPlaced at planting, an insect's is kills + leaks + insects alive at its spawn, a zone's
 *    is stats.bonusesUsed at the drop. Anything that edits world.stats by hand breaks this.
 *  - Insects at hp <= 0 stay listed until step f but are dead: they are not counted, targeted or hurt
 *    again, and the source of their death is the first blow that brought them to 0 (within step d the
 *    cloud is applied before the fire).
 *  - Line attacks: an insect is in an arm when the cell holding its centre (insect.cell) is. "Nearest the
 *    plant" is the squared distance between centres, ties to the lower insect id. `reach` is the largest
 *    number of cells along the arm between the plant and the cell of an insect it hit.
 *  - Ring attacks: "nearest the apple" is the walking distance left, flow[to] + 1 - progress, ties to the
 *    lower insect id. The 'attack' event of a ring has arm -1 and reach 0.
 *  - Slows are computed from where insects stand before they move in that tick.
 *  - Rooting and cooldown run down before the attack check, so a plant placed mid-wave on tick T first
 *    attacks in the battle of tick T + ROOTING - 1 and first slows on tick T + ROOTING, where ROOTING =
 *    secondsToTicks(rules.rootingSeconds).
 *  - A grow follows the same money rule as a placement: its cost goes to spentNow in calm and to
 *    spentBefore during a wave. It resets the plant's cooldown and bornTick and never bumps gridVersion.
 *  - Checks that fail before a number is known report 0: GrowCheck.cost for every reason but 'dew',
 *    SellCheck.refund for every reason but 'wave'.
 *  - stats.dewEarned counts bounties, wave bonuses and rush bonuses; stats.dewSpent counts placements and
 *    grows minus refunds, so dew === startDew + dewEarned - dewSpent at all times.
 *  - A bite that empties the apple ends the battle tick there (insects later in the list do not move,
 *    steps d to g are skipped) but the tick counter still advances by one.
 *  - A wave emptied by a leak is cleared and paid like one emptied by a kill. Waves cleared on the same
 *    tick are handled in index order and the jar may pour between them. 'waveCleared'.jar is the amount
 *    actually added (less than rules.jarPerWave when the jar hit its cap).
 *  - The jar is checked in step g of every battle tick, not only on a clear, so a full jar pours on the
 *    tick a bonus is used and frees a slot. A bonus offered with 0 charges has no room, ever.
 *  - The bonus cooldown and each zone's ttl run down once per battle tick, at the end of step d. A zone
 *    dropped on tick T therefore already hurts on tick T and lasts exactly its duration.
 *  - BonusCheck / Zone / 'bonusUsed' x, y are always the centre of the drop cell, the command's (x, y),
 *    also for a burn that snapped to another cell: cells[0] says where the fire starts. The shape
 *    (radius, cells) is filled in for the reasons 'calm', 'charges' and 'cooldown' too, so the UI can
 *    preview a drop it cannot make yet.
 *  - 'target' cannot occur on a sound level (the apple cell is always walkable); it is kept for safety.
 *  - Ablaze damage uses the largest ablazeDps among the burn bonuses the level offers, and counts as
 *    fire: inFire is true on a tick with burning-cell or ablaze damage.
 *  - Back in calm, spawningDone is false again. rootingTotal is left as it was.
 *  - A 'rejected' event carries the command's own x and y; for a call x = y = -1.
 *  - plantCoverage order: line = arms N, E, S, W, each from the plant outwards; ring and slow = row by
 *    row from the top left.
 *  - hashWorld covers all gameplay state including ids, gridVersion, the grid (walkable, plantAt, flow)
 *    and the four stats counters ids are derived from (plantsPlaced, kills, leaks, bonusesUsed). Left
 *    out: the level itself (terrain, apple, entrances, seed) and the defs, so hashes compare worlds of one
 *    level played by one set of definitions;
 *    routes, which follow from flow; events; the rest of stats; and the insect fields nothing in the sim
 *    reads back (maxHp, inSpray, inFire).
 *  - A command whose type the sim does not know is ignored without an event, in every phase: it is not
 *    rejected with 'over' either.
 *  - plantCoverage of an id that is no plant is empty, like a cell outside the field.
 *  - A command is read once: the plant, cell and bonus that were checked are the ones acted on.
 *  - Input outside the types is not supported: a commands list that is not an array of objects, or a
 *    coordinate that is not a number (a BigInt, say), may throw, and a throw from inside step() leaves
 *    the commands before it applied and the tick not advanced. Numbers of any value (NaN, infinities,
 *    fractions) and unknown ids are always refused cleanly.
 *  - Plant, insect, bonus and rule numbers are read from world.defs whenever they are needed, never
 *    copied or cached. DEFS holds the very objects src/data exports, so a balance harness may change
 *    them in place between (not during) games and the next world sees it.
 *  - nextWavePreview returns the level's own array of groups; callers must not change it.
 */
export { checkBonus } from './bonuses.ts'
export { checkGrow, checkPlace, checkSell, plantCoverage } from './placement.ts'
export { step } from './step.ts'
export { checkCall, nextWavePreview } from './waves.ts'
export {
  cloneWorld,
  createWorld,
  defaultEntranceHeading,
  hashWorld,
  plantAtCell,
  plantById,
  validateLevel,
} from './world.ts'
export type { GameDefs, RulesDef } from './types.ts'
