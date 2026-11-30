import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import { BOSS_ATTACK_CONFIG } from '../../../config/bossAttackConfig';
import type { BossCharacter, BossDodgeDirection } from '../../BossCharacter';
import type { BossSubgoal, PlayerCombatSnapshot, RepositionIntent } from '../BossAI';

const _roarKnockbackDir = new THREE.Vector3();

export interface BossAttackControllerHost {
  readonly boss: BossCharacter;
  readonly goalStack: BossSubgoal[];
  readonly maxTurnRate: number;
  readonly adaptJumpDistanceToTarget: boolean;
  setActiveFrames(active: boolean): void;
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
  pushSubgoal(subgoal: BossSubgoal): void;
  popSubgoal(): BossSubgoal | undefined;
  getCurrentSubgoal(): BossSubgoal | null;
  clearGoalStack(): void;
  startAttack(attack: AttackDefinition): void;
  setPostComboCooldown(): void;
}

export interface IBossAttackStateController {
  enter(attack: AttackDefinition | null): void;
  update(
    dt: number,
    playerPos: THREE.Vector3,
    player: PlayerCombatSnapshot | undefined,
    arena: unknown,
    arenaRadius: number,
  ): void;
}

/**
 * Shared base handler for windup/active/recovery timing, combo chaining, and late-recovery evade checks.
 * Subclasses override `onWindup` for specialized kinematics (e.g. jump air-steering).
 */
export class BossMeleeAttackController implements IBossAttackStateController {
  protected readonly host: BossAttackControllerHost;
  protected readonly fullBodyExemptClips: ReadonlySet<string>;

  constructor(host: BossAttackControllerHost, fullBodyExemptClips: ReadonlySet<string>) {
    this.host = host;
    this.fullBodyExemptClips = fullBodyExemptClips;
  }

  public enter(_attack: AttackDefinition | null): void {
    this.host.setActiveFrames(false);
  }

  protected onWindup(
    _dt: number,
    _playerPos: THREE.Vector3,
    _attack: AttackDefinition,
  ): void {
    // Default melee windup has no extra airborne steering
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    player: PlayerCombatSnapshot | undefined,
    arena: unknown,
    arenaRadius: number,
  ): void {
    const b = this.host.boss;
    const attack = b.currentAttack;
    if (!attack) {
      b.state = 'idle';
      this.host.setActiveFrames(false);
      b.endAttackAction();
      return;
    }

    b.attackTimer += dt;
    const speedMod = this.host.getAttackPlaybackSpeed(attack);
    const startup = attack.startup / speedMod;
    const active = attack.active / speedMod;
    const recovery = attack.recovery / speedMod;

    if (b.attackTimer < startup) {
      b.state = 'windup';
      this.host.setActiveFrames(false);
      b.telegraphGlow = b.attackTimer / startup;
      this.onWindup(dt, playerPos, attack);
      return;
    }

    if (b.attackTimer < startup + active) {
      if (b.state !== 'active') {
        b.state = 'active';
      }
      b.telegraphGlow = 1.0;
      const isExempt = Boolean(attack.animationClip && this.fullBodyExemptClips.has(attack.animationClip));
      this.host.setActiveFrames(isExempt);
      return;
    }

    if (b.attackTimer < startup + active + recovery) {
      b.state = 'recovery';
      b.telegraphGlow = Math.max(0, 1.0 - (b.attackTimer - startup - active) / (recovery * 0.5));
      this.host.setActiveFrames(false);
      b.setTurnDirection?.(null);

      const recoveryElapsed = b.attackTimer - (startup + active);
      let willCheckCombo = false;
      const stack = this.host.goalStack;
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
        this.host.canTriggerRepositionJump()
      ) {
        this.host.triggerRepositionJump(playerPos, arena, arenaRadius, 'evade');
        return;
      }

      if (!willCheckCombo && recoveryElapsed >= recovery * 0.55) {
        b.beginRecoveryBlendToIdle?.(Math.max(0.25, recovery * 0.45));
      }
      return;
    }

    // Attack complete
    b.state = 'idle';
    b.stateTimer = 0;
    b.currentAttack = null;
    b.telegraphGlow = 0;
    this.host.setActiveFrames(false);
    b.setTurnDirection?.(null);

    const top = this.host.getCurrentSubgoal();
    if (top && top.type === 'ATTACK') {
      this.host.popSubgoal();
    }

    const nextGoal = this.host.getCurrentSubgoal();
    if (nextGoal && nextGoal.type === 'COMBO_CHECK') {
      const dist = b.distanceTo(playerPos);
      const maxDist = nextGoal.maxDistance ?? 4.2;
      if (dist <= maxDist) {
        this.host.popSubgoal();
        const followup = this.host.getCurrentSubgoal();
        if (
          followup &&
          followup.type === 'ATTACK' &&
          followup.attack &&
          (followup.attack.animationClip === 'attack_360' || this.host.isFacingTarget(playerPos, 0.55))
        ) {
          this.host.startAttack(followup.attack);
          return;
        }
      }
      this.host.clearGoalStack();
    }

    b.endAttackAction();
    if (this.host.goalStack.length === 0) {
      this.host.setPostComboCooldown();
    }
  }
}

/**
 * Dedicated controller for the Boss Run -> Slide Attack gap-closing combo.
 */
export class BossSlideAttackController extends BossMeleeAttackController {}

/**
 * Dedicated controller for the Boss Leaping Wrath (Run -> Jump Attack) with dynamic landing
 * adaptation and airborne steering window.
 */
export class BossJumpAttackController extends BossMeleeAttackController {
  private airSteerAccumRad = 0;

  constructor(host: BossAttackControllerHost, fullBodyExemptClips: ReadonlySet<string>) {
    super(host, fullBodyExemptClips);
  }

  public override enter(attack: AttackDefinition | null): void {
    super.enter(attack);
    this.airSteerAccumRad = 0;
  }

  protected override onWindup(dt: number, playerPos: THREE.Vector3, _attack: AttackDefinition): void {
    const b = this.host.boss;
    const kc = b.kinematicController;
    const frame = kc ? kc.currentFrame : Math.floor(b.attackTimer * 60) + 1;
    const jumpCfg = BOSS_ATTACK_CONFIG.jump;

    if (this.host.adaptJumpDistanceToTarget && frame <= jumpCfg.airSteerEndFrame) {
      const dist = b.distanceTo(playerPos);
      kc?.setJumpTargetDistance?.(dist - jumpCfg.landingOffsetFromTarget);
    }

    if (frame >= jumpCfg.airSteerStartFrame && frame <= jumpCfg.airSteerEndFrame) {
      const dx = playerPos.x - b.group.position.x;
      const dz = playerPos.z - b.group.position.z;
      const targetAngle = Math.atan2(-dx, -dz);
      let diff = targetAngle - b.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const maxBudget = THREE.MathUtils.degToRad(jumpCfg.airMaxSteerDeg);
      const remainingBudget = Math.max(0, maxBudget - Math.abs(this.airSteerAccumRad));
      if (remainingBudget > 1e-4 && Math.abs(diff) > 0.01) {
        const maxRate = THREE.MathUtils.degToRad(jumpCfg.airTurnRateDegPerSec);
        const stepMag = Math.min(Math.abs(diff), maxRate * dt, remainingBudget);
        const step = Math.sign(diff) * stepMag;
        b.group.rotation.y += step;
        this.airSteerAccumRad += step;
      }
    }
  }
}

/**
 * Dedicated zero-allocation controller for the Phase 2 Godfrey-style Battlecry roar,
 * synced blade ignition, radial shockwave VFX, and knockback signal emission.
 */
export class BossPhase2RoarController {
  private readonly host: BossAttackControllerHost;
  private readonly approachPreferredDist: number;

  constructor(host: BossAttackControllerHost, approachPreferredDist: number) {
    this.host = host;
    this.approachPreferredDist = approachPreferredDist;
  }

  public enter(): void {
    this.host.setActiveFrames(false);
  }

  public update(dt: number, playerPos?: THREE.Vector3): void {
    const b = this.host.boss;
    const roarCfg = BOSS_ATTACK_CONFIG.phase2Roar;
    b.stateTimer += dt;
    this.host.setActiveFrames(false);

    if (playerPos) {
      b.faceTarget(playerPos, this.host.maxTurnRate, dt);
    }
    b.telegraphGlow = Math.sin(b.stateTimer * 8.0) * 0.5 + 0.5;

    // Exact-frame roar shockwave trigger at frame 15 scaled by roar playback speed
    if (b.stateTimer >= roarCfg.roarBurstTimeSec && !b.hasTriggeredRoarShockwave) {
      b.hasTriggeredRoarShockwave = true;
      b.weapon?.enablePhase2LightningFlame();
      b.vfxSystem?.spawnRoarShockwave(b.position, roarCfg.maxRadius);
      if (typeof b.emitRoarShockwaveSignal === 'function') {
        b.emitRoarShockwaveSignal(b.position.x, b.position.y, b.position.z, roarCfg.maxRadius);
      } else {
        b.onRoarShockwave?.(b.position);
      }

      if (playerPos) {
        _roarKnockbackDir.subVectors(playerPos, b.position);
        _roarKnockbackDir.y = 0;
        const dist = _roarKnockbackDir.length();
        if (dist > 0.001) {
          _roarKnockbackDir.multiplyScalar(1 / dist);
        } else {
          _roarKnockbackDir.set(0, 0, 1);
        }
        if (dist <= roarCfg.maxRadius) {
          const falloff = 1.0 - Math.min(1.0, dist / roarCfg.maxRadius);
          const force =
            roarCfg.knockbackMaxForce *
            (roarCfg.knockbackMinFactor + roarCfg.knockbackFalloffWeight * falloff);
          if (typeof b.emitRoarKnockbackSignal === 'function') {
            b.emitRoarKnockbackSignal(_roarKnockbackDir.x, _roarKnockbackDir.z, force, dist);
          } else {
            b.onRoarKnockback?.(_roarKnockbackDir, force, dist);
          }
        }
      }
    }

    if (b.stateTimer >= roarCfg.recoveryBlendStartSec) {
      b.beginRecoveryBlendToIdle?.(roarCfg.recoveryBlendFadeSec);
    }

    if (b.stateTimer >= roarCfg.totalDurationSec) {
      b.state = 'idle';
      b.stateTimer = 0;
      b.telegraphGlow = 0;
      this.host.clearGoalStack();
      b.ai.attackCooldown = roarCfg.postRoarAttackCooldown;
      this.host.pushSubgoal({
        type: 'APPROACH',
        duration: BOSS_ATTACK_CONFIG.phase2.postRoarApproachDuration,
        timer: 0,
        preferredDistance: this.approachPreferredDist,
      });
      b.returnToLocomotion
        ? b.returnToLocomotion(roarCfg.exitBlendFadeSec)
        : b.playAction('idle', roarCfg.exitBlendFadeSec);
    }
  }
}
