/**
 * What the shell tells the HUD and the renderer about the insects and bonuses of slice 2: boss bars,
 * trait badges, the five bonus slots and what each must be dropped on, the wilted and hasted statuses,
 * the level card's boss, and the insect the field rings (ViewState.markedInsect). On the frozen fixture
 * levels and definitions (testkit.ts): every literal here pins a fixture number.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT } from '../sim/constants.ts'
import { arrivalKey, plantAtCell, step } from '../sim/index.ts'
import type { Command, LevelDef, World } from '../sim/types.ts'
import { startAttempt } from './cards.ts'
import { ghostFor } from './input.ts'
import { defaultSave } from './save.ts'
import {
  aimOf,
  arrivalCard,
  bossBars,
  CHARGING,
  hasBoss,
  levelCards,
  markedInsect,
  NO_STARS,
  playingHud,
  selectionOf,
  statusOf,
  traitsOf,
  type UiState,
} from './screen.ts'
import { CHARGE, createWorld, DROPS, FIRST, SNIPS, STENCH, TEST_AREAS, TEST_DEFS, wave } from './testkit.ts'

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

function act(world: World, commands: Command[] = []): void {
  step(world, commands)
  world.events.length = 0
}

function until(world: World, done: () => boolean, limit = 30000): void {
  for (let i = 0; i < limit && !done(); i++) act(world)
  expect(done()).toBe(true)
}

const ANCHOR = { x: 0, y: 0, cell: 40 }
const RHINO_TRAITS = ['boss', 'unslowable', 'dashes', 'armoured']
const rhinoOut = (world: World) => () => world.insects.some((i) => i.kind === 'rhino')

describe('trait badges (InsectTrait)', () => {
  it('boss first, then one per ability in the order of the definition, then armoured', () => {
    expect(traitsOf(TEST_DEFS, 'rhino')).toEqual(RHINO_TRAITS)
    expect(traitsOf(TEST_DEFS, 'leafcutter')).toEqual(['snips'])
    expect(traitsOf(TEST_DEFS, 'nurse')).toEqual(['heals'])
    expect(traitsOf(TEST_DEFS, 'stink')).toEqual(['stench'])
    expect(traitsOf(TEST_DEFS, 'shield')).toEqual(['armoured'])
    expect(traitsOf(TEST_DEFS, 'ant')).toEqual([])
  })

  it('come from the definitions the world plays by', () => {
    const defs = {
      ...TEST_DEFS,
      insects: {
        ...TEST_DEFS.insects,
        ant: { ...TEST_DEFS.insects.ant, abilities: [{ kind: 'unslowable' as const }], boss: true },
      },
    }
    expect(traitsOf(defs, 'ant')).toEqual(['boss', 'unslowable'])
  })

  it('wave chips and arrival cards wear them; a boss card says Boss', () => {
    const world = createWorld(CHARGE, 1)
    expect(playingHud(world, ui()).nextWave?.[0]).toMatchObject({ insect: 'rhino', traits: RHINO_TRAITS })
    const card = arrivalCard({ kind: 'insect', id: 'rhino' }, TEST_DEFS, 'new')
    expect(card).toMatchObject({ title: 'Rhinoceros Beetle', tag: 'Boss', traits: RHINO_TRAITS })
    // armoured, but its chips wear the boss's badge first, not the shield
    expect(card.lines).toEqual([TEST_DEFS.insects.rhino.blurb, 'Armoured: every hit of a plant loses 6.'])
    expect(arrivalCard({ kind: 'insect', id: 'shield' }, TEST_DEFS, 'new').lines).toContain(
      'Marked with a shield wherever a wave lists it.',
    )
    expect(arrivalCard({ kind: 'insect', id: 'leafcutter' }, TEST_DEFS, 'new').tag).toBe('Bug')
  })
})

describe('boss bars (PlayingHud.bosses, bossesMore)', () => {
  it('none in calm; the beetle gets a bar of its own once it is out, full and not yet charging', () => {
    const world = createWorld(CHARGE, 1)
    expect(playingHud(world, ui())).toMatchObject({ bosses: [], bossesMore: 0 })
    act(world, [{ type: 'call' }])
    until(world, rhinoOut(world))
    const rhino = world.insects.find((i) => i.kind === 'rhino')!
    expect(playingHud(world, ui())).toMatchObject({
      bosses: [
        {
          insectId: rhino.id,
          kind: 'rhino',
          name: 'Rhinoceros Beetle',
          hp: 1,
          traits: RHINO_TRAITS,
          state: '',
        },
      ],
      bossesMore: 0,
    })
  })

  it('says Charging while the beetle dashes down its straight, and nothing once it turns', () => {
    const world = createWorld(CHARGE, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.some((i) => i.dashing))
    expect(bossBars(world).bosses[0]?.state).toBe(CHARGING)
    until(world, () => world.insects.some((i) => i.kind === 'rhino' && !i.dashing && i.y > 2))
    expect(bossBars(world).bosses[0]?.state).toBe('')
  })

  it("health is a share of the insect's own maximum, a wave's hp scale included", () => {
    const level: LevelDef = {
      ...CHARGE,
      bonuses: [{ id: 'whistle', charges: 3 }],
      waves: [{ ...wave('1H'), hpScale: 2 }, wave('1A')],
    }
    const world = createWorld(level, 1)
    act(world, [{ type: 'call' }])
    until(world, rhinoOut(world))
    const rhino = world.insects.find((i) => i.kind === 'rhino')!
    act(world, [{ type: 'bonus', bonus: 'whistle', x: Math.floor(rhino.x), y: Math.floor(rhino.y) }])
    // 250 of 1500 x 2, armour or not
    expect(rhino.maxHp).toBe(3000)
    expect(bossBars(world).bosses[0]?.hp).toBeCloseTo(2750 / 3000, 9)
  })

  it('two bars at most, oldest first; the rest are counted', () => {
    const world = createWorld({ ...CHARGE, appleBites: 40, waves: [wave('3H@1'), wave('1A')] }, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.filter((i) => i.kind === 'rhino').length === 3)
    const ids = world.insects.map((i) => i.id).sort((a, b) => a - b)
    const hud = playingHud(world, ui())
    expect(hud.bosses.map((b) => b.insectId)).toEqual(ids.slice(0, 2))
    expect(hud.bossesMore).toBe(1)
  })

  it('a bug that is not a boss gets no bar', () => {
    const world = createWorld(SNIPS, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.length > 0)
    expect(bossBars(world)).toEqual({ bosses: [], more: 0 })
  })
})

describe('the five bonus slots (TrayBonus)', () => {
  it('each has a letter of its own, Q to T, and says what it must be dropped on', () => {
    const world = createWorld(DROPS, 1)
    const tray = playingHud(world, ui()).bonuses
    expect(tray.map((b) => [b.bonus, b.hotkey, b.aim])).toEqual([
      ['spray', 'Q', 'field'],
      ['fire', 'W', 'field'],
      ['can', 'E', 'field'],
      ['tea', 'R', 'plant'],
      ['whistle', 'T', 'insect'],
    ])
    expect(aimOf(TEST_DEFS, 'tea')).toBe('plant')
  })

  it("the description strip's text is the bonus's blurb alone (the HUD words the aim)", () => {
    const world = createWorld(DROPS, 1)
    for (const bonus of ['tea', 'whistle'] as const) {
      const hint = playingHud(world, ui({ armed: { kind: 'bonus', bonus } })).hint
      expect(hint).toEqual({ title: TEST_DEFS.bonuses[bonus].name, text: TEST_DEFS.bonuses[bonus].blurb })
    }
  })

  it('a bonus card says where to drag it, by what it must be dropped on', () => {
    const line = (bonus: 'can' | 'tea' | 'whistle') =>
      arrivalCard({ kind: 'bonus', id: bonus }, TEST_DEFS, 'new').lines
    expect(line('can')).toEqual([TEST_DEFS.bonuses.can.blurb, 'Drag it onto the field during a wave.'])
    expect(line('tea')).toEqual([TEST_DEFS.bonuses.tea.blurb, 'Drag it onto a plant during a wave.'])
    expect(line('whistle')).toEqual([TEST_DEFS.bonuses.whistle.blurb, 'Drag it near a bug during a wave.'])
  })
})

describe('the wilted and hasted statuses of the selection', () => {
  it('a plant the Leafcutter cut says Wilted with its seconds; Compost Tea makes it Hasted instead', () => {
    const world = createWorld(SNIPS, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }, { type: 'call' }])
    const plant = plantAtCell(world, 1, 1)!
    until(world, () => plant.wilt > 0)
    const seconds = Math.ceil(plant.wilt * TICK_DT * 10) / 10
    expect(selectionOf(world, plant, ui(), ANCHOR).status).toEqual([
      { kind: 'wilted', label: 'Wilted', seconds },
    ])
    expect(seconds).toBeGreaterThan(0)
    // the fixture Leafcutter wilts for 6 s
    expect(seconds).toBeLessThanOrEqual(6)
    act(world, [{ type: 'bonus', bonus: 'tea', x: 1, y: 1 }])
    expect(plant.wilt).toBe(0)
    expect(selectionOf(world, plant, ui(), ANCHOR).status).toEqual([
      { kind: 'hasted', label: 'Hasted', seconds: Math.ceil(plant.haste * TICK_DT * 10) / 10 },
    ])
  })

  it('rooting, wilt and haste show together in that order, each rounded up to a tenth', () => {
    const world = createWorld(SNIPS, 1)
    act(world, [{ type: 'place', plant: 'lancegrass', x: 1, y: 1 }])
    const plant = { ...plantAtCell(world, 1, 1)!, rooting: 1, wilt: 61, haste: 600 }
    expect(statusOf(plant)).toEqual([
      { kind: 'rooting', label: 'Rooting', seconds: 0.1 },
      { kind: 'wilted', label: 'Wilted', seconds: 1.1 },
      { kind: 'hasted', label: 'Hasted', seconds: 10 },
    ])
  })
})

describe('the level card (LevelCard.boss)', () => {
  it('is true where some wave sends a boss', () => {
    const save = defaultSave()
    const cards = levelCards([FIRST, CHARGE, SNIPS], TEST_AREAS, TEST_DEFS, save)
    expect(cards.map((card) => card.boss)).toEqual([false, true, false])
    expect(hasBoss(CHARGE, TEST_DEFS)).toBe(true)
  })
})

describe('the insect the field rings (ViewState.markedInsect)', () => {
  /** STENCH with the Stink Bug on the field, walking the middle row. */
  function stench(): { world: World; bug: number } {
    const world = createWorld(STENCH, 1)
    act(world, [{ type: 'call' }])
    until(world, () => world.insects.some((i) => i.kind === 'stink' && i.x > 3))
    return { world, bug: world.insects.find((i) => i.kind === 'stink')!.id }
  }

  it('while the Bird Whistle is aimed: the bug it would take, which is the one it does take', () => {
    const { world, bug } = stench()
    const at = world.insects.find((i) => i.id === bug)!
    const x = Math.floor(at.x)
    const ghost = ghostFor(world, { kind: 'bonus', bonus: 'whistle' }, x, 2)
    expect(ghost.kind === 'bonus' && ghost.check.insect).toBe(bug)
    expect(markedInsect(world, ghost, -1)).toBe(bug)
    step(world, [{ type: 'bonus', bonus: 'whistle', x, y: 2 }])
    expect(world.events.find((e) => e.type === 'strike')).toMatchObject({ insect: bug })
  })

  it('aimed where nobody is in reach it rings nobody, whatever boss the HUD named', () => {
    const { world, bug } = stench()
    const ghost = ghostFor(world, { kind: 'bonus', bonus: 'whistle' }, 11, 0)
    expect(ghost.kind === 'bonus' && ghost.check.insect).toBe(-1)
    expect(markedInsect(world, ghost, bug)).toBe(-1)
  })

  it('otherwise the boss the HUD named, while it lives', () => {
    const { world, bug } = stench()
    expect(markedInsect(world, null, bug)).toBe(bug)
    // another bonus in hand does not ring anything of its own
    expect(markedInsect(world, ghostFor(world, { kind: 'bonus', bonus: 'spray' }, 4, 2), bug)).toBe(bug)
    expect(markedInsect(world, ghostFor(world, { kind: 'plant', plant: 'bramblet' }, 4, 0), bug)).toBe(bug)
    expect(markedInsect(world, null, -1)).toBe(-1)
    expect(markedInsect(world, null, 9999)).toBe(-1)
    // a bug at 0 hp (a lost world may still list one) is not alive
    world.insects.find((i) => i.id === bug)!.hp = 0
    expect(markedInsect(world, null, bug)).toBe(-1)
  })
})

describe('arrival cards of the new insects and bonuses on a practice level started with its cards', () => {
  it('are owed, and wear the new mark in the tray and on the wave chip', () => {
    const save = defaultSave()
    const owed = (level: LevelDef) =>
      startAttempt({ level, defs: TEST_DEFS, save, practice: true, cards: true }).attempt!.owed.map((entry) =>
        arrivalKey(entry.arrival),
      )
    expect(owed(SNIPS)).toEqual(expect.arrayContaining(['insect:leafcutter', 'bonus:tea']))
    expect(owed(CHARGE)).toEqual(expect.arrayContaining(['insect:rhino']))
    expect(owed(STENCH)).toEqual(expect.arrayContaining(['insect:stink', 'bonus:whistle']))
    expect(owed(DROPS)).toEqual(expect.arrayContaining(['bonus:can', 'bonus:tea', 'bonus:whistle']))
    const fresh = startAttempt({ level: SNIPS, defs: TEST_DEFS, save, practice: true, cards: true }).attempt!
      .fresh
    const hud = playingHud(createWorld(SNIPS, 1), ui({ fresh }))
    expect(hud.bonuses.find((b) => b.bonus === 'tea')?.fresh).toBe(true)
    expect(hud.nextWave?.[0]).toMatchObject({ insect: 'leafcutter', fresh: true, traits: ['snips'] })
  })
})
