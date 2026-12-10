/**
 * Shared by the isolation guards (src/sim, src/game, src/render): how they read a file's imports and
 * which names of constants.ts are shipping rule numbers. Tests only; no shipped module imports this.
 *
 * One parser for all three, so that a side door closed in one guard (a renamed import, the other kind of
 * quote) is closed in every guard.
 */

export interface Import {
  /** The names as the other module exports them (`createWorld as make` is createWorld), or `* as x`. */
  names: string[]
  from: string
}

/** The rule numbers constants.ts re-exports from the shipping RULES under their old names. */
export const RULE_ALIASES: readonly string[] = [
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

/** Every static import and re-export in `text`, and every dynamic import (with no names). */
export function importsIn(text: string): Import[] {
  const found: Import[] = []
  const clause =
    /^(?:import|export)\s+(?:type\s+)?(\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+['"]([^'"]+)['"]/gm
  for (const m of text.matchAll(clause)) {
    const braces = /\{([^}]*)\}/.exec(m[1]!)
    const names = braces
      ? braces[1]!
          .split(',')
          .map(
            (n) =>
              n
                .trim()
                .replace(/^type\s+/, '')
                .split(/\s+as\s+/)[0]!,
          )
          .filter(Boolean)
      : [m[1]!.trim()]
    found.push({ names, from: m[2]! })
  }
  // Side-effect imports and dynamic imports name nothing, but still load the module.
  for (const m of text.matchAll(/^import\s+['"]([^'"]+)['"]/gm)) found.push({ names: [], from: m[1]! })
  for (const m of text.matchAll(/\bimport\(\s*['"`]([^'"`]+)['"`]/g)) found.push({ names: [], from: m[1]! })
  return found
}

/** Dynamic imports whose path is not written out, which no guard could follow. */
export function computedImportsIn(text: string): string[] {
  return [...text.matchAll(/\bimport\(\s*(?!['"`])[^)]*\)?/g)].map((m) => m[0])
}
