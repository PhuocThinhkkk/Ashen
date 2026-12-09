import * as THREE from 'three';

export interface CameraConfig {
  defaultDistance: number;
  minDistance: number;
  maxDistance: number;
  minPitch: number;
  maxPitch: number;
  mouseSensitivity: number;
  followLag: number;
}

const DEFAULT_CONFIG: CameraConfig = {
  defaultDistance: 4.6,
  minDistance: 2.8,
  maxDistance: 7.5,
  minPitch: -0.58, // ~ -33 deg looking up at Moon & night sky
  maxPitch: 1.15,  // looking down
  mouseSensitivity: 0.0022,
  followLag: 0.12,
};

/**
 * Named framing constants for lock-on and free-follow camera positioning.
 * Lowering focus/camera height and downward pitch keeps the player fully visible above the bottom viewport edge.
 */
export const LOCK_ON_CAMERA_OFFSETS = Object.freeze({
  playerFocusWeight: 0.7,   // Was 0.65 (reduces forward drift so player stays lower-center in frame)
  targetFocusWeight: 0.3,   // Was 0.35
  focusHeightOffset: 1.3,   // Was 1.35
  cameraHeightOffset: -0.20, // Lowers camera elevation during lock-on relative to spherical orbit
  pitch: 0.25,               // Was 0.28 (~10.3 deg downward instead of ~16 deg)
  lookAtPitchBiasY: -0.05,   // Slight downward look-at bias so player stays comfortably inside bottom margin
  baseDistance: 4.5,         // Was 4.2
  distanceRangeScale: 0.24,  // Was 0.22
  minDistance: 4.4,          // Was 4.0
  yawLerpSpeed: 8.0,
  distanceLerpSpeed: 4.0,
  pitchLerpSpeed: 3.0,
});

const FREE_FOCUS_HEIGHT_OFFSET = 1.25;
const MIN_CAMERA_FLOOR_HEIGHT = 0.65;
const ARENA_CAMERA_EDGE_MARGIN = 1.2;

export class SoulslikeCamera {
  public yaw = 0;
  public pitch = 0.02; // ~1.1 degrees down framing huge close citadel + full spire tip & half-occluded moon
  public distance = DEFAULT_CONFIG.defaultDistance;
  private freeDistance = DEFAULT_CONFIG.defaultDistance;

  public isLockedOn = false;
  private lockedTarget: THREE.Vector3 | null = null;

  private readonly focus = new THREE.Vector3();
  private readonly targetFocus = new THREE.Vector3();
  private readonly lookAtTarget = new THREE.Vector3();
  private readonly currentPos = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();

  private shakeIntensity = 0;
  private shakeDecay = 7.0;

  constructor(
    public readonly camera: THREE.PerspectiveCamera,
    private readonly config: CameraConfig = DEFAULT_CONFIG,
  ) {
    this.camera.fov = 60;
    this.camera.near = 0.1;
    this.camera.far = 520;
    this.camera.updateProjectionMatrix();
  }

  public setLockedTarget(target: THREE.Vector3 | null): void {
    this.lockedTarget = target;
    this.isLockedOn = target !== null;
  }

  public reset(): void {
    this.isLockedOn = false;
    this.lockedTarget = null;
    this.shakeIntensity = 0;
    this.yaw = 0;
    this.pitch = 0.02;
    this.freeDistance = this.config.defaultDistance;
    this.distance = this.config.defaultDistance;
  }

  public toggleLockOn(target: THREE.Vector3): boolean {
    if (this.isLockedOn) {
      this.isLockedOn = false;
      this.lockedTarget = null;
      return false;
    } else {
      this.isLockedOn = true;
      this.lockedTarget = target;
      return true;
    }
  }

  public handleMouseMove(movementX: number, movementY: number): void {
    if (this.isLockedOn) return; // Free look locked to target during lock-on

    this.yaw -= movementX * this.config.mouseSensitivity;
    this.pitch += movementY * this.config.mouseSensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch, this.config.minPitch, this.config.maxPitch);
  }

  public handleZoom(deltaY: number): void {
    if (this.isLockedOn) return;
    this.freeDistance = THREE.MathUtils.clamp(
      this.freeDistance + deltaY * 0.003,
      this.config.minDistance,
      this.config.maxDistance,
    );
  }

  public addShake(intensity: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  /**
   * [Purpose]: Immediately snaps camera position and orientation behind target player without smoothing lag.
   * @condition Called during encounter reset, player respawn, or initial level scene bootstrap.
   * @param playerPos Target player world position vector; arenaRadius Arena boundary constraint (m).
   * @returns Void; directly writes camera.position and focus vectors clamped within arena boundaries.
   */
  public snapTo(playerPos: THREE.Vector3, arenaRadius = 20.5): void {
    this.focus.set(playerPos.x, playerPos.y + FREE_FOCUS_HEIGHT_OFFSET, playerPos.z);
    this.distance = this.config.defaultDistance;

    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    this.desiredPos.set(
      this.focus.x + this.distance * cosPitch * sinYaw,
      this.focus.y + this.distance * sinPitch,
      this.focus.z + this.distance * cosPitch * cosYaw,
    );
    this.desiredPos.y = Math.max(this.desiredPos.y, MIN_CAMERA_FLOOR_HEIGHT);

    const maxCamR = arenaRadius - ARENA_CAMERA_EDGE_MARGIN;
    const rDistSq = this.desiredPos.x * this.desiredPos.x + this.desiredPos.z * this.desiredPos.z;
    if (rDistSq > maxCamR * maxCamR) {
      const rDist = Math.sqrt(rDistSq);
      this.desiredPos.x = (this.desiredPos.x / rDist) * maxCamR;
      this.desiredPos.z = (this.desiredPos.z / rDist) * maxCamR;
    }

    this.currentPos.copy(this.desiredPos);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.focus);
  }

  /**
   * [Purpose]: Advances third-person camera tracking, damping, lock-on framing, screen shake, and arena collision.
   * @condition Invoked every frame from main simulation loop (60Hz / variable delta).
   * @param delta Frame delta time in seconds; playerPos Current player position; arenaRadius Boundary limit (m).
   * @returns Void; mutates camera position, orientation, and field of view in-place.
   */
  public update(delta: number, playerPos: THREE.Vector3, arenaRadius = 20.5): void {
    // 1. Calculate Target Focus Point
    const locked = this.isLockedOn && this.lockedTarget !== null;
    if (locked && this.lockedTarget) {
      // Focus between player and boss, weighted towards player to keep player cleanly framed
      this.targetFocus.set(
        playerPos.x * LOCK_ON_CAMERA_OFFSETS.playerFocusWeight +
          this.lockedTarget.x * LOCK_ON_CAMERA_OFFSETS.targetFocusWeight,
        playerPos.y + LOCK_ON_CAMERA_OFFSETS.focusHeightOffset,
        playerPos.z * LOCK_ON_CAMERA_OFFSETS.playerFocusWeight +
          this.lockedTarget.z * LOCK_ON_CAMERA_OFFSETS.targetFocusWeight,
      );

      // Lock-on yaw tracks direction towards target
      const dx = this.lockedTarget.x - playerPos.x;
      const dz = this.lockedTarget.z - playerPos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const targetYaw = Math.atan2(-dx, -dz);

      // Smoothly interpolate yaw to target angle
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1.0, delta * LOCK_ON_CAMERA_OFFSETS.yawLerpSpeed);

      // Dynamic distance and pitch based on range
      const targetDist = THREE.MathUtils.clamp(
        LOCK_ON_CAMERA_OFFSETS.baseDistance + dist * LOCK_ON_CAMERA_OFFSETS.distanceRangeScale,
        LOCK_ON_CAMERA_OFFSETS.minDistance,
        this.config.maxDistance,
      );
      this.distance = THREE.MathUtils.lerp(
        this.distance,
        targetDist,
        delta * LOCK_ON_CAMERA_OFFSETS.distanceLerpSpeed,
      );
      this.pitch = THREE.MathUtils.lerp(
        this.pitch,
        LOCK_ON_CAMERA_OFFSETS.pitch,
        delta * LOCK_ON_CAMERA_OFFSETS.pitchLerpSpeed,
      );
    } else {
      // Free third-person follow (pure Dark Souls / Elden Ring unlocked orbit, no forced auto-centering)
      this.targetFocus.set(playerPos.x, playerPos.y + FREE_FOCUS_HEIGHT_OFFSET, playerPos.z);
      this.distance = THREE.MathUtils.lerp(this.distance, this.freeDistance, delta * 6.0);
    }

    // Smooth focus tracking
    const followSmoothing = 1 - Math.exp(-delta / Math.max(0.001, this.config.followLag));
    this.focus.lerp(this.targetFocus, followSmoothing);

    // 2. Compute Desired Camera Position from Spherical Coordinates
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const heightOffset = locked ? LOCK_ON_CAMERA_OFFSETS.cameraHeightOffset : 0;

    this.desiredPos.set(
      this.focus.x + this.distance * cosPitch * sinYaw,
      this.focus.y + this.distance * sinPitch + heightOffset,
      this.focus.z + this.distance * cosPitch * cosYaw,
    );

    // Prevent clipping through floor
    this.desiredPos.y = Math.max(this.desiredPos.y, MIN_CAMERA_FLOOR_HEIGHT);

    // Prevent clipping outside arena boundary
    const maxCamR = arenaRadius - ARENA_CAMERA_EDGE_MARGIN;
    const rDistSq = this.desiredPos.x * this.desiredPos.x + this.desiredPos.z * this.desiredPos.z;
    if (rDistSq > maxCamR * maxCamR) {
      const rDist = Math.sqrt(rDistSq);
      this.desiredPos.x = (this.desiredPos.x / rDist) * maxCamR;
      this.desiredPos.z = (this.desiredPos.z / rDist) * maxCamR;
    }

    // Smooth camera motion
    this.currentPos.lerp(this.desiredPos, followSmoothing * 1.2);
    this.camera.position.copy(this.currentPos);

    // 3. Screen Shake Feedback
    if (this.shakeIntensity > 0.001) {
      const shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      this.camera.position.x += shakeX;
      this.camera.position.y += shakeY;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - delta * this.shakeDecay);
    }

    this.lookAtTarget.copy(this.focus);
    if (locked) {
      this.lookAtTarget.y += LOCK_ON_CAMERA_OFFSETS.lookAtPitchBiasY;
    }
    this.camera.lookAt(this.lookAtTarget);
  }

  public getForwardVector(target: THREE.Vector3): THREE.Vector3 {
    target.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    return target;
  }

  public getRightVector(target: THREE.Vector3): THREE.Vector3 {
    target.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
    return target;
  }
}
