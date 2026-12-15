import * as THREE from 'three';
import type { KinematicCombatController } from '../../../combat/KinematicCombatController';
import type { BossDodgeDirection } from '../../../config/boss/actions/types';
import { configureAction, getOrSplitClip } from '../../../utils/AnimationActionUtils';
import { ModelLoader } from '../../../utils/ModelLoader';
import { BossLifecycleState } from '../combat/BossCombatState';
import type { BossLocomotionAnimator } from './BossLocomotionAnimator';

const DODGE_DIRECTIONS: ReadonlyArray<{ dir: BossDodgeDirection; clipName: string }> = [
  { dir: 'front', clipName: 'dodge_front' },
  { dir: 'back', clipName: 'dodge_back' },
  { dir: 'left', clipName: 'dodge_left' },
  { dir: 'right', clipName: 'dodge_right' },
];

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const FWD_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Controls Malakhor's split directional reposition jumps: lower-body dodge clips,
 * baked hip-yaw-compensated upper guard overlay, crossfade weights, and airborne apex slowdown.
 */
export class BossRepositionLayerController {
  public readonly dodgeLowerActions = new Map<BossDodgeDirection, THREE.AnimationAction>();
  public activeDodgeLowerAction: THREE.AnimationAction | null = null;
  public activeDodgeDirection: BossDodgeDirection | null = null;
  public repositionUpperGuardAction: THREE.AnimationAction | null = null;
  public repositionBaseTimeScale = 0.72;

  public bindClips(
    mixer: THREE.AnimationMixer,
    modelScene: THREE.Group | null,
    rawClips: THREE.AnimationClip[],
    splitClips: Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>,
    idleClip: THREE.AnimationClip | undefined,
    idleSplitUpper: THREE.AnimationClip | undefined,
  ): void {
    this.clearBindings();
    this.repositionUpperGuardAction = this.createUpperGuardAction(
      mixer,
      modelScene,
      rawClips,
      idleClip,
      idleSplitUpper,
    );
    this.bindDirectionalDodgeClips(mixer, rawClips, splitClips);
  }

  private createUpperGuardAction(
    mixer: THREE.AnimationMixer,
    modelScene: THREE.Group | null,
    rawClips: THREE.AnimationClip[],
    idleClip: THREE.AnimationClip | undefined,
    idleSplitUpper: THREE.AnimationClip | undefined,
  ): THREE.AnimationAction | null {
    if (!idleClip || !idleSplitUpper) return null;
    const sampleDodgeClip =
      ModelLoader.findClip(rawClips, 'dodge_back') || ModelLoader.findClip(rawClips, 'dodge_front');
    const repoUpperClip = this.bakeRepositionUpperGuard(
      idleClip,
      idleSplitUpper,
      sampleDodgeClip ?? undefined,
      modelScene,
    );
    return configureAction(mixer.clipAction(repoUpperClip), {
      enabled: true,
      loop: THREE.LoopRepeat,
      clampWhenFinished: false,
      weight: 0.0,
      play: true,
    });
  }

  private bindDirectionalDodgeClips(
    mixer: THREE.AnimationMixer,
    rawClips: THREE.AnimationClip[],
    splitClips: Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>,
  ): void {
    for (let i = 0; i < DODGE_DIRECTIONS.length; i++) {
      const { dir, clipName } = DODGE_DIRECTIONS[i];
      const dodgeClip = ModelLoader.findClip(rawClips, clipName);
      if (!dodgeClip) continue;
      const split = getOrSplitClip(dodgeClip, splitClips);
      const lowerAction = configureAction(mixer.clipAction(split.lower), {
        enabled: false,
        loop: THREE.LoopOnce,
        clampWhenFinished: true,
        weight: 0.0,
      });
      this.dodgeLowerActions.set(dir, lowerAction);
    }
  }

  private bakeRepositionUpperGuard(
    idleClip: THREE.AnimationClip,
    idleSplitUpper: THREE.AnimationClip,
    sampleDodgeClip: THREE.AnimationClip | undefined,
    modelScene: THREE.Group | null,
  ): THREE.AnimationClip {
    const repoUpperClip = idleSplitUpper.clone();
    repoUpperClip.name = `${idleClip.name}__reposition_upper`;

    const idleHipsTrack = findQuatTrack(idleClip, 'hips.quaternion');
    const dodgeHipsTrack = sampleDodgeClip ? findQuatTrack(sampleDodgeClip, 'hips.quaternion') : undefined;
    const spineTrack = findQuatTrack(repoUpperClip, 'spine.quaternion');

    if (idleHipsTrack && dodgeHipsTrack && spineTrack) {
      const qComp = computeHipYawCompensation(idleHipsTrack, dodgeHipsTrack, modelScene);
      premultiplyQuaternionTrack(spineTrack, qComp);
    }
    return repoUpperClip;
  }

  public clearBindings(): void {
    this.dodgeLowerActions.clear();
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    this.repositionUpperGuardAction = null;
  }

  public advanceWeights(loco: BossLocomotionAnimator): void {
    const isStopped = loco.repositionCrossfadeWeight <= 0.001 && !loco.isRepositionActive;

    if (this.activeDodgeLowerAction) {
      if (isStopped) {
        this.activeDodgeLowerAction.setEffectiveWeight(0);
        this.activeDodgeLowerAction.stop();
        this.activeDodgeLowerAction = null;
        this.activeDodgeDirection = null;
      } else {
        this.activeDodgeLowerAction.setEffectiveWeight(loco.repositionCrossfadeWeight);
      }
    }

    if (this.repositionUpperGuardAction) {
      if (isStopped) {
        this.repositionUpperGuardAction.setEffectiveWeight(0);
        if (this.repositionUpperGuardAction.isRunning()) {
          this.repositionUpperGuardAction.stop();
        }
      } else {
        if (!this.repositionUpperGuardAction.isRunning()) {
          this.repositionUpperGuardAction.play();
        }
        this.repositionUpperGuardAction.setEffectiveWeight(loco.repositionCrossfadeWeight);
      }
    }
  }

  public getUpperWeightSum(): number {
    if (this.repositionUpperGuardAction?.isRunning() && this.repositionUpperGuardAction.enabled) {
      return this.repositionUpperGuardAction.getEffectiveWeight();
    }
    return 0;
  }

  public getLowerWeightSum(): number {
    if (this.activeDodgeLowerAction?.isRunning() && this.activeDodgeLowerAction.enabled) {
      return this.activeDodgeLowerAction.getEffectiveWeight();
    }
    return 0;
  }

  public tryApplyFailSafe(): boolean {
    if (!this.activeDodgeLowerAction || !this.repositionUpperGuardAction) return false;
    configureAction(this.activeDodgeLowerAction, { enabled: true, weight: 1.0, play: true });
    configureAction(this.repositionUpperGuardAction, { enabled: true, weight: 1.0, play: true });
    return true;
  }

  public updateAirborneTimeScale(
    kinematicController: KinematicCombatController | null,
    lifecycleState: BossLifecycleState,
    airSlowdowns: Readonly<Record<BossDodgeDirection, number>>,
  ): void {
    if (
      lifecycleState !== BossLifecycleState.Reposition ||
      !this.activeDodgeLowerAction ||
      !kinematicController
    ) {
      return;
    }
    const airProg = kinematicController.getAirborneProgress();
    if (airProg >= 0) {
      const hangSlowdown = airSlowdowns[this.activeDodgeDirection ?? 'back'] ?? 0.60;
      const apexFactor = 1.0 - hangSlowdown * Math.sin(Math.PI * airProg);
      this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * apexFactor);
    } else if (kinematicController.currentPhase === 'Windup') {
      this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * 1.1);
    } else {
      this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale);
    }
  }

  public startJump(
    loco: BossLocomotionAnimator,
    kinematicController: KinematicCombatController | null,
    hadPrevAttack: boolean,
    dir: BossDodgeDirection,
    worldMoveDir: THREE.Vector3,
    distanceMeters: number,
    heightMeters: number,
    timeScale: number,
    fadeDuration: number,
  ): { lowerAction: THREE.AnimationAction | null; duration: number } {
    const lowerAction = this.dodgeLowerActions.get(dir) ?? null;
    this.repositionBaseTimeScale = timeScale;

    this.stopInactiveDodgeActions(loco, hadPrevAttack, dir, lowerAction);
    this.activateUpperGuard(loco.repositionCrossfadeWeight);

    const duration = this.startLowerDodgeAction(
      loco,
      kinematicController,
      lowerAction,
      `dodge_${dir}`,
      worldMoveDir,
      distanceMeters,
      heightMeters,
      timeScale,
      fadeDuration,
    );

    this.activeDodgeLowerAction = lowerAction;
    this.activeDodgeDirection = dir;
    return { lowerAction, duration };
  }

  private stopInactiveDodgeActions(
    loco: BossLocomotionAnimator,
    hadPrevAttack: boolean,
    activeDir: BossDodgeDirection,
    lowerAction: THREE.AnimationAction | null,
  ): void {
    if (
      !hadPrevAttack &&
      loco.repositionCrossfadeWeight > 0.01 &&
      this.activeDodgeLowerAction &&
      this.activeDodgeLowerAction !== lowerAction
    ) {
      this.activeDodgeLowerAction.stop();
      this.activeDodgeLowerAction.setEffectiveWeight(0);
      loco.repositionCrossfadeWeight = 0;
    }

    for (const [key, action] of this.dodgeLowerActions.entries()) {
      if (key !== activeDir) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }
  }

  private activateUpperGuard(weight: number): void {
    if (!this.repositionUpperGuardAction) return;
    configureAction(this.repositionUpperGuardAction, {
      enabled: true,
      paused: false,
      loop: THREE.LoopRepeat,
      timeScale: 1.0,
      weight,
      play: true,
    });
  }

  private startLowerDodgeAction(
    loco: BossLocomotionAnimator,
    kinematicController: KinematicCombatController | null,
    lowerAction: THREE.AnimationAction | null,
    clipName: string,
    worldMoveDir: THREE.Vector3,
    distanceMeters: number,
    heightMeters: number,
    timeScale: number,
    fadeDuration: number,
  ): number {
    if (!lowerAction) {
      loco.isRepositionActive = false;
      loco.isLocomotionActive = true;
      return 1.25;
    }

    configureAction(lowerAction, {
      stopFirst: true,
      reset: true,
      enabled: true,
      paused: false,
      loop: THREE.LoopOnce,
      clampWhenFinished: true,
      timeScale,
      weight: loco.repositionCrossfadeWeight,
      play: true,
    });

    const rawDur = lowerAction.getClip().duration || 0.55;
    const duration = rawDur / Math.max(0.25, timeScale * 0.65);

    if (kinematicController) {
      kinematicController.playAction(clipName, lowerAction, {
        fadeDuration,
        loop: THREE.LoopOnce,
        clampWhenFinished: true,
        timeScale,
        skipMixerFade: true,
      });
      kinematicController.setDodgeMotion(worldMoveDir, distanceMeters, heightMeters);
    }
    return duration;
  }

  public isFinished(): boolean {
    if (!this.activeDodgeLowerAction) return true;
    const dur = this.activeDodgeLowerAction.getClip().duration || 0.55;
    return this.activeDodgeLowerAction.time >= dur * 0.90 || !this.activeDodgeLowerAction.isRunning();
  }

  public reset(): void {
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    for (const action of this.dodgeLowerActions.values()) {
      configureAction(action, { stopFirst: true, reset: true, weight: 0 });
    }
    this.repositionUpperGuardAction?.stop();
    this.repositionUpperGuardAction?.setEffectiveWeight(0);
  }

  public dispose(): void {
    this.repositionUpperGuardAction?.stop();
    for (const action of this.dodgeLowerActions.values()) {
      action.stop();
    }
    this.clearBindings();
  }
}

function findQuatTrack(
  clip: THREE.AnimationClip,
  boneSuffix: string,
): THREE.QuaternionKeyframeTrack | undefined {
  return clip.tracks.find(
    (t): t is THREE.QuaternionKeyframeTrack =>
      t instanceof THREE.QuaternionKeyframeTrack && t.name.toLowerCase().endsWith(boneSuffix),
  );
}

function computeHipYawCompensation(
  idleHipsTrack: THREE.QuaternionKeyframeTrack,
  dodgeHipsTrack: THREE.QuaternionKeyframeTrack,
  modelScene: THREE.Group | null,
): THREE.Quaternion {
  const qIdleHips = new THREE.Quaternion(
    idleHipsTrack.values[0],
    idleHipsTrack.values[1],
    idleHipsTrack.values[2],
    idleHipsTrack.values[3],
  ).normalize();
  const qDodgeHips = new THREE.Quaternion(
    dodgeHipsTrack.values[0],
    dodgeHipsTrack.values[1],
    dodgeHipsTrack.values[2],
    dodgeHipsTrack.values[3],
  ).normalize();

  const armObj =
    modelScene?.getObjectByName('Armature') ||
    modelScene?.getObjectByName('GLTF_created_0') ||
    modelScene?.children.find((c) => c.children.some((ch) => (ch as THREE.Bone).isBone));
  const qArm = armObj ? armObj.quaternion : new THREE.Quaternion();
  const wIdle = qArm.clone().multiply(qIdleHips);
  const wDodge = qArm.clone().multiply(qDodgeHips);

  const fIdle = FWD_AXIS.clone().applyQuaternion(wIdle);
  const fDodge = FWD_AXIS.clone().applyQuaternion(wDodge);
  const yawDelta = Math.atan2(fIdle.x, fIdle.z) - Math.atan2(fDodge.x, fDodge.z);
  const qYawModel = new THREE.Quaternion().setFromAxisAngle(UP_AXIS, yawDelta);
  return wDodge.clone().invert().multiply(qYawModel).multiply(wDodge);
}

function premultiplyQuaternionTrack(
  track: THREE.QuaternionKeyframeTrack,
  qComp: THREE.Quaternion,
): void {
  const vals = track.values;
  const qTmp = new THREE.Quaternion();
  for (let i = 0; i < vals.length; i += 4) {
    qTmp.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]).premultiply(qComp).normalize();
    vals[i] = qTmp.x;
    vals[i + 1] = qTmp.y;
    vals[i + 2] = qTmp.z;
    vals[i + 3] = qTmp.w;
  }
}
