import * as THREE from 'three';
import {
  getKinematicAction,
  type KinematicActionConfig,
  type KinematicPhaseType,
} from './KinematicData';
import { ModelLoader } from '../utils/ModelLoader';
import { BOSS_ATTACK_CONFIG } from '../config/bossAttackConfig';
import { BOSS_CONFIG } from '../entities/boss/BossAI';
import { forwardFromYawXZ } from '../math/SpatialMath';

const _kcForwardScratch = new THREE.Vector3();
const _kcFallbackRootMotion = new THREE.Vector3();
const _kcTriggerPosScratch = new THREE.Vector3();

export interface KinematicEventCallbacks {
  onFootDust?: (pos: THREE.Vector3, count: number) => void;
  onPeakSparks?: (pos: THREE.Vector3, count: number, isHeavy: boolean) => void;
  onWeaponTrail?: (bone: THREE.Object3D, duration: number) => void;
  onSwingWindowStart?: (swingIndex: number) => void;
  onPeakSwoosh?: (freq: number, duration: number, isHeavy: boolean) => void;
  onPeakImpact?: (isHeavy: boolean) => void;
  onFootstep?: (heavy: boolean) => void;
  onLandingThud?: (heavy: boolean) => void;
  onGroundSlam?: (pos: THREE.Vector3) => void;
}

export class KinematicCombatController {
  public isAttacking = false;
  public isTrailActive = false;
  public activeSwingIndex = -1;
  public currentActionId: string | null = null;
  public currentConfig: KinematicActionConfig | null = null;
  public currentFrame = 1;
  public currentPhase: KinematicPhaseType | 'None' = 'None';

  // Sockets / Bones
  public rightHandBone: THREE.Object3D | null = null;
  public leftFootBone: THREE.Object3D | null = null;
  public rightFootBone: THREE.Object3D | null = null;
  public hipsBone: THREE.Object3D | null = null;
  public activeHitboxBone: THREE.Object3D | null = null;

  // Root Motion extraction
  public pendingRootMotionDelta = new THREE.Vector3();
  public currentDodgeHeight = 0;
  private jumpTargetDistance: number = BOSS_CONFIG.impulses.jump;
  private dodgeTargetDistance = 5.0;
  private dodgeTargetHeight = 1.15;
  private readonly dodgeWorldDirection = new THREE.Vector3(0, 0, -1);

  // Internals
  public mixer: THREE.AnimationMixer;
  private currentAction: THREE.AnimationAction | null = null;
  private vfxFiredMask = 0;
  private audioFiredMask = 0;
  private prevTime = 0;
  private prevPhase: KinematicPhaseType | 'None' = 'None';
  private callbacks: KinematicEventCallbacks = {};

  constructor(mixer: THREE.AnimationMixer, callbacks?: KinematicEventCallbacks) {
    this.mixer = mixer;
    if (callbacks) {
      this.callbacks = callbacks;
    }
  }

  public setCallbacks(callbacks: KinematicEventCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /**
   * Discovers and binds skeleton socket bones from character armature.
   */
  public bindArmature(root: THREE.Object3D): void {
    this.rightHandBone = ModelLoader.findSocketBone(root, [
      'mixamorig:RightHand',
      'mixamorigRightHand',
      'RightHand',
      'Palm.R',
      'PalmR',
      'hand.R',
      'handR',
    ]);

    this.leftFootBone = ModelLoader.findSocketBone(root, [
      'mixamorig:LeftFoot',
      'mixamorigLeftFoot',
      'LeftFoot',
      'foot.L',
      'footL',
    ]);

    this.rightFootBone = ModelLoader.findSocketBone(root, [
      'mixamorig:RightFoot',
      'mixamorigRightFoot',
      'RightFoot',
      'foot.R',
      'footR',
    ]);

    this.hipsBone = ModelLoader.findSocketBone(root, [
      'mixamorig:Hips',
      'mixamorigHips',
      'Hips',
      'hips',
      'Pelvis',
    ]);

    this.activeHitboxBone = this.rightHandBone;
  }

  /**
   * Returns current active hitbox world position.
   */
  public getHitboxWorldPosition(target: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    if (this.activeHitboxBone) {
      this.activeHitboxBone.getWorldPosition(target);
      return target;
    }
    return target.set(0, 1.2, 0);
  }

  /**
   * Pre-processes an animation clip: strips root horizontal translation so it plays in-place.
   */
  public stripRootMotion(clip: THREE.AnimationClip): void {
    ModelLoader.stripRootMotion(clip, ['hips', 'mixamorig:Hips', 'mixamorigHips', 'body']);
  }

  /**
   * Plays a kinematic animation action, calculating the exact crossfade duration
   * out of the current action's Recovery phase into next action's Windup phase.
   */
  public playAction(
    actionId: string,
    action: THREE.AnimationAction,
    options?: {
      loop?: THREE.AnimationActionLoopStyles;
      clampWhenFinished?: boolean;
      timeScale?: number;
      fadeDuration?: number;
      skipMixerFade?: boolean;
    },
  ): void {
    const nextConfig = getKinematicAction(actionId) || null;

    // Crossfade calculation: if transitioning out of an action, use its Recovery crossfade duration
    let crossfadeDuration = options?.fadeDuration;
    if (crossfadeDuration === undefined) {
      if (this.currentConfig) {
        crossfadeDuration = this.currentConfig.crossfadeDurationOut;
      } else {
        crossfadeDuration = 0.25;
      }
    }

    if (!options?.skipMixerFade) {
      if (this.currentAction === action && action.isRunning()) {
        action.timeScale = options?.timeScale ?? 1.0;
        return;
      }

      action.reset();
      action.enabled = true;
      action.setLoop(
        options?.loop ?? THREE.LoopRepeat,
        options?.loop === THREE.LoopOnce ? 1 : Infinity,
      );
      action.clampWhenFinished = options?.clampWhenFinished ?? false;
      action.setEffectiveTimeScale(options?.timeScale ?? 1.0);

      if (this.currentAction && this.currentAction !== action) {
        action.setEffectiveWeight(1.0);
        this.currentAction.crossFadeTo(action, crossfadeDuration, false);
      } else {
        action.setEffectiveWeight(1.0);
        if (crossfadeDuration > 0) {
          action.fadeIn(crossfadeDuration);
        }
      }
      action.play();
    }

    this.currentAction = action;
    this.currentActionId = actionId;
    this.currentConfig = nextConfig;
    this.currentFrame = 1;
    this.currentPhase = nextConfig?.phases[0]?.type ?? 'None';
    this.prevPhase = 'None';
    this.prevTime = 0;
    this.vfxFiredMask = 0;
    this.audioFiredMask = 0;
    this.isAttacking = false;
    this.isTrailActive = false;
    this.activeSwingIndex = -1;
    this.currentDodgeHeight = 0;
    this.jumpTargetDistance = BOSS_CONFIG.impulses.jump;

    // Set target hitbox bone (Kick targets LeftFoot, melee attacks target RightHand)
    if (nextConfig?.hitbox?.boneName === 'mixamorig:LeftFoot') {
      this.activeHitboxBone = this.leftFootBone;
    } else {
      this.activeHitboxBone = this.rightHandBone;
    }
  }

  /**
   * Deterministically purges all kinematic state, root motion deltas, triggers, and active sockets.
   */
  public reset(): void {
    this.isAttacking = false;
    this.isTrailActive = false;
    this.activeSwingIndex = -1;
    this.currentAction = null;
    this.currentActionId = null;
    this.currentConfig = null;
    this.currentFrame = 1;
    this.currentPhase = 'None';
    this.prevPhase = 'None';
    this.prevTime = 0;
    this.vfxFiredMask = 0;
    this.audioFiredMask = 0;
    this.pendingRootMotionDelta.set(0, 0, 0);
    this.currentDodgeHeight = 0;
    this.jumpTargetDistance = BOSS_CONFIG.impulses.jump;
    this.activeHitboxBone = this.rightHandBone;
  }

  public setJumpTargetDistance(distance: number): void {
    this.jumpTargetDistance = THREE.MathUtils.clamp(
      distance,
      BOSS_CONFIG.jumpMinDistance,
      BOSS_CONFIG.impulses.jump,
    );
  }

  public setDodgeMotion(worldDirection: THREE.Vector3, distanceMeters: number, heightMeters = 1.15): void {
    this.dodgeWorldDirection.copy(worldDirection);
    this.dodgeWorldDirection.y = 0;
    if (this.dodgeWorldDirection.lengthSq() > 1e-6) {
      this.dodgeWorldDirection.normalize();
    } else {
      this.dodgeWorldDirection.set(0, 0, -1);
    }
    this.dodgeTargetDistance = Math.max(0, distanceMeters);
    this.dodgeTargetHeight = Math.max(0, heightMeters);
  }

  /**
   * [Purpose]: Advances kinematic frame counts, extracts root motion displacements, activates hitboxes, and fires timed VFX/SFX events.
   * @condition Called every frame at 60Hz while an attack or combat action is actively playing.
   * @param delta,characterFacingRotationY Simulation delta time in seconds, and character yaw angle (radians) for orienting root motion.
   * @returns Updates currentFrame, currentPhase, activeHitboxBone, and accumulates pendingRootMotionDelta.
   */
  public update(_delta: number, characterFacingRotationY = 0): void {
    if (!this.currentAction || !this.currentAction.isRunning()) {
      this.isAttacking = false;
      return;
    }

    const cfg = this.currentConfig;
    const time = this.currentAction.time;

    // Detect loop wrap-around
    const prevAnimTime = time < this.prevTime ? 0 : this.prevTime;
    if (time < this.prevTime) {
      this.vfxFiredMask = 0;
      this.audioFiredMask = 0;
    }
    this.prevTime = time;

    // Frame calculation (1-indexed @ action FPS)
    const fps = cfg?.fps || 60;
    const rawFrame = Math.floor(time * fps) + 1;
    this.currentFrame = cfg ? Math.min(cfg.totalFrames, rawFrame) : rawFrame;

    // Determine current phase
    if (cfg) {
      let activePhase: KinematicPhaseType = 'Recovery';
      for (let i = 0; i < cfg.phases.length; i++) {
        const p = cfg.phases[i];
        if (this.currentFrame >= p.startFrame && this.currentFrame <= p.endFrame) {
          activePhase = p.type;
          break;
        }
      }
      this.prevPhase = this.currentPhase;
      this.currentPhase = activePhase;

      // 1. Precise Hitbox Toggle (supports single or multi-swing activeWindows)
      if (cfg.hitbox) {
        let matchedIndex = -1;
        const multiWindows = cfg.hitbox.activeWindows;
        if (multiWindows) {
          for (let i = 0; i < multiWindows.length; i++) {
            const w = multiWindows[i];
            if (this.currentFrame >= w.startFrame && this.currentFrame <= w.endFrame) {
              matchedIndex = i;
              break;
            }
          }
        } else if (
          this.currentFrame >= cfg.hitbox.activeStartFrame &&
          this.currentFrame <= cfg.hitbox.activeEndFrame
        ) {
          matchedIndex = 0;
        }
        this.isAttacking = matchedIndex !== -1;
        if (matchedIndex !== -1 && matchedIndex !== this.activeSwingIndex) {
          this.activeSwingIndex = matchedIndex;
          this.callbacks.onSwingWindowStart?.(matchedIndex);
        } else if (matchedIndex === -1) {
          this.activeSwingIndex = -1;
        }
      } else {
        this.isAttacking = false;
        this.activeSwingIndex = -1;
      }

      // 1b. Continuous Blade Trail Window (tracks physical sword swing frames)
      let trailActive = false;
      const multiTrails = cfg.vfx.weaponTrailWindows;
      if (multiTrails) {
        for (let i = 0; i < multiTrails.length; i++) {
          const tw = multiTrails[i];
          if (this.currentFrame >= tw.startFrame && this.currentFrame <= tw.endFrame) {
            trailActive = true;
            break;
          }
        }
      } else if (cfg.vfx.weaponTrailFrames) {
        const tw = cfg.vfx.weaponTrailFrames;
        trailActive = this.currentFrame >= tw.startFrame && this.currentFrame <= tw.endFrame;
      }
      this.isTrailActive = trailActive;

      // 2. TimeScale-invariant analytical Root Motion Extraction driven by config curve descriptor
      // Evaluates cumulative displacement D(animTime) so movement tracks the airborne/slide arc with zero skating
      const curve = cfg.rootMotion.type === 'Root Motion' ? (cfg.rootMotion.curve ?? 'none') : 'none';
      switch (curve) {
        case 'jumpLeap': {
          forwardFromYawXZ(characterFacingRotationY, _kcForwardScratch);
          const deltaDist =
            this.evalJumpDisplacement(time, cfg, this.jumpTargetDistance) -
            this.evalJumpDisplacement(prevAnimTime, cfg, this.jumpTargetDistance);
          if (deltaDist > 0) {
            this.pendingRootMotionDelta.addScaledVector(_kcForwardScratch, deltaDist);
          }
          this.currentDodgeHeight = 0;
          break;
        }
        case 'slideSineOut': {
          forwardFromYawXZ(characterFacingRotationY, _kcForwardScratch);
          const deltaDist =
            this.evalSlideDisplacement(time, cfg, BOSS_ATTACK_CONFIG.slide.distance) -
            this.evalSlideDisplacement(prevAnimTime, cfg, BOSS_ATTACK_CONFIG.slide.distance);
          if (deltaDist > 0) {
            this.pendingRootMotionDelta.addScaledVector(_kcForwardScratch, deltaDist);
          }
          this.currentDodgeHeight = 0;
          break;
        }
        case 'dodgeHop': {
          const deltaDist =
            this.evalDodgeDisplacement(time, cfg, this.dodgeTargetDistance) -
            this.evalDodgeDisplacement(prevAnimTime, cfg, this.dodgeTargetDistance);
          if (deltaDist > 0) {
            this.pendingRootMotionDelta.addScaledVector(this.dodgeWorldDirection, deltaDist);
          }
          this.currentDodgeHeight = this.evalDodgeHeight(time, cfg, this.dodgeTargetHeight);
          break;
        }
        default:
          this.currentDodgeHeight = 0;
          break;
      }

      // 3. VFX Triggers
      this.checkVfxTriggers(cfg);

      // 4. Audio Triggers
      this.checkAudioTriggers(cfg);
    }
  }

  /**
   * Computes deterministic cumulative forward travel (in meters) at clip timestamp animTimeSec
   * for attack_jump, normalized to BOSS_CONFIG.impulses.jump so Phase 1 and Phase 2 match identically.
   */
  private findPhase(
    cfg: KinematicActionConfig,
    type: KinematicPhaseType,
  ): KinematicActionConfig['phases'][number] | undefined {
    for (let i = 0; i < cfg.phases.length; i++) {
      if (cfg.phases[i].type === type) return cfg.phases[i];
    }
    return undefined;
  }

  private evalJumpDisplacement(
    animTimeSec: number,
    cfg: KinematicActionConfig,
    targetDistance: number = BOSS_CONFIG.impulses.jump,
  ): number {
    const windupPhase = this.findPhase(cfg, 'Windup');
    const airbornePhase = this.findPhase(cfg, 'Airborne');
    const fps = cfg.fps || 60;

    const runStartT = (15 - 1) / fps;
    const runEndT = windupPhase ? (windupPhase.endFrame - 1) / fps : (55 - 1) / fps;
    const runDur = Math.max(1e-4, runEndT - runStartT);

    const airStartT = airbornePhase ? (airbornePhase.startFrame - 1) / fps : (56 - 1) / fps;
    const airEndT = airbornePhase ? (airbornePhase.endFrame - 1) / fps : (98 - 1) / fps;
    const airDur = Math.max(1e-4, airEndT - airStartT);

    const v0 = BOSS_CONFIG.jumpRunStartSpeed;
    const v1 = BOSS_CONFIG.jumpRunEndSpeed;
    const vAir = BOSS_CONFIG.jumpLeapSpeed;

    const maxRawRun = runDur * 0.5 * (v0 + v1);
    const maxRawAir = airDur * vAir;
    const rawTotal = maxRawRun + maxRawAir;
    const scale = rawTotal > 1e-4 ? targetDistance / rawTotal : 1.0;

    const uRun = THREE.MathUtils.clamp((animTimeSec - runStartT) / runDur, 0, 1);
    const dRun = runDur * (v0 * uRun + 0.5 * (v1 - v0) * uRun * uRun);

    const uAir = THREE.MathUtils.clamp((animTimeSec - airStartT) / airDur, 0, 1);
    const dAir = airDur * vAir * 0.5 * (1 - Math.cos(Math.PI * uAir));

    return (dRun + dAir) * scale;
  }

  /**
   * Computes smooth cumulative slide displacement across the ground during attack_slide.
   */
  public evalSlideDisplacement(
    animTimeSec: number,
    cfg?: KinematicActionConfig,
    targetDistance: number = BOSS_ATTACK_CONFIG.slide.distance,
  ): number {
    const fps = cfg?.fps || 60;
    const startT = BOSS_ATTACK_CONFIG.slide.displacementStartFrame / fps;
    const endT = BOSS_ATTACK_CONFIG.slide.displacementEndFrame / fps;
    const dur = Math.max(1e-4, endT - startT);
    const u = THREE.MathUtils.clamp((animTimeSec - startT) / dur, 0, 1);
    const progress = Math.sin(u * (Math.PI / 2));
    return progress * targetDistance;
  }

  /**
   * Computes smooth cumulative hop displacement over the Airborne window of dodge_front/back/left/right
   * so feet remain planted during push-off windup and landing recovery.
   */
  private evalDodgeDisplacement(
    animTimeSec: number,
    cfg: KinematicActionConfig,
    targetDistance: number,
  ): number {
    const airbornePhase = this.findPhase(cfg, 'Airborne');
    const fps = cfg.fps || 60;
    const airStartT = airbornePhase ? (airbornePhase.startFrame - 1) / fps : 0.12;
    const airEndT = airbornePhase ? (airbornePhase.endFrame - 1) / fps : Math.max(airStartT + 0.15, cfg.duration * 0.72);
    const airDur = Math.max(1e-4, airEndT - airStartT);

    const u = THREE.MathUtils.clamp((animTimeSec - airStartT) / airDur, 0, 1);
    return targetDistance * 0.5 * (1 - Math.cos(Math.PI * u));
  }

  /**
   * Computes parabolic airborne elevation with gentle apex hang-time bias
   * strictly within the Airborne frames so takeoff & landing stay grounded at y = 0.
   */
  private evalDodgeHeight(
    animTimeSec: number,
    cfg: KinematicActionConfig,
    peakHeight: number,
  ): number {
    const airbornePhase = this.findPhase(cfg, 'Airborne');
    const fps = cfg.fps || 60;
    const airStartT = airbornePhase ? (airbornePhase.startFrame - 1) / fps : 0.12;
    const airEndT = airbornePhase ? (airbornePhase.endFrame - 1) / fps : Math.max(airStartT + 0.15, cfg.duration * 0.72);
    if (animTimeSec <= airStartT || animTimeSec >= airEndT) {
      return 0;
    }
    const u = (animTimeSec - airStartT) / Math.max(1e-4, airEndT - airStartT);
    return peakHeight * Math.pow(Math.sin(Math.PI * u), 0.78);
  }

  /**
   * Returns normalized airborne progress [0..1] while in Airborne phase, or -1 if grounded.
   */
  public getAirborneProgress(): number {
    if (!this.currentConfig || this.currentPhase !== 'Airborne') return -1;
    const airbornePhase = this.findPhase(this.currentConfig, 'Airborne');
    if (!airbornePhase) return -1;
    const span = Math.max(1, airbornePhase.endFrame - airbornePhase.startFrame);
    return THREE.MathUtils.clamp((this.currentFrame - airbornePhase.startFrame) / span, 0, 1);
  }

  /**
   * Consumes and clears any accumulated root motion displacement for this tick.
   */
  public consumeRootMotionDelta(target: THREE.Vector3 = _kcFallbackRootMotion): THREE.Vector3 {
    target.copy(this.pendingRootMotionDelta);
    this.pendingRootMotionDelta.set(0, 0, 0);
    return target;
  }

  private checkVfxTriggers(cfg: KinematicActionConfig): void {
    // Bitmask allocation: bit 0 = airborne landing dust, bit 1 = peak sparks, bit 2 = weapon trail, bits 8..30 = landingDustFrames[i]
    const landedThisFrame =
      this.prevPhase === 'Airborne' && (this.currentPhase === 'Impact' || this.currentPhase === 'Recovery');

    const dustFrames = cfg.vfx.landingDustFrames;
    if (dustFrames) {
      for (let i = 0; i < dustFrames.length && i < 23; i++) {
        const ldf = dustFrames[i];
        const bit = 1 << (8 + i);
        if ((this.vfxFiredMask & bit) === 0 && (this.currentFrame >= ldf.frame || landedThisFrame)) {
          this.vfxFiredMask |= bit;

          for (let j = 0; j < ldf.bones.length; j++) {
            const bone = this.getBoneByName(ldf.bones[j]);
            if (bone) {
              bone.getWorldPosition(_kcTriggerPosScratch);
              _kcTriggerPosScratch.y = 0; // Dust at ground plane
              this.callbacks.onFootDust?.(_kcTriggerPosScratch, 12);
            }
          }
        }
      }
    } else if (landedThisFrame && (this.vfxFiredMask & 1) === 0) {
      this.vfxFiredMask |= 1;
      if (this.leftFootBone) {
        this.leftFootBone.getWorldPosition(_kcTriggerPosScratch);
        _kcTriggerPosScratch.y = 0;
        this.callbacks.onFootDust?.(_kcTriggerPosScratch, 10);
      }
      if (this.rightFootBone) {
        this.rightFootBone.getWorldPosition(_kcTriggerPosScratch);
        _kcTriggerPosScratch.y = 0;
        this.callbacks.onFootDust?.(_kcTriggerPosScratch, 10);
      }
    }

    // B. Peak Velocity Sparks
    if (cfg.vfx.peakSparksFrame && (this.vfxFiredMask & 2) === 0 && this.currentFrame >= cfg.vfx.peakSparksFrame) {
      this.vfxFiredMask |= 2;
      const bone = this.getBoneByName(cfg.vfx.peakSparksBone || 'mixamorig:RightHand') || this.rightHandBone;
      if (bone) {
        bone.getWorldPosition(_kcTriggerPosScratch);
        const isHeavy = cfg.hitbox?.peakVelocityMs ? cfg.hitbox.peakVelocityMs > 12.0 : false;
        this.callbacks.onPeakSparks?.(_kcTriggerPosScratch, cfg.vfx.peakSparksCount ?? 20, isHeavy);
      }
    }

    // C. Weapon Trail
    if (cfg.vfx.weaponTrailFrames) {
      const { startFrame, endFrame, bone } = cfg.vfx.weaponTrailFrames;
      if ((this.vfxFiredMask & 4) === 0 && this.currentFrame >= startFrame && this.currentFrame <= endFrame) {
        this.vfxFiredMask |= 4;
        const trailBone = this.getBoneByName(bone) || this.rightHandBone;
        if (trailBone) {
          const duration = (endFrame - startFrame + 1) / 60;
          this.callbacks.onWeaponTrail?.(trailBone, duration);
        }
      }
    }
  }

  private checkAudioTriggers(cfg: KinematicActionConfig): void {
    // Bitmask allocation: bit 0 = peak swoosh, bit 1 = peak impact, bit 2 = landing thud, bits 8..30 = footstepFrames[i]
    if (
      cfg.audio.peakSwooshFrame &&
      (this.audioFiredMask & 1) === 0 &&
      this.currentFrame >= cfg.audio.peakSwooshFrame
    ) {
      this.audioFiredMask |= 1;
      this.callbacks.onPeakSwoosh?.(
        cfg.audio.peakSwooshFreq ?? 380,
        cfg.audio.peakSwooshDuration ?? 0.16,
        cfg.hitbox ? cfg.hitbox.peakVelocityMs > 12 : false,
      );
    }

    // Peak impact
    if (
      cfg.audio.peakImpactFrame &&
      (this.audioFiredMask & 2) === 0 &&
      this.currentFrame >= cfg.audio.peakImpactFrame
    ) {
      this.audioFiredMask |= 2;
      this.callbacks.onPeakImpact?.(cfg.audio.peakImpactHeavy ?? false);

      if (cfg.audio.triggersGroundSlam) {
        if (this.rightHandBone) {
          this.rightHandBone.getWorldPosition(_kcTriggerPosScratch);
        } else {
          _kcTriggerPosScratch.set(0, 0, 0);
        }
        _kcTriggerPosScratch.y = 0;
        this.callbacks.onGroundSlam?.(_kcTriggerPosScratch);
      }
    }

    // Footsteps
    const footsteps = cfg.audio.footstepFrames;
    if (footsteps) {
      for (let i = 0; i < footsteps.length && i < 23; i++) {
        const fs = footsteps[i];
        const bit = 1 << (8 + i);
        if ((this.audioFiredMask & bit) === 0 && this.currentFrame >= fs.frame) {
          this.audioFiredMask |= bit;
          this.callbacks.onFootstep?.(fs.heavy ?? false);
        }
      }
    }

    // Airborne landing sound (heavy foot landing; sword ground slam SFX triggers at impact frame in onGroundSlam)
    if (
      this.prevPhase === 'Airborne' &&
      (this.currentPhase === 'Impact' || this.currentPhase === 'Recovery') &&
      (this.audioFiredMask & 4) === 0
    ) {
      this.audioFiredMask |= 4;
      this.callbacks.onLandingThud?.(false);
    }
  }

  private getBoneByName(name: string): THREE.Object3D | null {
    const lower = name.toLowerCase();
    if (lower.includes('hand')) return this.rightHandBone;
    if (lower.includes('leftfoot')) return this.leftFootBone;
    if (lower.includes('rightfoot')) return this.rightFootBone;
    if (lower.includes('hips')) return this.hipsBone;
    return null;
  }
}
