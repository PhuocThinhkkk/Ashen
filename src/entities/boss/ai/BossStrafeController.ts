import * as THREE from 'three';
import { BOSS_ATTACKS } from '../../../combat/FrameCombat';
import { selectCloseRangeOpener } from '../../../config/boss/bossOpenerWeights.config';
import { forwardFromYawXZ, rightFromYawXZ } from '../../../math/SpatialMath';
import type { Arena } from '../../../world/Arena';
import type { BossCharacter } from '../../BossCharacter';
import { BOSS_CONFIG, type AISubgoal, type BossAI, type RepositionIntent } from '../BossAI';

const _vFwd = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vStrafe = new THREE.Vector3();
const _vRayOrigin = new THREE.Vector3();
const _vFuturePos = new THREE.Vector3();
const _vMoveStep = new THREE.Vector3();

/**
 * Executes Malakhor's STRAFE_INSPECT subgoal: facing alignment, orbit radius hysteresis,
 * lateral wall/arena raycast check, proactive reposition hops, and strafe locomotion blending.
 */
export class BossStrafeController {
  private isRadialClosing = false;
  private isRadialBacking = false;
  private readonly raycaster = new THREE.Raycaster();

  public reset(): void {
    this.isRadialClosing = false;
    this.isRadialBacking = false;
  }

  public update(
    ai: BossAI,
    b: BossCharacter,
    player: { position: THREE.Vector3; isAttacking?: boolean; isHealing?: boolean },
    arena: Arena | undefined,
    arenaRadius: number,
    dt: number,
    activeSubgoal: AISubgoal,
  ): void {
    activeSubgoal.timer = (activeSubgoal.timer ?? 0) + dt;
    b.state = 'idle';

    const dist = b.distanceTo(player.position);
    if (
      ai.canTriggerRepositionJump() &&
      dist <= 5.5 &&
      ((!ai.isFacingTarget(player.position, 1.15) && player.isAttacking) ||
        ai.flankExposureTimer >= BOSS_CONFIG.repositionFlankDelay)
    ) {
      ai.triggerRepositionJump(player.position, arena, arenaRadius, 'escape_flank');
      return;
    }

    if (this.tryCloseRangeCounter(ai, b, player.position, dist, activeSubgoal.timer)) {
      return;
    }

    if (!ai.isFacingTarget(player.position, 0.70)) {
      this.handleUnalignedStrafe(ai, b, player.position, dist, dt);
      return;
    }

    b.faceTarget(player.position, ai.maxTurnRate, dt, true);

    const radialFactor = this.computeRadialFactor(dist, ai.preferredOrbitRadius);
    const currentStrafeDir: 1 | -1 = activeSubgoal.strafeDir ?? ai.strafeDir;
    const yaw = b.group.rotation.y;
    forwardFromYawXZ(yaw, _vFwd);
    rightFromYawXZ(yaw, _vRight);
    _vStrafe.copy(_vRight).multiplyScalar(currentStrafeDir);

    if (this.checkStrafeWall(b, _vStrafe, arena, arenaRadius)) {
      const inverted: 1 | -1 = currentStrafeDir === 1 ? -1 : 1;
      ai.strafeDir = inverted;
      activeSubgoal.strafeDir = inverted;
      _vStrafe.copy(_vRight).multiplyScalar(inverted);

      if (activeSubgoal.timer >= 0.70 && ai.canTriggerRepositionJump() && !player.isHealing) {
        ai.triggerRepositionJump(player.position, arena, arenaRadius, 'circle');
        return;
      }
    }

    if (
      activeSubgoal.timer >= 1.0 &&
      ai.canTriggerRepositionJump() &&
      ai.hasPerformedAttackSinceJump &&
      !player.isHealing &&
      dist <= 7.4
    ) {
      const intent: RepositionIntent = dist >= 4.2 && Math.random() < 0.45 ? 'engage' : 'circle';
      ai.triggerRepositionJump(player.position, arena, arenaRadius, intent);
      return;
    }

    const strafeSpeed = b.isPhase2 ? BOSS_CONFIG.strafeSpeedPhase2 : BOSS_CONFIG.strafeSpeedPhase1;
    _vMoveStep.copy(_vStrafe).multiplyScalar(strafeSpeed);
    if (radialFactor !== 0) {
      _vMoveStep.addScaledVector(_vFwd, radialFactor * (strafeSpeed * 0.65));
    }
    b.group.position.addScaledVector(_vMoveStep, dt);
    b.updateLocomotionWeights(dt, activeSubgoal.strafeDir ?? ai.strafeDir, radialFactor);

    const maxDuration = activeSubgoal.duration ?? 2.5;
    if (activeSubgoal.timer >= maxDuration || (ai.attackCooldown <= 0 && activeSubgoal.timer >= 1.5)) {
      ai.goalStack.pop();
    }
  }

  private tryCloseRangeCounter(
    ai: BossAI,
    b: BossCharacter,
    playerPos: THREE.Vector3,
    dist: number,
    timer: number,
  ): boolean {
    if (dist > 3.2 || timer < 0.5) return false;
    if (ai.isFacingTarget(playerPos, 0.42)) {
      ai.goalStack.pop();
      const opener = selectCloseRangeOpener(b.isPhase2, 'strafe');
      const followup = b.isPhase2 ? BOSS_ATTACKS.spin360 : BOSS_ATTACKS.downward;
      ai.queueCombo(opener, followup);
      return true;
    }
    if (b.isPhase2) {
      ai.goalStack.pop();
      ai.startAttack(BOSS_ATTACKS.spin360);
      return true;
    }
    return false;
  }

  private handleUnalignedStrafe(
    ai: BossAI,
    b: BossCharacter,
    playerPos: THREE.Vector3,
    dist: number,
    dt: number,
  ): void {
    b.faceTarget(playerPos, ai.maxTurnRate, dt, false);
    if (dist < BOSS_CONFIG.minCombatSpacing) {
      forwardFromYawXZ(b.group.rotation.y, _vFwd);
      const backSpeed = (b.isPhase2 ? BOSS_CONFIG.strafeSpeedPhase2 : BOSS_CONFIG.strafeSpeedPhase1) * 0.75;
      b.group.position.addScaledVector(_vFwd, -backSpeed * dt);
      b.updateLocomotionWeights(dt, 0, -0.8);
    } else {
      b.updateLocomotionWeights(dt, 0, 0);
    }
  }

  private computeRadialFactor(dist: number, preferred: number): number {
    if (dist > preferred + 0.55) {
      this.isRadialClosing = true;
      this.isRadialBacking = false;
    } else if (dist < preferred + 0.20) {
      this.isRadialClosing = false;
    }
    if (dist < preferred - 0.55) {
      this.isRadialBacking = true;
      this.isRadialClosing = false;
    } else if (dist > preferred - 0.20) {
      this.isRadialBacking = false;
    }
    if (this.isRadialClosing) return Math.min(1.0, (dist - preferred) * 0.7);
    if (this.isRadialBacking) return -Math.min(1.0, (preferred - dist) * 0.7);
    return 0;
  }

  private checkStrafeWall(
    b: BossCharacter,
    strafeDir: THREE.Vector3,
    arena: Arena | undefined,
    arenaRadius: number,
  ): boolean {
    _vRayOrigin.set(b.group.position.x, 1.0, b.group.position.z);
    this.raycaster.set(_vRayOrigin, strafeDir);
    this.raycaster.far = 2.0;

    const obstacles = arena?.getCollisionObstacles ? arena.getCollisionObstacles() : [];
    if (obstacles.length > 0) {
      const hits = this.raycaster.intersectObjects(obstacles, false);
      if (hits.length > 0 && hits[0].distance <= 2.0) return true;
    }

    _vFuturePos.copy(b.group.position).addScaledVector(strafeDir, 2.0);
    return _vFuturePos.length() >= arenaRadius - b.radius - 0.5;
  }
}
