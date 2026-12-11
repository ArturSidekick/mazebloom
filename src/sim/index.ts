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
 * src/data never touches them. The sim never branches on an id: every behaviour comes from world.defs.
 *
 * WORDS
 *  - Tick: 1/60 s (TICK_DT). secondsToTicks(s) = max(1, floor(s * 60 + 0.5)); every duration in data is
 *    turned into whole ticks once, when it is used.
 *  - Live insect: listed in world.insects with hp > 0. An insect at hp <= 0 is dead: it stays listed
 *    until the deaths step of the same tick, but it does not move, bite, get targeted, get burred, get
 *    hurt again, take a hop or count in any tally. Whatever damage first takes an insect to 0 writes its
 *    source into deathBy. (One exception to "the same tick": the losing bite, step c.)
 *  - An insect's cell (insect.cell): the cell holding its centre, `from` while progress < 0.5, else `to`.
 *    Distance left: flow[to] + 1 - progress.
 *  - The attack of a plant: defs.plants[kind].tiers[tier - 1].attack. Attacker: a plant whose attack
 *    kind is not 'none'. Wall: a plant whose attack kind is 'none'. Active plant: rooting === 0 &&
 *    wilt === 0. Only an active plant attacks or slows. Every plant blocks, always.
 *  - Wilt (plant.wilt, in ticks): set by a snip or a stench (raiseWilt): if the new ticks exceed
 *    plant.wilt, wilt = wiltTotal = the new ticks, else nothing changes. Wilts never add up; a wall is
 *    never wilted.
 *  - Maximum hp (insect.maxHp): fixed when the insect appears, def.hp * hpScale of its wave
 *    (level.waves[insect.wave].hpScale; exactly def.hp when the wave has none). Every rule that speaks
 *    of an insect's maximum reads this number, never def.hp.
 *  - Limping: hp < maxHp * rules.limpShare, judged at the moment it matters (isLimping(world, insect)).
 *    At exactly the share an insect does not limp.
 *  - Damage, one rule for every loss of hp: to hurt a live insect by `amount` from a source,
 *    taken = min(amount, hp), then hp -= amount; stats.damageBySource[source] += taken; for the sources
 *    'plant' and 'burr' also stats.damageByPlant[i] += taken, i being the tray index (level.plants) of
 *    the kind that dealt it (the attacking plant's, the shot's, or insect.burrKind); and if hp <= 0 now,
 *    deathBy = source. Only hp that was there is counted, so the totals add up to the hp insects
 *    actually lost. No rule reads these totals. createWorld starts stats.bonusUses with one 0 per offered
 *    bonus and stats.damageByPlant with one 0 per offered plant, both in tray order, and
 *    stats.damageBySource with every key of DamageSource (plant, spray, fire, burr, strike) at 0.
 *  - Geometry, two families, never mixed. Cell shapes select by the insect's cell: line arms, the ring,
 *    shot and burr coverage, burning cells; the lit cells of a preview are exactly the cells where an
 *    insect is affected. Mud cells are a cell shape too. Circles measure centre to centre and include
 *    the rim (dx*dx + dy*dy <= r*r): the slow aura (plant centre to insect centre), the spray cloud and
 *    the strike (drop-cell centre to insect centre), a splash (impact point to insect centre), a burr
 *    hop and a heal (insect centre to insect centre) and a stench (the dead insect's centre to the
 *    plant's cell centre). Ring = the 8 cells around a cell that are on the field, never the cell
 *    itself. Adjacent (a snip) = the 4 cells sharing an edge with a cell, looked at N, E, S, W.
 *  - Abilities: an insect's are def.abilities, at most one of each kind (abilityOf(def, kind) returns it
 *    or null). The sim acts on the kind, never on the species: unslowable (step b), dash (steps a and
 *    c), snip and heal (step d), stench (step h).
 *  - Band: a shot's or a burr's shape, built from a distance. Cell c is in the band min..max of a plant
 *    on cell p when min*min <= dx*dx + dy*dy <= max*max, dx and dy being the whole-cell differences
 *    between the two cells (min is 0 for a burr). The sum is a whole number, so the test is exact. With
 *    min 0 the plant's own cell is in the band; with min > 0 it is not, and it is in no other shape.
 *  - Segment cells, segmentCells(cols, a, b): the cells the straight segment from the centre of cell a
 *    to the centre of cell b passes through, a first and b last, in whole numbers only:
 *      dx = bx - ax, dy = by - ay, nx = |dx|, ny = |dy|, sx = sign(dx), sy = sign(dy)
 *      x = ax, y = ay, i = 0, j = 0, out = [a]
 *      while i < nx or j < ny:
 *        if j >= ny: step = x;  else if i >= nx: step = y
 *        else: u = (2i + 1) * ny, v = (2j + 1) * nx; step = u < v ? x : u > v ? y : both
 *        if step is x or both: x += sx, i += 1;  if step is y or both: y += sy, j += 1
 *        out.push(cell(x, y))
 *    Where the segment passes exactly through a corner it steps diagonally: the two cells that only
 *    touch that corner are not on the list.
 *  - Line of sight: a plant on cell p sees cell c when every cell of segmentCells(p, c) other than p
 *    and c themselves is open (TERRAIN_OPEN) and holds no plant. Rocks and plants block; soil, water and
 *    paving do not; c itself may hold anything. A plant always sees its own cell, and by the corner rule
 *    a shot squeezes between two plants that touch only diagonally.
 *  - Terrain: soil is walkable and buildable, rock and water are neither, paving ('=') is walkable and
 *    not buildable. Fire burns and spreads on paving as on soil; nothing can be placed on it
 *    ('terrain'). Lines and line of sight pass over paving and water, not over a rock or a plant. The
 *    apple and every entrance stand on soil or paving.
 *
 * Coverage: plantCoverage(world, plant, x, y, tier) returns the cells a plant of that kind and tier
 * standing on (x, y) could strike or slow on the grid as it is now, whether or not they are walkable.
 * `tier` is required (a ghost passes 1). coverageOf(world, plant) is the same for a standing plant and
 * reads kind, cell and tier from it. none: no cells. line: each arm outwards up to `range`, stopping
 * before the first cell that is off the field, a rock or a plant; arms N, E, S, W, each from the plant
 * outwards. ring: the ring, row by row from the top left. slow: every other cell whose centre is within
 * `radius` of the plant's centre, row by row (a preview: the aura itself is a circle on insect centres).
 * shot: the band minRange..maxRange, and with wallsBlock only the cells the plant sees, row by row.
 * burr: the band 0..range, row by row (walls never stop a burr). An unknown plant id, a tier the plant
 * does not have, or a cell off the field gives []. The battle strikes exactly the insects whose cell is
 * in these cells: it reads this same function.
 * plantBand(world, plant, x, y, tier) is the shape before anything blocks it: for a shot or a burr the
 * whole band; for a line the four arms at full range, stopping only at the edge of the field; for the
 * other kinds the same cells as plantCoverage. plantBand less plantCoverage is what walls cost a plant.
 * sightLost(world, x, y): for every standing line attacker and every wallsBlock shot plant, in id order,
 * that would lose cells if (x, y) held a plant, { plant: its id, cells: coverageOf now less its coverage
 * with (x, y) blocked } (in the order of coverageOf). Empty for a cell off the field, the cell of a
 * plant, and a cell that blocks nobody. For a line the cell itself and every arm cell beyond it are
 * lost; for a shot only the cells it hides, never the cell itself (a target cell may hold anything).
 *
 * The previews of abilities (pure; the battle keeps the same counts, so they are the law on the grid as
 * it stands):
 *  - abilityOf(def, kind): the species' ability of that kind, or null.
 *  - walkerWay(world, insect, blocked = -1): the cells a live walker will be in from now on, its cell
 *    first and the apple last: `from` while progress < 0.5, then tracePath(flow, cols, rows, to,
 *    heading), the step rule from where it stands. With blocked >= 0 the same on the flow field as it
 *    would be with a plant on that cell. [] when blocked is its `from` or its `to`, or leaves its `to`
 *    no way to the apple (that placement is refused).
 *  - snipTargets(world, route, every, ghost = -1, wait = 0): the cuts a snipper walking `route` makes,
 *    in order, as { plant, cell, at }: it stands in route[0] and must still enter `wait` cells (a walker
 *    passes its snipWait); at each index where its count is 0 it cuts the first attacker adjacent to
 *    route[at], N, E, S, W, and its count becomes `every`. `ghost` is a cell treated as holding an
 *    attacker (a ghost about to be placed or grown); a cut of it names plant -1.
 *  - dashRuns(route, cols, minCells): the straights of a route a dasher walking it dashes, { from, to }
 *    indices of the first and last cell of each maximal run in one direction at least minCells cells
 *    long. Two straights share their corner cell. Cells that are not neighbours end a straight.
 *
 * step(world, commands) does exactly this, in this order:
 *  1. If the phase is 'won' or 'lost': every command of a known type is rejected with reason 'over' and
 *     nothing else happens (the tick does not advance).
 *  2. Commands are applied in array order. Each is validated by the matching check* function; a refused
 *     command changes nothing (no stat moves) and emits a 'rejected' event carrying the reason. A
 *     command of an unknown type is ignored without an event.
 *  3. If the phase is 'wave', one tick of battle is simulated. The steps carry the letters of the full
 *     game's rules, where d and f hold more than this game has yet. "In id order" is list order; dead
 *     insects are skipped everywhere except step h.
 *     a. Spawn: every pending insect whose tick has come appears, in pending order. id = stats.spawned,
 *        then stats.spawned += 1. hp = maxHp = def.hp * hpScale of its wave; slow = 1; ablaze = 0;
 *        inSpray = inFire = false; burr = burrHops = burrLeft = burrTotal = 0, burrKind = null (no
 *        burr); deathBy = null; healedBy = -1; dashing = false; snipWait = 0 (a snipper is ready from
 *        its first cell); wave and entrance are those of the pending spawn;
 *        lane = nextRange(rng, -1, 1); walked = 0. It appears at the centre of its entrance cell with
 *        the entrance heading, from = the entrance cell, progress = 0, and takes its first step by the
 *        step rule. Emits 'spawned'. Then an insect with the dash ability takes the dash test (step c)
 *        once, at the entrance centre, with turned = false: a 'dashStarted' follows its 'spawned'.
 *        When the last pending spawn of the latest wave has appeared, spawningDone = true.
 *     b. Speed: each live insect's `slow` = the smallest factor among the active slow plants whose aura
 *        holds its centre and the mud zones whose cells hold its cell (1 if none). One slow, never a
 *        product: sap and mud, sap and sap, mud and mud. Then an insect with the ability unslowable
 *        gets slow = 1, whatever sap and mud found: it is immune to those two and to nothing else.
 *     c. Move, each live insect in id order: distance = (dashing ? dash.speed : def.speed) * slow *
 *        TICK_DT, walked += distance, progress += distance. On reaching the centre of `to` the remainder
 *        carries over into the next step, chosen by the step rule (grid.nextHeading: keep the heading if
 *        the cell ahead is one step closer to the apple, else the first of N, E, S, W that is). There an
 *        insect with the dash ability takes the dash test: turned = the new heading differs from the
 *        one it arrived with. If dashing && turned: dashing = false, 'dashEnded' (x, y = this cell's
 *        centre). Then, if not dashing: k = the largest n such that for every i in 1..n the cell i steps
 *        along the new heading is on the field and has flow = flow[here] - i; if k >= minCells - 1,
 *        dashing = true and 'dashStarted' (this cell's centre, the heading, cells = k + 1). The speed of
 *        the rest of this tick's move does not change; the new one counts from the next tick.
 *        Arriving at the apple cell: the apple loses the insect's bites (not below 0), stats.leaks += 1,
 *        stats.hpLeaked += hp (what it still had), its wave's waveRemaining drops by one, 'bite' is
 *        emitted and the insect is removed (no bounty, no burr hop, no stench, no 'dashEnded'). If
 *        bites reach 0 the phase becomes 'lost' at once, 'lost' is emitted
 *        and the tick ends here: later insects do not move and steps d to i are skipped, and nothing
 *        more happens at all: an insect a strike (command step) or a burr (earlier in this step) took
 *        to hp <= 0 stays listed as it is (no 'died', no bounty, no kill counted, no hop). A lost
 *        world may therefore list insects at hp <= 0; stats.kills does not include them.
 *        Otherwise x, y and cell are updated; if its cell changed in this move and snipWait > 0,
 *        snipWait -= 1 (the snip count: a snipper counts the cells it enters); and then the burr, if
 *        burr > 0: d = distance, cut to
 *        burrLeft when burrLeft >= 0 and distance >= burrLeft. It takes burr * d damage (armour
 *        ignored; source 'burr', credited to burrKind). If burrLeft >= 0, burrLeft -= d, and when that
 *        leaves 0 the burr has worn off: burr = burrHops = burrLeft = burrTotal = 0, burrKind = null,
 *        'burrDropped' is emitted at the insect's (x, y). That happens even when that last stretch
 *        killed the host, so a used-up burr has nothing to hop with; and the insect, if alive, is a
 *        target for every burr plant again from step g of this same tick. An arrival wins over the burr:
 *        an insect that reaches the apple bites, whatever its burr would have taken this tick.
 *     d. Abilities: healedBy = -1 for every insect. Then each live insect in id order:
 *        snip, when it has the ability and snipWait === 0: the first of the cells adjacent to its cell
 *        (N, E, S, W) that holds an attacker (active, rooting or already wilted: any attacker; walls are
 *        passed over) is snipped: snipWait = every, and if secondsToTicks(duration) > plant.wilt then
 *        wilt = wiltTotal = that number and 'wilted' is emitted (cause 'snip', insect = the snipper). A
 *        plant already wilted for longer keeps its wilt and nothing is sent, but the snip is spent all
 *        the same. No attacker beside it: nothing happens and it stays ready.
 *        After all have acted, heal: the live healers act strongest first (perSecond descending, then
 *        the lower id). Each healer H mends up to its maxTargets insects: among the live insects X != H
 *        with hp < maxHp, healedBy === -1 and X's centre within H's radius, the most hurt first (the
 *        largest maxHp - hp, then the lower id), judged once per healer on the hp as it finds them. For
 *        each: before = hp, hp = min(maxHp, hp + perSecond * TICK_DT), healedBy = H.id,
 *        stats.healed += hp - before. No event: healedBy is what the field draws.
 *        The crowd: stats.peakInsects = max(peakInsects, the number of live insects).
 *     e. Zones: for each insect inSpray = inFire = false, then, if it is live: inside one or more
 *        clouds it takes the largest of their dps * TICK_DT (source 'spray'), inSpray = true; if its
 *        cell burns it takes the largest dps * TICK_DT of the fires on that cell and `ablaze` is
 *        refilled to that fire's ablazeDuration, else if ablaze > 0 it takes ablazeDps * TICK_DT and
 *        the timer runs down by one; either way inFire = true (source 'fire'). The cloud is applied
 *        before the fire. Several clouds (or fires) over one insect do not stack: the strongest
 *        applies. Then every zone's ttl drops by one, expired zones are removed, and bonusCooldown
 *        drops by one if above 0. Mud does no damage (it acted in step b); its zone runs down with the
 *        rest.
 *     f. Shots land: every shot of world.shots with landTick <= tick, in id order, goes off at its
 *        (x, y) as a burst (below) with the shot's damage, limp, splash and maxTargets and no aimed
 *        insect. Emits 'burst' (shot = its id, radius = its splash, targets = the insects hit, possibly
 *        none) and one 'hit' each (plant = the shot's plant, credited to shot.kind, whether or not that
 *        plant still stands or has changed). The shot is removed. A shot fired on tick T with a travel
 *        of V ticks lands in step f of tick T + V.
 *        A burst at a point: the live insects whose centre is within `splash` of it are taken in one
 *        order, the aimed insect first if the burst has one (only an instant shot aimed by toughest or
 *        weakest does, at the aimed insect's centre; it is hit even at a cap of 1 and even when another
 *        insect stands on the very same point), then nearest the point (squared centre distance), then
 *        the lower id. With a maxTargets above 0 only the first that many are hit; the rest are not
 *        touched. They are hit in that order, each by the hit formula on its own armour and hp. A burst
 *        that hits nobody adds one to stats.shotsWasted. A burst never harms a plant and nothing blocks
 *        it.
 *     g. Plants, in id order: rooting and wilt run down by one if above 0; cooldown = max(0, cooldown -
 *        hasteRate); then haste runs down by one if above 0, and when it reaches 0 hasteRate = 1. (A
 *        haste whose rate is not whole leaves a fraction in the cooldown; it is ready at 0 and never
 *        below.) If rooting, wilt or cooldown is still above 0, nothing more: the cooldown keeps running
 *        while a plant roots or wilts. Otherwise the plant attacks if its kind finds a target, and then
 *        cooldown = secondsToTicks(interval), lastAttackTick = tick and lastArm = the arm (-1 for every
 *        kind but a line). With no target it stays ready and attacks on the first tick a target is in
 *        its shape, so a fast insect is never skipped. A wall and a slow plant never attack.
 *        Target orders, each ending "then the lower id": toughest = the highest maxHp, then the smallest
 *        distance left; weakest = the lowest hp, then the smallest distance left.
 *        line: the arm holding the most live insects (ties N, E, S, W); in it the maxTargets insects
 *        nearest the plant (squared centre distance, then the lower id). Each is hit.
 *        ring: the live insects in the ring, toughest first; the first `targets` of them. Each is hit.
 *        shot: the live insects whose cell it covers. toughest / weakest: the first of them in that
 *        order is aimed at, and the impact point is its centre. fullest: the covered cell holding the
 *        most live insects (ties to the cell holding the insect with the smallest distance left, then
 *        the lower cell index), and the impact point is that cell's centre; it aims at no insect.
 *        Then: with a travel time (travel > 0) a Shot is added to world.shots with every number copied
 *        now (id = stats.shotsFired, then stats.shotsFired += 1; plant, kind, tier; x0, y0 = the plant's
 *        centre; x, y = the impact point; launchTick = tick; landTick = tick + secondsToTicks(travel);
 *        damage; splash; maxTargets, 0 for none; limp, 1 for none) and nobody is hit yet. Without one,
 *        with a splash above 0 (or aimed at a cell), a burst goes off at the impact point now, with the
 *        aimed insect first. Without either, the aimed insect is hit.
 *        burr: the live insects with burr === 0 whose cell it covers, in the attack's order; the first
 *        `targets` of them. On each: burr = perCell, burrHops = hops, burrLeft = burrTotal = cells (-1
 *        when the attack has none), burrKind = the plant's kind. No damage now: the numbers are copied,
 *        so a later upgrade changes no burr already out.
 *        Hit formula (line, ring, shot): raw = damage * limp when the attack has a limp multiplier other
 *        than 1 and the insect limps, else damage; dealt = max(1, raw - def.armour); the insect takes
 *        `dealt` damage (source 'plant', credited to the plant's kind). Limping is judged just before
 *        each hit, so an earlier hit of the same tick can make the next one a limp hit. Hits land at
 *        once; a later plant in the same tick sees the reduced hp. Hp is a real number; nothing is
 *        rounded.
 *        Events of one attack, in order: 'attack' (with the tier the plant attacked at; (x, y) is the
 *        plant's centre for a line or a ring, the impact point for a shot, the first burred insect's
 *        centre for a burr; shot = the id of the Shot put in the air and travel = its flight in ticks,
 *        else -1 and 0; targets = the insects hit, burred or, for a shot in the air, none), then 'burst'
 *        (an instant burst only, shot -1), then one 'hit' per insect hit (plant = the attacker's id,
 *        damage = dealt, blocked = raw - dealt, limp = whether the multiplier was applied) or one
 *        'burred' per insect burred (perCell, hops, cells as stuck).
 *     h. Deaths, in insect id order: every insect at hp <= 0 is removed, its bounty is paid (dew,
 *        stats.dewEarned), stats.kills += 1, its wave's waveRemaining drops by one and 'died' is emitted
 *        with source = deathBy. Then, if it has the stench ability, the stench: every attacker (walls
 *        never), plants in id order, whose cell centre is within `radius` of the dead insect's centre
 *        has its wilt raised as by a snip (secondsToTicks(duration) > wilt: wilt = wiltTotal = that).
 *        'stench' is emitted (the dead insect's centre, the radius, plants = those whose wilt was raised,
 *        possibly none), then one 'wilted' (cause 'stench') per plant listed. Then the burr hop: if it carries a burr (burr > 0) with burrHops > 0, the
 *        nearest live insect with burr === 0 whose centre is within rules.burrHopRadius of the dead
 *        one's (squared centre distance, then the lower id) takes it: the same burr, burrLeft, burrTotal
 *        and burrKind, burrHops one less. A hop never renews a burr. 'burrHopped' is emitted (from, to,
 *        both centres, perCell, the hops now left). With nobody in reach the burr is lost. A hop is
 *        resolved when its host is, so two hosts dying on one tick hop in id order and the second
 *        cannot pick the insect the first just burred; a stench too, in the same order.
 *     i. Waves: each started wave whose waveRemaining reached 0 during this tick is cleared, in index
 *        order: pay rules.waveClearBase + rules.waveClearPerWave * (index + 1), add rules.jarPerWave to
 *        the jar (capped at rules.jarFull), emit 'waveCleared', stats.wavesCleared += 1. After each
 *        clear, and once more at the end of every battle tick: while the jar is full and some offered
 *        bonus is below its cap, the jar empties into one charge of the bonus with the lowest charges /
 *        cap (ties: tray order) and 'chargeGained' is emitted.
 *        When no insect is listed and none is pending: if that was the last wave the phase becomes 'won'
 *        ('won' is emitted, wave = waves.length) and nothing is cleared: zones, shots in the air and
 *        plant timers stay as they were on the last tick. Otherwise the phase becomes 'calm', wave
 *        advances to the next index, spawningDone is false again, zones are removed, shots in the air
 *        are removed without an event (each adds one to stats.shotsWasted), the bonus cooldown is reset
 *        to 0, and on every plant cooldown = rooting = wilt = haste = 0 and hasteRate = 1 (rootingTotal,
 *        wiltTotal and hasteTotal are left as they were).
 *  4. tick += 1.
 *
 * In 'calm' only steps 2 and 4 happen: nothing moves, nothing spawns, no timer runs.
 *
 * COMMANDS. Reasons are tested in the order listed; the first that applies is reported. Coordinates
 * that are not whole numbers name no cell ('bounds'); -0 is 0. A command is read once: what was checked
 * is what is acted on. Costs are whole numbers, so dew always is.
 *
 * place, checkPlace(world, plant, x, y): over, tray, bounds, terrain (not buildable: rock, water,
 * paving; or an entrance or the apple), occupied, insect (some live insect has from === cell or to ===
 * cell), blocks (in the flow field with the cell blocked, some entrance or some live insect's `to` cell
 * cannot reach the apple), reroutes (for some live insect, newFlow[to] - flow[to] >
 * rules.midWaveDetourCap, or the same for the entrance cell of some spawn still pending), dew
 * (dew < tiers[0].cost).
 * The plant appears at tier 1 and blocks at once. id = stats.plantsPlaced, then += 1. kindBefore = kind,
 * tierBefore = 1, wilt = haste = 0, hasteRate = 1. Placed in calm it is ready at once and its cost is
 * recorded in spentNow. Placed during a wave it roots for rules.rootingSeconds, its cost goes to
 * spentBefore and to stats.dewCommitted, stats.peakPlants = max(peakPlants, plants.length) and
 * stats.peakAttackers = max(peakAttackers, attackers standing). Bumps gridVersion. Emits 'placed'.
 *
 * grow, checkGrow(world, x, y, into): over, bounds, empty, notWall, notAttacker (`into` is a wall or
 * not in the tray), dew. Cost = into.tiers[0].cost - wall.tiers[0].cost. The plant keeps its id and
 * cell and becomes `into` at tier 1; cooldown = 0, bornTick = tick. Money as for a placement: spentNow
 * in calm; during a wave spentBefore, stats.dewCommitted, the peaks, and it roots for
 * rules.rootingSeconds. kindBefore and tierBefore say what spentBefore paid for: a grow in calm leaves
 * them alone (the wall is what an undo returns to); a grow during a wave sets kindBefore = into,
 * tierBefore = 1. Never changes the route, never bumps gridVersion. Emits 'grown'.
 *
 * upgrade, checkUpgrade(world, x, y): over, bounds, empty, top (the plant has no higher tier; always
 * for a wall), cap (level.maxTier is given and plant.tier >= level.maxTier), dew. Cost =
 * tiers[plant.tier].cost, the entry of the next tier. UpgradeCheck.tier is the tier it would reach.
 * Applied: tier += 1, cooldown = 0, bornTick = tick, stats.upgrades += 1. Money as for a grow, and the
 * same for the remembered state: in calm tierBefore stays; during a wave tierBefore = the new tier. In
 * calm it is ready at once; during a wave it roots for rules.rootingSeconds (rooting = rootingTotal =
 * the full time, even if it was still rooting) and neither attacks nor slows until rooted, exactly like
 * a grow. wilt, haste and lastAttackTick are left alone. Never bumps gridVersion, though its coverage
 * may have changed. Emits 'upgraded'. Every standing plant's kind and kindBefore are in level.plants,
 * so the tray index stats.damageByPlant uses always exists.
 *
 * sell, checkSell(world, x, y): over, bounds, empty, wave (nothing is sold or undone while the phase is
 * 'wave': roots hold). One command, two outcomes; SellCheck.undo says which before the press.
 *  - An undo of this calm's spending, when spentNow > 0 && spentBefore > 0 (the plant stood before this
 *    calm and has been grown or upgraded in it): refund = spentNow, in full. The plant stays: kind =
 *    kindBefore, tier = tierBefore (what it was at the last call, however much was done since),
 *    spentNow = 0, cooldown = 0, bornTick = tick. stats.dewSpent -= refund. Nothing else moves: not
 *    plantsSold, not plantsUprooted, not upgrades, not gridVersion, not the route. Emits 'reverted'.
 *    SellCheck.becomes = { kind: kindBefore, tier: tierBefore }. The same command sent again finds
 *    spentNow === 0 and is a sale.
 *  - A sale, otherwise: refund = spentNow + floor(spentBefore * rules.sellRefund). One of the two is
 *    always 0 here: a plant placed in this calm returns everything, upgrades of this calm included (the
 *    free undo); an older plant returns its share, rounded down once on the sum. The plant is removed.
 *    stats.dewSpent -= refund, stats.plantsSold += 1, and stats.plantsUprooted += 1 when
 *    spentBefore > 0. Bumps gridVersion. Emits 'sold'.
 * The two sums hold everything ever paid for the plant: planting, growing and every upgrade. Spending
 * during a wave goes straight to spentBefore (and moves kindBefore / tierBefore with it), so there is
 * never anything to undo from a fight.
 *
 * bonus, checkBonus(world, bonus, x, y): over, tray, bounds, then the shape is worked out (so the UI
 * can preview a drop it cannot make yet), then calm, charges, cooldown, target. A cloud's shape is its
 * radius. A burn's is its cells: up to `cells` walkable cells, breadth first from the drop cell (N, E,
 * S, W; the drop cell first); a burn dropped on a non-walkable cell starts from the nearest walkable
 * cell instead (smallest squared distance between cell centres, ties by lowest cell index); 'target'
 * when nothing is walkable. Mud's shape is its cells: those of the size x size square centred on the drop
 * cell that are on the field and walkable now, row by row; 'target' when there are none. A haste's
 * candidates are the plant on the drop cell, then the plants of its ring row by row; it lists in cells
 * and plants each that would gain: one whose attack strikes on an interval (line, ring, shot, burr;
 * rooting or not), or any other attacker that is wilted (a slow plant); cured = the listed plants with
 * wilt > 0. A wall never gains, nor does a slow plant that is not wilted. 'target' when the drop cell
 * holds no plant or nothing is listed (the plants around an empty drop cell are listed all the same, for
 * the preview). A strike's shape is its radius and `insect`: the first live insect, in the effect's
 * order, whose centre is within the radius of the drop cell's centre. nearest: the smallest squared
 * distance to that centre, then the highest maxHp, then the smallest distance left; toughest and
 * weakest as for plants; each then the lower id. 'target' when there is none.
 * A drop takes one charge, sets bonusCooldown = secondsToTicks(rules.bonusCooldownSeconds) and raises
 * stats.bonusesUsed and stats.bonusUses[i], i being the bonus's index in level.bonuses. A refused drop
 * raises nothing. A cloud, a burn and mud start a zone for the effect's duration (id = stats.bonusesUsed
 * at the drop; mud's radius is 0 and its cells are fixed at the drop). A haste makes no zone: on each
 * listed plant wilt = 0 (wiltTotal stays), and if its attack strikes on an interval and the effect's rate
 * is above its hasteRate, or equal to it with more ticks than its haste has left, then haste =
 * hasteTotal = secondsToTicks(duration) and hasteRate = rate. Rooting is not touched. A strike makes no
 * zone: the insect takes `damage` at once, armour ignored (source 'strike'). Emits 'bonusUsed' (zone -1
 * for a haste and a strike; plants and cured as in the check), then, for a strike, 'strike' (the
 * insect's centre, and the effect's damage as written, not what the insect had left).
 * A drop lands in the command step, before the battle tick: a cured Gumweed slows in step b of that
 * tick, a cured attacker whose cooldown ran out attacks in step g of it, and a struck insect that dies
 * does so in step h of it without moving or biting first, unless the losing bite ends the tick (step c).
 *
 * call, checkCall(world): over, fighting. In calm it starts wave `world.wave`: stats.dewCommitted += the
 * sum of every plant's spentNow, then each spentNow is folded into spentBefore and every plant's
 * kindBefore = kind, tierBefore = tier (from here on there is nothing to undo); stats.peakPlants =
 * max(peakPlants, plants.length) and stats.peakAttackers = max(peakAttackers, attackers standing); all
 * the wave's spawns are scheduled (group delay + i * spacing after the current tick, the first insect
 * of an undelayed group on the very next battle tick, a group with spacing 0 all on one tick) and the
 * phase becomes 'wave'. During a wave it is a rush, allowed only when level.allowRush, spawningDone and
 * another wave remains: the next wave is scheduled on top of the current one, rules.rushBonus dew is
 * paid at once and stats.rushes += 1. A rush gives no calm: nothing is cleared, zones and the bonus
 * cooldown keep running into the next wave. Emits 'waveStarted'.
 *
 * WHERE RULES MEET (the numbers are stable names for tests)
 *  - 14: when the field empties and another wave remains, step i clears zones, shots in the air, the
 *    bonus cooldown and every plant's cooldown, rooting, wilt and haste (the totals stay). A rush gives
 *    no calm, so nothing resets. A win clears nothing.
 *  - 1, 103: sap + sap, sap + mud, mud + mud: one slow, the smallest factor, never multiplied.
 *  - 61: mud cells are fixed at the drop. A plant placed on one simply makes it unwalkable.
 *  - 7: wilt + wilt: the longer remains, never added.
 *  - 8: wilt and rooting are two timers, both run down every battle tick; the plant is active when both
 *    are 0.
 *  - 9: the cooldown keeps running while a plant is wilted or rooting.
 *  - 10: the tea ends the wilt of every plant it touches and hastes it like the rest; a drop that would
 *    only cure is accepted. A hasted plant that wilts later keeps its haste running and loses that time.
 *  - 11: upgrading a wilted plant is allowed and does not cure it (mid-wave it also roots). A wall is
 *    never wilted, so a plant just grown from one starts unwilted.
 *  - 12: a wilted or rooting Gumweed slows nobody.
 *  - 13: shots already fired by a plant that wilts still land.
 *  - 15: haste + haste: the higher rate wins; at an equal rate the longer time. Never added.
 *  - 16: a wall gains nothing from a haste, ever, and a slow aura is listed only when wilted. A drop on a
 *    wall is legal when a plant in its ring gains; the wall's cell is then not in `cells`.
 *  - 17: a rooting plant is hasted; its haste runs while it roots; rooting is not sped up.
 *  - 69: shots in the air are not sped up by a haste: their numbers were fixed at launch.
 *  - 70: the plants a haste helps are fixed at the drop: one placed or grown later in the ring is not
 *    hasted.
 *  - 71: a hasted burr plant sticks burrs rate times as often; burrs already out are unchanged.
 *  - 104: tea on a wilted slow plant cures it and does not haste it (its haste stays 0).
 *  - 105: tea does not end or speed rooting: a plant both rooting and wilted loses the wilt and roots on.
 *  - 106: tea lands before the battle tick (see the bonus command).
 *  - 107: nothing protects a cured plant: a later snip or stench wilts it again, the haste running on.
 *  - 109: tea with nothing to gain is refused ('target').
 *  - 110: any haste rate above 1 is legal; the cooldown is only ever subtracted from, so it may hold a
 *    fraction while the haste runs. A haste of H ticks gives exactly H fast rundowns; what is left then
 *    runs down by 1 a tick.
 *  - 60: a strike lands in the command step. A victim it kills neither moves nor bites and is removed,
 *    with its bounty, in step h of that tick, unless another insect's bite loses the level in step c:
 *    then it stays listed at hp <= 0, uncounted.
 *  - 91: a strike deals its damage as written: no limp multiplier, armour ignored.
 *  - 136: a strike takes the insect whose centre is nearest the drop cell's centre, within its radius;
 *    ties go to the higher maxHp, then the smaller distance left, then the lower id.
 *  - 137: a strike's target is chosen when the command is applied, on the positions of that tick.
 *  - 43: one burr per insect. A burred insect is no target for any burr plant, whatever the tiers.
 *  - 44: a burr ignores armour: it is not a hit.
 *  - 45: a burr's damage is per cell, so slows do not reduce what it deals over a stretch of trail. One
 *    burr deals perCell times the cells its host still travels, at most perCell * cells.
 *  - 46: a burr hops only when its host is killed (by anything, never when it bites), only with hops
 *    left, to the nearest live unburred insect within rules.burrHopRadius, keeping its per-cell number,
 *    its kind and what it had left of its wear, with one hop less.
 *  - 47: an insect that arrives bites even if this tick's burr damage would have killed it.
 *  - 48: every insect a burst hits is hit separately, through its own armour: full damage anywhere
 *    inside the splash, none outside.
 *  - 49: limp is judged per insect in a burst, each on its own hp at that moment.
 *  - 50: a splash never harms plants.
 *  - 51: a shot's impact point is fixed at launch. Insects that left the splash by then are missed,
 *    insects that walked in are hit; with nobody in it the shot is spent ('burst' with no targets, one
 *    more in stats.shotsWasted).
 *  - 52: with wallsBlock, plants and rocks between a plant and a cell take that cell out of its
 *    coverage: a wall placed later can blind it, a wall sold can open it. Without, nothing blocks. A
 *    splash is never blocked.
 *  - 18: a grow or an upgrade during a wave sets cooldown = 0 and rooting = the full rooting time, even
 *    if the plant was already rooting; wilt and haste are left alone. In calm: cooldown = 0, no rooting.
 *  - 53: a refund counts everything paid for the plant, upgrades included: spending of the current calm
 *    in full, the rest at rules.sellRefund. A plant with both kinds of spending is not sold by the first
 *    command: that one is an undo (131).
 *  - 54: a grown plant is tier 1. A wall has one tier. The price of a grow is at least 1 dew, and so is
 *    every tier (validateDefs), so any grow or upgrade made in calm leaves spentNow > 0 and can be undone.
 *  - 55: level.maxTier only limits the upgrade command; absent means no cap.
 *  - 62: paving is walkable ground: fire burns on it and mud lies on it.
 *  - 63: lines and line of sight pass over paving and water. Rocks and plants stop them.
 *  - 65: burning cells are fixed at the drop. A plant may be placed on one (the usual checks apply); it
 *    is not harmed and the cell no longer holds insects.
 *  - 67: a rush gives no calm: zones and the bonus cooldown keep running into the next wave.
 *  - 68: fire spreads over paving like soil (it is walkable); nothing can be placed on paving
 *    ('terrain').
 *  - 87: burr plants act in id order: the first sticks its burr; the second no longer sees a target in
 *    that insect and picks the next, or stays ready.
 *  - 88: a burr with `cells` deals perCell for exactly that many cells of travel (the last tick's move is
 *    cut to what was left), then drops ('burrDropped'). Without `cells` a burr lasts until its host dies
 *    or bites.
 *  - 89: only a shot whose attack has a limp multiplier deals more to the limping. Lines, rings, burrs,
 *    spray and fire do not.
 *  - 90: limp and armour: multiply first, then subtract: max(1, damage * limp - armour).
 *  - 92: one order for every burst, capped or not, instant or landed: the aimed insect if there is one,
 *    then nearest the impact point, then the lower id. fullest shots and landed shots have no aimed
 *    insect.
 *  - 93: shots in the air are removed when the field goes calm, without an event; each counts as a
 *    wasted shot.
 *  - 94: every coverage question takes the tier: plantCoverage requires it, coverageOf reads it.
 *  - 98: a grow adds no plant (peakPlants is unchanged) but adds an attacker (peakAttackers, at the next
 *    call or at once during a wave).
 *  - 99: stats.dewCommitted is never lowered. Dew taken back in the same calm (either undo) was never
 *    committed: the counter is only raised at a call, by what spentNow then holds, and during a wave.
 *  - 100: a rejected command changes no stat: a refused drop is not a bonus used.
 *  - 101: what is done in a calm and undone in the same calm never counts. Selling a plant with
 *    spentBefore === 0 is not an uprooting. Taking back this calm's grow or upgrade from an older plant
 *    is not one either, commits no dew and leaves the peaks alone (they are read at the call). Only a
 *    sale of a plant with spentBefore > 0 and nothing left to undo is an uprooting.
 *  - 102: a rush is counted when the call is carried out.
 *  - 115: an insect appears with hp = maxHp = def.hp * hpScale of its wave and keeps that maximum for
 *    life. A wave without the field is unchanged to the last bit.
 *  - 116: nothing else on the insect is scaled: bounty, bites, armour, speed, and what hurts it.
 *  - 118: with two waves on the field each insect keeps the scale of its own wave. `toughest` compares
 *    maxHp, so a small species of a heavily scaled wave can rank above a big one of a plain wave.
 *  - 119: dew per kill and per wave does not grow with hpScale.
 *  - 120: the entries of stats.damageBySource add up to the hp insects actually lost; overkill is in none.
 *  - 121: stats.damageByPlant counts what got through armour (dealt), not what armour stopped.
 *  - 97: an insect a burr took to 0 earlier in step c is not removed when a later insect's bite loses
 *    the level on that tick: it stays listed, uncounted.
 *  - 123: stats.hpLeaked is the hp an insect had when it bit; a burr's damage on the arrival tick is not
 *    applied (47), so it is the hp before that.
 *  - 124: a burr that wears off on the tick its host dies drops in step c, whether or not that last
 *    stretch killed the host; in step h the dead host carries no burr, so nothing hops.
 *  - 125: from step g of the tick its burr wore off, an insect is a target again for every burr plant
 *    whose band holds it, the one that burred it before included, and the new burr is whole.
 *  - 126: an insect that received a hop is burred: no burr plant targets it until that burr wears off
 *    or the insect dies.
 *  - 127: burr damage is credited to stats.damageByPlant under insect.burrKind, the kind that stuck it,
 *    also after a hop and after that plant was upgraded.
 *  - 128: with maxTargets a burst hits only that many insects, the first in the order of 92; the rest of
 *    the crowd inside the splash is untouched. Without it everyone inside is hit.
 *  - 129: the cap counts heads and nothing else: an armoured insect near the impact point takes a place
 *    like any other, and each insect hit is judged for armour and limp on its own (48, 49).
 *  - 130: the cap is copied onto the Shot at launch with the other numbers, so an upgrade while the pod
 *    flies changes nothing. Who is nearest is judged when it lands.
 *  - 131 to 135: the undo, as written under sell. One step back to the last call, however much was done
 *    (131); the second press is a sale and an uprooting (132); a plant placed in this calm is simply
 *    sold in full (133); spending made during a wave is never undone (134); the plant never leaves its
 *    cell, so the route and gridVersion do not change (135).
 *  - 5: unslowable is immune to sap and mud, and only to those: it is burned, sprayed, struck, burred,
 *    healed and hit like anyone.
 *  - 31: heal comes after a strike (command step) and the burr (c), before spray and fire (e), shots
 *    (f) and plants (g); it is capped at maxHp, so an unhurt insect gains nothing in advance.
 *  - 32, 33: heal does not put out fire, clear spray or take off a burr; they simply add and subtract.
 *  - 34: limping is judged at every hit, so healing above the share ends it.
 *  - 35: a dead insect is not healed back, and a dead healer heals nobody.
 *  - 36: healers act strongest first; an insect mended by one is passed over by the rest in that tick,
 *    so nobody is healed twice as fast. A healer never heals itself; two healers heal each other.
 *  - 111: a healer mends at most maxTargets insects a tick, the most hurt in reach; an unhurt insect
 *    never takes a place; healedBy names the one healer that mended an insect this tick.
 *  - 112: two healers over one crowd: the stronger picks first, the weaker its own most hurt among
 *    those left; together they mend up to the sum of their caps.
 *  - 113: most hurt is hp missing, not the share missing, judged per healer on the hp as it finds it.
 *  - 114: what a healer restores is not scaled by hpScale; the cap, the insect's maxHp, is.
 *  - 122: hp healed and taken again is damage again: dealt = hp spawned + stats.healed - hp leaked -
 *    hp still alive.
 *  - 56: the dash changes speed, never the route. dashRuns marks on a route exactly the straights a
 *    dasher walking it dashes.
 *  - 57: a mid-wave plant may swap in a way of equal length; the dasher follows the step rule from
 *    where it stands, its dash ends at the first centre where it turns and a new one starts wherever
 *    it next sees minCells - 1 steps dead ahead.
 *  - 58: a dasher's snip, burrs and bites are its own; it is only faster.
 *  - 95: the dash test runs once at the entrance centre; 'spawned' comes first, then 'dashStarted'.
 *  - 96: no 'dashEnded' on arrival, on death or at the end of the level.
 *  - 59, 78: any kill lets off a stench (a plant, spray, fire, a burr, a strike); a bite never does.
 *  - 76, 77: a stench never wilts a wall; it wilts a rooting attacker like any, both timers running.
 *  - 79: burrs already out are untouched by the wilt, rooting or upgrade of the plant that stuck them;
 *    a wilted or rooting plant sticks no new ones.
 *  - 72, 73: a rooting attacker can be snipped (both timers run), and so can a Gumweed, which then
 *    slows nobody.
 *  - 74: several snippers beside one plant on one tick act in id order: the first raises the wilt and
 *    sends 'wilted', the others spend their snip without an event.
 *  - 75, 108: which plants a snipper cuts is a function of its way and its count: snipTargets lists
 *    them along the burrow's route from a fresh count, and along a walker's own way (walkerWay) from
 *    its own snipWait. A plant placed or grown mid-wave moves the marks of every snipper it concerns
 *    at once; the tea does not move them.
 *
 * STARS. evaluateStars(world) is pure and reads only the world: win = phase === 'won'; crisp = win &&
 * bites >= level.crispBites; dare = win && the level has a Dare && the Dare holds on world.stats.
 * dareStatus(world) is pure, for the HUD, and null when the level has no Dare:
 *
 *    Dare                       value                                         limit   broken when
 *    maxPlants                  max(stats.peakPlants, plants.length)          count   peakPlants > count
 *    maxPlants, attackersOnly   max(stats.peakAttackers, attackers standing)  count   peakAttackers > count
 *    maxBonuses                 stats.bonusUses[i] for its bonus (i = index   count   value > count
 *                               in level.bonuses), stats.bonusesUsed without
 *    neverSell                  stats.plantsUprooted                          0       value > 0
 *    maxDew                     stats.dewCommitted + every plant's spentNow   amount  dewCommitted > amount
 *    minRushes                  stats.rushes                                  count   rushes + max(0,
 *                                                                                     waves.length - 1 -
 *                                                                                     wave) < count
 *
 * For minRushes, waves.length - 1 - wave is the number of rushes still possible: every wave not yet
 * started except, in calm, the one the next call starts. Each calm uses one up, so the Dare breaks at
 * the moment a calm begins with too few waves left, never because one rush window was missed while
 * enough remain. State: 'broken' when the row says so or the phase is 'lost'; else 'earned' when the
 * phase is 'won'; else 'open'. In calm a value may exceed its limit while the state is still 'open':
 * the Dare breaks only at the call.
 *
 * wouldBreakDare(world, command) is pure, for the HUD's warning marks: true when the Dare is 'open' now
 * and would be 'broken' once a command like this one has been carried out. For place and bonus the cell
 * is not looked at and the command need not be acceptable (a tray slot has no cell): x and y may be
 * anything, and dew, charges, the cooldown and the phase of a drop play no part.
 *
 *    command   besides an open Dare             it breaks when
 *    place     the plant is in the tray         during a wave only. maxPlants: plants.length + 1 > count;
 *                                               with attackersOnly: the plant is an attacker and
 *                                               attackers standing + 1 > count. maxDew: dewCommitted +
 *                                               tiers[0].cost > amount
 *    bonus     the bonus is in the tray         maxBonuses naming this bonus: bonusUses[i] + 1 > count;
 *                                               naming none: bonusesUsed + 1 > count
 *    grow      checkGrow(...).ok                during a wave only. maxPlants with attackersOnly:
 *                                               attackers standing + 1 > count. maxDew: dewCommitted +
 *                                               cost > amount
 *    upgrade   checkUpgrade(...).ok             during a wave only. maxDew: dewCommitted + cost > amount
 *    sell      checkSell(...).ok, not an undo   neverSell: the plant has spentBefore > 0
 *    call      checkCall(...).ok, from calm     maxPlants: plants.length > count (attackers standing,
 *                                               with attackersOnly). maxDew: dewCommitted + every
 *                                               plant's spentNow > amount
 *
 * Every other pairing is false. In calm a place, grow or upgrade never breaks a Dare (nothing is
 * committed until the call; the call's own mark warns). An undo never breaks a Dare. No command breaks
 * minRushes: a calm does. A rush breaks nothing. The mark never blocks the command.
 *
 * ARRIVALS (never read by step or createWorld). arrivalStops(level, defs) lists what a level contains,
 * each with its stop (0 = before the first calm, n >= 1 = before the wave with index n);
 * levelContents is the same without the stops; arrivalKey(a) is the key a save remembers
 * ("plant:lancegrass", "feature:rush"); levelLabel(levels, id) is "1-3", the level's area and then its
 * place among the levels of that area in the order given, '' for an unknown id.
 *  - A level contains every plant and every bonus of its tray, every species its waves send, and the
 *    features it uses: paving (a '=' cell), tier2 (maxTier >= 2), tier3 (maxTier === 3), rush
 *    (allowRush). An absent maxTier contains neither tier feature.
 *  - Stops: a plant, a bonus, paving, tier2 and tier3 have stop 0; a species has the index of the first
 *    wave that sends it; rush has stop 1.
 *  - Order: the level's own `arrivals` first, as listed (those it does not contain are skipped); then
 *    the rest by tray order (plants, then bonuses), wave order (within a wave by group), then the
 *    features in the order paving, tier2, tier3, rush. Each key appears once.
 *
 * VALIDATION. Both functions return a list of problems, empty when sound.
 * validateDefs(defs) is run by the data tests and the balance harness; createWorld does not call it. It
 * refuses: a table key that is not its def's id; a plant with no tier or more than three; tiers of
 * different attack kinds on one plant; a tier cost that is not a whole number >= 1; a wall with more
 * than one tier or an attack other than 'none'; a plant that is no wall and has the attack 'none'; an
 * attacker whose first tier does not cost more than a wall's; a line whose range or maxTargets is not a
 * whole number >= 1; a ring whose targets is not a whole number >= 1; maxTargets or targets above 99;
 * an interval <= 0; a line, ring or shot damage < 1 (so `blocked` is never negative); a slow radius <= 0
 * or a factor outside [0.1, 1]; a shot whose minRange < 0, maxRange is not above minRange, splash < 0,
 * travel < 0 or limp < 1, a shot with the target 'fullest' or a travel time above 0 and no splash above
 * 0, a shot maxTargets that is not a whole number in 1..99 or is given without a splash above 0; a burr
 * whose range <= 0, perCell <= 0, targets is not a whole number in 1..99, hops is not a whole number
 * >= 0, or cells is given and <= 0; a range, maxRange or slow radius above 12; an insect with hp <= 0
 * or speed <= 0, bites or bounty not a whole number >= 0, or armour < 0; a cloud with radius <= 0, a
 * duration <= 0 or dps < 0; a burn whose cells is not a whole number >= 1, with a duration <= 0,
 * dps < 0, ablazeDuration < 0 or ablazeDps < 0; any duration, interval or travel time above 600
 * seconds; rules with sellRefund outside [0, 1], waveClearBase, waveClearPerWave, rushBonus or
 * jarPerWave not a whole number >= 0, jarFull not a whole number >= 1, midWaveDetourCap < 0,
 * rootingSeconds or bonusCooldownSeconds outside [0, 600], limpShare outside (0, 1], or
 * burrHopRadius < 0. And for slice 2: an insect with two abilities of one kind; a snip whose duration
 * is <= 0 or every is not a whole number >= 1; a stench whose radius or duration is <= 0; a heal whose
 * radius or perSecond is <= 0 or maxTargets is not a whole number in 1..99; a dash whose minCells is
 * not a whole number >= 2 or speed is <= 0; a mud whose size is not an odd whole number in 1..9,
 * duration <= 0 or factor outside [0.1, 1]; a haste whose duration is <= 0 or rate outside (1, 10]; a
 * strike whose radius or damage is <= 0 or target is not nearest, toughest or weakest. Their
 * durations are held to the 600 seconds of every other. Last, an insect speed or a dash speed of 30
 * cells a second or more, half a cell a tick (decided in the repair of slice 2; rules.md section 7 does
 * not list it). A snipper moves on the tick it appears, before step d looks beside it, so only a first
 * move short of the half-way point leaves it in its burrow cell, where snipTargets starts; and a move of
 * less than a cell changes its cell at most once, so it counts and looks beside every cell it enters.
 * Faster, the marks of row 75 would lie. A dasher may charge from its first tick, so its dash speed is
 * held to the same.
 * validateLevel(level, defs) holds only what createWorld and step cannot run without, and createWorld
 * throws on any problem it lists: the grid's form (with '='); known plant, bonus and insect ids, none
 * offered twice; whole counts; entrance indices in range; the apple and every entrance on soil or
 * paving, and every entrance reaching the apple; maxTier, when given, 1, 2 or 3; a wave's hpScale, when
 * given, a finite number above 0; crispBites a whole number >= 1 (it is not held to appleBites: above
 * it the star simply cannot be earned); a Dare, when given, well formed: a kind the sim knows, count /
 * amount whole numbers >= 0, and maxBonuses.bonus, when given, in the tray. Whether a Dare can be
 * earned is not a matter of form.
 *
 * Determinism: only + - * / Math.sqrt, Math.floor, Math.min/max and the Rng. No Math.random, no
 * Math.sin/cos/pow, no Date, no iteration over object key order that could vary (world.charges and
 * stats.damageBySource are only ever read by key; stats.bonusUses and stats.damageByPlant are arrays in
 * tray order). Segment cells and line of sight are whole-number arithmetic; bands, splashes and hops
 * compare squared distances. Formulas are evaluated exactly as written, left to right: def.speed * slow
 * * TICK_DT (dash.speed * slow * TICK_DT while dashing) multiplies in that order, a heal adds
 * perSecond * TICK_DT, burr damage is burr * d, a limp hit is damage * limp before the
 * armour is taken off, and spawn hp is def.hp * hpScale, one multiplication, and not even that when the
 * wave has no scale.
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
 *  - 'insect': an insect holds both its `from` and its `to` cell for the whole step, also once its
 *    centre has crossed into `to`.
 *  - 'reroutes' covers the insects on the field and the ones still due: while a burrow has a spawn
 *    pending, the way from it may not grow. Once a wave has finished spawning, a plant behind the last
 *    walker may lengthen the way from the burrow again (nobody is left to be delayed by it).
 *  - Ids: World carries no counters of its own, so ids come from stats that only grow. A plant's id is
 *    stats.plantsPlaced at planting, an insect's is stats.spawned at its spawn, a zone's is
 *    stats.bonusesUsed at the drop. Anything that edits world.stats by hand breaks this.
 *  - The dead: an insect at hp <= 0 stays listed until step h of the same tick. deathBy is the first
 *    blow that brought it to 0 (within step e the cloud is applied before the fire) and is null on every
 *    listed insect between ticks, with one exception: a strike hurts in the command step and a burr in
 *    step c, before the one step where a losing bite can end a tick early, so a lost world may list
 *    insects a strike or a burr killed (hp <= 0, deathBy 'strike' or 'burr'; rows 60, 97). The game is
 *    over then and nothing reads them.
 *  - Burr damage lands in step c after the move, before the zones of step e, so a host the burr killed
 *    takes no cloud or fire that tick and is not counted twice.
 *  - Line attacks: an insect is in an arm when the cell holding its centre (insect.cell) is. "Nearest the
 *    plant" is the squared distance between centres, ties to the lower insect id. `reach` is the largest
 *    number of cells along the arm between the plant and the cell of an insect it hit.
 *  - Ring attacks: `toughest` is the highest maxHp, then the smallest distance left, then the lower
 *    insect id; on a level without a scaled wave that is the order of the species' hp. The 'attack'
 *    event of a ring has arm -1 and reach 0.
 *  - Slows are computed from where insects stand before they move in that tick.
 *  - Rooting and cooldown run down before the attack check, so a plant placed, grown or upgraded
 *    mid-wave on tick T first attacks in the battle of tick T + ROOTING - 1 and first slows on tick
 *    T + ROOTING, where ROOTING = secondsToTicks(rules.rootingSeconds).
 *  - A grow and an upgrade follow the money rule of a placement: the cost goes to spentNow in calm and
 *    to spentBefore during a wave. Each resets the plant's cooldown and bornTick and never bumps
 *    gridVersion. An undo does the same to cooldown and bornTick.
 *  - Checks that fail before a number is known report 0. BonusCheck: 'over', 'tray' and 'bounds' report
 *    radius 0, cells, plants and cured empty and insect -1; every later reason carries the full shape.
 *    GrowCheck.cost: 0 for every reason but 'dew'. SellCheck: refund is 0 for every reason but 'wave';
 *    undo is false and becomes is null for every refusal. UpgradeCheck: 'over', 'bounds' and 'empty'
 *    report cost 0 and tier 0; 'top' reports cost 0 and the current tier; 'cap' and 'dew' report the
 *    real cost and tier + 1.
 *  - stats.dewEarned counts bounties, wave bonuses and rush bonuses; stats.dewSpent counts placements,
 *    grows and upgrades minus refunds, so dew === startDew + dewEarned - dewSpent at all times.
 *  - A bite that empties the apple ends the battle tick there (insects later in the list do not move,
 *    steps d to i are skipped) but the tick counter still advances by one. stats.peakInsects is not
 *    raised on that tick.
 *  - A wave emptied by a leak is cleared and paid like one emptied by a kill. Waves cleared on the same
 *    tick are handled in index order and the jar may pour between them. 'waveCleared'.jar is the amount
 *    actually added (less than rules.jarPerWave when the jar hit its cap).
 *  - The jar is checked in step i of every battle tick, not only on a clear, so a full jar pours on the
 *    tick a bonus is used and frees a slot. A bonus offered with 0 charges has no room, ever.
 *  - The bonus cooldown and each zone's ttl run down once per battle tick, at the end of step e. A zone
 *    dropped on tick T therefore already hurts on tick T and lasts exactly its duration.
 *  - BonusCheck / Zone / 'bonusUsed' x, y are always the centre of the drop cell, the command's (x, y),
 *    also for a burn that snapped to another cell: cells[0] says where the fire starts. The shape
 *    (radius, cells) is filled in for the reasons 'calm', 'charges' and 'cooldown' too, so the UI can
 *    preview a drop it cannot make yet; 'over', 'tray' and 'bounds' come before the shape is known and
 *    report radius 0 and no cells.
 *  - 'target' never refuses a burn on a sound level (the apple cell is always walkable). It is an
 *    everyday refusal of the other effects: mud with no walkable cell in its square, a haste with no plant
 *    on the drop cell or none that would gain, a strike with nobody in reach.
 *  - A strike's 'nearest' is measured from the centre of the drop cell, because a command names a cell.
 *  - The dead hold no cell: a strike is the one thing that kills in the command step, so a later command
 *    of the same list may find a corpse listed. The place reasons 'insect', 'blocks' and 'reroutes' and
 *    every insect a check names look at live insects only.
 *  - Ablaze damage uses the largest ablazeDps among the burn bonuses the level offers, and counts as
 *    fire: inFire is true on a tick with burning-cell or ablaze damage.
 *  - A 'rejected' event carries the command's own x and y; for a call x = y = -1.
 *  - The aura of a slow plant is a circle on insect centres, while its coverage preview lists cells by
 *    their centres: an insect walking through a corner cell of the preview is inside the circle for
 *    only part of that cell. It is the one shape where preview and effect differ.
 *  - An undo is the sell command, not a command of its own. The plant remembers what spentBefore paid
 *    for (kindBefore, tierBefore), not a history: one undo returns to the last call.
 *  - wouldBreakDare never looks at a cell for place and bonus: the answer never depended on one, and a
 *    tray slot has none to give.
 *  - hashWorld covers all gameplay state: ids, gridVersion, the grid (walkable, plantAt, flow); of a
 *    plant also tier, kindBefore, tierBefore, rootingTotal, wilt, haste and hasteRate, and its cooldown
 *    as a real number (a haste whose rate is not whole leaves a fraction in it); of an insect also
 *    dashing, snipWait and maxHp (with hpScale it
 *    no longer follows from the kind, and `toughest` reads it across ticks); the counters ids are
 *    derived from (plantsPlaced, spawned, bonusesUsed) and kills and leaks; the counters the stars read
 *    (rushes, plantsUprooted, peakPlants, peakAttackers, dewCommitted, bonusUses in array order,
 *    wavesCleared) and upgrades, so two runs with the same hash earn the same stars; and the tuning
 *    counters (damageBySource as its five numbers in the order plant, spray, fire, burr, strike, each
 *    read by name; damageByPlant in array order; healed; hpLeaked; shotsFired; shotsWasted;
 *    peakInsects); every shot in
 *    the air, every field, in list order; and of an insect its burr (burr, burrHops, burrLeft, and
 *    burrKind as its index in the plant order, -1 for none). The damage totals are sums of real numbers
 *    made in the fixed order of the tick, so they are as reproducible as hp itself. Left out: the level
 *    itself (terrain, apple, entrances, seed) and the defs, so hashes compare worlds of one level played
 *    by one set of definitions; routes, which follow from flow; events; the three money and sale tallies
 *    (dewEarned, dewSpent, plantsSold); the fields that only draw (a plant's wiltTotal and hasteTotal,
 *    an insect's burrTotal, which draws the burr as it wears); and the insect fields nothing reads
 *    across a tick (inSpray, inFire, healedBy, which step d sets afresh, and deathBy, which is null
 *    between ticks on every listed insect of a game still going).
 *  - The sight memo: which cells a shot or burr plant covers is worked out once and kept per plant
 *    object (a WeakMap, so a clone or another world never reads it), until the grid version, the
 *    plant's kind or its tier changes. It is not world state: throwing it away at any moment of a game
 *    (shots.ts forgetReach) changes no event, no hash and no result, only the time the next attacks take.
 *    The battle reads exactly what plantCoverage returns.
 *  - The snip preview follows a snipper's own way, not the burrow's route: a walker's cuts are
 *    snipTargets along walkerWay from its snipWait. Snips can be previewed because they depend on no
 *    time: the count is in cells entered, not ticks, so slows, mud, haste and a dash never move a cut.
 *    A snipper counts the cells it enters at the moment its cell changes (progress crosses 0.5), and it
 *    snips in step d at the cell it then stands in. The one case the preview cannot see: an attacker
 *    placed beside a ready snipper's cell is marked at index 0, but if the snipper's cell changes in
 *    step c of that very tick it snips from the new cell (the place command lands first, the move
 *    comes before the snip).
 *  - walkerWay is [] when the blocked cell is the walker's `from` or `to`: such a placement is refused
 *    ('insect'), and a way through a plant would be no way. The blocked flow field it traces is worked
 *    out once per world, grid version and blocked cell (a WeakMap on the world, so a clone or another
 *    world never reads it), not once per walker; like the sight memo it is no world state.
 *  - A straight is counted in cells, the one the dasher stands on included: minCells - 1 steps dead
 *    ahead, each one step closer to the apple. The dash test runs only at cell centres (and at the
 *    entrance as the insect appears), never between them, so a plant that changes the way mid-stretch
 *    is felt at the next centre. dashRuns lets two straights share their corner cell, since the test
 *    at that centre ends one dash and may start the next; a straight may end on the apple.
 *  - The heal cap is per healer: each healer mends up to its own maxTargets, so the threads the field
 *    draws from one healer never exceed it. Who is most hurt is judged per healer as it acts, so two
 *    healers never mend one insect twice in a tick.
 *  - A strike is resolved in the command step, before step a, so a strike on the tick a healer acts is
 *    healed in step d of that same tick (row 31), and an insect it kills is removed in step h with its
 *    stench and its burr hop.
 *  - cloneWorld copies stats with its bonusUses and damageByPlant arrays and its damageBySource object,
 *    and every array inside an event (targets, cells): a clone shares nothing mutable with its original
 *    but the level and the defs.
 *  - A command whose type the sim does not know is ignored without an event, in every phase: it is not
 *    rejected with 'over' either.
 *  - plantCoverage of an id that is no plant is empty, like a cell outside the field.
 *  - Input outside the types is not supported: a commands list that is not an array of objects, or a
 *    coordinate that is not a number (a BigInt, say), may throw, and a throw from inside step() leaves
 *    the commands before it applied and the tick not advanced. Numbers of any value (NaN, infinities,
 *    fractions) and unknown ids are always refused cleanly.
 *  - Plant, insect, bonus and rule numbers are read from world.defs whenever they are needed, never
 *    copied or cached. DEFS holds the very objects src/data exports, so a balance harness may change
 *    them in place between (not during) games and the next world sees it.
 *  - nextWavePreview returns the level's own wave (its groups, and its hpScale when it has one): in calm
 *    level.waves[world.wave], during a wave level.waves[world.wave + 1], null when the level is over or
 *    no wave is left. It is a preview, not a permission, and the object is the level's own: read it, do
 *    not change it.
 *  - attackOf(defs, plant, tier) is the attack a plant of that kind and tier fights with, null for an
 *    unknown kind or tier. topTier(world, plant) is min(tiers.length, level.maxTier ?? 3): the highest
 *    tier that plant can reach on this level.
 */
export { abilityOf, snipTargets, walkerWay } from './abilities.ts'
export { arrivalKey, arrivalStops, levelContents, levelLabel } from './arrivals.ts'
export { isLimping } from './hits.ts'
export { checkBonus } from './bonuses.ts'
export { dashRuns, segmentCells } from './grid.ts'
export {
  attackOf,
  checkGrow,
  checkPlace,
  checkSell,
  checkUpgrade,
  coverageOf,
  plantBand,
  plantCoverage,
  sightLost,
  topTier,
} from './placement.ts'
export { dareStatus, evaluateStars, wouldBreakDare } from './stars.ts'
export { step } from './step.ts'
export { validateDefs } from './validate.ts'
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
