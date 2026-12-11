import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PALETTE } from '../render/palette.ts'

const here = fileURLToPath(new URL('.', import.meta.url))
const read = (name: string): string => readFileSync(`${here}${name}`, 'utf8')

/** strawLight -> --straw-light */
const cssName = (key: string): string => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`

function tokens(): Map<string, string> {
  const found = new Map<string, string>()
  for (const m of read('tokens.css').matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    found.set(m[1]!, m[2]!.toLowerCase())
  }
  return found
}

describe('CSS colour tokens', () => {
  it('mirror render/palette.ts name for name and value for value', () => {
    const expected = new Map(Object.entries(PALETTE).map(([key, hex]) => [cssName(key), hex.toLowerCase()]))
    expect(Object.fromEntries(tokens())).toEqual(Object.fromEntries(expected))
  })

  it('are the only colours written in src/ui stylesheets', () => {
    const sheets = readdirSync(here).filter((name) => name.endsWith('.css') && name !== 'tokens.css')
    expect(sheets).toContain('hud.css')
    expect(sheets).toContain('base.css')
    for (const name of sheets) {
      const css = read(name).replace(/\/\*[\s\S]*?\*\//g, '')
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], `${name}: hex colours`).toEqual([])
      expect(
        css.match(/\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/g) ?? [],
        `${name}: colour functions`,
      ).toEqual([])
      expect(
        css.match(/:\s*(?:white|black|red|green|blue|gray|grey)\b/g) ?? [],
        `${name}: named colours`,
      ).toEqual([])
    }
  })

  it('are all defined before they are used', () => {
    const defined = tokens()
    const local = new Set([
      '--bd',
      '--lift',
      '--focus',
      '--dim',
      '--cd',
      '--fill',
      '--tail',
      '--arrow',
      '--c',
      '--col',
      '--row',
      // the size of a crowded tray card's icon, which its column and its box share
      '--card-icon',
      // the line heights of the top bar's left block, which are tighter while the goals stand under them
      '--name-line',
      '--wave-line',
      // set by the HUD from TypeScript: the tray's plant columns, the tutorial caption's band
      '--plant-cols',
      '--band',
      // set by the HUD: where the Call slab's line of chips starts, for the boss bars that take it
      '--line-top',
      // set by the HUD: where the rush strip lies on the Call button's top edge (format.ts, stripFit)
      '--strip-top',
    ])
    for (const name of ['hud.css', 'base.css']) {
      for (const m of read(name).matchAll(/var\((--[a-z-]+)/g)) {
        expect(defined.has(m[1]!) || local.has(m[1]!), `${name}: ${m[1]}`).toBe(true)
      }
    }
  })
})
