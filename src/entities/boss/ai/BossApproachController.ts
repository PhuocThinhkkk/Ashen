import * as THREE from 'three';
import { BOSS_ATTACKS } from '../../../combat/FrameCombat';
import { BOSS_ATTACK_CONFIG } from '../../../config/bossAttackConfig';
import { forwardFromYawXZ } from '../../../math/SpatialMath';
import type { Arena } from '../../../world/Arena';
import type { BossCharacter } from '../../BossCharacter';
import { BOSS_CONFIG, type AISubgoal, type BossAI } from '../BossAI';

const _vFwd = new THREE.Vector3();

/**
 * Executes Malakhor's APPROACH subgoal: sprint/walk threshold selection, gap-closing
 * slide/jump triggers, mid-approach flank hops, and close-range arrival openers.
 */
export class BossApproachController {
  public update(
    ai: BossAI,
    b: BossCharacter,
    player: { position: THREE.Vector3; isHealing?: boolean },
    arena: Arena | undefined,
    arenaRadius: number,
    dt: number,
    activeSubgoal: AISubgoal,
  ): void {
    activeSubgoal.timer = (activeSubgoal.timer ?? 0) + dt;
    b.state = 'approach';
    b.faceTarget(player.position, ai.maxTurnRate, dt, true);

    const dist = b.distanceTo(player.position);
    const sprintThreshold = b.isPhase2
      ? BOSS_ATTACK_CONFIG.phase2.sprintThresholdDist
      : BOSS_CONFIG.runThresholdDist;
    const shouldSprint = dist > sprintThreshold;
    const speed = this.resolveApproachSpeed(b.isPhase2, shouldSprint);

    forwardFromYawXZ(b.group.rotation.y, _vFwd);
    b.group.position.addScaledVector(_vFwd, speed * dt);
    b.updateLocomotionWeights(dt, 0, shouldSprint ? 2.0 : 1.0);

    if (this.tryCommitRunningCombo(ai, b, player.position, dist, shouldSprint, activeSubgoal.timer)) {
      return;
    }

    if (this.tryMidApproachHop(ai, player.position, arena, arenaRadius, dist, dt, activeSubgoal.timer)) {
      return;
    }

    const prefDist = activeSubgoal.preferredDistance ?? BOSS_CONFIG.approachPreferredDist;
    const maxTime = activeSubgoal.duration ?? 2.2;
    if (dist <= prefDist || activeSubgoal.timer >= maxTime) {
      this.finishApproach(ai, b, player.position, dist, dt);
    }
  }

  private resolveApproachSpeed(isPhase2: boolean, shouldSprint: boolean): number {
    if (shouldSprint) {
      return isPhase2 ? BOSS_CONFIG.runSpeedPhase2 : BOSS_CONFIG.runSpeedPhase1;
    }
    return isPhase2 ? BOSS_CONFIG.approachSpeedPhase2 : BOSS_CONFIG.approachSpeedPhase1;
  }

  private tryCommitRunningCombo(
    ai: BossAI,
    b: BossCharacter,
    playerPos: THREE.Vector3,
    dist: number,
    shouldSprint: boolean,
    timer: number,
  ): boolean {
    if ((!shouldSprint && !b.isPhase2) || timer < 0.28 || !ai.isFacingTarget(playerPos, 0.48)) {
      return false;
    }
    if (
      dist <= BOSS_ATTACK_CONFIG.slide.approachMaxDist &&
      dist >= BOSS_ATTACK_CONFIG.slide.approachMinDist
    ) {
      ai.goalStack.pop();
      ai.startAttack(BOSS_ATTACKS.slide);
      return true;
    }
    if (
      dist <= BOSS_ATTACK_CONFIG.jump.approachMaxRange &&
      dist >= BOSS_ATTACK_CONFIG.jump.approachMinRange &&
      Math.random() < BOSS_ATTACK_CONFIG.jump.approachTriggerChance
    ) {
      ai.goalStack.pop();
      ai.startAttack(BOSS_ATTACKS.jump);
      return true;
    }
    return false;
  }

  private tryMidApproachHop(
    ai: BossAI,
    playerPos: THREE.Vector3,
    arena: Arena | undefined,
    arenaRadius: number,
    dist: number,
    dt: number,
    timer: number,
  ): boolean {
    if (
      dist < 4.5 ||
      dist > 6.4 ||
      timer < 0.55 ||
      !ai.canTriggerRepositionJump() ||
      !ai.hasPerformedAttackSinceJump ||
      Math.random() >= 0.18 * dt * 10
    ) {
      return false;
    }
    ai.triggerRepositionJump(
      playerPos,
      arena,
      arenaRadius,
      Math.random() < 0.6 ? 'engage' : 'circle',
    );
    return true;
  }

  private finishApproach(
    ai: BossAI,
    b: BossCharacter,
    playerPos: THREE.Vector3,
    dist: number,
    dt: number,
  ): void {
    ai.goalStack.pop();
    if (ai.goalStack.length > 0) return;

    if (!ai.isFacingTarget(playerPos, 0.42)) {
      if (ai.canTriggerRepositionJump() && ai.flankExposureTimer >= BOSS_CONFIG.repositionFlankDelay) {
        ai.triggerRepositionJump(playerPos, undefined, 25, 'escape_flank');
      } else if (b.isPhase2 && dist <= 3.8) {
        ai.startAttack(BOSS_ATTACKS.spin360);
      } else {
        b.state = 'idle';
        b.faceTarget(playerPos, ai.maxTurnRate, dt, false);
      }
      return;
    }

    if (dist > 3.85) {
      if (ai.canTriggerRepositionJump() && Math.random() < 0.35) {
        ai.triggerRepositionJump(playerPos, undefined, 25, 'engage');
      } else if (Math.random() < BOSS_ATTACK_CONFIG.slide.approachFinishWeight) {
        ai.startAttack(BOSS_ATTACKS.slide);
      } else {
        ai.startAttack(BOSS_ATTACKS.jump);
      }
      return;
    }

    const roll = Math.random();
    if (b.isPhase2 && roll < 0.25) {
      ai.startAttack(BOSS_ATTACKS.spin360);
    } else if (roll < 0.48) {
      ai.queueCombo(BOSS_ATTACKS.light, BOSS_ATTACKS.downward);
    } else if (roll < 0.70) {
      ai.startAttack(BOSS_ATTACKS.slide);
    } else if (roll < 0.85) {
      ai.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward);
    } else {
      ai.startAttack(BOSS_ATTACKS.downward);
    }
  }
}
