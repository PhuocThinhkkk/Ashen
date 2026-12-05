import * as THREE from 'three';

interface CloakBoneEntry {
  bone: THREE.Bone;
  restQuat: THREE.Quaternion;
  pitchAxis: THREE.Vector3; // Bone-local axis where +angle bends cape BACKWARD away from legs
  rollAxis: THREE.Vector3;  // Bone-local axis where +angle sweeps cape RIGHTWARD
  waveWeight: number;
}

const MAX_LINKS = 8;
const CLOAK_BONE_PATTERN = /^(c_tail_|.*(?:cloak|cape|cloth|scarf|ribbon|skirt))/i;

const _boneWorldQuat = new THREE.Quaternion();
const _invBoneWorldQuat = new THREE.Quaternion();
const _charBackWorld = new THREE.Vector3(0, 0, 1);
const _charPitchWorld = new THREE.Vector3(-1, 0, 0); // (down (0,-1,0)) x (back (0,0,1)) = (-1,0,0)
const _qPitch = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _hipsPos = new THREE.Vector3();
const _bonePos = new THREE.Vector3();

/**
 * High-fluidity runtime cloak controller with zero per-frame heap allocations.
 * - Minimal GLB rest drape clears shoulders; this controller drives multi-frequency
 *   traveling S-curve wind flutter, per-link secondary spring lag, and backward-walk
 *   anti-clipping protection against the character's hips/legs.
 * - Strictly disabled (restores static restQuat) when Settings -> Cloak Animation is OFF.
 */
export class CloakTrackController {
  private readonly entries: CloakBoneEntry[] = [];
  private modelScene: THREE.Object3D | null = null;
  private hipsBone: THREE.Bone | null = null;
  private enabled = true;

  private hasPrev = false;
  private prevPosX = 0;
  private prevPosY = 0;
  private prevPosZ = 0;
  private prevYaw = 0;
  private prevFwdSpeed = 0;
  private flutterPhase = 0;

  private readonly linkPitch = new Float32Array(MAX_LINKS);
  private readonly linkPitchVel = new Float32Array(MAX_LINKS);
  private readonly linkRoll = new Float32Array(MAX_LINKS);
  private readonly linkRollVel = new Float32Array(MAX_LINKS);

  public bind(modelScene: THREE.Object3D): void {
    this.entries.length = 0;
    this.modelScene = modelScene;
    this.hipsBone = null;
    this.hasPrev = false;
    this.prevFwdSpeed = 0;
    this.flutterPhase = 0;
    this.linkPitch.fill(0);
    this.linkPitchVel.fill(0);
    this.linkRoll.fill(0);
    this.linkRollVel.fill(0);

    modelScene.updateMatrixWorld(true);

    // Character root space (after modelScene.rotation.y = Math.PI): faces -Z, back is +Z, right is +X
    let idx = 0;
    modelScene.traverse((obj) => {
      if (!(obj as THREE.Bone).isBone) return;
      const bone = obj as THREE.Bone;
      const lower = bone.name.toLowerCase();

      if (!this.hipsBone && (lower.includes('hips') || lower.includes('pelvis'))) {
        this.hipsBone = bone;
      }

      if (CLOAK_BONE_PATTERN.test(bone.name) && idx < MAX_LINKS) {
        bone.getWorldQuaternion(_boneWorldQuat);
        _invBoneWorldQuat.copy(_boneWorldQuat).invert();

        const pitchAxis = _charPitchWorld.clone().applyQuaternion(_invBoneWorldQuat).normalize();
        const rollAxis = _charBackWorld.clone().applyQuaternion(_invBoneWorldQuat).normalize();

        this.entries.push({
          bone,
          restQuat: bone.quaternion.clone(),
          pitchAxis,
          rollAxis,
          waveWeight: 0.45 + idx * 0.28,
        });
        idx++;
      }
    });
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Call immediately after `mixer.update(delta)` and before `updateMatrixWorld(true)`.
   */
  public apply(delta = 0, pos?: THREE.Vector3, yaw = 0): void {
    const count = this.entries.length;
    if (count === 0) return;

    if (!this.enabled) {
      for (let i = 0; i < count; i++) {
        this.entries[i].bone.quaternion.copy(this.entries[i].restQuat);
      }
      this.hasPrev = false;
      this.linkPitch.fill(0);
      this.linkPitchVel.fill(0);
      this.linkRoll.fill(0);
      this.linkRollVel.fill(0);
      return;
    }

    if (!pos || delta <= 0) return;

    if (!this.hasPrev) {
      this.prevPosX = pos.x;
      this.prevPosY = pos.y;
      this.prevPosZ = pos.z;
      this.prevYaw = yaw;
      this.prevFwdSpeed = 0;
      this.hasPrev = true;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const invDt = 1 / Math.max(0.004, dt);
    const vx = (pos.x - this.prevPosX) * invDt;
    const vy = (pos.y - this.prevPosY) * invDt;
    const vz = (pos.z - this.prevPosZ) * invDt;

    let dyaw = yaw - this.prevYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const yawVel = dyaw * invDt;

    this.prevPosX = pos.x;
    this.prevPosY = pos.y;
    this.prevPosZ = pos.z;
    this.prevYaw = yaw;

    // Project horizontal velocity into character local frame (character faces -Z)
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const fwdSpeed = vx * -sinY + vz * -cosY;
    const sideSpeed = vx * cosY + vz * -sinY;
    const horizSpeed = Math.hypot(vx, vz);
    const fwdAccel = (fwdSpeed - this.prevFwdSpeed) * invDt;
    this.prevFwdSpeed = fwdSpeed;

    // Traveling wave oscillator (~0.85 Hz idle breeze -> ~2.6 Hz sprint flutter)
    const flutterFreq = 5.2 + horizSpeed * 1.65;
    this.flutterPhase += flutterFreq * dt;

    // Link 0 handles primary aerodynamic loft (prevents 4x upward tail curling);
    // Links 1..N ripple around neutral/trailing S-curve.
    const airFallLift = Math.max(0, -vy) * 0.095;
    const rootLift = THREE.MathUtils.clamp(
      Math.max(0, fwdSpeed) * 0.055 + fwdAccel * 0.015 + airFallLift,
      -0.06,
      0.42
    );

    const isBackingUp = fwdSpeed < -0.2;
    // When walking backward, part/flare the cloak sideways around hips/scabbard rather than clipping inward
    const backFlareSign = sideSpeed >= 0 ? 1 : -1;
    const backLateralFlare = isBackingUp ? Math.min(0.28, -fwdSpeed * 0.085) * backFlareSign : 0;
    const lateralWind = THREE.MathUtils.clamp(-sideSpeed * 0.075 - yawVel * 0.10 + backLateralFlare, -0.52, 0.52);

    // Anti-clipping cumulative forward limit: prevents child links swinging forward into torso/legs
    const minCumulativePitch = isBackingUp ? 0.16 : 0.06;
    let cumPitch = 0;

    const stiffness = 62;
    const damping = 9.2;

    for (let i = 0; i < count; i++) {
      const entry = this.entries[i];
      const w = entry.waveWeight;
      const lag = i * 1.15;

      // Multi-harmonic S-curve wave amplitude (prominent toward lower hem)
      const waveAmp = (0.095 + Math.min(0.32, horizSpeed * 0.044) + airFallLift * 0.35) * w;
      const pitchWave =
        waveAmp * Math.sin(this.flutterPhase - lag) +
        waveAmp * 0.36 * Math.cos(this.flutterPhase * 1.85 - lag * 1.35);
      const rollWave = (waveAmp * 0.62) * Math.cos(this.flutterPhase * 0.9 - lag * 0.9);

      const baseTarget = i === 0 ? rootLift : -0.035;
      const targetP = baseTarget + pitchWave;
      const targetR = lateralWind * (0.45 + i * 0.24) + rollWave;

      this.linkPitchVel[i] += (stiffness * (targetP - this.linkPitch[i]) - damping * this.linkPitchVel[i]) * dt;
      this.linkPitch[i] += this.linkPitchVel[i] * dt;

      this.linkRollVel[i] += (stiffness * (targetR - this.linkRoll[i]) - damping * this.linkRollVel[i]) * dt;
      this.linkRoll[i] += this.linkRollVel[i] * dt;

      // Enforce cumulative backward clearance relative to spine/legs
      if (cumPitch + this.linkPitch[i] < minCumulativePitch) {
        this.linkPitch[i] = minCumulativePitch - cumPitch;
        if (this.linkPitchVel[i] < 0) this.linkPitchVel[i] = 0;
      }
      cumPitch += this.linkPitch[i];

      _qPitch.setFromAxisAngle(entry.pitchAxis, this.linkPitch[i]);
      _qRoll.setFromAxisAngle(entry.rollAxis, this.linkRoll[i]);
      entry.bone.quaternion.multiply(_qPitch).multiply(_qRoll);
    }

    // Secondary world-space Hips cylinder collision safety check when walking backward
    if (isBackingUp && this.hipsBone && this.modelScene) {
      this.modelScene.updateMatrixWorld(true);
      this.hipsBone.getWorldPosition(_hipsPos);
      const minHipClearance = 0.24;

      for (let i = 1; i < count; i++) {
        const entry = this.entries[i];
        entry.bone.getWorldPosition(_bonePos);
        const dx = _bonePos.x - _hipsPos.x;
        const dz = _bonePos.z - _hipsPos.z;
        const fwdDot = dx * -sinY + dz * -cosY; // > 0 means bone moved forward toward hips/thighs
        const horizDist = Math.hypot(dx, dz);

        if (fwdDot > -0.10 && horizDist < minHipClearance) {
          const pushAngle = (minHipClearance - horizDist) * 1.85 + 0.08;
          this.linkPitch[i] += pushAngle;
          _qPitch.setFromAxisAngle(entry.pitchAxis, pushAngle);
          entry.bone.quaternion.multiply(_qPitch);
        }
      }
    }
  }

  public getDiagnostics() {
    return {
      chainCount: this.entries.length > 0 ? 1 : 0,
      nodeWorldPositions: [] as Array<{ x: number; y: number; z: number }>,
      segmentAnglesFromDownDeg: [] as number[],
      bendAnglesDeg: [] as number[],
      minBackClearance: -1,
    };
  }
}
