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

export const BOSS_ROAR_VFX_CONFIG = Object.freeze({
  poolSize: 4,
  ringDuration: 0.5,
  ringStartLife: 0.45,
  ringBezierSizes: Object.freeze([0.6, 5.0, 9.5, 13.5] as const),
  windDuration: 0.55,
  windStartLife: 0.5,
  windStartSpeed: 16.0,
  windStartSize: 1.4,
  windParticleCount: 18,
});
