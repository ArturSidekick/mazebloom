/**
 * What the HUD is told, on the frozen fixture levels and definitions (testkit.ts): every literal here
 * pins a fixture number. The menu built from the shipping campaign is tested in campaign.test.ts; the
 * menu here is built from TEST_CAMPAIGN and TEST_AREAS.
 */
import { describe, expect, it } from 'vitest'
import { hashWorld, plantAtCell, plantCoverage, step } from '../sim/index.ts'
import type { Arrival, Command, Dare, GameDefs, LevelDef, World } from '../sim/types.ts'
import type { StarSet } from '../ui/types.ts'
import {
  FINAL_NOTE,
  growNote,
  reasonText,
  SELL_NOTE_FULL,
  SELL_NOTE_WAVE,
  UPGRADE_NOTE_CAP,
  UPGRADE_NOTE_UNDO,
} from './reasons.ts'
import { defaultSave, recordWin, type SaveData } from './save.ts'
import {
  ALSO_KEY,
  ALSO_TITLE,
  alsoCard,
  arrivalCard,
  arrivalOf,
  bugsLeft,
  dareText,
  guideView,
  iconOf,
  levelCards,
  menuScreen,
  menuView,
  NO_STARS,
  openAreas,
  playingHud,
  playScreen,
  resultInfo,
  selectionCard,
  selectionOf,
  starsKnown,
  statLines,
  traitsOf,
  upgradePreview,
  type ResultMeta,
  type UiState,
} from './screen.ts'
import {
  BURRS,
  CAPPED,
  createWorld,
  DARE_DEW,
  DARE_PLANTS,
  FIRST,
  LONE_ANTS,
  ONE_ANT,
  ROCKERY,
  SHOTS,
  TEST_AREAS,
  TEST_CAMPAIGN,
  TEST_DEFS,
  TEST_RULES,
  TIERS,
  TWIN,
} from './testkit.ts'

const PLANTS = TEST_DEFS.plants
const cost = (plant: keyof typeof PLANTS, tier = 1): number => PLANTS[plant].tiers[tier - 1]!.cost
const ANCHOR = { x: 0, y: 0, cell: 40 }
const TIERS_MET = ['feature:tier2', 'feature:tier3']

function ui(patch: Partial<UiState> = {}): UiState {
  return {
    armed: null,
    selected: -1,
    selectionAnchor: null,
    speed: 1,
    paused: false,
    muted: false,
    toast: null,
    caption: null,
    attempt: 1,
    label: '',
    fresh: [],
    seen: [],
    tutorial: false,
    have: NO_STARS,
    ghostOnField: false,
    ...patch,
  }
}

function meta(patch: Partial<ResultMeta> = {}): ResultMeta {
  return {
    newBest: false,
    nextLevelId: null,
    before: NO_STARS,
    starsTotal: 0,
    starsMax: 9,
    opened: null,
    ...patch,
  }
}

function act(world: World, commands: Command[] = []): void {
  step(world, commands)
  world.events.length = 0
}

function until(world: World, done: () => boolean, limit = 30000): void {
  for (let i = 0; i < limit && !done(); i++) act(world)
  expect(done()).toBe(true)
}

const STARS: StarSet = { win: true, crisp: true, dare: true }
const WIN_ONLY: StarSet = { win: true, crisp: false, dare: false }

describe('playingHud', () => {
  it('describes a fresh level', () => {
    const world = createWorld(FIRST, 1)
    const hud = playingHud(world, ui({ label: '1-1' }))
    expect(hud).toMatchObject({
      levelName: 'First Furrow',
      levelLabel: '1-1',
      dew: 110,
      bites: 20,
      maxBites: 20,
      waveNumber: 1,
      waveCount: 6,
      phase: 'calm',
      bugsLeft: 0,
      jar: 0,
      call: { kind: 'call', enabled: true, bonus: 0, breaksDare: false },
      selection: null,
      hint: null,
      goals: null,
      speed: 1,
      paused: false,
      muted: false,
      toast: null,
      caption: null,
    })
    expect(hud.nextWave).toEqual([
      {
        insect: 'ant',
        name: 'Garden Ant',
        size: TEST_DEFS.insects.ant.size,
        count: 6,
        entrance: 1,
        traits: traitsOf(TEST_DEFS, 'ant'),
        fresh: false,
      },
    ])
  })

  it('lists the tray in level order with hotkeys, prices and what is in hand', () => {
    const world = createWorld(ROCKERY, 1)
    const hud = playingHud(world, ui({ armed: { kind: 'plant', plant: 'coilvine' } }))
    expect(hud.plants.map((p) => [p.plant, p.hotkey, p.cost, p.armed])).toEqual([
      ['bramblet', '1', 10, false],
      ['lancegrass', '2', 60, false],
      ['coilvine', '3', 75, true],
      ['gumweed', '4', 50, false],
    ])
    expect(hud.plants[1]).toMatchObject({
      name: 'Lancegrass',
      role: 'Piercer',
      blurb: PLANTS.lancegrass.blurb,
      fresh: false,
      breaksDare: false,
    })
    expect(hud.bonuses.map((b) => [b.bonus, b.hotkey, b.charges, b.max, b.armed])).toEqual([
      ['spray', 'Q', 2, 2, false],
      ['fire', 'W', 1, 1, false],
    ])
  })

  it('marks as new what the attempt introduces, in the tray and in the wave', () => {
    const world = createWorld(FIRST, 1)
    const hud = playingHud(world, ui({ fresh: ['plant:lancegrass', 'insect:ant', 'bonus:spray'] }))
    expect(hud.plants.map((p) => [p.plant, p.fresh])).toEqual([
      ['bramblet', false],
      ['lancegrass', true],
    ])
    expect(hud.bonuses[0]!.fresh).toBe(true)
    expect(hud.nextWave![0]!.fresh).toBe(true)
  })

  it('marks what the purse cannot pay for', () => {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    const hud = playingHud(world, ui())
    expect(world.dew).toBe(50)
    expect(hud.plants.map((p) => p.affordable)).toEqual([true, false])
  })

  it('bonuses are usable only in a wave, with a charge, off cooldown', () => {
    const world = createWorld(FIRST, 1)
    expect(playingHud(world, ui()).bonuses[0]).toMatchObject({ usable: false, cooldown: 0, charges: 2 })
    act(world, [{ type: 'call' }])
    expect(playingHud(world, ui()).bonuses[0]).toMatchObject({ usable: true, cooldown: 0 })
    act(world, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    const cooling = playingHud(world, ui({ armed: { kind: 'bonus', bonus: 'spray' } })).bonuses[0]!
    expect(cooling).toMatchObject({ usable: false, charges: 1, max: 2, armed: true })
    expect(cooling.cooldown).toBeGreaterThan(0.9)
    expect(cooling.cooldown).toBeLessThanOrEqual(1)
    until(world, () => world.bonusCooldown === 0)
    expect(playingHud(world, ui()).bonuses[0]).toMatchObject({ usable: true, cooldown: 0 })
    act(world, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    until(world, () => world.bonusCooldown === 0)
    expect(playingHud(world, ui()).bonuses[0]).toMatchObject({ usable: false, charges: 0 })
  })

  it('the big button: call in calm, fighting where rushing is off', () => {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'call' }])
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'fighting', enabled: false, bonus: 0, breaksDare: false })
    expect(hud.phase).toBe('wave')
    expect(hud.waveNumber).toBe(1)
    expect(hud.bugsLeft).toBe(6)
    // during a wave the preview is of the wave after it
    expect(hud.nextWave?.map((c) => c.count)).toEqual([10, 6])
  })

  it('the big button: rush once the wave has finished spawning, where the level allows it', () => {
    const world = createWorld(TWIN, 1)
    act(world, [{ type: 'call' }])
    expect(playingHud(world, ui()).call.kind).toBe('fighting')
    until(world, () => world.spawningDone)
    expect(world.phase).toBe('wave')
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'rush', enabled: true, bonus: TEST_RULES.rushBonus, breaksDare: false })
    expect(hud.nextWave?.map((c) => [c.insect, c.name, c.size, c.count, c.entrance])).toEqual([
      ['ant', 'Garden Ant', TEST_DEFS.insects.ant.size, 8, 2],
      ['rove', 'Rove Beetle', TEST_DEFS.insects.rove.size, 4, 1],
    ])
  })

  it('the next wave carries each insect by the name and body size its world gives it', () => {
    // The tray draws the wave's icons by this size; the shipping roster's would be another level's.
    const defs = structuredClone(TEST_DEFS) as GameDefs
    defs.insects.ant.name = 'Sugar Ant'
    defs.insects.ant.size = 0.93
    const hud = playingHud(createWorld(FIRST, 1, defs), ui())
    expect(hud.nextWave).toMatchObject([
      { insect: 'ant', name: 'Sugar Ant', size: 0.93, count: 6, entrance: 1 },
    ])
  })

  it('counts the bugs still to come as well as those on the field', () => {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'call' }])
    expect(world.insects).toHaveLength(1)
    expect(bugsLeft(world)).toBe(6)
  })

  it('passes the shell state through untouched', () => {
    const world = createWorld(FIRST, 1)
    const toast = { id: 3, text: 'Not enough dew', tone: 'warn' as const }
    const caption = { id: 2, text: 'Ready? Call the wave.', target: { kind: 'call' as const }, canSkip: true }
    const hud = playingHud(world, ui({ speed: 3, paused: true, muted: true, toast, caption, attempt: 4 }))
    expect(hud).toMatchObject({ speed: 3, paused: true, muted: true, toast, caption, attempt: 4 })
  })

  it('describes the item in hand until its ghost is on the field', () => {
    const world = createWorld(FIRST, 1)
    expect(playingHud(world, ui({ armed: { kind: 'plant', plant: 'lancegrass' } })).hint).toEqual({
      title: 'Lancegrass, Piercer',
      text: PLANTS.lancegrass.blurb,
    })
    expect(playingHud(world, ui({ armed: { kind: 'bonus', bonus: 'spray' } })).hint).toEqual({
      title: TEST_DEFS.bonuses.spray.name,
      text: TEST_DEFS.bonuses.spray.blurb,
    })
    const over = ui({ armed: { kind: 'plant', plant: 'lancegrass' }, ghostOnField: true })
    expect(playingHud(world, over).hint).toBeNull()
  })

  it('is a pure function of the world and the UI state', () => {
    const world = createWorld(TWIN, 7)
    act(world, [{ type: 'place', plant: 'bramblet', x: 5, y: 1 }, { type: 'call' }])
    for (let i = 0; i < 200; i++) act(world)
    const state = ui({
      selected: 0,
      selectionAnchor: { x: 100, y: 120, cell: 40 },
      armed: { kind: 'bonus', bonus: 'fire' },
    })
    const before = hashWorld(world)
    const events = world.events.length
    const first = playScreen(world, state, null)
    const second = playScreen(world, state, null)
    expect(second).toEqual(first)
    expect(second).not.toBe(first)
    expect(hashWorld(world)).toBe(before)
    expect(world.events).toHaveLength(events)
    // and it never hands out the level's own arrays
    if (first.screen !== 'playing') throw new Error('not playing')
    expect(first.hud.nextWave).not.toBe(world.level.waves[1]!.groups)
  })
})

describe('the goals and the Dare marks', () => {
  const SEEN = ui({ seen: ['feature:stars'] })

  it('stay hidden until the stars card has been seen, and on a level without a Dare', () => {
    expect(playingHud(createWorld(DARE_PLANTS, 1), ui()).goals).toBeNull()
    expect(playingHud(createWorld(LONE_ANTS, 1), SEEN).goals).toBeNull()
  })

  it('show the Crisp threshold and the Dare with its counter', () => {
    const world = createWorld(DARE_PLANTS, 1)
    const have = { win: true, crisp: false, dare: false }
    expect(playingHud(world, { ...SEEN, have }).goals).toEqual({
      crisp: { bites: DARE_PLANTS.crispBites, holding: true },
      dare: {
        kind: 'maxPlants',
        text: 'Win with 2 plants or fewer',
        state: 'open',
        progress: '0/2',
        over: false,
      },
      have,
    })
  })

  it('a counter over its limit in calm reads over, and the call wears the cracked star', () => {
    const world = createWorld(DARE_PLANTS, 1)
    act(world, [
      { type: 'place', plant: 'bramblet', x: 7, y: 7 },
      { type: 'place', plant: 'bramblet', x: 7, y: 1 },
      { type: 'place', plant: 'bramblet', x: 6, y: 7 },
    ])
    const hud = playingHud(world, SEEN)
    expect(hud.goals?.dare).toMatchObject({ state: 'open', progress: '3/2', over: true })
    expect(hud.call).toMatchObject({ kind: 'call', breaksDare: true })
    // without the goals no mark shows
    expect(playingHud(world, ui()).call.breaksDare).toBe(false)
    act(world, [{ type: 'call' }])
    expect(playingHud(world, SEEN).goals?.dare).toMatchObject({ state: 'broken', over: false })
  })

  it('mid-wave, the tray marks a plant that would take the count past the Dare', () => {
    const world = createWorld(DARE_PLANTS, 1)
    act(world, [
      { type: 'place', plant: 'bramblet', x: 7, y: 7 },
      { type: 'place', plant: 'bramblet', x: 7, y: 1 },
      { type: 'call' },
    ])
    expect(playingHud(world, SEEN).plants.map((p) => p.breaksDare)).toEqual([true, true])
    expect(playingHud(world, ui()).plants.map((p) => p.breaksDare)).toEqual([false, false])
  })

  it('on an attempt that started with a tutorial, no goal and no cracked star show, also once the stars card has been seen', () => {
    // a save that met the stars on another level first: the tutorial's own build breaks the Dare
    const TUTORIAL = ui({ seen: ['feature:stars'], tutorial: true })
    expect(starsKnown(SEEN)).toBe(true)
    expect(starsKnown(TUTORIAL)).toBe(false)
    const world = createWorld(DARE_PLANTS, 1)
    act(world, [
      { type: 'place', plant: 'bramblet', x: 7, y: 7 },
      { type: 'place', plant: 'bramblet', x: 7, y: 1 },
      { type: 'place', plant: 'bramblet', x: 6, y: 7 },
    ])
    expect(playingHud(world, SEEN).call.breaksDare).toBe(true)
    const hud = playingHud(world, TUTORIAL)
    expect(hud.goals).toBeNull()
    expect(hud.call.breaksDare).toBe(false)
    // mid-wave, at the limit, the tray would mark both plants
    const fighting = createWorld(DARE_PLANTS, 1)
    act(fighting, [
      { type: 'place', plant: 'bramblet', x: 7, y: 7 },
      { type: 'place', plant: 'bramblet', x: 7, y: 1 },
      { type: 'call' },
    ])
    expect(playingHud(fighting, SEEN).plants.map((p) => p.breaksDare)).toEqual([true, true])
    expect(playingHud(fighting, TUTORIAL).plants.map((p) => p.breaksDare)).toEqual([false, false])
  })

  it('a Dare on dew counts what is committed', () => {
    const world = createWorld(DARE_DEW, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    expect(playingHud(world, SEEN).goals?.dare).toMatchObject({
      text: 'Spend 100 dew or less',
      progress: `${cost('lancegrass')}/100`,
    })
  })
})

describe('the selection', () => {
  function withWall(): { world: World; id: number } {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    return { world, id: plantAtCell(world, 4, 4)!.id }
  }

  function selected(world: World, id: number, patch: Partial<UiState> = {}) {
    return playingHud(world, ui({ selected: id, selectionAnchor: ANCHOR, ...patch })).selection!
  }

  it('needs both a plant and a place on screen', () => {
    const { world, id } = withWall()
    expect(playingHud(world, ui({ selected: id })).selection).toBeNull()
    expect(playingHud(world, ui({ selected: 99, selectionAnchor: ANCHOR })).selection).toBeNull()
    expect(playingHud(world, ui({ selected: -1, selectionAnchor: ANCHOR })).selection).toBeNull()
  })

  it('a wall planted this calm: full refund, and what it can grow into', () => {
    const { world, id } = withWall()
    const sel = playingHud(
      world,
      ui({ selected: id, selectionAnchor: { x: 300, y: 200, cell: 52 } }),
    ).selection
    expect(sel).toEqual({
      plantId: id,
      kind: 'bramblet',
      name: 'Bramblet',
      role: 'Wall',
      blurb: PLANTS.bramblet.blurb,
      tier: 1,
      tiers: PLANTS.bramblet.tiers.length,
      tierCap: 1,
      stats: [],
      status: [],
      upgrade: null,
      sell: { enabled: true, refund: 10, undo: false, note: SELL_NOTE_FULL, breaksDare: false },
      grow: [
        {
          into: 'lancegrass',
          name: 'Lancegrass',
          cost: 50,
          enabled: true,
          note: '',
          final: false,
          breaksDare: false,
        },
      ],
      finalNote: '',
      // the camera's cell size comes along, so the panel can keep clear of the whole cell
      anchor: { x: 300, y: 200, cell: 52 },
    })
  })

  it('a grow the purse cannot pay for is listed with its price, switched off, saying what is missing', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    const sel = selected(world, id)
    const price = cost('lancegrass') - cost('bramblet')
    expect(world.dew).toBeLessThan(price)
    expect(sel.grow).toMatchObject([
      {
        into: 'lancegrass',
        name: 'Lancegrass',
        cost: price,
        enabled: false,
        note: growNote('dew', price - world.dew),
      },
    ])
    expect(sel.grow[0]!.note).toBe(`Need ${price - world.dew} more dew`)
  })

  it('a grow during a wave is allowed, is final, and the panel says so once', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    const sel = selected(world, id)
    expect(sel.grow.map((g) => [g.enabled, g.note, g.final])).toEqual([[true, '', true]])
    expect(sel.finalNote).toBe(FINAL_NOTE)
  })

  it('offers every attacker of the level, and nothing for an attacker', () => {
    const world = createWorld(ROCKERY, 1)
    act(world, [
      { type: 'place', plant: 'bramblet', x: 5, y: 5 },
      { type: 'place', plant: 'coilvine', x: 6, y: 5 },
    ])
    const wall = selected(world, plantAtCell(world, 5, 5)!.id)
    expect(wall.grow.map((g) => [g.into, g.cost])).toEqual([
      ['lancegrass', 50],
      ['coilvine', 65],
      ['gumweed', 40],
    ])
    const vine = selected(world, plantAtCell(world, 6, 5)!.id)
    expect(vine.grow).toEqual([])
    expect(vine.sell).toEqual({
      enabled: true,
      refund: 75,
      undo: false,
      note: SELL_NOTE_FULL,
      breaksDare: false,
    })
  })

  it('during a wave nothing is sold, and the panel says why', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    expect(selected(world, id).sell).toMatchObject({ enabled: false, refund: 7, note: SELL_NOTE_WAVE })
    expect(SELL_NOTE_WAVE).toBe(reasonText('sell', 'wave'))
  })

  it('a plant from an earlier calm sells for less, without the note', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    until(world, () => world.phase === 'calm')
    expect(selected(world, id).sell).toMatchObject({ enabled: true, refund: 7, undo: false, note: '' })
  })

  it('an attacker shows its numbers', () => {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    const sel = selected(world, 0)
    expect(sel.stats).toEqual([
      { label: 'Damage', value: '10', next: null },
      { label: 'Reach', value: '4', next: null },
      { label: 'Every', value: '1s', next: null },
      { label: 'Pierces', value: '3', next: null },
    ])
  })

  it('a plant placed mid-wave says it is rooting', () => {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'call' }])
    act(world, [{ type: 'place', plant: 'bramblet', x: 7, y: 7 }])
    const status = selected(world, 0).status
    expect(status).toHaveLength(1)
    expect(status[0]).toMatchObject({ kind: 'rooting', label: 'Rooting' })
    expect(status[0]!.seconds).toBeGreaterThan(0)
  })
})

describe('tiers on the selection', () => {
  function lance(level: LevelDef = TIERS): World {
    const world = createWorld(level, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 2, y: 0 }])
    return world
  }

  it('no upgrade is offered until the tier has been met', () => {
    const world = lance()
    expect(selectionOf(world, world.plants[0]!, ui(), ANCHOR).upgrade).toBeNull()
    expect(upgradePreview(world, 0, ui())).toBeNull()
  })

  it('a tier met in the save, or introduced on this attempt, is offered with its price and perk', () => {
    const world = lance()
    for (const met of [ui({ seen: TIERS_MET }), ui({ fresh: ['feature:tier2'] })]) {
      const sel = selectionOf(world, world.plants[0]!, met, ANCHOR)
      expect(sel).toMatchObject({ tier: 1, tiers: 3, tierCap: 3 })
      expect(sel.upgrade).toEqual({
        toTier: 2,
        cost: cost('lancegrass', 2),
        enabled: true,
        final: false,
        breaksDare: false,
        perk: 'Sharper blade',
        // placed in this calm: a sale takes the tier back with the plant, which the sell note says
        note: '',
      })
      // the numbers the next tier changes
      expect(sel.stats[0]).toEqual({ label: 'Damage', value: '10', next: '14' })
      expect(sel.stats[1]).toEqual({ label: 'Reach', value: '4', next: null })
    }
  })

  it('the cells of the next tier are previewed while it is on offer', () => {
    const world = lance()
    act(world, [{ type: 'upgrade', x: 2, y: 0 }])
    expect(world.plants[0]!.tier).toBe(2)
    const preview = upgradePreview(world, 0, ui({ seen: TIERS_MET }))
    expect(preview).toEqual(plantCoverage(world, 'lancegrass', 2, 0, 3))
    expect(preview!.length).toBeGreaterThan(plantCoverage(world, 'lancegrass', 2, 0, 2).length)
  })

  it('a tier the level caps away is shown switched off, says why, and is not previewed', () => {
    const world = lance(CAPPED)
    act(world, [{ type: 'upgrade', x: 2, y: 0 }])
    const sel = selectionOf(world, world.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(sel.tierCap).toBe(2)
    expect(sel.upgrade).toMatchObject({ toTier: 3, enabled: false, note: UPGRADE_NOTE_CAP })
    expect(upgradePreview(world, 0, ui({ seen: TIERS_MET }))).toBeNull()
  })

  it('a plant of this calm sells back whole; an upgrade on an older plant sells back as an undo', () => {
    const world = lance()
    act(world, [{ type: 'upgrade', x: 2, y: 0 }])
    const now = selectionOf(world, world.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(now.sell).toMatchObject({ undo: false, refund: cost('lancegrass') + cost('lancegrass', 2) })

    const older = lance()
    act(older, [{ type: 'call' }])
    until(older, () => older.phase === 'calm')
    act(older, [{ type: 'upgrade', x: 2, y: 0 }])
    const sel = selectionOf(older, older.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(sel.sell).toMatchObject({
      enabled: true,
      undo: true,
      refund: cost('lancegrass', 2),
      note: 'Back to tier 1',
    })
  })

  it('the upgrade promises an Undo only on a plant that stood through a call (rows 131, 133)', () => {
    // placed in this calm: the sell button will read "Sell" and return everything, so no Undo is promised
    const fresh = lance()
    const now = selectionOf(fresh, fresh.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(now.upgrade).toMatchObject({ enabled: true, final: false, note: '' })
    expect(now.sell.note).toBe(SELL_NOTE_FULL)
    act(fresh, [{ type: 'upgrade', x: 2, y: 0 }])
    const raised = selectionOf(fresh, fresh.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(raised.sell).toMatchObject({ undo: false, note: SELL_NOTE_FULL })
    expect(raised.upgrade).toMatchObject({ toTier: 3, note: '' })

    // stood through a call: the purchase is taken back by the Undo it promises
    const older = lance()
    act(older, [{ type: 'call' }])
    until(older, () => older.phase === 'calm')
    const before = selectionOf(older, older.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(before.upgrade).toMatchObject({ enabled: true, final: false, note: UPGRADE_NOTE_UNDO })
    act(older, [{ type: 'upgrade', x: 2, y: 0 }])
    const after = selectionOf(older, older.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(after.sell.undo).toBe(true)
    expect(after.upgrade).toMatchObject({ toTier: 3, note: UPGRADE_NOTE_UNDO })
  })

  it('in a wave an upgrade is final, and the panel says so', () => {
    const world = lance()
    act(world, [{ type: 'call' }])
    const sel = selectionOf(world, world.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR)
    expect(sel.upgrade).toMatchObject({ enabled: true, final: true, note: '' })
    expect(sel.finalNote).toBe(FINAL_NOTE)
  })

  it('the panel opens as a card with the same words', () => {
    const world = lance()
    const card = selectionCard(selectionOf(world, world.plants[0]!, ui({ seen: TIERS_MET }), ANCHOR))
    expect(card).toMatchObject({
      title: 'Lancegrass',
      tag: 'Tier 1 of 3',
      icon: { kind: 'plant', plant: 'lancegrass' },
    })
    expect(card.lines).toContain(PLANTS.lancegrass.blurb)
    expect(card.stats.length).toBeGreaterThan(0)
  })
})

describe('the four plants of slice 1 on the selection (SHOTS, BURRS)', () => {
  /** A world on `level` with one `kind` planted at (x, y) and raised to `tier`; the plant's id. */
  function standing(level: LevelDef, kind: keyof typeof PLANTS, x: number, y: number, tier = 1) {
    const world = createWorld(level, 1)
    act(world, [{ type: 'place', plant: kind, x, y }])
    for (let t = 1; t < tier; t++) act(world, [{ type: 'upgrade', x, y }])
    const plant = plantAtCell(world, x, y)
    expect(plant).toMatchObject({ kind, tier })
    return { world, plant: plant! }
  }

  const lines = (level: LevelDef, kind: keyof typeof PLANTS, x: number, y: number, tier: number) => {
    const { world, plant } = standing(level, kind, x, y, tier)
    return selectionOf(world, plant, ui({ seen: TIERS_MET }), ANCHOR).stats
  }

  it('a Scatterpod: its band with the hollow, its burst and its cap, and what the next tier changes', () => {
    expect(lines(SHOTS, 'scatterpod', 2, 0, 1)).toEqual([
      { label: 'Damage', value: '22', next: '31' },
      { label: 'Every', value: '2.2s', next: null },
      { label: 'Range', value: '2 to 4.5', next: null },
      { label: 'Splash', value: '1, up to 4 bugs', next: null },
    ])
    expect(lines(SHOTS, 'scatterpod', 2, 0, 2)[3]).toEqual({
      label: 'Splash',
      value: '1, up to 4 bugs',
      next: '1.5, up to 6 bugs',
    })
  })

  it('an Arrowleaf: "Range 3 to 5.5", and the reach of tier 3 beside it', () => {
    expect(lines(SHOTS, 'arrowleaf', 2, 0, 2)).toEqual([
      { label: 'Damage', value: '84', next: null },
      { label: 'Every', value: '2.5s', next: null },
      { label: 'Range', value: '3 to 5.5', next: '3 to 7' },
    ])
  })

  it('a Duskbloom: a band from its own cell, and double to the limping, triple at tier 3', () => {
    expect(lines(SHOTS, 'duskbloom', 2, 0, 1)).toEqual([
      { label: 'Damage', value: '12', next: '17' },
      { label: 'Every', value: '0.8s', next: null },
      { label: 'Range', value: 'up to 2.5', next: null },
      { label: 'Limping', value: 'Double', next: null },
    ])
    expect(lines(SHOTS, 'duskbloom', 2, 0, 2)[3]).toEqual({
      label: 'Limping',
      value: 'Double',
      next: 'Triple',
    })
  })

  it('a Hitchburr: "Burr 1 a cell for 16 cells", and the hops only where a tier has them', () => {
    expect(lines(BURRS, 'hitchburr', 2, 0, 1)).toEqual([
      { label: 'Burr', value: '1 a cell for 16 cells', next: '1.4 a cell for 16 cells' },
      { label: 'Every', value: '0.8s', next: null },
      { label: 'Reach', value: '1.5', next: null },
    ])
    expect(lines(BURRS, 'hitchburr', 2, 0, 2)).toEqual([
      { label: 'Burr', value: '1.4 a cell for 16 cells', next: null },
      { label: 'Every', value: '0.8s', next: null },
      { label: 'Reach', value: '1.5', next: null },
      { label: 'Hops', value: '0', next: '2' },
    ])
  })

  it('at the top tier nothing is offered and no line names a next value', () => {
    for (const kind of ['scatterpod', 'arrowleaf', 'duskbloom'] as const) {
      const { world, plant } = standing(SHOTS, kind, 2, 0, 3)
      const sel = selectionOf(world, plant, ui({ seen: TIERS_MET }), ANCHOR)
      expect(sel.upgrade).toBeNull()
      expect(sel.stats.length).toBeGreaterThan(0)
      expect(sel.stats.every((l) => l.next === null)).toBe(true)
      expect(upgradePreview(world, plant.id, ui({ seen: TIERS_MET }))).toBeNull()
    }
    expect(lines(BURRS, 'hitchburr', 2, 0, 3)).toContainEqual({ label: 'Hops', value: '2', next: null })
  })

  it('with no tier met, the lines stand alone', () => {
    const { world, plant } = standing(SHOTS, 'arrowleaf', 2, 0)
    const sel = selectionOf(world, plant, ui(), ANCHOR)
    expect(sel.upgrade).toBeNull()
    expect(sel.stats.every((l) => l.next === null)).toBe(true)
  })

  it('the upgrade offers the perk of the next tier, and its card holds the same lines', () => {
    const { world, plant } = standing(SHOTS, 'duskbloom', 2, 0, 2)
    const sel = selectionOf(world, plant, ui({ seen: TIERS_MET }), ANCHOR)
    expect(sel.upgrade).toMatchObject({
      toTier: 3,
      cost: cost('duskbloom', 3),
      perk: 'Triple to the limping',
    })
    const card = selectionCard(sel)
    expect(card).toMatchObject({ title: 'Duskbloom', tag: 'Tier 2 of 3' })
    expect(card.stats).toEqual(sel.stats)
    expect(card.lines).toContain('Triple to the limping')
  })

  it("the next tier's outlined cells: an Arrowleaf's longer band, still stopped by the rock", () => {
    // (1, 2) looks east along the rock's row: the rock (5, 2) hides the cells behind it at every tier
    const { world, plant } = standing(SHOTS, 'arrowleaf', 1, 2, 2)
    const preview = upgradePreview(world, plant.id, ui({ seen: TIERS_MET }))
    expect(preview).toEqual(plantCoverage(world, 'arrowleaf', 1, 2, 3))
    const now = new Set(plantCoverage(world, 'arrowleaf', 1, 2, 2))
    expect(preview!.some((cell) => !now.has(cell))).toBe(true)
    for (const x of [6, 7, 8]) expect(preview).not.toContain(2 * SHOTS.cols + x)
  })

  it('a Hitchburr and a Scatterpod preview the next tier as well (their cells may not move)', () => {
    for (const [level, kind] of [
      [BURRS, 'hitchburr'],
      [SHOTS, 'scatterpod'],
      [SHOTS, 'duskbloom'],
    ] as const) {
      const { world, plant } = standing(level, kind, 2, 0)
      expect(upgradePreview(world, plant.id, ui({ seen: TIERS_MET }))).toEqual(
        plantCoverage(world, kind, 2, 0, 2),
      )
    }
  })

  it('the tray of eight: every plant with its price and a hotkey of its own', () => {
    const world = createWorld(SHOTS, 1)
    const hud = playingHud(world, ui({ armed: { kind: 'plant', plant: 'arrowleaf' } }))
    expect(hud.plants.map((p) => [p.plant, p.hotkey, p.cost, p.armed])).toEqual(
      SHOTS.plants.map((id, i) => [id, String(i + 1), cost(id), id === 'arrowleaf']),
    )
    expect(hud.hint).toEqual({ title: 'Arrowleaf, Sniper', text: PLANTS.arrowleaf.blurb })
  })

  it('a new plant is worded on its arrival card and in the guide from the definitions', () => {
    for (const id of ['scatterpod', 'hitchburr', 'arrowleaf', 'duskbloom'] as const) {
      const card = arrivalCard({ kind: 'plant', id }, TEST_DEFS, 'new')
      expect(card).toMatchObject({ key: `plant:${id}`, title: PLANTS[id].name, tag: PLANTS[id].role })
      expect(card.lines).toEqual([PLANTS[id].blurb, `Plant it for ${cost(id)} dew.`])
    }
    expect(
      guideView(['plant:hitchburr', 'plant:bramblet'], TEST_DEFS).groups[0]!.entries.map((e) => e.key),
    ).toEqual(['plant:bramblet', 'plant:hitchburr'])
  })

  it('a wall grows into each new attacker of the tray, at the difference of the first tiers', () => {
    const world = createWorld(SHOTS, 1)
    act(world, [{ type: 'place', plant: 'bramblet', x: 2, y: 0 }])
    const grow = selected(world, plantAtCell(world, 2, 0)!.id).grow
    expect(grow.map((g) => [g.into, g.cost])).toEqual(
      SHOTS.plants.filter((id) => !PLANTS[id].wall).map((id) => [id, cost(id) - cost('bramblet')]),
    )
  })

  function selected(world: World, id: number) {
    return playingHud(world, ui({ selected: id, selectionAnchor: ANCHOR })).selection!
  }
})

describe('stat lines of a shot or a burr', () => {
  const shot = {
    kind: 'shot',
    minRange: 0,
    maxRange: 3,
    damage: 10,
    interval: 1,
    target: 'weakest',
    wallsBlock: true,
  } as const
  const burr = {
    kind: 'burr',
    range: 1.5,
    interval: 1,
    perCell: 2,
    targets: 1,
    target: 'toughest',
    hops: 0,
  } as const

  it('a limp of 1 is no limp and earns no line; any other multiplier is worded', () => {
    expect(statLines({ ...shot, limp: 1 }, null).map((l) => l.label)).toEqual(['Damage', 'Every', 'Range'])
    expect(statLines({ ...shot, limp: 1.5 }, null)[3]).toEqual({
      label: 'Limping',
      value: '1.5 times',
      next: null,
    })
    expect(statLines({ ...shot }, { ...shot, limp: 2 })[3]).toEqual({
      label: 'Limping',
      value: 'None',
      next: 'Double',
    })
  })

  it('a splash without a cap names no count', () => {
    expect(statLines({ ...shot, splash: 1 }, null)[3]).toEqual({ label: 'Splash', value: '1', next: null })
  })

  it('a burr that never wears off says so by naming no wear', () => {
    expect(statLines(burr, null)[0]).toEqual({ label: 'Burr', value: '2 a cell', next: null })
  })

  it('never more than four lines: past four, the interval gives way', () => {
    const both = statLines({ ...shot, splash: 1, maxTargets: 3, limp: 2 }, null)
    expect(both.map((l) => l.label)).toEqual(['Damage', 'Range', 'Splash', 'Limping'])
    const many = statLines({ ...burr, hops: 1, targets: 3 }, null)
    expect(many.map((l) => l.label)).toEqual(['Burr', 'Reach', 'Hops', 'Bugs'])
    expect(many[3]).toEqual({ label: 'Bugs', value: '3', next: null })
  })
})

describe('the end of a level', () => {
  function lost(): World {
    const world = createWorld(FIRST, 1)
    for (let i = 0; i < 200000 && world.phase !== 'lost'; i++) {
      act(world, world.phase === 'calm' ? [{ type: 'call' }] : [])
    }
    expect(world.phase).toBe('lost')
    return world
  }

  function won(): World {
    // one ant, no plants: it takes its bite and the level is won
    const world = createWorld(ONE_ANT, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.phase !== 'wave')
    expect(world.phase).toBe('won')
    return world
  }

  it('a lost level says where it was lost, earns no star and offers no next level', () => {
    const world = lost()
    const info = resultInfo(world, meta({ newBest: true, nextLevelId: 'next', opened: 'Two' }), '1-1')
    expect(info).toMatchObject({
      won: false,
      levelName: 'First Furrow',
      label: '1-1',
      bitesLeft: 0,
      maxBites: 20,
      kills: 0,
      waveNumber: world.wave + 1,
      waveCount: 6,
      newBest: false,
      opened: null,
      nextLevelId: null,
    })
    expect([info.stars.win.earned, info.stars.crisp.earned, info.stars.dare.earned]).toEqual([
      false,
      false,
      false,
    ])
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'over', enabled: false, bonus: 0, breaksDare: false })
    expect(hud.nextWave).toBeNull()
  })

  it('a won level shows the big button as over too, never as a call with no waves', () => {
    const world = won()
    expect(world.bites).toBe(19)
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'over', enabled: false, bonus: 0, breaksDare: false })
    expect(hud.phase).toBe('won')
  })

  it('a win lists its stars, and which of them were held before', () => {
    const world = won()
    const info = resultInfo(
      world,
      meta({
        newBest: true,
        nextLevelId: 'next',
        before: WIN_ONLY,
        starsTotal: 4,
        starsMax: 9,
        opened: 'Two',
      }),
    )
    expect(info).toMatchObject({
      won: true,
      newBest: true,
      nextLevelId: 'next',
      starsTotal: 4,
      starsMax: 9,
      opened: 'Two',
    })
    expect(info.stars.win).toMatchObject({ earned: true, before: true })
    expect(info.stars.crisp).toMatchObject({ earned: true, before: false })
    expect(info.stars.crisp.detail).toContain('19')
    // a level without a Dare has two stars: the third is empty words
    expect(info.stars.dare).toEqual({ earned: false, before: false, text: '', detail: '' })
  })

  it('the Dare star of a won Dare level says what was done', () => {
    const world = createWorld({ ...DARE_PLANTS, waves: ONE_ANT.waves }, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.phase !== 'wave')
    const info = resultInfo(world, meta())
    expect(info.stars.dare).toMatchObject({ earned: true, before: false, text: 'Win with 2 plants or fewer' })
    expect(info.stars.dare.detail).not.toBe('')
  })

  it('playScreen picks the sheet', () => {
    const world = createWorld(FIRST, 1)
    expect(playScreen(world, ui(), null).screen).toBe('playing')
    expect(playScreen(world, ui({ paused: true }), null).screen).toBe('paused')
    const done = lost()
    const screen = playScreen(done, ui({ paused: true, label: '1-1' }), meta())
    expect(screen.screen).toBe('result')
    if (screen.screen === 'result') expect(screen.result).toMatchObject({ won: false, label: '1-1' })
    // until the shell says the sheet is due, a finished level still shows its field
    expect(playScreen(done, ui(), null).screen).toBe('playing')
  })
})

describe('words', () => {
  it('a Dare in a sentence', () => {
    const cases: [Dare, string][] = [
      [{ kind: 'maxPlants', count: 3 }, 'Win with 3 plants or fewer'],
      [{ kind: 'maxPlants', count: 1, attackersOnly: true }, 'Win with 1 attacker or fewer'],
      [{ kind: 'maxDew', amount: 300 }, 'Spend 300 dew or less'],
      [{ kind: 'neverSell' }, 'Never dig up a plant'],
    ]
    for (const [dare, text] of cases) expect(dareText(dare, TEST_DEFS)).toBe(text)
  })

  it('an icon and its arrival are one thing', () => {
    const arrivals: Arrival[] = [
      { kind: 'plant', id: 'lancegrass' },
      { kind: 'insect', id: 'shield' },
      { kind: 'bonus', id: 'fire' },
      { kind: 'feature', id: 'rush' },
    ]
    for (const arrival of arrivals) expect(arrivalOf(iconOf(arrival))).toEqual(arrival)
  })
})

describe('cards and the guide', () => {
  it('a card for something new and the same card asked for again differ only in the kicker', () => {
    const fresh = arrivalCard({ kind: 'plant', id: 'lancegrass' }, TEST_DEFS, 'new')
    const asked = arrivalCard({ kind: 'plant', id: 'lancegrass' }, TEST_DEFS, 'reference')
    expect(fresh).toMatchObject({ key: 'plant:lancegrass', kicker: 'New plant', title: 'Lancegrass' })
    expect(asked).toEqual({ ...fresh, kicker: 'Plant' })
    expect(arrivalCard({ kind: 'insect', id: 'shield' }, TEST_DEFS, 'new').kicker).toBe('New bug')
    expect(arrivalCard({ kind: 'bonus', id: 'fire' }, TEST_DEFS, 'new').kicker).toBe('New bonus')
    expect(arrivalCard({ kind: 'feature', id: 'rush' }, TEST_DEFS, 'new').kicker).toBe('New rule')
  })

  it('the rush card speaks of the bonus the rules give', () => {
    const card = arrivalCard({ kind: 'feature', id: 'rush' }, TEST_DEFS, 'new')
    expect(card.lines.join(' ')).toContain(String(TEST_RULES.rushBonus))
  })

  it('the list card names the rest, one line each', () => {
    const rest: Arrival[] = [
      { kind: 'insect', id: 'shield' },
      { kind: 'bonus', id: 'fire' },
    ]
    const card = alsoCard(rest, TEST_DEFS)
    expect(card).toMatchObject({ key: ALSO_KEY, title: ALSO_TITLE })
    expect(card.also.map((entry) => entry.key)).toEqual(['insect:shield', 'bonus:fire'])
  })

  it('the guide holds what was seen, in its groups and in definition order', () => {
    const view = guideView(
      ['feature:rush', 'bonus:fire', 'insect:shield', 'plant:gumweed', 'plant:lancegrass'],
      TEST_DEFS,
    )
    expect(view.groups.map((group) => [group.title, group.entries.map((entry) => entry.key)])).toEqual([
      ['Plants', ['plant:lancegrass', 'plant:gumweed']],
      ['Bugs', ['insect:shield']],
      ['Bonuses', ['bonus:fire']],
      ['Rules', ['feature:rush']],
    ])
    expect(guideView([], TEST_DEFS).groups).toEqual([])
  })

  it('stat lines name what changes and what does not', () => {
    const now = PLANTS.coilvine.tiers[0]!.attack
    const next = PLANTS.coilvine.tiers[2]!.attack
    expect(statLines(now, next)).toEqual([
      { label: 'Damage', value: '28', next: '40' },
      { label: 'Every', value: '1.4s', next: null },
      { label: 'Bugs', value: '1', next: '2' },
    ])
  })
})

describe('the menu', () => {
  const a = (id: string): LevelDef => TEST_CAMPAIGN.find((level) => level.id === id)!
  function winning(save: SaveData, ids: string[], stars: StarSet = STARS, bites = 18): SaveData {
    let next = save
    for (const id of ids) next = recordWin(next, a(id), stars, bites).save
    return next
  }

  it('a new player sees the first two levels of the first area open, labelled by area', () => {
    const cards = levelCards(TEST_CAMPAIGN, TEST_AREAS, TEST_DEFS, defaultSave())
    expect(cards.map((c) => [c.id, c.number, c.label, c.unlocked, c.bestBites])).toEqual([
      ['a1', 1, '1-1', true, null],
      ['a2', 2, '1-2', true, null],
      ['a3', 3, '1-3', false, null],
      ['a4', 4, '1-4', false, null],
      ['a5', 5, '1-5', false, null],
      ['b1', 6, '2-1', false, null],
      ['b2', 7, '2-2', false, null],
      ['b3', 8, '2-3', false, null],
      ['b4', 9, '2-4', false, null],
      ['b5', 10, '2-5', false, null],
    ])
    // a locked level of an open area says what opens it; one in a locked area leaves that to the area
    expect(cards[2]!.lockNote).toBe('Win 1-1 or 1-2 first')
    expect(cards[3]!.lockNote).toBe('Win 2 of 1-1, 1-2 and 1-3 first')
    expect(cards[5]!.lockNote).toBe('')
    expect(cards[0]).toMatchObject({
      stars: NO_STARS,
      crispText: expect.stringContaining('17'),
      dareText: 'Win with 3 plants or fewer',
      maxBites: 20,
    })
  })

  it('the areas: the second opens on stars and wins in the first, and says what it lacks', () => {
    const view = menuView(TEST_CAMPAIGN, TEST_AREAS, TEST_DEFS, defaultSave(), null)
    expect(view.areas.map((area) => [area.name, area.unlocked, area.levels.length])).toEqual([
      ['One', true, 5],
      ['Two', false, 5],
    ])
    expect(view.areas[1]!.lockNote).toBe('Earn 5 more stars and win 3 more levels in One')
    expect(view).toMatchObject({ stars: 0, starsMax: 30, focus: 'a1' })
    expect(openAreas(TEST_CAMPAIGN, TEST_AREAS, defaultSave())).toEqual(['One'])

    const opened = winning(defaultSave(), ['a1', 'a2', 'a3'])
    expect(openAreas(TEST_CAMPAIGN, TEST_AREAS, opened)).toEqual(['One', 'Two'])
    const after = menuView(TEST_CAMPAIGN, TEST_AREAS, TEST_DEFS, opened, null)
    expect(after.areas[1]).toMatchObject({ unlocked: true, lockNote: '' })
    expect(after.areas[0]).toMatchObject({ stars: 9, starsMax: 15 })
    expect(after.stars).toBe(9)
  })

  it('shows wins, their stars, what they unlocked, and the sound setting', () => {
    const won = winning(defaultSave(), ['a1'], WIN_ONLY, 12)
    const save: SaveData = { ...won, settings: { ...won.settings, muted: true } }
    const screen = menuScreen(TEST_CAMPAIGN, TEST_AREAS, TEST_DEFS, save)
    if (screen.screen !== 'menu') throw new Error('not a menu')
    expect(screen.muted).toBe(true)
    const levels = screen.areas[0]!.levels
    expect(levels.map((c) => [c.unlocked, c.bestBites, c.stars.win, c.stars.crisp])).toEqual([
      [true, 12, true, false],
      [true, null, false, false],
      [true, null, false, false],
      [false, null, false, false],
      [false, null, false, false],
    ])
    expect(levels[0]).toMatchObject({ name: 'a1', blurb: '' })
  })

  it('the level just left is focused while it is unwon', () => {
    expect(menuView(TEST_CAMPAIGN, TEST_AREAS, TEST_DEFS, defaultSave(), 'a2').focus).toBe('a2')
  })
})
