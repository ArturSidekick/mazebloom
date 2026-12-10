import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEST_DEFS } from '../sim/fixtures.ts'
import type { SimEvent } from '../sim/types.ts'
import { createAudio } from './engine.ts'
import { SOUND_IDS } from './sounds.ts'

const battle: SimEvent[] = [
  { type: 'died', insect: 1, kind: 'ant', x: 0, y: 0, bounty: 1, source: 'plant' },
  { type: 'bite', insect: 2, kind: 'ant', bites: 1, bitesLeft: 2 },
  { type: 'won', bitesLeft: 2 },
]

function exerciseEverything(): void {
  const audio = createAudio()
  audio.setSoundVolume(0.5)
  audio.reset()
  for (const id of SOUND_IDS) audio.play(id, { pitch: 2, volume: 0.5 })
  audio.onEvents(battle, TEST_DEFS)
  audio.suspend()
  audio.resume()
  audio.unlock()
  audio.unlock()
  for (const id of SOUND_IDS) audio.play(id)
  audio.onEvents(battle, TEST_DEFS)
  audio.setSoundVolume(Number.NaN)
  audio.setSoundVolume(0)
  audio.play('star')
  audio.reset()
  audio.setMuted(true)
  audio.play('pop')
  audio.suspend()
  audio.resume()
}

describe('createAudio without Web Audio', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is a silent no-op in Node', () => {
    expect(globalThis.AudioContext).toBeUndefined()
    expect(exerciseEverything).not.toThrow()
  })

  it('remembers the mute flag for the caller even before unlock', () => {
    const audio = createAudio()
    expect(audio.isMuted()).toBe(false)
    audio.setMuted(true)
    expect(audio.isMuted()).toBe(true)
    audio.unlock()
    expect(audio.isMuted()).toBe(true)
    audio.setMuted(false)
    expect(audio.isMuted()).toBe(false)
  })

  it('survives an AudioContext that refuses to be created', () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('not allowed')
        }
      },
    )
    expect(exerciseEverything).not.toThrow()
  })

  it('does not create a context before unlock', () => {
    const created = vi.fn()
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          created()
          throw new Error('stop here')
        }
      },
    )
    const audio = createAudio()
    audio.play('tap')
    audio.onEvents(battle, TEST_DEFS)
    audio.suspend()
    audio.resume()
    expect(created).not.toHaveBeenCalled()
    audio.unlock()
    expect(created).toHaveBeenCalledTimes(1)
  })
})
