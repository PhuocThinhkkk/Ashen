import type { BossMeleeActionConfig } from './types';

export const DOWNWARD_CLEAVE_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'downward',
  name: 'Downward Cleave',
  startup: 0.85,
  active: 0.18,
  recovery: 0.89,
  damage: 46,
  poiseDamage: 55,
  staminaCost: 0,
  range: 4.6,
  arcAngle: Math.PI * 0.55,
  forwardImpulse: 0.05,
  isHeavy: true,
  animationClip: 'attack_heavy',
});
