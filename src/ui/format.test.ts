import { describe, expect, it } from 'vitest'
import {
  AIM_TEXT,
  aimText,
  bonusAria,
  BOSS_LEVEL_TEXT,
  bossAria,
  bossBarTraits,
  bossesMoreLabel,
  bossesMoreText,
  bossHealthText,
  bossName,
  bossPercent,
  bossPlace,
  bossValueText,
  bugsLeftLabel,
  callAria,
  callTitle,
  chipLabel,
  chipsKey,
  clamp,
  COUNT_UP_MS,
  countUp,
  crispLook,
  dareLook,
  fitChips,
  fitScale,
  fraction,
  goalsAria,
  groupChips,
  growAria,
  hintStrip,
  MIN_NAME_FIT,
  areaAria,
  areaKicker,
  areaLockText,
  cardAria,
  cardButton,
  cardCounter,
  crispGoalText,
  levelAria,
  levelGoals,
  levelHead,
  levelLock,
  levelStatus,
  listKey,
  menuFocusKey,
  MOTION_ORDER,
  motionAria,
  motionLabel,
  NO_WAVE_TEXT,
  openedText,
  refKey,
  resetNote,
  resetText,
  resultWhere,
  STAR_STAGGER_MS,
  starDelay,
  starRowAria,
  starRows,
  starState,
  starsAria,
  starsEarned,
  statAria,
  stripFit,
  VOLUME_STEP,
  volumeText,
  volumeValue,
  waveTotalText,
  nextSpeed,
  percent,
  pips,
  plantAria,
  resultKillsLine,
  resultTitle,
  resultWaveLine,
  sellAria,
  sellWord,
  showsTier,
  speedLabel,
  statusSeconds,
  tierPips,
  tierText,
  TRAIT_LABELS,
  upgradeAria,
  whereAria,
  type ChipSizes,
} from './format.ts'
import type {
  BossBar,
  Goals,
  InsectTrait,
  LevelCard,
  PlayingHud,
  StarResult,
  TrayBonus,
  TrayPlant,
  UpgradeInfo,
  WaveChip,
} from './types.ts'

const ants = (count: number, entrance: number, size = 0.5): WaveChip => ({
  insect: 'ant',
  name: 'Garden Ant',
  size,
  count,
  entrance,
  traits: [],
  fresh: false,
})
const roves = (count: number, entrance: number): WaveChip => ({
  insect: 'rove',
  name: 'Rove Beetle',
  size: 0.55,
  count,
  entrance,
  traits: [],
  fresh: false,
})
const shields = (count: number, entrance: number, fresh = false): WaveChip => ({
  insect: 'shield',
  name: 'Shield Bug',
  size: 0.6,
  count,
  entrance,
  traits: ['armoured'],
  fresh,
})

/** Each burrow's species, in the order its chip draws them. */
const groups = (list: ReturnType<typeof groupChips>): string[] =>
  list.map((g) => g.items.map((item) => item.insect).join(' '))

describe('numbers', () => {
  it('writes "this of that" one way', () => {
    expect(fraction(3, 6)).toBe('3 / 6')
    expect(fraction(17, 20)).toBe('17 / 20')
  })

  it('counts bugs in the singular and the plural', () => {
    expect(bugsLeftLabel(1)).toBe('1 bug left')
    expect(bugsLeftLabel(12)).toBe('12 bugs left')
    expect(bugsLeftLabel(0)).toBe('0 bugs left')
  })

  it('cycles the speed 1, 2, 3 and back, and recovers from an unknown speed', () => {
    expect(nextSpeed(1)).toBe(2)
    expect(nextSpeed(2)).toBe(3)
    expect(nextSpeed(3)).toBe(1)
    expect(nextSpeed(7)).toBe(1)
    expect(speedLabel(2)).toBe('2×')
  })

  it('turns a share into a whole, clamped percentage', () => {
    expect(percent(0)).toBe(0)
    expect(percent(0.404)).toBe(40)
    expect(percent(0.406)).toBe(41)
    expect(percent(1.7)).toBe(100)
    expect(percent(-1)).toBe(0)
    expect(clamp(5, 0, 3)).toBe(3)
  })

  it('lays out charge pips, full ones first', () => {
    expect(pips(2, 3)).toEqual([true, true, false])
    expect(pips(0, 2)).toEqual([false, false])
    expect(pips(0, 0)).toEqual([])
    // more charges than the stated maximum still all show
    expect(pips(3, 2)).toEqual([true, true, true])
  })

  it('rolls the dew counter from the old value to the new one', () => {
    expect(countUp(100, 200, 0)).toBe(100)
    expect(countUp(100, 200, COUNT_UP_MS)).toBe(200)
    expect(countUp(100, 200, COUNT_UP_MS * 5)).toBe(200)
    const mid = countUp(100, 200, COUNT_UP_MS / 2)
    expect(mid).toBeGreaterThan(100)
    expect(mid).toBeLessThan(200)
    expect(Number.isInteger(mid)).toBe(true)
    // spending counts down, and never overshoots
    const down = countUp(200, 140, COUNT_UP_MS / 2)
    expect(down).toBeLessThan(200)
    expect(down).toBeGreaterThanOrEqual(140)
    expect(countUp(5, 9, 10, 0)).toBe(9)
  })

  it('only ever moves toward the target', () => {
    let last = 0
    for (let ms = 0; ms <= COUNT_UP_MS; ms += 10) {
      const now = countUp(0, 500, ms)
      expect(now).toBeGreaterThanOrEqual(last)
      last = now
    }
    expect(last).toBe(500)
  })
})

describe('wave chips', () => {
  it('groups the next wave by burrow, in burrow order', () => {
    const groups = groupChips([roves(8, 2), ants(12, 1), ants(14, 2)])
    expect(groups.map((g) => g.entrance)).toEqual([1, 2])
    expect(groups[0]!.items).toEqual([
      { insect: 'ant', name: 'Garden Ant', size: 0.5, count: 12, traits: [], fresh: false },
    ])
    expect(groups[1]!.items.map((i) => `${i.count} ${i.insect}`)).toEqual(['8 rove', '14 ant'])
  })

  it('adds up repeated groups of one insect from one burrow', () => {
    const groups = groupChips([ants(8, 1), roves(5, 1), ants(8, 1)])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.items).toEqual([
      { insect: 'ant', name: 'Garden Ant', size: 0.5, count: 16, traits: [], fresh: false },
      { insect: 'rove', name: 'Rove Beetle', size: 0.55, count: 5, traits: [], fresh: false },
    ])
  })

  it("carries a species' traits, and marks it new when any of its groups is new", () => {
    const chips = [shields(2, 1), shields(1, 1, true), ants(4, 1)]
    const items = groupChips(chips)[0]!.items
    expect(items[0]).toMatchObject({ insect: 'shield', count: 3, traits: ['armoured'], fresh: true })
    expect(items[1]).toMatchObject({ insect: 'ant', traits: [], fresh: false })
    // its own list, not the chip's
    expect(items[0]!.traits).not.toBe(chips[0]!.traits)
  })

  it('puts a species met for the first time first in its burrow, so "+N" never hides the "new" mark', () => {
    const items = groupChips([ants(12, 1), roves(8, 1), shields(3, 1, true), ants(5, 2), shields(1, 2, true)])
    expect(groups(items)).toEqual(['shield ant rove', 'shield ant'])
    // the others keep the order they first appear in
    expect(groups(groupChips([roves(8, 1), ants(12, 1)]))).toEqual(['rove ant'])
  })

  it('names a chip with its trait and its "new" mark, so neither is a picture alone', () => {
    expect(chipLabel(ants(8, 1))).toBe('8 Garden Ant from burrow 1')
    expect(chipLabel(shields(2, 1))).toBe('2 Shield Bug (armoured) from burrow 1')
    expect(chipLabel(shields(2, 2, true))).toBe('2 Shield Bug (armoured) from burrow 2, new')
  })

  it('does not change the chips it was given', () => {
    const chips = [ants(8, 1), ants(8, 1)]
    groupChips(chips)
    expect(chips.map((c) => c.count)).toEqual([8, 8])
    expect(groupChips([])).toEqual([])
  })

  it('keys a wave by what is in it, so equal waves do not rebuild the chips', () => {
    expect(chipsKey([ants(8, 1), roves(4, 2)])).toBe(chipsKey([ants(8, 1), roves(4, 2)]))
    expect(chipsKey([ants(8, 1)])).not.toBe(chipsKey([ants(9, 1)]))
    expect(chipsKey([ants(8, 1)])).not.toBe(chipsKey([ants(8, 2)]))
    // the same wave on definitions with another body size is drawn with other icons
    expect(chipsKey([ants(8, 1, 0.5)])).not.toBe(chipsKey([ants(8, 1, 0.9)]))
    expect(groupChips([ants(8, 1, 0.9)])[0]!.items[0]!.size).toBe(0.9)
    // a trait or a "new" mark is drawn, so it is part of the key
    expect(chipsKey([shields(2, 1)])).not.toBe(chipsKey([shields(2, 1, true)]))
    expect(chipsKey([shields(2, 1)])).not.toBe(chipsKey([{ ...shields(2, 1), traits: [] }]))
    expect(chipsKey(null)).toBe('')
    expect(listKey(['a', 2, true])).toBe('a|2|true')
  })
})

describe('the one line of chips on the Call slab', () => {
  /** `burrows` burrows of `species` species each: a frame of 20, entries of 30, "+N" of 16, gaps of 4. */
  const sizes = (burrows: number, species: number): ChipSizes => ({
    frames: Array.from({ length: burrows }, () => 20),
    entries: Array.from({ length: burrows }, () => Array.from({ length: species }, () => 30)),
    tail: 16,
    more: 24,
    gap: 4,
    inner: 4,
  })
  /** The width of the line a fit draws, by the same sums as the slab's layout. */
  function width(s: ChipSizes, fit: { species: number[]; burrowsLeft: number }): number {
    let total = 0
    fit.species.forEach((shown, i) => {
      const all = s.entries[i]!.length
      total += (i > 0 ? s.gap : 0) + s.frames[i]! + shown * 30 + (shown - 1) * s.inner
      if (shown < all) total += s.inner + s.tail
    })
    if (fit.burrowsLeft > 0) total += (fit.species.length > 0 ? s.gap : 0) + s.more
    return total
  }

  it('shows every burrow and every species when the line has room', () => {
    expect(fitChips(sizes(2, 2), 1000)).toEqual({ species: [2, 2], burrowsLeft: 0 })
    expect(fitChips(sizes(0, 0), 100)).toEqual({ species: [], burrowsLeft: 0 })
  })

  it('ends a chip that cannot draw all of its species with "+N"', () => {
    const s = sizes(1, 4)
    // 20 + 30 + 4 + 30 + 4 + 16 = 104: two species and the tail
    const fit = fitChips(s, 110)
    expect(fit).toEqual({ species: [2], burrowsLeft: 0 })
    expect(width(s, fit)).toBeLessThanOrEqual(110)
  })

  it('gives every burrow a chip before any burrow a second species', () => {
    const s = sizes(2, 4)
    // one species each with its tail: 2 * (20 + 30 + 4 + 16) + 4 = 144
    expect(fitChips(s, 150)).toEqual({ species: [1, 1], burrowsLeft: 0 })
    // one more species fits in the first chip only
    expect(fitChips(s, 180)).toEqual({ species: [2, 1], burrowsLeft: 0 })
    expect(fitChips(s, 215)).toEqual({ species: [2, 2], burrowsLeft: 0 })
  })

  it('turns the burrows that do not fit into one "+N" chip', () => {
    const s = sizes(4, 4)
    // two chips of 70, the "+2" chip of 24 and two gaps: 172
    const fit = fitChips(s, 175)
    expect(fit).toEqual({ species: [1, 1], burrowsLeft: 2 })
    expect(fit.species.length + fit.burrowsLeft).toBe(4)
  })

  it('leaves the "+N" chip alone when not even the first burrow fits beside it', () => {
    expect(fitChips(sizes(4, 4), 60)).toEqual({ species: [], burrowsLeft: 4 })
  })

  it('never draws a line wider than its room, and always accounts for every burrow', () => {
    for (const burrows of [1, 2, 3, 4]) {
      for (const species of [1, 2, 4]) {
        const s = sizes(burrows, species)
        for (let room = 24; room <= 640; room += 7) {
          const fit = fitChips(s, room)
          expect(width(s, fit), `${burrows} x ${species} in ${room}`).toBeLessThanOrEqual(room)
          expect(fit.species.length + fit.burrowsLeft).toBe(burrows)
          for (const shown of fit.species) expect(shown).toBeGreaterThanOrEqual(1)
        }
      }
    }
  })
})

describe('the Call button', () => {
  const wave = [ants(8, 1), roves(4, 2)]

  it('offers the next wave in calm', () => {
    const hud = {
      call: { kind: 'call', enabled: true, bonus: 0, breaksDare: false },
      phase: 'calm',
      bugsLeft: 0,
      waveNumber: 3,
      nextWave: wave,
    } as const
    expect(callTitle(hud)).toBe('Call wave 3')
    expect(callAria(hud)).toBe('Call wave 3: 8 Garden Ant from burrow 1, 4 Rove Beetle from burrow 2')
  })

  it('offers a rush with its bonus', () => {
    const hud = {
      call: { kind: 'rush', enabled: true, bonus: 15, breaksDare: false },
      phase: 'wave',
      bugsLeft: 6,
      waveNumber: 4,
      nextWave: wave,
    } as const
    expect(callTitle(hud)).toBe('Rush +15')
    expect(callAria(hud)).toContain('Rush the next wave for 15 dew')
  })

  it('says in words when calling now would break the Dare', () => {
    const hud = {
      call: { kind: 'call', enabled: true, bonus: 0, breaksDare: true },
      phase: 'calm',
      bugsLeft: 0,
      waveNumber: 3,
      nextWave: wave,
    } as const
    expect(callAria(hud)).toBe(
      'Call wave 3, breaks the Dare: 8 Garden Ant from burrow 1, 4 Rove Beetle from burrow 2',
    )
  })

  it('counts the bugs left while fighting', () => {
    const hud = {
      call: { kind: 'fighting', enabled: false, bonus: 0, breaksDare: false },
      phase: 'wave',
      bugsLeft: 12,
      waveNumber: 4,
      nextWave: wave,
    } as const
    expect(callTitle(hud)).toBe('12 bugs left')
    expect(callAria(hud)).toBe('12 bugs left')
  })

  it('says how the level ended once it is over, never "No waves left"', () => {
    const over = {
      call: { kind: 'over', enabled: false, bonus: 0, breaksDare: false },
      bugsLeft: 3,
      waveNumber: 6,
      nextWave: null,
    } as const
    expect(callTitle({ ...over, phase: 'won' })).toBe('Level won')
    expect(callAria({ ...over, phase: 'won' })).toBe('Level won')
    expect(callTitle({ ...over, phase: 'lost' })).toBe('Level lost')
    expect(callAria({ ...over, phase: 'lost' })).toBe('Level lost')
  })
})

describe('accessible names', () => {
  const plant: TrayPlant = {
    plant: 'lancegrass',
    name: 'Lancegrass',
    role: 'Piercer',
    blurb: '',
    cost: 60,
    affordable: true,
    armed: false,
    hotkey: '2',
    fresh: false,
    breaksDare: false,
  }
  const bonus: TrayBonus = {
    bonus: 'spray',
    name: 'Bug Spray',
    blurb: '',
    charges: 2,
    max: 3,
    armed: false,
    cooldown: 0,
    usable: true,
    hotkey: 'Q',
    fresh: false,
    aim: 'field',
    breaksDare: false,
  }

  it('names a plant with its role, price and state', () => {
    expect(plantAria(plant)).toBe('Lancegrass, Piercer, 60 dew')
    expect(plantAria({ ...plant, affordable: false })).toBe('Lancegrass, Piercer, 60 dew, not enough dew')
    expect(plantAria({ ...plant, armed: true })).toBe('Lancegrass, Piercer, 60 dew, picked up')
  })

  it('names a bonus with its charges and state', () => {
    expect(bonusAria(bonus)).toBe('Bug Spray, 2 of 3 charges')
    expect(bonusAria({ ...bonus, usable: false })).toBe('Bug Spray, 2 of 3 charges, not ready')
    expect(bonusAria({ ...bonus, charges: 1, max: 1 })).toBe('Bug Spray, 1 of 1 charge')
  })

  it('says the "new" mark and the cracked star of a tray slot in words', () => {
    expect(plantAria({ ...plant, fresh: true })).toBe('Lancegrass, Piercer, 60 dew, new')
    expect(plantAria({ ...plant, breaksDare: true })).toBe('Lancegrass, Piercer, 60 dew, breaks the Dare')
    expect(bonusAria({ ...bonus, fresh: true, breaksDare: true })).toBe(
      'Bug Spray, 2 of 3 charges, new, breaks the Dare',
    )
  })
})

describe('the goals in the top bar', () => {
  const goals = (patch: {
    holding?: boolean
    state?: Goals['dare']['state']
    progress?: string
    over?: boolean
    have?: Partial<Goals['have']>
  }): Goals => ({
    crisp: { bites: 17, holding: patch.holding ?? true },
    dare: {
      kind: 'maxPlants',
      text: 'Win with 9 plants or fewer',
      state: patch.state ?? 'open',
      progress: patch.progress ?? '6/9',
      over: patch.over ?? false,
    },
    have: { win: false, crisp: false, dare: false, ...patch.have },
  })

  it('draws a star still to play for as an empty stencil', () => {
    expect(crispLook(goals({}))).toBe('empty')
    expect(dareLook(goals({}))).toBe('empty')
  })

  it('cracks the Crisp star once the apple has lost too many bites, and the Dare star once it is broken', () => {
    expect(crispLook(goals({ holding: false }))).toBe('cracked')
    expect(dareLook(goals({ state: 'broken' }))).toBe('cracked')
  })

  it('fills a star that is earned, and one the save already holds whatever this run does', () => {
    expect(dareLook(goals({ state: 'earned' }))).toBe('filled')
    expect(crispLook(goals({ holding: false, have: { crisp: true } }))).toBe('filled')
    expect(dareLook(goals({ state: 'broken', have: { dare: true } }))).toBe('filled')
  })

  it('says both goals and their state in words', () => {
    expect(goalsAria(goals({}))).toBe('Goals: 17 bites left, open; Win with 9 plants or fewer, 6/9, open.')
    expect(goalsAria(goals({ holding: false, state: 'broken', progress: '10/9' }))).toBe(
      'Goals: 17 bites left, lost; Win with 9 plants or fewer, 10/9, lost.',
    )
    expect(goalsAria(goals({ progress: '10/9', over: true }))).toContain('10/9, over the limit, open.')
    expect(goalsAria(goals({ progress: '', state: 'earned' }))).toContain('or fewer, earned.')
  })

  it('names the wave button by where the player is, and leaves the word "pause" to the pause button', () => {
    const hud = { levelName: 'Twin Burrows', levelLabel: '1-2', waveNumber: 10, waveCount: 12, goals: null }
    expect(whereAria(hud)).toBe('1-2 Twin Burrows, wave 10 of 12. Show the next wave')
    expect(whereAria({ ...hud, levelLabel: '' })).toBe('Twin Burrows, wave 10 of 12. Show the next wave')
    const withGoals = whereAria({ ...hud, goals: goals({}) })
    expect(withGoals).toContain('wave 10 of 12. Goals: 17 bites left, open;')
    expect(withGoals.toLowerCase()).not.toContain('pause')
  })
})

describe('the selection', () => {
  it('draws one pip for tier 2 and two for tier 3, as the field does', () => {
    expect(tierPips(1, 3, 3)).toEqual(['open', 'open'])
    expect(tierPips(2, 3, 3)).toEqual(['full', 'open'])
    expect(tierPips(3, 3, 3)).toEqual(['full', 'full'])
    expect(tierPips(1, 1, 1)).toEqual([])
    expect(tierText(2, 3)).toBe('Tier 2 of 3')
  })

  it('draws a tier the level holds back as its own shape, not as one to buy', () => {
    expect(tierPips(1, 3, 1)).toEqual(['capped', 'capped'])
    expect(tierPips(2, 3, 2)).toEqual(['full', 'capped'])
  })

  it('shows no tier marks on a plant whose upgrade rule the player has not met', () => {
    const offer = { toTier: 2 } as UpgradeInfo
    expect(showsTier({ tier: 1, tiers: 3, upgrade: null })).toBe(false)
    expect(showsTier({ tier: 1, tiers: 3, upgrade: offer })).toBe(true)
    expect(showsTier({ tier: 3, tiers: 3, upgrade: null })).toBe(true)
    // a wall has no tiers at all
    expect(showsTier({ tier: 1, tiers: 1, upgrade: null })).toBe(false)
  })

  it('counts a status down in whole seconds', () => {
    expect(statusSeconds(3)).toBe('3s')
    expect(statusSeconds(2.2)).toBe('3s')
    expect(statusSeconds(0.01)).toBe('1s')
    expect(statusSeconds(0)).toBe('0s')
    expect(statusSeconds(-1)).toBe('0s')
  })

  const sell = { enabled: true, refund: 45, undo: false, note: '', breaksDare: false }

  it('reads "Undo" on the sell button when the press takes a purchase back', () => {
    expect(sellWord(sell)).toBe('Sell')
    expect(sellWord({ undo: true })).toBe('Undo')
    expect(sellAria(sell)).toBe('Sell for 45 dew')
    // the note is the button's description (selection.ts), not part of its name
    expect(sellAria({ ...sell, undo: true, refund: 36, note: 'Back to tier 1' })).toBe('Undo for 36 dew')
    expect(sellAria({ ...sell, breaksDare: true })).toBe('Sell for 45 dew. This breaks the Dare')
  })

  const upgrade: UpgradeInfo = {
    toTier: 3,
    cost: 60,
    enabled: true,
    final: false,
    breaksDare: false,
    perk: 'Longer blade',
    note: '',
  }
  const FINAL = 'Final until the wave ends'

  it('names the upgrade with its tier, price and perk', () => {
    expect(upgradeAria(upgrade, '')).toBe('Upgrade to tier 3 for 60 dew. Longer blade')
    expect(upgradeAria({ ...upgrade, enabled: false, note: 'Need 20 more dew' }, '')).toBe(
      'Upgrade to tier 3 for 60 dew. Longer blade. Need 20 more dew',
    )
    expect(upgradeAria({ ...upgrade, breaksDare: true }, '')).toContain('. This breaks the Dare')
  })

  it("speaks the padlock's words with every padlocked button, and with no other", () => {
    expect(upgradeAria({ ...upgrade, final: true }, FINAL)).toBe(
      'Upgrade to tier 3 for 60 dew. Longer blade. Final until the wave ends',
    )
    expect(upgradeAria(upgrade, FINAL)).not.toContain(FINAL)
    const option = { into: 'lancegrass', name: 'Lancegrass', cost: 50, enabled: true, note: '' } as const
    expect(growAria({ ...option, final: true, breaksDare: false }, FINAL)).toBe(
      'Grow into Lancegrass for 50 dew. Final until the wave ends',
    )
    expect(growAria({ ...option, final: false, breaksDare: false }, FINAL)).toBe(
      'Grow into Lancegrass for 50 dew',
    )
    expect(
      growAria({ ...option, enabled: false, note: 'Need 15 more dew', final: true, breaksDare: true }, FINAL),
    ).toBe(
      'Grow into Lancegrass for 50 dew. Need 15 more dew. Final until the wave ends. This breaks the Dare',
    )
  })
})

describe('level cards', () => {
  const card: LevelCard = {
    id: 'twin-burrows',
    number: 2,
    label: '1-2',
    name: 'Twin Burrows',
    blurb: 'Two trails.',
    unlocked: true,
    lockNote: '',
    stars: { win: true, crisp: false, dare: false },
    crispText: '17 bites left',
    dareText: 'Win with 9 plants or fewer',
    bestBites: 17,
    maxBites: 20,
    arrivals: [],
    boss: false,
  }

  it('heads a card with its label, or its number where it has none', () => {
    expect(levelHead(card)).toBe('1-2')
    expect(levelHead({ ...card, label: '' })).toBe('2')
  })

  it('shows the best result as bites left out of the maximum', () => {
    expect(levelStatus(card)).toBe('17 / 20')
    expect(levelAria(card)).toBe(
      'Level 1-2, Twin Burrows. Two trails. Best: 17 of 20 bites left. 1 of 3 stars: Win, earned; ' +
        '17 bites left, open; Win with 9 plants or fewer, open.',
    )
  })

  it('says when a level was never won', () => {
    expect(levelStatus({ ...card, bestBites: null })).toBe('Not won yet')
    expect(levelAria({ ...card, bestBites: null })).toContain('Not won yet.')
  })

  it("names what a locked level lacks: its own note, else its locked area's", () => {
    const locked = { ...card, unlocked: false, lockNote: 'Win 1-1 first' }
    expect(levelStatus(locked)).toBe('Win 1-1 first')
    expect(levelAria(locked)).toContain('Locked. Win 1-1 first.')
    // a level of a locked area has no note of its own: the area's says what is missing
    const inArea = { ...card, unlocked: false, lockNote: '' }
    expect(levelLock(inArea, 'Earn 3 more stars')).toBe('Earn 3 more stars')
    expect(levelAria(inArea, 'Earn 3 more stars')).toContain('Locked. Earn 3 more stars.')
    expect(levelStatus(inArea)).toBe('Locked')
    expect(levelLock(card, 'Earn 3 more stars')).toBe('')
  })

  it('lists the three stars a level asks for, or two where it has no Dare', () => {
    expect(levelGoals(card)).toEqual([
      { star: 'win', text: 'Win', earned: true },
      { star: 'crisp', text: '17 bites left', earned: false },
      { star: 'dare', text: 'Win with 9 plants or fewer', earned: false },
    ])
    expect(levelGoals({ ...card, dareText: '' }).map((g) => g.star)).toEqual(['win', 'crisp'])
  })

  it('says which level the menu points at', () => {
    expect(levelAria(card, '', true)).toMatch(/ Up next\.$/)
  })

  it('says in words that a boss walks on a level, open or locked', () => {
    expect(levelAria(card)).not.toContain(BOSS_LEVEL_TEXT)
    expect(levelAria({ ...card, boss: true })).toContain(`Two trails. ${BOSS_LEVEL_TEXT}.`)
    expect(levelAria({ ...card, boss: true, unlocked: false, lockNote: 'Win 1-1 first' })).toContain(
      BOSS_LEVEL_TEXT,
    )
    expect(menuFocusKey({ focus: 'rockery', focusArea: null })).toBe('level:rockery')
    expect(menuFocusKey({ focus: null, focusArea: 2 })).toBe('area:2')
    expect(menuFocusKey({ focus: null, focusArea: null })).toBe('')
  })

  it('names an area by its number and name, with its stars or what it lacks', () => {
    const area = {
      number: 2,
      name: 'Greenhouse',
      unlocked: true,
      lockNote: '',
      stars: 4,
      starsMax: 15,
      starsToOpen: 5,
      winsToOpen: 3,
    }
    expect(areaKicker(area)).toBe('Area 2')
    expect(areaAria(area)).toBe('Area 2, Greenhouse. 4 of 15 stars.')
    expect(areaAria({ ...area, unlocked: false, lockNote: 'Earn 1 more star' })).toBe(
      'Area 2, Greenhouse. Locked. Earn 1 more star.',
    )
  })

  it("says what opens a locked area in the shell's words, or else from what it asks", () => {
    const locked = { number: 2, unlocked: false, lockNote: 'Earn 1 more star', starsToOpen: 5, winsToOpen: 3 }
    expect(areaLockText(locked)).toBe('Earn 1 more star')
    expect(areaLockText({ ...locked, unlocked: true })).toBe('')
    // without the shell's words, what the area asks: stars over the campaign, wins in the area before
    expect(areaLockText({ ...locked, lockNote: '' })).toBe('Opens at 5 stars and 3 wins in Area 1')
    expect(areaLockText({ ...locked, lockNote: '', winsToOpen: 0 })).toBe('Opens at 5 stars')
    expect(areaLockText({ ...locked, lockNote: '', starsToOpen: 1, winsToOpen: 1 })).toBe(
      'Opens at 1 star and 1 win in Area 1',
    )
    expect(areaLockText({ ...locked, lockNote: '', starsToOpen: 0 })).toBe('Opens at 3 wins in Area 1')
    expect(areaLockText({ ...locked, lockNote: '', starsToOpen: 0, winsToOpen: 0 })).toBe('Locked')
    // never "Area 0", whatever the shell hands over
    expect(areaLockText({ ...locked, number: 1, lockNote: '', starsToOpen: 0 })).toBe(
      'Opens at 3 wins in the area before',
    )
    expect(areaAria({ ...locked, name: 'Greenhouse', lockNote: '', stars: 0, starsMax: 15 })).toBe(
      'Area 2, Greenhouse. Locked. Opens at 5 stars and 3 wins in Area 1.',
    )
  })

  it('counts stars', () => {
    expect(starsEarned({ win: true, crisp: false, dare: true })).toBe(2)
    expect(starsAria(1, 1)).toBe('1 of 1 star')
    expect(starsAria(4, 9)).toBe('4 of 9 stars')
    expect(crispGoalText(1)).toBe('1 bite left')
    expect(crispGoalText(17)).toBe('17 bites left')
  })
})

describe('the pause sheet', () => {
  it('adds up the next wave, and says when none is left', () => {
    expect(waveTotalText([ants(12, 1), roves(8, 2)])).toBe('20 bugs')
    expect(waveTotalText([ants(1, 1)])).toBe('1 bug')
    expect(NO_WAVE_TEXT).not.toBe('')
  })
})

describe('arrival cards and the Field guide', () => {
  it('keys an icon by the thing it shows', () => {
    expect(refKey({ kind: 'plant', plant: 'lancegrass' })).toBe('plant:lancegrass')
    expect(refKey({ kind: 'insect', insect: 'shield' })).toBe('insect:shield')
    expect(refKey({ kind: 'bonus', bonus: 'fire' })).toBe('bonus:fire')
    expect(refKey({ kind: 'feature', feature: 'rush' })).toBe('feature:rush')
  })

  it('words the one button: Next while more cards follow, Got it on the last, Back on one asked for', () => {
    expect(cardButton({ mode: 'new', index: 0, count: 3 })).toBe('Next')
    expect(cardButton({ mode: 'new', index: 2, count: 3 })).toBe('Got it')
    expect(cardButton({ mode: 'new', index: 0, count: 1 })).toBe('Got it')
    expect(cardButton({ mode: 'reference', index: 0, count: 1 })).toBe('Back')
  })

  it('counts the cards of a stop only when there are several', () => {
    expect(cardCounter({ index: 1, count: 3 })).toBe('2 of 3')
    expect(cardCounter({ index: 0, count: 1 })).toBe('')
  })

  it('names the card by its kicker and title', () => {
    expect(cardAria({ kicker: 'New bug', title: 'Shield Bug' })).toBe('New bug: Shield Bug')
    expect(cardAria({ kicker: '', title: 'Shield Bug' })).toBe('Shield Bug')
  })

  it('says a stat line and what the next tier makes it', () => {
    expect(statAria({ label: 'Damage', value: '10', next: '14' })).toBe('Damage 10, then 14')
    expect(statAria({ label: 'Damage', value: '10', next: null })).toBe('Damage 10')
  })
})

describe('settings', () => {
  it('shows the volume as a whole percent, and says when the sound is off', () => {
    expect(volumeValue(0.8)).toBe(80)
    expect(volumeValue(1.4)).toBe(100)
    expect(volumeText({ soundVolume: 0.4, muted: false })).toBe('40%')
    expect(volumeText({ soundVolume: 0.4, muted: true })).toBe('40%, muted')
    expect(100 % VOLUME_STEP).toBe(0)
  })

  it('offers the motion choices in order, the system one saying what the system asks for', () => {
    expect(MOTION_ORDER).toEqual(['system', 'reduced', 'full'])
    expect(motionLabel('system', true)).toEqual({ word: 'System', note: 'reduced' })
    expect(motionLabel('system', false)).toEqual({ word: 'System', note: 'full' })
    expect(motionAria('system', true)).toBe('System: reduced')
    expect(motionAria('reduced', false)).toBe('Reduced')
    expect(motionAria('full', true)).toBe('Full')
  })

  it('changes the words of Reset progress when it is armed', () => {
    expect(resetText(false)).toBe('Reset progress')
    expect(resetText(true)).toBe('Press again to erase everything')
    expect(resetNote(false)).not.toBe(resetNote(true))
  })
})

describe('the result sheet', () => {
  it('titles a win and a loss', () => {
    expect(resultTitle(true)).toBe('The apple is safe')
    expect(resultTitle(false)).toBe('The apple is gone')
  })

  it('reports the wave reached and the kills', () => {
    expect(resultWaveLine({ won: true, waveNumber: 6, waveCount: 6 })).toBe('All 6 waves cleared')
    expect(resultWaveLine({ won: false, waveNumber: 4, waveCount: 6 })).toBe('Lost on wave 4 of 6')
    expect(resultKillsLine(1)).toBe('1 bug stopped')
    expect(resultKillsLine(143)).toBe('143 bugs stopped')
  })

  it('heads the sheet with the label and the name, and says what area a run opened', () => {
    expect(resultWhere({ label: '1-2', levelName: 'Twin Burrows' })).toBe('1-2 Twin Burrows')
    expect(resultWhere({ label: '', levelName: 'Practice' })).toBe('Practice')
    expect(openedText('Greenhouse')).toBe('New garden open: Greenhouse')
  })

  const star = (earned: boolean, before: boolean, text: string, detail = ''): StarResult => ({
    earned,
    before,
    text,
    detail,
  })

  it('tells a star earned now for the first time from one earned again, one kept, and one missed', () => {
    expect(starState({ earned: true, before: false })).toBe('new')
    expect(starState({ earned: true, before: true })).toBe('again')
    expect(starState({ earned: false, before: true })).toBe('kept')
    expect(starState({ earned: false, before: false })).toBe('open')
  })

  it('lists three stars in order, and two for a level without a Dare', () => {
    const stars = {
      win: star(true, true, 'Win'),
      crisp: star(true, false, '17 bites left', '18 bites left'),
      dare: star(false, false, 'Win with 9 plants or fewer', '11 plants'),
    }
    const rows = starRows(stars)
    expect(rows.map((r) => [r.name, r.state])).toEqual([
      ['win', 'again'],
      ['crisp', 'new'],
      ['dare', 'open'],
    ])
    expect(rows.map(starRowAria)).toEqual([
      'Win: earned',
      '17 bites left: earned, new. 18 bites left',
      'Win with 9 plants or fewer: not earned. 11 plants',
    ])
    const practice = starRows({ ...stars, dare: star(false, false, '') })
    expect(practice.map((r) => r.name)).toEqual(['win', 'crisp'])
  })

  it('fills the new stars one after another', () => {
    expect(starDelay(1) - starDelay(0)).toBe(STAR_STAGGER_MS)
    expect(starDelay(0)).toBeGreaterThanOrEqual(0)
  })
})

describe('fitScale: a name too wide for its box is drawn smaller, never under the floor', () => {
  it('leaves a name that fits at its own size', () => {
    expect(fitScale(60, 74)).toBe(1)
    expect(fitScale(74, 74)).toBe(1)
  })

  it('shrinks a name that does not fit until it fits with a pixel in hand', () => {
    const scale = fitScale(78, 74)
    expect(scale).toBeLessThan(1)
    expect(78 * scale).toBeLessThanOrEqual(73)
    // rounded down to a half percent: the largest such share
    expect(scale * 200).toBe(Math.floor(scale * 200))
    expect(78 * (scale + 0.005)).toBeGreaterThan(73)
  })

  it('stops at the floor, where the ellipsis takes over', () => {
    expect(fitScale(200, 74)).toBe(MIN_NAME_FIT)
    expect(fitScale(200, 74, 0.5)).toBe(0.5)
  })

  it('leaves a name it cannot measure (hidden: no width) at its own size', () => {
    expect(fitScale(0, 0)).toBe(1)
    expect(fitScale(80, 0)).toBe(1)
    expect(fitScale(Number.NaN, 74)).toBe(1)
  })
})

describe('trait badges: a word for every trait', () => {
  it('words each of the seven traits, every word its own', () => {
    const traits: InsectTrait[] = ['armoured', 'boss', 'unslowable', 'snips', 'stench', 'heals', 'dashes']
    expect(Object.keys(TRAIT_LABELS).sort()).toEqual([...traits].sort())
    const words = traits.map((t) => TRAIT_LABELS[t])
    expect(words.every((w) => w.trim() !== '')).toBe(true)
    expect(new Set(words).size).toBe(words.length)
  })

  it('reads a wave group with every trait it has', () => {
    const chip: WaveChip = {
      insect: 'rhino',
      name: 'Rhinoceros Beetle',
      size: 1,
      count: 1,
      entrance: 2,
      traits: ['boss', 'unslowable', 'dashes'],
      fresh: true,
    }
    expect(chipLabel(chip)).toBe('1 Rhinoceros Beetle (boss, never slowed, charges) from burrow 2, new')
  })
})

describe('the aim of a bonus: what the description strip says it must be dropped on', () => {
  const held = (aim: TrayBonus['aim'], armed = true): Pick<TrayBonus, 'armed' | 'aim'> => ({ aim, armed })

  it('says nothing for a bonus that may land anywhere', () => {
    expect(AIM_TEXT.field).toBe('')
    expect(aimText([held('field')])).toBe('')
  })

  it('names a plant or a bug for a bonus that must land on one, in words', () => {
    expect(aimText([held('field', false), held('plant')])).toBe(AIM_TEXT.plant)
    expect(aimText([held('insect')])).toBe(AIM_TEXT.insect)
    expect(AIM_TEXT.plant).toMatch(/plant/)
    expect(AIM_TEXT.insect).toMatch(/bug/)
  })

  it('says nothing while no bonus is in hand (a plant is, or nothing)', () => {
    expect(aimText([held('plant', false), held('insect', false)])).toBe('')
    expect(aimText([])).toBe('')
  })

  // Found in review: the contract's comment on PlayingHud.hint can be read as the shell saying the aim
  // first, in the hint's text. The strip then said it twice, and the blurb lost its second line.
  it('is said once, beside the name, also when the hint says it first in its text', () => {
    const blurb = 'Wakes one plant up for a while.'
    const title = 'Compost Tea'
    const plain = { kind: 'hint', title, aim: AIM_TEXT.plant, text: blurb }
    for (const text of [
      blurb,
      `${AIM_TEXT.plant}. ${blurb}`,
      `${AIM_TEXT.plant}.${blurb}`,
      `${AIM_TEXT.plant}: ${blurb}`,
      ` ${AIM_TEXT.plant.toLowerCase()} ${blurb}`,
    ]) {
      expect(hintStrip({ title, text }, [held('plant')]), text).toEqual(plain)
    }
    expect(
      hintStrip({ title: 'Bird Whistle', text: `${AIM_TEXT.insect}. ${blurb}` }, [held('insect')]),
    ).toEqual({ kind: 'hint', title: 'Bird Whistle', aim: AIM_TEXT.insect, text: blurb })
  })

  it('leaves a text alone that only starts like the aim words, or whose bonus is not in hand', () => {
    const text = `${AIM_TEXT.plant}s grow. Then they bloom.`
    expect(hintStrip({ title: 'X', text }, [held('plant')]).text).toBe(text)
    const said = `${AIM_TEXT.plant}. A cup.`
    expect(hintStrip({ title: 'X', text: said }, [held('plant', false)])).toEqual({
      kind: 'hint',
      title: 'X',
      aim: '',
      text: said,
    })
    expect(hintStrip({ title: 'X', text: said }, [held('field')]).text).toBe(said)
  })
})

describe('the rush strip: where the boss bars lie on the top edge of the Call button', () => {
  // in CSS pixels from the button's top edge: `above` is where the tray's row above it ends (negative:
  // above the edge), `title` where its title starts
  it('straddles the edge at its full height when the gap above the button allows', () => {
    expect(stripFit(-8, 18)).toEqual({ top: -6, height: 14 })
    expect(stripFit(-Infinity, 18)).toEqual({ top: -6, height: 14 })
  })

  it('is the small strip in the 6 px gaps of a crowded tray, as before', () => {
    expect(stripFit(-6, 6)).toEqual({ top: -5, height: 10 })
  })

  // Found in review: on a phone on its side 360 px high the bonus cards end 2.9 px inside the button's
  // edge, and the strip at -6 lay 8.9 px over them. It moves down, under the cards and over the title.
  it('moves inside the edge, clear of the cards and of the title, when the cards come down to the button', () => {
    const fit = stripFit(2.9, 14)
    expect(fit.height).toBe(10)
    expect(fit.top).toBeGreaterThanOrEqual(2.9)
    expect(fit.top + fit.height).toBeLessThanOrEqual(14)
  })

  it('keeps clear of the title when nothing can clear both', () => {
    const fit = stripFit(38.9, 14)
    expect(fit.height).toBe(10)
    expect(fit.top + fit.height).toBeLessThanOrEqual(14)
  })
})

describe('boss bars', () => {
  const bar: BossBar = {
    insectId: 7,
    kind: 'rhino',
    name: 'Rhinoceros Beetle',
    hp: 0.6,
    traits: ['boss', 'unslowable', 'dashes'],
    state: 'Charging',
  }
  const hud = (kind: PlayingHud['call']['kind'], bosses: BossBar[]) => ({
    call: { kind, enabled: kind === 'rush', bonus: 15, breaksDare: false },
    bosses,
  })

  it('stand in the slab while the wave is fought, as a strip while a rush is on offer, else nowhere', () => {
    expect(bossPlace(hud('fighting', [bar]))).toBe('slab')
    expect(bossPlace(hud('rush', [bar]))).toBe('strip')
    expect(bossPlace(hud('call', [bar]))).toBeNull()
    expect(bossPlace(hud('over', [bar]))).toBeNull()
    expect(bossPlace(hud('fighting', []))).toBeNull()
  })

  it('read a living boss as at least 1% and a whole percent', () => {
    expect(bossPercent(0.6)).toBe(60)
    expect(bossPercent(0.001)).toBe(1)
    expect(bossPercent(0)).toBe(0)
    expect(bossPercent(1.2)).toBe(100)
    expect(bossHealthText(0.456)).toBe('46% health')
  })

  it('draw every trait but boss beside the name: the bar says that already', () => {
    expect(bossBarTraits(bar.traits)).toEqual(['unslowable', 'dashes'])
    expect(bossBarTraits(['boss'])).toEqual([])
  })

  it('are named by name and traits, and read their health and state', () => {
    expect(bossName(bar)).toBe('Rhinoceros Beetle (boss, never slowed, charges)')
    expect(bossValueText(bar)).toBe('60% health, charging')
    expect(bossValueText({ ...bar, state: '' })).toBe('60% health')
    expect(bossAria(bar)).toBe('Rhinoceros Beetle (boss, never slowed, charges), 60% health, charging')
  })

  it('count the bosses beyond the two bars as "+N", and in words', () => {
    expect(bossesMoreText(0)).toBe('')
    expect(bossesMoreText(2)).toBe('+2')
    expect(bossesMoreLabel(1)).toBe('1 more boss')
    expect(bossesMoreLabel(3)).toBe('3 more bosses')
  })
})
