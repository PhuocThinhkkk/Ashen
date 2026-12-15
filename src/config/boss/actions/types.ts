import type { AttackDefinition } from '../../../combat/FrameCombat';

export type BossDodgeDirection = 'front' | 'back' | 'left' | 'right';

export type BossMeleeActionId =
  | 'light'
  | 'downward'
  | 'combo'
  | 'jump'
  | 'spin360'
  | 'kick'
  | 'slide';

export type BossActionId =
  | BossMeleeActionId
  | 'phase2Roar'
  | 'repositionDodge';

export interface BossMeleeActionConfig extends Readonly<AttackDefinition> {
  readonly id: BossMeleeActionId;
  readonly animationClip: string;
}
