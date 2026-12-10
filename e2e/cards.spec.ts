import type { Locator, Page } from '@playwright/test'
import { arrivalKey, arrivalStops } from '../src/sim/index.ts'
import { FIRST, TEST_DEFS } from './fixtures.ts'
import { boot, cardButton, expect, practice, press, putSave, saved, state, test } from './helpers.ts'

/**
 * Arrival cards and the Field guide, as mechanics. MECHANIC spec: a practice level shows cards only
 * when started with `{ cards: true }`, and then every card it contains on every start, without ever
 * writing the save; the Field guide lists what the save has met, stood in with putSave. Nothing here
 * names a campaign level, and the guide's entries are told by their keys: the guide opened from the
 * menu is worded from the shipping definitions, which this spec does not read.
 */

/** A real press on a control: a tap on the phone, a click with the mouse. */
function hit(locator: Locator, touch: boolean): Promise<void> {
  return touch ? locator.tap() : locator.click()
}

/** What a thing is called in the fixture definitions, by its arrival key. */
function titleOf(key: string): string {
  const [kind, id] = key.split(':') as [string, string]
  if (kind === 'plant') return TEST_DEFS.plants[id as keyof typeof TEST_DEFS.plants].name
  if (kind === 'insect') return TEST_DEFS.insects[id as keyof typeof TEST_DEFS.insects].name
  if (kind === 'bonus') return TEST_DEFS.bonuses[id as keyof typeof TEST_DEFS.bonuses].name
  throw new Error(`no fixture name for ${key}`)
}

const cardNow = async (page: Page): Promise<string | null> => (await state(page)).card
const screenNow = async (page: Page): Promise<string> => (await state(page)).screen

test('Arrival cards, the mechanic: a practice level started with cards shows two full cards and "Also new here" for the rest, every time, and writes nothing', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  // what the fixture First Furrow owes before its first calm: more than two, so the list is needed
  const owed = arrivalStops(FIRST, TEST_DEFS)
    .filter((entry) => entry.stop === 0)
    .map((entry) => arrivalKey(entry.arrival))
  expect(owed.length).toBeGreaterThan(2)
  const full = owed.slice(0, 2)
  const rest = owed.slice(2)

  // the second start shows the same cards again: practice never marks one seen
  for (const round of ['first start', 'second start']) {
    await practice(page, FIRST, { cards: true })
    await expect.poll(() => screenNow(page), round).toBe('arrival')
    for (const key of full) {
      await expect.poll(() => cardNow(page), round).toBe(key)
      await expect(page.getByRole('dialog', { name: new RegExp(titleOf(key)) }), round).toBeVisible()
      await expect(cardButton(page), round).toHaveText('Next')
      await hit(cardButton(page), hasTouch)
    }

    // the rest, as one list
    await expect.poll(() => cardNow(page), round).not.toBe(full[full.length - 1])
    expect(await screenNow(page), round).toBe('arrival')
    const list = page.getByRole('dialog', { name: /Also new here/ })
    await expect(list, round).toBeVisible()
    for (const key of rest) {
      await expect(list.getByRole('button', { name: new RegExp(titleOf(key)) }), round).toBeVisible()
    }
    const listKey = await cardNow(page)

    // an entry opens as a full card, and Back returns to the list
    const opened = rest[0]!
    await hit(list.getByRole('button', { name: new RegExp(titleOf(opened)) }), hasTouch)
    await expect.poll(() => cardNow(page), round).toBe(opened)
    await expect(page.getByRole('dialog', { name: new RegExp(titleOf(opened)) }), round).toBeVisible()
    await expect(cardButton(page), round).toHaveText('Back')
    await hit(cardButton(page), hasTouch)
    await expect.poll(() => cardNow(page), round).toBe(listKey)
    await expect(list, round).toBeVisible()

    // the last card closed: the field, and the save as it was
    await expect(cardButton(page), round).toHaveText('Got it')
    await hit(cardButton(page), hasTouch)
    await expect.poll(() => screenNow(page), round).toBe('playing')
    expect((await saved(page)).seen, round).toEqual([])
  }
})

/** The four things the save has met: one of each group, and no campaign level among them. */
const MET = ['plant:lancegrass', 'insect:shield', 'bonus:fire', 'feature:rush']
const GROUP: Record<string, string> = { plant: 'Plants', insect: 'Bugs', bonus: 'Bonuses', feature: 'Rules' }
const GROUPS = Object.values(GROUP)

/** The guide's entries as [key, the title of the group it stands in], in key order. */
async function guideEntries(page: Page): Promise<[string, string | null][]> {
  const guide = page.getByRole('dialog', { name: 'Field guide' })
  await expect(guide).toBeVisible()
  const entries = await guide.locator('[data-key]').evaluateAll((nodes, titles) => {
    const shown = (node: Element): boolean => {
      const r = node.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    return nodes.filter(shown).map((node): [string, string | null] => {
      const key = (node as HTMLElement).dataset.key ?? ''
      // the nearest block that holds exactly one group heading is the entry's group
      for (let at = node.parentElement; at; at = at.parentElement) {
        const heads = [...at.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')]
          .map((h) => (h.textContent ?? '').trim())
          .filter((text) => titles.includes(text))
        if (heads.length === 1) return [key, heads[0]!]
        if (heads.length > 1) return [key, null]
      }
      return [key, null]
    })
  }, GROUPS)
  return entries.sort((a, b) => a[0].localeCompare(b[0]))
}

const expected: [string, string][] = MET.map((key): [string, string] => [
  key,
  GROUP[key.split(':')[0]!]!,
]).sort((a, b) => a[0].localeCompare(b[0]))

test('Field guide, the mechanic: it lists exactly what the save has met, in its groups, opens each as a card, and the pause sheet opens the same guide', async ({
  page,
  hasTouch,
}) => {
  await boot(page)
  await putSave(page, { seen: MET })
  expect((await saved(page)).seen.slice().sort()).toEqual(MET.slice().sort())

  // from the menu
  await hit(page.getByRole('button', { name: 'Field guide' }), hasTouch)
  await expect.poll(() => screenNow(page)).toBe('guide')
  expect(await guideEntries(page)).toEqual(expected)

  // a tap opens that card; closing it returns to the guide
  const guide = page.getByRole('dialog', { name: 'Field guide' })
  await hit(guide.locator('[data-key="insect:shield"]'), hasTouch)
  await expect.poll(() => screenNow(page)).toBe('arrival')
  expect(await cardNow(page)).toBe('insect:shield')
  await expect(cardButton(page)).toHaveText('Back')
  await hit(cardButton(page), hasTouch)
  await expect.poll(() => screenNow(page)).toBe('guide')
  expect(await guideEntries(page)).toEqual(expected)

  // from the pause sheet of a level
  await practice(page, FIRST)
  await press(page, '.mb-pause', hasTouch)
  const sheet = page.getByRole('dialog', { name: 'Paused' })
  await expect(sheet).toBeVisible()
  await hit(sheet.getByRole('button', { name: 'Field guide' }), hasTouch)
  await expect.poll(() => screenNow(page)).toBe('guide')
  expect(await guideEntries(page)).toEqual(expected)
  // the save is as it was put: neither the guide nor its cards mark anything
  expect((await saved(page)).seen.slice().sort()).toEqual(MET.slice().sort())
})
