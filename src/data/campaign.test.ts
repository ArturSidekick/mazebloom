/**
 * CAMPAIGN tests of the campaign's authoring policy (levels.md, section 6) on the shipping data. Every
 * expectation is derived from LEVELS, AREAS, DEFS, CAMPAIGN and TAUGHT: each refusal is shown on a copy
 * of the shipping campaign broken in one place, so a retune never costs a round of test repair here.
 * A few copies add a level to the last area or move the last level into a new one; when a later slice
 * fills that area (or leaves one level in it) such a copy breaks a second rule, and the test is adjusted.
 */
import { describe, expect, it } from 'vitest'
import { arrivalKey, arrivalStops, levelContents, validateDefs, validateLevel } from '../sim/index.ts'
import type { AreaDef, Arrival, BonusDef, CampaignRules, Dare, GameDefs, LevelDef } from '../sim/types.ts'
import { validateCampaign, validateRelease } from './campaign.ts'
import { DEFS } from './defs.ts'
import { AREAS, LEVELS, TAUGHT } from './levels.ts'
import { CAMPAIGN } from './rules.ts'

type Taught = Readonly<Record<string, readonly string[]>>

/** Win, Crisp and Dare: the most stars one level holds. */
const STARS_PER_LEVEL = 3
/** The most of a level's own arrivals one stop may show as full cards (the two-card rule). */
const CARDS_PER_STOP = 2

function levelAt(index: number, levels: readonly LevelDef[] = LEVELS): LevelDef {
  const level = levels[index]
  // (a guard, not an expect: it narrows the type, and its message names what is missing)
  if (!level) throw new Error(`the campaign has no level ${index + 1}`)
  return level
}

const FIRST = levelAt(0)
const LAST = levelAt(LEVELS.length - 1)
const LAST_AREA: AreaDef = (() => {
  const area = AREAS[AREAS.length - 1]
  if (!area) throw new Error('the campaign has no area')
  return area
})()
/** The number the next area would have. */
const NEXT_AREA = LAST_AREA.number + 1

/** The level a tutorial runs on, and the keys it teaches. */
const [TUTORIAL_ID, TUTORIAL_KEYS] = (() => {
  const entry = Object.entries(TAUGHT)[0]
  if (!entry) throw new Error('no level has a tutorial')
  return entry
})()

function check(
  levels: readonly LevelDef[] = LEVELS,
  areas: readonly AreaDef[] = AREAS,
  defs: GameDefs = DEFS,
  rules: CampaignRules = CAMPAIGN,
  taught: Taught = TAUGHT,
): string[] {
  return validateCampaign(levels, areas, defs, rules, taught)
}

/** The shipping campaign with the level at `index` changed. */
function withLevel(index: number, change: (level: LevelDef) => LevelDef): LevelDef[] {
  return LEVELS.map((level, i) => (i === index ? change(level) : level))
}

const lastIndex = LEVELS.length - 1

/**
 * The shipping campaign with one more area after the last, holding the last level: sound as it stands
 * (a test below says so), so each area rule is broken by one field of `patch`.
 */
function withNewArea(patch: Partial<AreaDef>): { levels: LevelDef[]; areas: AreaDef[]; area: AreaDef } {
  const area: AreaDef = {
    number: NEXT_AREA,
    name: 'Test Area',
    blurb: '',
    starsToOpen: LAST_AREA.starsToOpen + 1,
    winsToOpen: 0,
    ...patch,
  }
  const levels = withLevel(lastIndex, (level) => ({ ...level, area: area.number }))
  return { levels, areas: [...AREAS, area], area }
}

/**
 * `level` on an open bed of `cols` x `rows` soil: its burrows along the top row, the apple in the bottom
 * left corner. Nothing it contains changes, so only the bed rule can judge it differently.
 */
function withBed(level: LevelDef, cols: number, rows: number): LevelDef {
  return {
    ...level,
    cols,
    rows,
    terrain: Array.from({ length: rows }, () => '.'.repeat(cols)),
    entrances: level.entrances.map((_, i) => ({ x: i + 1, y: 0 })),
    apple: { x: 0, y: rows - 1 },
  }
}

/** An abstention Dare asks the player not to use a thing at all (levels.md, section 3). */
function isAbstention(level: LevelDef): boolean {
  return level.dare?.kind === 'maxBonuses' || level.dare?.kind === 'neverSell'
}

/** Every key a level could contain under DEFS: the candidates for "a thing this level lacks". */
function everyKey(): string[] {
  const keys: Arrival[] = [
    ...Object.values(DEFS.plants).map((p): Arrival => ({ kind: 'plant', id: p.id })),
    ...Object.values(DEFS.bonuses).map((b): Arrival => ({ kind: 'bonus', id: b.id })),
    ...Object.values(DEFS.insects).map((i): Arrival => ({ kind: 'insect', id: i.id })),
    { kind: 'feature', id: 'paving' },
    { kind: 'feature', id: 'tier2' },
    { kind: 'feature', id: 'tier3' },
    { kind: 'feature', id: 'rush' },
  ]
  return keys.map(arrivalKey)
}

/** Something the level does not contain, as an Arrival. */
function missingFrom(level: LevelDef): Arrival {
  const contained = new Set(levelContents(level, DEFS).map(arrivalKey))
  const key = everyKey().find((k) => !contained.has(k))
  if (key === undefined) throw new Error(`${level.id} contains everything there is`)
  const [kind, id] = key.split(':') as [Arrival['kind'], string]
  return { kind, id } as Arrival
}

/** The stop the rule gives a card (levels.md, section 4), worked out from the level itself. */
function ruleStop(level: LevelDef, arrival: Arrival): number {
  switch (arrival.kind) {
    case 'plant':
    case 'bonus':
      return 0
    case 'insect':
      return level.waves.findIndex((wave) => wave.groups.some((group) => group.insect === arrival.id))
    case 'feature':
      // the first wave cannot be rushed: the rush card waits for the second
      return arrival.id === 'rush' ? 1 : 0
  }
}

/** Per stop, how many of a level's own arrivals fall there, less those listed in `skip`. */
function ownPerStop(level: LevelDef, skip: readonly string[]): Map<number, number> {
  const counts = new Map<number, number>()
  for (const arrival of level.arrivals ?? []) {
    const key = arrivalKey(arrival)
    if (skip.includes(key)) continue
    const stop = ruleStop(level, arrival)
    counts.set(stop, (counts.get(stop) ?? 0) + 1)
  }
  return counts
}

describe('the shipping definitions and campaign are sound', () => {
  it('validateDefs(DEFS) is empty', () => {
    const problems = validateDefs(DEFS)
    expect(problems, problems.join('; ')).toEqual([])
  })

  it('validateCampaign(LEVELS, AREAS, DEFS, CAMPAIGN, TAUGHT) is empty', () => {
    const problems = validateCampaign(LEVELS, AREAS, DEFS, CAMPAIGN, TAUGHT)
    expect(problems, problems.join('; ')).toEqual([])
  })

  it('without TAUGHT the result is exactly the refusal of the tutorial level for its crowded stop', () => {
    // Without what the tutorial teaches, its own arrivals crowd a stop past the two-card rule.
    const expected: string[] = []
    for (const level of LEVELS) {
      for (const [stop, count] of ownPerStop(level, [])) {
        if (count > CARDS_PER_STOP)
          expected.push(`level ${level.id}: ${count} of its arrivals fall on stop ${stop}`)
      }
    }
    expect(expected.length, 'the tutorial level crowds a stop without TAUGHT').toBeGreaterThan(0)
    expect(validateCampaign(LEVELS, AREAS, DEFS, CAMPAIGN)).toEqual(expected)
    expect(validateCampaign(LEVELS, AREAS, DEFS)).toEqual(expected)
    // ... and that one refusal is of the first level, the one with the tutorial
    expect(expected.every((text) => text.startsWith(`level ${FIRST.id}:`))).toBe(true)
    expect(FIRST.id, 'the tutorial runs on the first level').toBe(TUTORIAL_ID)
  })

  it('the area helper of these tests makes a sound campaign before it breaks one', () => {
    const { levels, areas } = withNewArea({})
    expect(check(levels, areas)).toEqual([])
  })
})

describe('validateCampaign refuses, one rule at a time', () => {
  it('the definitions validateDefs refuses', () => {
    const wall = Object.values(DEFS.plants).find((p) => p.wall)
    if (!wall) throw new Error('the shipping plants have no wall')
    const plants = { ...DEFS.plants, [wall.id]: { ...wall, tiers: [...wall.tiers, ...wall.tiers] } }
    const defs: GameDefs = { ...DEFS, plants }
    const expected = validateDefs(defs).map((problem) => `defs: ${problem}`)
    expect(expected.length, 'a wall with two tiers is refused by validateDefs').toBeGreaterThan(0)
    expect(check(LEVELS, AREAS, defs)).toEqual(expect.arrayContaining(expected))
  })

  it.each([
    ['the first', 0],
    ['the last', lastIndex],
  ])('%s level, when validateLevel refuses it, named by its id', (_, index) => {
    const levels = withLevel(index, (level) => ({
      ...level,
      entrances: [{ x: level.cols, y: 0 }, ...level.entrances.slice(1)],
    }))
    const id = levelAt(index).id
    const expected = validateLevel(levelAt(index, levels), DEFS).map((problem) => `level ${id}: ${problem}`)
    expect(expected.length, 'an entrance off the field is refused by validateLevel').toBeGreaterThan(0)
    expect(check(levels)).toEqual(expect.arrayContaining(expected))
  })

  it('a tray with more plants than CAMPAIGN.trayPlants', () => {
    // Every shipping tray is within the limit, so the limit is lowered under the widest tray instead.
    const widest = Math.max(...LEVELS.map((level) => level.plants.length))
    const rules = { ...CAMPAIGN, trayPlants: widest - 1 }
    const expected = LEVELS.filter((level) => level.plants.length === widest).map(
      (level) => `level ${level.id}: more than ${rules.trayPlants} plants in the tray`,
    )
    expect(check(LEVELS, AREAS, DEFS, rules)).toEqual(expected)
  })

  it('a tray with more bonuses than CAMPAIGN.trayBonuses', () => {
    const widest = Math.max(...LEVELS.map((level) => level.bonuses.length))
    const rules = { ...CAMPAIGN, trayBonuses: widest - 1 }
    const expected = LEVELS.filter((level) => level.bonuses.length === widest).map(
      (level) => `level ${level.id}: more than ${rules.trayBonuses} bonuses in the tray`,
    )
    expect(check(LEVELS, AREAS, DEFS, rules)).toEqual(expected)
  })

  it('a tray without a wall', () => {
    const levels = withLevel(lastIndex, (level) => ({
      ...level,
      plants: level.plants.filter((id) => !DEFS.plants[id].wall),
    }))
    expect(check(levels)).toContain(`level ${LAST.id}: no wall in the tray`)
  })

  it('a level without maxTier', () => {
    const levels = withLevel(lastIndex, (level) => ({ ...level, maxTier: undefined }))
    expect(check(levels)).toEqual([`level ${LAST.id}: no maxTier`])
  })

  it('a level without a Dare', () => {
    const levels = withLevel(lastIndex, (level) => ({ ...level, dare: undefined }))
    expect(check(levels)).toEqual([`level ${LAST.id}: no Dare`])
  })

  it('a Crisp above the apple: crispBites = appleBites + 1', () => {
    const levels = withLevel(lastIndex, (level) => ({ ...level, crispBites: level.appleBites + 1 }))
    expect(check(levels)).toEqual([`level ${LAST.id}: Crisp asks for more bites than the apple has`])
    // the edge: a Crisp of every bite the apple has is allowed
    const edge = withLevel(lastIndex, (level) => ({ ...level, crispBites: level.appleBites }))
    expect(check(edge), 'crispBites = appleBites').toEqual([])
  })

  it.each(['first', 'last'])('a campaign wave with an hpScale, even the identity: the %s wave', (which) => {
    const levels = withLevel(lastIndex, (level) => {
      const scaled = which === 'first' ? 0 : level.waves.length - 1
      return {
        ...level,
        waves: level.waves.map((wave, i) => (i === scaled ? { ...wave, hpScale: 1 } : wave)),
      }
    })
    expect(check(levels)).toEqual([`level ${LAST.id}: a campaign wave has an hpScale`])
  })

  it('more burrows than CAMPAIGN.entrances', () => {
    const most = Math.max(...LEVELS.map((level) => level.entrances.length))
    const rules = { ...CAMPAIGN, entrances: most - 1 }
    const expected = LEVELS.filter((level) => level.entrances.length === most).map(
      (level) => `level ${level.id}: more than ${rules.entrances} burrows`,
    )
    expect(check(LEVELS, AREAS, DEFS, rules)).toEqual(expected)
  })

  it('a bed longer than CAMPAIGN.longSide', () => {
    const long = (level: LevelDef) => Math.max(level.cols, level.rows)
    const longest = Math.max(...LEVELS.map(long))
    const rules = { ...CAMPAIGN, longSide: longest - 1 }
    const expected = LEVELS.filter((level) => long(level) === longest).map(
      (level) => `level ${level.id}: the bed is larger than ${rules.longSide} x ${rules.shortSide}`,
    )
    expect(check(LEVELS, AREAS, DEFS, rules)).toEqual(expected)
  })

  it('a bed wider than CAMPAIGN.shortSide', () => {
    const short = (level: LevelDef) => Math.min(level.cols, level.rows)
    const widest = Math.max(...LEVELS.map(short))
    const rules = { ...CAMPAIGN, shortSide: widest - 1 }
    const expected = LEVELS.filter((level) => short(level) === widest).map(
      (level) => `level ${level.id}: the bed is larger than ${rules.longSide} x ${rules.shortSide}`,
    )
    expect(check(LEVELS, AREAS, DEFS, rules)).toEqual(expected)
  })

  it('the bed limits hold either way round, up to and including CAMPAIGN.longSide x CAMPAIGN.shortSide', () => {
    // An open bed built here, so that a tall bed is judged whatever shape the shipping beds have.
    const { longSide, shortSide } = CAMPAIGN
    const refusal = `level ${LAST.id}: the bed is larger than ${longSide} x ${shortSide}`
    const sized = (cols: number, rows: number) => withLevel(lastIndex, (level) => withBed(level, cols, rows))
    expect(check(sized(longSide, shortSide)), 'a wide bed at the limit').toEqual([])
    expect(check(sized(shortSide, longSide)), 'a tall bed at the limit').toEqual([])
    for (const [cols, rows] of [
      [longSide + 1, shortSide],
      [shortSide, longSide + 1],
      [longSide, shortSide + 1],
      [shortSide + 1, longSide],
    ] as const) {
      expect(check(sized(cols, rows)), `${cols} x ${rows}`).toEqual([refusal])
    }
  })

  it('an arrival the level does not contain', () => {
    const lacking = missingFrom(LAST)
    const levels = withLevel(lastIndex, (level) => ({
      ...level,
      arrivals: [...(level.arrivals ?? []), lacking],
    }))
    expect(check(levels)).toEqual([`level ${LAST.id}: lists ${arrivalKey(lacking)} but does not contain it`])
  })

  it("an arrival that is the shell's own stars card", () => {
    const stars: Arrival = { kind: 'feature', id: 'stars' }
    const levels = withLevel(lastIndex, (level) => ({
      ...level,
      arrivals: [...(level.arrivals ?? []), stars],
    }))
    expect(check(levels)).toEqual([`level ${LAST.id}: feature:stars belongs to the shell`])
  })

  it('more than two own arrivals on one stop, not counting what the tutorial teaches', () => {
    // The tutorial level's busiest stop, with just enough of its taught keys untaught to hold one card
    // more than the rule allows: the boundary, not only the shipping state without TAUGHT.
    const busiest = [...ownPerStop(FIRST, []).entries()].sort((a, b) => b[1] - a[1])[0]
    if (!busiest) throw new Error(`${FIRST.id} lists no arrival`)
    const [stop, total] = busiest
    const taughtOnStop = TUTORIAL_KEYS.filter((key) => {
      const arrival = (FIRST.arrivals ?? []).find((a) => arrivalKey(a) === key)
      return arrival !== undefined && ruleStop(FIRST, arrival) === stop
    })
    const keep = total - (CARDS_PER_STOP + 1)
    expect(keep, 'the busiest stop holds more than the rule allows').toBeGreaterThanOrEqual(0)
    expect(keep, 'the tutorial teaches enough of it').toBeLessThanOrEqual(taughtOnStop.length)
    const untaught = taughtOnStop.slice(keep)
    const taught = { ...TAUGHT, [TUTORIAL_ID]: TUTORIAL_KEYS.filter((key) => !untaught.includes(key)) }
    expect(check(LEVELS, AREAS, DEFS, CAMPAIGN, taught)).toEqual([
      `level ${FIRST.id}: ${CARDS_PER_STOP + 1} of its arrivals fall on stop ${stop}`,
    ])
    // one taught key more, and the stop is within the rule
    const within = {
      ...TAUGHT,
      [TUTORIAL_ID]: TUTORIAL_KEYS.filter((key) => !untaught.slice(1).includes(key)),
    }
    expect(check(LEVELS, AREAS, DEFS, CAMPAIGN, within)).toEqual([])
  })

  it('more than two own arrivals on a later stop: the stop of the second wave', () => {
    // The last level with its first wave cut to its lead group and the rest moved into the second wave,
    // which also gets one group of every species the campaign sends: all but the lead now first come
    // at stop 1. Listing enough of them as arrivals fills that stop one past the rule.
    const [first, second, ...rest] = LAST.waves
    const lead = first?.groups[0]
    if (!first || !second || !lead) throw new Error(`${LAST.id} has fewer than two waves`)
    const sent = new Set(LEVELS.flatMap((level) => level.waves.flatMap((w) => w.groups.map((g) => g.insect))))
    const later = [...sent].filter((insect) => insect !== lead.insect)
    const extra = later.map((insect) => ({ insect, count: 1, spacing: 1, delay: 0, entrance: 0 }))
    const moved: LevelDef = {
      ...LAST,
      waves: [
        { ...first, groups: [lead] },
        { ...second, groups: [...first.groups.slice(1), ...second.groups, ...extra] },
        ...rest,
      ],
    }
    const listed = new Set((LAST.arrivals ?? []).map(arrivalKey))
    const candidates = later
      .map((id): Arrival => ({ kind: 'insect', id }))
      .filter((a) => !listed.has(arrivalKey(a)))
    const taughtHere = Object.hasOwn(TAUGHT, LAST.id) ? (TAUGHT[LAST.id] ?? []) : []
    const listing = (n: number): LevelDef => ({
      ...moved,
      arrivals: [...(LAST.arrivals ?? []), ...candidates.slice(0, n)],
    })
    const need = CARDS_PER_STOP + 1 - (ownPerStop(listing(0), taughtHere).get(1) ?? 0)
    expect(need, 'stop 1 is not already full').toBeGreaterThanOrEqual(1)
    expect(need, 'the campaign sends enough species').toBeLessThanOrEqual(candidates.length)
    expect(check(withLevel(lastIndex, () => listing(need)))).toEqual([
      `level ${LAST.id}: ${CARDS_PER_STOP + 1} of its arrivals fall on stop 1`,
    ])
    expect(check(withLevel(lastIndex, () => listing(need - 1))), 'two on stop 1 is within the rule').toEqual(
      [],
    )
  })

  it('an arrival listed twice, refused once and counted once at its stop', () => {
    const own = LAST.arrivals ?? []
    const twice = own[0]
    if (!twice) throw new Error(`${LAST.id} lists no arrival`)
    // repeated until, counted per listing, its stop would hold one card more than the rule allows
    const stop = ruleStop(LAST, twice)
    const repeats = CARDS_PER_STOP + 1 - (ownPerStop(LAST, []).get(stop) ?? 0)
    expect(repeats, 'its stop is not already full').toBeGreaterThanOrEqual(1)
    const levels = withLevel(lastIndex, (level) => ({
      ...level,
      arrivals: [...own, ...Array.from({ length: repeats }, () => twice)],
    }))
    expect(check(levels)).toEqual([`level ${LAST.id}: lists ${arrivalKey(twice)} twice`])
  })

  it('a thing a level contains that no level up to it introduces: an arrival dropped from the first level', () => {
    const own = FIRST.arrivals ?? []
    const dropped = own[own.length - 1]
    if (!dropped) throw new Error(`${FIRST.id} lists no arrival`)
    const key = arrivalKey(dropped)
    const levels = withLevel(0, (level) => ({
      ...level,
      arrivals: own.filter((a) => arrivalKey(a) !== key),
    }))
    // Every level that contains it, up to one that lists it again, is refused.
    const expected: string[] = []
    for (const level of levels) {
      if ((level.arrivals ?? []).some((a) => arrivalKey(a) === key)) break
      if (levelContents(level, DEFS).some((a) => arrivalKey(a) === key)) {
        expected.push(`level ${level.id}: contains ${key}, which no level up to it introduces`)
      }
    }
    expect(expected[0], 'the first level is refused').toContain(FIRST.id)
    expect(check(levels)).toEqual(expected)
  })

  it('a thing introduced only by a later level', () => {
    // The first level's arrivals moved to the last: everything the levels between contain comes too late.
    const own = FIRST.arrivals ?? []
    const levels = LEVELS.map((level, i) =>
      i === 0
        ? { ...level, arrivals: [] }
        : i === lastIndex
          ? { ...level, arrivals: [...(level.arrivals ?? []), ...own] }
          : level,
    )
    const problems = check(levels, AREAS, DEFS, CAMPAIGN, {})
    for (const arrival of own) {
      expect(problems).toContain(
        `level ${FIRST.id}: contains ${arrivalKey(arrival)}, which no level up to it introduces`,
      )
    }
  })

  it('a taught key the level does not contain', () => {
    const lacking = arrivalKey(missingFrom(FIRST))
    const taught = { ...TAUGHT, [TUTORIAL_ID]: [...TUTORIAL_KEYS, lacking] }
    expect(check(LEVELS, AREAS, DEFS, CAMPAIGN, taught)).toEqual([
      `level ${TUTORIAL_ID}: its tutorial teaches ${lacking}, which the level does not contain`,
    ])
  })

  it('a taught entry for a level that does not exist', () => {
    const taught = { ...TAUGHT, 'no-such-level': [] }
    expect(check(LEVELS, AREAS, DEFS, CAMPAIGN, taught)).toEqual(['taught: no level no-such-level'])
  })

  it('a minRushes Dare on a level without allowRush', () => {
    // The last level made into one without a rush (and so without the rush card), whatever it is now.
    const rush = arrivalKey({ kind: 'feature', id: 'rush' })
    const levels = withLevel(lastIndex, (level) => ({
      ...level,
      allowRush: false,
      arrivals: (level.arrivals ?? []).filter((a) => arrivalKey(a) !== rush),
      dare: { kind: 'minRushes', count: 1 },
    }))
    expect(check(levels)).toEqual([`level ${LAST.id}: minRushes without allowRush`])
  })

  it('a minRushes count outside 1..waves.length - 1', () => {
    // The last level made into one with a rush; it lists the rush card when no level up to it does.
    const rush: Arrival = { kind: 'feature', id: 'rush' }
    const introduced = LEVELS.some((level) =>
      (level.arrivals ?? []).some((a) => arrivalKey(a) === arrivalKey(rush)),
    )
    const top = LAST.waves.length - 1
    expect(top, `${LAST.id} has a wave to rush`).toBeGreaterThanOrEqual(1)
    const withCount = (count: number) =>
      withLevel(lastIndex, (level) => ({
        ...level,
        allowRush: true,
        arrivals: introduced ? level.arrivals : [...(level.arrivals ?? []), rush],
        dare: { kind: 'minRushes', count },
      }))
    const refusal = (count: number) =>
      `level ${LAST.id}: minRushes count ${count} is not a whole number in 1..${top}`
    expect(check(withCount(top)), 'rush every wave but the first is in range').toEqual([])
    expect(check(withCount(1)), 'rush once is in range').toEqual([])
    expect(check(withCount(top + 1))).toEqual([refusal(top + 1)])
    expect(check(withCount(0))).toEqual([refusal(0)])
    // validateLevel refuses a count that is not whole as well (rules.md, section 7), so only contained
    expect(check(withCount(1.5))).toContain(refusal(1.5))
  })

  /**
   * `levels` in which `total` levels of `area` abstain: those that already do, and enough of the others
   * given `dare`.
   */
  function withAbstentions(levels: readonly LevelDef[], area: number, total: number, dare: Dare): LevelDef[] {
    const inArea = levels.flatMap((level, i) => (level.area === area ? [i] : []))
    const already = inArea.filter((i) => isAbstention(levelAt(i, levels))).length
    const chosen = inArea.filter((i) => !isAbstention(levelAt(i, levels))).slice(0, total - already)
    if (already + chosen.length !== total) throw new Error(`area ${area} cannot hold ${total} abstentions`)
    return levels.map((level, i) => (chosen.includes(i) ? { ...level, dare } : level))
  }

  it.each<Dare>([{ kind: 'neverSell' }, { kind: 'maxBonuses', count: 0 }])(
    'more abstention Dares in one area than CAMPAIGN.abstentionsPerArea: $kind',
    (dare) => {
      const most = CAMPAIGN.abstentionsPerArea
      expect(check(withAbstentions(LEVELS, FIRST.area, most + 1, dare))).toEqual([
        `area ${FIRST.area}: ${most + 1} abstention Dares, at most ${most}`,
      ])
      expect(check(withAbstentions(LEVELS, FIRST.area, most, dare)), 'exactly the most allowed').toEqual([])
    },
  )

  it('abstention Dares are counted per area, not over the campaign', () => {
    // The last level moved into a new area: the most allowed in each of two areas is sound.
    const { levels, areas } = withNewArea({})
    const most = CAMPAIGN.abstentionsPerArea
    const neverSell: Dare = { kind: 'neverSell' }
    const inFirst = withAbstentions(levels, FIRST.area, most, neverSell)
    expect(check(withAbstentions(inFirst, NEXT_AREA, most, neverSell), areas)).toEqual([])
  })

  it('areas not numbered 1..n in order', () => {
    // one number skipped; the moved level points at the area as numbered, so nothing else breaks
    const { levels, areas, area } = withNewArea({ number: NEXT_AREA + 1 })
    expect(check(levels, areas)).toEqual([`area ${area.number}: areas are numbered 1..n in order`])
  })

  it('a first area that is not open from the start', () => {
    const [first, ...rest] = AREAS
    if (!first) throw new Error('the campaign has no area')
    const refusal = `area ${first.number}: the first area is open from the start`
    const asksWins = [{ ...first, winsToOpen: first.winsToOpen + 1 }, ...rest]
    expect(check(LEVELS, asksWins), 'a first area that asks for a win').toEqual([refusal])
    // a star asked of the first area also asks for more than the (no) levels before it hold
    const asksStars = [{ ...first, starsToOpen: first.starsToOpen + 1 }, ...rest]
    expect(check(LEVELS, asksStars), 'a first area that asks for a star').toContain(refusal)
  })

  it('a star total that does not rise', () => {
    const { levels, areas } = withNewArea({ starsToOpen: LAST_AREA.starsToOpen })
    expect(check(levels, areas)).toEqual([`area ${NEXT_AREA}: the star total must rise`])
  })

  it('a winsToOpen that is not a whole number in 0..CAMPAIGN.areaLevels', () => {
    const refusal = `area ${NEXT_AREA}: winsToOpen is not a whole number in 0..${CAMPAIGN.areaLevels}`
    for (const winsToOpen of [CAMPAIGN.areaLevels + 1, CAMPAIGN.areaLevels - 0.5, -1]) {
      const { levels, areas } = withNewArea({ winsToOpen })
      expect(check(levels, areas), `winsToOpen ${winsToOpen}`).toEqual([refusal])
    }
    const { levels, areas } = withNewArea({ winsToOpen: CAMPAIGN.areaLevels })
    expect(check(levels, areas), 'every level of the area before is in range').toEqual([])
  })

  it('an area that asks for more stars than the levels before it hold', () => {
    // the levels before the new area: all but the one moved into it
    const before = LEVELS.length - 1
    const most = withNewArea({ starsToOpen: STARS_PER_LEVEL * before })
    expect(check(most.levels, most.areas), 'every star before it is in range').toEqual([])
    const { levels, areas } = withNewArea({ starsToOpen: STARS_PER_LEVEL * before + 1 })
    expect(check(levels, areas)).toEqual([
      `area ${NEXT_AREA}: asks for more stars than the levels before it hold`,
    ])
  })

  it('an area with no level', () => {
    const { areas } = withNewArea({})
    expect(check(LEVELS, areas)).toEqual([`area ${NEXT_AREA}: has no level`])
  })

  it('an area with more than CAMPAIGN.areaLevels levels', () => {
    const area = LAST.area
    const held = LEVELS.filter((level) => level.area === area).length
    const copies = Array.from({ length: CAMPAIGN.areaLevels + 1 - held }, (_, i) => ({
      ...LAST,
      id: `${LAST.id}-copy-${i + 1}`,
      arrivals: [],
    }))
    const refusal = `area ${area}: holds more than ${CAMPAIGN.areaLevels} levels`
    expect(check([...LEVELS, ...copies])).toEqual([refusal])
    // the rules default to CAMPAIGN
    expect(validateCampaign([...LEVELS, ...copies], AREAS, DEFS, undefined, TAUGHT)).toEqual([refusal])
    // the edge: exactly CAMPAIGN.areaLevels levels
    expect(check([...LEVELS, ...copies.slice(1)]), 'an area of exactly areaLevels levels').toEqual([])
  })

  it('a level whose area does not exist', () => {
    const levels = withLevel(lastIndex, (level) => ({ ...level, area: NEXT_AREA }))
    expect(check(levels)).toEqual([`level ${LAST.id}: area ${NEXT_AREA} does not exist`])
  })

  it('two levels with one id', () => {
    const levels = [...LEVELS, { ...LAST, arrivals: [] }]
    expect(check(levels)).toEqual([`level ${LAST.id}: two levels have this id`])
  })
})

describe('validateCampaign: mud slows harder than every sap (the mud rule)', () => {
  /** Every tier of every slow plant of DEFS, with its factor. */
  const SAPS = Object.values(DEFS.plants).flatMap((plant) =>
    plant.tiers.flatMap((tier, t) =>
      tier.attack.kind === 'slow' ? [{ plant: plant.id, tier: t + 1, factor: tier.attack.factor }] : [],
    ),
  )
  const MUD = (() => {
    const bonus = Object.values(DEFS.bonuses).find((b) => b.effect.kind === 'mud')
    if (!bonus || bonus.effect.kind !== 'mud') throw new Error('the shipping bonuses have no mud')
    return { bonus, effect: bonus.effect }
  })()
  const stickiest = Math.min(...SAPS.map((sap) => sap.factor))
  const loosest = Math.max(...SAPS.map((sap) => sap.factor))

  /** DEFS with the mud bonus's factor set to `factor`. */
  function withMud(factor: number): GameDefs {
    const bonus = { ...MUD.bonus, effect: { ...MUD.effect, factor } }
    return { ...DEFS, bonuses: { ...DEFS.bonuses, [bonus.id]: bonus } }
  }

  const refusal = (bonus: string, sap: { plant: string; tier: number }): string =>
    `bonus ${bonus}: its mud is no slower than the sap of ${sap.plant} tier ${sap.tier}`

  it('the shipping data has a mud bonus and a slow plant, and the mud is below every sap', () => {
    expect(SAPS.length, 'a slow plant').toBeGreaterThan(0)
    expect(MUD.effect.factor).toBeLessThan(stickiest)
  })

  it('a mud as slow as the stickiest sap is refused, once per tier it does not beat', () => {
    const expected = SAPS.filter((sap) => sap.factor <= stickiest).map((sap) => refusal(MUD.bonus.id, sap))
    expect(expected.length).toBeGreaterThan(0)
    expect(check(LEVELS, AREAS, withMud(stickiest))).toEqual(expected)
  })

  it('a mud as slow as the loosest sap is refused for every slow tier', () => {
    expect(check(LEVELS, AREAS, withMud(loosest))).toEqual(SAPS.map((sap) => refusal(MUD.bonus.id, sap)))
  })

  it('a mud a little slower than the stickiest sap passes', () => {
    expect(check(LEVELS, AREAS, withMud(stickiest * 0.99))).toEqual([])
  })

  it('a sap tier made as slow as the mud is refused, named by its plant and tier', () => {
    const first = SAPS[0]
    if (!first) throw new Error('no slow plant')
    const plant = DEFS.plants[first.plant]
    const tiers = plant.tiers.map((tier, t) =>
      t + 1 === first.tier && tier.attack.kind === 'slow'
        ? { ...tier, attack: { ...tier.attack, factor: MUD.effect.factor } }
        : tier,
    )
    const defs: GameDefs = { ...DEFS, plants: { ...DEFS.plants, [plant.id]: { ...plant, tiers } } }
    expect(check(LEVELS, AREAS, defs)).toEqual([refusal(MUD.bonus.id, first)])
  })

  it('every mud bonus is judged, not only the first or the last', () => {
    // Found in review: with the one loose mud placed before the sound one, a rule that stopped after
    // the first mud bonus passed. So the order is set here, not taken from DEFS: a loose mud first,
    // the sound shipping mud in the middle, a loose mud last.
    const others = Object.values(DEFS.bonuses).filter((b) => b.id !== MUD.bonus.id)
    const first = others[0]
    const last = others[others.length - 1]
    if (!first || !last || first === last) throw new Error('the shipping data has fewer than three bonuses')
    const loose = (bonus: BonusDef): BonusDef => ({ ...bonus, effect: { ...MUD.effect, factor: loosest } })
    const order = [loose(first), MUD.bonus, ...others.slice(1, -1), loose(last)]
    const bonuses = Object.fromEntries(order.map((bonus) => [bonus.id, bonus])) as GameDefs['bonuses']
    expect(Object.keys(bonuses)).toEqual(order.map((bonus) => bonus.id))
    expect(check(LEVELS, AREAS, { ...DEFS, bonuses })).toEqual([
      ...SAPS.map((sap) => refusal(first.id, sap)),
      ...SAPS.map((sap) => refusal(last.id, sap)),
    ])
  })
})

describe('validateRelease', () => {
  it('is not empty while an area holds fewer than CAMPAIGN.areaLevels levels', () => {
    const short = AREAS.filter(
      (area) => LEVELS.filter((l) => l.area === area.number).length !== CAMPAIGN.areaLevels,
    )
    expect(short.length, 'the campaign is still being built').toBeGreaterThan(0)
    const problems = validateRelease(LEVELS, AREAS)
    expect(problems).toHaveLength(short.length)
    for (const area of short) {
      const held = LEVELS.filter((l) => l.area === area.number).length
      expect(problems).toContain(
        `area ${area.number}: holds ${held} levels, a release holds ${CAMPAIGN.areaLevels}`,
      )
    }
  })

  /** `levels` with every area of `areas` filled to CAMPAIGN.areaLevels by copies of its last level. */
  function filledTo(levels: readonly LevelDef[], areas: readonly AreaDef[]): LevelDef[] {
    const filled: LevelDef[] = []
    for (const area of areas) {
      const own = levels.filter((l) => l.area === area.number)
      const model = own[own.length - 1]
      if (!model) throw new Error(`area ${area.number} has no level`)
      const copies = Array.from({ length: CAMPAIGN.areaLevels - own.length }, (_, i) => ({
        ...model,
        id: `${model.id}-copy-${i + 1}`,
      }))
      filled.push(...own, ...copies)
    }
    return filled
  }

  it('is empty once every area holds exactly CAMPAIGN.areaLevels levels', () => {
    const filled = filledTo(LEVELS, AREAS)
    expect(validateRelease(filled, AREAS)).toEqual([])
    expect(validateRelease(filled, AREAS, CAMPAIGN)).toEqual([])
  })

  it('judges every area: a short area after full ones is refused', () => {
    // the last level moved into a new area, every area before it filled
    const { levels, areas } = withNewArea({})
    const short = levels.filter((l) => l.area === NEXT_AREA)
    const release = [...filledTo(levels, AREAS), ...short]
    expect(validateRelease(release, areas)).toEqual([
      `area ${NEXT_AREA}: holds ${short.length} levels, a release holds ${CAMPAIGN.areaLevels}`,
    ])
  })

  it('refuses an area with one level more than CAMPAIGN.areaLevels', () => {
    const over = [...filledTo(LEVELS, AREAS), { ...LAST, id: `${LAST.id}-copy-over` }]
    expect(validateRelease(over, AREAS)).toEqual([
      `area ${LAST.area}: holds ${CAMPAIGN.areaLevels + 1} levels, a release holds ${CAMPAIGN.areaLevels}`,
    ])
  })
})

describe('arrivalStops on the shipping levels', () => {
  it.each(LEVELS)('$id: every own arrival has the stop the rule gives it', (level) => {
    const stops = arrivalStops(level, DEFS)
    for (const arrival of level.arrivals ?? []) {
      const key = arrivalKey(arrival)
      const entry = stops.find((e) => arrivalKey(e.arrival) === key)
      expect(entry, `${level.id}: ${key} is contained`).toBeDefined()
      expect(entry?.stop, `${level.id}: the stop of ${key}`).toBe(ruleStop(level, arrival))
    }
  })

  it.each(LEVELS)('$id: own arrivals come first, in the order listed', (level) => {
    const own = (level.arrivals ?? []).map(arrivalKey)
    const first = arrivalStops(level, DEFS)
      .slice(0, own.length)
      .map((e) => arrivalKey(e.arrival))
    expect(first).toEqual(own)
  })

  it.each(LEVELS)(
    '$id: no stop holds more than two own arrivals beyond what its tutorial teaches',
    (level) => {
      const taught = Object.hasOwn(TAUGHT, level.id) ? (TAUGHT[level.id] ?? []) : []
      for (const [stop, count] of ownPerStop(level, taught)) {
        expect(count, `${level.id}: own arrivals on stop ${stop}`).toBeLessThanOrEqual(CARDS_PER_STOP)
      }
    },
  )

  it('every key TAUGHT names is an arrival of its level', () => {
    for (const [id, keys] of Object.entries(TAUGHT)) {
      const level = LEVELS.find((l) => l.id === id)
      expect(level, `TAUGHT names the level ${id}`).toBeDefined()
      const own = (level?.arrivals ?? []).map(arrivalKey)
      for (const key of keys) expect(own, `${id} lists ${key} as an arrival`).toContain(key)
    }
  })
})
