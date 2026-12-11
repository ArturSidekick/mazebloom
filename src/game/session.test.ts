/**
 * The session on the frozen fixture levels and definitions (testkit.ts). The shipping levels are
 * replayed through a session in campaign.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { TICK_DT } from '../sim/constants.ts'
import { plantAtCell, step } from '../sim/index.ts'
import type { Command, GameDefs, LevelDef, SimEvent } from '../sim/types.ts'
import { NO_STARS, resultInfo, waveNumber } from './screen.ts'
import {
  createSession,
  DEW_SOUND_DELAY,
  RESULT_DELAY_SECONDS,
  TOAST_SECONDS,
  type Outcome,
  type Session,
  type SessionDeps,
} from './session.ts'
import { BURRS, DROPS, FIRST, LONE_ANTS, TEST_DEFS, TWIN } from './testkit.ts'

const FRAME = TICK_DT

interface Rig {
  session: Session
  /** Event types the renderer was handed, batch by batch. */
  drawn: string[][]
  /** Event types the audio was handed, batch by batch. */
  heard: string[][]
  /** The definitions the audio was told the events came from, batch by batch. */
  heardBy: GameDefs[]
  played: string[]
  outcomes: Outcome[]
  resets: number
  /** Seconds of hit-stop the fake renderer will report next. */
  stop: { next: number }
}

function rig(level: LevelDef = FIRST, tutorial = false, seed = 1, taught: readonly string[] = []): Rig {
  const drawn: string[][] = []
  const heard: string[][] = []
  const heardBy: GameDefs[] = []
  const played: string[] = []
  const outcomes: Outcome[] = []
  const stop = { next: 0 }
  const out = { resets: 0 }
  const deps: SessionDeps = {
    renderer: {
      reset: () => {
        out.resets += 1
      },
      onEvents: (events: readonly SimEvent[]) => {
        drawn.push(events.map((e) => e.type))
      },
      takeHitStop: () => {
        const value = stop.next
        stop.next = 0
        return value
      },
    },
    audio: {
      onEvents: (events: readonly SimEvent[], defs: GameDefs) => {
        heard.push(events.map((e) => e.type))
        heardBy.push(defs)
      },
      play: (id) => {
        played.push(id)
      },
    },
    onOutcome: (outcome) => {
      outcomes.push(outcome)
    },
  }
  const session = createSession(level, { seed, tutorial, taught, defs: TEST_DEFS }, deps)
  return {
    session,
    drawn,
    heard,
    heardBy,
    played,
    outcomes,
    stop,
    get resets() {
      return out.resets
    },
  }
}

/** Runs real-time frames of one tick each. */
function frames(session: Session, count: number, reduced = false): void {
  for (let i = 0; i < count; i++) session.frame(FRAME, reduced)
}

/** Plays a build script through command() and advance(), the way the end-to-end spec does. */
function playScript(session: Session, level: LevelDef, calms: Command[][]): void {
  for (let wave = 0; wave < level.waves.length && !session.outcome; wave++) {
    for (const purchase of calms[wave] ?? []) session.command(purchase)
    session.command({ type: 'call' })
    session.advance(1)
    while (session.world.phase === 'wave') session.advance(600)
  }
}

describe('a session', () => {
  it('starts a world for the level and resets the renderer', () => {
    const r = rig()
    expect(r.resets).toBe(1)
    expect(r.session.world.level).toBe(FIRST)
    expect(r.session.world.tick).toBe(0)
    expect(r.session.seed).toBe(1)
    expect(r.session.armed).toBeNull()
    expect(r.session.selected).toBe(-1)
    expect(r.session.outcome).toBeNull()
  })

  it('applies queued commands on the next tick and hands the events on, then empties them', () => {
    const { session, drawn, heard, heardBy } = rig()
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    expect(session.world.plants).toHaveLength(0)
    session.frame(FRAME, false)
    expect(session.world.plants).toHaveLength(1)
    expect(session.world.tick).toBe(1)
    expect(drawn).toEqual([['placed']])
    expect(heard).toEqual([['placed']])
    // the audio hears them by the definitions of the world they came from, not the shipping ones
    expect(heardBy).toEqual([session.world.defs])
    expect(heardBy[0]).toBe(TEST_DEFS)
    expect(session.world.events).toHaveLength(0)
    // a quiet frame hands nothing on
    session.frame(FRAME, false)
    expect(drawn).toHaveLength(1)
  })

  it('runs as many ticks as the clock says, at any speed', () => {
    const { session } = rig()
    session.frame(TICK_DT * 3, false)
    expect(session.world.tick).toBe(3)
    session.clock.speed = 3
    session.frame(TICK_DT, false)
    expect(session.world.tick).toBe(6)
  })

  it('a refused command becomes a toast with friendly words, and the audio hears the refusal', () => {
    const { session, heard } = rig()
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 0 })
    session.frame(FRAME, false)
    expect(session.toast).toMatchObject({ text: "Can't plant there", tone: 'warn' })
    expect(heard).toEqual([['rejected']])
    const first = session.toast!.id
    session.command({ type: 'bonus', bonus: 'spray', x: 2, y: 2 })
    session.frame(FRAME, false)
    expect(session.toast).toMatchObject({ text: 'Save it for the bugs', tone: 'warn' })
    expect(session.toast!.id).not.toBe(first)
  })

  it('a bonus refused for its target says so in the words of its effect, also in a batch of ticks', () => {
    const { session } = rig(DROPS)
    session.command({ type: 'call' })
    session.advance(1)
    const world = session.world
    // a cell with no plant and no bug within the Bird Whistle's reach
    const far = (): { x: number; y: number } => {
      for (let y = 0; y < world.rows; y++)
        for (let x = 0; x < world.cols; x++)
          if (world.insects.every((i) => (i.x - x - 0.5) ** 2 + (i.y - y - 0.5) ** 2 > 9)) return { x, y }
      throw new Error('no free cell')
    }
    const at = far()
    session.command({ type: 'bonus', bonus: 'tea', ...at })
    session.advance(1)
    expect(session.toast?.text).toBe('Drop it on a plant')
    // two refusals on one tick, one cell: each answer is matched to its own drop, in order
    session.command({ type: 'bonus', bonus: 'tea', ...at })
    session.command({ type: 'bonus', bonus: 'whistle', ...at })
    session.advance(30)
    expect(session.toast?.text).toBe('No bug in reach')
    session.command({ type: 'bonus', bonus: 'whistle', ...at })
    session.command({ type: 'bonus', bonus: 'tea', ...at })
    session.frame(FRAME, false)
    expect(session.toast?.text).toBe('Drop it on a plant')
    // a drop that lands, then a refusal for another reason: the cooldown the first one started
    session.command({ type: 'bonus', bonus: 'spray', ...at })
    session.command({ type: 'bonus', bonus: 'whistle', ...at })
    session.frame(FRAME, false)
    expect(session.toast?.text).toBe('Still cooling down')
  })

  it('Compost Tea refused on a plant it cannot help says there is nothing to speed up, not to drop it on a plant', () => {
    // Drops with every plant in the tray, so a wall and a slow plant can stand alone in a ring of their own
    const level: LevelDef = {
      ...DROPS,
      startDew: 1000,
      plants: ['bramblet', 'lancegrass', 'coilvine', 'gumweed'],
    }
    const { session } = rig(level)
    const world = session.world
    const spots = { bramblet: { x: 3, y: 1 }, gumweed: { x: 7, y: 7 }, lancegrass: { x: 0, y: 7 } } as const
    for (const plant of ['bramblet', 'gumweed', 'lancegrass'] as const)
      session.command({ type: 'place', plant, ...spots[plant] })
    session.frame(FRAME, false)
    for (const at of Object.values(spots)) expect(plantAtCell(world, at.x, at.y)).not.toBeNull()
    session.command({ type: 'call' })
    session.advance(1)
    const charges = (): number | undefined => world.charges.tea
    for (const plant of ['bramblet', 'gumweed'] as const) {
      const before = charges()
      session.command({ type: 'bonus', bonus: 'tea', ...spots[plant] })
      session.frame(FRAME, false)
      expect(charges(), plant).toBe(before)
      expect(session.toast?.text, plant).toBe('Nothing there to speed up')
    }
    // on an empty cell the contract's words still stand, and an attacker takes the tea
    session.command({ type: 'bonus', bonus: 'tea', x: 5, y: 7 })
    session.frame(FRAME, false)
    expect(session.toast?.text).toBe('Drop it on a plant')
    const before = charges()
    session.command({ type: 'bonus', bonus: 'tea', ...spots.lancegrass })
    session.frame(FRAME, false)
    expect(charges()).toBe(before! - 1)
  })

  it('the same refusal twice is two toasts', () => {
    const { session } = rig()
    session.command({ type: 'sell', x: 1, y: 1 })
    session.frame(FRAME, false)
    const first = session.toast!.id
    session.command({ type: 'sell', x: 1, y: 1 })
    session.frame(FRAME, false)
    expect(session.toast!.text).toBe('Nothing to sell there')
    expect(session.toast!.id).toBe(first + 1)
  })

  it('a toast leaves after a moment', () => {
    const { session } = rig()
    session.say('Hello', 'info')
    session.frame(TOAST_SECONDS - 0.1, false)
    expect(session.toast?.text).toBe('Hello')
    session.frame(0.2, false)
    expect(session.toast).toBeNull()
  })

  it('pause freezes the sim, keeps the clock of the picture running and keeps commands waiting', () => {
    const { session } = rig()
    session.clock.paused = true
    session.command({ type: 'call' })
    frames(session, 30)
    expect(session.world.tick).toBe(0)
    expect(session.world.phase).toBe('calm')
    expect(session.time).toBeCloseTo(30 * FRAME)
    session.clock.paused = false
    session.frame(FRAME, false)
    expect(session.world.phase).toBe('wave')
  })

  it('a held frame (a card over the field) runs no tick and keeps commands waiting, but the picture runs on', () => {
    const { session } = rig()
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    for (let i = 0; i < 30; i++) session.frame(FRAME, false, true)
    expect(session.world.tick).toBe(0)
    expect(session.world.plants).toHaveLength(0)
    expect(session.time).toBeCloseTo(30 * FRAME)
    session.frame(FRAME, false)
    expect(session.world.plants).toHaveLength(1)
    // the refused second plant says so, and its toast leaves on held frames too
    expect(session.toast).not.toBeNull()
    for (let i = 0; i < Math.ceil(TOAST_SECONDS / FRAME) + 2; i++) session.frame(FRAME, false, true)
    expect(session.toast).toBeNull()
  })

  it('holds the sim for a hit-stop, but not under reduced motion', () => {
    const r = rig()
    r.session.command({ type: 'call' })
    r.session.frame(FRAME, false)
    const tick = r.session.world.tick
    r.stop.next = 0.1
    r.session.frame(FRAME, false) // the frame that learns of the stop still runs its ticks
    expect(r.session.world.tick).toBe(tick + 1)
    frames(r.session, 5)
    expect(r.session.world.tick).toBe(tick + 1)
    frames(r.session, 3)
    expect(r.session.world.tick).toBeGreaterThan(tick + 1)

    const calm = rig()
    calm.stop.next = 0.1
    frames(calm.session, 4, true)
    expect(calm.session.world.tick).toBe(4)
    expect(calm.stop.next).toBe(0)
  })

  it('arming drops the selection; selecting needs a plant that exists', () => {
    const { session } = rig()
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.frame(FRAME, false)
    const id = plantAtCell(session.world, 4, 4)!.id
    session.select(id)
    expect(session.selected).toBe(id)
    session.arm({ kind: 'plant', plant: 'lancegrass' })
    expect(session.selected).toBe(-1)
    session.select(999)
    expect(session.selected).toBe(-1)
  })

  it('a sold or grown plant is no longer selected', () => {
    const { session } = rig()
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 1 })
    session.frame(FRAME, false)
    const wall = plantAtCell(session.world, 4, 4)!.id
    session.select(wall)
    session.command({ type: 'grow', x: 4, y: 4, into: 'lancegrass' })
    session.frame(FRAME, false)
    expect(plantAtCell(session.world, 4, 4)!.kind).toBe('lancegrass')
    expect(session.selected).toBe(-1)

    const other = plantAtCell(session.world, 4, 1)!.id
    session.select(other)
    session.command({ type: 'sell', x: 4, y: 1 })
    session.frame(FRAME, false)
    expect(session.selected).toBe(-1)
  })

  it('a plant stays in hand after planting; a bonus is put down by its drop, not by a refusal', () => {
    const { session } = rig()
    session.arm({ kind: 'plant', plant: 'bramblet' })
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.frame(FRAME, false)
    expect(session.armed).toEqual({ kind: 'plant', plant: 'bramblet' })

    session.arm({ kind: 'bonus', bonus: 'spray' })
    session.command({ type: 'bonus', bonus: 'spray', x: 2, y: 4 })
    session.frame(FRAME, false)
    expect(session.toast?.text).toBe('Save it for the bugs')
    expect(session.armed).toEqual({ kind: 'bonus', bonus: 'spray' })

    session.command({ type: 'call' })
    session.command({ type: 'bonus', bonus: 'spray', x: 2, y: 4 })
    session.frame(FRAME, false)
    expect(session.world.charges.spray).toBe(1)
    expect(session.armed).toBeNull()
  })

  it('plays the dew sound when the drop lands, at most one per 80 ms', () => {
    const { session, played } = rig()
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.command({ type: 'call' })
    let killedAt = -1
    for (let i = 0; i < 3000 && killedAt < 0; i++) {
      session.frame(FRAME, true)
      if (session.world.stats.kills > 0) killedAt = session.time
    }
    expect(killedAt).toBeGreaterThan(0)
    expect(played).toEqual([])
    while (session.time < killedAt + DEW_SOUND_DELAY - 2 * FRAME) session.frame(FRAME, true)
    expect(played).toEqual([])
    frames(session, 4, true)
    expect(played).toEqual(['dew'])

    // a pack dying within one frame gives one sound, not one each
    const pack = rig()
    pack.session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    pack.session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    pack.session.command({ type: 'call' })
    pack.session.advance(6000)
    expect(pack.session.world.stats.kills).toBeGreaterThan(3)
    pack.session.frame(1, true)
    expect(pack.played.filter((id) => id === 'dew')).toHaveLength(1)
  })

  it('announces a full jar', () => {
    // a lone ant a wave: every wave is cleared, so the jar fills without a build
    const { session } = rig(LONE_ANTS)
    const seen = new Set<string>()
    for (let wave = 0; wave < 3 && !session.outcome; wave++) {
      session.command({ type: 'call' })
      session.frame(FRAME, true)
      // a charge has to be missing for the jar to have somewhere to pour
      if (wave === 0) session.command({ type: 'bonus', bonus: 'spray', x: 1, y: 4 })
      for (let i = 0; i < 20000 && session.world.phase === 'wave'; i++) {
        session.frame(FRAME, true)
        if (session.toast) seen.add(`${session.toast.tone}: ${session.toast.text}`)
      }
    }
    expect(session.world.wave).toBe(3)
    expect(session.world.charges.spray).toBe(2)
    expect([...seen]).toEqual(['info: Jar full: Bug Spray +1'])
  })
})

describe('advance()', () => {
  it('steps the sim at once, whatever the pause or the speed', () => {
    const { session, drawn } = rig()
    session.clock.paused = true
    session.command({ type: 'call' })
    expect(session.advance(90)).toBe(90)
    expect(session.world.tick).toBe(90)
    expect(session.world.phase).toBe('wave')
    expect(session.world.events).toHaveLength(0)
    expect(drawn.flat()).toContain('waveStarted')
    expect(drawn.flat()).toContain('spawned')
    expect(session.advance(0)).toBe(0)
  })

  it('agrees tick for tick with the frame loop', () => {
    const a = rig()
    const b = rig()
    for (const s of [a.session, b.session]) {
      s.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
      s.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
      s.command({ type: 'call' })
    }
    a.session.advance(900)
    frames(b.session, 900, true)
    expect(b.session.world.tick).toBe(900)
    expect(b.session.world.dew).toBe(a.session.world.dew)
    expect(b.session.world.stats).toEqual(a.session.world.stats)
    expect(b.session.world.insects.map((i) => [i.id, i.x, i.y, i.hp])).toEqual(
      a.session.world.insects.map((i) => [i.id, i.x, i.y, i.hp]),
    )
    expect(b.drawn.flat()).toEqual(a.drawn.flat())
  })

  it('stops when the level is lost, reports once, and shows the result at once', () => {
    const r = rig()
    for (let wave = 0; wave < FIRST.waves.length && !r.session.outcome; wave++) {
      r.session.command({ type: 'call' })
      r.session.advance(30000)
    }
    expect(r.session.world.phase).toBe('lost')
    expect(r.outcomes).toEqual([{ won: false, bitesLeft: 0 }])
    expect(r.session.outcome).toEqual({ won: false, bitesLeft: 0 })
    expect(r.session.resultShown).toBe(true)
    const tick = r.session.world.tick
    // nothing more happens, and late commands are dropped without a toast
    r.session.command({ type: 'call' })
    expect(r.session.advance(100)).toBe(0)
    r.session.frame(FRAME, false)
    expect(r.session.world.tick).toBe(tick)
    expect(r.session.toast).toBeNull()
    expect(r.outcomes).toHaveLength(1)
  })

  it('a won level through command() and advance(): reported once, shown at once, never past the last wave', () => {
    const r = rig(LONE_ANTS)
    playScript(r.session, LONE_ANTS, [])
    expect(r.session.world.phase).toBe('won')
    // four lone ants, a bite each
    expect(r.session.outcome).toEqual({ won: true, bitesLeft: 16 })
    expect(r.outcomes).toEqual([{ won: true, bitesLeft: 16 }])
    expect(r.session.world.stats.kills).toBe(0)
    expect(r.session.resultShown).toBe(true)
    // the sim leaves wave = waves.length behind; the screen never shows a wave past the last
    expect(r.session.world.wave).toBe(4)
    expect(waveNumber(r.session.world)).toBe(4)
    const meta = {
      newBest: true,
      nextLevelId: 'next',
      before: NO_STARS,
      starsTotal: 1,
      starsMax: 3,
      opened: null,
    }
    expect(resultInfo(r.session.world, meta)).toMatchObject({
      won: true,
      bitesLeft: 16,
      waveNumber: 4,
      waveCount: 4,
      newBest: true,
      nextLevelId: 'next',
    })
  })

  it('a build played through command() and advance() ends as the bare world does', () => {
    const calms: Command[][] = [
      [
        { type: 'place', plant: 'bramblet', x: 4, y: 4 },
        { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
      ],
      [{ type: 'grow', x: 4, y: 4, into: 'lancegrass' }],
      [{ type: 'place', plant: 'bramblet', x: 4, y: 1 }],
    ]
    const r = rig(FIRST, false, 3)
    playScript(r.session, FIRST, calms)
    const bare = rig(FIRST, false, 3).session.world
    for (let wave = 0; wave < FIRST.waves.length && bare.phase !== 'won' && bare.phase !== 'lost'; wave++) {
      step(bare, [...(calms[wave] ?? []), { type: 'call' }])
      while (bare.phase === 'wave') step(bare, [])
    }
    expect(r.session.world.phase).toBe(bare.phase)
    expect(r.session.outcome).toEqual({ won: bare.phase === 'won', bitesLeft: bare.bites })
    expect(r.session.world.stats).toEqual(bare.stats)
    // (advance() runs on into the calm after a wave, where nothing moves: ticks differ, nothing else)
    const sum = (w: typeof bare) => ({
      wave: w.wave,
      dew: w.dew,
      bites: w.bites,
      plants: w.plants.map((p) => `${p.kind}@${p.x},${p.y}`),
    })
    expect(sum(r.session.world)).toEqual(sum(bare))
    expect(bare.stats.kills).toBeGreaterThan(0)
  })
})

describe('the end of a level in real time', () => {
  it('shows the result a moment after the last bite, and disarms', () => {
    const r = rig()
    r.session.arm({ kind: 'plant', plant: 'bramblet' })
    for (let wave = 0; wave < FIRST.waves.length && !r.session.outcome; wave++) {
      r.session.command({ type: 'call' })
      r.session.frame(FRAME, true)
      for (let i = 0; i < 30000 && r.session.world.phase === 'wave'; i++) r.session.frame(FRAME * 3, true)
    }
    expect(r.session.outcome?.won).toBe(false)
    expect(r.session.armed).toBeNull()
    expect(r.session.resultShown).toBe(false)
    r.session.frame(RESULT_DELAY_SECONDS / 2, true)
    expect(r.session.resultShown).toBe(false)
    r.session.frame(RESULT_DELAY_SECONDS / 2 + 0.01, true)
    expect(r.session.resultShown).toBe(true)
    // nothing can be picked up or selected any more
    r.session.arm({ kind: 'plant', plant: 'bramblet' })
    expect(r.session.armed).toBeNull()
  })

  it('a selected burr plant is let go when the level ends, so its specks never show behind the result', () => {
    const r = rig(BURRS)
    r.session.command({ type: 'place', plant: 'hitchburr', x: 2, y: 0 })
    r.session.frame(FRAME, true)
    const id = plantAtCell(r.session.world, 2, 0)!.id
    r.session.select(id)
    expect(r.session.selected).toBe(id)
    r.session.command({ type: 'call' })
    for (let i = 0; i < 30000 && !r.session.outcome; i++) r.session.frame(FRAME * 3, true)
    expect(r.session.outcome).not.toBeNull()
    expect(r.session.selected).toBe(-1)
    r.session.select(id)
    expect(r.session.selected).toBe(-1)
  })
})

describe('the tutorial in a session', () => {
  it('is there only when asked for, and only on the level that has one', () => {
    expect(rig(FIRST, false).session.caption()).toBeNull()
    expect(rig(TWIN, true).session.caption()).toBeNull()
    expect(rig(TWIN, true).session.hasTutorial).toBe(false)
    const { session } = rig(FIRST, true)
    expect(session.hasTutorial).toBe(true)
    expect(session.caption()).toEqual({
      id: 1,
      text: 'Bugs take the shortest way. Block it.',
      target: { kind: 'plant', plant: 'bramblet' },
      canSkip: true,
    })
    expect(session.hints()).toEqual([40])
  })

  it('moves on with the world, through frames and through advance() alike', () => {
    const { session } = rig(FIRST, true)
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.frame(FRAME, false)
    expect(session.caption()?.text).toBe('Lancegrass stabs along its row and column.')
    expect(session.hints()).toEqual([48])
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    session.advance(1)
    expect(session.caption()).toMatchObject({ text: 'Ready? Call the wave.', target: { kind: 'call' } })
    expect(session.hints()).toEqual([])
    session.command({ type: 'call' })
    session.advance(1)
    expect(session.caption()).toBeNull()
    while (session.world.phase === 'wave') session.advance(60)
    expect(session.caption()?.text).toBe('Walls can grow. Tap it, then Grow.')
  })

  it('counts the closing remark in real seconds, and in ticks when advanced', () => {
    const { session } = rig(FIRST, true)
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    for (let wave = 0; wave < 2; wave++) {
      session.command({ type: 'call' })
      session.advance(1)
      while (session.world.phase === 'wave') session.advance(60)
    }
    expect(session.world.wave).toBe(2)
    expect(session.caption()?.text).toBe('Cover the trail. Longer is not always better.')
    session.advance(120)
    expect(session.caption()).not.toBeNull()
    session.advance(300)
    expect(session.caption()).toBeNull()
  })

  it('says what it teaches, and only while it runs', () => {
    expect(rig(FIRST, true, 1, ['plant:bramblet']).session.taught).toEqual(['plant:bramblet'])
    expect(rig(FIRST, false, 1, ['plant:bramblet']).session.taught).toEqual([])
  })

  it('has ended once its last step is done, and never when there is none', () => {
    expect(rig(FIRST, false).session.tutorialEnded()).toBe(false)
    const { session } = rig(FIRST, true)
    expect(session.tutorialEnded()).toBe(false)
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    for (let wave = 0; wave < 2; wave++) {
      session.command({ type: 'call' })
      session.advance(1)
      while (session.world.phase === 'wave') session.advance(60)
    }
    expect(session.tutorialEnded()).toBe(false)
    session.advance(420)
    expect(session.caption()).toBeNull()
    expect(session.tutorialEnded()).toBe(true)
  })

  it('can be skipped, and has then ended', () => {
    const { session } = rig(FIRST, true)
    session.skipTutorial()
    expect(session.tutorialEnded()).toBe(true)
    expect(session.caption()).toBeNull()
    expect(session.hints()).toEqual([])
    session.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    session.frame(FRAME, false)
    expect(session.caption()).toBeNull()
  })
})
