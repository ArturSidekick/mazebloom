/**
 * The tutorial engine, walked on the frozen fixture First Furrow (testkit.ts): its terrain is the
 * shipping level's, its numbers never change. That the shipping level still suits the tutorial is
 * checked in campaign.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { checkGrow, step } from '../sim/index.ts'
import type { Command, World } from '../sim/types.ts'
import { createWorld, FIRST, ONE_ANT, TWIN } from './testkit.ts'
import {
  activeStep,
  countWords,
  createTutorial,
  FIRST_FURROW_TUTORIAL as STEPS,
  hintCells,
  MAX_CAPTION_WORDS,
  NO_UI,
  skipTutorial,
  tutorialEnded,
  tutorialFor,
  TUTORIALS,
  updateTutorial,
  type TutorialState,
  type TutorialStep,
} from './tutorial.ts'

const LEVEL = FIRST

function fresh(): { world: World; state: TutorialState } {
  const world = createWorld(LEVEL, 1)
  const state = createTutorial(STEPS)
  updateTutorial(state, STEPS, world, NO_UI, 0)
  return { world, state }
}

/** Steps the world once with `commands`, then the tutorial, as the session does. */
function act(world: World, state: TutorialState, commands: Command[] = [], dt = 0): void {
  step(world, commands)
  world.events.length = 0
  updateTutorial(state, STEPS, world, NO_UI, dt)
}

function current(state: TutorialState): string | null {
  return activeStep(state, STEPS)?.id ?? null
}

/** Plays on until the phase changes (or the limit runs out), noting every step id that came up. */
function playOut(world: World, state: TutorialState, seen: Set<string>, limit = 20000): void {
  const phase = world.phase
  for (let i = 0; i < limit && world.phase === phase; i++) {
    act(world, state)
    const id = current(state)
    if (id) seen.add(id)
  }
}

describe('the First Furrow tutorial, as data', () => {
  it('is the level the tutorial is written for', () => {
    expect(LEVEL.id).toBe('first-furrow')
    expect(LEVEL.plants).toEqual(['bramblet', 'lancegrass'])
    expect(LEVEL.bonuses.map((b) => b.id)).toContain('spray')
  })

  it('says each thing in at most eight words', () => {
    for (const s of STEPS) expect(countWords(s.caption), s.caption).toBeLessThanOrEqual(MAX_CAPTION_WORDS)
    expect(STEPS.map((s) => s.caption)).toEqual([
      'Bugs take the shortest way. Block it.',
      'Lancegrass stabs along its row and column.',
      'Ready? Call the wave.',
      'Walls can grow. Tap it, then Grow.',
      'Drag the spray onto a crowd.',
      'Cover the trail. Longer is not always better.',
    ])
  })

  it('points at buildable cells and at controls the level has', () => {
    const world = createWorld(LEVEL, 1)
    for (const s of STEPS) {
      for (const cell of s.hint ?? []) {
        expect(LEVEL.terrain[cell.y]![cell.x], `${s.id} hint`).toBe('.')
      }
      if (s.target?.kind === 'plant') expect(LEVEL.plants).toContain(s.target.plant)
      if (s.target?.kind === 'bonus') expect(world.charges[s.target.bonus]).toBeGreaterThan(0)
    }
    expect(hintCells(STEPS[0]!, world.cols)).toEqual([4 * 9 + 4])
    expect(hintCells(STEPS[1]!, world.cols)).toEqual([5 * 9 + 3])
    expect(hintCells(null, world.cols)).toEqual([])
  })
})

describe('the tutorial engine', () => {
  it('walks the intended path step by step', () => {
    const { world, state } = fresh()
    expect(current(state)).toBe('block')
    expect(activeStep(state, STEPS)?.target).toEqual({ kind: 'plant', plant: 'bramblet' })

    act(world, state, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    expect(current(state)).toBe('lance')

    act(world, state, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    expect(current(state)).toBe('call')
    expect(activeStep(state, STEPS)?.target).toEqual({ kind: 'call' })

    act(world, state, [{ type: 'call' }])
    expect(world.phase).toBe('wave')
    expect(current(state)).toBeNull()

    const seen = new Set<string>()
    playOut(world, state, seen)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(1)
    expect(current(state)).toBe('grow')
    expect(hintCells(activeStep(state, STEPS), world.cols)).toEqual([40])

    act(world, state, [{ type: 'grow', x: 4, y: 4, into: 'lancegrass' }])
    expect(world.plants.filter((p) => p.kind === 'lancegrass')).toHaveLength(2)
    expect(current(state)).toBeNull()

    // wave 2: a crowd gathers and the spray is pointed out, until it is used
    act(world, state, [{ type: 'call' }])
    for (let i = 0; i < 5000 && current(state) !== 'spray' && world.phase === 'wave'; i++) act(world, state)
    expect(current(state)).toBe('spray')
    expect(world.insects.length).toBeGreaterThanOrEqual(5)
    const target = world.insects[0]!
    act(world, state, [{ type: 'bonus', bonus: 'spray', x: Math.floor(target.x), y: Math.floor(target.y) }])
    expect(world.stats.bonusesUsed).toBe(1)
    expect(current(state)).toBeNull()

    // third calm: a closing remark that leaves by itself
    playOut(world, state, seen)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(2)
    expect(current(state)).toBe('cover')
    act(world, state, [], 5.9)
    expect(current(state)).toBe('cover')
    act(world, state, [], 0.2)
    expect(current(state)).toBeNull()
    expect(state.finished).toEqual([true, true, true, true, true, true])
  })

  it('gives every new caption a new id', () => {
    const { world, state } = fresh()
    const first = state.captionId
    act(world, state, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    expect(state.captionId).toBe(first + 1)
    act(world, state)
    expect(state.captionId).toBe(first + 1)
  })

  it('does not insist: steps done out of order are passed, a called wave ends the opening', () => {
    const { world, state } = fresh()
    // the Lancegrass first: "block" is still the step on screen
    act(world, state, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    expect(current(state)).toBe('block')
    // any plant on the hint cell will do, and the Lancegrass step is already behind us
    act(world, state, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    expect(current(state)).toBe('call')
  })

  it('a player who just calls the wave is not nagged through the fight', () => {
    const { world, state } = fresh()
    act(world, state, [{ type: 'call' }])
    expect(current(state)).toBeNull()
    const seen = new Set<string>()
    playOut(world, state, seen)
    // no wall on (4, 4): nothing to grow, so that step stays away too
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(1)
    expect(current(state)).toBeNull()
    expect(seen.has('block')).toBe(false)
    expect(seen.has('grow')).toBe(false)
  })

  it('ends the grow step when the wave is called instead', () => {
    const { world, state } = fresh()
    act(world, state, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ])
    playOut(world, state, new Set())
    expect(current(state)).toBe('grow')
    act(world, state, [{ type: 'call' }])
    expect(current(state)).not.toBe('grow')
    expect(state.finished[3]).toBe(true)
  })

  it('does not ask for a Grow the player cannot pay for, and ends when they spend the dew', () => {
    /** Walls on free cells until no Grow of the wall on (4, 4) is affordable; the sim says what is. */
    const drain = (world: World, tutorial: TutorialState | null): void => {
      for (let i = 0; i < world.cols * world.rows; i++) {
        if (!LEVEL.plants.some((into) => checkGrow(world, 4, 4, into).ok)) return
        const command: Command = {
          type: 'place',
          plant: 'bramblet',
          x: i % world.cols,
          y: Math.floor(i / world.cols),
        }
        if (tutorial) act(world, tutorial, [command])
        else step(world, [command])
      }
    }
    const opening: Command[] = [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ]

    // short of dew when the calm begins: the step never comes up
    const short = fresh()
    act(short.world, short.state, opening)
    while (short.world.phase === 'wave') step(short.world, [])
    drain(short.world, null)
    expect(checkGrow(short.world, 4, 4, 'lancegrass').reason).toBe('dew')
    act(short.world, short.state)
    expect(current(short.state)).toBeNull()

    // the dew spent while the step is up: it ends rather than ask for the impossible
    const spent = fresh()
    act(spent.world, spent.state, opening)
    playOut(spent.world, spent.state, new Set())
    expect(current(spent.state)).toBe('grow')
    drain(spent.world, spent.state)
    expect(checkGrow(spent.world, 4, 4, 'lancegrass').reason).toBe('dew')
    expect(current(spent.state)).not.toBe('grow')
  })

  it('points the spray out even to a player who sprayed in wave 1, and ends when they spray again', () => {
    const { world, state } = fresh()
    act(world, state, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ])
    act(world, state, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    expect(world.stats.bonusesUsed).toBe(1)
    const seen = new Set<string>()
    playOut(world, state, seen)
    expect(seen.has('spray')).toBe(false) // wave 1 is too early
    act(world, state, [{ type: 'call' }])
    for (let i = 0; i < 5000 && current(state) !== 'spray' && world.phase === 'wave'; i++) act(world, state)
    expect(current(state)).toBe('spray')
    expect(state.since.bonusesUsed).toBe(1)
    act(world, state, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    expect(world.stats.bonusesUsed).toBe(2)
    expect(current(state)).toBeNull()
    expect(state.finished[4]).toBe(true)
  })

  it('passes over the spray step when no charge is left, and still gives the closing remark', () => {
    const { world, state } = fresh()
    act(world, state, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ])
    // both charges go in wave 1
    act(world, state, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    for (let i = 0; i < 1000 && world.bonusCooldown > 0; i++) act(world, state)
    act(world, state, [{ type: 'bonus', bonus: 'spray', x: 1, y: 4 }])
    expect(world.charges.spray).toBe(0)
    const seen = new Set<string>()
    playOut(world, state, seen)
    act(world, state, [{ type: 'call' }])
    playOut(world, state, seen)
    expect(seen.has('spray')).toBe(false)
    expect(world.phase).toBe('calm')
    expect(world.wave).toBe(2)
    expect(current(state)).toBe('cover')
    expect(state.finished[4]).toBe(false)
  })

  it('ends the spray step when the wave ends unsprayed', () => {
    const { world, state } = fresh()
    act(world, state, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ])
    playOut(world, state, new Set())
    act(world, state, [{ type: 'call' }])
    const seen = new Set<string>()
    playOut(world, state, seen)
    expect(seen.has('spray')).toBe(true)
    expect(world.phase).toBe('calm')
    expect(current(state)).toBe('cover')
    expect(state.finished[4]).toBe(true)
  })

  it('hands the UI state to the conditions', () => {
    const world = createWorld(LEVEL, 1)
    const steps: TutorialStep[] = [
      {
        id: 'pick',
        caption: 'Pick up a plant.',
        start: ({ ui }) => ui.armed === null,
        done: ({ ui }) => ui.armed?.kind === 'plant',
      },
      { id: 'look', caption: 'Tap a plant.', start: () => true, done: ({ ui }) => ui.selected >= 0 },
    ]
    const state = createTutorial(steps)
    updateTutorial(state, steps, world, NO_UI, 0)
    expect(activeStep(state, steps)?.id).toBe('pick')
    updateTutorial(state, steps, world, { armed: { kind: 'plant', plant: 'bramblet' }, selected: -1 }, 0)
    expect(activeStep(state, steps)?.id).toBe('look')
    updateTutorial(state, steps, world, { armed: null, selected: 3 }, 0)
    expect(activeStep(state, steps)).toBeNull()
  })

  it('survives being looked at only now and then', () => {
    const world = createWorld(LEVEL, 1)
    const state = createTutorial(STEPS)
    // a whole opening passes between two looks
    step(world, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      { type: 'call' },
    ])
    for (let i = 0; i < 20000 && world.phase === 'wave'; i++) step(world)
    world.events.length = 0
    updateTutorial(state, STEPS, world, NO_UI, 0)
    expect(world.wave).toBe(1)
    expect(current(state)).toBe('grow')
  })

  it('can be skipped for good', () => {
    const { world, state } = fresh()
    skipTutorial(state)
    expect(current(state)).toBeNull()
    act(world, state, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    expect(current(state)).toBeNull()
    expect(hintCells(activeStep(state, STEPS), world.cols)).toEqual([])
  })

  it('counts time only for the step on screen, and never loops', () => {
    const world = createWorld(LEVEL, 1)
    const always: TutorialStep[] = [
      { id: 'a', caption: 'a', start: () => true, done: () => true },
      { id: 'b', caption: 'b', start: () => true, done: ({ shown }) => shown >= 1 },
    ]
    const state = createTutorial(always)
    updateTutorial(state, always, world, NO_UI, 5)
    // "a" came and went at once; "b" has only just come up, so the 5 seconds are not its own
    expect(activeStep(state, always)?.id).toBe('b')
    expect(state.shown).toBe(0)
    updateTutorial(state, always, world, NO_UI, 1)
    expect(activeStep(state, always)).toBeNull()
    expect(state.finished).toEqual([true, true])
    updateTutorial(state, always, world, NO_UI, 1)
    expect(activeStep(state, always)).toBeNull()
  })

  it('has ended when its last step is finished, when it is skipped, or when the level is won', () => {
    const world = createWorld(LEVEL, 1)
    const one: TutorialStep[] = [
      { id: 'a', caption: 'a', start: () => true, done: ({ shown }) => shown >= 1 },
    ]
    const state = createTutorial(one)
    updateTutorial(state, one, world, NO_UI, 0)
    expect(tutorialEnded(state, one, world)).toBe(false)
    updateTutorial(state, one, world, NO_UI, 1)
    expect(tutorialEnded(state, one, world)).toBe(true)

    const skipped = fresh()
    expect(tutorialEnded(skipped.state, STEPS, skipped.world)).toBe(false)
    skipTutorial(skipped.state)
    expect(tutorialEnded(skipped.state, STEPS, skipped.world)).toBe(true)

    const won = createWorld(ONE_ANT, 1)
    step(won, [{ type: 'call' }])
    for (let i = 0; i < 30000 && won.phase === 'wave'; i++) step(won, [])
    expect(won.phase).toBe('won')
    expect(tutorialEnded(createTutorial(STEPS), STEPS, won)).toBe(true)
  })

  it('keeps what it teaches, for the shell to mark seen when it ends', () => {
    expect(createTutorial(STEPS).taught).toEqual([])
    expect(createTutorial(STEPS, ['plant:bramblet']).taught).toEqual(['plant:bramblet'])
  })

  it('is found by the id of its level, and no other level has one', () => {
    expect(tutorialFor(LEVEL.id)).toBe(STEPS)
    expect(Object.keys(TUTORIALS)).toEqual([LEVEL.id])
    expect(tutorialFor(TWIN.id)).toBeNull()
  })
})
