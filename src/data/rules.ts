import type { RulesDef } from '../sim/types.ts'
import type { CampaignRules } from '../sim/types.ts'

/**
 * The rule numbers every level shares (see RulesDef). Balance, like the plants and insects: change them
 * only with the balance gates passing.
 */
export const RULES: RulesDef = {
  sellRefund: 0.75,
  waveClearBase: 10,
  waveClearPerWave: 2,
  rushBonus: 5,
  rootingSeconds: 2,
  midWaveDetourCap: 0,
  jarFull: 100,
  jarPerWave: 40,
  bonusCooldownSeconds: 2,
  /** An insect limps under half its maximum hp (Duskbloom's finishing blow). */
  limpShare: 0.5,
  /** A burr hops at most this far, centre to centre, when its host dies. */
  burrHopRadius: 1.5,
}

/**
 * What validateCampaign (campaign.ts) holds every campaign level to: authoring policy, not sim rules,
 * so no world carries it. Only src/data and src/bot read it.
 */
export const CAMPAIGN: CampaignRules = {
  trayPlants: 6,
  trayBonuses: 3,
  entrances: 4,
  longSide: 14,
  shortSide: 10,
  areaLevels: 5,
  abstentionsPerArea: 1,
}
