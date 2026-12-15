import * as THREE from 'three';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import type { CombatInputs } from '../../../core/types';
import { expAlpha } from '../../../math/SpatialMath';
import { PlayerLifecycleState } from '../combat/PlayerCombatState';
import { PlayerActionKind, type IPlayerAction, type PlayerActionContext } from './IPlayerAction';
import type { PlayerDodgeAction } from './PlayerDodgeAction';
import type { PlayerDrinkController } from './PlayerDrinkController';

export class PlayerStaggerAction implements IPlayerAction {
  public readonly kind = PlayerActionKind.Stagger;

  constructor(
    private readonly drinkController: PlayerDrinkController,
    private readonly dodgeAction: PlayerDodgeAction,
  ) {}

  public takeDamage(ctx: PlayerActionContext, damage: number, isHeavy: boolean): boolean {
    const state = ctx.combatState;
    if (state.isInvulnerable || state.lifecycleState === PlayerLifecycleState.Dead) {
      return false;
    }

    state.hp = Math.max(0, state.hp - damage);

    if (state.hp <= 0) {
      state.setState('dead');
      this.drinkController.interrupt(ctx);
      state.isAirborneAttack = false;
      state.isIFrameVisualActive = false;
      this.dodgeAction.setIFrameVisual(ctx.modelScene, false);
      if (ctx.animator.upperBodyAction) ctx.animator.upperBodyAction.paused = false;
      if (ctx.animator.lowerBodyAction) ctx.animator.lowerBodyAction.paused = false;
      ctx.velocity.set(0, 0, 0);
      ctx.animator.playFullBodyAction('death', 0.1, THREE.LoopOnce, true, 1.0);
      return true;
    }

    if (isHeavy || state.lifecycleState !== PlayerLifecycleState.Attack) {
      state.setState('stagger');
      this.drinkController.interrupt(ctx);
      state.isAirborneAttack = false;
      state.isIFrameVisualActive = false;
      this.dodgeAction.setIFrameVisual(ctx.modelScene, false);
      if (ctx.animator.upperBodyAction) ctx.animator.upperBodyAction.paused = false;
      if (ctx.animator.lowerBodyAction) ctx.animator.lowerBodyAction.paused = false;
      state.staggerTimer = isHeavy
        ? PLAYER_CONFIG.physics.staggerHeavyDuration
        : PLAYER_CONFIG.physics.staggerLightDuration;
      state.currentAttack = null;
      ctx.kinematicController?.reset();
      ctx.vfxSystem?.endBladeTrail('player');
      ctx.animator.playFullBodyAction(
        'hit',
        0.05,
        THREE.LoopOnce,
        true,
        isHeavy ? PLAYER_CONFIG.combat.staggerHeavyAnimSpeed : PLAYER_CONFIG.combat.staggerLightAnimSpeed,
      );
    }

    return true;
  }

  public applyKnockback(
    ctx: PlayerActionContext,
    dir: THREE.Vector3,
    speed: number,
    staggerDuration: number = PLAYER_CONFIG.physics.knockbackDefaultDuration,
  ): void {
    const state = ctx.combatState;
    if (state.lifecycleState === PlayerLifecycleState.Dead || state.isInvulnerable) return;
    ctx.velocity.x = dir.x * speed;
    ctx.velocity.z = dir.z * speed;
    state.setState('stagger');
    state.staggerTimer = staggerDuration;
    ctx.animator.playFullBodyAction(
      'hit',
      0.05,
      THREE.LoopOnce,
      true,
      PLAYER_CONFIG.physics.knockbackAnimSpeed,
    );
  }

  public update(
    ctx: PlayerActionContext,
    delta: number,
    _elapsed: number,
    _inputs: CombatInputs,
    _cameraYaw: number,
    _lockedTargetPos: THREE.Vector3 | null,
  ): void {
    const state = ctx.combatState;
    state.staggerTimer -= delta;
    if (ctx.velocity.lengthSq() > 0.001) {
      ctx.group.position.x += ctx.velocity.x * delta;
      ctx.group.position.z += ctx.velocity.z * delta;
      const damp = 1 - expAlpha(PLAYER_CONFIG.physics.staggerDampRate, delta);
      ctx.velocity.x *= damp;
      ctx.velocity.z *= damp;
    }
    if (state.staggerTimer <= 0) {
      state.setState('idle');
      ctx.animator.playFullBodyAction('idle', 0.15);
    }
  }
}
