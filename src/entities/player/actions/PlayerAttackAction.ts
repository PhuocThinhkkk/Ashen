import * as THREE from 'three';
import { PLAYER_ATTACKS, type AttackDefinition } from '../../../combat/FrameCombat';
import { PLAYER_CONFIG } from '../../../config/player/player.config';
import type { CombatInputs } from '../../../core/types';
import { forwardFromYawXZ, lerpYawTowards, yawToTargetXZ } from '../../../math/SpatialMath';
import { PlayerAttackPhaseCode } from '../combat/PlayerCombatState';
import { PlayerActionKind, type IPlayerAction, type PlayerActionContext } from './IPlayerAction';
import type { PlayerDodgeAction } from './PlayerDodgeAction';

const _playerCombatFwd = new THREE.Vector3();

export class PlayerAttackAction implements IPlayerAction {
  public readonly kind = PlayerActionKind.Attack;

  constructor(private readonly dodgeAction: PlayerDodgeAction) {}

  private computeAttackTimeScale(attack: AttackDefinition): number {
    const totalDuration = attack.startup + attack.active + attack.recovery;
    const rawDuration =
      (attack.isHeavy
        ? PLAYER_CONFIG.combat.heavyClipRawFrames
        : PLAYER_CONFIG.combat.lightClipRawFrames) / 60;
    return totalDuration > 0 ? rawDuration / totalDuration : PLAYER_CONFIG.combat.fallbackTimeScale;
  }

  public start(ctx: PlayerActionContext, attack: AttackDefinition, comboStep: number): void {
    const state = ctx.combatState;
    state.setState('attack');
    state.currentAttack = attack;
    state.attackTimer = 0;
    state.setAttackPhase('startup');
    state.comboStep = comboStep;
    state.comboQueued = false;
    state.hasHitCurrentSwing = false;
    state.hasSpawnedSlashArc = false;

    state.stamina = Math.max(0, state.stamina - attack.staminaCost);
    state.staminaRegenDelay = PLAYER_CONFIG.combat.attackStaminaRegenDelay;

    const clipName = attack.animationClip || (attack.isHeavy ? 'attack_heavy' : 'attack_light');
    const timeScale = this.computeAttackTimeScale(attack);
    const action = ctx.animator.playFullBodyAction(
      clipName,
      0.08,
      THREE.LoopOnce,
      true,
      timeScale,
      comboStep > 1,
    );
    if (ctx.kinematicController && action.upper) {
      ctx.kinematicController.playAction(clipName, action.upper, {
        loop: THREE.LoopOnce,
        clampWhenFinished: true,
        timeScale,
        skipMixerFade: true,
      });
    }
  }

  public startMidAir(ctx: PlayerActionContext, attack: AttackDefinition): void {
    const state = ctx.combatState;
    if (state.isGrounded || state.isDrinking) return;

    state.isAirborneAttack = true;
    state.currentAttack = attack;
    state.attackTimer = 0;
    state.setAttackPhase('startup');
    state.comboStep = 0;
    state.comboQueued = false;
    state.hasHitCurrentSwing = false;
    state.hasSpawnedSlashArc = false;

    state.stamina = Math.max(0, state.stamina - attack.staminaCost);
    state.staminaRegenDelay = PLAYER_CONFIG.combat.attackStaminaRegenDelay;

    const clipName = attack.animationClip || (attack.isHeavy ? 'attack_heavy' : 'attack_light');
    const timeScale =
      this.computeAttackTimeScale(attack) * PLAYER_CONFIG.physics.airborneAttackTimeFactor;
    const upperAction = ctx.animator.playUpperBodyAction(
      clipName,
      0.08,
      THREE.LoopOnce,
      true,
      timeScale,
    );
    if (ctx.kinematicController && upperAction) {
      ctx.kinematicController.playAction(clipName, upperAction, {
        loop: THREE.LoopOnce,
        clampWhenFinished: true,
        timeScale,
        skipMixerFade: true,
      });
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
    if (!state.currentAttack) {
      state.setState('idle');
      return;
    }

    state.attackTimer += delta;

    if (state.attackPhaseCode === PlayerAttackPhaseCode.Recovery) {
      if (inputs.dodge && state.stamina > 0) {
        state.clearAttackState();
        this.dodgeAction.start(ctx, inputs, cameraYaw);
        return;
      }
      if (inputs.lightAttack && state.comboStep > 0 && state.comboStep < 3) {
        state.comboQueued = true;
      }
    }

    const { startup, active, recovery, forwardImpulse } = state.currentAttack;

    if (state.attackTimer < startup) {
      state.setAttackPhase('startup');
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
          delta * PLAYER_CONFIG.combat.startupLockLerpRate,
        );
      }
      const step = (delta / startup) * forwardImpulse * PLAYER_CONFIG.combat.startupImpulseRatio;
      forwardFromYawXZ(ctx.group.rotation.y, _playerCombatFwd);
      ctx.group.position.addScaledVector(_playerCombatFwd, step);
    } else if (state.attackTimer < startup + active) {
      if (state.attackPhaseCode !== PlayerAttackPhaseCode.Active) {
        state.setAttackPhase('active');
      }
      const step = (delta / active) * forwardImpulse * PLAYER_CONFIG.combat.activeImpulseRatio;
      forwardFromYawXZ(ctx.group.rotation.y, _playerCombatFwd);
      ctx.group.position.addScaledVector(_playerCombatFwd, step);
    } else if (state.attackTimer < startup + active + recovery) {
      state.setAttackPhase('recovery');
    } else {
      if (
        state.comboQueued &&
        state.comboStep === 1 &&
        state.stamina >= PLAYER_ATTACKS.light2.staminaCost
      ) {
        this.start(ctx, PLAYER_ATTACKS.light2, 2);
      } else if (
        state.comboQueued &&
        state.comboStep === 2 &&
        state.stamina >= PLAYER_ATTACKS.light3.staminaCost
      ) {
        this.start(ctx, PLAYER_ATTACKS.light3, 3);
      } else {
        state.setState('idle');
        state.clearAttackState();
        ctx.kinematicController?.reset();
        ctx.vfxSystem?.endBladeTrail('player');
        ctx.animator.playFullBodyAction('idle', 0.15);
      }
    }
  }
}
