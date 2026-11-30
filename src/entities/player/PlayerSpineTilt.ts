import * as THREE from 'three';

const _groupWorldQuat = new THREE.Quaternion();
const _hipsWorldQuat = new THREE.Quaternion();
const _hipsRelQuat = new THREE.Quaternion();
const _hipsFwdLocal = new THREE.Vector3();
const _wantFwdWorld = new THREE.Vector3();
const _yawCorrWorld = new THREE.Quaternion();
const _corrInParent = new THREE.Quaternion();
const _charRightWorld = new THREE.Vector3();
const _parentWorldQuat = new THREE.Quaternion();
const _axisInParent = new THREE.Vector3();
const _tiltQuat = new THREE.Quaternion();

/**
 * Calculates and applies procedural target-lock downward pitch tilt across spine bones.
 * Must run AFTER mixer.update() in late-update so AnimationMixer does not overwrite it.
 */
export function updateSpinePitchTilt(
  delta: number,
  lockedTargetPos: THREE.Vector3 | null,
  isAirborne: boolean,
  playerPos: THREE.Vector3,
  currentTiltAngle: number,
  spineBones: THREE.Object3D[],
  modelScene: THREE.Group | null,
  handBone: THREE.Object3D | null,
  compensateLowerBodyYaw = false,
): number {
  let targetPitch = 0;

  if (isAirborne && lockedTargetPos && playerPos.y > 0.05) {
    // Aim from player chest (~1.35m) toward locked target center (~1.25m)
    const deltaY = playerPos.y + 1.35 - (lockedTargetPos.y + 1.25);
    const horizontalDist = Math.hypot(
      playerPos.x - lockedTargetPos.x,
      playerPos.z - lockedTargetPos.z,
    );
    if (deltaY > 0) {
      const rawAngle = Math.atan2(deltaY, Math.max(0.1, horizontalDist));
      // Clamp pitch to [0, 30 degrees / 0.52 rad]
      targetPitch = THREE.MathUtils.clamp(rawAngle, 0, 0.52);
    }
  }

  // Smoothly interpolate tilt angle in and out
  let newTilt = THREE.MathUtils.lerp(
    currentTiltAngle,
    targetPitch,
    Math.min(1.0, delta * 12.0),
  );
  if (newTilt < 0.0005) {
    newTilt = 0;
  }

  // When an upper-body attack overrides jumping lower-body, the jumping clip rotates Hips ~70-110 deg
  // around Y; counter-yaw Spine[0] back to align the torso forward axis with character forward (-Z)
  if (compensateLowerBodyYaw && spineBones.length > 0 && spineBones[0].parent && modelScene?.parent) {
    const groupObj = modelScene.parent;
    groupObj.updateMatrixWorld(true);
    groupObj.getWorldQuaternion(_groupWorldQuat);

    const hips = spineBones[0].parent;
    hips.updateMatrixWorld(true);
    hips.getWorldQuaternion(_hipsWorldQuat);

    // Mixamo rig local forward is +Z (rotated PI on modelScene to face world -Z)
    _hipsRelQuat.copy(_groupWorldQuat).invert().multiply(_hipsWorldQuat);
    _hipsFwdLocal.set(0, 0, 1).applyQuaternion(_hipsRelQuat);
    _hipsFwdLocal.y = 0;
    if (_hipsFwdLocal.lengthSq() > 1e-6) {
      _hipsFwdLocal.normalize();
      _hipsFwdLocal.applyQuaternion(_groupWorldQuat).normalize();
      _wantFwdWorld.set(0, 0, -1).applyQuaternion(_groupWorldQuat).normalize();
      _yawCorrWorld.setFromUnitVectors(_hipsFwdLocal, _wantFwdWorld);
      _corrInParent.copy(_hipsWorldQuat).invert().multiply(_yawCorrWorld).multiply(_hipsWorldQuat);
      spineBones[0].quaternion.premultiply(_corrInParent);
      spineBones[0].updateMatrixWorld(true);
    }
  }

  // Distribute pitch forward around character right axis in each spine bone's parent frame
  if (newTilt > 0 && spineBones.length > 0) {
    const anglePerBone = newTilt / spineBones.length;
    _charRightWorld.set(1, 0, 0);
    if (modelScene?.parent) {
      modelScene.parent.updateMatrixWorld(true);
      modelScene.parent.getWorldQuaternion(_groupWorldQuat);
      _charRightWorld.applyQuaternion(_groupWorldQuat).normalize();
    }

    for (let i = 0; i < spineBones.length; i++) {
      const bone = spineBones[i];
      if (bone.parent) {
        bone.parent.updateMatrixWorld(true);
        bone.parent.getWorldQuaternion(_parentWorldQuat);
        _axisInParent.copy(_charRightWorld).applyQuaternion(_parentWorldQuat.invert()).normalize();
      } else {
        _axisInParent.copy(_charRightWorld);
      }
      _tiltQuat.setFromAxisAngle(_axisInParent, -anglePerBone);
      bone.quaternion.premultiply(_tiltQuat);
      bone.updateMatrixWorld(true);
    }
    if (modelScene) {
      modelScene.updateMatrixWorld(true);
    }
    if (handBone) {
      handBone.updateMatrixWorld(true);
    }
  } else if (compensateLowerBodyYaw) {
    modelScene?.updateMatrixWorld(true);
    handBone?.updateMatrixWorld(true);
  }

  return newTilt;
}
