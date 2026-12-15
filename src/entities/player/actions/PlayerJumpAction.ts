import * as THREE from 'three';
import { PLAYER_ATTACKS } from '../../../combat/FrameCombat';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import type { CombatInputs } from '../../../core/types';
import {
  cameraMoveXZ,
  expAlpha,
  lerpYawTowards,
  yawFromDirectionXZ,
  yawToTargetXZ,
} from '../../../math/SpatialMath';
import { PlayerAttackPhaseCode, PlayerLifecycleState } from '../combat/PlayerCombatState';
import { PlayerActionKind, type IPlayerAction, type PlayerActionContext } from './IPlayerAction';
import type { PlayerAttackAction } from './PlayerAttackAction';

const _jumpMoveScratch = new THREE.Vector3();

export class PlayerJumpAction implements IPlayerAction {
  public readonly kind = PlayerActionKind.Jump;

  constructor(private readonly attackAction: PlayerAttackAction) {}

  public start(ctx: PlayerActionContext): void {
    const state = ctx.combatState;
    if (
      !state.isGrounded ||
      state.lifecycleState === PlayerLifecycleState.Dodge ||
      state.lifecycleState === PlayerLifecycleState.Stagger ||
      state.lifecycleState === PlayerLifecycleState.Dead ||
      state.isDrinking
    ) {
      return;
    }

    state.setState('jumping');
    state.isGrounded = false;
    state.verticalVelocity = PLAYER_CONFIG.physics.jumpImpulse;
    state.stamina = Math.max(0, state.stamina - PLAYER_CONFIG.physics.jumpStaminaCost);
    state.staminaRegenDelay = PLAYER_CONFIG.physics.jumpStaminaRegenDelay;

    ctx.animator.playFullBodyAction(
      'jumping',
      0.10,
      THREE.LoopOnce,
      true,
      PLAYER_CONFIG.physics.jumpClipTimeScale,
    );
  }

  public updateAirbornePhysics(
    ctx: PlayerActionContext,
    delta: number,
    inputs: CombatInputs,
  ): void {
    const state = ctx.combatState;
    if (state.isGrounded && ctx.group.position.y <= 0) return;

    state.verticalVelocity += PLAYER_CONFIG.physics.gravity * delta;
    ctx.group.position.y += state.verticalVelocity * delta;

    if (ctx.group.position.y <= 0) {
      ctx.group.position.y = 0;
      state.verticalVelocity = 0;
      state.isGrounded = true;

      ctx.audioSystem?.playLandingThud(false);
      ctx.vfxSystem?.spawnFootDustKickup(ctx.group.position, 8);

      if (state.isAirborneAttack) {
        state.isAirborneAttack = false;
        state.currentAttack = null;
        state.setAttackPhase('none');
        ctx.kinematicController?.reset();
        ctx.vfxSystem?.endBladeTrail('player');
        ctx.animator.clearUpperBodyOverride(0.12);
      }

      if (state.lifecycleState === PlayerLifecycleState.Jumping) {
        const isMoving = inputs.move.lengthSq() > PLAYER_CONFIG.locomotion.inputDeadzoneSq;
        state.setState(isMoving ? 'moving' : 'idle');
        ctx.animator.playFullBodyAction(isMoving ? 'walk' : 'idle', 0.15);
      }
    }
  }

  public update(
    ctx: PlayerActionContext,
    delta: number,
    _elapsed: number,
    inputs: CombatInputs,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null,
  ): void {
    const state = ctx.combatState;

    if (
      !state.isAirborneAttack &&
      (inputs.lightAttack || inputs.heavyAttack) &&
      state.stamina >= PLAYER_ATTACKS.light1.staminaCost
    ) {
      this.attackAction.startMidAir(
        ctx,
        inputs.heavyAttack ? PLAYER_ATTACKS.heavy : PLAYER_ATTACKS.light1,
      );
    }

    cameraMoveXZ(inputs.move.x, inputs.move.y, cameraYaw, _jumpMoveScratch);
    const moveDirX = _jumpMoveScratch.x;
    const moveDirZ = _jumpMoveScratch.z;
    const moveMag = Math.hypot(moveDirX, moveDirZ);

    if (moveMag > 0.05) {
      const speed = PLAYER_CONFIG.physics.airControlSpeed;
      ctx.velocity.x = (moveDirX / moveMag) * speed;
      ctx.velocity.z = (moveDirZ / moveMag) * speed;
      ctx.group.position.x += ctx.velocity.x * delta;
      ctx.group.position.z += ctx.velocity.z * delta;

      const targetAngle = lockedTargetPos
        ? yawToTargetXZ(
            ctx.group.position.x,
            ctx.group.position.z,
            lockedTargetPos.x,
            lockedTargetPos.z,
          )
        : yawFromDirectionXZ(ctx.velocity.x, ctx.velocity.z);
      ctx.group.rotation.y = lerpYawTowards(
        ctx.group.rotation.y,
        targetAngle,
        delta * PLAYER_CONFIG.physics.airborneMoveTurnLerpRate,
      );
    } else {
      const airDamp = 1 - expAlpha(PLAYER_CONFIG.physics.airDampRate, delta);
      ctx.velocity.x *= airDamp;
      ctx.velocity.z *= airDamp;
      ctx.group.position.x += ctx.velocity.x * delta;
      ctx.group.position.z += ctx.velocity.z * delta;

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
          delta * PLAYER_CONFIG.physics.airborneIdleTurnLerpRate,
        );
      }
    }

    if (state.isAirborneAttack && state.currentAttack) {
      state.attackTimer += delta * PLAYER_CONFIG.physics.airborneAttackTimeFactor;
      const { startup, active, recovery } = state.currentAttack;

      if (
        lockedTargetPos &&
        (state.attackPhaseCode === PlayerAttackPhaseCode.Startup ||
          state.attackPhaseCode === PlayerAttackPhaseCode.Active)
      ) {
        const dx = lockedTargetPos.x - ctx.group.position.x;
        const dz = lockedTargetPos.z - ctx.group.position.z;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist > 0.01) {
          const targetAngle = yawFromDirectionXZ(dx, dz);
          ctx.group.rotation.y = lerpYawTowards(
            ctx.group.rotation.y,
            targetAngle,
            delta * PLAYER_CONFIG.physics.airborneFaceLerpRate,
          );

          const minRange = PLAYER_CONFIG.physics.airborneLungeMinRange;
          if (horizDist > minRange && inputs.move.y <= 0.1) {
            const step = Math.min(
              horizDist - minRange,
              PLAYER_CONFIG.physics.airborneLungeSpeed * delta,
            );
            ctx.group.position.x += (dx / horizDist) * step;
            ctx.group.position.z += (dz / horizDist) * step;
          }
        }
      }

      if (state.attackTimer < startup) {
        state.setAttackPhase('startup');
      } else if (state.attackTimer < startup + active) {
        if (state.attackPhaseCode !== PlayerAttackPhaseCode.Active) {
          state.setAttackPhase('active');
        }
      } else if (state.attackTimer < startup + active + recovery) {
        state.setAttackPhase('recovery');
      } else {
        state.isAirborneAttack = false;
        state.currentAttack = null;
        state.setAttackPhase('none');
        ctx.kinematicController?.reset();
        ctx.vfxSystem?.endBladeTrail('player');
        ctx.animator.clearUpperBodyOverride(0.15);
      }
    }
  }
}
