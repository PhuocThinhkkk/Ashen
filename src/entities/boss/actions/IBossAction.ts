import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import type { BossActionId, BossDodgeDirection } from '../../../config/boss/actions/types';
import type { BossCharacter } from '../../BossCharacter';
import type { BossSubgoal, PlayerCombatSnapshot, RepositionIntent } from '../BossAI';

export const enum BossActionPhase {
  Inactive = 0,
  Windup = 1,
  Active = 2,
  Recovery = 3,
  Complete = 4,
}

export const FULL_BODY_EXEMPT_CLIPS: ReadonlySet<string> = new Set([
  'attack_jump',
  'attack_360',
  'attack_slide',
  'taunt_battlecry',
]);

export interface BossActionHost {
  readonly boss: BossCharacter;
  readonly goalStack: BossSubgoal[];
  readonly maxTurnRate: number;
  readonly adaptJumpDistanceToTarget: boolean;
  strafeDir: 1 | -1;
  attackCooldown: number;
  repositionCooldown: number;
  flankExposureTimer: number;
  setActiveFrames(active: boolean): void;
  setLastJumpResult(intent: RepositionIntent): void;
  getAttackPlaybackSpeed(attack: AttackDefinition | null): number;
  isFacingTarget(playerPos: THREE.Vector3, maxAngleRad?: number): boolean;
  canTriggerRepositionJump(): boolean;
  triggerRepositionJump(
    playerPos: THREE.Vector3,
    arena?: unknown,
    arenaRadius?: number,
    intent?: RepositionIntent,
    forcedDir?: BossDodgeDirection,
    skipAlign?: boolean,
  ): BossDodgeDirection | undefined;
  selectSmartJumpDirection(
    playerPos: THREE.Vector3,
    arena?: unknown,
    arenaRadius?: number,
    intent?: RepositionIntent,
    preferredSide?: 1 | -1,
  ): {
    dir: BossDodgeDirection;
    worldMoveDir: THREE.Vector3;
    distance: number;
  };
  pushSubgoal(subgoal: BossSubgoal): void;
  popSubgoal(): BossSubgoal | undefined;
  getCurrentSubgoal(): BossSubgoal | null;
  clearGoalStack(): void;
  startAttack(attack: AttackDefinition): void;
  queueCombo(opener: AttackDefinition, followup: AttackDefinition, maxDistance?: number): void;
  setPostComboCooldown(): void;
}

export interface IBossAction {
  readonly id: BossActionId;
  enter(host: BossActionHost, attack: AttackDefinition | null): void;
  update(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3 | undefined,
    player: PlayerCombatSnapshot | undefined,
    arena: unknown,
    arenaRadius: number,
  ): void;
  exit(host: BossActionHost): void;
  canInterrupt(): boolean;
}
