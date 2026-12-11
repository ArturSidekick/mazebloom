/**
 * The art library: every sprite in the game, drawn as vector shapes on a Canvas 2D context.
 * See types.ts for the contract (cell units, poses, save/restore, no clock).
 */
export type { ApplePose, InsectPose, PlantPose } from './types.ts'
export { TIMER_RADIUS, droopOf, drawPlant } from './plants.ts'
export { INSECT_HALF_SPAN, drawInsect } from './insects.ts'
export { APPLE_STAGES, appleBiteStage, drawApple } from './apple.ts'
export {
  BURR_HOOKS,
  burrHooksLeft,
  burrRadius,
  drawBurr,
  drawLandingMark,
  drawPod,
  drawShadow,
  landingPipRadius,
} from './missiles.ts'
export {
  MARK_FLOOR_PX,
  drawBird,
  drawBonusIcon,
  drawBurrow,
  drawCureTick,
  drawDashRail,
  drawDew,
  drawHasteDrops,
  drawLeafBit,
  drawMud,
  drawPaving,
  drawRock,
  drawSnipMark,
  drawStar,
  drawTierPips,
  drawWiltMark,
  hasteDrops,
  pipRadius,
  pipX,
  pipY,
  snipMarkFrame,
  tierPips,
  wiltLeafLength,
} from './props.ts'
export type { SnipMarkFrame } from './props.ts'
export {
  appleIcon,
  bonusIcon,
  dareIcon,
  dewIcon,
  featureIcon,
  iconCanvas,
  insectIcon,
  lockIcon,
  plantIcon,
  starIcon,
  traitIcon,
} from './icons.ts'
export type { IconDraw, TraitIconId } from './icons.ts'
