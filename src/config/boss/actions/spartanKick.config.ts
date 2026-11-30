import type { BossMeleeActionConfig } from './types';

export const SPARTAN_KICK_CONFIG: BossMeleeActionConfig = Object.freeze({
  id: 'kick',
  name: 'Spartan Kick',
  startup: 0.58,
  active: 0.20,
  recovery: 0.77,
  damage: 24,
  poiseDamage: 40,
  staminaCost: 0,
  range: 3.0,
  arcAngle: Math.PI * 0.45,
  forwardImpulse: 0.1,
  isHeavy: false,
  animationClip: 'kick',
});
