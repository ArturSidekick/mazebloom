import { BUILDS } from '../src/bot/builds.ts'
import { play } from '../src/bot/play.ts'
import { LEVELS } from '../src/data/levels.ts'
import type { Command } from '../src/sim/types.ts'
import { boot, expect, test } from './helpers.ts'

/**
 * Soak: on every level the balance bots' sensible build is replayed in the real shell, start to result
 * screen, and has to end exactly as the headless bot's game does. The shell runs the same simulation
 * through its own session, event handling, renderer and audio, so agreement here means the shell adds
 * nothing to the rules and loses nothing on the way.
 */

const SEED = 1

for (const level of LEVELS) {
  test(`soak: ${level.name} played through the shell ends as the headless bot's game`, async ({ page }) => {
    const build = BUILDS[level.id]!.reasonable
    const bot = play(level, build.script, { seed: SEED })
    // the replay below buys everything in the calm the script names; a build the bot had to pay for
    // late would need its queue copied too
    expect(bot.retries, 'the build is affordable calm by calm').toEqual([])
    const calms: Command[][] = build.script.calms

    await boot(page)
    const shell = await page.evaluate(
      ([id, seed, script]) => {
        const game = window.__game
        game.startLevel(id, { seed, tutorial: false })
        game.setSpeed(3)
        const routesAfterShopping: number[][] = []
        let refused = 0
        // one tick per purchase, then the call, as the bot plays (src/bot/play.ts)
        for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
          for (const purchase of script[wave] ?? []) {
            const dew = game.state().dew
            game.command(purchase)
            game.advance(1)
            if (game.state().dew === dew) refused += 1
          }
          routesAfterShopping.push(game.state().routes)
          game.command({ type: 'call' })
          game.advance(1)
          // in steps of one tick near the end of a wave is not needed: calm ticks change nothing
          while (game.state().phase === 'wave') game.advance(20)
        }
        const s = game.state()
        return {
          refused,
          routes: routesAfterShopping.at(-1),
          phase: s.phase,
          screen: s.screen,
          result: s.result,
          bites: s.bites,
          kills: s.kills,
          wave: s.wave,
          dew: s.dew,
          speed: s.speed,
          save: game.save(),
        }
      },
      [level.id, SEED, calms] as const,
    )

    expect(shell.refused, 'purchases the shell refused').toBe(0)
    expect(shell.routes).toEqual(build.routes)
    expect(shell.screen).toBe('result')
    expect(shell.phase).toBe(bot.won ? 'won' : 'lost')
    expect(shell.result).toMatchObject({ won: bot.won, bitesLeft: bot.bitesLeft })
    expect(shell.bites).toBe(bot.bitesLeft)
    expect(shell.kills).toBe(bot.kills)
    expect(shell.wave).toBe(bot.won ? level.waves.length : bot.lostInWave)
    expect(shell.dew).toBe(level.startDew + bot.dewEarned - bot.dewSpent)
    expect(shell.speed).toBe(3)
    // the sensible build wins (that is its balance gate), and the win is recorded
    expect(bot.won).toBe(true)
    expect(shell.save.best[level.id]).toBe(bot.bitesLeft)
    await expect(page.locator('.mb-result[data-outcome="won"] .mb-sheet')).toBeVisible()
    await expect(page.locator('.mb-result__num')).toHaveText(String(bot.bitesLeft))
    // "Next level" is offered on every level but the last
    const last = level.id === LEVELS.at(-1)!.id
    await expect(page.locator('.mb-result .mb-btn:has-text("Next level")')).toBeVisible({ visible: !last })
    await expect(page.locator('.mb-result .mb-btn:has-text("Replay")')).toBeVisible()
  })
}

interface Tally {
  dew: number
  bites: number
  kills: number
  jar: number
  wave: number
}

test('the frame loop at 3x fights two waves to the same end as stepping them by hand', async ({ page }) => {
  // Fake time: Playwright's clock drives the frames, so what is checked is ticks per second of game
  // time, however fast the machine runs the test.
  await page.clock.install()
  await boot(page)
  await page.clock.pauseAt(Date.now() + 1000)
  // The tutorial's build (a wall and one Lancegrass): wave 1 is stopped, wave 2 leaks. A bite freezes
  // the frame loop for a moment and frames vary in length; neither may change what happens.
  const setUp = (): void => {
    const game = window.__game
    game.startLevel('first-furrow', { seed: 5, tutorial: false })
    game.setSpeed(3)
    game.command({ type: 'place', plant: 'bramblet', x: 4, y: 4 })
    game.command({ type: 'place', plant: 'lancegrass', x: 3, y: 5 })
    game.advance(1)
  }
  const tally = (): Tally => {
    const s = window.__game.state()
    return { dew: s.dew, bites: s.bites, kills: s.kills, jar: s.jar, wave: s.wave }
  }

  // by hand: one tick at a time, paused so that only advance() moves time
  await page.evaluate(setUp)
  const byHand = await page.evaluate(() => {
    const game = window.__game
    game.setPaused(true)
    const waves: Tally[] = []
    let ticks = 0
    for (let wave = 0; wave < 2; wave++) {
      game.command({ type: 'call' })
      ticks += game.advance(1)
      while (game.state().phase === 'wave') ticks += game.advance(1)
      const s = game.state()
      waves.push({ dew: s.dew, bites: s.bites, kills: s.kills, jar: s.jar, wave: s.wave })
    }
    return { waves, ticks }
  })
  expect(byHand.waves.map((w) => w.wave)).toEqual([1, 2])
  expect(byHand.waves[0]!.kills).toBeGreaterThan(0)
  expect(byHand.waves[1]!.bites).toBeLessThan(20)

  // the same again, left to requestAnimationFrame: 60 Hz frames, with now and then a long one (a jump
  // of the clock fires a single frame that stands for all of it)
  await page.evaluate(setUp)
  const byLoop: Tally[] = []
  let fakeMs = 0
  for (let wave = 0; wave < 2; wave++) {
    await page.evaluate(() => window.__game.command({ type: 'call' }))
    for (let step = 0; (await page.evaluate(tally)).wave < wave + 1; step++) {
      expect(fakeMs, 'fake time for two waves').toBeLessThan(120_000)
      if (step % 3 === 2) {
        await page.clock.fastForward(70)
        fakeMs += 70
      } else {
        await page.clock.runFor(100)
        fakeMs += 100
      }
    }
    byLoop.push(await page.evaluate(tally))
  }
  expect(byLoop).toEqual(byHand.waves)
  // and it ran at three times game speed: the fight is byHand.ticks at 180 a second, plus the bites'
  // short freezes and the 100 ms steps this loop looks in
  const ideal = (byHand.ticks / 60 / 3) * 1000
  expect(fakeMs).toBeGreaterThanOrEqual(ideal - 100)
  expect(fakeMs).toBeLessThan(ideal * 1.15 + 1000)
})
