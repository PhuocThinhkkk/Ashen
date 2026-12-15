import * as THREE from 'three';

const TWO_PI = Math.PI * 2;

/**
 * Wraps an angle in radians into the canonical [-PI, PI] shortest-arc range.
 */
export function wrapAngleRad(angle: number): number {
  let diff = (angle + Math.PI) % TWO_PI;
  if (diff < 0) diff += TWO_PI;
  return diff - Math.PI;
}

/**
 * Computes the Three.js Y-axis yaw (-Z forward convention) from (fromX, fromZ) to (toX, toZ).
 */
export function yawToTargetXZ(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/**
 * Computes the Three.js Y-axis yaw corresponding to an XZ direction vector (dx, dz).
 */
export function yawFromDirectionXZ(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/**
 * Advances `currentYaw` toward `targetYaw` along the shortest arc by at most `maxStepRad`.
 */
export function rotateYawTowards(
  currentYaw: number,
  targetYaw: number,
  maxStepRad: number,
): number {
  const diff = wrapAngleRad(targetYaw - currentYaw);
  if (Math.abs(diff) <= maxStepRad) return targetYaw;
  return currentYaw + Math.sign(diff) * maxStepRad;
}

/**
 * Smoothly interpolates `currentYaw` toward `targetYaw` along the shortest arc by clamped `alpha`.
 */
export function lerpYawTowards(currentYaw: number, targetYaw: number, alpha: number): number {
  const diff = wrapAngleRad(targetYaw - currentYaw);
  return currentYaw + diff * Math.min(1.0, alpha);
}

/**
 * Writes the normalized XZ forward basis vector (-Z at yaw = 0) into `out`.
 */
export function forwardFromYawXZ(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
}

/**
 * Writes the normalized XZ right basis vector (+X at yaw = 0) into `out`.
 */
export function rightFromYawXZ(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
}

/**
 * Projects 2D stick/WASD movement `(moveX, moveY)` into XZ world direction relative to `cameraYaw`.
 */
export function cameraMoveXZ(
  moveX: number,
  moveY: number,
  cameraYaw: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const sinYaw = Math.sin(cameraYaw);
  const cosYaw = Math.cos(cameraYaw);
  const fwdX = -sinYaw;
  const fwdZ = -cosYaw;
  const rightX = cosYaw;
  const rightZ = -sinYaw;
  return out.set(moveX * rightX - moveY * fwdX, 0, moveX * rightZ - moveY * fwdZ);
}

/**
 * Clamps a 3D position in-place inside a circular XZ radius centered at the origin.
 */
export function clampCircleXZ(pos: THREE.Vector3, maxRadius: number): boolean {
  const distSq = pos.x * pos.x + pos.z * pos.z;
  if (distSq > maxRadius * maxRadius) {
    const dist = Math.sqrt(distSq);
    pos.x = (pos.x / dist) * maxRadius;
    pos.z = (pos.z / dist) * maxRadius;
    return true;
  }
  return false;
}

/**
 * Frame-rate-independent exponential smoothing alpha for `lerp(current, target, alpha)`.
 */
export function expAlpha(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/**
 * Resolves soft XZ capsule overlap by pushing `moverPos` outward from `anchorPos`.
 */
export function separateEntitiesXZ(
  moverPos: THREE.Vector3,
  moverRadius: number,
  anchorPos: THREE.Vector3,
  anchorRadius: number,
): void {
  const sepX = moverPos.x - anchorPos.x;
  const sepZ = moverPos.z - anchorPos.z;
  const sepDistSq = sepX * sepX + sepZ * sepZ;
  const minDist = moverRadius + anchorRadius;
  if (sepDistSq < minDist * minDist && sepDistSq > 0.0001) {
    const sepDist = Math.sqrt(sepDistSq);
    const push = minDist - sepDist;
    moverPos.x += (sepX / sepDist) * push;
    moverPos.z += (sepZ / sepDist) * push;
  }
}
