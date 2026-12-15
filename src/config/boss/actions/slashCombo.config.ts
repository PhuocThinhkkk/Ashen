import type { BossMeleeActionConfig } from './types';

export const SLASH_COMBO_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'combo',
  name: 'Relentless Flurry',
  startup: 0.88,
  active: 1.85,
  recovery: 0.89,
  damage: 32,
  poiseDamage: 35,
  staminaCost: 0,
  range: 4.4,
  arcAngle: Math.PI * 0.85,
  forwardImpulse: 0.45,
  isHeavy: false,
  animationClip: 'attack_combo',
});
