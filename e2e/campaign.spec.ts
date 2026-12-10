import type { Locator, Page } from '@playwright/test'
import { DEFS } from '../src/data/defs.ts'
import { AREAS, LEVELS, TAUGHT } from '../src/data/levels.ts'
import { FULL_CARDS_PER_STOP, STARS_KEY } from '../src/game/cards.ts'
import type { GameState } from '../src/game/hook.ts'
import {
  defaultSave,
  isLevelOpen,
  migrateV1,
  owedArrivals,
  SAVE_KEY,
  SAVE_KEY_V1,
  type SaveData,
} from '../src/game/save.ts'
import {
  activeStep,
  createTutorial,
  FIRST_FURROW_TUTORIAL as STEPS,
  NO_UI,
  updateTutorial,
} from '../src/game/tutorial.ts'
import { TICK_DT } from '../src/sim/constants.ts'
import { arrivalKey, createWorld, step } from '../src/sim/index.ts'
import type { Command, LevelDef } from '../src/sim/types.ts'
import {
  boot,
  cardButton,
  closeCards,
  expect,
  press,
  pressCell,
  putSave,
  start,
  state,
  test,
} from './helpers.ts'

/**
 * CAMPAIGN spec: the shipping game itself, from the menu, as a new player meets it: losing the first
 * level, its tutorial, the arrival cards and the Field guide a save fills, and saved progress (save v2,
 * the migration of a v1 save, reset). Every expectation is derived from src/data (only First Furrow's
 * cells are literal: its terrain is frozen); a win is stood in with putSave or a v1 save. A win that
 * has to be played needs a build that wins, so everything that follows one is in soak.spec.ts. The
 * mechanics are in the specs on fixtures (flow, cards, stars, settings).
 */

const FRESH: SaveData = defaultSave()
const FIRST_LEVEL = LEVELS[0]!
const FIRST_ID = FIRST_LEVEL.id
const SECOND_ID = LEVELS[1]!.id
const THIRD_ID = LEVELS[2]!.id
/** A best result to put in a save: any number of bites the first level allows. */
const BEST = Math.max(1, FIRST_LEVEL.appleBites - 3)
/** What the first level's tutorial teaches: a skip or a finish marks it seen. */
const FIRST_TAUGHT = TAUGHT[FIRST_ID] ?? []
/** A fresh save once the first level's tutorial was skipped. */
const SKIPPED: SaveData = { ...FRESH, tutorial: { [FIRST_ID]: true }, seen: [...FIRST_TAUGHT] }
const NO_STARS = { win: false, crisp: false, dare: false }

const save = (page: Page): Promise<SaveData> => page.evaluate(() => window.__game.save())

/** A real press on a control: a tap on the phone, a click with the mouse. */
function hit(locator: Locator, touch: boolean): Promise<void> {
  return touch ? locator.tap() : locator.click()
}

/** Lets two frames run: a card a stop owes, or a mark the HUD draws, is up by then. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

/** What a thing is called in the shipping definitions, by its arrival key; null for a rule (a feature). */
function titleOf(key: string): string | null {
  const [kind, id] = key.split(':') as [string, string]
  if (kind === 'plant') return DEFS.plants[id as keyof typeof DEFS.plants].name
  if (kind === 'insect') return DEFS.insects[id as keyof typeof DEFS.insects].name
  if (kind === 'bonus') return DEFS.bonuses[id as keyof typeof DEFS.bonuses].name
  return null
}

/** The keys of the entries the Field guide shows, sorted. */
async function guideKeys(page: Page): Promise<string[]> {
  const guide = page.getByRole('dialog', { name: 'Field guide' })
  await expect(guide).toBeVisible()
  const keys = await guide.locator('[data-key]').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const r = node.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      .map((node) => (node as HTMLElement).dataset.key ?? ''),
  )
  return keys.sort()
}

/** The stars a level's card on the level select shows as held, in the order Win, Crisp, Dare. */
function levelStars(page: Page, id: string): Promise<boolean[]> {
  return page
    .locator(`[data-level="${id}"] .mb-lgoal .mb-star`)
    .evaluateAll((stars) => stars.map((star) => (star as HTMLElement).dataset.look === 'filled'))
}

/** Bites every insect of a level takes when nothing stops it: a bare bed loses when they reach appleBites. */
function bareBites(level: LevelDef): number {
  let bites = 0
  for (const w of level.waves) for (const g of w.groups) bites += g.count * DEFS.insects[g.insect].bites
  return bites
}

/** Starts a shipping level through the hook (no tutorial, no cards) and fights every wave with no plants. */
function playOut(page: Page, id: string): Promise<GameState> {
  return page.evaluate((level) => {
    const game = window.__game
    game.startLevel(level, { seed: 1, tutorial: false, cards: false })
    for (let wave = 0; wave < game.state().waveCount && game.state().result === null; wave++) {
      game.command({ type: 'call' })
      game.advance(1)
      while (game.state().phase === 'wave') game.advance(600)
    }
    return game.state()
  }, id)
}

/** Two levels of an area are open at once: a fresh save opens the first two and locks the third. */
async function expectFreshLocks(page: Page): Promise<void> {
  expect(isLevelOpen(FRESH, LEVELS, AREAS, SECOND_ID), 'the second level is open on a fresh save').toBe(true)
  expect(isLevelOpen(FRESH, LEVELS, AREAS, THIRD_ID), 'the third level is locked on a fresh save').toBe(false)
  await expect(page.locator(`[data-level="${SECOND_ID}"]`)).not.toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator(`[data-level="${THIRD_ID}"]`)).toHaveAttribute('aria-disabled', 'true')
}

test.describe('losing', () => {
  test('with no plants the apple is lost, nothing is recorded, and Replay starts over', async ({
    page,
    hasTouch,
  }) => {
    expect(bareBites(FIRST_LEVEL), 'a bare bed loses the first level').toBeGreaterThanOrEqual(
      FIRST_LEVEL.appleBites,
    )
    await boot(page)
    const end = await playOut(page, FIRST_ID)
    expect(end).toMatchObject({ phase: 'lost', screen: 'result', bites: 0 })
    expect(end.result).toEqual({
      won: false,
      bitesLeft: 0,
      newBest: false,
      nextLevelId: null,
      stars: NO_STARS,
    })
    const sheet = page.locator('.mb-result[data-outcome="lost"]')
    await expect(sheet.locator('.mb-sheet__title')).toHaveText('The apple is gone')
    await expect(sheet.locator('.mb-btn:has-text("Next level")')).toBeHidden()
    await expect(sheet.locator('.mb-ribbon')).toBeHidden()
    expect(await save(page)).toEqual(FRESH)

    await press(page, '.mb-result .mb-btn:has-text("Replay")', hasTouch)
    await expect.poll(async () => (await state(page)).phase).toBe('calm')
    const s = await state(page)
    expect(s).toMatchObject({
      screen: 'playing',
      level: FIRST_ID,
      practice: false,
      seed: 1,
      wave: 0,
      bites: FIRST_LEVEL.appleBites,
      dew: FIRST_LEVEL.startDew,
      plants: [],
      result: null,
    })
    await expect(page.locator('.mb-result')).toBeHidden()
    // the replayed level takes input again
    await press(page, '[data-plant="bramblet"]', hasTouch)
    await pressCell(page, 4, 4, hasTouch)
    await expect.poll(async () => (await state(page)).plants.length).toBe(1)
    expect((await state(page)).dew).toBe(FIRST_LEVEL.startDew - DEFS.plants.bramblet.tiers[0]!.cost)

    // back on the menu the third level is still locked: a loss opens nothing
    await page.evaluate(() => window.__game.toMenu())
    await expect(page.locator('.mb-title')).toBeVisible()
    await expectFreshLocks(page)
    if (hasTouch) await page.locator(`[data-level="${THIRD_ID}"]`).tap({ force: true })
    else await page.locator(`[data-level="${THIRD_ID}"]`).click({ force: true })
    expect((await state(page)).screen).toBe('menu')
  })
})

/** What a walk sees each tick, and how it acts. */
interface WalkIo {
  look(): { caption: string | null; phase: string; wave: number }
  /** Queues `command` (if any) and runs one tick. */
  act(command: Command | null): void
}

/**
 * A player who does what each caption asks: the pointed plant on the pulsing cell, Grow on the wall,
 * the spray dropped, the closing remark waited out, and otherwise the wave called. Returns every change
 * of caption as "wave/phase: caption". Self-contained: it also runs in the page, from its source.
 */
function walkTutorial(io: WalkIo, captions: Record<string, string>, waves: number): string[] {
  const seen: string[] = []
  let last: string | null | undefined
  for (let i = 0; i < 60000; i++) {
    const s = io.look()
    if (s.phase === 'won' || s.phase === 'lost' || s.wave >= waves) break
    if (s.caption !== last) {
      seen.push(`${s.wave}/${s.phase}: ${s.caption}`)
      last = s.caption
    }
    let command: Command | null = null
    if (s.phase === 'calm') {
      if (s.caption === captions.block) command = { type: 'place', plant: 'bramblet', x: 4, y: 4 }
      else if (s.caption === captions.lance) command = { type: 'place', plant: 'lancegrass', x: 3, y: 5 }
      else if (s.caption === captions.grow) command = { type: 'grow', x: 4, y: 4, into: 'lancegrass' }
      else if (s.caption !== captions.cover) command = { type: 'call' }
    } else if (s.caption === captions.spray) {
      command = { type: 'bonus', bonus: 'spray', x: 2, y: 4 }
    }
    io.act(command)
  }
  return seen
}

/** The same walk on a bare world with the tutorial engine, ticked the way Session.advance ticks it. */
function walkHeadless(
  level: LevelDef,
  seed: number,
  idle: number,
  captions: Record<string, string>,
  waves: number,
): string[] {
  const world = createWorld(level, seed, DEFS)
  const tutorial = createTutorial(STEPS)
  updateTutorial(tutorial, STEPS, world, NO_UI, 0)
  // the calm ticks the game ran before the walk began
  for (let i = 0; i < idle; i++) step(world, [])
  world.events.length = 0
  return walkTutorial(
    {
      look: () => ({
        caption: activeStep(tutorial, STEPS)?.caption ?? null,
        phase: world.phase,
        wave: world.wave,
      }),
      act: (command) => {
        step(world, command ? [command] : [])
        world.events.length = 0
        updateTutorial(tutorial, STEPS, world, NO_UI, TICK_DT)
      },
    },
    captions,
    waves,
  )
}

test.describe('tutorial', () => {
  test('Skip hides it for good', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toBeVisible()
    await press(page, '.mb-skip', hasTouch)
    await expect(page.locator('.mb-caption')).toBeHidden()
    let s = await state(page)
    expect(s).toMatchObject({ caption: null, hints: [], plants: [], phase: 'calm' })
    expect(await save(page), 'the skip is saved, and what the tutorial teaches is seen').toEqual(SKIPPED)
    await expect(page.locator('.is-pointed')).toHaveCount(0)

    // not on a restart, and not after coming back another day
    await press(page, '.mb-pause', hasTouch)
    await press(page, '.mb-paused .mb-btn:has-text("Restart")', hasTouch)
    await expect.poll(async () => (await state(page)).paused).toBe(false)
    expect((await state(page)).caption).toBeNull()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect.poll(async () => (await state(page)).level).toBe(FIRST_ID)
    s = await state(page)
    expect(s.caption).toBeNull()
    await expect(page.locator('.mb-caption')).toBeHidden()
  })

  test('a lost first game keeps the tutorial for the replay', async ({ page, hasTouch }) => {
    expect(bareBites(FIRST_LEVEL), 'a bare bed loses the first level').toBeGreaterThanOrEqual(
      FIRST_LEVEL.appleBites,
    )
    await boot(page)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toBeVisible()
    const end = await page.evaluate(() => {
      const game = window.__game
      while (game.state().result === null) {
        game.command({ type: 'call' })
        game.advance(600)
      }
      return game.state()
    })
    expect(end).toMatchObject({ phase: 'lost', caption: null })
    await expect(page.locator('.mb-caption')).toBeHidden()
    await press(page, '.mb-result .mb-btn:has-text("Replay")', hasTouch)
    await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[0]!.caption)
  })

  test('on the shipping First Furrow every caption comes when the tutorial engine says it does', async ({
    page,
    hasTouch,
  }) => {
    // Whether a step comes up at all (a Grow the purse can pay for, a crowd worth a spray) depends on the
    // balance: the walk is computed headlessly on the shipping data and the game must show the same.
    const captions = Object.fromEntries(STEPS.map((s) => [s.id, s.caption]))
    await boot(page)
    // as a new player: from the menu, where the tutorial is on by itself
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await expect(page.locator('.mb-bubble__text')).toHaveText(STEPS[0]!.caption)
    const { seed } = await state(page)
    const { seen, idle } = await page.evaluate(
      ([source, names]) => {
        const game = window.__game
        game.setPaused(true)
        const walk = new Function(`return (${source})`)() as typeof walkTutorial
        let now = game.state()
        const ticks = now.tick
        const walked = walk(
          {
            look: () => ({ caption: now.caption, phase: now.phase ?? '', wave: now.wave }),
            act: (command) => {
              if (command) game.command(command)
              game.advance(1)
              now = game.state()
            },
          },
          names,
          3,
        )
        return { seen: walked, idle: ticks }
      },
      [walkTutorial.toString(), captions] as const,
    )
    const expected = walkHeadless(FIRST_LEVEL, seed!, idle, captions, 3)
    expect(seen, `the captions seen, seed ${seed}`).toEqual(expected)
    // the opening is the same whatever the balance: the three steps of the first calm, in order
    expect(expected.slice(0, 3)).toEqual(STEPS.slice(0, 3).map((s) => `0/calm: ${s.caption}`))
  })
})

test.describe('arrival cards', () => {
  test('Arrival cards, remembered: the second level shows a fresh save the cards it owes; closed, they are seen, a second start shows none and its tray wears no "new" mark; the Field guide lists exactly what was seen', async ({
    page,
    hasTouch,
  }) => {
    const level = LEVELS[1]!
    const owed = owedArrivals(level, DEFS, FRESH.seen)
      .filter((entry) => entry.stop === 0)
      .map((entry) => arrivalKey(entry.arrival))
    expect(owed.length, `${level.name} owes a new player cards before its first wave`).toBeGreaterThan(0)
    const full = owed.slice(0, FULL_CARDS_PER_STOP)
    const rest = owed.slice(FULL_CARDS_PER_STOP)
    const tray = [
      ...level.plants.map((plant) => `[data-plant="${plant}"] .mb-new`),
      ...level.bonuses.map((bonus) => `[data-bonus="${bonus.id}"] .mb-new`),
    ]

    await boot(page)
    await start(page, level.id, { cards: true })
    await expect.poll(async () => (await state(page)).screen).toBe('arrival')
    for (const key of full) {
      await expect.poll(async () => (await state(page)).card).toBe(key)
      const title = titleOf(key)
      if (title) await expect(page.getByRole('dialog', { name: new RegExp(title) })).toBeVisible()
      await hit(cardButton(page), hasTouch)
    }
    if (rest.length > 0) {
      const list = page.getByRole('dialog', { name: /Also new here/ })
      await expect(list).toBeVisible()
      for (const key of rest) {
        const title = titleOf(key)
        if (title) await expect(list.getByRole('button', { name: new RegExp(title) })).toBeVisible()
      }
      await expect(cardButton(page)).toHaveText('Got it')
      await hit(cardButton(page), hasTouch)
    }
    await expect.poll(async () => (await state(page)).screen).toBe('playing')
    expect((await save(page)).seen.slice().sort()).toEqual(owed.slice().sort())
    // this attempt began before they were seen: its tray still says what was new
    for (const mark of tray) await expect(page.locator(mark), mark).toBeVisible()

    // a second start: nothing owed at the first stop any more, and nothing in the tray is new
    await start(page, level.id, { cards: true })
    await frames(page)
    expect(await state(page)).toMatchObject({ screen: 'playing', card: null, level: level.id })
    for (const mark of tray) await expect(page.locator(mark), mark).toBeHidden()

    // Field guide, filled by play: it lists exactly what the save has seen
    await page.evaluate(() => window.__game.toMenu())
    await expect(page.locator('.mb-title')).toBeVisible()
    await hit(page.getByRole('button', { name: 'Field guide' }), hasTouch)
    await expect.poll(async () => (await state(page)).screen).toBe('guide')
    expect(await guideKeys(page)).toEqual((await save(page)).seen.slice().sort())
  })
})

test.describe('saves', () => {
  const RUBBISH = [
    ['text that is not JSON', '{not json'],
    ['an empty string', ''],
    ['JSON of the wrong shape', '[1,2,3]'],
    ['null', 'null'],
  ] as const
  const CORRUPT: (readonly [key: string, name: string, stored: string])[] = [
    ...RUBBISH.map(([name, stored]) => [SAVE_KEY, name, stored] as const),
    [
      SAVE_KEY,
      'fields of the wrong type',
      '{"version":"x","levels":"lots","settings":7,"seen":"yes","tutorial":[]}',
    ],
    [
      SAVE_KEY,
      'levels, cards and tutorials that do not exist',
      JSON.stringify({
        version: 2,
        levels: { moon: { bestBites: 3, crisp: true }, [FIRST_ID]: { bestBites: 'many', dare: true } },
        settings: { soundVolume: 'loud', muted: 'yes', motion: 'wobbly', speed: 7 },
        seen: ['plant:moon', 7, null],
        tutorial: { moon: true, [FIRST_ID]: 'yes' },
      }),
    ],
    // the old key is read when the new one is empty, so its rubbish must not break boot either
    ...RUBBISH.map(([name, stored]) => [SAVE_KEY_V1, `${name} (v1)`, stored] as const),
    [
      SAVE_KEY_V1,
      'v1 fields of the wrong type',
      '{"version":"x","best":"lots","unlocked":7,"muted":"yes","tutorialDone":[]}',
    ],
    [
      SAVE_KEY_V1,
      'v1 levels that do not exist',
      JSON.stringify({ version: 1, best: { moon: 3, [FIRST_ID]: -4 }, unlocked: ['moon', null] }),
    ],
  ]
  for (const [key, name, stored] of CORRUPT) {
    test(`a corrupted save does not break boot: ${name}`, async ({ page, hasTouch }) => {
      await page.addInitScript(
        ([at, value]) => {
          // once: the reload further down must find what the game itself wrote
          if (sessionStorage.getItem('seeded')) return
          sessionStorage.setItem('seeded', '1')
          localStorage.setItem(at, value)
        },
        [key, stored] as const,
      )
      await boot(page)
      await expect(page.locator('.mb-title')).toBeVisible()
      expect(await save(page)).toEqual(FRESH)
      await expectFreshLocks(page)
      // and the game is playable and saves over the rubbish
      await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
      await expect.poll(async () => (await state(page)).level).toBe(FIRST_ID)
      await press(page, '.mb-skip', hasTouch)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
      expect(await save(page)).toEqual(SKIPPED)
    })
  }

  test('a good save is read: wins, open levels, mute, the tutorial', async ({ page }) => {
    const stored: SaveData = {
      ...SKIPPED,
      levels: { [FIRST_ID]: { crisp: false, dare: false, bestBites: BEST } },
      settings: { ...FRESH.settings, muted: true },
      // the stars card was seen, as by a player who won through the game
      seen: [...FIRST_TAUGHT, 'feature:stars'],
    }
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      SAVE_KEY,
      JSON.stringify(stored),
    ] as const)
    await boot(page)
    // a best run proves the Crisp star when it reaches the level's threshold
    const read = {
      ...stored,
      levels: { [FIRST_ID]: { crisp: BEST >= FIRST_LEVEL.crispBites, dare: false, bestBites: BEST } },
    }
    expect(await save(page)).toEqual(read)
    expect((await state(page)).screen).toBe('menu')
    await expect(page.locator(`[data-level="${FIRST_ID}"]`)).toContainText(
      `${BEST} / ${FIRST_LEVEL.appleBites}`,
    )
    for (const level of LEVELS) {
      const card = page.locator(`[data-level="${level.id}"]`)
      if (isLevelOpen(read, LEVELS, AREAS, level.id))
        await expect(card).not.toHaveAttribute('aria-disabled', 'true')
      else await expect(card).toHaveAttribute('aria-disabled', 'true')
    }
    expect(isLevelOpen(read, LEVELS, AREAS, THIRD_ID), 'a win of the first level opens the third').toBe(true)
    await expect(page.locator('.mb-menu .mb-sound')).toHaveAttribute('aria-pressed', 'true')
    expect((await state(page)).muted).toBe(true)
  })

  test('a v1 save is migrated: its win, mute and tutorial carry over, and the old key stays', async ({
    page,
  }) => {
    const v1 = JSON.stringify({
      version: 1,
      best: { [FIRST_ID]: BEST },
      unlocked: [],
      muted: true,
      tutorialDone: true,
    })
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [SAVE_KEY_V1, v1] as const)
    await boot(page)
    const migrated = await save(page)
    expect(migrated).toEqual(migrateV1(JSON.parse(v1), LEVELS, DEFS, TAUGHT))
    // a best of n bites proves a win with n left, and Crisp when n reaches it; the Dare is not granted
    expect(migrated.levels).toEqual({
      [FIRST_ID]: { bestBites: BEST, crisp: BEST >= FIRST_LEVEL.crispBites, dare: false },
    })
    expect(migrated.settings.muted).toBe(true)
    expect(migrated.tutorial).toEqual({ [FIRST_ID]: true })
    expect(migrated.seen).toEqual(expect.arrayContaining([...FIRST_TAUGHT]))
    expect(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY_V1)).toBe(v1)
    // the save holds a win and has not seen the `stars` card: it is up over the level select
    expect(await state(page)).toMatchObject({ screen: 'arrival', card: 'feature:stars', muted: true })
    await expect(page.locator(`[data-level="${FIRST_ID}"]`)).toContainText(
      `${BEST} / ${FIRST_LEVEL.appleBites}`,
    )
    await expect(page.locator(`[data-level="${THIRD_ID}"]`)).not.toHaveAttribute('aria-disabled', 'true')
  })

  test('Save migration: a v1 save with every level won opens with Win stars, the Crisp stars its bites prove, and the stars card over the level select, once', async ({
    page,
  }) => {
    // one level below its Crisp threshold, the others at it or above, so both answers are asked for
    const bites = (level: LevelDef, i: number): number =>
      i === 0 ? Math.max(1, level.crispBites - 1) : Math.min(level.appleBites, level.crispBites + i - 1)
    const v1 = JSON.stringify({
      version: 1,
      best: Object.fromEntries(LEVELS.map((level, i) => [level.id, bites(level, i)])),
      unlocked: LEVELS.map((level) => level.id),
      muted: false,
      tutorialDone: true,
    })
    await page.addInitScript(
      ([key, value]) => {
        // once: the reload further down must find what the game itself wrote
        if (sessionStorage.getItem('seeded')) return
        sessionStorage.setItem('seeded', '1')
        localStorage.setItem(key, value)
      },
      [SAVE_KEY_V1, v1] as const,
    )
    await boot(page)
    const migrated = await save(page)
    expect(migrated.levels).toEqual(
      Object.fromEntries(
        LEVELS.map((level, i) => [
          level.id,
          { bestBites: bites(level, i), crisp: bites(level, i) >= level.crispBites, dare: false },
        ]),
      ),
    )
    expect(await state(page)).toMatchObject({ screen: 'arrival', card: STARS_KEY })
    for (const [i, level] of LEVELS.entries()) {
      const card = page.locator(`[data-level="${level.id}"]`)
      await expect(card).not.toHaveAttribute('aria-disabled', 'true')
      await expect(card).toContainText(`${bites(level, i)} / ${level.appleBites}`)
      expect(await levelStars(page, level.id), level.id).toEqual([
        true,
        bites(level, i) >= level.crispBites,
        false,
      ])
    }

    // closed, the card is seen, and a reload opens on the level select itself
    await closeCards(page)
    expect(await state(page)).toMatchObject({ screen: 'menu', card: null })
    expect((await save(page)).seen).toContain(STARS_KEY)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    await frames(page)
    expect(await state(page)).toMatchObject({ screen: 'menu', card: null })
    expect((await save(page)).levels).toEqual(migrated.levels)
  })

  test('Reset progress, the progress: with a win stood in and a v1 save under the old key, two presses and a reload show no star and the first level unwon', async ({
    page,
    hasTouch,
  }) => {
    await boot(page)
    // a v1 save with a win of its own, so a reset that left the old key would bring it back by migration
    const v1 = JSON.stringify({ version: 1, best: { [SECOND_ID]: BEST }, unlocked: [], muted: true })
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SAVE_KEY_V1, v1] as const)
    await putSave(page, {
      levels: { [FIRST_ID]: { bestBites: FIRST_LEVEL.appleBites, crisp: true, dare: true } },
      seen: [STARS_KEY],
    })
    expect(await levelStars(page, FIRST_ID)).toEqual([true, true, true])
    expect(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY_V1)).toBe(v1)

    await hit(page.getByRole('button', { name: 'Settings' }), hasTouch)
    await expect.poll(async () => (await state(page)).screen).toBe('settings')
    const reset = page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('button', { name: /Reset progress|Press again to erase everything/ })
    await hit(reset, hasTouch)
    await expect(reset).toHaveText(/Press again to erase everything/)
    await hit(reset, hasTouch)
    await expect.poll(async () => (await state(page)).screen).toBe('menu')
    // both keys are gone: with the v1 key left, the next load would migrate its win back
    expect(
      await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [SAVE_KEY_V1, SAVE_KEY]),
    ).toEqual([null, null])

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect(await save(page)).toEqual(FRESH)
    expect(await state(page)).toMatchObject({ screen: 'menu', card: null })
    await expect(page.locator('.mb-lgoal .mb-star[data-look="filled"]')).toHaveCount(0)
    await expect(page.locator(`[data-level="${FIRST_ID}"]`)).toContainText('Not won yet')
    await expectFreshLocks(page)
  })

  test('storage that throws does not break the game', async ({ page, hasTouch }) => {
    await page.addInitScript(() => {
      const refuse = (): never => {
        throw new DOMException('denied', 'SecurityError')
      }
      Storage.prototype.getItem = refuse
      Storage.prototype.setItem = refuse
      Storage.prototype.removeItem = refuse
    })
    await boot(page)
    expect(await save(page)).toEqual(FRESH)
    await press(page, `[data-level="${FIRST_ID}"]`, hasTouch)
    await press(page, '.mb-skip', hasTouch)
    await press(page, '.mb-top .mb-sound', hasTouch)
    await expect.poll(async () => (await state(page)).muted).toBe(true)
    expect((await state(page)).caption).toBeNull()
  })

  test('mute is saved and survives a reload', async ({ page, hasTouch }) => {
    await boot(page)
    await press(page, '.mb-menu .mb-sound', hasTouch)
    await expect.poll(async () => (await save(page)).settings.muted).toBe(true)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
    expect((await state(page)).muted).toBe(true)
    await expect(page.locator('.mb-menu .mb-sound')).toHaveAttribute('aria-pressed', 'true')
    await press(page, '.mb-menu .mb-sound', hasTouch)
    await expect.poll(async () => (await save(page)).settings.muted).toBe(false)
  })
})
