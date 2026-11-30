export const BOSS_PHASE1_PACING_CONFIG = Object.freeze({
  approachSpeed: 2.2,
  runSpeed: 4.5,
  runThresholdDist: 6.8,
  strafeSpeed: 1.4,
  turnRateDegreesPerSec: 125,
  minCombatSpacing: 2.35,
  attackSpeedMultiplier: 1.0,
  preferredOrbitRadius: 5.5,
  approachPreferredDist: 2.65,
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
