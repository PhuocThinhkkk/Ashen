/**
 * ============================================================================
 * CENTRALIZED BOSS ATTACK & PHASE 2 TUNING CONFIGURATION
 * Compatibility barrel re-exporting frozen Flyweight configs under
 * `src/config/boss/` and `src/config/boss/actions/`.
 * ============================================================================
 */

import {
  BOSS_JUMP_ATTACK_CONFIG,
  BOSS_PHASE2_ROAR_CONFIG,
  BOSS_ROAR_VFX_CONFIG,
  BOSS_SLIDE_ATTACK_CONFIG,
} from './boss/actions';
import {
  BOSS_BLADE_TRAIL_CONFIG,
  BOSS_PHASE1_PACING_CONFIG,
  BOSS_PHASE2_PACING_CONFIG,
  BOSS_PHASE2_SWORD_VFX_CONFIG,
} from './boss/bossPacing.config';

export {
  BOSS_SLIDE_ATTACK_CONFIG,
  BOSS_JUMP_ATTACK_CONFIG,
  BOSS_PHASE1_PACING_CONFIG,
  BOSS_PHASE2_PACING_CONFIG,
  BOSS_PHASE2_ROAR_CONFIG,
  BOSS_PHASE2_SWORD_VFX_CONFIG,
  BOSS_ROAR_VFX_CONFIG,
  BOSS_BLADE_TRAIL_CONFIG,
};

export const BOSS_ATTACK_CONFIG = Object.freeze({
  slide: BOSS_SLIDE_ATTACK_CONFIG,
  jump: BOSS_JUMP_ATTACK_CONFIG,
  phase1: BOSS_PHASE1_PACING_CONFIG,
  phase2: BOSS_PHASE2_PACING_CONFIG,
  phase2Roar: BOSS_PHASE2_ROAR_CONFIG,
  phase2SwordVfx: BOSS_PHASE2_SWORD_VFX_CONFIG,
  roarVfx: BOSS_ROAR_VFX_CONFIG,
  bladeTrails: BOSS_BLADE_TRAIL_CONFIG,
});
