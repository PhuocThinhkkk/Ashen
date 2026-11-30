import type { BossMeleeActionConfig } from './types';

export const SPIN_MAELSTROM_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'spin360',
  name: 'Ashen Maelstrom',
  startup: 0.92,
  active: 0.24,
  recovery: 0.92,
  damage: 38,
  poiseDamage: 45,
  staminaCost: 0,
  range: 5.0,
  arcAngle: Math.PI * 2.0, // Full 360 degree spin
  forwardImpulse: 0.0,
  isHeavy: true,
  animationClip: 'attack_360',
});
