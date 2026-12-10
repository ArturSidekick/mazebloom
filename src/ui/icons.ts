/**
 * Control glyphs (pause, sound, lock, ...) as small inline SVGs. They are drawn in code like the rest of
 * the art, take their colour from the text colour, and share one stroke weight so they sit with the ink
 * outlines around them.
 *
 * Pictures of the game's things (plants, bugs, stars, the padlock of a final purchase, what a Dare
 * counts) are not here: they come from the art library (render/art). These are the marks of the HUD's
 * own controls: `undo` is the arrow the sell button wears when its press takes a purchase back, and
 * `timer` stands before the seconds a status has left.
 */
const NS = 'http://www.w3.org/2000/svg'

export type GlyphId = 'pause' | 'play' | 'sound' | 'muted' | 'lock' | 'close' | 'cross' | 'undo' | 'timer'

interface Shape {
  /** Path data in a 24 x 24 box. */
  d: string
  /** Filled shapes; the default is a stroked line. */
  fill?: boolean
}

const GLYPHS: Record<GlyphId, Shape[]> = {
  pause: [{ d: 'M7 5h3v14H7zM14 5h3v14h-3z', fill: true }],
  play: [{ d: 'M8 5l11 7-11 7z', fill: true }],
  sound: [
    { d: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4z', fill: true },
    { d: 'M15.5 9a4.2 4.2 0 010 6M18 6.5a8 8 0 010 11' },
  ],
  muted: [{ d: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4z', fill: true }, { d: 'M15.5 9.5l5 5M20.5 9.5l-5 5' }],
  lock: [{ d: 'M6 11h12v9H6z', fill: true }, { d: 'M8.5 11V8a3.5 3.5 0 017 0v3' }],
  close: [{ d: 'M6.5 6.5l11 11M17.5 6.5l-11 11' }],
  cross: [{ d: 'M7 7l10 10M17 7L7 17' }],
  // an arrow that leaves to the left and comes back round: the way a purchase is taken back
  undo: [{ d: 'M9.5 5.5L4.5 10.5l5 5M5 10.5h8.5a5 5 0 010 10H10' }],
  // the ring that runs down round a rooting plant on the field, with a hand in it
  timer: [{ d: 'M12 4.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM12 8.2V12l2.8 1.9' }],
}

export function glyph(id: GlyphId, size = 22): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  svg.classList.add('mb-glyph')
  for (const shape of GLYPHS[id]) {
    const path = document.createElementNS(NS, 'path')
    path.setAttribute('d', shape.d)
    if (shape.fill) {
      path.setAttribute('fill', 'currentColor')
      path.setAttribute('stroke', 'currentColor')
      path.setAttribute('stroke-width', '1.6')
    } else {
      path.setAttribute('fill', 'none')
      path.setAttribute('stroke', 'currentColor')
      path.setAttribute('stroke-width', '2.6')
    }
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    svg.append(path)
  }
  return svg
}

/** A dashed trail through `points` (in a `cols` x `rows` box of unit cells), for the menu's little diorama. */
export function trailSvg(
  cols: number,
  rows: number,
  points: readonly (readonly [number, number])[],
): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('d', points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(''))
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '0.09')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  path.setAttribute('stroke-dasharray', '0.02 0.24')
  svg.append(path)
  return svg
}
