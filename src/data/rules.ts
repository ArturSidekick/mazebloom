import type { RulesDef } from '../sim/types.ts'

/**
 * The rule numbers every level shares (see RulesDef). Balance, like the plants and insects: change them
 * only with the balance gates passing.
 */
export const RULES: RulesDef = {
  sellRefund: 0.75,
  waveClearBase: 10,
  waveClearPerWave: 2,
  rushBonus: 15,
  rootingSeconds: 2,
  midWaveDetourCap: 0,
  jarFull: 100,
  jarPerWave: 40,
  bonusCooldownSeconds: 2,
}
