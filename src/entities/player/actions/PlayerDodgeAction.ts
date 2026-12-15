import * as THREE from 'three';
import { DODGE_CONFIG } from '../../../combat/KinematicData';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import type { CombatInputs } from '../../../core/types';
import { cameraMoveXZ, forwardFromYawXZ, yawFromDirectionXZ } from '../../../math/SpatialMath';
import { PlayerActionKind, type IPlayerAction, type PlayerActionContext } from './IPlayerAction';
import type { PlayerDrinkController } from './PlayerDrinkController';

const _dodgeFlashColor = new THREE.Color(PLAYER_CONFIG.dodge.iframeEmissiveHex);

export class PlayerDodgeAction implements IPlayerAction {
  public readonly kind = PlayerActionKind.Dodge;

  constructor(private readonly drinkController: PlayerDrinkController) {}

  public start(
    ctx: PlayerActionContext,
    inputs?: CombatInputs,
    cameraYaw = 0,
    explicitDirection?: THREE.Vector3,
  ): void {
    const state = ctx.combatState;
    state.setState('dodge');
    state.dodgeTimer = 0;
    state.isInvulnerable = false;
    state.isIFrameVisualActive = false;
    state.stamina = Math.max(0, state.stamina - ctx.dodgeConfig.staminaCost);
    state.staminaRegenDelay = PLAYER_CONFIG.dodge.staminaRegenDelay;

    // Interrupt drinking cleanly if active (keeps charge intact if interrupted before 55% heal tick)
    if (state.isDrinking) {
      this.drinkController.interrupt(ctx);
    }

    if (explicitDirection) {
      state.dodgeDirection.copy(explicitDirection).normalize();
    } else if (inputs && inputs.move.lengthSq() > PLAYER_CONFIG.locomotion.inputDeadzoneSq) {
      cameraMoveXZ(inputs.move.x, inputs.move.y, cameraYaw, state.dodgeDirection).normalize();
    } else {
      // Neutral dodge backsteps opposite to current facing
      forwardFromYawXZ(ctx.group.rotation.y, state.dodgeDirection).negate();
    }

    ctx.group.rotation.y = yawFromDirectionXZ(state.dodgeDirection.x, state.dodgeDirection.z);
    ctx.animator.playFullBodyAction('dodge', 0.04, THREE.LoopOnce, true, 1.0);
    if (ctx.animator.upperBodyAction) {
      ctx.animator.upperBodyAction.time = 0;
      ctx.animator.upperBodyAction.paused = true;
    }
    if (ctx.animator.lowerBodyAction) {
      ctx.animator.lowerBodyAction.time = 0;
      ctx.animator.lowerBodyAction.paused = true;
    }
  }

  public setIFrameVisual(modelScene: THREE.Group | null, active: boolean): void {
    if (!modelScene) return;
    modelScene.traverse((obj) => {
      const lower = obj.name.toLowerCase();
      if (lower.includes('sword') || lower.includes('hitbox') || lower.includes('flask')) {
        return;
      }
      if (obj instanceof THREE.Mesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const mat = mats[i];
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (active) {
              mat.emissive.copy(_dodgeFlashColor);
              mat.emissiveIntensity = PLAYER_CONFIG.dodge.iframeEmissiveIntensity;
            } else {
              mat.emissive.setHex(0x000000);
              mat.emissiveIntensity = 0;
            }
          }
        }
      }
    });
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
    state.dodgeTimer += delta;

    const {
      startupStartFrame,
      startupEndFrame,
      startupDuration,
      iframeStartFrame,
      iframeEndFrame,
      iframeDuration,
      recoveryStartFrame,
      recoveryEndFrame,
      recoveryDuration,
      totalDistanceMeters,
    } = DODGE_CONFIG;

    const totalDuration = startupDuration + iframeDuration + recoveryDuration;
    const iframeEnd = startupDuration + iframeDuration;
    const peakSpeed =
      (totalDistanceMeters * PLAYER_CONFIG.dodge.iframeDistanceRatio) /
      ((2 / Math.PI) * iframeDuration);

    if (state.dodgeTimer < startupDuration) {
      state.isInvulnerable = false;
      this.syncIFrameVisual(ctx, false);

      const progress = Math.min(1.0, state.dodgeTimer / startupDuration);
      const frame = startupStartFrame + progress * (startupEndFrame - startupStartFrame);
      this.setDodgeAnimTime(ctx, (frame - 1) / 60);

      const startupSpeed =
        (totalDistanceMeters * PLAYER_CONFIG.dodge.startupDistanceRatio) / startupDuration;
      ctx.group.position.addScaledVector(state.dodgeDirection, startupSpeed * delta);
    } else if (state.dodgeTimer < iframeEnd) {
      state.isInvulnerable = true;
      this.syncIFrameVisual(ctx, true);

      const progress = Math.min(1.0, (state.dodgeTimer - startupDuration) / iframeDuration);
      const frame = iframeStartFrame + progress * (iframeEndFrame - iframeStartFrame);
      this.setDodgeAnimTime(ctx, (frame - 1) / 60);

      const speedCurve = Math.sin(progress * Math.PI);
      ctx.group.position.addScaledVector(state.dodgeDirection, peakSpeed * speedCurve * delta);
    } else if (state.dodgeTimer < totalDuration) {
      state.isInvulnerable = false;
      this.syncIFrameVisual(ctx, false);

      const progress = Math.min(1.0, (state.dodgeTimer - iframeEnd) / recoveryDuration);
      const frame = recoveryStartFrame + progress * (recoveryEndFrame - recoveryStartFrame);
      this.setDodgeAnimTime(ctx, (frame - 1) / 60);

      const decaySpeed = (1.0 - progress) * PLAYER_CONFIG.dodge.recoveryDecaySpeed;
      ctx.group.position.addScaledVector(state.dodgeDirection, decaySpeed * delta);
    } else {
      state.setState('idle');
      state.isInvulnerable = false;
      this.syncIFrameVisual(ctx, false);
      if (ctx.animator.upperBodyAction) ctx.animator.upperBodyAction.paused = false;
      if (ctx.animator.lowerBodyAction) ctx.animator.lowerBodyAction.paused = false;
      const fullAction = ctx.animator.actions.get('dodge');
      if (fullAction) fullAction.paused = false;
    }
  }

  private setDodgeAnimTime(ctx: PlayerActionContext, targetTime: number): void {
    if (ctx.animator.upperBodyAction && ctx.animator.currentUpperActionName === 'dodge') {
      ctx.animator.upperBodyAction.time = targetTime;
    }
    if (ctx.animator.lowerBodyAction && ctx.animator.currentLowerActionName === 'dodge') {
      ctx.animator.lowerBodyAction.time = targetTime;
    }
    const fullAction = ctx.animator.actions.get('dodge');
    if (fullAction) {
      fullAction.time = targetTime;
    }
  }

  private syncIFrameVisual(ctx: PlayerActionContext, active: boolean): void {
    if (ctx.combatState.isIFrameVisualActive === active) return;
    ctx.combatState.isIFrameVisualActive = active;
    this.setIFrameVisual(ctx.modelScene, active);
  }
}
