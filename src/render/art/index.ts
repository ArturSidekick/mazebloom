/**
 * The art library: every sprite in the game, drawn as vector shapes on a Canvas 2D context.
 * See types.ts for the contract (cell units, poses, save/restore, no clock).
 */
export type { ApplePose, InsectPose, PlantPose } from './types.ts'
export { drawPlant } from './plants.ts'
export { INSECT_HALF_SPAN, drawInsect } from './insects.ts'
export { APPLE_STAGES, appleBiteStage, drawApple } from './apple.ts'
export { drawBonusIcon, drawBurrow, drawDew, drawRock } from './props.ts'
export { appleIcon, bonusIcon, dewIcon, iconCanvas, insectIcon, plantIcon } from './icons.ts'
export type { IconDraw } from './icons.ts'
