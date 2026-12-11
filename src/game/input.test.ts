import { describe, expect, it } from 'vitest'
import { plantAtCell, plantCoverage, sightLost, step } from '../sim/index.ts'
import type { Command, World } from '../sim/types.ts'
import { commandFor, ghostFor, itemForKey, sameItem, wouldGrow } from './input.ts'
import { createWorld, DARE_PLANTS, DROPS, SHOTS, TEST_DEFS, TEST_LEVELS } from './testkit.ts'

/** A fixture level (0 First Furrow, 1 Twin Burrows, 2 Rockery) on the fixture definitions. */
function world(level = 0): World {
  return createWorld(TEST_LEVELS[level]!, 1)
}

describe('what is in hand', () => {
  it('tells items apart', () => {
    expect(sameItem(null, null)).toBe(true)
    expect(sameItem({ kind: 'plant', plant: 'bramblet' }, null)).toBe(false)
    expect(sameItem({ kind: 'plant', plant: 'bramblet' }, { kind: 'plant', plant: 'bramblet' })).toBe(true)
    expect(sameItem({ kind: 'plant', plant: 'bramblet' }, { kind: 'plant', plant: 'lancegrass' })).toBe(false)
    expect(sameItem({ kind: 'bonus', bonus: 'spray' }, { kind: 'bonus', bonus: 'spray' })).toBe(true)
    expect(sameItem({ kind: 'bonus', bonus: 'spray' }, { kind: 'bonus', bonus: 'fire' })).toBe(false)
    expect(sameItem({ kind: 'bonus', bonus: 'spray' }, { kind: 'plant', plant: 'bramblet' })).toBe(false)
  })

  it('keys pick up tray items in tray order', () => {
    const rockery = world(2)
    expect(itemForKey(rockery, '1', 'Digit1')).toEqual({ kind: 'plant', plant: 'bramblet' })
    expect(itemForKey(rockery, '4', 'Digit4')).toEqual({ kind: 'plant', plant: 'gumweed' })
    // a keyboard whose top row needs Shift for digits still has the Digit codes
    expect(itemForKey(rockery, '&', 'Digit1')).toEqual({ kind: 'plant', plant: 'bramblet' })
    expect(itemForKey(rockery, 'q', 'KeyQ')).toEqual({ kind: 'bonus', bonus: 'spray' })
    expect(itemForKey(rockery, 'W', 'KeyW')).toEqual({ kind: 'bonus', bonus: 'fire' })
    expect(itemForKey(rockery, '5', 'Digit5')).toBeNull()
    expect(itemForKey(rockery, 'x', 'KeyX')).toBeNull()
    // First Furrow has two plants and one bonus
    const first = world(0)
    expect(itemForKey(first, '3', 'Digit3')).toBeNull()
    expect(itemForKey(first, 'w', 'KeyW')).toBeNull()
    expect(itemForKey(first, 'q', 'KeyQ')).toEqual({ kind: 'bonus', bonus: 'spray' })
  })

  it('a tray of eight plants is picked up by 1 to 8', () => {
    const shots = createWorld(SHOTS, 1)
    SHOTS.plants.forEach((plant, i) => {
      expect(itemForKey(shots, String(i + 1), `Digit${i + 1}`)).toEqual({ kind: 'plant', plant })
    })
    expect(itemForKey(shots, '9', 'Digit9')).toBeNull()
    expect(itemForKey(shots, '0', 'Digit0')).toBeNull()
  })

  it('a tray of five bonuses is picked up by Q, W, E, R and T, in tray order', () => {
    const drops = createWorld(DROPS, 1)
    const keys = ['q', 'W', 'e', 'R', 't']
    DROPS.bonuses.forEach((offered, i) => {
      const key = keys[i]!
      expect(itemForKey(drops, key, `Key${key.toUpperCase()}`)).toEqual({ kind: 'bonus', bonus: offered.id })
    })
    expect(DROPS.bonuses.map((b) => b.id)).toEqual(['spray', 'fire', 'can', 'tea', 'whistle'])
    expect(itemForKey(drops, 'y', 'KeyY')).toBeNull()
    // two bonuses: E, R and T pick up nothing
    const rockery = world(2)
    expect(itemForKey(rockery, 'e', 'KeyE')).toBeNull()
    expect(itemForKey(rockery, 't', 'KeyT')).toBeNull()
  })
})

describe('dropping an item on a cell', () => {
  it('plants on empty ground', () => {
    const w = world()
    expect(commandFor(w, { kind: 'plant', plant: 'lancegrass' }, 3, 5)).toEqual({
      type: 'place',
      plant: 'lancegrass',
      x: 3,
      y: 5,
    })
  })

  it('grows a wall when an attacker is dropped on it, and only then', () => {
    const w = world()
    step(w, [
      { type: 'place', plant: 'bramblet', x: 4, y: 4 },
      { type: 'place', plant: 'lancegrass', x: 3, y: 5 },
    ])
    const lance = { kind: 'plant', plant: 'lancegrass' } as const
    const wall = { kind: 'plant', plant: 'bramblet' } as const
    expect(wouldGrow(w, lance, 4, 4)).toBe(true)
    expect(commandFor(w, lance, 4, 4)).toEqual({ type: 'grow', x: 4, y: 4, into: 'lancegrass' })
    // a wall on a wall, or anything on an attacker, is an ordinary (refused) placement
    expect(wouldGrow(w, wall, 4, 4)).toBe(false)
    expect(commandFor(w, wall, 4, 4).type).toBe('place')
    expect(wouldGrow(w, lance, 3, 5)).toBe(false)
    expect(commandFor(w, lance, 3, 5).type).toBe('place')
    expect(wouldGrow(w, { kind: 'bonus', bonus: 'spray' }, 4, 4)).toBe(false)
  })

  it('drops a bonus', () => {
    expect(commandFor(world(), { kind: 'bonus', bonus: 'spray' }, 2, 4)).toEqual({
      type: 'bonus',
      bonus: 'spray',
      x: 2,
      y: 4,
    })
  })
})

describe('the ghost', () => {
  it('previews a placement with its routes and coverage', () => {
    const w = world()
    const ghost = ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 4, 4)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost).toMatchObject({ plant: 'bramblet', x: 4, y: 4, grow: false, growOk: false })
    expect(ghost.check.ok).toBe(true)
    expect(ghost.check.routes?.map((r) => (r ? r.length - 1 : null))).toEqual([14])
    expect(ghost.coverage).toEqual([])
    const lance = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 3, 5)
    if (lance.kind !== 'plant') throw new Error('not a plant ghost')
    expect(lance.coverage.length).toBeGreaterThan(0)
  })

  it('says why a placement would be refused', () => {
    const w = world()
    const rock = ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 4, 0)
    expect(rock.check).toMatchObject({ ok: false, reason: 'terrain' })
  })

  it('is a grow ghost over a wall, allowed while the dew lasts', () => {
    const w = world()
    step(w, [{ type: 'place', plant: 'bramblet', x: 4, y: 4 }])
    const rich = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 4, 4)
    expect(rich).toMatchObject({ kind: 'plant', grow: true, growOk: true })
    step(w, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    const poor = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 4, 4)
    expect(poor).toMatchObject({ kind: 'plant', grow: true, growOk: false })
  })

  it('previews a bonus even before it can be dropped', () => {
    const w = world()
    const ghost = ghostFor(w, { kind: 'bonus', bonus: 'spray' }, 2, 4)
    if (ghost.kind !== 'bonus') throw new Error('not a bonus ghost')
    expect(ghost.check).toMatchObject({ ok: false, reason: 'calm', x: 2.5, y: 4.5 })
    expect(ghost.check.radius).toBeGreaterThan(0)
  })

  it('previews a plant at tier 1, whatever tier the same kind stands at elsewhere', () => {
    const w = world()
    const ghost = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 3, 5)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    step(w, [{ type: 'place', plant: 'lancegrass', x: 3, y: 5 }])
    step(w, [{ type: 'upgrade', x: 3, y: 5 }])
    expect(w.plants[0]?.tier).toBe(2)
    const again = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 3, 5)
    if (again.kind !== 'plant') throw new Error('not a plant ghost')
    expect(again.coverage).toEqual(ghost.coverage)
  })
})

describe('the ghost and the Dare', () => {
  /** Lone Ants with a Dare of at most two plants, two of them in, and the first wave called. */
  function atTheLimit(): World {
    const w = createWorld(DARE_PLANTS, 1)
    step(w, [{ type: 'place', plant: 'bramblet', x: 7, y: 7 }])
    step(w, [{ type: 'place', plant: 'bramblet', x: 7, y: 1 }])
    step(w, [{ type: 'call' }])
    expect(w.phase).toBe('wave')
    return w
  }

  it('a plant that would break the Dare wears the mark while the goals are shown', () => {
    const w = atTheLimit()
    const ghost = ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 6, 7, true)
    expect(ghost.check.ok).toBe(true)
    expect(ghost.breaksDare).toBe(true)
  })

  it('no ghost wears it before the goals are shown', () => {
    const w = atTheLimit()
    expect(ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 6, 7).breaksDare).toBe(false)
    expect(ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 6, 7, false).breaksDare).toBe(false)
  })

  it('a refused ghost never wears it: the refusal says enough', () => {
    const w = atTheLimit()
    const refused = ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 7, 7, true)
    expect(refused.check.ok).toBe(false)
    expect(refused.breaksDare).toBe(false)
  })

  it('in calm nothing is marked: nothing counts until the call, whose own mark warns', () => {
    const w = createWorld(DARE_PLANTS, 1)
    step(w, [{ type: 'place', plant: 'bramblet', x: 7, y: 7 }])
    step(w, [{ type: 'place', plant: 'bramblet', x: 7, y: 1 }])
    expect(ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 6, 7, true).breaksDare).toBe(false)
  })

  it('within the limit, nothing is marked', () => {
    const w = createWorld(DARE_PLANTS, 1)
    step(w, [{ type: 'place', plant: 'bramblet', x: 7, y: 7 }])
    step(w, [{ type: 'call' }])
    expect(ghostFor(w, { kind: 'plant', plant: 'bramblet' }, 6, 7, true).breaksDare).toBe(false)
  })

  it('a grow keeps the count, so a grow ghost on a wall is not marked', () => {
    const w = atTheLimit()
    const grow = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 7, 7, true)
    expect(grow).toMatchObject({ kind: 'plant', grow: true, growOk: true, breaksDare: false })
  })
})

describe('the ghost and the plants that need a clear line (Ghost.blinds)', () => {
  const ARROW = { type: 'place', plant: 'arrowleaf', x: 1, y: 2 } as const
  const LANCE = { type: 'place', plant: 'lancegrass', x: 3, y: 4 } as const
  const POD = { type: 'place', plant: 'scatterpod', x: 1, y: 0 } as const
  const WALL = { kind: 'plant', plant: 'bramblet' } as const

  /** SHOTS with the commands of `setup`, one a tick, each of them taken. */
  function built(setup: Command[], dew = SHOTS.startDew): World {
    const w = createWorld({ ...SHOTS, startDew: dew }, 1)
    for (const command of setup) step(w, [command])
    expect(w.plants).toHaveLength(setup.length)
    return w
  }

  /** The cells each standing plant really loses once a wall stands on (x, y), in id order. */
  function lostByPlacing(setup: Command[], x: number, y: number): { plant: number; cells: number[] }[] {
    const before = built(setup)
    const after = built(setup)
    step(after, [{ type: 'place', plant: 'bramblet', x, y }])
    expect(plantAtCell(after, x, y)?.kind).toBe('bramblet')
    return before.plants
      .map((p) => {
        const now = plantCoverage(after, p.kind, p.x, p.y, p.tier)
        const cells = plantCoverage(before, p.kind, p.x, p.y, p.tier).filter((c) => !now.includes(c))
        return { plant: p.id, cells }
      })
      .filter((lost) => lost.cells.length > 0)
  }

  const sorted = (blinds: { plant: number; cells: number[] }[]) =>
    blinds.map((b) => ({ plant: b.plant, cells: [...b.cells].sort((a, c) => a - c) }))

  it('a wall in front of an Arrowleaf and across a Lancegrass arm crosses out what each would lose', () => {
    const setup = [ARROW, POD, LANCE]
    const w = built(setup)
    const ghost = ghostFor(w, WALL, 3, 2)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost.check.ok).toBe(true)
    const expected = lostByPlacing(setup, 3, 2)
    // the sniper and the piercer lose cells; the mortar lobs over walls and loses none
    expect(expected.map((b) => w.plants.find((p) => p.id === b.plant)!.kind)).toEqual([
      'arrowleaf',
      'lancegrass',
    ])
    expect(sorted(ghost.blinds)).toEqual(sorted(expected))
  })

  it('any plant aimed there shows it, an attacker as well as a wall', () => {
    const w = built([ARROW])
    const ghost = ghostFor(w, { kind: 'plant', plant: 'duskbloom' }, 3, 2)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost.blinds).toEqual(sightLost(w, 3, 2))
    expect(ghost.blinds.length).toBe(1)
  })

  it('a cell that hides nothing costs nothing', () => {
    const w = built([ARROW])
    const ghost = ghostFor(w, WALL, 8, 4)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost.check.ok).toBe(true)
    expect(ghost.blinds).toEqual([])
  })

  it('a placement the purse cannot pay for yet still shows its cost', () => {
    const setup = [ARROW]
    const w = built(setup, TEST_DEFS.plants.arrowleaf.tiers[0]!.cost + 5)
    const ghost = ghostFor(w, WALL, 3, 2)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost.check).toMatchObject({ ok: false, reason: 'dew' })
    expect(ghost.blinds).toEqual(sightLost(w, 3, 2))
    expect(ghost.blinds.length).toBe(1)
  })

  it('a placement the maze refuses still shows its cost, like its trail', () => {
    // a wall across the bed but for (3, 2): a plant there would cut the bugs off
    const column = [0, 1, 3, 4].map((y) => ({ type: 'place', plant: 'bramblet', x: 3, y }) as const)
    const w = built([ARROW, ...column])
    const ghost = ghostFor(w, WALL, 3, 2)
    if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
    expect(ghost.check).toMatchObject({ ok: false, reason: 'blocks' })
    expect(ghost.blinds.length).toBeGreaterThan(0)
    expect(ghost.blinds).toEqual(sightLost(w, 3, 2))
  })

  it('mid-wave, the crosses hold while bugs walk over and past the aimed cell', () => {
    // (2, 1) is on the trail: free on some ticks, under a bug on others, and on others again a wall
    // there would bend a bug still walking. The cost of the wall is the same throughout.
    const w = built([ARROW])
    step(w, [{ type: 'call' }])
    const reasons = new Set<string | null>()
    for (let t = 0; t < 1500 && w.phase === 'wave'; t++, step(w, [])) {
      const ghost = ghostFor(w, WALL, 2, 1)
      if (ghost.kind !== 'plant') throw new Error('not a plant ghost')
      reasons.add(ghost.check.reason)
      expect(ghost.blinds.length).toBeGreaterThan(0)
      expect(ghost.blinds).toEqual(sightLost(w, 2, 1))
    }
    expect([...reasons].sort()).toEqual(['insect', 'reroutes', null].sort())
  })

  it('where no plant can ever stand, nothing is crossed out', () => {
    // an Arrowleaf and a Lancegrass whose lines pass over the burrow
    const w = built([
      { type: 'place', plant: 'arrowleaf', x: 0, y: 0 },
      { type: 'place', plant: 'lancegrass', x: 0, y: 4 },
    ])
    const [entrance] = SHOTS.entrances
    expect(sightLost(w, entrance!.x, entrance!.y).length).toBeGreaterThan(0)
    const burrow = ghostFor(w, WALL, entrance!.x, entrance!.y)
    if (burrow.kind !== 'plant') throw new Error('not a plant ghost')
    expect(burrow.check.reason).toBe('terrain')
    expect(burrow.blinds).toEqual([])
    // and on a plant's own cell
    const occupied = ghostFor(w, WALL, 0, 0)
    if (occupied.kind !== 'plant') throw new Error('not a plant ghost')
    expect(occupied.check.reason).toBe('occupied')
    expect(occupied.blinds).toEqual([])
  })

  it('a grow stands where a wall already blocks the view: it blinds nobody new', () => {
    const w = built([ARROW, { type: 'place', plant: 'bramblet', x: 3, y: 2 }])
    const ghost = ghostFor(w, { kind: 'plant', plant: 'lancegrass' }, 3, 2)
    expect(ghost).toMatchObject({ kind: 'plant', grow: true, growOk: true, blinds: [] })
  })
})
