import type { BossMeleeActionConfig } from './types';

export const BOSS_JUMP_ATTACK_CONFIG = Object.freeze({
  /** Run-up start speed (m/s). */
  runStartSpeed: 2.2,
  /** Run-up peak speed before liftoff (m/s). */
  runEndSpeed: 5.0,
  /** Airborne forward leap velocity baseline (m/s). */
  leapSpeed: 9.32,
  /** Minimum dynamic leap distance (m). Old: 2.8 -> New: 4.2 (1.5x reach) */
  minLeapDistance: 4.2,
  /** Maximum dynamic leap distance (m). Old: 6.2 -> New: 9.3 (1.5x reach) */
  maxLeapDistance: 9.3,
  /** Combat arc reach radius in FrameCombat definition (m). Old: 6.0 -> New: 9.0 (1.5x reach) */
  combatRange: 9.0,
  /** Landing offset in front of target so slam drops on player rather than overshooting (m). */
  landingOffsetFromTarget: 1.9,
  /** Airborne yaw micro-steering frame window (1-based @ 60fps). */
  airSteerStartFrame: 56,
  airSteerEndFrame: 85,
  airMaxSteerDeg: 50,
  airTurnRateDegPerSec: 120,
  /** Ground slam AoE settings. */
  slamAoeRadius: 2.6,
  slamForwardOffset: 2.05,
  slamHitstopSec: 0.06,
  slamCameraShake: 0.55,
  /** Heal punish & AI trigger distance thresholds (meters). Old max: 8.2 / 6.8 -> New: 12.3 / 10.2 (1.5x range) */
  punishHeal: true,
  punishMinRange: 4.2, // Old: 2.8 (1.5x)
  punishMaxRange: 12.3, // Old: 8.2 (1.5x)
  approachMinRange: 5.5,
  approachMaxRange: 12.3, // Old: 8.2 (1.5x)
  approachTriggerChance: 0.35,
  midRangeMaxDist: 10.2, // Old: 6.8 (1.5x)
  midRangeTriggerChance: 0.30,
  longRangeTriggerChance: 0.28,
});

export const JUMP_ATTACK_COMBAT_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'jump',
  name: 'Leaping Wrath',
  startup: 1.70,
  active: 0.12,
  recovery: 1.38,
  damage: 52,
  poiseDamage: 65,
  staminaCost: 0,
  range: BOSS_JUMP_ATTACK_CONFIG.combatRange,
  arcAngle: Math.PI * 0.65,
  forwardImpulse: BOSS_JUMP_ATTACK_CONFIG.maxLeapDistance,
  isHeavy: true,
  animationClip: 'attack_jump',
});
