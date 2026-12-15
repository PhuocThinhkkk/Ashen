import * as THREE from 'three';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import { PlayerLifecycleState } from '../combat/PlayerCombatState';
import type { PlayerActionContext } from './IPlayerAction';

/**
 * Independent Estus flask drinking overlay controller.
 * Runs concurrently over grounded locomotion and obeys the 55% heal/charge commit rule:
 * healCharges strictly decrements at ~55% progress alongside healing (never on start).
 */
export class PlayerDrinkController {
  public start(ctx: PlayerActionContext): void {
    const state = ctx.combatState;
    if (
      !state.isGrounded ||
      state.lifecycleState === PlayerLifecycleState.Dodge ||
      state.lifecycleState === PlayerLifecycleState.Stagger ||
      state.lifecycleState === PlayerLifecycleState.Dead ||
      state.isDrinking ||
      state.healCharges <= 0
    ) {
      return;
    }

    state.isDrinking = true;
    state.hasHealedDuringDrink = false;
    state.drinkTimer = 0;

    if (ctx.flaskMesh) {
      ctx.flaskMesh.visible = true;
    }

    ctx.audioSystem?.estusUncork();
    ctx.animator.playUpperBodyAction(
      'drinking',
      0.14,
      THREE.LoopOnce,
      true,
      PLAYER_CONFIG.flask.drinkClipTimeScale,
    );
  }

  public interrupt(ctx: PlayerActionContext): void {
    const state = ctx.combatState;
    if (!state.isDrinking) return;

    state.isDrinking = false;
    state.drinkTimer = 0;
    state.hasHealedDuringDrink = false;
    if (ctx.flaskMesh) {
      ctx.flaskMesh.visible = false;
    }
    ctx.animator.clearUpperBodyOverride(0.12);
  }

  public update(ctx: PlayerActionContext, delta: number): void {
    const state = ctx.combatState;
    if (!state.isDrinking) return;

    state.drinkTimer += delta;
    const progress = this.calculateProgress(ctx);

    if (!state.hasHealedDuringDrink && progress >= PLAYER_CONFIG.flask.healProgressThreshold) {
      state.hasHealedDuringDrink = true;
      state.healCharges = Math.max(0, state.healCharges - 1);
      ctx.heal(PLAYER_CONFIG.flask.healAmount);
    }

    if (
      progress >= PLAYER_CONFIG.flask.completeProgressThreshold ||
      state.drinkTimer >= PLAYER_CONFIG.flask.drinkDuration
    ) {
      this.finish(ctx);
    }
  }

  private calculateProgress(ctx: PlayerActionContext): number {
    const drinkAction = ctx.animator.upperActions.get('drinking');
    const actionProgress =
      drinkAction && drinkAction.getClip().duration > 0
        ? drinkAction.time / drinkAction.getClip().duration
        : 0;
    const timerProgress = ctx.combatState.drinkTimer / PLAYER_CONFIG.flask.drinkDuration;
    return Math.max(actionProgress, timerProgress);
  }

  private finish(ctx: PlayerActionContext): void {
    ctx.combatState.isDrinking = false;
    if (ctx.flaskMesh) {
      ctx.flaskMesh.visible = false;
    }
    ctx.animator.clearUpperBodyOverride(0.22);
  }
}
