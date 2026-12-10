import { describe, expect, it } from 'vitest'
import {
  bonusAria,
  bugsLeftLabel,
  callAria,
  callTitle,
  chipsKey,
  clamp,
  COUNT_UP_MS,
  countUp,
  fraction,
  groupChips,
  levelAria,
  levelStatus,
  listKey,
  nextSpeed,
  percent,
  pips,
  plantAria,
  resultKillsLine,
  resultTitle,
  resultWaveLine,
  speedLabel,
} from './format.ts'
import type { LevelCard, TrayBonus, TrayPlant, WaveChip } from './types.ts'

const ants = (count: number, entrance: number, size = 0.5): WaveChip => ({
  insect: 'ant',
  name: 'Garden Ant',
  size,
  count,
  entrance,
})
const roves = (count: number, entrance: number): WaveChip => ({
  insect: 'rove',
  name: 'Rove Beetle',
  size: 0.55,
  count,
  entrance,
})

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
    expect(groups[0]!.items).toEqual([{ insect: 'ant', name: 'Garden Ant', size: 0.5, count: 12 }])
    expect(groups[1]!.items.map((i) => `${i.count} ${i.insect}`)).toEqual(['8 rove', '14 ant'])
  })

  it('adds up repeated groups of one insect from one burrow', () => {
    const groups = groupChips([ants(8, 1), roves(5, 1), ants(8, 1)])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.items).toEqual([
      { insect: 'ant', name: 'Garden Ant', size: 0.5, count: 16 },
      { insect: 'rove', name: 'Rove Beetle', size: 0.55, count: 5 },
    ])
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
    expect(chipsKey(null)).toBe('')
    expect(listKey(['a', 2, true])).toBe('a|2|true')
  })
})

describe('the Call button', () => {
  const wave = [ants(8, 1), roves(4, 2)]

  it('offers the next wave in calm', () => {
    const hud = {
      call: { kind: 'call', enabled: true, bonus: 0 },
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
      call: { kind: 'rush', enabled: true, bonus: 15 },
      phase: 'wave',
      bugsLeft: 6,
      waveNumber: 4,
      nextWave: wave,
    } as const
    expect(callTitle(hud)).toBe('Rush +15')
    expect(callAria(hud)).toContain('Rush the next wave for 15 dew')
  })

  it('counts the bugs left while fighting', () => {
    const hud = {
      call: { kind: 'fighting', enabled: false, bonus: 0 },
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
      call: { kind: 'over', enabled: false, bonus: 0 },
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
})

describe('level cards', () => {
  const card: LevelCard = {
    id: 'twin-burrows',
    number: 2,
    name: 'Twin Burrows',
    blurb: 'Two trails.',
    unlocked: true,
    bestBites: 17,
    maxBites: 20,
  }

  it('shows the best result as bites left out of the maximum', () => {
    expect(levelStatus(card)).toBe('17 / 20')
    expect(levelAria(card)).toBe('Level 2, Twin Burrows. Two trails. Best: 17 of 20 bites left.')
  })

  it('says when a level was never won', () => {
    expect(levelStatus({ ...card, bestBites: null })).toBe('Not won yet')
    expect(levelAria({ ...card, bestBites: null })).toContain('Not won yet.')
  })

  it('says what unlocks a locked level', () => {
    expect(levelStatus({ ...card, unlocked: false })).toBe('Win level 1 first')
    expect(levelStatus({ ...card, unlocked: false, number: 1 })).toBe('Locked')
    expect(levelAria({ ...card, unlocked: false })).toContain('Locked. Win level 1 first.')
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
})
