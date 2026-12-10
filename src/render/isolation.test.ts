/**
 * Keeps the presentation on the world's own definitions (CLAUDE.md, hard rule 7). The renderer and the
 * audio draw and hear a world by world.defs, or by numbers their caller took from there; a runtime module
 * of src/render or src/audio that imported src/data would draw a practice level, or a plant grown to
 * another tier, by the shipping numbers. The places with no world to read are few, and named below.
 *
 * Their tests run on the frozen fixtures (src/sim/fixtures.ts); the few about the shipping levels are
 * named too.
 *
 * The guard reads import statements, so it also closes the side doors: a renamed import, either kind of
 * quote, a dynamic import whose path is put together at run time, and a module of src/game or src/ui
 * (the shell wires the campaign, so going through it reaches src/data unseen).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computedImportsIn, importsIn, RULE_ALIASES, type Import } from '../sim/guardkit.ts'

const ROOTS = { render: new URL('.', import.meta.url), audio: new URL('../audio/', import.meta.url) }

/** Runtime modules that may reach the shipping definitions, and why each has no world to read. */
const ALLOWED: Record<string, string> = {
  'render/scenes.ts': 'the renderer review page (dev/scene.html) stages its scenes on the shipping levels',
  'render/art/gallery.ts': 'the art review page (dev/gallery.html) shows the shipping roster by name',
  'render/art/icons.ts': 'the menu has no world: its insect portrait defaults to the shipping body size',
  'audio/sounds-page.ts': 'the sound board (dev/sounds.html) plays a made-up battle with no world',
}

/** Tests about the shipping game itself, and why each is one; every other test runs on the fixtures. */
const CAMPAIGN_TESTS: Record<string, string> = {
  'render/renderer.test.ts': 'draws a calm field of every shipping level in both orientations',
  'render/background.test.ts': 'paints the bed of every shipping level',
}

/** Every .ts file under the roots, as 'render/art/icons.ts'. */
const FILES = Object.entries(ROOTS)
  .flatMap(([root, dir]) =>
    (readdirSync(dir, { recursive: true }) as string[])
      .filter((name) => name.endsWith('.ts'))
      .map((name) => `${root}/${name.split('\\').join('/')}`),
  )
  .sort()
const isTest = (name: string) => name.endsWith('.test.ts')
const RUNTIME = FILES.filter((name) => !isTest(name))
const TESTS = FILES.filter(isTest)

function source(name: string): string {
  const [root, ...rest] = name.split('/')
  return readFileSync(new URL(rest.join('/'), ROOTS[root as keyof typeof ROOTS]), 'utf8')
}

const importsOf = (name: string): Import[] => importsIn(source(name))

/**
 * What of some source text reaches the shipping definitions: src/data or src/bot, a world made with the
 * shipping default (createWorld, validateLevel), or a rule number by its constants.ts alias. DEFS is
 * not exported by the sim today; it is named so that exporting it one day cannot open a way round.
 */
function shippingIn(text: string): string[] {
  return importsIn(text).flatMap((i) => {
    if (/(^|\/)(data|bot)\//.test(i.from)) return [i.from]
    if (i.from.endsWith('/sim/index.ts') || i.from.endsWith('/sim/world.ts')) {
      return i.names
        .filter((n) => ['DEFS', 'createWorld', 'validateLevel'].includes(n) || n.startsWith('*'))
        .map((n) => `${i.from} ${n}`)
    }
    if (i.from.endsWith('/sim/constants.ts')) {
      return i.names.filter((n) => RULE_ALIASES.includes(n) || n.startsWith('*')).map((n) => `${i.from} ${n}`)
    }
    return []
  })
}

const shipping = (name: string): string[] => shippingIn(source(name))

/** Where an import of `name` leads, as 'sim/types.ts'; anything that is no relative path as written. */
function target(name: string, from: string): string {
  if (!from.startsWith('.')) return from
  const parts = name.split('/').slice(0, -1)
  for (const step of from.split('/')) {
    if (step === '..') parts.pop()
    else if (step !== '.') parts.push(step)
  }
  return parts.join('/')
}

/** The sim's contracts (CLAUDE.md, hard rule 3); nothing else of the sim is for the presentation. */
const SIM_CONTRACTS = ['sim/index.ts', 'sim/types.ts', 'sim/constants.ts', 'sim/grid.ts', 'sim/rng.ts']

/** Whether a runtime module may import `to`: its own layer, the other one, or a contract of the sim. */
function withinReach(to: string): boolean {
  return to.startsWith('render/') || to.startsWith('audio/') || SIM_CONTRACTS.includes(to)
}

describe('the presentation reads its numbers from the world', () => {
  it('finds the files it guards', () => {
    for (const name of [
      'render/renderer.ts',
      'render/entities.ts',
      'render/art/insects.ts',
      'audio/events.ts',
    ])
      expect(RUNTIME).toContain(name)
    expect(TESTS).toContain('render/isolation.test.ts')
  })

  it('names in its lists only files that exist, each with a reason', () => {
    for (const [name, why] of Object.entries(ALLOWED)) {
      expect(RUNTIME, name).toContain(name)
      expect(why.length, name).toBeGreaterThan(10)
    }
    for (const [name, why] of Object.entries(CAMPAIGN_TESTS)) {
      expect(TESTS, name).toContain(name)
      expect(why.length, name).toBeGreaterThan(10)
    }
  })

  it.each(RUNTIME.filter((name) => !(name in ALLOWED)))('%s reaches no shipping definitions', (name) => {
    expect(shipping(name)).toEqual([])
  })

  it.each(Object.keys(ALLOWED))('%s still needs its place on the list', (name) => {
    expect(shipping(name).length, `${name} no longer reaches src/data: take it off the list`).toBeGreaterThan(
      0,
    )
  })

  it('a runtime module imports only the presentation itself and the contracts of the sim', () => {
    // src/game and src/ui sit above: app.ts imports the campaign, so a module that reached the shell
    // would reach src/data with it. The allow-listed files add src/data, which the cases above judge.
    const strays = RUNTIME.flatMap((name) =>
      importsOf(name)
        .map((i) => target(name, i.from))
        .filter((to) => !withinReach(to) && !(name in ALLOWED && to.startsWith('data/')))
        .map((to) => `${name} <- ${to}`),
    )
    expect(strays).toEqual([])
  })

  it('no runtime module imports by a path worked out at run time', () => {
    const computed = RUNTIME.flatMap((name) => computedImportsIn(source(name)).map((c) => `${name}: ${c}`))
    expect(computed).toEqual([])
  })

  it('a runtime module that draws an insect icon passes the body size of its world', () => {
    // insectIcon() falls back on the shipping size for the menu, which has no world. Leaving the size
    // out anywhere else would bring the shipping numbers in through an allow-listed file.
    const bare = RUNTIME.filter((name) => !(name in ALLOWED)).flatMap((name) =>
      [...source(name).matchAll(/\binsectIcon\(([^()]*)\)/g)]
        .filter((m) => m[1]!.split(',').length < 3)
        .map((m) => `${name}: ${m[0]}`),
    )
    expect(bare).toEqual([])
  })

  it('no runtime module imports a test fixture or a test kit', () => {
    const uses = RUNTIME.flatMap((name) =>
      importsOf(name)
        .filter((i) => /(fixtures|testkit)\.ts$/.test(i.from))
        .map((i) => `${name} <- ${i.from}`),
    )
    expect(uses).toEqual([])
  })
})

describe('the presentation tests run on the fixtures', () => {
  it.each(TESTS.filter((name) => !(name in CAMPAIGN_TESTS)))('%s imports nothing from src/data', (name) => {
    expect(importsOf(name).filter((i) => /(^|\/)(data|bot)\//.test(i.from))).toEqual([])
  })
})

describe('the guard itself sees through the ways round it', () => {
  // Each line is an import a runtime module could have written; none of them is in the tree. The
  // dynamic ones are put together here, or this file would read them as its own.
  const DYNAMIC = 'await import'
  it.each([
    [`import { PLANTS } from '../data/plants.ts'`],
    [`import { PLANTS } from "../data/plants.ts"`],
    [`import type { PlantDef } from "../data/plants.ts"`],
    [`import data from '../data/plants.ts'`],
    [`import {\n  BONUSES,\n} from '../data/bonuses.ts'`],
    [`import '../data/plants.ts'`],
    [`import "../data/plants.ts"`],
    [DYNAMIC + '(`../data/plants.ts`)'],
    [DYNAMIC + '("../data/plants.ts")'],
    [DYNAMIC + '(`../data/${which}.ts`)'],
    [`import { createWorld as make } from '../sim/index.ts'`],
    [`import { step, validateLevel as sound } from '../sim/index.ts'`],
    [`import { DEFS as D } from '../sim/index.ts'`],
    [`import * as sim from '../sim/index.ts'`],
    [`import { JAR_FULL as FULL } from '../sim/constants.ts'`],
    [`import { TICK_RATE, type ROOTING_SECONDS as R } from "../sim/constants.ts"`],
    [`export { RUSH_BONUS as bonus } from '../sim/constants.ts'`],
  ])('%s reaches the shipping definitions', (line) => {
    expect(shippingIn(line)).not.toEqual([])
  })

  it.each([
    [`import { step, plantCoverage as cover } from '../sim/index.ts'`],
    [`import { TICK_RATE as RATE, secondsToTicks } from "../sim/constants.ts"`],
    [`import type { GameDefs as Defs } from '../sim/types.ts'`],
    [`import { PALETTE } from './palette.ts'`],
  ])('%s does not', (line) => {
    expect(shippingIn(line)).toEqual([])
  })

  it('a path put together at run time is seen as one', () => {
    expect(computedImportsIn(DYNAMIC + '(path)')).toHaveLength(1)
    expect(computedImportsIn(DYNAMIC + "('../data/' + which)")).toEqual([])
    expect(shippingIn(DYNAMIC + "('../data/' + which)")).not.toEqual([])
    expect(computedImportsIn(DYNAMIC + "('./sounds.ts')")).toEqual([])
  })

  it('follows a relative import to the file it names', () => {
    expect(target('render/art/icons.ts', '../../data/insects.ts')).toBe('data/insects.ts')
    expect(target('render/zones.ts', './art/index.ts')).toBe('render/art/index.ts')
    expect(target('audio/engine.ts', '../game/app.ts')).toBe('game/app.ts')
    expect(target('render/zones.ts', 'some-package')).toBe('some-package')
    expect(withinReach('game/app.ts')).toBe(false)
    expect(withinReach('ui/fixtures.ts')).toBe(false)
    expect(withinReach('sim/world.ts')).toBe(false)
    expect(withinReach('sim/fixtures.ts')).toBe(false)
    expect(withinReach('some-package')).toBe(false)
    expect(withinReach('sim/types.ts')).toBe(true)
    expect(withinReach('audio/scale.ts')).toBe(true)
  })
})
