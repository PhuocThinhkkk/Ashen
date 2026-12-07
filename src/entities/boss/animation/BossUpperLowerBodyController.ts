import * as THREE from 'three';
import type { KinematicCombatController } from '../../../combat/KinematicCombatController';
import type { BossDodgeDirection } from '../../../config/boss/actions/types';
import { splitClipByBodyPart } from '../../../utils/AnimationSplitter';
import { ModelLoader } from '../../../utils/ModelLoader';
import { BossLifecycleState, type BossCombatState } from '../combat/BossCombatState';
import type { BossLocomotionAnimator } from './BossLocomotionAnimator';

/**
 * Owns split upper/lower body animation layers, turn-in-place layers,
 * directional reposition dodge layers, full-body action crossfades, and
 * the T-pose zero-weight fail-safe guard.
 */
export class BossUpperLowerBodyController {
  public readonly locomotion: BossLocomotionAnimator;
  public readonly actions = new Map<string, THREE.AnimationAction>();
  public readonly splitClips = new Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();
  public readonly dodgeLowerActions = new Map<BossDodgeDirection, THREE.AnimationAction>();

  public activeDodgeLowerAction: THREE.AnimationAction | null = null;
  public activeDodgeDirection: BossDodgeDirection | null = null;
  public repositionUpperGuardAction: THREE.AnimationAction | null = null;
  public repositionBaseTimeScale = 0.72;
  public isFullBodyExemptAttack = false;

  public currentAction: THREE.AnimationAction | null = null;
  public currentAttackAction: THREE.AnimationAction | null = null;
  public currentActionName = '';
  public currentUpperActionName = 'idle';
  public currentLowerActionName = 'idle';

  public turnLeftAction: THREE.AnimationAction | null = null;
  public turnRightAction: THREE.AnimationAction | null = null;
  public turnUpperIdleAction: THREE.AnimationAction | null = null;
  public turnDirection: 'left' | 'right' | null = null;
  public currentTurnLeftWeight = 0;
  public currentTurnRightWeight = 0;
  public targetTurnLeftWeight = 0;
  public targetTurnRightWeight = 0;

  private mixer: THREE.AnimationMixer | null = null;
  private modelScene: THREE.Group | null = null;
  private rawClips: THREE.AnimationClip[] = [];
  private kinematicController: KinematicCombatController | null = null;

  constructor(locomotion: BossLocomotionAnimator) {
    this.locomotion = locomotion;
  }

  public bindModel(
    mixer: THREE.AnimationMixer,
    modelScene: THREE.Group,
    rawClips: THREE.AnimationClip[],
    kinematicController: KinematicCombatController,
    animations: THREE.AnimationClip[],
  ): void {
    this.mixer = mixer;
    this.modelScene = modelScene;
    this.rawClips = rawClips;
    this.kinematicController = kinematicController;

    this.actions.clear();
    this.currentAction = null;
    this.currentAttackAction = null;
    this.splitClips.clear();
    this.dodgeLowerActions.clear();
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    this.repositionUpperGuardAction = null;

    for (const clip of animations) {
      kinematicController.stripRootMotion(clip);
      const action = mixer.clipAction(clip);
      this.actions.set(clip.name, action);
    }

    const idleClip = ModelLoader.findClip(rawClips, 'idle');
    const sampleDodgeClip =
      ModelLoader.findClip(rawClips, 'dodge_back') || ModelLoader.findClip(rawClips, 'dodge_front');
    if (idleClip) {
      const idleSplit = splitClipByBodyPart(idleClip);
      this.splitClips.set(idleClip.name, idleSplit);
      this.turnUpperIdleAction = mixer.clipAction(idleSplit.upper);
      this.turnUpperIdleAction.enabled = true;
      this.turnUpperIdleAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnUpperIdleAction.clampWhenFinished = false;
      this.turnUpperIdleAction.setEffectiveWeight(0.0);
      this.turnUpperIdleAction.play();

      const repoUpperClip = idleSplit.upper.clone();
      repoUpperClip.name = `${idleClip.name}__reposition_upper`;
      const findQuatTrack = (clip: THREE.AnimationClip, boneSuffix: string) =>
        clip.tracks.find(
          (t): t is THREE.QuaternionKeyframeTrack =>
            t instanceof THREE.QuaternionKeyframeTrack && t.name.toLowerCase().endsWith(boneSuffix),
        );
      const idleHipsTrack = findQuatTrack(idleClip, 'hips.quaternion');
      const dodgeHipsTrack = sampleDodgeClip ? findQuatTrack(sampleDodgeClip, 'hips.quaternion') : undefined;
      const spineTrack = findQuatTrack(repoUpperClip, 'spine.quaternion');
      if (idleHipsTrack && dodgeHipsTrack && spineTrack) {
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
          this.modelScene?.getObjectByName('Armature') ||
          this.modelScene?.getObjectByName('GLTF_created_0') ||
          this.modelScene?.children.find((c) => c.children.some((ch) => (ch as THREE.Bone).isBone));
        const qArm = armObj ? armObj.quaternion.clone() : new THREE.Quaternion();
        const wIdle = qArm.clone().multiply(qIdleHips);
        const wDodge = qArm.clone().multiply(qDodgeHips);
        const fIdle = new THREE.Vector3(0, 0, 1).applyQuaternion(wIdle);
        const fDodge = new THREE.Vector3(0, 0, 1).applyQuaternion(wDodge);
        const yawDelta = Math.atan2(fIdle.x, fIdle.z) - Math.atan2(fDodge.x, fDodge.z);
        const qYawModel = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawDelta);
        const qComp = wDodge.clone().invert().multiply(qYawModel).multiply(wDodge);
        const vals = spineTrack.values;
        const qTmp = new THREE.Quaternion();
        for (let i = 0; i < vals.length; i += 4) {
          qTmp.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]).premultiply(qComp).normalize();
          vals[i] = qTmp.x;
          vals[i + 1] = qTmp.y;
          vals[i + 2] = qTmp.z;
          vals[i + 3] = qTmp.w;
        }
      }

      this.repositionUpperGuardAction = mixer.clipAction(repoUpperClip);
      this.repositionUpperGuardAction.enabled = true;
      this.repositionUpperGuardAction.setLoop(THREE.LoopRepeat, Infinity);
      this.repositionUpperGuardAction.clampWhenFinished = false;
      this.repositionUpperGuardAction.setEffectiveWeight(0.0);
      this.repositionUpperGuardAction.play();
    }

    const dodgeDirs: Array<{ dir: BossDodgeDirection; clipName: string }> = [
      { dir: 'front', clipName: 'dodge_front' },
      { dir: 'back', clipName: 'dodge_back' },
      { dir: 'left', clipName: 'dodge_left' },
      { dir: 'right', clipName: 'dodge_right' },
    ];
    for (let i = 0; i < dodgeDirs.length; i++) {
      const { dir, clipName } = dodgeDirs[i];
      const dodgeClip = ModelLoader.findClip(rawClips, clipName);
      if (dodgeClip) {
        const split = this.splitClips.get(dodgeClip.name) || splitClipByBodyPart(dodgeClip);
        this.splitClips.set(dodgeClip.name, split);
        const lowerAction = mixer.clipAction(split.lower);
        lowerAction.enabled = false;
        lowerAction.setLoop(THREE.LoopOnce, 1);
        lowerAction.clampWhenFinished = true;
        lowerAction.setEffectiveWeight(0.0);
        this.dodgeLowerActions.set(dir, lowerAction);
      }
    }

    const turnLeftClip = ModelLoader.findClip(rawClips, 'turn_left');
    if (turnLeftClip) {
      const split = this.splitClips.get(turnLeftClip.name) || splitClipByBodyPart(turnLeftClip);
      this.splitClips.set(turnLeftClip.name, split);
      this.turnLeftAction = mixer.clipAction(split.lower);
      this.turnLeftAction.enabled = true;
      this.turnLeftAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnLeftAction.clampWhenFinished = false;
      this.turnLeftAction.setEffectiveTimeScale(1.0);
      this.turnLeftAction.setEffectiveWeight(0.0);
      this.turnLeftAction.play();
    }

    const turnRightClip = ModelLoader.findClip(rawClips, 'turn_right');
    if (turnRightClip) {
      const split = this.splitClips.get(turnRightClip.name) || splitClipByBodyPart(turnRightClip);
      this.splitClips.set(turnRightClip.name, split);
      this.turnRightAction = mixer.clipAction(split.lower);
      this.turnRightAction.enabled = true;
      this.turnRightAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnRightAction.clampWhenFinished = false;
      this.turnRightAction.setEffectiveTimeScale(1.0);
      this.turnRightAction.setEffectiveWeight(0.0);
      this.turnRightAction.play();
    }

    this.initLocomotionBlendLayer();
  }

  public clearBindings(): void {
    this.mixer = null;
    this.modelScene = null;
    this.rawClips = [];
    this.kinematicController = null;
    this.actions.clear();
    this.currentAction = null;
    this.currentAttackAction = null;
    this.splitClips.clear();
    this.dodgeLowerActions.clear();
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    this.repositionUpperGuardAction = null;
    this.turnLeftAction = null;
    this.turnRightAction = null;
    this.turnUpperIdleAction = null;
    this.turnDirection = null;
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
    this.targetTurnLeftWeight = 0;
    this.targetTurnRightWeight = 0;
    this.locomotion.clearBindings();
  }

  public initLocomotionBlendLayer(): void {
    this.locomotion.initFromResolver((name) => this.findAction(name));
    this.currentActionName = 'idle';
  }

  public findAction(name: string): THREE.AnimationAction | null {
    let action = this.actions.get(name);
    if (!action) {
      const clip = ModelLoader.findClip(this.rawClips, name);
      if (clip) {
        action = this.actions.get(clip.name);
        if (!action && this.mixer) {
          action = this.mixer.clipAction(clip);
          this.actions.set(clip.name, action);
        }
      }
    }
    return action || null;
  }

  public getActiveTurnWeight(): number {
    const sum = this.currentTurnLeftWeight + this.currentTurnRightWeight;
    return sum < 1.0 ? sum : 1.0;
  }

  public updateLocomotionWeights(delta: number, strafeDir: number, radialFactor: number): void {
    const dominant = this.locomotion.updateWeights(
      delta,
      strafeDir,
      radialFactor,
      this.getActiveTurnWeight(),
      this.currentAction,
    );
    if (dominant !== null) {
      this.currentActionName = dominant;
      if (this.turnDirection === null) {
        this.currentLowerActionName = dominant;
        this.currentUpperActionName = dominant;
      } else {
        this.currentUpperActionName = 'idle';
      }
    }
  }

  public setTurnDirection(dir: 'left' | 'right' | null, hasCurrentAttack: boolean): void {
    this.turnDirection = dir;
    if (dir === 'left') {
      this.targetTurnLeftWeight = 1.0;
      this.targetTurnRightWeight = 0.0;
      this.currentLowerActionName = 'turn_left';
      if (!hasCurrentAttack) {
        this.currentUpperActionName = 'idle';
      }
    } else if (dir === 'right') {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 1.0;
      this.currentLowerActionName = 'turn_right';
      if (!hasCurrentAttack) {
        this.currentUpperActionName = 'idle';
      }
    } else {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 0.0;
      if (!hasCurrentAttack) {
        const base = this.currentActionName || 'idle';
        this.currentLowerActionName = base;
        this.currentUpperActionName = base;
      }
    }
  }

  public updateTurnWeights(delta: number, hasCurrentAttack: boolean, lifecycleState: BossLifecycleState): void {
    if (
      hasCurrentAttack ||
      lifecycleState === BossLifecycleState.Stagger ||
      lifecycleState === BossLifecycleState.Dead
    ) {
      this.turnDirection = null;
      this.targetTurnLeftWeight = 0;
      this.targetTurnRightWeight = 0;
    }

    const blendRate = hasCurrentAttack ? 16.0 : 10.0;
    this.currentTurnLeftWeight = THREE.MathUtils.damp(
      this.currentTurnLeftWeight,
      this.targetTurnLeftWeight,
      blendRate,
      delta,
    );
    this.currentTurnRightWeight = THREE.MathUtils.damp(
      this.currentTurnRightWeight,
      this.targetTurnRightWeight,
      blendRate,
      delta,
    );
    if (this.targetTurnLeftWeight === 0 && this.currentTurnLeftWeight < 0.002) {
      this.currentTurnLeftWeight = 0;
    }
    if (this.targetTurnRightWeight === 0 && this.currentTurnRightWeight < 0.002) {
      this.currentTurnRightWeight = 0;
    }

    const master = this.locomotion.locomotionMasterWeight;
    const totalTurnWeight = this.getActiveTurnWeight();
    const phase = this.locomotion.locomotionPhase;

    if (this.turnLeftAction) {
      const w = this.currentTurnLeftWeight * master;
      if (w <= 0.001) {
        this.turnLeftAction.setEffectiveWeight(0);
        if (this.turnLeftAction.isRunning()) this.turnLeftAction.stop();
      } else {
        this.turnLeftAction.enabled = true;
        if (!this.turnLeftAction.isRunning()) this.turnLeftAction.play();
        const tDur = this.turnLeftAction.getClip().duration;
        if (tDur > 0) {
          this.turnLeftAction.time = phase * tDur;
        }
        this.turnLeftAction.setEffectiveWeight(w);
      }
    }

    if (this.turnRightAction) {
      const w = this.currentTurnRightWeight * master;
      if (w <= 0.001) {
        this.turnRightAction.setEffectiveWeight(0);
        if (this.turnRightAction.isRunning()) this.turnRightAction.stop();
      } else {
        this.turnRightAction.enabled = true;
        if (!this.turnRightAction.isRunning()) this.turnRightAction.play();
        const tDur = this.turnRightAction.getClip().duration;
        if (tDur > 0) {
          this.turnRightAction.time = phase * tDur;
        }
        this.turnRightAction.setEffectiveWeight(w);
      }
    }

    if (this.turnUpperIdleAction) {
      const w = totalTurnWeight * master;
      if (w <= 0.001) {
        this.turnUpperIdleAction.setEffectiveWeight(0);
        if (this.turnUpperIdleAction.isRunning()) this.turnUpperIdleAction.stop();
      } else {
        this.turnUpperIdleAction.enabled = true;
        if (!this.turnUpperIdleAction.isRunning()) this.turnUpperIdleAction.play();
        this.turnUpperIdleAction.setEffectiveWeight(w);
      }
    }
  }

  public advanceCrossfade(delta: number): void {
    const loco = this.locomotion;
    const fadeDur = Math.max(0.08, loco.locomotionFadeDuration);
    const step = delta / fadeDur;

    if (loco.isRepositionActive) {
      loco.locomotionMasterWeight = Math.max(0.0, loco.locomotionMasterWeight - step);
      loco.repositionCrossfadeWeight = Math.min(1.0, loco.repositionCrossfadeWeight + step);
    } else if (loco.isLocomotionActive) {
      loco.locomotionMasterWeight = Math.min(1.0, loco.locomotionMasterWeight + step);
      loco.repositionCrossfadeWeight = Math.max(0.0, loco.repositionCrossfadeWeight - step);
    } else {
      loco.locomotionMasterWeight = Math.max(0.0, loco.locomotionMasterWeight - step);
      loco.repositionCrossfadeWeight = Math.max(0.0, loco.repositionCrossfadeWeight - step);
    }

    if (this.activeDodgeLowerAction) {
      if (loco.repositionCrossfadeWeight <= 0.001 && !loco.isRepositionActive) {
        this.activeDodgeLowerAction.setEffectiveWeight(0);
        this.activeDodgeLowerAction.stop();
        this.activeDodgeLowerAction = null;
        this.activeDodgeDirection = null;
      } else {
        this.activeDodgeLowerAction.setEffectiveWeight(loco.repositionCrossfadeWeight);
      }
    }

    if (this.repositionUpperGuardAction) {
      if (loco.repositionCrossfadeWeight <= 0.001 && !loco.isRepositionActive) {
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

    const fullBodyWeight = Math.max(0.0, 1.0 - loco.locomotionMasterWeight - loco.repositionCrossfadeWeight);

    if (loco.outgoingAction) {
      const targetOutWeight = Math.max(
        0.0,
        1.0 - Math.max(loco.locomotionMasterWeight, loco.repositionCrossfadeWeight),
      );
      if (loco.isLocomotionActive && loco.locomotionMasterWeight >= 1.0) {
        loco.outgoingAction.stop();
        loco.outgoingAction.setEffectiveWeight(0);
        loco.outgoingAction = null;
      } else if (loco.isRepositionActive && loco.repositionCrossfadeWeight >= 1.0) {
        loco.outgoingAction.stop();
        loco.outgoingAction.setEffectiveWeight(0);
        loco.outgoingAction = null;
      } else if (loco.isLocomotionActive || loco.isRepositionActive) {
        loco.outgoingAction.setEffectiveWeight(targetOutWeight);
      }
    }

    if (!loco.isLocomotionActive && !loco.isRepositionActive) {
      const activeFullBody =
        this.currentAttackAction ??
        (this.currentAction !== loco.idleAction && this.currentAction !== this.activeDodgeLowerAction
          ? this.currentAction
          : null);
      if (activeFullBody && (!loco.outgoingAction || !loco.outgoingAction.isRunning())) {
        activeFullBody.setEffectiveWeight(fullBodyWeight);
      }
    }

    if (loco.outgoingAction && !loco.outgoingAction.isRunning()) {
      loco.outgoingAction = null;
    }
  }

  public getRunningFullBodyWeightSum(): number {
    let sum = 0;
    const loco = this.locomotion;
    const idle = loco.idleAction;
    const fwd = loco.walkForwardAction;
    const back = loco.walkBackAction;
    const left = loco.strafeLeftAction;
    const right = loco.strafeRightAction;
    const run = loco.runAction;
    const atk = this.currentAttackAction;
    const curr = this.currentAction;
    const out = loco.outgoingAction;
    const locoSet = loco.locoActionSet;

    if (idle && idle.isRunning() && idle.enabled && !idle.paused) sum += idle.getEffectiveWeight();
    if (fwd && fwd.isRunning() && fwd.enabled && !fwd.paused) sum += fwd.getEffectiveWeight();
    if (back && back.isRunning() && back.enabled && !back.paused) sum += back.getEffectiveWeight();
    if (left && left.isRunning() && left.enabled && !left.paused) sum += left.getEffectiveWeight();
    if (right && right.isRunning() && right.enabled && !right.paused) sum += right.getEffectiveWeight();
    if (run && run.isRunning() && run.enabled && !run.paused) sum += run.getEffectiveWeight();
    if (atk && !locoSet.has(atk) && atk.isRunning() && atk.enabled && !atk.paused) {
      sum += atk.getEffectiveWeight();
    }
    if (curr && curr !== atk && !locoSet.has(curr) && curr.isRunning() && curr.enabled && !curr.paused) {
      sum += curr.getEffectiveWeight();
    }
    if (out && out !== atk && out !== curr && !locoSet.has(out) && out.isRunning() && out.enabled && !out.paused) {
      sum += out.getEffectiveWeight();
    }
    return sum;
  }

  public updateFrame(
    delta: number,
    worldPos: THREE.Vector3,
    combatState: BossCombatState,
    hasCurrentAttack: boolean,
    airSlowdowns: Readonly<Record<BossDodgeDirection, number>>,
  ): void {
    const loco = this.locomotion;
    const activeTurnWeight = this.getActiveTurnWeight();
    loco.updateStridePhase(delta, worldPos, activeTurnWeight);

    this.advanceCrossfade(delta);
    this.updateTurnWeights(delta, hasCurrentAttack, combatState.lifecycleState);
    if (!loco.isLocomotionActive || loco.hasStartedRecoveryBlend) {
      this.updateLocomotionWeights(delta, 0, 0);
    }

    if (this.mixer) {
      const fullBodyWeightSum = this.getRunningFullBodyWeightSum();
      let upperWeightSum = fullBodyWeightSum;
      if (this.turnUpperIdleAction?.isRunning() && this.turnUpperIdleAction.enabled) {
        upperWeightSum += this.turnUpperIdleAction.getEffectiveWeight();
      }
      if (this.repositionUpperGuardAction?.isRunning() && this.repositionUpperGuardAction.enabled) {
        upperWeightSum += this.repositionUpperGuardAction.getEffectiveWeight();
      }

      let lowerWeightSum = fullBodyWeightSum;
      if (this.turnLeftAction?.isRunning() && this.turnLeftAction.enabled) {
        lowerWeightSum += this.turnLeftAction.getEffectiveWeight();
      }
      if (this.turnRightAction?.isRunning() && this.turnRightAction.enabled) {
        lowerWeightSum += this.turnRightAction.getEffectiveWeight();
      }
      if (this.activeDodgeLowerAction?.isRunning() && this.activeDodgeLowerAction.enabled) {
        lowerWeightSum += this.activeDodgeLowerAction.getEffectiveWeight();
      }

      if (
        combatState.lifecycleState !== BossLifecycleState.Dead &&
        (upperWeightSum < 0.05 || lowerWeightSum < 0.05)
      ) {
        if (loco.isRepositionActive && this.activeDodgeLowerAction && this.repositionUpperGuardAction) {
          this.activeDodgeLowerAction.enabled = true;
          this.activeDodgeLowerAction.setEffectiveWeight(1.0);
          this.activeDodgeLowerAction.play();
          this.repositionUpperGuardAction.enabled = true;
          this.repositionUpperGuardAction.setEffectiveWeight(1.0);
          this.repositionUpperGuardAction.play();
        } else if (this.currentAttackAction && this.currentAttackAction.isRunning()) {
          this.currentAttackAction.enabled = true;
          this.currentAttackAction.setEffectiveWeight(1.0);
        } else if (
          !loco.isLocomotionActive &&
          this.currentAction &&
          this.currentAction !== loco.idleAction &&
          this.currentAction.isRunning()
        ) {
          this.currentAction.enabled = true;
          this.currentAction.setEffectiveWeight(1.0);
        } else if (loco.idleAction) {
          loco.idleAction.enabled = true;
          loco.idleAction.paused = false;
          loco.idleAction.setEffectiveTimeScale(1.0);
          loco.idleAction.play();
          loco.idleAction.setEffectiveWeight(1.0);
          if (
            !hasCurrentAttack &&
            combatState.lifecycleState !== BossLifecycleState.PhaseTransition &&
            combatState.lifecycleState !== BossLifecycleState.Stagger
          ) {
            loco.isLocomotionActive = true;
            loco.locomotionMasterWeight = Math.max(loco.locomotionMasterWeight, 1.0);
          }
        }
      }

      if (
        combatState.lifecycleState === BossLifecycleState.Reposition &&
        this.activeDodgeLowerAction &&
        this.kinematicController
      ) {
        const airProg = this.kinematicController.getAirborneProgress();
        if (airProg >= 0) {
          const hangSlowdown = airSlowdowns[this.activeDodgeDirection ?? 'back'] ?? 0.60;
          const apexFactor = 1.0 - hangSlowdown * Math.sin(Math.PI * airProg);
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * apexFactor);
        } else if (this.kinematicController.currentPhase === 'Windup') {
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * 1.1);
        } else {
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale);
        }
      }

      this.mixer.update(delta);
    }
  }

  public startAttackAction(
    clipName: string,
    timeScale: number,
    fadeDuration = 0.18,
    groupPosition?: THREE.Vector3,
  ): THREE.AnimationAction | null {
    const loco = this.locomotion;
    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning()
        ? this.currentAttackAction
        : null;
    loco.isLocomotionActive = false;
    loco.isRepositionActive = false;
    loco.locomotionFadeDuration = fadeDuration;
    loco.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null, true);
    this.isFullBodyExemptAttack = true;
    if (groupPosition) {
      groupPosition.y = 0;
    }

    let fullAction = this.actions.get(clipName) || null;
    if (!fullAction) {
      const clip = ModelLoader.findClip(this.rawClips, clipName);
      if (clip) {
        fullAction = this.actions.get(clip.name) || null;
        if (!fullAction && this.mixer) {
          fullAction = this.mixer.clipAction(clip);
          this.actions.set(clip.name, fullAction);
        }
      }
    }

    for (const action of this.actions.values()) {
      if (action !== fullAction && action !== prevAttack && !loco.locoActionSet.has(action)) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }

    if (fullAction) {
      fullAction.stop();
      fullAction.reset();
      fullAction.enabled = true;
      fullAction.paused = false;
      fullAction.setLoop(THREE.LoopOnce, 1);
      fullAction.clampWhenFinished = true;
      fullAction.setEffectiveTimeScale(timeScale);

      if (prevAttack && prevAttack !== fullAction) {
        loco.locomotionMasterWeight = 0;
        loco.repositionCrossfadeWeight = 0;
        this.currentTurnLeftWeight = 0;
        this.currentTurnRightWeight = 0;
        loco.outgoingAction = prevAttack;
        fullAction.setEffectiveWeight(1.0);
        prevAttack.crossFadeTo(fullAction, fadeDuration, false);
        fullAction.play();
      } else {
        loco.outgoingAction = null;
        const incomingWeight = Math.max(0.0, 1.0 - loco.locomotionMasterWeight - loco.repositionCrossfadeWeight);
        fullAction.setEffectiveWeight(incomingWeight);
        fullAction.play();
      }
    }

    if (this.kinematicController && fullAction) {
      this.kinematicController.playAction(clipName, fullAction, {
        fadeDuration,
        loop: THREE.LoopOnce,
        clampWhenFinished: true,
        timeScale,
        skipMixerFade: true,
      });
    }

    this.currentAttackAction = fullAction;
    this.currentAction = fullAction;
    this.currentActionName = clipName;
    this.currentUpperActionName = clipName;
    this.currentLowerActionName = clipName;
    return fullAction;
  }

  public startRepositionJump(
    dir: BossDodgeDirection,
    worldMoveDir: THREE.Vector3,
    distanceMeters: number,
    heightMeters = 1.15,
    timeScale = 0.65,
    fadeDuration = 0.14,
  ): number {
    const loco = this.locomotion;
    const lowerAction = this.dodgeLowerActions.get(dir) ?? null;
    const clipName = `dodge_${dir}`;

    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning()
        ? this.currentAttackAction
        : null;

    this.currentAttackAction = null;
    loco.isLocomotionActive = false;
    loco.isRepositionActive = true;
    this.isFullBodyExemptAttack = false;
    loco.hasStartedRecoveryBlend = false;
    this.repositionBaseTimeScale = timeScale;
    loco.locomotionFadeDuration = Math.max(0.08, fadeDuration);
    this.setTurnDirection(null, false);

    if (prevAttack) {
      loco.locomotionMasterWeight = 0;
      loco.repositionCrossfadeWeight = 0;
      loco.outgoingAction = prevAttack;
    } else if (
      loco.repositionCrossfadeWeight > 0.01 &&
      this.activeDodgeLowerAction &&
      this.activeDodgeLowerAction !== lowerAction
    ) {
      this.activeDodgeLowerAction.stop();
      this.activeDodgeLowerAction.setEffectiveWeight(0);
      loco.repositionCrossfadeWeight = 0;
    }

    for (const [key, action] of this.dodgeLowerActions.entries()) {
      if (key !== dir) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }

    if (this.repositionUpperGuardAction) {
      this.repositionUpperGuardAction.enabled = true;
      this.repositionUpperGuardAction.paused = false;
      this.repositionUpperGuardAction.setLoop(THREE.LoopRepeat, Infinity);
      this.repositionUpperGuardAction.setEffectiveTimeScale(1.0);
      if (!this.repositionUpperGuardAction.isRunning()) {
        this.repositionUpperGuardAction.play();
      }
      this.repositionUpperGuardAction.setEffectiveWeight(loco.repositionCrossfadeWeight);
    }

    let duration = 1.25;
    if (lowerAction) {
      lowerAction.stop();
      lowerAction.reset();
      lowerAction.enabled = true;
      lowerAction.paused = false;
      lowerAction.setLoop(THREE.LoopOnce, 1);
      lowerAction.clampWhenFinished = true;
      lowerAction.setEffectiveTimeScale(timeScale);
      lowerAction.setEffectiveWeight(loco.repositionCrossfadeWeight);
      lowerAction.play();
      const rawDur = lowerAction.getClip().duration || 0.55;
      duration = rawDur / Math.max(0.25, timeScale * 0.65);
      if (this.kinematicController) {
        this.kinematicController.playAction(clipName, lowerAction, {
          fadeDuration,
          loop: THREE.LoopOnce,
          clampWhenFinished: true,
          timeScale,
          skipMixerFade: true,
        });
        this.kinematicController.setDodgeMotion(worldMoveDir, distanceMeters, heightMeters);
      }
    } else {
      loco.isRepositionActive = false;
      loco.isLocomotionActive = true;
    }

    this.activeDodgeLowerAction = lowerAction;
    this.activeDodgeDirection = dir;
    this.currentAction = lowerAction;
    this.currentActionName = clipName;
    this.currentUpperActionName = 'idle';
    this.currentLowerActionName = clipName;
    return duration;
  }

  public isRepositionJumpFinished(): boolean {
    if (!this.activeDodgeLowerAction) return true;
    const dur = this.activeDodgeLowerAction.getClip().duration || 0.55;
    return this.activeDodgeLowerAction.time >= dur * 0.90 || !this.activeDodgeLowerAction.isRunning();
  }

  public beginRecoveryBlendToIdle(fadeDuration = 0.40): void {
    const loco = this.locomotion;
    if (loco.hasStartedRecoveryBlend) return;
    loco.hasStartedRecoveryBlend = true;
    const finishing =
      this.currentAttackAction ??
      (this.currentAction && this.currentAction !== loco.idleAction ? this.currentAction : null);
    loco.outgoingAction = finishing && finishing.isRunning() ? finishing : null;
    loco.isLocomotionActive = true;
    loco.locomotionFadeDuration = Math.max(0.12, fadeDuration);
    loco.resetWeightsToIdle();

    if (loco.idleAction) {
      loco.idleAction.enabled = true;
      loco.idleAction.paused = false;
      loco.idleAction.setEffectiveTimeScale(1.0);
      if (!loco.idleAction.isRunning()) {
        loco.idleAction.play();
      }
    }
  }

  public returnToLocomotion(fadeDuration = 0.34): void {
    const loco = this.locomotion;
    const finishing =
      this.currentAttackAction ??
      (this.currentAction && this.currentAction !== loco.idleAction ? this.currentAction : null);

    for (const action of this.actions.values()) {
      if (action !== finishing && !loco.locoActionSet.has(action)) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }

    const alreadyBlendingOut =
      loco.hasStartedRecoveryBlend &&
      loco.isLocomotionActive &&
      loco.outgoingAction === finishing;
    if (!alreadyBlendingOut) {
      loco.outgoingAction = finishing && finishing.isRunning() && !loco.isRepositionActive ? finishing : null;
      loco.locomotionFadeDuration = fadeDuration;
    }
    loco.hasStartedRecoveryBlend = false;
    this.currentAttackAction = null;
    this.isFullBodyExemptAttack = false;
    loco.isRepositionActive = false;
    loco.isLocomotionActive = true;

    if (loco.idleAction) {
      loco.idleAction.enabled = true;
      loco.idleAction.paused = false;
      loco.idleAction.setEffectiveTimeScale(1.0);
      if (!loco.idleAction.isRunning()) {
        loco.idleAction.play();
      }
    }

    this.currentAction = loco.idleAction;
    this.currentActionName = 'idle';
    this.currentUpperActionName = 'idle';
    if (this.turnDirection === null) {
      this.currentLowerActionName = 'idle';
    }
  }

  public playAction(
    name: string,
    fadeDuration = 0.2,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopRepeat,
    clampWhenFinished = false,
    timeScale = 1.0,
    hasCurrentAttack = false,
  ): THREE.AnimationAction | null {
    const loco = this.locomotion;
    let action = this.actions.get(name);
    if (!action) {
      const clip = ModelLoader.findClip(this.rawClips, name);
      if (clip) {
        action = this.actions.get(clip.name);
      }
    }
    if (!action) return null;

    const isIdleTarget = action === loco.idleAction;
    if (isIdleTarget && loop === THREE.LoopRepeat) {
      this.returnToLocomotion(fadeDuration);
      return action;
    }

    if (this.currentAction === action && action.isRunning()) {
      action.setEffectiveTimeScale(timeScale);
      return action;
    }

    loco.isLocomotionActive = false;
    loco.isRepositionActive = false;
    loco.locomotionFadeDuration = fadeDuration;
    loco.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null, hasCurrentAttack);

    const prevNonLoco =
      this.currentAction &&
      this.currentAction !== loco.idleAction &&
      this.currentAction !== this.activeDodgeLowerAction &&
      this.currentAction.isRunning()
        ? this.currentAction
        : null;

    for (const a of this.actions.values()) {
      if (a !== action && a !== prevNonLoco && !loco.locoActionSet.has(a)) {
        a.stop();
        a.setEffectiveWeight(0);
      }
    }

    action.stop();
    action.reset();
    action.enabled = true;
    action.paused = false;
    action.setLoop(loop, loop === THREE.LoopRepeat ? Infinity : 1);
    action.clampWhenFinished = clampWhenFinished;
    action.setEffectiveTimeScale(timeScale);

    if (prevNonLoco && prevNonLoco !== action) {
      loco.locomotionMasterWeight = 0;
      this.currentTurnLeftWeight = 0;
      this.currentTurnRightWeight = 0;
      loco.outgoingAction = prevNonLoco;
      action.setEffectiveWeight(1.0);
      prevNonLoco.crossFadeTo(action, fadeDuration, false);
      action.play();
    } else {
      loco.outgoingAction = null;
      action.setEffectiveWeight(1.0 - loco.locomotionMasterWeight);
      action.play();
    }

    if (this.kinematicController) {
      this.kinematicController.playAction(name, action, {
        fadeDuration,
        loop,
        clampWhenFinished,
        timeScale,
        skipMixerFade: true,
      });
    }

    this.currentAction = action;
    this.currentActionName = name;
    this.currentUpperActionName = name;
    this.currentLowerActionName = name;
    return action;
  }

  public clearActiveAttackAction(): void {
    if (this.currentAttackAction) {
      this.currentAction = this.currentAttackAction;
      this.currentAttackAction = null;
    }
  }

  public faceTarget(
    bossGroup: THREE.Group,
    targetPos: THREE.Vector3,
    turnRateOrMaxTurnRate: number,
    delta: number | undefined,
    isActivelyMoving: boolean,
    isBlockedByAttackOrStagger: boolean,
  ): void {
    if (isBlockedByAttackOrStagger) {
      this.setTurnDirection(null, true);
      return;
    }

    const dx = targetPos.x - bossGroup.position.x;
    const dz = targetPos.z - bossGroup.position.z;
    const targetAngle = Math.atan2(-dx, -dz);

    let diff = targetAngle - bossGroup.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const absDiff = Math.abs(diff);

    if (isActivelyMoving && absDiff <= 0.70) {
      this.setTurnDirection(null, false);
      if (absDiff > 0.015) {
        if (delta !== undefined) {
          const maxStep = turnRateOrMaxTurnRate * delta;
          bossGroup.rotation.y += Math.sign(diff) * Math.min(absDiff, maxStep);
        } else {
          bossGroup.rotation.y += diff * Math.min(1.0, turnRateOrMaxTurnRate);
        }
      }
      return;
    }

    const enterThreshold = 0.11;
    const exitThreshold = 0.035;
    if (this.turnDirection === null) {
      if (diff > enterThreshold) {
        this.setTurnDirection('left', false);
      } else if (diff < -enterThreshold) {
        this.setTurnDirection('right', false);
      } else {
        return;
      }
    } else if (this.turnDirection === 'left') {
      if (diff < -enterThreshold) {
        this.setTurnDirection('right', false);
      } else if (diff <= exitThreshold) {
        this.setTurnDirection(null, false);
        return;
      }
    } else {
      if (diff > enterThreshold) {
        this.setTurnDirection('left', false);
      } else if (diff >= -exitThreshold) {
        this.setTurnDirection(null, false);
        return;
      }
    }

    const activeTurnWeight = diff > 0 ? this.currentTurnLeftWeight : this.currentTurnRightWeight;
    const hasTurnActions = this.turnLeftAction !== null || this.turnRightAction !== null;
    const syncScale = hasTurnActions ? Math.min(1.0, activeTurnWeight) : 1.0;
    if (syncScale <= 0.01) {
      return;
    }

    if (delta !== undefined) {
      const maxStep = turnRateOrMaxTurnRate * delta * syncScale;
      const step = Math.sign(diff) * Math.min(absDiff, maxStep);
      bossGroup.rotation.y += step;
    } else {
      bossGroup.rotation.y += diff * Math.min(1.0, turnRateOrMaxTurnRate) * syncScale;
    }
  }

  public reset(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    for (const action of this.actions.values()) {
      action.stop();
      action.reset();
      action.enabled = true;
      action.setEffectiveWeight(1.0);
      action.setEffectiveTimeScale(1.0);
      action.clampWhenFinished = false;
      action.paused = false;
    }

    this.currentAction = null;
    this.currentAttackAction = null;
    this.currentActionName = 'idle';
    this.currentUpperActionName = 'idle';
    this.currentLowerActionName = 'idle';
    this.isFullBodyExemptAttack = false;

    this.locomotion.reset();

    this.setTurnDirection(null, false);
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    for (const action of this.dodgeLowerActions.values()) {
      action.stop();
      action.reset();
      action.setEffectiveWeight(0);
    }
    this.repositionUpperGuardAction?.stop();
    this.repositionUpperGuardAction?.setEffectiveWeight(0);
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
    this.targetTurnLeftWeight = 0;
    this.targetTurnRightWeight = 0;
    this.turnLeftAction?.setEffectiveWeight(0);
    this.turnRightAction?.setEffectiveWeight(0);
    this.turnUpperIdleAction?.setEffectiveWeight(0);

    this.initLocomotionBlendLayer();
    this.mixer?.update(0);
  }

  public dispose(): void {
    this.turnLeftAction?.stop();
    this.turnRightAction?.stop();
    this.turnUpperIdleAction?.stop();
    this.repositionUpperGuardAction?.stop();
    for (const action of this.dodgeLowerActions.values()) {
      action.stop();
    }
    this.dodgeLowerActions.clear();
    this.splitClips.clear();
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    this.clearBindings();
  }
}
