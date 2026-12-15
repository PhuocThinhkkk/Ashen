import type { BossDodgeDirection } from './types';

export const BOSS_REPOSITION_DODGE_CONFIG = Object.freeze({
  cooldownPhase1: 4.5,
  cooldownPhase2: 3.0,
  preAlignMaxDuration: 0.48,
  windupTurnRateDegPerSec: 180,
  airTurnRateDegPerSec: 20,
  recoveryTurnRateDegPerSec: 90,
  hitWindow: 2.2,
  hitBurstCount: 2,
  flankDelay: 0.65,
  distances: Object.freeze({
    front: 6.8,
    back: 7.2,
    left: 6.4,
    right: 6.4,
  }) as Readonly<Record<BossDodgeDirection, number>>,
  jumpHeights: Object.freeze({
    front: 0.60,
    back: 0.66,
    left: 0.56,
    right: 0.56,
  }) as Readonly<Record<BossDodgeDirection, number>>,
  timeScales: Object.freeze({
    front: 0.92,
    back: 0.52,
    left: 0.42,
    right: 0.42,
  }) as Readonly<Record<BossDodgeDirection, number>>,
  airSlowdowns: Object.freeze({
    front: 0.15,
    back: 0.64,
    left: 0.60,
    right: 0.60,
  }) as Readonly<Record<BossDodgeDirection, number>>,
});
