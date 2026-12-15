import * as THREE from 'three';
import { PLAYER_ATTACKS } from '../../../combat/FrameCombat';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import type { CombatInputs } from '../../../core/types';
import {
  cameraMoveXZ,
  expAlpha,
  forwardFromYawXZ,
  lerpYawTowards,
  rightFromYawXZ,
  yawFromDirectionXZ,
  yawToTargetXZ,
} from '../../../math/SpatialMath';
import { PlayerActionKind, type IPlayerAction, type PlayerActionContext } from './IPlayerAction';
import type { PlayerAttackAction } from './PlayerAttackAction';
import type { PlayerDodgeAction } from './PlayerDodgeAction';
import type { PlayerDrinkController } from './PlayerDrinkController';
import type { PlayerJumpAction } from './PlayerJumpAction';

const _locoMoveScratch = new THREE.Vector3();
const _locoFwdScratch = new THREE.Vector3();
const _locoRightScratch = new THREE.Vector3();

export class PlayerLocomotionAction implements IPlayerAction {
  public readonly kind = PlayerActionKind.Locomotion;

  constructor(
    private readonly dodgeAction: PlayerDodgeAction,
    private readonly jumpAction: PlayerJumpAction,
    private readonly drinkController: PlayerDrinkController,
    private readonly attackAction: PlayerAttackAction,
  ) {}

  public update(
    ctx: PlayerActionContext,
    delta: number,
    _elapsed: number,
    inputs: CombatInputs,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null,
  ): void {
    const state = ctx.combatState;
    const cfg = PLAYER_CONFIG.locomotion;

    // Priority 1: Dodge (allows roll-canceling drinking and inertia)
    if (inputs.dodge && state.stamina > 0) {
      state.isPivot180 = false;
      state.isRunStopping = false;
      this.dodgeAction.start(ctx, inputs, cameraYaw);
      return;
    }

    // Priority 2: Jump (disabled while drinking)
    if (
      !state.isDrinking &&
      inputs.jump &&
      state.isGrounded &&
      state.stamina >= PLAYER_CONFIG.physics.jumpStaminaCost
    ) {
      state.isPivot180 = false;
      state.isRunStopping = false;
      this.jumpAction.start(ctx);
      return;
    }

    // Priority 3: Drink / Heal overlay
    if (inputs.heal && state.isGrounded && !state.isDrinking && state.healCharges > 0) {
      state.isPivot180 = false;
      state.isRunStopping = false;
      this.drinkController.start(ctx);
    }

    cameraMoveXZ(inputs.move.x, inputs.move.y, cameraYaw, _locoMoveScratch);
    const moveDirX = _locoMoveScratch.x;
    const moveDirZ = _locoMoveScratch.z;
    const moveMag = Math.hypot(moveDirX, moveDirZ);

    // Priority 4: Ground attacks (disabled while drinking)
    if (!state.isDrinking) {
      if (inputs.lightAttack && state.stamina >= PLAYER_ATTACKS.light1.staminaCost) {
        state.isPivot180 = false;
        state.isRunStopping = false;
        this.faceAttackDirection(ctx, lockedTargetPos, moveMag, moveDirX, moveDirZ);
        this.attackAction.start(ctx, PLAYER_ATTACKS.light1, 1);
        return;
      }
      if (inputs.heavyAttack && state.stamina >= PLAYER_ATTACKS.heavy.staminaCost) {
        state.isPivot180 = false;
        state.isRunStopping = false;
        this.faceAttackDirection(ctx, lockedTargetPos, moveMag, moveDirX, moveDirZ);
        this.attackAction.start(ctx, PLAYER_ATTACKS.heavy, 0);
        return;
      }
    }

    // Active 180° Pivot Inertia
    if (state.isPivot180) {
      state.pivot180Timer -= delta;
      const pivotDamp = 1 - expAlpha(cfg.pivot180DampRate, delta);
      ctx.velocity.x *= pivotDamp;
      ctx.velocity.z *= pivotDamp;
      ctx.group.position.x += ctx.velocity.x * delta;
      ctx.group.position.z += ctx.velocity.z * delta;

      ctx.group.rotation.y = lerpYawTowards(
        ctx.group.rotation.y,
        state.pivotTargetYaw,
        delta * cfg.pivot180TurnLerpRate,
      );

      if (state.pivot180Timer <= 0) {
        state.isPivot180 = false;
        if (moveMag <= 0.05) {
          state.setState('idle');
          ctx.animator.playAction('idle', 0.15, THREE.LoopRepeat, false, 1.0);
        }
      }
      return;
    }

    // Active Run-Stop Deceleration
    if (state.isRunStopping) {
      if (moveMag > 0.05) {
        state.isRunStopping = false;
      } else {
        state.runStopTimer -= delta;
        const stopDamp = 1 - expAlpha(cfg.runStopDampRate, delta);
        ctx.velocity.x *= stopDamp;
        ctx.velocity.z *= stopDamp;
        ctx.group.position.x += ctx.velocity.x * delta;
        ctx.group.position.z += ctx.velocity.z * delta;

        if (state.runStopTimer <= 0) {
          state.isRunStopping = false;
          ctx.velocity.set(0, 0, 0);
          state.setState('idle');
          ctx.animator.playAction('idle', 0.18, THREE.LoopRepeat, false, 1.0);
        }
        return;
      }
    }

    if (moveMag > 0.05) {
      const isSprinting =
        !state.isDrinking && inputs.sprint && state.stamina > cfg.sprintStaminaMin;
      let walkSpeed =
        moveMag < cfg.walkAnalogThreshold
          ? cfg.walkSpeedLow + cfg.walkSpeedLow * (moveMag / cfg.walkAnalogThreshold)
          : cfg.walkSpeedMax;

      if (state.isDrinking) {
        walkSpeed *= PLAYER_CONFIG.flask.drinkWalkSpeedMultiplier;
      }

      const speed = isSprinting ? cfg.sprintSpeed : walkSpeed;
      if (isSprinting) {
        state.stamina = Math.max(0, state.stamina - cfg.sprintStaminaCostPerSec * delta);
        state.staminaRegenDelay = cfg.sprintStaminaRegenDelay;
      }

      const normDirX = moveDirX / moveMag;
      const normDirZ = moveDirZ / moveMag;

      const curSpeed = Math.hypot(ctx.velocity.x, ctx.velocity.z);
      if (curSpeed > cfg.pivot180SpeedThreshold || state.wasSprinting) {
        const dotDir = (ctx.velocity.x * normDirX + ctx.velocity.z * normDirZ) / (curSpeed || 1);
        if (dotDir < cfg.pivot180DotThreshold) {
          state.isPivot180 = true;
          state.pivot180Timer = cfg.pivot180Duration;
          state.pivotTargetYaw = yawFromDirectionXZ(normDirX, normDirZ);
          state.wasSprinting = false;
          ctx.animator.playAction('turn_180', 0.08, THREE.LoopOnce, true, 1.0);
          return;
        }
      }

      const targetVelX = normDirX * speed;
      const targetVelZ = normDirZ * speed;
      const accelAlpha = Math.min(1.0, delta * cfg.accelRate);
      ctx.velocity.x += (targetVelX - ctx.velocity.x) * accelAlpha;
      ctx.velocity.z += (targetVelZ - ctx.velocity.z) * accelAlpha;

      ctx.group.position.x += ctx.velocity.x * delta;
      ctx.group.position.z += ctx.velocity.z * delta;

      if (lockedTargetPos && !isSprinting) {
        const targetAngle = yawToTargetXZ(
          ctx.group.position.x,
          ctx.group.position.z,
          lockedTargetPos.x,
          lockedTargetPos.z,
        );
        ctx.group.rotation.y = lerpYawTowards(
          ctx.group.rotation.y,
          targetAngle,
          delta * cfg.lockedTurnLerpRate,
        );
      } else {
        const targetAngle = yawFromDirectionXZ(ctx.velocity.x, ctx.velocity.z);
        ctx.group.rotation.y = lerpYawTowards(
          ctx.group.rotation.y,
          targetAngle,
          delta * cfg.unlockedTurnLerpRate,
        );
      }

      state.setState('moving');
      state.wasSprinting = isSprinting;
      const currentAnim = ctx.animator.isUpperBodyOverride
        ? ctx.animator.currentLowerActionName
        : ctx.animator.currentActionName;

      if (isSprinting) {
        if (currentAnim !== 'run') {
          ctx.animator.playAction('run', 0.15, THREE.LoopRepeat, false, 1.0);
        }
      } else {
        const animSpeed =
          moveMag < cfg.walkAnalogThreshold
            ? Math.max(cfg.walkAnimMinSpeed, moveMag / cfg.walkAnalogThreshold)
            : 1.0;
        let targetAnim = 'walk';

        if (lockedTargetPos) {
          const charYaw = ctx.group.rotation.y;
          forwardFromYawXZ(charYaw, _locoFwdScratch);
          rightFromYawXZ(charYaw, _locoRightScratch);

          const dotFwd = normDirX * _locoFwdScratch.x + normDirZ * _locoFwdScratch.z;
          const dotRight = normDirX * _locoRightScratch.x + normDirZ * _locoRightScratch.z;

          if (Math.abs(dotFwd) >= Math.abs(dotRight)) {
            targetAnim = dotFwd >= 0 ? 'walk' : 'walk_backward';
          } else {
            targetAnim = dotRight >= 0 ? 'strafe_right' : 'strafe_left';
          }
        }

        if (currentAnim !== targetAnim) {
          ctx.animator.playAction(targetAnim, 0.15, THREE.LoopRepeat, false, animSpeed);
        } else {
          if (ctx.animator.lowerBodyAction) {
            ctx.animator.lowerBodyAction.setEffectiveTimeScale(animSpeed);
          }
          if (!ctx.animator.isUpperBodyOverride && ctx.animator.upperBodyAction) {
            ctx.animator.upperBodyAction.setEffectiveTimeScale(animSpeed);
          }
        }
      }
    } else {
      const curSpeed = Math.hypot(ctx.velocity.x, ctx.velocity.z);
      if (
        state.wasSprinting &&
        !state.isDrinking &&
        state.isGrounded &&
        curSpeed > cfg.runStopSpeedThreshold
      ) {
        state.isRunStopping = true;
        state.runStopTimer = cfg.runStopDuration;
        state.wasSprinting = false;
        ctx.animator.playAction('run_to_stop', 0.10, THREE.LoopOnce, true, 1.0);
        return;
      }

      state.wasSprinting = false;
      ctx.velocity.set(0, 0, 0);
      state.setState('idle');

      if (lockedTargetPos) {
        const targetAngle = yawToTargetXZ(
          ctx.group.position.x,
          ctx.group.position.z,
          lockedTargetPos.x,
          lockedTargetPos.z,
        );
        ctx.group.rotation.y = lerpYawTowards(
          ctx.group.rotation.y,
          targetAngle,
          delta * cfg.idleLockedTurnLerpRate,
        );
      }

      const currentAnim = ctx.animator.isUpperBodyOverride
        ? ctx.animator.currentLowerActionName
        : ctx.animator.currentActionName;
      if (currentAnim !== 'idle') {
        ctx.animator.playAction('idle', 0.2, THREE.LoopRepeat, false, 1.0);
      }
    }
  }

  private faceAttackDirection(
    ctx: PlayerActionContext,
    lockedTargetPos: THREE.Vector3 | null,
    moveMag: number,
    moveDirX: number,
    moveDirZ: number,
  ): void {
    if (lockedTargetPos) {
      ctx.group.rotation.y = yawToTargetXZ(
        ctx.group.position.x,
        ctx.group.position.z,
        lockedTargetPos.x,
        lockedTargetPos.z,
      );
    } else if (moveMag > 0.05) {
      ctx.group.rotation.y = yawFromDirectionXZ(moveDirX, moveDirZ);
    }
  }
}
