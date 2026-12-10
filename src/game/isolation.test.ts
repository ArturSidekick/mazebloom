/**
 * Keeps the shell's tests independent of the shipping balance, so that a retune costs no test repair.
 *
 * MECHANIC tests (placement, the maze rule, roots hold, refunds, bonuses, rush, the jar, waves, pause,
 * selection, input, the tutorial engine) run on the frozen fixtures (testkit.ts, e2e/fixtures.ts) and
 * may pin their numbers. They must not reach the shipping numbers: not through src/data, not through the
 * balance bots of src/bot (built on src/data), not through a rule alias of constants.ts (the shipping
 * RULES), and not through a bare createWorld or DEFS (whose default is the shipping DEFS). In the browser
 * they start levels with practice(), never by a campaign id.
 *
 * CAMPAIGN tests are about the shipping game itself and derive every expectation from src/data. They are
 * listed below, each with the reason it is one; anything not listed is a mechanic test.
 *
 * The shell itself reads unit and rule numbers from world.defs; only app.ts, which wires the campaign,
 * may import src/data, and no shipped file may import a test fixture.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEVELS } from '../data/levels.ts'

const GAME = new URL('.', import.meta.url)
const E2E = new URL('../../e2e/', import.meta.url)

/** Unit tests in src/game about the shipping game, and why each is one. */
const CAMPAIGN_UNIT: Record<string, string> = {
  'campaign.test.ts': 'the shipping campaign: its menu, the tutorial premise, its builds through a session',
  'fit.test.ts': 'lays the shipping tutorial level out, and reads nothing of it but its size',
  'isolation.test.ts': 'this guard: it reads the campaign ids it keeps out of the mechanic specs',
}

/** Browser specs about the shipping game, and why each is one. */
const CAMPAIGN_E2E: Record<string, string> = {
  'campaign.spec.ts': 'the shipping campaign from the menu: losing level 1, its tutorial, saved progress',
  'game.spec.ts': 'the spine: the menu and the first level of the shipping game, as a new player meets it',
  'soak.spec.ts': "the bots' builds replayed on every shipping level, and all that follows a win",
  'layout.spec.ts': 'sweeps the shapes of the shipping levels at every screen size',
  'hud.spec.ts': "the HUD review page, whose menu is built from the campaign's levels",
}

const RULE_ALIASES = [
  'SELL_REFUND',
  'WAVE_CLEAR_BASE',
  'WAVE_CLEAR_PER_WAVE',
  'RUSH_BONUS',
  'ROOTING_SECONDS',
  'MID_WAVE_DETOUR_CAP',
  'JAR_FULL',
  'JAR_PER_WAVE',
  'BONUS_COOLDOWN_SECONDS',
]

interface Import {
  names: string[]
  from: string
}

function filesIn(dir: URL, suffix: string): string[] {
  return (readdirSync(dir) as string[]).filter((name) => name.endsWith(suffix)).sort()
}

/** Every static import and re-export of a file, and every dynamic import (with no names). */
function importsOf(dir: URL, name: string): Import[] {
  const source = readFileSync(new URL(name, dir), 'utf8')
  const found: Import[] = []
  const clause =
    /^(?:import|export)\s+(?:type\s+)?(\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+'([^']+)'/gm
  for (const m of source.matchAll(clause)) {
    const braces = /\{([^}]*)\}/.exec(m[1]!)
    const names = braces
      ? braces[1]!
          .split(',')
          .map((n) => n.trim().replace(/^type\s+/, ''))
          .filter(Boolean)
      : [m[1]!.trim()]
    found.push({ names, from: m[2]! })
  }
  for (const m of source.matchAll(/^import\s+'([^']+)'/gm)) found.push({ names: [], from: m[1]! })
  for (const m of source.matchAll(/\bimport\(\s*'([^']+)'/g)) found.push({ names: [], from: m[1]! })
  return found
}

/** Imports that reach the shipping numbers: src/data, src/bot, or a rule alias of constants.ts. */
function shippingImports(dir: URL, name: string): string[] {
  return importsOf(dir, name).flatMap((i) => {
    if (/(^|\/)(data|bot)\//.test(i.from)) return [i.from]
    if (i.from.endsWith('/sim/constants.ts')) {
      return i.names.filter((n) => RULE_ALIASES.includes(n) || n.startsWith('*')).map((n) => `${i.from} ${n}`)
    }
    return []
  })
}

const UNIT_TESTS = filesIn(GAME, '.test.ts')
const MECHANIC_UNIT = UNIT_TESTS.filter((name) => !(name in CAMPAIGN_UNIT))
const SHIPPED = filesIn(GAME, '.ts').filter((name) => !name.endsWith('.test.ts') && name !== 'testkit.ts')
const SPECS = filesIn(E2E, '.spec.ts')
const MECHANIC_SPECS = SPECS.filter((name) => !(name in CAMPAIGN_E2E))
const E2E_SUPPORT = filesIn(E2E, '.ts').filter((name) => !name.endsWith('.spec.ts'))
const CAMPAIGN_IDS = LEVELS.map((level) => level.id)

describe('the campaign lists', () => {
  it('name files that exist, each with a reason', () => {
    for (const [name, why] of Object.entries(CAMPAIGN_UNIT)) {
      expect(UNIT_TESTS, name).toContain(name)
      expect(why.length, name).toBeGreaterThan(10)
    }
    for (const [name, why] of Object.entries(CAMPAIGN_E2E)) {
      expect(SPECS, name).toContain(name)
      expect(why.length, name).toBeGreaterThan(10)
    }
  })

  it('leave mechanic files to guard', () => {
    expect(MECHANIC_UNIT).toContain('screen.test.ts')
    expect(MECHANIC_UNIT).toContain('session.test.ts')
    expect(MECHANIC_SPECS).toContain('flow.spec.ts')
    expect(MECHANIC_SPECS).toContain('input.spec.ts')
    expect(E2E_SUPPORT).toContain('helpers.ts')
    expect(E2E_SUPPORT).toContain('fixtures.ts')
  })
})

describe('mechanic unit tests do not reach the shipping numbers', () => {
  it.each([...MECHANIC_UNIT, 'testkit.ts'])(
    '%s imports nothing from src/data, src/bot or a rule alias',
    (name) => {
      expect(shippingImports(GAME, name)).toEqual([])
    },
  )

  it.each(MECHANIC_UNIT)('%s builds worlds on the fixtures (createWorld from testkit.ts)', (name) => {
    const bare = importsOf(GAME, name)
      .filter((i) => i.from.endsWith('/sim/index.ts') || i.from.endsWith('/sim/world.ts'))
      .flatMap((i) => i.names)
      .filter((n) => n === 'createWorld' || n === 'validateLevel' || n === 'DEFS' || n.startsWith('*'))
    expect(bare).toEqual([])
  })
})

describe('mechanic browser specs do not reach the shipping numbers', () => {
  it.each([...MECHANIC_SPECS, ...E2E_SUPPORT])(
    '%s imports nothing from src/data, src/bot or a rule alias',
    (name) => {
      expect(shippingImports(E2E, name)).toEqual([])
    },
  )

  it.each(MECHANIC_SPECS)('%s starts levels only as practice, never by a campaign id', (name) => {
    const source = readFileSync(new URL(name, E2E), 'utf8')
    // start() and bootLevel() take a campaign id; practice() and bootPractice() a fixture
    expect(source.match(/\b(?:start|bootLevel)\(page\b/g) ?? []).toEqual([])
    const ids = CAMPAIGN_IDS.filter((id) => new RegExp(`['"\`]${id}['"\`]`).test(source))
    expect(ids, 'campaign level ids written out').toEqual([])
  })
})

describe('the shell reads its numbers from the world', () => {
  it('no shipped file of src/game imports a test fixture', () => {
    const uses = SHIPPED.flatMap((name) =>
      importsOf(GAME, name)
        .filter((i) => i.from === './testkit.ts' || i.from.endsWith('/fixtures.ts'))
        .map((i) => `${name} <- ${i.from}`),
    )
    expect(uses).toEqual([])
  })

  it('no shipped file of src/game reads a rule number by its alias', () => {
    const uses = SHIPPED.flatMap((name) =>
      shippingImports(GAME, name)
        .filter((from) => from.includes('constants.ts'))
        .map((from) => `${name} <- ${from}`),
    )
    expect(uses).toEqual([])
  })

  it('only app.ts reaches into src/data, for the campaign list and the shipping DEFS', () => {
    const uses = SHIPPED.flatMap((name) =>
      importsOf(GAME, name)
        .filter((i) => /(^|\/)(data|bot)\//.test(i.from))
        .map((i) => `${name} <- ${i.from}`),
    )
    expect(uses).toEqual(['app.ts <- ../data/defs.ts', 'app.ts <- ../data/levels.ts'])
  })
})
