import * as THREE from 'three';
import type { BossDodgeDirection } from '../../BossCharacter';
import type { RepositionIntent } from '../BossAI';
import {
  forwardFromYawXZ,
  rightFromYawXZ,
  yawToTargetXZ,
} from '../../../math/SpatialMath';

const _toPlayer = new THREE.Vector3();
const _fwdToPlayer = new THREE.Vector3();
const _rightToPlayer = new THREE.Vector3();
const _bossRight = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _midPos = new THREE.Vector3();
const _endPos = new THREE.Vector3();

interface JumpDirectionCandidate {
  dir: BossDodgeDirection;
  worldMoveDir: THREE.Vector3;
  distance: number;
  baseScore: number;
}

const _candidates: readonly JumpDirectionCandidate[] = [
  { dir: 'back', worldMoveDir: new THREE.Vector3(), distance: 0, baseScore: 0 },
  { dir: 'left', worldMoveDir: new THREE.Vector3(), distance: 0, baseScore: 0 },
  { dir: 'right', worldMoveDir: new THREE.Vector3(), distance: 0, baseScore: 0 },
  { dir: 'front', worldMoveDir: new THREE.Vector3(), distance: 0, baseScore: 0 },
];

export interface SmartJumpDirectionResult {
  dir: BossDodgeDirection;
  worldMoveDir: THREE.Vector3;
  distance: number;
}

const _smartJumpResult: SmartJumpDirectionResult = {
  dir: 'front',
  worldMoveDir: new THREE.Vector3(0, 0, -1),
  distance: 4.0,
};

/**
 * Zero-allocation arena spatial helper for boss strafing obstacle checks
 * and 4-directional tactical jump scoring.
 */
export class BossArenaNavHelper {
  public static selectSmartJumpDirection(
    bossPos: THREE.Vector3,
    bossYaw: number,
    bossRadius: number,
    playerPos: THREE.Vector3,
    repositionDistances: Record<BossDodgeDirection, number>,
    raycaster: THREE.Raycaster,
    arena: any,
    arenaRadius: number,
    intent: RepositionIntent,
    sideChoice: 1 | -1,
  ): SmartJumpDirectionResult {
    _toPlayer.subVectors(playerPos, bossPos);
    _toPlayer.y = 0;
    const dist = _toPlayer.length();
    const targetYaw = dist > 1e-4 ? yawToTargetXZ(bossPos.x, bossPos.z, playerPos.x, playerPos.z) : bossYaw;

    forwardFromYawXZ(targetYaw, _fwdToPlayer);
    rightFromYawXZ(targetYaw, _rightToPlayer);

    const safeMaxR = arenaRadius - bossRadius - 0.6;
    const obstacles: THREE.Object3D[] = arena?.getCollisionObstacles ? arena.getCollisionObstacles() : [];

    rightFromYawXZ(bossYaw, _bossRight);
    const playerSideDot =
      dist > 1e-4 ? (_toPlayer.x / dist) * _bossRight.x + (_toPlayer.z / dist) * _bossRight.z : 0;

    // Populate pre-allocated candidate slots in place
    // 0: back
    const candBack = _candidates[0];
    candBack.worldMoveDir.copy(_fwdToPlayer).negate();
    candBack.distance = repositionDistances.back;
    candBack.baseScore =
      intent === 'evade' ? 1.0 : intent === 'escape_flank' ? 0.78 : intent === 'circle' ? 0.30 : 0.15;

    // 1: left
    const candLeft = _candidates[1];
    candLeft.worldMoveDir
      .copy(_rightToPlayer)
      .multiplyScalar(-1)
      .addScaledVector(_fwdToPlayer, intent === 'circle' || intent === 'engage' ? 0.36 : -0.32)
      .normalize();
    candLeft.distance = repositionDistances.left;
    candLeft.baseScore =
      intent === 'circle'
        ? sideChoice === -1
          ? 1.0
          : 0.85
        : intent === 'escape_flank'
          ? playerSideDot > 0
            ? 1.0
            : 0.82
          : intent === 'evade'
            ? 0.84
            : 0.82;

    // 2: right
    const candRight = _candidates[2];
    candRight.worldMoveDir
      .copy(_rightToPlayer)
      .addScaledVector(_fwdToPlayer, intent === 'circle' || intent === 'engage' ? 0.36 : -0.32)
      .normalize();
    candRight.distance = repositionDistances.right;
    candRight.baseScore =
      intent === 'circle'
        ? sideChoice === 1
          ? 1.0
          : 0.85
        : intent === 'escape_flank'
          ? playerSideDot < 0
            ? 1.0
            : 0.82
          : intent === 'evade'
            ? 0.84
            : 0.82;

    // 3: front
    const candFront = _candidates[3];
    if (intent === 'engage' && dist > 3.6) {
      candFront.worldMoveDir.copy(_fwdToPlayer);
      candFront.distance = Math.min(repositionDistances.front, Math.max(2.4, dist - 2.05));
    } else {
      candFront.worldMoveDir
        .copy(_fwdToPlayer)
        .addScaledVector(_rightToPlayer, sideChoice * 0.48)
        .normalize();
      candFront.distance = repositionDistances.front;
    }
    candFront.baseScore =
      intent === 'engage'
        ? dist > 3.6
          ? 1.0
          : 0.45
        : intent === 'circle'
          ? dist > 4.4
            ? 0.65
            : 0.25
          : intent === 'escape_flank'
            ? 0.65
            : 0.40;

    _rayOrigin.set(bossPos.x, 1.0, bossPos.z);

    let bestClearIndex = -1;
    let bestClearScore = -Infinity;
    let bestFallbackIndex = -1;
    let bestFallbackClearance = -Infinity;
    let bestFallbackDist = 2.0;

    for (let i = 0; i < _candidates.length; i++) {
      const cand = _candidates[i];
      _midPos.copy(bossPos).addScaledVector(cand.worldMoveDir, cand.distance * 0.5);
      _endPos.copy(bossPos).addScaledVector(cand.worldMoveDir, cand.distance);

      let isClear = _midPos.length() <= safeMaxR && _endPos.length() <= safeMaxR;
      let obstacleDist = Math.max(0, safeMaxR - bossPos.length());

      if (obstacles.length > 0) {
        raycaster.set(_rayOrigin, cand.worldMoveDir);
        raycaster.far = cand.distance + bossRadius + 0.6;
        const hits = raycaster.intersectObjects(obstacles, false);
        if (hits.length > 0 && hits[0].distance <= cand.distance + bossRadius + 0.5) {
          isClear = false;
          obstacleDist = Math.min(obstacleDist, Math.max(0, hits[0].distance - bossRadius - 0.5));
        }
      }

      if (isClear) {
        const opennessBonus = Math.max(0, safeMaxR - _endPos.length()) * 0.03;
        const score = cand.baseScore + opennessBonus;
        if (score > bestClearScore) {
          bestClearScore = score;
          bestClearIndex = i;
        }
      } else if (obstacleDist > bestFallbackClearance) {
        bestFallbackClearance = obstacleDist;
        bestFallbackIndex = i;
        bestFallbackDist = Math.max(1.5, obstacleDist);
      }
    }

    if (bestClearIndex !== -1) {
      const chosen = _candidates[bestClearIndex];
      _smartJumpResult.dir = chosen.dir;
      _smartJumpResult.worldMoveDir.copy(chosen.worldMoveDir);
      _smartJumpResult.distance = chosen.distance;
      return _smartJumpResult;
    }

    if (bestFallbackIndex !== -1) {
      const chosen = _candidates[bestFallbackIndex];
      _smartJumpResult.dir = chosen.dir;
      _smartJumpResult.worldMoveDir.copy(chosen.worldMoveDir);
      _smartJumpResult.distance = bestFallbackDist;
      return _smartJumpResult;
    }

    _smartJumpResult.dir = 'front';
    _smartJumpResult.worldMoveDir.copy(_fwdToPlayer);
    _smartJumpResult.distance = 2.0;
    return _smartJumpResult;
  }
}
