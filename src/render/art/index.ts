/**
 * The art library: every sprite in the game, drawn as vector shapes on a Canvas 2D context.
 * See types.ts for the contract (cell units, poses, save/restore, no clock).
 */
export type { ApplePose, InsectPose, PlantPose } from './types.ts'
export { drawPlant } from './plants.ts'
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
  drawBonusIcon,
  drawBurrow,
  drawDew,
  drawLeafBit,
  drawPaving,
  drawRock,
  drawStar,
  drawTierPips,
  pipRadius,
  pipX,
  pipY,
  tierPips,
} from './props.ts'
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
