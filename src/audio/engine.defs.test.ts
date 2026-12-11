/**
 * The live engine hands the definitions it is given on to the event mapping untouched: what a level on
 * other definitions sounds like is decided by its world, all the way to the voice that starts.
 *
 * Node has no Web Audio, so the context is a stand-in with just what the engine touches before a voice,
 * and sounds.ts is replaced by a list of the ids it was asked to render.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { GameDefs, SimEvent } from '../sim/types.ts'
import { createAudio } from './engine.ts'
import type { SoundId } from './types.ts'

const rendered = vi.hoisted(() => [] as string[])

vi.mock('./sounds.ts', () => ({
  makeNoiseBuffer: () => ({}),
  renderSound: (_ctx: unknown, _out: unknown, _noise: unknown, id: SoundId) => {
    rendered.push(id)
    return { sources: [], end: 0 }
  },
}))

/** An audio param or node that accepts anything: every property is itself, every call returns itself. */
function anything(): unknown {
  const node: unknown = new Proxy(function () {}, {
    get: (_target, key) => (key === 'value' ? 1 : node),
    set: () => true,
    apply: () => node,
  })
  return node
}

class FakeContext {
  currentTime = 1
  state = 'running'
  destination = anything()
  createGain = () => anything()
  createDynamicsCompressor = () => anything()
  resume = () => Promise.resolve()
  suspend = () => Promise.resolve()
}

const placed = (kind: 'bramblet' | 'lancegrass'): SimEvent => ({
  type: 'placed',
  plant: 1,
  kind,
  cell: 0,
  midWave: false,
})

describe('createAudio plays events by the definitions passed with them', () => {
  beforeEach(() => {
    rendered.length = 0
    vi.stubGlobal('AudioContext', FakeContext)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('the same event is a wall going in on one world and an attacker on another', () => {
    // The hedge made an attacker and the lance made the wall: the opposite of the fixtures.
    const swapped = structuredClone(TEST_DEFS) as GameDefs
    swapped.plants.bramblet.wall = false
    swapped.plants.lancegrass.wall = true

    const audio = createAudio()
    audio.unlock()
    audio.onEvents([placed('bramblet'), placed('lancegrass')], TEST_DEFS)
    expect(rendered).toEqual(['placeWall', 'place'])

    // a fresh engine, so the rate limit of the first batch is out of the way
    rendered.length = 0
    const other = createAudio()
    other.unlock()
    other.onEvents([placed('bramblet'), placed('lancegrass')], swapped)
    expect(rendered).toEqual(['place', 'placeWall'])
  })

  it('one engine handed two definitions in turn hears each batch by its own', () => {
    // A level started on other definitions after the first: the engine must not keep the first it saw.
    const ringed = structuredClone(TEST_DEFS) as GameDefs
    const second = ringed.plants.lancegrass.tiers[1]!
    second.attack = { kind: 'ring', damage: 14, interval: 1, targets: 1 }
    const blow: SimEvent = {
      type: 'attack',
      plant: 1,
      kind: 'lancegrass',
      tier: 2,
      cell: 0,
      arm: 0,
      reach: 1,
      targets: [1],
      x: 0.5,
      y: 0.5,
      shot: -1,
      travel: 0,
    }
    const audio = createAudio()
    audio.unlock()
    audio.onEvents([blow], TEST_DEFS)
    audio.reset()
    audio.onEvents([blow], ringed)
    audio.reset()
    audio.onEvents([blow], TEST_DEFS)
    expect(rendered).toEqual(['lance', 'coil', 'lance'])
  })

  it('an event naming no plant does not cost the batch its bite', () => {
    const odd = {
      type: 'attack',
      plant: 1,
      kind: 'constructor',
      tier: 1,
      cell: 0,
      arm: 0,
      reach: 1,
      targets: [],
    }
    const bite: SimEvent = { type: 'bite', insect: 1, kind: 'ant', bites: 1, bitesLeft: 3 }
    const audio = createAudio()
    audio.unlock()
    audio.onEvents([odd as unknown as SimEvent, bite], TEST_DEFS)
    expect(rendered).toEqual(['bite'])
  })

  it('stays silent before unlock, whatever the definitions', () => {
    createAudio().onEvents([placed('bramblet')], TEST_DEFS)
    expect(rendered).toEqual([])
  })
})
