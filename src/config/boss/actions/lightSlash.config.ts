import type { BossMeleeActionConfig } from './types';

export const LIGHT_SLASH_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'light',
  name: 'Swift Greatsword Slash',
  startup: 0.58,
  active: 0.15,
  recovery: 0.55,
  damage: 28,
  poiseDamage: 25,
  staminaCost: 0,
  range: 4.0,
  arcAngle: Math.PI * 0.75,
  forwardImpulse: 0.0,
  isHeavy: false,
  animationClip: 'attack_light',
});
