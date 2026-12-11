/**
 * The one palette. Every colour drawn on the canvas comes from here, and the UI's CSS variables
 * (src/ui) mirror it. Add a shade here rather than typing a hex code anywhere else.
 *
 * The look: one kitchen-garden bed seen from above like a board game. Quiet, tactile, flat fills with a
 * dark ink outline and a single highlight. Rules that keep the screen readable:
 * - Ground is straw. Plants are leaf greens. Insects are ink with one accent colour each.
 * - RED MEANS DANGER ONLY: the apple, a bite, an illegal placement. Plants and fire never use it.
 * - Fire is cream and yellow. Helpful tools (bonuses, previews) are teal.
 * - Nothing is signalled by colour alone: illegal cells also get a cross, slowed bugs trail gum, and a
 *   star that is not earned or is broken differs from a gold one by its shape.
 */
export const PALETTE = {
  // ground
  straw: '#DCC08E',
  strawLight: '#E8D2A6',
  strawDark: '#C4A56F',
  // outlines, insects, text on light
  ink: '#221B26',
  inkSoft: '#4A3F4F',
  // plants
  leaf: '#2F6B3A',
  leafLight: '#4E9A52',
  leafDark: '#1F4A2A',
  sprout: '#B5D94C',
  // sap (gumweed)
  gum: '#E7A93B',
  gumLight: '#F6D27A',
  // burrs (hitchburr): a dry seed-head brown, on the plant, on a bug's back and dropped on the ground
  burr: '#A07C45',
  // a wilted plant: a dry straw-green, between the leaf and the ground, with no highlight
  wilt: '#A8A462',
  // helpful things: bonuses, previews, selection
  teal: '#1F8A83',
  tealLight: '#5CC2B8',
  // UI paper
  cream: '#F6EBD0',
  creamDark: '#E4D4AE',
  // the apple, and danger
  apple: '#D9382E',
  appleLight: '#F06A55',
  appleDark: '#A3241F',
  appleFlesh: '#F7E9B8',
  danger: '#D9382E',
  // terrain
  rock: '#8E8A93',
  rockLight: '#B4B0B8',
  rockDark: '#625E69',
  water: '#6FB7C9',
  waterLight: '#A6D9E2',
  waterDeep: '#4A93AB',
  // paving: flagstones, a warm grey lighter than rock, so it reads as ground an insect can walk on
  paving: '#B9AD9A',
  pavingLight: '#D0C6B5',
  pavingDark: '#8C8272',
  // mud (the Watering Can): wet earth, darker than straw and browner than rock, with a darker rim
  mud: '#7A5C3E',
  mudDark: '#57402B',
  wood: '#8A5A3C',
  woodLight: '#A9764F',
  woodDark: '#5E3B27',
  burrow: '#3A2B24',
  // fire and spray
  flame: '#FFD35A',
  flameHot: '#FFF3B8',
  ember: '#F29D38',
  spray: '#BFE8DF',
  // rewards
  dew: '#7FD3E6',
  dewLight: '#D6F3FA',
  // stars: an earned star is gold; one not earned is pale as paper inside its stencil
  star: '#F0B323',
  starEmpty: '#EADFC4',
  // the lawn around the bed: calm and dark, so the bed is the only bright thing on screen
  lawn: '#2F4D36',
  lawnLight: '#3B5E41',
  lawnDark: '#27412E',
} as const

/** One accent per insect species; the body is always ink. */
export const INSECT_ACCENT = {
  ant: '#A8452B',
  rove: '#3B5FA8',
  shield: '#7B4FA3',
  aphid: '#A8E0A0',
  leafcutter: '#D4A12A',
  nurse: '#E8DFC8',
  stink: '#8C9A3A',
  rhino: '#9A6634',
} as const

/** Outline width in cells (about 3 px at a 48 px cell). Clamp to at least 1.5 px on screen. */
export const OUTLINE = 0.06
