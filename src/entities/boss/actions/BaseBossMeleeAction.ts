import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import type { BossMeleeActionConfig, BossMeleeActionId } from '../../../config/boss/actions/types';
import type { PlayerCombatSnapshot } from '../BossAI';
import {
  BossActionPhase,
  FULL_BODY_EXEMPT_CLIPS,
  type BossActionHost,
  type IBossAction,
} from './IBossAction';

/**
 * Shallow 1-level Template Method base class for boss melee attacks.
 * Owns windup/active/recovery phase transitions, telegraph glow, combo followups,
 * and late-recovery evade checks with identical monomorphic field layout across subclasses.
 */
export abstract class BaseBossMeleeAction implements IBossAction {
  public readonly id: BossMeleeActionId;
  public readonly config: BossMeleeActionConfig;
  protected readonly fullBodyExemptClips: ReadonlySet<string>;
  protected phase: BossActionPhase;
  protected timer: number;
  protected hasHitCurrentSwing: boolean;
  protected hasSpawnedSlashArc: boolean;

  constructor(
    config: BossMeleeActionConfig,
    fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS,
  ) {
    this.id = config.id;
    this.config = config;
    this.fullBodyExemptClips = fullBodyExemptClips;
    this.phase = BossActionPhase.Inactive;
    this.timer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
  }

  public enter(host: BossActionHost, _attack: AttackDefinition | null): void {
    this.phase = BossActionPhase.Windup;
    this.timer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    host.setActiveFrames(false);
  }

  public exit(host: BossActionHost): void {
    this.phase = BossActionPhase.Inactive;
    this.timer = 0;
    host.setActiveFrames(false);
  }

  public canInterrupt(): boolean {
    return (
      this.phase === BossActionPhase.Inactive ||
      this.phase === BossActionPhase.Recovery ||
      this.phase === BossActionPhase.Complete
    );
  }

  protected onWindup(
    _host: BossActionHost,
    _dt: number,
    _playerPos: THREE.Vector3,
    _attack: AttackDefinition,
  ): void {
    // Subclasses override for specialized windup kinematics (e.g. jump air steering)
  }

  protected onActive(
    _host: BossActionHost,
    _dt: number,
    _playerPos: THREE.Vector3,
    _attack: AttackDefinition,
  ): void {
    // Optional per-frame active hook
  }

  protected onComplete(_host: BossActionHost): void {
    // Optional completion cleanup
  }

  public update(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3 | undefined,
    player: PlayerCombatSnapshot | undefined,
    arena: unknown,
    arenaRadius: number,
  ): void {
    const b = host.boss;
    const attack = b.currentAttack ?? this.config;
    if (!b.currentAttack || !playerPos) {
      b.state = 'idle';
      this.phase = BossActionPhase.Complete;
      host.setActiveFrames(false);
      b.endAttackAction();
      return;
    }

    this.timer = b.attackTimer + dt;
    b.attackTimer = this.timer;

    const speedMod = host.getAttackPlaybackSpeed(attack);
    const startup = attack.startup / speedMod;
    const active = attack.active / speedMod;
    const recovery = attack.recovery / speedMod;

    if (this.timer < startup) {
      this.phase = BossActionPhase.Windup;
      b.state = 'windup';
      host.setActiveFrames(false);
      b.telegraphGlow = this.timer / startup;
      this.onWindup(host, dt, playerPos, attack);
      return;
    }

    if (this.timer < startup + active) {
      this.phase = BossActionPhase.Active;
      if (b.state !== 'active') {
        b.state = 'active';
      }
      b.telegraphGlow = 1.0;
      const isExempt = Boolean(
        attack.animationClip && this.fullBodyExemptClips.has(attack.animationClip),
      );
      host.setActiveFrames(isExempt);
      this.onActive(host, dt, playerPos, attack);
      return;
    }

    if (this.timer < startup + active + recovery) {
      this.phase = BossActionPhase.Recovery;
      b.state = 'recovery';
      b.telegraphGlow = Math.max(
        0,
        1.0 - (this.timer - startup - active) / (recovery * 0.5),
      );
      host.setActiveFrames(false);
      b.setTurnDirection?.(null);

      const recoveryElapsed = this.timer - (startup + active);
      let willCheckCombo = false;
      const stack = host.goalStack;
      for (let i = 0; i < stack.length; i++) {
        if (stack[i].type === 'COMBO_CHECK') {
          willCheckCombo = true;
          break;
        }
      }

      if (
        !willCheckCombo &&
        recoveryElapsed >= recovery * 0.55 &&
        player?.isAttacking &&
        b.distanceTo(playerPos) <= 2.85 &&
        host.canTriggerRepositionJump()
      ) {
        host.triggerRepositionJump(playerPos, arena, arenaRadius, 'evade');
        return;
      }

      if (!willCheckCombo && recoveryElapsed >= recovery * 0.55) {
        b.beginRecoveryBlendToIdle?.(Math.max(0.25, recovery * 0.45));
      }
      return;
    }

    // Attack complete
    this.phase = BossActionPhase.Complete;
    b.state = 'idle';
    b.stateTimer = 0;
    b.currentAttack = null;
    b.telegraphGlow = 0;
    host.setActiveFrames(false);
    b.setTurnDirection?.(null);
    this.onComplete(host);

    const top = host.getCurrentSubgoal();
    if (top && top.type === 'ATTACK') {
      host.popSubgoal();
    }

    const nextGoal = host.getCurrentSubgoal();
    if (nextGoal && nextGoal.type === 'COMBO_CHECK') {
      const dist = b.distanceTo(playerPos);
      const maxDist = nextGoal.maxDistance ?? 4.2;
      if (dist <= maxDist) {
        host.popSubgoal();
        const followup = host.getCurrentSubgoal();
        if (
          followup &&
          followup.type === 'ATTACK' &&
          followup.attack &&
          (followup.attack.animationClip === 'attack_360' || host.isFacingTarget(playerPos, 0.55))
        ) {
          host.startAttack(followup.attack);
          return;
        }
      }
      host.clearGoalStack();
    }

    b.endAttackAction();
    if (host.goalStack.length === 0) {
      host.setPostComboCooldown();
    }
  }
}
