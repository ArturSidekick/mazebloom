/**
 * The campaign's authoring policy: what every shipped level, area and tutorial must hold beyond what the
 * sim needs to run (levels.md, section 6). The sim never calls this, so fixture and fuzz levels are free
 * of it; the data tests and `npm run balance` run it with all five arguments:
 *
 *   validateCampaign(LEVELS, AREAS, DEFS, CAMPAIGN, TAUGHT)
 *
 * What a level contains, and the stop each of its cards falls on, is read through the sim's own
 * `arrivalStops`, the function the shell shows its cards by, so the validator and the shell cannot
 * disagree. Headless and pure, under the sim's rules.
 *
 * One addition to the rules of levels.md, section 6, where they are silent: a key a level lists twice in
 * its `arrivals` is refused (`lists <key> twice`) and counted once at its stop, as the shell shows it.
 */
import { arrivalKey, arrivalStops, validateDefs, validateLevel } from '../sim/index.ts'
import type { AreaDef, Arrival, CampaignRules, GameDefs, LevelDef } from '../sim/types.ts'
import { CAMPAIGN } from './rules.ts'

/** Level id -> the arrival keys its tutorial teaches (TAUGHT of levels.ts). */
type Taught = Readonly<Record<string, readonly string[]>>

/** Win, Crisp and Dare: the most stars one level holds. */
const STARS_PER_LEVEL = 3

/** The most of a level's own arrivals one stop may show as full cards. */
const CARDS_PER_STOP = 2

function isWhole(n: number): boolean {
  return Math.floor(n) === n
}

/** The cards that belong to the shell: no level may list them as its own. */
function isShellOwn(a: Arrival): boolean {
  return a.kind === 'feature' && a.id === 'stars'
}

/** An abstention asks the player not to use a thing at all; a limit asks for less of it. */
function isAbstention(level: LevelDef): boolean {
  return level.dare?.kind === 'maxBonuses' || level.dare?.kind === 'neverSell'
}

/** The tray, the tier cap, the Dare, the Crisp, the waves' hp, the burrows and the bed of one level. */
function levelProblems(level: LevelDef, defs: GameDefs, rules: CampaignRules): string[] {
  const out: string[] = []
  if (level.plants.length > rules.trayPlants) out.push(`more than ${rules.trayPlants} plants in the tray`)
  if (level.bonuses.length > rules.trayBonuses) out.push(`more than ${rules.trayBonuses} bonuses in the tray`)
  // An unknown id is validateLevel's to name; here it is only not a wall.
  if (!level.plants.some((id) => Object.hasOwn(defs.plants, id) && defs.plants[id].wall)) {
    out.push('no wall in the tray')
  }
  if (level.maxTier === undefined) out.push('no maxTier')
  if (level.dare === undefined) out.push('no Dare')
  // The sim allows it (a test level with a small apple need not restate its Crisp); a campaign may not.
  if (level.crispBites > level.appleBites) out.push('Crisp asks for more bites than the apple has')
  // Campaign waves are tuned by who comes and how many; the scale is for endless and the harness.
  if (level.waves.some((wave) => wave.hpScale !== undefined)) out.push('a campaign wave has an hpScale')
  // The renderer has one trail style per burrow.
  if (level.entrances.length > rules.entrances) out.push(`more than ${rules.entrances} burrows`)
  const long = Math.max(level.cols, level.rows)
  const short = Math.min(level.cols, level.rows)
  if (long > rules.longSide || short > rules.shortSide) {
    out.push(`the bed is larger than ${rules.longSide} x ${rules.shortSide}`)
  }
  const dare = level.dare
  if (dare?.kind === 'minRushes') {
    if (!level.allowRush) out.push('minRushes without allowRush')
    else if (!(isWhole(dare.count) && dare.count >= 1 && dare.count <= level.waves.length - 1)) {
      out.push(`minRushes count ${dare.count} is not a whole number in 1..${level.waves.length - 1}`)
    }
  }
  return out
}

/**
 * A level's own arrivals against what it contains, what its tutorial teaches and what the levels before
 * it introduced. `introduced` holds the keys of the levels before; this level's own are added to it.
 */
function arrivalProblems(
  level: LevelDef,
  defs: GameDefs,
  taughtHere: readonly string[],
  introduced: Set<string>,
): string[] {
  const out: string[] = []
  const stops = arrivalStops(level, defs)
  const stopOf = new Map(stops.map((entry) => [arrivalKey(entry.arrival), entry.stop]))
  const own = new Set<string>()
  const doubled = new Set<string>()
  for (const arrival of level.arrivals ?? []) {
    const key = arrivalKey(arrival)
    // The shell shows one card per key, so a key listed twice is counted once at its stop; it is
    // refused here (once, however often it repeats), so that `npm run balance` catches it too.
    if (own.has(key)) {
      if (!doubled.has(key)) out.push(`lists ${key} twice`)
      doubled.add(key)
    } else if (isShellOwn(arrival)) out.push(`${key} belongs to the shell`)
    else if (!stopOf.has(key)) out.push(`lists ${key} but does not contain it`)
    own.add(key)
    introduced.add(key)
  }
  // A stop counts once however it is reached (a calm or a rush); a tutorial's keys show no card.
  const perStop = new Map<number, number>()
  for (const key of own) {
    const stop = stopOf.get(key)
    if (stop !== undefined && !taughtHere.includes(key)) perStop.set(stop, (perStop.get(stop) ?? 0) + 1)
  }
  for (const [stop, count] of perStop) {
    if (count > CARDS_PER_STOP) out.push(`${count} of its arrivals fall on stop ${stop}`)
  }
  for (const key of stopOf.keys()) {
    if (!introduced.has(key)) out.push(`contains ${key}, which no level up to it introduces`)
  }
  for (const key of taughtHere) {
    if (!stopOf.has(key)) out.push(`its tutorial teaches ${key}, which the level does not contain`)
  }
  return out
}

/** The areas: numbering, how they open, and how many levels each holds. */
function areaProblems(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  rules: CampaignRules,
): string[] {
  const out: string[] = []
  areas.forEach((area, i) => {
    const at = `area ${area.number}`
    if (area.number !== i + 1) out.push(`${at}: areas are numbered 1..n in order`)
    if (i === 0 && (area.starsToOpen !== 0 || area.winsToOpen !== 0)) {
      out.push(`${at}: the first area is open from the start`)
    }
    const prior = areas[i - 1]
    if (prior !== undefined && !(area.starsToOpen > prior.starsToOpen)) {
      out.push(`${at}: the star total must rise`)
    }
    if (!(isWhole(area.winsToOpen) && area.winsToOpen >= 0 && area.winsToOpen <= rules.areaLevels)) {
      out.push(`${at}: winsToOpen is not a whole number in 0..${rules.areaLevels}`)
    }
    const before = levels.filter((level) => level.area < area.number).length
    if (area.starsToOpen > STARS_PER_LEVEL * before) {
      out.push(`${at}: asks for more stars than the levels before it hold`)
    }
    const own = levels.filter((level) => level.area === area.number).length
    if (own === 0) out.push(`${at}: has no level`)
    if (own > rules.areaLevels) out.push(`${at}: holds more than ${rules.areaLevels} levels`)
  })
  return out
}

/**
 * Every mud bonus against every tier of every slow plant: mud must slow harder than any sap, or a Watering
 * Can dropped inside a Gumweed's aura adds nothing (slows never stack: the strongest applies). Judged on
 * the definitions, not per level, so a tray that pairs them later cannot be the first to find out.
 */
function mudProblems(defs: GameDefs): string[] {
  const out: string[] = []
  for (const bonus of Object.values(defs.bonuses)) {
    const effect = bonus.effect
    if (effect.kind !== 'mud') continue
    for (const plant of Object.values(defs.plants)) {
      plant.tiers.forEach((tier, t) => {
        if (tier.attack.kind === 'slow' && !(effect.factor < tier.attack.factor)) {
          out.push(`bonus ${bonus.id}: its mud is no slower than the sap of ${plant.id} tier ${t + 1}`)
        }
      })
    }
  }
  return out
}

/**
 * Authoring policy for the shipped campaign (levels.md, section 6). Empty = sound. Runs validateDefs
 * once and validateLevel on every level, then the campaign's own rules. Never throws, whatever it is
 * given: a broken level is named, not tripped over.
 */
export function validateCampaign(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  defs: GameDefs,
  rules: CampaignRules = CAMPAIGN,
  taught: Taught = {},
): string[] {
  const out = validateDefs(defs).map((problem) => `defs: ${problem}`)
  for (const level of levels) {
    for (const problem of validateLevel(level, defs)) out.push(`level ${level.id}: ${problem}`)
  }

  const ids = new Set<string>()
  const introduced = new Set<string>()
  const abstentions = new Map<number, number>()
  for (const level of levels) {
    const at = `level ${level.id}`
    if (ids.has(level.id)) out.push(`${at}: two levels have this id`)
    ids.add(level.id)
    if (!areas.some((area) => area.number === level.area))
      out.push(`${at}: area ${level.area} does not exist`)
    for (const problem of levelProblems(level, defs, rules)) out.push(`${at}: ${problem}`)
    const taughtHere = Object.hasOwn(taught, level.id) ? (taught[level.id] ?? []) : []
    for (const problem of arrivalProblems(level, defs, taughtHere, introduced)) out.push(`${at}: ${problem}`)
    if (isAbstention(level)) abstentions.set(level.area, (abstentions.get(level.area) ?? 0) + 1)
  }
  for (const id of Object.keys(taught)) {
    if (!ids.has(id)) out.push(`taught: no level ${id}`)
  }
  for (const [area, count] of abstentions) {
    if (count > rules.abstentionsPerArea) {
      out.push(`area ${area}: ${count} abstention Dares, at most ${rules.abstentionsPerArea}`)
    }
  }
  out.push(...areaProblems(levels, areas, rules))
  out.push(...mudProblems(defs))
  return out
}

/**
 * What the release finish line adds to validateCampaign: every area listed holds exactly
 * rules.areaLevels levels. A campaign under construction passes validateCampaign with fewer; this is
 * asked for v1.0.0 only (`npm run release:check`; until that lands, its data test is its one caller).
 */
export function validateRelease(
  levels: readonly LevelDef[],
  areas: readonly AreaDef[],
  rules: CampaignRules = CAMPAIGN,
): string[] {
  const out: string[] = []
  for (const area of areas) {
    const own = levels.filter((level) => level.area === area.number).length
    if (own !== rules.areaLevels) {
      out.push(`area ${area.number}: holds ${own} levels, a release holds ${rules.areaLevels}`)
    }
  }
  return out
}
