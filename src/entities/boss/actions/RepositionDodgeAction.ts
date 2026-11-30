import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import {
  BOSS_MELEE_ACTION_CONFIGS,
  BOSS_REPOSITION_DODGE_CONFIG,
  type BossDodgeDirection,
} from '../../../config/boss/actions';
import { BOSS_PHASE1_PACING_CONFIG } from '../../../config/boss/bossPacing.config';
import type { PlayerCombatSnapshot, RepositionIntent } from '../BossAI';
import {
  BossActionPhase,
  type BossActionHost,
  type IBossAction,
} from './IBossAction';

/**
 * Pre-allocated State+Strategy action for Malenia-style directional jump repositions.
 * Encapsulates launch selection, phase-based yaw tracking, arena clamping, and landing followups.
 */
export class RepositionDodgeAction implements IBossAction {
  public readonly id = 'repositionDodge' as const;
  private phase: BossActionPhase = BossActionPhase.Inactive;
  private dodgeDir: BossDodgeDirection = 'back';
  private intent: RepositionIntent = 'evade';
  private timer = 0;
  private duration = 1.25;
  private readonly launchFwdScratch = new THREE.Vector3();
  private readonly launchRightScratch = new THREE.Vector3();

  public get currentTimer(): number {
    return this.timer;
  }

  public get currentDuration(): number {
    return this.duration;
  }

  public get activeDirection(): BossDodgeDirection {
    return this.dodgeDir;
  }

  public get activeIntent(): RepositionIntent {
    return this.intent;
  }

  public enter(host: BossActionHost, _attack: AttackDefinition | null): void {
    this.phase = BossActionPhase.Windup;
    this.timer = 0;
    host.setActiveFrames(false);
  }

  public launch(
    host: BossActionHost,
    playerPos: THREE.Vector3,
    arena: unknown,
    arenaRadius: number,
    intent: RepositionIntent,
    forcedDir?: BossDodgeDirection,
  ): BossDodgeDirection {
    const b = host.boss;
    const cfg = BOSS_REPOSITION_DODGE_CONFIG;
    const selection = host.selectSmartJumpDirection(playerPos, arena, arenaRadius, intent);
    const chosenDir = forcedDir ?? selection.dir;

    let worldMoveDir = selection.worldMoveDir;
    let jumpDist = selection.distance;
    if (forcedDir && forcedDir !== selection.dir) {
      const yaw = b.group.rotation.y;
      this.launchFwdScratch.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
      this.launchRightScratch.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
      if (forcedDir === 'front') worldMoveDir = this.launchFwdScratch;
      else if (forcedDir === 'back') worldMoveDir = this.launchFwdScratch.negate();
      else if (forcedDir === 'left') worldMoveDir = this.launchRightScratch.negate();
      else worldMoveDir = this.launchRightScratch;
      jumpDist = cfg.distances[forcedDir];
    }

    const timeScale = cfg.timeScales[chosenDir] ?? 0.45;
    const jumpHeight = cfg.jumpHeights[chosenDir] ?? 0.60;

    host.clearGoalStack();
    host.setActiveFrames(false);
    host.flankExposureTimer = 0;
    host.setLastJumpResult(intent);
    host.repositionCooldown = b.isPhase2 ? cfg.cooldownPhase2 : cfg.cooldownPhase1;

    this.dodgeDir = chosenDir;
    this.intent = intent;
    this.timer = 0;
    this.phase = BossActionPhase.Windup;

    const animDur =
      (b as any).startRepositionJump?.(chosenDir, worldMoveDir, jumpDist, jumpHeight, timeScale) ?? 1.4;
    this.duration = Math.max(0.85, animDur);

    host.pushSubgoal({
      type: 'REPOSITION_JUMP',
      dodgeDir: chosenDir,
      intent,
      duration: this.duration,
      timer: 0,
    });
    return chosenDir;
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

  public update(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3 | undefined,
    _player: PlayerCombatSnapshot | undefined,
    _arena: unknown,
    arenaRadius: number,
  ): void {
    if (!playerPos) return;
    const b = host.boss;
    const cfg = BOSS_REPOSITION_DODGE_CONFIG;
    this.timer += dt;
    const subgoal = host.getCurrentSubgoal();
    if (subgoal && subgoal.type === 'REPOSITION_JUMP') {
      subgoal.timer = this.timer;
    }

    const kinPhase = b.kinematicController?.currentPhase ?? 'Airborne';
    if (kinPhase === 'Windup') this.phase = BossActionPhase.Windup;
    else if (kinPhase === 'Airborne') this.phase = BossActionPhase.Active;
    else this.phase = BossActionPhase.Recovery;

    const turnRateDeg =
      kinPhase === 'Windup'
        ? cfg.windupTurnRateDegPerSec
        : kinPhase === 'Airborne'
          ? cfg.airTurnRateDegPerSec
          : cfg.recoveryTurnRateDegPerSec;

    const dx = playerPos.x - b.group.position.x;
    const dz = playerPos.z - b.group.position.z;
    const targetAngle = Math.atan2(-dx, -dz);
    let diff = targetAngle - b.group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const maxStep = THREE.MathUtils.degToRad(turnRateDeg) * dt;
    if (Math.abs(diff) > 0.01) {
      b.group.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), maxStep);
    }

    const maxR = arenaRadius - (b.radius ?? 1.1) - 0.5;
    const dSq = b.group.position.x * b.group.position.x + b.group.position.z * b.group.position.z;
    if (dSq > maxR * maxR) {
      const len = Math.sqrt(dSq);
      b.group.position.x = (b.group.position.x / len) * maxR;
      b.group.position.z = (b.group.position.z / len) * maxR;
    }

    const isFinished =
      typeof (b as any).isRepositionJumpFinished === 'function'
        ? (b as any).isRepositionJumpFinished() || this.timer >= 3.0
        : this.timer >= this.duration;

    if (isFinished) {
      this.phase = BossActionPhase.Complete;
      b.group.position.y = 0;
      host.clearGoalStack();
      const dist = b.distanceTo(playerPos);
      const isFacing = host.isFacingTarget(playerPos, 0.72);
      const shouldSurpriseCounter =
        isFacing &&
        dist <= 4.1 &&
        (this.intent === 'engage' ||
          (this.intent === 'circle' && Math.random() < (b.isPhase2 ? 0.65 : 0.5)) ||
          (this.intent === 'evade' && Math.random() < (b.isPhase2 ? 0.55 : 0.35)));

      if (shouldSurpriseCounter) {
        const r = Math.random();
        if (b.isPhase2 && dist <= 3.6 && r < 0.3) {
          host.startAttack(BOSS_MELEE_ACTION_CONFIGS.spin360);
        } else if (r < 0.72) {
          host.queueCombo(BOSS_MELEE_ACTION_CONFIGS.light, BOSS_MELEE_ACTION_CONFIGS.downward);
        } else {
          host.startAttack(BOSS_MELEE_ACTION_CONFIGS.light);
        }
        return;
      }

      if ((b as any).returnToLocomotion) {
        (b as any).returnToLocomotion(0.18);
      } else {
        b.endAttackAction?.(0.18);
      }
      b.state = 'idle';
      host.attackCooldown = 0.75 + Math.random() * 0.85;
      if (dist > 7.5 && this.intent === 'engage') {
        host.pushSubgoal({
          type: 'APPROACH',
          duration: 2.5,
          timer: 0,
          preferredDistance: BOSS_PHASE1_PACING_CONFIG.approachPreferredDist,
        });
      } else {
        host.pushSubgoal({
          type: 'STRAFE_INSPECT',
          duration: 1.4 + Math.random() * 0.9,
          timer: 0,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
        });
      }
    }
  }
}
