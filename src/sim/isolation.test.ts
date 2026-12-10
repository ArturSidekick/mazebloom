/**
 * Keeps the rule tests independent of the shipping balance. The tests pin the frozen numbers in
 * fixtures.ts; if one reached into src/data (directly, through a rule alias in constants.ts, or through
 * the DEFS default of createWorld), the next retune would break it for no rule's sake.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const DIR = new URL('.', import.meta.url)
const DATA = '../data/'

const FILES = (readdirSync(DIR, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.split('\\').join('/'))
  .sort()
const isTestOnly = (name: string) =>
  name.endsWith('.test.ts') || name === 'testkit.ts' || name === 'fixtures.ts'
const TEST_ONLY = FILES.filter(isTestOnly)
const SHIPPED = FILES.filter((name) => !isTestOnly(name))

interface Import {
  names: string[]
  from: string
}

/** Every static import and re-export of a file, and every dynamic import (with no names). */
function importsOf(name: string): Import[] {
  const source = readFileSync(new URL(name, DIR), 'utf8')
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
  // Side-effect imports and dynamic imports name nothing, but still load the module.
  for (const m of source.matchAll(/^import\s+'([^']+)'/gm)) found.push({ names: [], from: m[1]! })
  for (const m of source.matchAll(/\bimport\(\s*'([^']+)'/g)) found.push({ names: [], from: m[1]! })
  return found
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

  it.each(TEST_ONLY.filter((name) => name !== 'testkit.ts'))(
    '%s builds worlds on the test definitions (createWorld and validateLevel default to the shipping DEFS)',
    (name) => {
      const bare = importsOf(name)
        .filter((i) => i.from === './index.ts' || i.from === './world.ts')
        .flatMap((i) => i.names)
        .filter((n) => n === 'createWorld' || n === 'validateLevel' || n.startsWith('*'))
      expect(bare).toEqual([])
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

  it('no shipped sim file imports the test fixtures or the testkit', () => {
    const uses = SHIPPED.flatMap((name) =>
      importsOf(name)
        .filter((i) => i.from === './fixtures.ts' || i.from === './testkit.ts')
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
