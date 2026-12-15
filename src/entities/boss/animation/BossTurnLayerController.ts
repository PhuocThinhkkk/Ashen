import * as THREE from 'three';
import { splitClipByBodyPart } from '../../../utils/AnimationSplitter';
import { ModelLoader } from '../../../utils/ModelLoader';
import { wrapAngleRad, yawToTargetXZ } from '../../../math/SpatialMath';
import { BossLifecycleState } from '../combat/BossCombatState';

/**
 * Controls split upper/lower turn-in-place footwork layers, phase-synced playback,
 * and hysteresis yaw stepping when Malakhor rotates toward the player.
 */
export class BossTurnLayerController {
  public turnLeftAction: THREE.AnimationAction | null = null;
  public turnRightAction: THREE.AnimationAction | null = null;
  public turnUpperIdleAction: THREE.AnimationAction | null = null;
  public turnDirection: 'left' | 'right' | null = null;
  public currentTurnLeftWeight = 0;
  public currentTurnRightWeight = 0;
  public targetTurnLeftWeight = 0;
  public targetTurnRightWeight = 0;

  public bindClips(
    mixer: THREE.AnimationMixer,
    rawClips: THREE.AnimationClip[],
    splitClips: Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>,
    idleSplitUpper?: THREE.AnimationClip,
  ): void {
    if (idleSplitUpper) {
      this.turnUpperIdleAction = mixer.clipAction(idleSplitUpper);
      this.turnUpperIdleAction.enabled = true;
      this.turnUpperIdleAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnUpperIdleAction.clampWhenFinished = false;
      this.turnUpperIdleAction.setEffectiveWeight(0.0);
      this.turnUpperIdleAction.play();
    }

    this.turnLeftAction = this.bindLowerTurnClip(mixer, rawClips, splitClips, 'turn_left');
    this.turnRightAction = this.bindLowerTurnClip(mixer, rawClips, splitClips, 'turn_right');
  }

  private bindLowerTurnClip(
    mixer: THREE.AnimationMixer,
    rawClips: THREE.AnimationClip[],
    splitClips: Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>,
    clipKey: string,
  ): THREE.AnimationAction | null {
    const clip = ModelLoader.findClip(rawClips, clipKey);
    if (!clip) return null;
    const split = splitClips.get(clip.name) || splitClipByBodyPart(clip);
    splitClips.set(clip.name, split);
    const action = mixer.clipAction(split.lower);
    action.enabled = true;
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.setEffectiveTimeScale(1.0);
    action.setEffectiveWeight(0.0);
    action.play();
    return action;
  }

  public clearBindings(): void {
    this.turnLeftAction = null;
    this.turnRightAction = null;
    this.turnUpperIdleAction = null;
    this.turnDirection = null;
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
    this.targetTurnLeftWeight = 0;
    this.targetTurnRightWeight = 0;
  }

  public getActiveTurnWeight(): number {
    const sum = this.currentTurnLeftWeight + this.currentTurnRightWeight;
    return sum < 1.0 ? sum : 1.0;
  }

  public setDirection(dir: 'left' | 'right' | null): void {
    this.turnDirection = dir;
    if (dir === 'left') {
      this.targetTurnLeftWeight = 1.0;
      this.targetTurnRightWeight = 0.0;
    } else if (dir === 'right') {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 1.0;
    } else {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 0.0;
    }
  }

  public clearActiveWeights(): void {
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
  }

  public updateWeights(
    delta: number,
    hasCurrentAttack: boolean,
    lifecycleState: BossLifecycleState,
    master: number,
    phase: number,
  ): void {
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

    const totalTurnWeight = this.getActiveTurnWeight();
    this.syncTurnClip(this.turnLeftAction, this.currentTurnLeftWeight * master, phase);
    this.syncTurnClip(this.turnRightAction, this.currentTurnRightWeight * master, phase);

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

  private syncTurnClip(action: THREE.AnimationAction | null, weight: number, phase: number): void {
    if (!action) return;
    if (weight <= 0.001) {
      action.setEffectiveWeight(0);
      if (action.isRunning()) action.stop();
      return;
    }
    action.enabled = true;
    if (!action.isRunning()) action.play();
    const dur = action.getClip().duration;
    if (dur > 0) {
      action.time = phase * dur;
    }
    action.setEffectiveWeight(weight);
  }

  public getUpperWeightSum(): number {
    if (this.turnUpperIdleAction?.isRunning() && this.turnUpperIdleAction.enabled) {
      return this.turnUpperIdleAction.getEffectiveWeight();
    }
    return 0;
  }

  public getLowerWeightSum(): number {
    let sum = 0;
    if (this.turnLeftAction?.isRunning() && this.turnLeftAction.enabled) {
      sum += this.turnLeftAction.getEffectiveWeight();
    }
    if (this.turnRightAction?.isRunning() && this.turnRightAction.enabled) {
      sum += this.turnRightAction.getEffectiveWeight();
    }
    return sum;
  }

  public faceTarget(
    bossGroup: THREE.Group,
    targetPos: THREE.Vector3,
    turnRateOrMaxTurnRate: number,
    delta: number | undefined,
    isActivelyMoving: boolean,
    isBlockedByAttackOrStagger: boolean,
    onDirectionChanged: (dir: 'left' | 'right' | null, hasAttack: boolean) => void,
  ): void {
    if (isBlockedByAttackOrStagger) {
      onDirectionChanged(null, true);
      return;
    }

    const targetAngle = yawToTargetXZ(
      bossGroup.position.x,
      bossGroup.position.z,
      targetPos.x,
      targetPos.z,
    );
    const diff = wrapAngleRad(targetAngle - bossGroup.rotation.y);
    const absDiff = Math.abs(diff);

    if (isActivelyMoving && absDiff <= 0.70) {
      onDirectionChanged(null, false);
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
        onDirectionChanged('left', false);
      } else if (diff < -enterThreshold) {
        onDirectionChanged('right', false);
      } else {
        return;
      }
    } else if (this.turnDirection === 'left') {
      if (diff < -enterThreshold) {
        onDirectionChanged('right', false);
      } else if (diff <= exitThreshold) {
        onDirectionChanged(null, false);
        return;
      }
    } else {
      if (diff > enterThreshold) {
        onDirectionChanged('left', false);
      } else if (diff >= -exitThreshold) {
        onDirectionChanged(null, false);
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
      bossGroup.rotation.y += Math.sign(diff) * Math.min(absDiff, maxStep);
    } else {
      bossGroup.rotation.y += diff * Math.min(1.0, turnRateOrMaxTurnRate) * syncScale;
    }
  }

  public reset(): void {
    this.setDirection(null);
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
    this.turnLeftAction?.setEffectiveWeight(0);
    this.turnRightAction?.setEffectiveWeight(0);
    this.turnUpperIdleAction?.setEffectiveWeight(0);
  }

  public dispose(): void {
    this.turnLeftAction?.stop();
    this.turnRightAction?.stop();
    this.turnUpperIdleAction?.stop();
    this.clearBindings();
  }
}
