import { expect, test } from './helpers.ts'
import type { SoundStats } from '../src/audio/sounds-page.ts'
import type { SoundId } from '../src/audio/types.ts'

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

test('the sounds of the new plants are no louder, peakier or brighter than the MVP blows', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'offline rendering is checked on desktop only')
  await page.goto('/dev/sounds.html')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  const ids = await page.evaluate(() => window.mazebloomAudio?.ids ?? [])
  expect(ids).toEqual(expect.arrayContaining([...SHOT_AND_BURR_SOUNDS, ...MVP_BLOWS]))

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
  for (const id of SHOT_AND_BURR_SOUNDS) {
    const s = await measure(id)
    expect(s.peak, `${id}: peak`).toBeLessThanOrEqual(ceiling.peak)
    expect(s.loudness, `${id}: loudness`).toBeLessThanOrEqual(ceiling.loudness)
    expect(s.above3k, `${id}: energy above 3 kHz`).toBeLessThanOrEqual(ceiling.above3k)
  }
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
