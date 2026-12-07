import * as THREE from 'three';

export interface BossLocomotionWeights {
  idle: number;
  walkForward: number;
  walkBack: number;
  strafeLeft: number;
  strafeRight: number;
  run: number;
}

/**
 * Single-responsibility animator owning the 6-clip locomotion blend layer
 * (idle, walkForward, walkBack, strafeLeft, strafeRight, run), anti-slide
 * stride phase cadence, crossfade weights, and zero-weight mixer clip culling.
 */
export class BossLocomotionAnimator {
  public idleAction: THREE.AnimationAction | null = null;
  public walkForwardAction: THREE.AnimationAction | null = null;
  public walkBackAction: THREE.AnimationAction | null = null;
  public strafeLeftAction: THREE.AnimationAction | null = null;
  public strafeRightAction: THREE.AnimationAction | null = null;
  public runAction: THREE.AnimationAction | null = null;
  public readonly locoActionSet = new Set<THREE.AnimationAction>();

  public locomotionMasterWeight = 1.0;
  public repositionCrossfadeWeight = 0.0;
  public locomotionFadeDuration = 0.25;
  public outgoingAction: THREE.AnimationAction | null = null;
  public hasStartedRecoveryBlend = false;
  public isLocomotionActive = true;
  public isRepositionActive = false;

  public locomotionPhase = 0;
  private readonly prevWorldPos = new THREE.Vector3();
  private hasPrevWorldPos = false;
  public actualGroundSpeed = 0;
  public dominantClipName = 'idle';

  public readonly currentWeights: BossLocomotionWeights = {
    idle: 1.0,
    walkForward: 0.0,
    walkBack: 0.0,
    strafeLeft: 0.0,
    strafeRight: 0.0,
    run: 0.0,
  };

  public initFromResolver(findAction: (name: string) => THREE.AnimationAction | null): void {
    this.idleAction = findAction('idle');
    this.walkForwardAction =
      findAction('walk_forward') ||
      findAction('walking') ||
      findAction('walk');
    this.walkBackAction =
      findAction('walk_back') ||
      findAction('walk_backward');
    this.strafeLeftAction = findAction('strafe_left');
    this.strafeRightAction = findAction('strafe_right');
    this.runAction = findAction('run');

    this.locoActionSet.clear();
    if (this.idleAction) this.locoActionSet.add(this.idleAction);
    if (this.walkForwardAction) this.locoActionSet.add(this.walkForwardAction);
    if (this.walkBackAction) this.locoActionSet.add(this.walkBackAction);
    if (this.strafeLeftAction) this.locoActionSet.add(this.strafeLeftAction);
    if (this.strafeRightAction) this.locoActionSet.add(this.strafeRightAction);
    if (this.runAction) this.locoActionSet.add(this.runAction);

    for (const action of this.locoActionSet) {
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.setEffectiveTimeScale(1.0);
      action.clampWhenFinished = false;
      if (action === this.idleAction) {
        action.enabled = true;
        action.setEffectiveWeight(1.0);
        if (!action.isRunning()) action.play();
      } else {
        // Keep zero-weight locomotion clips stopped so AnimationMixer skips interpolating unused bones
        action.setEffectiveWeight(0.0);
        action.stop();
      }
    }

    this.resetWeightsToIdle();
    this.locomotionMasterWeight = 1.0;
    this.repositionCrossfadeWeight = 0.0;
    this.isLocomotionActive = true;
    this.isRepositionActive = false;
    this.dominantClipName = 'idle';
  }

  public resetWeightsToIdle(): void {
    this.currentWeights.idle = 1.0;
    this.currentWeights.walkForward = 0.0;
    this.currentWeights.walkBack = 0.0;
    this.currentWeights.strafeLeft = 0.0;
    this.currentWeights.strafeRight = 0.0;
    this.currentWeights.run = 0.0;
  }

  public updateStridePhase(
    delta: number,
    worldPos: THREE.Vector3,
    activeTurnWeight: number,
  ): void {
    if (this.hasPrevWorldPos && delta > 1e-4) {
      const dx = worldPos.x - this.prevWorldPos.x;
      const dz = worldPos.z - this.prevWorldPos.z;
      this.actualGroundSpeed = Math.hypot(dx, dz) / delta;
    } else {
      this.actualGroundSpeed = 0;
      this.hasPrevWorldPos = true;
    }
    this.prevWorldPos.copy(worldPos);

    const activeMoveWeight =
      this.currentWeights.walkForward +
      this.currentWeights.walkBack +
      this.currentWeights.strafeLeft +
      this.currentWeights.strafeRight +
      this.currentWeights.run;

    if (this.locomotionMasterWeight > 0.01 && (activeMoveWeight > 0.02 || activeTurnWeight > 0.02)) {
      const denom = 1.65 + 1.35 * this.currentWeights.run;
      const moveCadence =
        activeMoveWeight > 0.02 ? THREE.MathUtils.clamp(this.actualGroundSpeed / denom, 0.55, 1.95) : 0;
      const turnCadence = activeTurnWeight > 0.02 ? 1.05 * activeTurnWeight : 0;
      const cadence = moveCadence > turnCadence ? moveCadence : turnCadence;
      this.locomotionPhase = (this.locomotionPhase + delta * cadence) % 1.0;
    }
  }

  /**
   * Computes blended directional weights and applies zero-weight clip culling.
   * Returns dominant locomotion clip name when locomotion owns the pose, else null.
   */
  public updateWeights(
    delta: number,
    strafeDir: number,
    radialFactor: number,
    activeTurnWeight: number,
    currentAction: THREE.AnimationAction | null,
  ): string | null {
    const clampedRadial = THREE.MathUtils.clamp(radialFactor, -1.0, 1.0);
    const runBlend = radialFactor > 1.0 && this.runAction ? Math.min(1.0, radialFactor - 1.0) : 0.0;
    const moveMag = Math.min(1.0, Math.sqrt(strafeDir * strafeDir + clampedRadial * clampedRadial));
    let targetIdle = 1.0;
    let targetFwd = 0.0;
    let targetRun = 0.0;
    let targetBack = 0.0;
    let targetLeft = 0.0;
    let targetRight = 0.0;

    if (moveMag > 0.05) {
      const rawFwd = clampedRadial > 0 ? clampedRadial : 0;
      const rawBack = clampedRadial < 0 ? -clampedRadial : 0;
      const rawLeft = strafeDir < 0 ? -strafeDir : 0;
      const rawRight = strafeDir > 0 ? strafeDir : 0;
      const sum = rawFwd + rawBack + rawLeft + rawRight;

      if (sum > 0.001) {
        const fwdShare = (rawFwd / sum) * moveMag;
        targetFwd = fwdShare * (1.0 - runBlend);
        targetRun = fwdShare * runBlend;
        targetBack = (rawBack / sum) * moveMag;
        targetLeft = (rawLeft / sum) * moveMag;
        targetRight = (rawRight / sum) * moveMag;
      }
      targetIdle = Math.max(0, 1.0 - moveMag);
    }

    const blendRate = 10.0;
    this.currentWeights.idle = THREE.MathUtils.damp(this.currentWeights.idle, targetIdle, blendRate, delta);
    this.currentWeights.walkForward = THREE.MathUtils.damp(this.currentWeights.walkForward, targetFwd, blendRate, delta);
    this.currentWeights.walkBack = THREE.MathUtils.damp(this.currentWeights.walkBack, targetBack, blendRate, delta);
    this.currentWeights.strafeLeft = THREE.MathUtils.damp(this.currentWeights.strafeLeft, targetLeft, blendRate, delta);
    this.currentWeights.strafeRight = THREE.MathUtils.damp(this.currentWeights.strafeRight, targetRight, blendRate, delta);
    this.currentWeights.run = THREE.MathUtils.damp(this.currentWeights.run, targetRun, blendRate, delta);

    const totalBlended =
      this.currentWeights.idle +
      this.currentWeights.walkForward +
      this.currentWeights.walkBack +
      this.currentWeights.strafeLeft +
      this.currentWeights.strafeRight +
      this.currentWeights.run;
    if (totalBlended < 0.05) {
      this.currentWeights.idle = 1.0;
    }

    const master = this.locomotionMasterWeight;
    const locoBaseScale = master * (1.0 - activeTurnWeight);

    // Keep idleAction excluded from zero-weight culling while master > 0 to avoid T-pose edge cases
    this.applyLocomotionActionWeight(this.idleAction, this.currentWeights.idle * locoBaseScale, master, false, currentAction);
    this.applyLocomotionActionWeight(
      this.walkForwardAction,
      this.currentWeights.walkForward * locoBaseScale,
      master,
      true,
      currentAction,
    );
    this.applyLocomotionActionWeight(
      this.walkBackAction,
      this.currentWeights.walkBack * locoBaseScale,
      master,
      true,
      currentAction,
    );
    this.applyLocomotionActionWeight(
      this.strafeLeftAction,
      this.currentWeights.strafeLeft * locoBaseScale,
      master,
      true,
      currentAction,
    );
    this.applyLocomotionActionWeight(
      this.strafeRightAction,
      this.currentWeights.strafeRight * locoBaseScale,
      master,
      true,
      currentAction,
    );
    this.applyLocomotionActionWeight(
      this.runAction,
      this.currentWeights.run * locoBaseScale,
      master,
      true,
      currentAction,
    );

    if (this.isLocomotionActive && master > 0.3) {
      let maxWeight = this.currentWeights.idle;
      let dominant = 'idle';

      if (this.currentWeights.strafeLeft > maxWeight) {
        maxWeight = this.currentWeights.strafeLeft;
        dominant = 'strafe_left';
      }
      if (this.currentWeights.strafeRight > maxWeight) {
        maxWeight = this.currentWeights.strafeRight;
        dominant = 'strafe_right';
      }
      if (this.currentWeights.walkForward > maxWeight) {
        maxWeight = this.currentWeights.walkForward;
        dominant = 'walking';
      }
      if (this.currentWeights.run > maxWeight) {
        maxWeight = this.currentWeights.run;
        dominant = 'run';
      }
      if (this.currentWeights.walkBack > maxWeight) {
        maxWeight = this.currentWeights.walkBack;
        dominant = 'walk_back';
      }
      this.dominantClipName = dominant;
      return dominant;
    }

    return null;
  }

  public applyLocomotionActionWeight(
    action: THREE.AnimationAction | null,
    weight: number,
    master: number,
    cullZeroWeight: boolean,
    currentAction: THREE.AnimationAction | null,
  ): void {
    if (!action) return;
    if (master <= 0 || (cullZeroWeight && weight <= 0.001)) {
      if (action.getEffectiveWeight() !== 0) {
        action.setEffectiveWeight(0);
      }
      if (action.isRunning() && action !== currentAction) {
        action.stop();
      }
      return;
    }
    action.enabled = true;
    if (action.getEffectiveTimeScale() !== 1.0) {
      action.setEffectiveTimeScale(1.0);
    }
    if (!action.isRunning()) {
      action.play();
    }
    if (cullZeroWeight) {
      const dur = action.getClip().duration;
      if (dur > 0) {
        action.time = this.locomotionPhase * dur;
      }
    }
    action.setEffectiveWeight(weight);
  }

  public syncSpawnPosition(spawnPos: THREE.Vector3): void {
    this.prevWorldPos.copy(spawnPos);
    this.hasPrevWorldPos = true;
    this.actualGroundSpeed = 0;
    this.locomotionPhase = 0;
  }

  public clearBindings(): void {
    this.idleAction = null;
    this.walkForwardAction = null;
    this.walkBackAction = null;
    this.strafeLeftAction = null;
    this.strafeRightAction = null;
    this.runAction = null;
    this.locoActionSet.clear();
    this.outgoingAction = null;
  }

  public reset(): void {
    this.outgoingAction = null;
    this.hasStartedRecoveryBlend = false;
    this.hasPrevWorldPos = false;
    this.actualGroundSpeed = 0;
    this.locomotionPhase = 0;
    this.locomotionMasterWeight = 1.0;
    this.repositionCrossfadeWeight = 0.0;
    this.isLocomotionActive = true;
    this.isRepositionActive = false;
    this.dominantClipName = 'idle';
    this.resetWeightsToIdle();
  }
}
