/**
 * Keeps the rule tests independent of the shipping balance. The tests pin the frozen numbers in
 * fixtures.ts; if one reached into src/data (directly, through a rule alias in constants.ts, or through
 * the DEFS default of createWorld), the next retune would break it for no rule's sake.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importsIn, RULE_ALIASES, type Import } from './guardkit.ts'

const DIR = new URL('.', import.meta.url)
const DATA = '../data/'

const FILES = (readdirSync(DIR, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.split('\\').join('/'))
  .sort()
const isTestOnly = (name: string) =>
  name.endsWith('.test.ts') || name === 'testkit.ts' || name === 'fixtures.ts' || name === 'guardkit.ts'
const TEST_ONLY = FILES.filter(isTestOnly)
const SHIPPED = FILES.filter((name) => !isTestOnly(name))

/** Every import of a file (see guardkit.ts: renamed imports and either quote are read too). */
function importsOf(name: string): Import[] {
  return importsIn(readFileSync(new URL(name, DIR), 'utf8'))
}

/**
 * Tests of the public surface (index.ts), and why each is one. They may import the public createWorld,
 * whose default is the shipping DEFS, only renamed and only to hand it TEST_DEFS at every call.
 */
const PUBLIC_SURFACE: Record<string, string> = {
  'conformance.test.ts': 'checks the rules through index.ts alone, as a second implementer would',
  'robustness.test.ts': 'fuzzes the public API: createWorld, step, the checks, cloneWorld, hashWorld',
}

/** The world builders a file takes that default to the shipping DEFS, by the name they are exported as. */
function defaulting(name: string): string[] {
  return importsOf(name)
    .filter((i) => i.from === './index.ts' || i.from === './world.ts')
    .flatMap((i) => i.names)
    .filter((n) => n === 'createWorld' || n === 'validateLevel' || n.startsWith('*'))
}

describe('the rule tests do not depend on the shipping data', () => {
  it('finds the files it guards', () => {
    expect(TEST_ONLY).toContain('fixtures.ts')
    expect(TEST_ONLY).toContain('testkit.ts')
    expect(TEST_ONLY).toContain('isolation.test.ts')
    expect(SHIPPED).toContain('world.ts')
  })

  it.each(TEST_ONLY)('%s imports nothing from src/data', (name) => {
    const fromData = importsOf(name).filter((i) => i.from.startsWith(DATA) || i.from.includes('/data/'))
    expect(fromData).toEqual([])
  })

  it.each(TEST_ONLY)('%s takes no rule number from constants.ts (they are the shipping RULES)', (name) => {
    const names = importsOf(name)
      .filter((i) => i.from === './constants.ts')
      .flatMap((i) => i.names)
    expect(names.filter((n) => RULE_ALIASES.includes(n) || n.startsWith('*'))).toEqual([])
  })

  it.each(TEST_ONLY.filter((name) => name !== 'testkit.ts' && !(name in PUBLIC_SURFACE)))(
    '%s builds worlds on the test definitions (createWorld and validateLevel default to the shipping DEFS)',
    (name) => {
      expect(defaulting(name)).toEqual([])
    },
  )

  it.each(Object.keys(PUBLIC_SURFACE))(
    '%s takes the public createWorld under another name and hands it TEST_DEFS every time',
    (name) => {
      expect(TEST_ONLY).toContain(name)
      expect(PUBLIC_SURFACE[name]!.length).toBeGreaterThan(10)
      expect(defaulting(name)).toEqual(['createWorld'])
      const source = readFileSync(new URL(name, DIR), 'utf8')
      const calls = [...source.matchAll(/\bpublicCreateWorld\(([^()]*)\)/g)]
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) expect(call[1]).toMatch(/,\s*TEST_DEFS\s*$/)
      // the import and those calls are every mention: it is not passed around or called some other way
      expect(source.match(/\bpublicCreateWorld\b/g)).toHaveLength(calls.length + 1)
    },
  )
})

describe('the sim reaches into src/data in two places only', () => {
  it('world.ts for the DEFS default and constants.ts for the old rule names', () => {
    const uses = SHIPPED.flatMap((name) =>
      importsOf(name)
        .filter((i) => i.from.startsWith(DATA))
        .map((i) => `${name} <- ${i.from}`),
    )
    expect(uses).toEqual(['constants.ts <- ../data/rules.ts', 'world.ts <- ../data/defs.ts'])
  })

  it('no shipped sim file imports the test fixtures, the testkit or the guardkit', () => {
    const uses = SHIPPED.flatMap((name) =>
      importsOf(name)
        .filter((i) => ['./fixtures.ts', './testkit.ts', './guardkit.ts'].includes(i.from))
        .map((i) => `${name} <- ${i.from}`),
    )
    expect(uses).toEqual([])
  })

  it('no sim file reads a rule number by its old name: the sim plays by world.defs.rules', () => {
    const uses = SHIPPED.filter((name) => name !== 'constants.ts').flatMap((name) =>
      importsOf(name)
        .filter((i) => i.from === './constants.ts')
        .flatMap((i) => i.names)
        .filter((n) => RULE_ALIASES.includes(n) || n.startsWith('*'))
        .map((n) => `${name} <- ${n}`),
    )
    expect(uses).toEqual([])
  })
})
