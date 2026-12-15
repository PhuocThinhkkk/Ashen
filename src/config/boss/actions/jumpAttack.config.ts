import type { BossMeleeActionConfig } from './types';

export const BOSS_JUMP_ATTACK_CONFIG = Object.freeze({
  /** Run-up start speed (m/s). */
  runStartSpeed: 2.2,
  /** Run-up peak speed before liftoff (m/s). */
  runEndSpeed: 5.0,
  /** Airborne forward leap velocity baseline (m/s). */
  leapSpeed: 20.0,
  /** Minimum dynamic leap distance (m). */
  minLeapDistance: 6.3,
  /** Maximum dynamic leap distance (m). Extended far run-jump reach */
  maxLeapDistance: 20.0,
  /** Combat arc reach radius in FrameCombat definition (m). */
  combatRange: 19.5,
  /** Landing offset in front of target so slam drops on player rather than overshooting (m). */
  landingOffsetFromTarget: 2.15,
  /** Airborne yaw micro-steering frame window (1-based @ 60fps). */
  airSteerStartFrame: 56,
  airSteerEndFrame: 85,
  airMaxSteerDeg: 50,
  airTurnRateDegPerSec: 120,
  /** Ground slam AoE settings. 1.2x of 2.6m = 3.12m */
  slamAoeRadius: 3.12,
  slamForwardOffset: 2.45,
  slamHitstopSec: 0.06,
  slamCameraShake: 0.55,
  /** Heal punish & AI trigger distance thresholds (meters). Extended far run-jump */
  punishHeal: true,
  punishMinRange: 6.3,
  punishMaxRange: 24.0,
  approachMinRange: 7.5,
  approachMaxRange: 24.0,
  approachTriggerChance: 0.45,
  midRangeMaxDist: 18.5,
  midRangeTriggerChance: 0.35,
  longRangeTriggerChance: 0.45,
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
