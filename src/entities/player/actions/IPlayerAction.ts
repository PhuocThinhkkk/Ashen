import type * as THREE from 'three';
import type { DodgeDefinition } from '../../../combat/FrameCombat';
import type { KinematicCombatController } from '../../../combat/KinematicCombatController';
import type { CombatInputs } from '../../../core/types';
import type { AudioSystem } from '../../../systems/AudioSystem';
import type { VFXSystem } from '../../../systems/VFXSystem';
import type { PlayerCombatState } from '../combat/PlayerCombatState';
import type { PlayerDualLayerAnimator } from '../PlayerDualLayerAnimator';

export const enum PlayerActionKind {
  Locomotion = 0,
  Dodge = 1,
  Attack = 2,
  Stagger = 3,
  Jump = 4,
}

export interface PlayerActionContext {
  readonly group: THREE.Group;
  readonly velocity: THREE.Vector3;
  readonly combatState: PlayerCombatState;
  readonly animator: PlayerDualLayerAnimator;
  readonly dodgeConfig: DodgeDefinition;
  readonly kinematicController: KinematicCombatController | null;
  readonly audioSystem: AudioSystem | null;
  readonly vfxSystem: VFXSystem | null;
  readonly modelScene: THREE.Group | null;
  readonly flaskMesh: THREE.Group | null;
  heal(amount?: number): void;
}

export interface IPlayerAction {
  readonly kind: PlayerActionKind;
  update(
    ctx: PlayerActionContext,
    delta: number,
    elapsed: number,
    inputs: CombatInputs,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null,
  ): void;
}
