import {
  BOSS_MELEE_ACTION_CONFIGS,
  BOSS_SLIDE_ATTACK_CONFIG,
  type BossMeleeActionConfig,
} from './actions';
import { BOSS_PHASE2_PACING_CONFIG } from './bossPacing.config';

export type BossCloseOpenerContext = 'idle' | 'strafe';

export interface WeightedOpenerEntry {
  readonly cutoff: number;
  readonly attack: BossMeleeActionConfig;
}

const p2SlideIdleCutoff = 1.0 - BOSS_PHASE2_PACING_CONFIG.comboOpenerWeight;
const p2KickIdleCutoff = p2SlideIdleCutoff - BOSS_SLIDE_ATTACK_CONFIG.closeIdleWeight;

const p2SlideStrafeCutoff = 1.0 - BOSS_PHASE2_PACING_CONFIG.comboOpenerWeight;
const p2KickStrafeCutoff = p2SlideStrafeCutoff - BOSS_SLIDE_ATTACK_CONFIG.closeStrafeWeight;

/**
 * Frozen Flyweight weighted opener lookup tables replacing inline probability chains.
 */
export const BOSS_CLOSE_OPENER_WEIGHTS = Object.freeze({
  phase1Idle: Object.freeze<readonly WeightedOpenerEntry[]>([
    Object.freeze({ cutoff: 0.34, attack: BOSS_MELEE_ACTION_CONFIGS.light }),
    Object.freeze({ cutoff: 0.56, attack: BOSS_MELEE_ACTION_CONFIGS.kick }),
    Object.freeze({ cutoff: 1.0, attack: BOSS_MELEE_ACTION_CONFIGS.combo }),
  ]),
  phase2Idle: Object.freeze<readonly WeightedOpenerEntry[]>([
    Object.freeze({ cutoff: 0.45, attack: BOSS_MELEE_ACTION_CONFIGS.light }),
    Object.freeze({ cutoff: p2KickIdleCutoff, attack: BOSS_MELEE_ACTION_CONFIGS.kick }),
    Object.freeze({ cutoff: p2SlideIdleCutoff, attack: BOSS_MELEE_ACTION_CONFIGS.slide }),
    Object.freeze({ cutoff: 1.0, attack: BOSS_MELEE_ACTION_CONFIGS.combo }),
  ]),
  phase1Strafe: Object.freeze<readonly WeightedOpenerEntry[]>([
    Object.freeze({ cutoff: 0.36, attack: BOSS_MELEE_ACTION_CONFIGS.light }),
    Object.freeze({ cutoff: 0.62, attack: BOSS_MELEE_ACTION_CONFIGS.kick }),
    Object.freeze({ cutoff: 1.0, attack: BOSS_MELEE_ACTION_CONFIGS.combo }),
  ]),
  phase2Strafe: Object.freeze<readonly WeightedOpenerEntry[]>([
    Object.freeze({ cutoff: 0.45, attack: BOSS_MELEE_ACTION_CONFIGS.light }),
    Object.freeze({ cutoff: p2KickStrafeCutoff, attack: BOSS_MELEE_ACTION_CONFIGS.kick }),
    Object.freeze({ cutoff: p2SlideStrafeCutoff, attack: BOSS_MELEE_ACTION_CONFIGS.slide }),
    Object.freeze({ cutoff: 1.0, attack: BOSS_MELEE_ACTION_CONFIGS.combo }),
  ]),
});

/**
 * Zero-allocation weighted selection for Malakhor close-range combo openers.
 */
export function selectCloseRangeOpener(
  isPhase2: boolean,
  context: BossCloseOpenerContext,
  roll = Math.random(),
): BossMeleeActionConfig {
  const table =
    context === 'idle'
      ? isPhase2
        ? BOSS_CLOSE_OPENER_WEIGHTS.phase2Idle
        : BOSS_CLOSE_OPENER_WEIGHTS.phase1Idle
      : isPhase2
        ? BOSS_CLOSE_OPENER_WEIGHTS.phase2Strafe
        : BOSS_CLOSE_OPENER_WEIGHTS.phase1Strafe;

  for (let i = 0; i < table.length; i++) {
    if (roll < table[i].cutoff) {
      return table[i].attack;
    }
  }
  return table[table.length - 1].attack;
}
