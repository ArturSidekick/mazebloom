import { describe, expect, it } from 'vitest'
import { INSECT_ACCENT, PALETTE } from './palette.ts'

type Name = keyof typeof PALETTE

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

/** Relative luminance of an sRGB colour, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Contrast of two colours as WCAG counts it, 1 (the same) to 21 (black on white). */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** A strong red: the red channel leads and the other two are under half of it. */
function isRed(hex: string): boolean {
  const [r, g, b] = channels(hex)
  return r > 150 && g < r / 2 && b < r / 2
}

/** What the HUD and the field put a mark on. */
const GROUNDS: Name[] = ['straw', 'strawLight', 'cream', 'creamDark']

describe('the palette', () => {
  it('writes every colour as six capital hex digits', () => {
    for (const [name, hex] of [...Object.entries(PALETTE), ...Object.entries(INSECT_ACCENT)]) {
      expect(hex, name).toMatch(/^#[0-9A-F]{6}$/)
    }
  })

  it('keeps red for the apple and danger: no other shade is a red', () => {
    const reds = (Object.keys(PALETTE) as Name[]).filter((name) => isRed(PALETTE[name]))
    expect(reds.sort()).toEqual(['apple', 'appleDark', 'appleLight', 'danger'])
  })

  it('makes paving a warm grey in three steps, lighter than rock: ground to walk on, not a wall', () => {
    expect(luminance(PALETTE.pavingLight)).toBeGreaterThan(luminance(PALETTE.paving))
    expect(luminance(PALETTE.paving)).toBeGreaterThan(luminance(PALETTE.pavingDark))
    expect(luminance(PALETTE.paving)).toBeGreaterThan(luminance(PALETTE.rock))
    expect(luminance(PALETTE.pavingLight)).toBeGreaterThan(luminance(PALETTE.rockLight))
    // Warm: more red than blue, where rock leans the other way.
    for (const name of ['paving', 'pavingLight', 'pavingDark'] as const) {
      const [r, , b] = channels(PALETTE[name])
      expect(r, name).toBeGreaterThan(b)
    }
    // And it is not the straw beside it: a flagstone is seen without its outline.
    expect(contrast(PALETTE.pavingDark, PALETTE.straw)).toBeGreaterThan(1.5)
  })

  it('makes an empty star pale: lighter than the gold, and a shape of its own inside the ink', () => {
    expect(luminance(PALETTE.starEmpty)).toBeGreaterThan(luminance(PALETTE.star))
    expect(contrast(PALETTE.starEmpty, PALETTE.ink)).toBeGreaterThan(7)
    expect(contrast(PALETTE.star, PALETTE.ink)).toBeGreaterThan(7)
  })

  it('keeps the stencil of an empty star readable on straw and on paper, where it has no ink outline', () => {
    // The stencil is drawn in soft ink. 3 to 1 is the floor for a mark that carries meaning.
    for (const ground of GROUNDS) {
      expect(contrast(PALETTE.inkSoft, PALETTE[ground]), ground).toBeGreaterThanOrEqual(3)
    }
  })
})
