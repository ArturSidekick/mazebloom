import type { Page } from '@playwright/test'
import type { SoundStats } from '../src/audio/sounds-page.ts'
import type { SoundId } from '../src/audio/types.ts'
import { CHARGE } from './fixtures.ts'
import { boot, cardButton, expect, holdAt, practice, pressCell, send, state, test } from './helpers.ts'
import { playHeadless } from './marks.ts'

/** Below this RMS a sound counts as silent. */
const MIN_RMS = 0.002
/** "Decayed to near silence": every sample after the stated duration is under -60 dBFS. */
const SILENCE = 0.001
const BATTLE_MAX_S = 0.4

test('every sound renders offline: audible, finite, unclipped, decayed by its duration', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'offline rendering is checked on desktop only')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/sounds.html')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')

  const ids = await page.evaluate(() => window.mazebloomAudio?.ids ?? [])
  // No count is pinned here, so a new sound costs no test repair: every id is checked below, each
  // once, with a button of its own on the board, and the five of tiers, undo, stars, arrival cards and
  // areas are among them.
  expect(ids.length).toBeGreaterThan(0)
  expect(new Set(ids).size, 'every id once').toBe(ids.length)
  expect(ids).toEqual(expect.arrayContaining(['upgrade', 'undo', 'star', 'arrival', 'areaOpen']))
  await expect(page.locator('button[data-sound]')).toHaveCount(ids.length)

  const results: SoundStats[] = []
  for (const id of ids) {
    results.push(await page.evaluate((sid) => window.mazebloomAudio!.analyze(sid), id))
  }
  // a kill streak at its top pitch must stay clean too
  results.push(
    await page.evaluate(() => window.mazebloomAudio!.analyze('pop', window.mazebloomAudio!.streakMaxPitch)),
  )

  const table = results
    .map(
      (r) =>
        `${r.id.padEnd(10)} x${r.pitch.toFixed(2)}  peak ${r.peak.toFixed(3)}  rms ${r.rms.toFixed(4)}  ` +
        `audible ${(r.audibleUntil * 1000).toFixed(0).padStart(4)} ms / stated ${(r.duration * 1000).toFixed(0)} ms`,
    )
    .join('\n')
  console.log(table)
  await testInfo.attach('sound-stats', { body: table, contentType: 'text/plain' })

  for (const r of results) {
    const label = `${r.id} x${r.pitch.toFixed(2)}`
    expect(r.allFinite, `${label}: finite`).toBe(true)
    expect(r.rms, `${label}: not silent`).toBeGreaterThan(MIN_RMS)
    expect(r.peak, `${label}: peak`).toBeLessThanOrEqual(1)
    expect(r.tailPeak, `${label}: silent after duration`).toBeLessThan(SILENCE)
    expect(r.audibleUntil, `${label}: audible length`).toBeLessThanOrEqual(r.duration)
    // the stated duration is honest, not a generous guess
    expect(r.audibleUntil, `${label}: audible length`).toBeGreaterThan(r.duration * 0.6)
    if (r.battle) expect(r.duration, `${label}: battle sound length`).toBeLessThanOrEqual(BATTLE_MAX_S)
  }

  const loudest = results.reduce((a, b) => (b.peak > a.peak ? b : a))
  const one = await page.evaluate((id) => window.mazebloomAudio!.analyzeStack(id, 1), loudest.id)
  const stack = await page.evaluate((id) => window.mazebloomAudio!.analyzeStack(id), loudest.id)
  console.log(
    `master chain, ${loudest.id} (raw peak ${loudest.peak.toFixed(3)}): 1 voice peak ${one.peak.toFixed(3)}, ` +
      `12 in-phase voices peak ${stack.peak.toFixed(3)}`,
  )
  expect(one.allFinite && stack.allFinite).toBe(true)
  expect(stack.peak).toBeLessThanOrEqual(1)

  // The volume law: the volume scales what leaves the master chain, after the compressor, so half the
  // volume is exactly half the peak (ahead of the compressor, half the volume kept 0.82 of a bite).
  const bite = [{ id: 'bite', at: 0, pitch: 1 }] as const
  const full = await page.evaluate((notes) => window.mazebloomAudio!.analyzeMaster(notes, 1), bite)
  const half = await page.evaluate((notes) => window.mazebloomAudio!.analyzeMaster(notes, 0.5), bite)
  const none = await page.evaluate((notes) => window.mazebloomAudio!.analyzeMaster(notes, 0), bite)
  console.log(`volume law, bite: peak ${full.peak.toFixed(4)} at 1, ${half.peak.toFixed(4)} at 0.5`)
  expect(full.peak, 'a bite through the chain at full volume is heard').toBeGreaterThan(MIN_RMS)
  expect(half.peak / full.peak, 'half the volume, half the peak').toBeCloseTo(0.5, 3)
  expect(none.peak, 'volume 0 is silence').toBe(0)
  expect(errors).toEqual([])
})

/** The six sounds of the four new plants, and the MVP's blows they are held to. */
const SHOT_AND_BURR_SOUNDS: SoundId[] = ['pod', 'podBurst', 'dart', 'sting', 'burr', 'burrHop']
const MVP_BLOWS: SoundId[] = ['lance', 'coil', 'hit', 'hitArmour', 'pop']
/** The eleven sounds of the ground insects and the three new bonuses (slice 2). */
const GROUND_AND_DROP_SOUNDS: SoundId[] = [
  'snip',
  'stench',
  'dash',
  'dashEnd',
  'bossArrive',
  'bossFall',
  'can',
  'tea',
  'perkUp',
  'whistle',
  'peck',
]

test('the sounds of the new plants, insects and bonuses are no louder, peakier or brighter than the MVP blows', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'offline rendering is checked on desktop only')
  await page.goto('/dev/sounds.html')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  const ids = await page.evaluate(() => window.mazebloomAudio?.ids ?? [])
  expect(ids).toEqual(
    expect.arrayContaining([...SHOT_AND_BURR_SOUNDS, ...GROUND_AND_DROP_SOUNDS, ...MVP_BLOWS]),
  )

  // A crowd fight plays these dozens of times a wave: none may stand out of the mix the MVP set. The
  // ceiling is measured at run time, so a retuned MVP sound moves it and costs no test repair.
  const measure = (id: SoundId) =>
    page.evaluate(async (sid) => {
      const audio = window.mazebloomAudio!
      const stats = await audio.analyze(sid)
      const timbre = await audio.analyzeTimbre(sid)
      return { id: sid, peak: stats.peak, loudness: timbre.loudness, above3k: timbre.above3k }
    }, id)
  const blows = []
  for (const id of MVP_BLOWS) blows.push(await measure(id))
  const ceiling = {
    peak: Math.max(...blows.map((b) => b.peak)),
    loudness: Math.max(...blows.map((b) => b.loudness)),
    above3k: Math.max(...blows.map((b) => b.above3k)),
  }
  for (const id of [...SHOT_AND_BURR_SOUNDS, ...GROUND_AND_DROP_SOUNDS]) {
    const s = await measure(id)
    expect(s.peak, `${id}: peak`).toBeLessThanOrEqual(ceiling.peak)
    expect(s.loudness, `${id}: loudness`).toBeLessThanOrEqual(ceiling.loudness)
    expect(s.above3k, `${id}: energy above 3 kHz`).toBeLessThanOrEqual(ceiling.above3k)
  }

  // The one looping sound, a charge's rumble, run for a few seconds and stopped: under the same ceiling,
  // starting from silence (no click), silent once stopped, and no blanket over the blows of the fight
  // (a hit over the running rumble keeps most of its peak; it is not the same by design).
  const rumble = await page.evaluate(() => window.mazebloomAudio!.analyzeRumble(3))
  expect(rumble.allFinite, 'rumble: finite').toBe(true)
  expect(rumble.rms, 'rumble: heard').toBeGreaterThan(MIN_RMS)
  expect(rumble.peak, 'rumble: peak').toBeLessThanOrEqual(ceiling.peak)
  expect(rumble.loudness, 'rumble: loudness').toBeLessThanOrEqual(ceiling.loudness)
  expect(rumble.above3k, 'rumble: energy above 3 kHz').toBeLessThanOrEqual(ceiling.above3k)
  expect(rumble.firstSample, 'rumble: starts from silence').toBe(0)
  expect(rumble.tailPeak, 'rumble: silent once stopped').toBeLessThan(SILENCE)
  expect(rumble.hitOverRumble, 'a hit over the rumble').toBeGreaterThan(0.8 * rumble.hitAlone)
})

test('the live engine plays after a click and steals the oldest voice past the cap', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'checked on desktop only')
  await page.addInitScript(() => {
    const counts = { start: 0, stop: 0 }
    ;(window as unknown as { sourceCounts: typeof counts }).sourceCounts = counts
    // AudioBufferSourceNode declares its own start(), so patch every prototype that owns one
    const protos = [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype]
    for (const proto of protos) {
      for (const name of ['start', 'stop'] as const) {
        if (!Object.prototype.hasOwnProperty.call(proto, name)) continue
        const original = proto[name] as (this: unknown, ...args: unknown[]) => void
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: unknown, ...args: unknown[]) {
            counts[name]++
            return original.apply(this, args)
          },
        })
      }
    }
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/sounds.html')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  const counts = () =>
    page.evaluate(() => ({
      ...(window as unknown as { sourceCounts: { start: number; stop: number } }).sourceCounts,
    }))

  // tap = one oscillator + one noise burst
  await page.locator('button[data-sound="tap"]').click()
  expect(await counts()).toEqual({ start: 2, stop: 2 })

  // lose lasts 1.5 s and has 4 sources; 13 of them in a row overflow the 12-voice cap, so the oldest
  // voice gets cut: its sources receive a second, earlier stop()
  const lose = page.locator('button[data-sound="lose"]')
  for (let i = 0; i < 13; i++) await lose.click({ delay: 0 })
  const after = await counts()
  expect(after.start).toBe(2 + 13 * 4)
  expect(after.stop).toBeGreaterThanOrEqual(after.start + 4)

  // muted: nothing new starts
  await page.locator('#mute').check()
  await page.locator('button[data-sound="pop"]').click()
  expect((await counts()).start).toBe(after.start)
  expect(errors).toEqual([])
})

// --- the rumble of a charge in the real game --------------------------------------------------------

/**
 * What the page's sound does, from its first script on: every looping source started (a looping sound
 * that is never stopped would ring on for ever), and the output of the context, one record per render
 * block (its first frame and its peak), taken by a worklet on whatever feeds the speakers.
 */
interface Heard {
  loops: { ended: boolean }[]
  blocks: [number, number][]
  ctx: AudioContext | null
}

async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const heard: Heard = { loops: [], blocks: [], ctx: null }
    ;(window as unknown as { __heard: Heard }).__heard = heard
    for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype]) {
      if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue
      const start = proto.start as (this: AudioScheduledSourceNode, ...args: unknown[]) => void
      Object.defineProperty(proto, 'start', {
        configurable: true,
        writable: true,
        value(this: AudioScheduledSourceNode, ...args: unknown[]) {
          if (this instanceof AudioBufferSourceNode && this.loop) {
            const loop = { ended: false }
            heard.loops.push(loop)
            this.addEventListener('ended', () => (loop.ended = true))
          }
          return start.apply(this, args)
        },
      })
    }
    const code = `registerProcessor('heard', class extends AudioWorkletProcessor {
      process(inputs) {
        const ch = inputs[0] && inputs[0][0]
        let peak = 0
        if (ch) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]))
        this.port.postMessage([currentFrame, peak])
        return true
      }
    })`
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const [destination] = args
      if (destination instanceof AudioDestinationNode && heard.ctx !== this.context) {
        const ctx = this.context as AudioContext
        heard.ctx = ctx
        void ctx.audioWorklet.addModule(url).then(() => {
          const tap = new AudioWorkletNode(ctx, 'heard')
          tap.port.onmessage = (e: MessageEvent<[number, number]>) => heard.blocks.push(e.data)
          connect.call(this, tap)
        })
      }
      return connect.apply(this, args)
    } as typeof AudioNode.prototype.connect
  })
}

/**
 * The loudest the output was from `seconds` of context time on (0 when nothing was rendered): in all, in
 * its first render block and in the rest; how many blocks there were, and the loops still running.
 */
function heardSince(
  page: Page,
  seconds: number,
): Promise<{ peak: number; first: number; rest: number; blocks: number; looping: number }> {
  return page.evaluate((from) => {
    const heard = (window as unknown as { __heard: Heard }).__heard
    const rate = heard.ctx?.sampleRate ?? 48000
    const after = heard.blocks.filter(([frame]) => frame / rate >= from)
    const loudest = (blocks: [number, number][]) => blocks.reduce((m, [, p]) => Math.max(m, p), 0)
    return {
      peak: loudest(after),
      first: loudest(after.slice(0, 1)),
      rest: loudest(after.slice(1)),
      blocks: after.length,
      looping: heard.loops.filter((l) => !l.ended).length,
    }
  }, seconds)
}

const clock = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __heard: Heard }).__heard.ctx?.currentTime ?? 0)

/** Under this the output counts as silent. */
const QUIET = 1e-4

/** CHARGE played headless from its call: the ticks its beetle's charge starts and ends on. */
function chargeTicks(): { start: number; end: number } {
  const ticks = { start: -1, end: -1 }
  playHeadless(CHARGE, { 0: [{ type: 'call' }] }, 700, (w) => {
    for (const e of w.events) {
      if (e.type === 'dashStarted' && ticks.start < 0) ticks.start = w.tick
      if (e.type === 'dashEnded' && ticks.end < 0) ticks.end = w.tick
    }
  })
  if (ticks.start < 0 || ticks.end < 0) throw new Error('no charge headless')
  return ticks
}

/** A real press: a tap on a touch screen, a click with a mouse. */
async function pressButton(page: Page, name: string, touch: boolean): Promise<void> {
  const button = page.getByRole('button', { name, exact: true })
  if (touch) await button.tap()
  else await button.click()
}

/** Starts CHARGE, unlocks the sound with a key, and lets the beetle charge with the sound on. */
async function intoTheCharge(page: Page, before: () => Promise<void> = async () => {}): Promise<void> {
  const charge = chargeTicks()
  await listen(page)
  await boot(page)
  await practice(page, CHARGE)
  await before()
  // a real key press: the shell unlocks the sound on a player's first input
  await page.keyboard.press('Shift')
  const called = await send(page, { type: 'call' })
  const zero = called.tick - 1
  await holdAt(page, zero + charge.start + 6)
  await page.evaluate(() => window.__game.setPaused(false))
  const from = await clock(page)
  await page.waitForTimeout(300)
  const charging = await heardSince(page, from)
  expect(charging.looping, 'the charge rumbles: a loop runs').toBeGreaterThan(0)
  expect(charging.peak, 'and it is heard').toBeGreaterThan(0.001)
  expect((await state(page)).tick - zero, 'still mid-charge').toBeLessThan(charge.end - 30)
}

for (const leave of ['Menu', 'Restart'] as const) {
  test(`leaving a level by ${leave} from the pause sheet in the middle of a charge stops its rumble`, async ({
    page,
    hasTouch,
  }) => {
    // The one way a player leaves a fight is through the pause sheet, which stills the sound first: the
    // rumble must not wait in the stilled context to ring on over the menu or the fresh attempt.
    await intoTheCharge(page)
    await page.keyboard.press('p')
    await expect(page.getByRole('button', { name: leave, exact: true })).toBeVisible()
    const left = await clock(page)
    await pressButton(page, leave, hasTouch)
    await expect.poll(async () => (await state(page)).paused).toBe(false)
    await page.waitForTimeout(900)
    // Nothing is heard from the moment the sound runs again, and no loop is left running. (Neither press
    // plays a tap. The first render block may still carry a trace of the rumble held in the compressor's
    // look-ahead, measured at under 0.09 by the audio repair of slice 2; never a second one.)
    const after = await heardSince(page, left)
    expect(after.blocks, 'the sound runs on (silence is heard, not assumed)').toBeGreaterThan(20)
    expect(after.first, 'the first block: at most a trace').toBeLessThan(0.09)
    expect(after.rest, 'silent once left').toBeLessThan(QUIET)
    expect(after.looping, 'no sound loops').toBe(0)
  })
}

test('a card asked for in the middle of a charge holds its rumble, and closing it lets the charge rumble on', async ({
  page,
  hasTouch,
}) => {
  // A Lancegrass beside the straight, to select and ask for its card while the beetle charges past.
  await intoTheCharge(page, async () => {
    await send(page, { type: 'place', plant: 'lancegrass', x: 1, y: 1 })
  })
  await pressCell(page, 1, 1, hasTouch)
  await expect.poll(async () => (await state(page)).selected).not.toBeNull()
  const icon = page.locator('.mb-sel__icon')
  if (hasTouch) await icon.tap()
  else await icon.click()
  await expect.poll(async () => (await state(page)).screen).toBe('arrival')
  const held = await clock(page)
  await page.waitForTimeout(500)
  const under = await heardSince(page, held + 0.05)
  expect(under.peak, 'the fight is held, and so is its rumble').toBeLessThan(QUIET)
  expect(under.looping, 'held, not ended: the charge is not over').toBeGreaterThan(0)

  await cardButton(page).click()
  await expect.poll(async () => (await state(page)).screen).toBe('playing')
  const back = await clock(page)
  await page.waitForTimeout(300)
  expect((await heardSince(page, back)).peak, 'the charge rumbles on').toBeGreaterThan(0.001)
})
