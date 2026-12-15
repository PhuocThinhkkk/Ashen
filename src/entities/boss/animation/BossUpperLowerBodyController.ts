import * as THREE from 'three';
import type { KinematicCombatController } from '../../../combat/KinematicCombatController';
import type { BossDodgeDirection } from '../../../config/boss/actions/types';
import { splitClipByBodyPart } from '../../../utils/AnimationSplitter';
import { ModelLoader } from '../../../utils/ModelLoader';
import { BossLifecycleState, type BossCombatState } from '../combat/BossCombatState';
import type { BossLocomotionAnimator } from './BossLocomotionAnimator';
import { BossTurnLayerController } from './BossTurnLayerController';
import { BossRepositionLayerController } from './BossRepositionLayerController';

/**
 * Facade coordinating Malakhor's full-body action crossfades, locomotion blend tree,
 * turn-in-place footwork layer, directional reposition dodge layer, and T-pose fail-safe guard.
 */
export class BossUpperLowerBodyController {
  public readonly locomotion: BossLocomotionAnimator;
  public readonly turnLayer = new BossTurnLayerController();
  public readonly repositionLayer = new BossRepositionLayerController();
  public readonly actions = new Map<string, THREE.AnimationAction>();
  public readonly splitClips = new Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();

  public isFullBodyExemptAttack = false;
  public currentAction: THREE.AnimationAction | null = null;
  public currentAttackAction: THREE.AnimationAction | null = null;
  public currentActionName = '';
  public currentUpperActionName = 'idle';
  public currentLowerActionName = 'idle';

  private mixer: THREE.AnimationMixer | null = null;
  private rawClips: THREE.AnimationClip[] = [];
  private kinematicController: KinematicCombatController | null = null;
  private readonly onTurnDirChanged = (dir: 'left' | 'right' | null, hasAttack: boolean) => {
    this.setTurnDirection(dir, hasAttack);
  };

  constructor(locomotion: BossLocomotionAnimator) {
    this.locomotion = locomotion;
  }

  // --- Pass-through facade accessors preserving BossCharacter & GameTestHooks contracts ---
  public get dodgeLowerActions(): Map<BossDodgeDirection, THREE.AnimationAction> {
    return this.repositionLayer.dodgeLowerActions;
  }
  public get activeDodgeLowerAction(): THREE.AnimationAction | null {
    return this.repositionLayer.activeDodgeLowerAction;
  }
  public set activeDodgeLowerAction(v: THREE.AnimationAction | null) {
    this.repositionLayer.activeDodgeLowerAction = v;
  }
  public get activeDodgeDirection(): BossDodgeDirection | null {
    return this.repositionLayer.activeDodgeDirection;
  }
  public set activeDodgeDirection(v: BossDodgeDirection | null) {
    this.repositionLayer.activeDodgeDirection = v;
  }
  public get repositionUpperGuardAction(): THREE.AnimationAction | null {
    return this.repositionLayer.repositionUpperGuardAction;
  }
  public set repositionUpperGuardAction(v: THREE.AnimationAction | null) {
    this.repositionLayer.repositionUpperGuardAction = v;
  }
  public get repositionBaseTimeScale(): number {
    return this.repositionLayer.repositionBaseTimeScale;
  }
  public set repositionBaseTimeScale(v: number) {
    this.repositionLayer.repositionBaseTimeScale = v;
  }
  public get turnLeftAction(): THREE.AnimationAction | null {
    return this.turnLayer.turnLeftAction;
  }
  public set turnLeftAction(v: THREE.AnimationAction | null) {
    this.turnLayer.turnLeftAction = v;
  }
  public get turnRightAction(): THREE.AnimationAction | null {
    return this.turnLayer.turnRightAction;
  }
  public set turnRightAction(v: THREE.AnimationAction | null) {
    this.turnLayer.turnRightAction = v;
  }
  public get turnUpperIdleAction(): THREE.AnimationAction | null {
    return this.turnLayer.turnUpperIdleAction;
  }
  public set turnUpperIdleAction(v: THREE.AnimationAction | null) {
    this.turnLayer.turnUpperIdleAction = v;
  }
  public get turnDirection(): 'left' | 'right' | null {
    return this.turnLayer.turnDirection;
  }
  public set turnDirection(v: 'left' | 'right' | null) {
    this.turnLayer.turnDirection = v;
  }
  public get currentTurnLeftWeight(): number {
    return this.turnLayer.currentTurnLeftWeight;
  }
  public set currentTurnLeftWeight(v: number) {
    this.turnLayer.currentTurnLeftWeight = v;
  }
  public get currentTurnRightWeight(): number {
    return this.turnLayer.currentTurnRightWeight;
  }
  public set currentTurnRightWeight(v: number) {
    this.turnLayer.currentTurnRightWeight = v;
  }
  public get targetTurnLeftWeight(): number {
    return this.turnLayer.targetTurnLeftWeight;
  }
  public set targetTurnLeftWeight(v: number) {
    this.turnLayer.targetTurnLeftWeight = v;
  }
  public get targetTurnRightWeight(): number {
    return this.turnLayer.targetTurnRightWeight;
  }
  public set targetTurnRightWeight(v: number) {
    this.turnLayer.targetTurnRightWeight = v;
  }

  public bindModel(
    mixer: THREE.AnimationMixer,
    modelScene: THREE.Group,
    rawClips: THREE.AnimationClip[],
    kinematicController: KinematicCombatController,
    animations: THREE.AnimationClip[],
  ): void {
    this.mixer = mixer;
    this.rawClips = rawClips;
    this.kinematicController = kinematicController;

    this.actions.clear();
    this.currentAction = null;
    this.currentAttackAction = null;
    this.splitClips.clear();

    for (const clip of animations) {
      kinematicController.stripRootMotion(clip);
      const action = mixer.clipAction(clip);
      this.actions.set(clip.name, action);
    }

    const idleClip = ModelLoader.findClip(rawClips, 'idle');
    let idleSplitUpper: THREE.AnimationClip | undefined;
    if (idleClip) {
      const idleSplit = splitClipByBodyPart(idleClip);
      this.splitClips.set(idleClip.name, idleSplit);
      idleSplitUpper = idleSplit.upper;
    }

    this.turnLayer.bindClips(mixer, rawClips, this.splitClips, idleSplitUpper);
    this.repositionLayer.bindClips(mixer, modelScene, rawClips, this.splitClips, idleClip ?? undefined, idleSplitUpper);
    this.initLocomotionBlendLayer();
  }

  public clearBindings(): void {
    this.mixer = null;
    this.rawClips = [];
    this.kinematicController = null;
    this.actions.clear();
    this.currentAction = null;
    this.currentAttackAction = null;
    this.splitClips.clear();
    this.turnLayer.clearBindings();
    this.repositionLayer.clearBindings();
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
    return this.turnLayer.getActiveTurnWeight();
  }

  public updateLocomotionWeights(delta: number, strafeDir: number, radialFactor: number): void {
    const dominant = this.locomotion.updateWeights(
      delta,
      strafeDir,
      radialFactor,
      this.turnLayer.getActiveTurnWeight(),
      this.currentAction,
    );
    if (dominant !== null) {
      this.currentActionName = dominant;
      if (this.turnLayer.turnDirection === null) {
        this.currentLowerActionName = dominant;
        this.currentUpperActionName = dominant;
      } else {
        this.currentUpperActionName = 'idle';
      }
    }
  }

  public setTurnDirection(dir: 'left' | 'right' | null, hasCurrentAttack: boolean): void {
    this.turnLayer.setDirection(dir);
    if (dir === 'left') {
      this.currentLowerActionName = 'turn_left';
      if (!hasCurrentAttack) this.currentUpperActionName = 'idle';
    } else if (dir === 'right') {
      this.currentLowerActionName = 'turn_right';
      if (!hasCurrentAttack) this.currentUpperActionName = 'idle';
    } else if (!hasCurrentAttack) {
      const base = this.currentActionName || 'idle';
      this.currentLowerActionName = base;
      this.currentUpperActionName = base;
    }
  }

  public updateTurnWeights(delta: number, hasCurrentAttack: boolean, lifecycleState: BossLifecycleState): void {
    this.turnLayer.updateWeights(
      delta,
      hasCurrentAttack,
      lifecycleState,
      this.locomotion.locomotionMasterWeight,
      this.locomotion.locomotionPhase,
    );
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

    this.repositionLayer.advanceWeights(loco);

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
        (this.currentAction !== loco.idleAction &&
        this.currentAction !== this.repositionLayer.activeDodgeLowerAction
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
    loco.updateStridePhase(delta, worldPos, this.turnLayer.getActiveTurnWeight());

    this.advanceCrossfade(delta);
    this.updateTurnWeights(delta, hasCurrentAttack, combatState.lifecycleState);
    if (!loco.isLocomotionActive || loco.hasStartedRecoveryBlend) {
      this.updateLocomotionWeights(delta, 0, 0);
    }

    if (!this.mixer) return;

    const fullBodyWeightSum = this.getRunningFullBodyWeightSum();
    const upperWeightSum =
      fullBodyWeightSum + this.turnLayer.getUpperWeightSum() + this.repositionLayer.getUpperWeightSum();
    const lowerWeightSum =
      fullBodyWeightSum + this.turnLayer.getLowerWeightSum() + this.repositionLayer.getLowerWeightSum();

    if (combatState.lifecycleState !== BossLifecycleState.Dead && (upperWeightSum < 0.05 || lowerWeightSum < 0.05)) {
      this.applyTPoseFailSafe(combatState, hasCurrentAttack);
    }

    this.repositionLayer.updateAirborneTimeScale(this.kinematicController, combatState.lifecycleState, airSlowdowns);
    this.mixer.update(delta);
  }

  private applyTPoseFailSafe(combatState: BossCombatState, hasCurrentAttack: boolean): void {
    const loco = this.locomotion;
    if (loco.isRepositionActive && this.repositionLayer.tryApplyFailSafe()) {
      return;
    }
    if (this.currentAttackAction && this.currentAttackAction.isRunning()) {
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

  public startAttackAction(
    clipName: string,
    timeScale: number,
    fadeDuration = 0.18,
    groupPosition?: THREE.Vector3,
  ): THREE.AnimationAction | null {
    const loco = this.locomotion;
    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning() ? this.currentAttackAction : null;
    loco.isLocomotionActive = false;
    loco.isRepositionActive = false;
    loco.locomotionFadeDuration = fadeDuration;
    loco.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null, true);
    this.isFullBodyExemptAttack = true;
    if (groupPosition) groupPosition.y = 0;

    const fullAction = this.findAction(clipName);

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
        this.turnLayer.clearActiveWeights();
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
    const clipName = `dodge_${dir}`;
    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning() ? this.currentAttackAction : null;

    this.currentAttackAction = null;
    loco.isLocomotionActive = false;
    loco.isRepositionActive = true;
    this.isFullBodyExemptAttack = false;
    loco.hasStartedRecoveryBlend = false;
    loco.locomotionFadeDuration = Math.max(0.08, fadeDuration);
    this.setTurnDirection(null, false);

    if (prevAttack) {
      loco.locomotionMasterWeight = 0;
      loco.repositionCrossfadeWeight = 0;
      loco.outgoingAction = prevAttack;
    }

    const { lowerAction, duration } = this.repositionLayer.startJump(
      loco,
      this.kinematicController,
      !!prevAttack,
      dir,
      worldMoveDir,
      distanceMeters,
      heightMeters,
      timeScale,
      fadeDuration,
    );

    this.currentAction = lowerAction;
    this.currentActionName = clipName;
    this.currentUpperActionName = 'idle';
    this.currentLowerActionName = clipName;
    return duration;
  }

  public isRepositionJumpFinished(): boolean {
    return this.repositionLayer.isFinished();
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
    if (this.turnLayer.turnDirection === null) {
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
    const action = this.findAction(name);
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
      this.currentAction !== this.repositionLayer.activeDodgeLowerAction &&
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
      this.turnLayer.clearActiveWeights();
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
    this.turnLayer.faceTarget(
      bossGroup,
      targetPos,
      turnRateOrMaxTurnRate,
      delta,
      isActivelyMoving,
      isBlockedByAttackOrStagger,
      this.onTurnDirChanged,
    );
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
    this.repositionLayer.reset();
    this.turnLayer.reset();

    this.initLocomotionBlendLayer();
    this.mixer?.update(0);
  }

  public dispose(): void {
    this.turnLayer.dispose();
    this.repositionLayer.dispose();
    this.splitClips.clear();
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    this.clearBindings();
  }
}
