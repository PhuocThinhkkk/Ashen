/**
 * ============================================================================
 * CENTRALIZED BOSS ATTACK & PHASE 2 TUNING CONFIGURATION
 * Frozen immutable config blocks for boss gap-closing combos, Phase 2 roar
 * shockwave physics, sword flame/spark aura, and blade trail VFX.
 * ============================================================================
 */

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

export const BOSS_PHASE2_PACING_CONFIG = Object.freeze({
  /** HP ratio that triggers Phase 2 transition. */
  hpThresholdRatio: 0.5,
  /** HP ratio to preload Phase 2 audio banks. */
  audioPreloadRatio: 0.55,
  /** Global Phase 2 animation speed multiplier. */
  attackSpeedMultiplier: 1.12,
  /** Phase 2 locomotion speeds (m/s). */
  approachSpeed: 3.2,
  runSpeed: 5.5,
  strafeSpeed: 2.0,
  /** Distance threshold above which boss sprints in Phase 2 (meters). */
  sprintThresholdDist: 4.0,
  /** Post-attack cooldown range in Phase 2 (seconds). */
  attackCooldownMin: 0.9,
  attackCooldownRange: 0.7,
  /** Reduced weight of standing combo opener in Phase 2. */
  comboOpenerWeight: 0.10,
  /** Approach timer duration immediately queued after roar ends. */
  postRoarApproachDuration: 2.5,
});

export const BOSS_PHASE2_ROAR_CONFIG = Object.freeze({
  /** Battlecry animation playback speed. Old: 1.0 -> New: 0.75 */
  playbackSpeed: 0.75,
  fadeInDurationSec: 0.25,
  /** Roar shockwave burst at frame 15 (~0.48s at 1.0x -> 0.64s at 0.75x playbackSpeed). */
  roarBurstTimeSec: 0.64,
  /** Start recovery crossfade (~1.72s at 1.0x -> 2.29s at 0.75x). */
  recoveryBlendStartSec: 2.29,
  /** Full transition end (~2.08s at 1.0x -> 2.77s at 0.75x). */
  totalDurationSec: 2.77,
  recoveryBlendFadeSec: 0.36,
  exitBlendFadeSec: 0.34,
  postRoarAttackCooldown: 0.9,
  /** Radial knockback AoE & 3x pushback tuning. */
  maxRadius: 12.0,
  /** Peak horizontal knockback impulse (m/s). Old: 14.0 -> New: 42.0 (3x pushback distance) */
  knockbackMaxForce: 42.0,
  knockbackMinFactor: 0.35,
  knockbackFalloffWeight: 0.65,
  staggerCloseRadiusThreshold: 5.0,
  staggerDurationCloseSec: 0.50, // Old: 0.45
  staggerDurationFarSec: 0.34,   // Old: 0.28
  cameraShake: 0.85,
  closeDustCount: 10,
});

export const BOSS_PHASE2_SWORD_VFX_CONFIG = Object.freeze({
  auraPlaneWidth: 0.38,
  auraPlaneHeight: 1.48,
  auraCenterY: 0.985,
  flameColor: 0xffcc22,
  flameBaseOpacity: 0.85,
  flameScrollSpeed: 3.2,
  flameRepeatY: 2,
  sparkPlaneWidth: 0.42,
  sparkPlaneHeight: 1.5,
  sparkColor: 0xffffff,
  sparkBaseOpacity: 0.7,
  sparkScrollSpeed: 6.5,
  bladeEmissiveColor: 0xffaa00,
  bladeEmissiveIntensity: 2.8,
  pointLightEnabled: true,
  pointLightColor: 0xffaa11,
  pointLightIntensity: 2.6,
  pointLightDistance: 5.5,
  pointLightDecay: 1.5,
  pointLightY: 1.05,
  pointLightCastShadow: false,
});

export const BOSS_ROAR_VFX_CONFIG = Object.freeze({
  poolSize: 4,
  ringDuration: 0.5,
  ringStartLife: 0.45,
  ringBezierSizes: Object.freeze([0.6, 5.0, 9.5, 13.5] as const),
  windDuration: 0.6,
  windStartLife: 0.55,
  windStartSpeed: 16.0,
  windStartSize: 1.8,
  windParticleCount: 28,
});

export const BOSS_BLADE_TRAIL_CONFIG = Object.freeze({
  poolSize: 6,
  maxRawSamples: 20,
  subdivisions: 3,
  maxSampleAgeSec: 0.22,
  fadeOutDurationSec: 0.18,
  phase1HeavyColor: 0xff4411,
  phase1LightColor: 0xff7722,
  phase1HeavyIntensity: 2.6,
  phase1LightIntensity: 2.2,
  phase2HeavyColor: 0xffbb00,
  phase2LightColor: 0xffe033,
  phase2Intensity: 3.0,
});

export const BOSS_ATTACK_CONFIG = Object.freeze({
  slide: BOSS_SLIDE_ATTACK_CONFIG,
  jump: BOSS_JUMP_ATTACK_CONFIG,
  phase2: BOSS_PHASE2_PACING_CONFIG,
  phase2Roar: BOSS_PHASE2_ROAR_CONFIG,
  phase2SwordVfx: BOSS_PHASE2_SWORD_VFX_CONFIG,
  roarVfx: BOSS_ROAR_VFX_CONFIG,
  bladeTrails: BOSS_BLADE_TRAIL_CONFIG,
});
