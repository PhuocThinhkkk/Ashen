import * as THREE from 'three';
import { ModelLoader } from '../../utils/ModelLoader';

/**
 * Analytical 2-bone IK solver for the boss's left arm so the left palm stays
 * locked onto the greatsword lower handle across 2-handed stances (idle, walk, strafe, turn)
 * and smoothly releases during 1-handed attacks, staggers, and transitions.
 */
export class BossTwoHandIK {
  public leftArm: THREE.Object3D | null = null;
  public leftForeArm: THREE.Object3D | null = null;
  public leftHand: THREE.Object3D | null = null;
  public leftMidFinger: THREE.Object3D | null = null;
  public gripWeight = 1.0;

  private readonly shoulderPos = new THREE.Vector3();
  private readonly elbowPos = new THREE.Vector3();
  private readonly wristPos = new THREE.Vector3();
  private readonly palmOffset = new THREE.Vector3();
  private readonly targetWrist = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private readonly poleVec = new THREE.Vector3();
  private readonly newElbow = new THREE.Vector3();
  private readonly currDir = new THREE.Vector3();
  private readonly desiredDir = new THREE.Vector3();
  private readonly parentWorldQuat = new THREE.Quaternion();
  private readonly worldQuat = new THREE.Quaternion();
  private readonly deltaQuat = new THREE.Quaternion();
  private readonly targetLocalQuat = new THREE.Quaternion();
  private readonly fallbackPole = new THREE.Vector3(-0.5, -0.3, 0.8).normalize();

  public bindArmature(root: THREE.Object3D): void {
    this.leftArm = ModelLoader.findSocketBone(root, [
      'mixamorig:LeftArm',
      'mixamorigLeftArm',
      'LeftArm',
      'upper_arm.L',
    ]);
    this.leftForeArm = ModelLoader.findSocketBone(root, [
      'mixamorig:LeftForeArm',
      'mixamorigLeftForeArm',
      'LeftForeArm',
      'forearm.L',
    ]);
    this.leftHand = ModelLoader.findSocketBone(root, [
      'mixamorig:LeftHand',
      'mixamorigLeftHand',
      'LeftHand',
      'hand.L',
      'Palm.L',
    ]);
    this.leftMidFinger = ModelLoader.findSocketBone(root, [
      'mixamorig:LeftHandMiddle1',
      'mixamorigLeftHandMiddle1',
      'LeftHandMiddle1',
    ]);
  }

  public clear(): void {
    this.leftArm = null;
    this.leftForeArm = null;
    this.leftHand = null;
    this.leftMidFinger = null;
    this.gripWeight = 1.0;
  }

  /**
   * Solves 2-bone IK toward `gripTargetWorld` and blends by smoothed `gripWeight`.
   * Must be called after `mixer.update(delta)` and before downstream socket/trail reads.
   */
  public update(delta: number, gripTargetWorld: THREE.Vector3, shouldHoldTwoHanded: boolean): void {
    const targetWeight = shouldHoldTwoHanded ? 1.0 : 0.0;
    const rate = shouldHoldTwoHanded ? 12.0 : 20.0;
    this.gripWeight = THREE.MathUtils.damp(this.gripWeight, targetWeight, rate, delta);
    if (targetWeight === 0 && this.gripWeight < 0.005) {
      this.gripWeight = 0;
    }
    if (this.gripWeight <= 0.005) return;

    if (!this.leftArm || !this.leftForeArm || !this.leftHand) return;
    if (!this.leftArm.parent || !this.leftForeArm.parent) return;

    // Parent modelScene.updateMatrixWorld(true) already updated bone world matrices this tick
    this.leftArm.getWorldPosition(this.shoulderPos);
    this.leftForeArm.getWorldPosition(this.elbowPos);
    this.leftHand.getWorldPosition(this.wristPos);

    if (this.leftMidFinger) {
      this.leftMidFinger.getWorldPosition(this.palmOffset);
      this.palmOffset.sub(this.wristPos).multiplyScalar(0.45);
      this.targetWrist.copy(gripTargetWorld).sub(this.palmOffset);
    } else {
      this.targetWrist.copy(gripTargetWorld);
    }

    const upperLen = this.shoulderPos.distanceTo(this.elbowPos);
    const foreLen = this.elbowPos.distanceTo(this.wristPos);
    if (upperLen < 1e-4 || foreLen < 1e-4) return;

    this.toTarget.subVectors(this.targetWrist, this.shoulderPos);
    let dist = this.toTarget.length();
    if (dist < 1e-4) return;
    this.toTarget.divideScalar(dist);

    const minReach = Math.abs(upperLen - foreLen) + 0.02;
    const maxReach = (upperLen + foreLen) * 0.998;
    dist = THREE.MathUtils.clamp(dist, minReach, maxReach);

    // Preserve the animation's natural elbow pole direction
    this.poleVec.subVectors(this.elbowPos, this.shoulderPos);
    this.poleVec.addScaledVector(this.toTarget, -this.poleVec.dot(this.toTarget));
    if (this.poleVec.lengthSq() < 1e-5) {
      this.poleVec.copy(this.fallbackPole);
      this.poleVec.addScaledVector(this.toTarget, -this.poleVec.dot(this.toTarget));
    }
    this.poleVec.normalize();

    const cosA = THREE.MathUtils.clamp(
      (upperLen * upperLen + dist * dist - foreLen * foreLen) / (2 * upperLen * dist),
      -1,
      1,
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    this.newElbow
      .copy(this.shoulderPos)
      .addScaledVector(this.toTarget, upperLen * cosA)
      .addScaledVector(this.poleVec, upperLen * sinA);

    // 1. Rotate upper arm so current elbow vector aligns with solved elbow vector
    this.currDir.subVectors(this.elbowPos, this.shoulderPos).normalize();
    this.desiredDir.subVectors(this.newElbow, this.shoulderPos).normalize();
    this.applyWorldRotationDelta(this.leftArm, this.currDir, this.desiredDir, this.gripWeight);
    this.leftArm.updateMatrixWorld(true);

    // 2. Rotate forearm so wrist reaches targetWrist
    this.leftForeArm.getWorldPosition(this.elbowPos);
    this.leftHand.getWorldPosition(this.wristPos);
    this.currDir.subVectors(this.wristPos, this.elbowPos);
    this.desiredDir.subVectors(this.targetWrist, this.elbowPos);
    if (this.currDir.lengthSq() > 1e-6 && this.desiredDir.lengthSq() > 1e-6) {
      this.currDir.normalize();
      this.desiredDir.normalize();
      this.applyWorldRotationDelta(this.leftForeArm, this.currDir, this.desiredDir, this.gripWeight);
      this.leftForeArm.updateMatrixWorld(true);
    }
  }

  public getLastPalmToGripDistance(gripTargetWorld: THREE.Vector3): number {
    if (!this.leftHand) return 0;
    this.leftHand.updateMatrixWorld(true);
    this.leftHand.getWorldPosition(this.wristPos);
    if (this.leftMidFinger) {
      this.leftMidFinger.getWorldPosition(this.palmOffset);
      this.wristPos.lerp(this.palmOffset, 0.45);
    }
    return this.wristPos.distanceTo(gripTargetWorld);
  }

  private applyWorldRotationDelta(
    bone: THREE.Object3D,
    fromWorldDir: THREE.Vector3,
    toWorldDir: THREE.Vector3,
    weight: number,
  ): void {
    const parent = bone.parent;
    if (!parent) return;
    this.deltaQuat.setFromUnitVectors(fromWorldDir, toWorldDir);
    bone.getWorldQuaternion(this.worldQuat);
    parent.getWorldQuaternion(this.parentWorldQuat).invert();
    this.targetLocalQuat
      .copy(this.parentWorldQuat)
      .multiply(this.deltaQuat)
      .multiply(this.worldQuat)
      .normalize();
    bone.quaternion.slerp(this.targetLocalQuat, weight);
  }
}
