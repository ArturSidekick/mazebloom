/**
 * What the HUD is told, on the frozen fixture levels and definitions (testkit.ts): every literal here
 * pins a fixture number. The menu built from the shipping campaign is tested in campaign.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { hashWorld, plantAtCell, step } from '../sim/index.ts'
import type { Command, GameDefs, World } from '../sim/types.ts'
import { growNote, reasonText, SELL_NOTE_FULL, SELL_NOTE_WAVE } from './reasons.ts'
import { defaultSave, recordWin } from './save.ts'
import {
  bugsLeft,
  levelCards,
  menuScreen,
  playingHud,
  playScreen,
  resultInfo,
  type UiState,
} from './screen.ts'
import { createWorld, FIRST, ONE_ANT, ROCKERY, TEST_DEFS, TEST_LEVELS, TEST_RULES, TWIN } from './testkit.ts'

const PLANTS = TEST_DEFS.plants
const IDS = TEST_LEVELS.map((l) => l.id)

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

describe('playingHud', () => {
  it('describes a fresh level', () => {
    const world = createWorld(FIRST, 1)
    const hud = playingHud(world, ui())
    expect(hud).toMatchObject({
      levelName: 'First Furrow',
      dew: 110,
      bites: 20,
      maxBites: 20,
      waveNumber: 1,
      waveCount: 6,
      phase: 'calm',
      bugsLeft: 0,
      jar: 0,
      call: { kind: 'call', enabled: true, bonus: 0 },
      selection: null,
      speed: 1,
      paused: false,
      muted: false,
      toast: null,
      caption: null,
    })
    expect(hud.nextWave).toEqual([
      { insect: 'ant', name: 'Garden Ant', size: TEST_DEFS.insects.ant.size, count: 6, entrance: 1 },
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
    })
    expect(hud.bonuses.map((b) => [b.bonus, b.hotkey, b.charges, b.max, b.armed])).toEqual([
      ['spray', 'Q', 2, 2, false],
      ['fire', 'W', 1, 1, false],
    ])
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
    expect(hud.call).toEqual({ kind: 'fighting', enabled: false, bonus: 0 })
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
    expect(hud.call).toEqual({ kind: 'rush', enabled: true, bonus: TEST_RULES.rushBonus })
    expect(hud.nextWave).toEqual([
      { insect: 'ant', name: 'Garden Ant', size: TEST_DEFS.insects.ant.size, count: 8, entrance: 2 },
      { insect: 'rove', name: 'Rove Beetle', size: TEST_DEFS.insects.rove.size, count: 4, entrance: 1 },
    ])
  })

  it('the next wave carries each insect by the name and body size its world gives it', () => {
    // The tray draws the wave's icons by this size; the shipping roster's would be another level's.
    const defs = structuredClone(TEST_DEFS) as GameDefs
    defs.insects.ant.name = 'Sugar Ant'
    defs.insects.ant.size = 0.93
    const hud = playingHud(createWorld(FIRST, 1, defs), ui())
    expect(hud.nextWave).toEqual([{ insect: 'ant', name: 'Sugar Ant', size: 0.93, count: 6, entrance: 1 }])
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
    expect(first.screen).toBe('playing')
    if (first.screen !== 'menu') expect(first.hud.nextWave).not.toBe(world.level.waves[1]!.groups)
  })
})

describe('the selection', () => {
  function withWall(): { world: World; id: number } {
    const world = createWorld(FIRST, 1)
    act(world, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    return { world, id: plantAtCell(world, 4, 4)!.id }
  }

  it('needs both a plant and a place on screen', () => {
    const { world, id } = withWall()
    expect(playingHud(world, ui({ selected: id })).selection).toBeNull()
    expect(
      playingHud(world, ui({ selected: 99, selectionAnchor: { x: 1, y: 2, cell: 40 } })).selection,
    ).toBeNull()
    expect(
      playingHud(world, ui({ selected: -1, selectionAnchor: { x: 1, y: 2, cell: 40 } })).selection,
    ).toBeNull()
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
      sell: { enabled: true, refund: 10, note: SELL_NOTE_FULL },
      grow: [{ into: 'lancegrass', name: 'Lancegrass', cost: 50, enabled: true, note: '' }],
      // the camera's cell size comes along, so the panel can keep clear of the whole cell
      anchor: { x: 300, y: 200, cell: 52 },
    })
  })

  it('a grow the purse cannot pay for is listed with its price, switched off, saying what is missing', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    const sel = playingHud(world, ui({ selected: id, selectionAnchor: { x: 0, y: 0, cell: 40 } })).selection!
    const cost = PLANTS.lancegrass.cost - PLANTS.bramblet.cost
    expect(world.dew).toBeLessThan(cost)
    expect(sel.grow).toEqual([
      {
        into: 'lancegrass',
        name: 'Lancegrass',
        cost,
        enabled: false,
        note: growNote('dew', cost - world.dew),
      },
    ])
    expect(sel.grow[0]!.note).toBe(`Need ${cost - world.dew} more dew`)
  })

  it('a grow during a wave is allowed, so it carries no note', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    const sel = playingHud(world, ui({ selected: id, selectionAnchor: { x: 0, y: 0, cell: 40 } })).selection!
    expect(sel.grow.map((g) => [g.enabled, g.note])).toEqual([[true, '']])
  })

  it('offers every attacker of the level, and nothing for an attacker', () => {
    const world = createWorld(ROCKERY, 1)
    act(world, [
      { type: 'place', plant: 'bramblet', x: 5, y: 5 },
      { type: 'place', plant: 'coilvine', x: 6, y: 5 },
    ])
    const anchor = { x: 0, y: 0, cell: 40 }
    const wall = playingHud(world, ui({ selected: plantAtCell(world, 5, 5)!.id, selectionAnchor: anchor }))
    expect(wall.selection!.grow.map((g) => [g.into, g.cost])).toEqual([
      ['lancegrass', 50],
      ['coilvine', 65],
      ['gumweed', 40],
    ])
    const vine = playingHud(world, ui({ selected: plantAtCell(world, 6, 5)!.id, selectionAnchor: anchor }))
    expect(vine.selection!.grow).toEqual([])
    expect(vine.selection!.sell).toEqual({ enabled: true, refund: 75, note: SELL_NOTE_FULL })
  })

  it('during a wave nothing is sold, and the panel says why', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    const sel = playingHud(world, ui({ selected: id, selectionAnchor: { x: 0, y: 0, cell: 40 } })).selection!
    expect(sel.sell).toEqual({ enabled: false, refund: 7, note: SELL_NOTE_WAVE })
    expect(SELL_NOTE_WAVE).toBe(reasonText('sell', 'wave'))
  })

  it('a plant from an earlier calm sells for less, without the note', () => {
    const { world, id } = withWall()
    act(world, [{ type: 'call' }])
    until(world, () => world.phase === 'calm')
    const sel = playingHud(world, ui({ selected: id, selectionAnchor: { x: 0, y: 0, cell: 40 } })).selection!
    expect(sel.sell).toEqual({ enabled: true, refund: 7, note: '' })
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

  it('a lost level says where it was lost and offers no next level', () => {
    const world = lost()
    const info = resultInfo(world, { newBest: true, nextLevelId: 'next' })
    expect(info).toEqual({
      won: false,
      levelName: 'First Furrow',
      bitesLeft: 0,
      maxBites: 20,
      kills: 0,
      waveNumber: world.wave + 1,
      waveCount: 6,
      newBest: false,
      nextLevelId: null,
    })
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'over', enabled: false, bonus: 0 })
    expect(hud.nextWave).toBeNull()
  })

  it('a won level shows the big button as over too, never as a call with no waves', () => {
    // one ant, no plants: it takes its bite and the level is won
    const world = createWorld(ONE_ANT, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.phase !== 'wave')
    expect(world.phase).toBe('won')
    expect(world.bites).toBe(19)
    const hud = playingHud(world, ui())
    expect(hud.call).toEqual({ kind: 'over', enabled: false, bonus: 0 })
    expect(hud.phase).toBe('won')
  })

  it('playScreen picks the sheet', () => {
    const world = createWorld(FIRST, 1)
    expect(playScreen(world, ui(), null).screen).toBe('playing')
    expect(playScreen(world, ui({ paused: true }), null).screen).toBe('paused')
    const done = lost()
    const screen = playScreen(done, ui({ paused: true }), { newBest: false, nextLevelId: null })
    expect(screen.screen).toBe('result')
    if (screen.screen === 'result') expect(screen.result.won).toBe(false)
    // until the shell says the sheet is due, a finished level still shows its field
    expect(playScreen(done, ui(), null).screen).toBe('playing')
  })
})

describe('the menu', () => {
  it('a new player sees the first level open and the rest locked', () => {
    const screen = menuScreen(TEST_LEVELS, defaultSave())
    expect(screen.screen).toBe('menu')
    expect(
      levelCards(TEST_LEVELS, defaultSave()).map((c) => [c.id, c.number, c.unlocked, c.bestBites]),
    ).toEqual([
      ['first-furrow', 1, true, null],
      ['twin-burrows', 2, false, null],
      ['rockery', 3, false, null],
    ])
  })

  it('shows wins, what they unlocked, and the sound setting', () => {
    const save = { ...recordWin(defaultSave(), IDS, 'first-furrow', 17).save, muted: true }
    const screen = menuScreen(TEST_LEVELS, save)
    if (screen.screen !== 'menu') throw new Error('not a menu')
    expect(screen.muted).toBe(true)
    expect(screen.levels.map((c) => [c.unlocked, c.bestBites, c.maxBites])).toEqual([
      [true, 17, 20],
      [true, null, 20],
      [false, null, 20],
    ])
    expect(screen.levels[0]).toMatchObject({ name: 'First Furrow', blurb: FIRST.blurb })
  })
})
