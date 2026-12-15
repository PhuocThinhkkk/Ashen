import type * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import type { CombatInputs } from '../../../core/types';
import { PlayerLifecycleState } from '../combat/PlayerCombatState';
import type { PlayerActionContext } from './IPlayerAction';
import { PlayerAttackAction } from './PlayerAttackAction';
import { PlayerDodgeAction } from './PlayerDodgeAction';
import { PlayerDrinkController } from './PlayerDrinkController';
import { PlayerJumpAction } from './PlayerJumpAction';
import { PlayerLocomotionAction } from './PlayerLocomotionAction';
import { PlayerStaggerAction } from './PlayerStaggerAction';

/**
 * Pre-allocated Player action runner owning strategy instances for every primary
 * lifecycle state plus the concurrent Estus drinking overlay. Zero per-frame allocations.
 */
export class PlayerActionRunner {
  public readonly drinkController = new PlayerDrinkController();
  public readonly dodgeAction = new PlayerDodgeAction(this.drinkController);
  public readonly attackAction = new PlayerAttackAction(this.dodgeAction);
  public readonly staggerAction = new PlayerStaggerAction(this.drinkController, this.dodgeAction);
  public readonly jumpAction = new PlayerJumpAction(this.attackAction);
  public readonly locomotionAction = new PlayerLocomotionAction(
    this.dodgeAction,
    this.jumpAction,
    this.drinkController,
    this.attackAction,
  );

  public updateState(
    ctx: PlayerActionContext,
    delta: number,
    elapsed: number,
    inputs: CombatInputs,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null,
  ): void {
    switch (ctx.combatState.lifecycleState) {
      case PlayerLifecycleState.Dodge:
        this.dodgeAction.update(ctx, delta, elapsed, inputs, cameraYaw, lockedTargetPos);
        break;
      case PlayerLifecycleState.Attack:
        this.attackAction.update(ctx, delta, elapsed, inputs, cameraYaw, lockedTargetPos);
        break;
      case PlayerLifecycleState.Stagger:
        this.staggerAction.update(ctx, delta, elapsed, inputs, cameraYaw, lockedTargetPos);
        break;
      case PlayerLifecycleState.Jumping:
        this.jumpAction.update(ctx, delta, elapsed, inputs, cameraYaw, lockedTargetPos);
        break;
      case PlayerLifecycleState.Idle:
      case PlayerLifecycleState.Moving:
        this.locomotionAction.update(ctx, delta, elapsed, inputs, cameraYaw, lockedTargetPos);
        break;
      case PlayerLifecycleState.Dead:
        break;
    }
  }

  public startDrink(ctx: PlayerActionContext): void {
    this.drinkController.start(ctx);
  }

  public interruptDrink(ctx: PlayerActionContext): void {
    this.drinkController.interrupt(ctx);
  }

  public updateDrinking(ctx: PlayerActionContext, delta: number): void {
    this.drinkController.update(ctx, delta);
  }

  public startJump(ctx: PlayerActionContext): void {
    this.jumpAction.start(ctx);
  }

  public updateAirbornePhysics(
    ctx: PlayerActionContext,
    delta: number,
    inputs: CombatInputs,
  ): void {
    this.jumpAction.updateAirbornePhysics(ctx, delta, inputs);
  }

  public startDodge(
    ctx: PlayerActionContext,
    inputs?: CombatInputs,
    cameraYaw = 0,
    explicitDirection?: THREE.Vector3,
  ): void {
    this.dodgeAction.start(ctx, inputs, cameraYaw, explicitDirection);
  }

  public setDodgeIFrameVisual(ctx: PlayerActionContext, active: boolean): void {
    if (ctx.combatState.isIFrameVisualActive === active) return;
    ctx.combatState.isIFrameVisualActive = active;
    this.dodgeAction.setIFrameVisual(ctx.modelScene, active);
  }

  public startAttack(ctx: PlayerActionContext, attack: AttackDefinition, comboStep: number): void {
    this.attackAction.start(ctx, attack, comboStep);
  }

  public startMidAirAttack(ctx: PlayerActionContext, attack: AttackDefinition): void {
    this.attackAction.startMidAir(ctx, attack);
  }

  public updateAttack(
    ctx: PlayerActionContext,
    delta: number,
    inputs: CombatInputs,
    lockedTargetPos: THREE.Vector3 | null = null,
  ): void {
    this.attackAction.update(ctx, delta, 0, inputs, 0, lockedTargetPos);
  }

  public takeDamage(ctx: PlayerActionContext, damage: number, isHeavy: boolean): boolean {
    return this.staggerAction.takeDamage(ctx, damage, isHeavy);
  }

  public updateStagger(ctx: PlayerActionContext, delta: number): void {
    this.staggerAction.update(ctx, delta, 0, dummyInputs, 0, null);
  }

  public applyKnockback(
    ctx: PlayerActionContext,
    dir: THREE.Vector3,
    speed: number,
    staggerDuration?: number,
  ): void {
    this.staggerAction.applyKnockback(ctx, dir, speed, staggerDuration);
  }
}

const dummyInputs: CombatInputs = {
  move: { x: 0, y: 0, lengthSq: () => 0 } as unknown as THREE.Vector2,
  sprint: false,
  dodge: false,
  lightAttack: false,
  heavyAttack: false,
  toggleLockOn: false,
  restart: false,
};
