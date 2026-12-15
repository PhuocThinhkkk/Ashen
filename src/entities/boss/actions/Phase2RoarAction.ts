import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import { BOSS_PHASE2_ROAR_CONFIG } from '../../../config/boss/actions';
import {
  BOSS_PHASE1_PACING_CONFIG,
  BOSS_PHASE2_PACING_CONFIG,
} from '../../../config/boss/bossPacing.config';
import type { PlayerCombatSnapshot } from '../BossAI';
import {
  BossActionPhase,
  type BossActionHost,
  type IBossAction,
} from './IBossAction';

/**
 * Pre-allocated State+Strategy action for the Godfrey-style Phase 2 Battlecry roar,
 * synced blade ignition, radial shockwave VFX, and knockback signal emission.
 */
export class Phase2RoarAction implements IBossAction {
  public readonly id = 'phase2Roar' as const;
  private phase: BossActionPhase = BossActionPhase.Inactive;
  private timer = 0;
  private hasTriggeredShockwave = false;
  private readonly knockbackDirScratch = new THREE.Vector3();

  public enter(host: BossActionHost, _attack: AttackDefinition | null): void {
    this.phase = BossActionPhase.Windup;
    this.timer = 0;
    this.hasTriggeredShockwave = false;
    host.boss.stateTimer = 0;
    host.boss.hasTriggeredRoarShockwave = false;
    host.setActiveFrames(false);
  }

  public exit(host: BossActionHost): void {
    this.phase = BossActionPhase.Inactive;
    this.timer = 0;
    host.setActiveFrames(false);
  }

  public canInterrupt(): boolean {
    return this.phase === BossActionPhase.Inactive || this.phase === BossActionPhase.Complete;
  }

  public update(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3 | undefined,
    _player: PlayerCombatSnapshot | undefined,
    _arena: unknown,
    _arenaRadius: number,
  ): void {
    const b = host.boss;
    const roarCfg = BOSS_PHASE2_ROAR_CONFIG;
    this.timer = b.stateTimer + dt;
    b.stateTimer = this.timer;
    host.setActiveFrames(false);

    if (playerPos) {
      b.faceTarget(playerPos, host.maxTurnRate, dt);
    }
    b.telegraphGlow = Math.sin(this.timer * 8.0) * 0.5 + 0.5;

    if (this.timer >= roarCfg.roarBurstTimeSec && !this.hasTriggeredShockwave) {
      this.phase = BossActionPhase.Active;
      this.hasTriggeredShockwave = true;
      b.hasTriggeredRoarShockwave = true;
      b.weapon?.enablePhase2LightningFlame();
      b.vfxSystem?.spawnRoarShockwave(b.position, roarCfg.maxRadius);
      if (typeof b.emitRoarShockwaveSignal === 'function') {
        b.emitRoarShockwaveSignal(b.position.x, b.position.y, b.position.z, roarCfg.maxRadius);
      } else {
        b.onRoarShockwave?.(b.position);
      }

      if (playerPos) {
        this.knockbackDirScratch.subVectors(playerPos, b.position);
        this.knockbackDirScratch.y = 0;
        const dist = this.knockbackDirScratch.length();
        if (dist > 0.001) {
          this.knockbackDirScratch.multiplyScalar(1 / dist);
        } else {
          this.knockbackDirScratch.set(0, 0, 1);
        }
        if (dist <= roarCfg.maxRadius) {
          const falloff = 1.0 - Math.min(1.0, dist / roarCfg.maxRadius);
          const force =
            roarCfg.knockbackMaxForce *
            (roarCfg.knockbackMinFactor + roarCfg.knockbackFalloffWeight * falloff);
          if (typeof b.emitRoarKnockbackSignal === 'function') {
            b.emitRoarKnockbackSignal(
              this.knockbackDirScratch.x,
              this.knockbackDirScratch.z,
              force,
              dist,
            );
          } else {
            b.onRoarKnockback?.(this.knockbackDirScratch, force, dist);
          }
        }
      }
    }

    if (this.timer >= roarCfg.recoveryBlendStartSec) {
      this.phase = BossActionPhase.Recovery;
      b.beginRecoveryBlendToIdle?.(roarCfg.recoveryBlendFadeSec);
    }

    if (this.timer >= roarCfg.totalDurationSec) {
      this.phase = BossActionPhase.Complete;
      b.state = 'idle';
      b.stateTimer = 0;
      b.telegraphGlow = 0;
      host.clearGoalStack();
      host.attackCooldown = roarCfg.postRoarAttackCooldown;
      host.pushSubgoal({
        type: 'APPROACH',
        duration: BOSS_PHASE2_PACING_CONFIG.postRoarApproachDuration,
        timer: 0,
        preferredDistance: BOSS_PHASE1_PACING_CONFIG.approachPreferredDist,
      });
      b.returnToLocomotion
        ? b.returnToLocomotion(roarCfg.exitBlendFadeSec)
        : b.playAction('idle', roarCfg.exitBlendFadeSec);
    }
  }
}
