import type { BossMeleeActionConfig } from './types';

export const BOSS_SLIDE_ATTACK_CONFIG = Object.freeze({
  /** Slide clip playback speed multiplier relative to phase attackSpeed. Old: 1.0 -> New: 0.78 (weightier, readable cleave) */
  playbackSpeedScale: 0.78,
  /** Total forward lunge distance in meters along the ground slide. */
  distance: 4.8,
  /** 1-based animation frame where ground slide displacement begins. Old: 4 -> New: 4 */
  displacementStartFrame: 4,
  /** 1-based animation frame where ground slide displacement completes. Old: 44 -> New: 50 (extended slide window) */
  displacementEndFrame: 50,
  /** Mid-run approach combo trigger distance window (meters). */
  approachMinDist: 3.8,
  approachMaxDist: 6.2,
  /** Selection weights during Phase 2 close combat and approach finish. */
  closeIdleWeight: 0.15,
  closeStrafeWeight: 0.15,
  approachFinishWeight: 0.55,
});

export const SLIDE_ATTACK_COMBAT_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'slide',
  name: 'Ashen Slide Cleave',
  startup: 0.42,
  active: 0.25,
  recovery: 0.41,
  damage: 38,
  poiseDamage: 40,
  staminaCost: 0,
  range: 5.5,
  arcAngle: Math.PI * 0.70,
  forwardImpulse: BOSS_SLIDE_ATTACK_CONFIG.distance,
  isHeavy: false,
  animationClip: 'attack_slide',
});
