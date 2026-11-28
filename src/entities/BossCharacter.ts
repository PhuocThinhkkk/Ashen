import * as THREE from 'three';
import { type AttackDefinition } from '../combat/FrameCombat';
import { HitboxVisualDebugger } from '../combat/HitboxVisualDebugger';
import { KinematicCombatController } from '../combat/KinematicCombatController';
import type { AudioSystem } from '../systems/AudioSystem';
import type { VFXSystem } from '../systems/VFXSystem';
import { ModelLoader } from '../utils/ModelLoader';
import { splitClipByBodyPart } from '../utils/AnimationSplitter';
import {
  DEFAULT_BOSS_WEAPON_SOCKET,
  loadSocketConfig,
  applyWeaponSocketTransform,
} from '../combat/WeaponSocketConfig';
import type { WeaponBladeSegment, BodyCapsule } from '../combat/WeaponCollisionSystem';
import { BossAI, BOSS_CONFIG, type PlayerCombatSnapshot } from './boss/BossAI';
import { BossWeapon } from './boss/BossWeapon';
import { BossCombatResolver } from './boss/combat/BossCombatResolver';
import { BossTwoHandIK } from './boss/BossTwoHandIK';

export type BossState =
  | 'idle'
  | 'approach'
  | 'windup'
  | 'active'
  | 'recovery'
  | 'stagger'
  | 'phaseTransition'
  | 'dead';

export class BossCharacter {
  public readonly group = new THREE.Group();
  public readonly radius = 1.1;

  // Stats
  public readonly name = 'MALAKHOR, THE ASHEN KNIGHT';
  public maxHp = 800;
  public hp = 800;
  public maxPoise = 100;
  public poise = 100;
  public isPhase2 = false;

  // AI & Frame State
  public readonly ai: BossAI = new BossAI(this);
  public state: BossState = 'idle';
  public currentAttack: AttackDefinition | null = null;
  public attackTimer = 0;
  public stateTimer = 0;
  public hasHitCurrentSwing = false;
  public hasSpawnedSlashArc = false;
  public isAttackActiveFrames = false;
  private isBossTrailActive = false;
  private readonly trailBaseScratch = new THREE.Vector3();
  private readonly trailTipScratch = new THREE.Vector3();

  // Locomotion Blend Layer Actions & Weights
  public idleAction: THREE.AnimationAction | null = null;
  public walkForwardAction: THREE.AnimationAction | null = null;
  public walkBackAction: THREE.AnimationAction | null = null;
  public strafeLeftAction: THREE.AnimationAction | null = null;
  public strafeRightAction: THREE.AnimationAction | null = null;
  public currentAttackAction: THREE.AnimationAction | null = null;
  public locomotionMasterWeight = 1.0;
  private locomotionFadeDuration = 0.25;
  private outgoingAction: THREE.AnimationAction | null = null;
  private hasStartedRecoveryBlend = false;
  public isLocomotionActive = true;
  public currentWeights = {
    idle: 1.0,
    walkForward: 0.0,
    walkBack: 0.0,
    strafeLeft: 0.0,
    strafeRight: 0.0,
  };

  // Lower-Body Turn Layer + Upper-Body Two-Handed Idle Guard (only split-layer exception)
  public readonly splitClips = new Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();
  public isFullBodyExemptAttack = false;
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

  // Telegraph warning indicator
  public telegraphGlow = 0;
  public onGroundSlamImpact?: (pos: THREE.Vector3) => void;
  public hasTriggeredGroundSlam = false;

  // Weapon & Material
  public readonly weapon = new BossWeapon();
  public readonly twoHandIK = new BossTwoHandIK();
  public handBone: THREE.Object3D | null = null;
  private readonly ikGripScratch = new THREE.Vector3();

  public get greatswordGroup(): THREE.Group {
    return this.weapon.greatswordGroup;
  }

  public get swordObject(): THREE.Object3D | null {
    return this.weapon.swordObject;
  }

  public set swordObject(v: THREE.Object3D | null) {
    this.weapon.swordObject = v;
  }

  public get bladeMesh(): THREE.Mesh | null {
    return this.weapon.bladeMesh;
  }

  public set bladeMesh(v: THREE.Mesh | null) {
    this.weapon.bladeMesh = v;
  }

  public get bladeHitbox(): THREE.Object3D {
    return this.weapon.bladeHitbox;
  }

  public get bladeBaseLocator(): THREE.Object3D {
    return this.weapon.bladeBaseLocator;
  }

  public get bladeTipLocator(): THREE.Object3D {
    return this.weapon.bladeTipLocator;
  }

  public get bladeMaterial(): THREE.MeshStandardMaterial {
    return this.weapon.bladeMaterial;
  }

  public set bladeMaterial(v: THREE.MeshStandardMaterial) {
    this.weapon.bladeMaterial = v;
  }

  // Model & Animation State
  public isLoaded = false;
  public loadPromise: Promise<void>;
  public mixer: THREE.AnimationMixer | null = null;
  public kinematicController: KinematicCombatController | null = null;
  public currentActionName = '';
  public currentModelId = 'titan';
  public readonly swordHitboxDebugger = new HitboxVisualDebugger({
    size: new THREE.Vector3(0.45, 2.4, 0.45),
    offset: new THREE.Vector3(0, 1.2, 0),
  });
  public readonly footHitboxDebugger = new HitboxVisualDebugger({
    size: new THREE.Vector3(0.35, 0.4, 0.5),
    offset: new THREE.Vector3(0, 0.1, 0),
  });
  public vfxSystem: VFXSystem | null = null;
  public audioSystem: AudioSystem | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private currentAction: THREE.AnimationAction | null = null;
  private modelScene: THREE.Group | null = null;
  public rawClips: THREE.AnimationClip[] = [];

  public get modelId(): string {
    return this.currentModelId;
  }

  constructor(initialModelId = 'titan') {
    this.loadPromise = this.loadModel(initialModelId);
  }

  /**
   * [Purpose]: Asynchronously loads the boss GLB asset, sets up skeletal meshes, materials, weapon sockets, and animation clips.
   * @condition Invoked during boss initialization or when dynamically switching boss model variants.
   * @param modelId Unique identifier key for the boss model asset to load from registry.
   * @returns Resolves when the model hierarchy and animation subsystems are fully initialized and bound.
   */
  public async loadModel(modelId: string): Promise<void> {
    this.isLoaded = false;

    // 1. Detach weapon from existing bone
    if (this.greatswordGroup.parent) {
      this.greatswordGroup.parent.remove(this.greatswordGroup);
    }

    // 2. Stop and dispose existing model scene & animations
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    this.actions.clear();
    this.currentAction = null;
    this.currentActionName = '';

    if (this.modelScene) {
      this.group.remove(this.modelScene);
      this.modelScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      this.modelScene = null;
      this.handBone = null;
      this.twoHandIK.clear();
    }

    // 3. Ensure Weapon (lower_orc_great_sword.glb) is loaded
    await this.weapon.ensureLoaded();

    // 4. Load GLTF model dynamically via ModelLoader
    const bossGltf = await ModelLoader.loadModel('boss', modelId);
    this.modelScene = bossGltf.scene;
    this.rawClips = bossGltf.animations;

    // Scale to exactly 2.45m height and align forward orientation (-Z)
    const rawBox = new THREE.Box3().setFromObject(this.modelScene);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const scaleFactor = 2.45 / (rawSize.y || 1);
    this.modelScene.scale.set(scaleFactor, scaleFactor, scaleFactor);
    this.modelScene.rotation.y = Math.PI;
    this.modelScene.updateMatrixWorld(true);

    // Hide debug helper meshes (white hemispherical geometry, cylinders, helper shapes)
    this.modelScene.traverse((obj) => {
      const lower = obj.name.toLowerCase();
      if (
        lower.includes('icosphere') ||
        lower.includes('cylinder') ||
        lower.includes('hand_shape') ||
        lower.includes('plane')
      ) {
        obj.visible = false;
      }
      if (obj instanceof THREE.Mesh) {
        if (
          lower.includes('icosphere') ||
          lower.includes('cylinder') ||
          lower.includes('hand_shape') ||
          lower.includes('plane')
        ) {
          obj.visible = false;
        } else {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      }
    });

    // 4. Locate target socket hand bone (specifically mixamorig:RightHand, RightHand, PalmR)
    this.handBone = ModelLoader.findSocketBone(this.modelScene, [
      'mixamorig:RightHand',
      'mixamorigRightHand',
      'RightHand',
      'hand.R',
      'handR',
      'Palm.R',
      'PalmR',
    ]);
    if (!this.handBone) {
      console.warn(`[BossCharacter] Hand socket bone not found in model "${modelId}".`);
    }

    // 5. Parent Greatsword directly to hand bone node with local rotation/position offsets
    if (this.handBone) {
      const socketCfg = loadSocketConfig('boss', DEFAULT_BOSS_WEAPON_SOCKET);
      applyWeaponSocketTransform(this.greatswordGroup, socketCfg);
      this.handBone.add(this.greatswordGroup);
      this.swordHitboxDebugger.attachToBone(this.handBone);
      this.handBone.updateMatrixWorld(true);
      this.greatswordGroup.updateMatrixWorld(true);
      this.bladeHitbox.updateMatrixWorld(true);
    }

    // 6. Setup Animation Mixer with standardized clips
    this.mixer = new THREE.AnimationMixer(this.modelScene);

    // 7. Setup Kinematic Combat Controller & bind armature
    this.kinematicController = new KinematicCombatController(this.mixer);
    this.kinematicController.bindArmature(this.modelScene);
    this.twoHandIK.bindArmature(this.modelScene);
    this.updateKinematicCallbacks();

    if (this.kinematicController.leftFootBone) {
      this.footHitboxDebugger.attachToBone(this.kinematicController.leftFootBone);
    }

    // Reset turn/split clips
    this.splitClips.clear();

    for (const clip of bossGltf.animations) {
      this.kinematicController.stripRootMotion(clip);
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name, action);
    }

    // Setup Lower-Body Turn Actions + Upper-Body Two-Handed Idle Guard (only split animation in Boss)
    const idleClip = ModelLoader.findClip(this.rawClips, 'idle');
    if (idleClip) {
      const idleSplit = splitClipByBodyPart(idleClip);
      this.splitClips.set(idleClip.name, idleSplit);
      this.turnUpperIdleAction = this.mixer.clipAction(idleSplit.upper);
      this.turnUpperIdleAction.enabled = true;
      this.turnUpperIdleAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnUpperIdleAction.clampWhenFinished = false;
      this.turnUpperIdleAction.setEffectiveWeight(0.0);
      this.turnUpperIdleAction.play();
    }

    const turnLeftClip = ModelLoader.findClip(this.rawClips, 'turn_left');
    if (turnLeftClip) {
      const split = this.splitClips.get(turnLeftClip.name) || splitClipByBodyPart(turnLeftClip);
      this.splitClips.set(turnLeftClip.name, split);
      this.turnLeftAction = this.mixer.clipAction(split.lower);
      this.turnLeftAction.enabled = true;
      this.turnLeftAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnLeftAction.clampWhenFinished = false;
      this.turnLeftAction.setEffectiveTimeScale(1.0);
      this.turnLeftAction.setEffectiveWeight(0.0);
      this.turnLeftAction.play();
    }

    const turnRightClip = ModelLoader.findClip(this.rawClips, 'turn_right');
    if (turnRightClip) {
      const split = this.splitClips.get(turnRightClip.name) || splitClipByBodyPart(turnRightClip);
      this.splitClips.set(turnRightClip.name, split);
      this.turnRightAction = this.mixer.clipAction(split.lower);
      this.turnRightAction.enabled = true;
      this.turnRightAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnRightAction.clampWhenFinished = false;
      this.turnRightAction.setEffectiveTimeScale(1.0);
      this.turnRightAction.setEffectiveWeight(0.0);
      this.turnRightAction.play();
    }

    this.group.add(this.modelScene);
    this.currentModelId = modelId;
    this.isLoaded = true;

    // Initialize synchronized locomotion blend layer
    this.initLocomotionBlendLayer();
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

  public initLocomotionBlendLayer(): void {
    this.idleAction = this.findAction('idle');
    this.walkForwardAction =
      this.findAction('walk_forward') ||
      this.findAction('walking') ||
      this.findAction('walk');
    this.walkBackAction =
      this.findAction('walk_back') ||
      this.findAction('walk_backward');
    this.strafeLeftAction = this.findAction('strafe_left');
    this.strafeRightAction = this.findAction('strafe_right');

    const locoActions = [
      this.idleAction,
      this.walkForwardAction,
      this.walkBackAction,
      this.strafeLeftAction,
      this.strafeRightAction,
    ];

    for (const action of locoActions) {
      if (!action) continue;
      action.enabled = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.setEffectiveTimeScale(1.0);
      action.clampWhenFinished = false;
      action.setEffectiveWeight(action === this.idleAction ? 1.0 : 0.0);
      action.play();
    }

    this.currentWeights = {
      idle: 1.0,
      walkForward: 0.0,
      walkBack: 0.0,
      strafeLeft: 0.0,
      strafeRight: 0.0,
    };
    this.locomotionMasterWeight = 1.0;
    this.isLocomotionActive = true;
    this.currentActionName = 'idle';
  }

  /**
   * [Purpose]: Computes blended locomotion animation weights and synchronizes locomotion phase timers for directional walking and strafing.
   * @condition Called per-tick during locomotion update when the boss is actively moving or repositioning.
   * @param delta,strafeDir,radialFactor Frame delta in seconds, lateral strafe sign (-1/0/1), and radial distance weighting factor.
   * @returns Updates blended weights across idle, walkForward, walkBack, and strafe animation actions.
   */
  public updateLocomotionWeights(delta: number, strafeDir: number, radialFactor: number): void {
    // 1. Keep walk_forward, walk_back, strafe_left, and strafe_right synchronized in locomotion layer
    if (this.walkForwardAction) {
      const fwdDur = this.walkForwardAction.getClip().duration;
      if (fwdDur > 0) {
        const phase = (this.walkForwardAction.time % fwdDur) / fwdDur;
        if (this.walkBackAction) {
          this.walkBackAction.time = phase * this.walkBackAction.getClip().duration;
        }
        if (this.strafeLeftAction) {
          this.strafeLeftAction.time = phase * this.strafeLeftAction.getClip().duration;
        }
        if (this.strafeRightAction) {
          this.strafeRightAction.time = phase * this.strafeRightAction.getClip().duration;
        }
      }
    }

    // 2. Smoothly calculate directional target weights based on movement input (strafeDir: -1 / 0 / 1 and radial forward/back factor)
    const moveMag = Math.min(1.0, Math.sqrt(strafeDir * strafeDir + radialFactor * radialFactor));
    let targetIdle = 1.0;
    let targetFwd = 0.0;
    let targetBack = 0.0;
    let targetLeft = 0.0;
    let targetRight = 0.0;

    if (moveMag > 0.05) {
      const rawFwd = Math.max(0, radialFactor);
      const rawBack = Math.max(0, -radialFactor);
      const rawLeft = Math.max(0, -strafeDir);
      const rawRight = Math.max(0, strafeDir);
      const sum = rawFwd + rawBack + rawLeft + rawRight;

      if (sum > 0.001) {
        targetFwd = (rawFwd / sum) * moveMag;
        targetBack = (rawBack / sum) * moveMag;
        targetLeft = (rawLeft / sum) * moveMag;
        targetRight = (rawRight / sum) * moveMag;
      }
      targetIdle = Math.max(0, 1.0 - moveMag);
    }

    // 3. Smooth interpolation (damp)
    const blendRate = 10.0;
    this.currentWeights.idle = THREE.MathUtils.damp(this.currentWeights.idle, targetIdle, blendRate, delta);
    this.currentWeights.walkForward = THREE.MathUtils.damp(this.currentWeights.walkForward, targetFwd, blendRate, delta);
    this.currentWeights.walkBack = THREE.MathUtils.damp(this.currentWeights.walkBack, targetBack, blendRate, delta);
    this.currentWeights.strafeLeft = THREE.MathUtils.damp(this.currentWeights.strafeLeft, targetLeft, blendRate, delta);
    this.currentWeights.strafeRight = THREE.MathUtils.damp(this.currentWeights.strafeRight, targetRight, blendRate, delta);

    // Weight floor & normalization to guarantee mixer never drops to 0 total weight
    const totalBlended =
      this.currentWeights.idle +
      this.currentWeights.walkForward +
      this.currentWeights.walkBack +
      this.currentWeights.strafeLeft +
      this.currentWeights.strafeRight;
    if (totalBlended < 0.05) {
      this.currentWeights.idle = 1.0;
    }

    // 4. Advance locomotion blend weights (crossfade curve runs once per tick in advanceCrossfade)
    const master = this.locomotionMasterWeight;
    const totalTurnWeight = Math.min(1.0, this.currentTurnLeftWeight + this.currentTurnRightWeight);
    const locoBaseScale = master * (1.0 - totalTurnWeight);
    const actionsWithWeights = [
      { action: this.idleAction, weight: this.currentWeights.idle * locoBaseScale },
      { action: this.walkForwardAction, weight: this.currentWeights.walkForward * locoBaseScale },
      { action: this.walkBackAction, weight: this.currentWeights.walkBack * locoBaseScale },
      { action: this.strafeLeftAction, weight: this.currentWeights.strafeLeft * locoBaseScale },
      { action: this.strafeRightAction, weight: this.currentWeights.strafeRight * locoBaseScale },
    ];

    for (const item of actionsWithWeights) {
      if (!item.action) continue;
      if (master <= 0) {
        item.action.setEffectiveWeight(0);
        if (item.action.isRunning() && item.action !== this.currentAction) {
          item.action.stop();
        }
        continue;
      }
      item.action.enabled = true;
      item.action.setEffectiveTimeScale(1.0);
      if (item.weight > 0.001 && !item.action.isRunning()) {
        item.action.play();
      }
      item.action.setEffectiveWeight(item.weight);
    }

    // 6. Dominant clip reflects active locomotion state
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
      if (this.currentWeights.walkBack > maxWeight) {
        maxWeight = this.currentWeights.walkBack;
        dominant = 'walk_back';
      }
      this.currentActionName = dominant;
      if (this.turnDirection === null) {
        this.currentLowerActionName = dominant;
        this.currentUpperActionName = dominant;
      } else {
        this.currentUpperActionName = 'idle';
      }
    }
  }

  public setTurnDirection(dir: 'left' | 'right' | null): void {
    this.turnDirection = dir;
    if (dir === 'left') {
      this.targetTurnLeftWeight = 1.0;
      this.targetTurnRightWeight = 0.0;
      this.currentLowerActionName = 'turn_left';
      if (!this.currentAttack) {
        this.currentUpperActionName = 'idle';
      }
    } else if (dir === 'right') {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 1.0;
      this.currentLowerActionName = 'turn_right';
      if (!this.currentAttack) {
        this.currentUpperActionName = 'idle';
      }
    } else {
      this.targetTurnLeftWeight = 0.0;
      this.targetTurnRightWeight = 0.0;
      if (!this.currentAttack) {
        this.currentLowerActionName = this.currentActionName || 'idle';
        this.currentUpperActionName = this.currentActionName || 'idle';
      }
    }
  }

  public updateTurnWeights(delta: number): void {
    // Smoothly fade turn layer out during full-body attacks, stagger, or death
    if (this.currentAttack !== null || this.state === 'stagger' || this.state === 'dead') {
      this.turnDirection = null;
      this.targetTurnLeftWeight = 0;
      this.targetTurnRightWeight = 0;
    }

    const blendRate = this.currentAttack !== null ? 16.0 : 10.0;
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

    const master = this.locomotionMasterWeight;
    const totalTurnWeight = Math.min(1.0, this.currentTurnLeftWeight + this.currentTurnRightWeight);

    if (this.turnLeftAction) {
      const w = this.currentTurnLeftWeight * master;
      if (w <= 0.001) {
        this.turnLeftAction.setEffectiveWeight(0);
        if (this.turnLeftAction.isRunning()) this.turnLeftAction.stop();
      } else {
        this.turnLeftAction.enabled = true;
        if (!this.turnLeftAction.isRunning()) this.turnLeftAction.play();
        if (this.walkForwardAction) {
          const fwdDur = this.walkForwardAction.getClip().duration;
          const tDur = this.turnLeftAction.getClip().duration;
          if (fwdDur > 0 && tDur > 0) {
            this.turnLeftAction.time = ((this.walkForwardAction.time % fwdDur) / fwdDur) * tDur;
          }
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
        if (this.walkForwardAction) {
          const fwdDur = this.walkForwardAction.getClip().duration;
          const tDur = this.turnRightAction.getClip().duration;
          if (fwdDur > 0 && tDur > 0) {
            this.turnRightAction.time = ((this.walkForwardAction.time % fwdDur) / fwdDur) * tDur;
          }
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

  public startAttackAction(clipName: string, timeScale: number, fadeDuration = 0.18): THREE.AnimationAction | null {
    // 1. Yield locomotion & turn layer smoothly into full-body attack
    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning()
        ? this.currentAttackAction
        : null;
    this.isLocomotionActive = false;
    this.locomotionFadeDuration = fadeDuration;
    this.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null);
    this.isFullBodyExemptAttack = true;

    // 2. Resolve full-body attack clip (all boss attacks are full-body)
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

    // Stop any unrelated non-locomotion actions (e.g. fading leftover clip) so no 3-way pose mixing occurs
    const locoSet = new Set<THREE.AnimationAction | null>([
      this.idleAction,
      this.walkForwardAction,
      this.walkBackAction,
      this.strafeLeftAction,
      this.strafeRightAction,
    ]);
    for (const action of this.actions.values()) {
      if (action !== fullAction && action !== prevAttack && !locoSet.has(action)) {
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
        // Direct combo chain: zero locomotion immediately and crossfade cleanly attack -> attack
        this.locomotionMasterWeight = 0;
        this.currentTurnLeftWeight = 0;
        this.currentTurnRightWeight = 0;
        this.outgoingAction = prevAttack;
        fullAction.setEffectiveWeight(1.0);
        prevAttack.crossFadeTo(fullAction, fadeDuration, false);
        fullAction.play();
      } else {
        this.outgoingAction = null;
        fullAction.setEffectiveWeight(1.0 - this.locomotionMasterWeight);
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

  /**
   * Begins smoothly blending from late attack/special recovery back into the 2-handed idle stance
   * so Mixamo 1-handed trailing recovery frames do not linger once the swing follow-through finishes.
   */
  public beginRecoveryBlendToIdle(fadeDuration = 0.40): void {
    if (this.hasStartedRecoveryBlend) return;
    this.hasStartedRecoveryBlend = true;
    const finishing =
      this.currentAttackAction ??
      (this.currentAction && this.currentAction !== this.idleAction ? this.currentAction : null);
    this.outgoingAction = finishing && finishing.isRunning() ? finishing : null;
    this.isLocomotionActive = true;
    this.locomotionFadeDuration = Math.max(0.12, fadeDuration);
    this.currentWeights = {
      idle: 1.0,
      walkForward: 0.0,
      walkBack: 0.0,
      strafeLeft: 0.0,
      strafeRight: 0.0,
    };

    if (this.idleAction) {
      this.idleAction.enabled = true;
      this.idleAction.paused = false;
      this.idleAction.setEffectiveTimeScale(1.0);
      if (!this.idleAction.isRunning()) {
        this.idleAction.play();
      }
    }
  }

  public returnToLocomotion(fadeDuration = 0.34): void {
    const finishing =
      this.currentAttackAction ??
      (this.currentAction && this.currentAction !== this.idleAction ? this.currentAction : null);

    // Clear any other stale non-locomotion actions immediately
    const locoSet = new Set<THREE.AnimationAction | null>([
      this.idleAction,
      this.walkForwardAction,
      this.walkBackAction,
      this.strafeLeftAction,
      this.strafeRightAction,
    ]);
    for (const action of this.actions.values()) {
      if (action !== finishing && !locoSet.has(action)) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }

    const alreadyBlendingOut =
      this.hasStartedRecoveryBlend &&
      this.isLocomotionActive &&
      this.outgoingAction === finishing;
    if (!alreadyBlendingOut) {
      this.outgoingAction = finishing && finishing.isRunning() ? finishing : null;
      this.locomotionFadeDuration = fadeDuration;
    }
    this.hasStartedRecoveryBlend = false;
    this.currentAttackAction = null;
    this.isFullBodyExemptAttack = false;
    this.isLocomotionActive = true;

    if (this.idleAction) {
      this.idleAction.enabled = true;
      this.idleAction.paused = false;
      this.idleAction.setEffectiveTimeScale(1.0);
      if (!this.idleAction.isRunning()) {
        this.idleAction.play();
      }
    }

    this.currentAction = this.idleAction;
    this.currentActionName = 'idle';
    this.currentUpperActionName = 'idle';
    if (this.turnDirection === null) {
      this.currentLowerActionName = 'idle';
    }

    if (this.isBossTrailActive) {
      this.isBossTrailActive = false;
      this.vfxSystem?.endBladeTrail('boss');
    }
    this.kinematicController?.reset();
  }

  public endAttackAction(fadeDuration = 0.34): void {
    this.returnToLocomotion(fadeDuration);
  }

  public setVfxAndAudio(vfx: VFXSystem, audio: AudioSystem): void {
    this.vfxSystem = vfx;
    this.audioSystem = audio;
    this.updateKinematicCallbacks();
  }

  private updateKinematicCallbacks(): void {
    if (!this.kinematicController) return;
    this.kinematicController.setCallbacks({
      onFootDust: (pos, count) => this.vfxSystem?.spawnFootDustKickup(pos, count),
      onPeakSparks: (pos, count, isHeavy) => this.vfxSystem?.spawnPeakVelocitySparks(pos, count, isHeavy),
      onSwingWindowStart: () => {
        // Each swing in a multi-hit combo (e.g. attack_combo) can hit independently
        this.hasHitCurrentSwing = false;
      },
      onPeakSwoosh: (freq, duration, isHeavy) => this.audioSystem?.playPeakSwoosh(freq, duration, isHeavy),
      onPeakImpact: (isHeavy) => this.audioSystem?.hitImpact(isHeavy),
      onFootstep: (heavy) => this.audioSystem?.playFootstep(heavy),
      onLandingThud: (heavy) => {
        this.audioSystem?.playLandingThud(heavy);
      },
      onGroundSlam: (pos) => {
        this.triggerJumpGroundSlam(pos);
      },
    });
  }

  public triggerJumpGroundSlam(customPos?: THREE.Vector3): void {
    if (this.hasTriggeredGroundSlam) return;
    this.hasTriggeredGroundSlam = true;

    let slamPos: THREE.Vector3;
    if (customPos) {
      slamPos = customPos.clone();
    } else if (this.weapon.bladeBaseLocator.parent && this.weapon.bladeTipLocator.parent) {
      this.weapon.bladeBaseLocator.updateMatrixWorld(true);
      this.weapon.bladeTipLocator.updateMatrixWorld(true);
      const base = this.weapon.bladeBaseLocator.getWorldPosition(this.trailBaseScratch);
      const tip = this.weapon.bladeTipLocator.getWorldPosition(this.trailTipScratch);
      slamPos = base.clone().lerp(tip, 0.5);
    } else {
      const fwd = new THREE.Vector3(-Math.sin(this.group.rotation.y), 0, -Math.cos(this.group.rotation.y));
      slamPos = this.group.position.clone().addScaledVector(fwd, BOSS_CONFIG.jumpSlamForwardOffset);
    }
    slamPos.y = 0;

    this.vfxSystem?.triggerGroundSlam(slamPos);
    this.audioSystem?.playGroundSlam();
    this.onGroundSlamImpact?.(slamPos);
  }

  public isHitboxActive(): boolean {
    if (this.kinematicController?.currentConfig?.hitbox) {
      return this.kinematicController.isAttacking;
    }
    return this.state === 'active';
  }

  public toggleHitboxDebug(visible?: boolean): boolean {
    if (visible !== undefined) {
      this.swordHitboxDebugger.setVisible(visible);
      this.footHitboxDebugger.setVisible(visible);
      return visible;
    }
    const next = !this.swordHitboxDebugger.isVisible;
    this.swordHitboxDebugger.setVisible(next);
    this.footHitboxDebugger.setVisible(next);
    return next;
  }

  public playAction(
    name: string,
    fadeDuration = 0.2,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopRepeat,
    clampWhenFinished = false,
    timeScale = 1.0,
  ): THREE.AnimationAction | null {
    let action = this.actions.get(name);
    if (!action) {
      const clip = ModelLoader.findClip(this.rawClips, name);
      if (clip) {
        action = this.actions.get(clip.name);
      }
    }
    if (!action) return null;

    const isIdleTarget = action === this.idleAction;
    if (isIdleTarget && loop === THREE.LoopRepeat) {
      this.returnToLocomotion(fadeDuration);
      return action;
    }

    if (this.currentAction === action && action.isRunning()) {
      action.setEffectiveTimeScale(timeScale);
      return action;
    }

    // Non-locomotion full-body action (special, hit, die): smoothly yield locomotion layer
    this.isLocomotionActive = false;
    this.locomotionFadeDuration = fadeDuration;
    this.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null);

    const prevNonLoco =
      this.currentAction && this.currentAction !== this.idleAction && this.currentAction.isRunning()
        ? this.currentAction
        : null;

    const locoSet = new Set<THREE.AnimationAction | null>([
      this.idleAction,
      this.walkForwardAction,
      this.walkBackAction,
      this.strafeLeftAction,
      this.strafeRightAction,
    ]);
    for (const a of this.actions.values()) {
      if (a !== action && a !== prevNonLoco && !locoSet.has(a)) {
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
      this.locomotionMasterWeight = 0;
      this.currentTurnLeftWeight = 0;
      this.currentTurnRightWeight = 0;
      this.outgoingAction = prevNonLoco;
      action.setEffectiveWeight(1.0);
      prevNonLoco.crossFadeTo(action, fadeDuration, false);
      action.play();
    } else {
      this.outgoingAction = null;
      action.setEffectiveWeight(1.0 - this.locomotionMasterWeight);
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

  /**
   * [Purpose]: Orchestrates per-frame boss lifecycle updates including animation mixer, kinematic motion, hitbox tracking, and AI subgoals.
   * @condition Invoked every tick from the primary 60Hz game loop when boss entity is active.
   * @param delta,elapsed,player,arenaRadius,arena Time step (seconds), total time, player spatial snapshot, arena bounding radius, and arena reference.
   * @returns Advances boss animation, physics transform, combat state, and telegraph/hitbox evaluations.
   */
  private advanceCrossfade(delta: number): void {
    const fadeDur = Math.max(0.08, this.locomotionFadeDuration);
    const step = delta / fadeDur;
    if (this.isLocomotionActive) {
      this.locomotionMasterWeight = Math.min(1.0, this.locomotionMasterWeight + step);
      if (this.outgoingAction) {
        if (this.locomotionMasterWeight >= 1.0) {
          this.outgoingAction.stop();
          this.outgoingAction.setEffectiveWeight(0);
          this.outgoingAction = null;
        } else {
          this.outgoingAction.setEffectiveWeight(1.0 - this.locomotionMasterWeight);
        }
      }
    } else {
      this.locomotionMasterWeight = Math.max(0.0, this.locomotionMasterWeight - step);
      const activeFullBody =
        this.currentAttackAction ?? (this.currentAction !== this.idleAction ? this.currentAction : null);
      if (activeFullBody && (!this.outgoingAction || !this.outgoingAction.isRunning())) {
        activeFullBody.setEffectiveWeight(1.0 - this.locomotionMasterWeight);
      }
    }
    if (this.outgoingAction && !this.outgoingAction.isRunning()) {
      this.outgoingAction = null;
    }
  }

  public update(
    delta: number,
    _elapsed: number,
    player: THREE.Vector3 | PlayerCombatSnapshot,
    arenaRadius: number,
    arena?: any,
  ): void {
    // Advance crossfade & turn layer every tick (even during attack recovery blend-out)
    this.advanceCrossfade(delta);
    this.updateTurnWeights(delta);
    if (!this.isLocomotionActive || this.hasStartedRecoveryBlend) {
      this.updateLocomotionWeights(delta, 0, 0);
    }

    if (this.mixer) {
      // T-Pose Fail-Safe Guard: Ensure BOTH upper-body and lower-body hierarchies always have active weight >= 0.05
      let fullBodyWeightSum = 0;
      for (const action of this.actions.values()) {
        if (action.isRunning() && action.enabled && !action.paused) {
          fullBodyWeightSum += action.getEffectiveWeight();
        }
      }

      let upperWeightSum = fullBodyWeightSum;
      if (this.turnUpperIdleAction?.isRunning() && this.turnUpperIdleAction.enabled) {
        upperWeightSum += this.turnUpperIdleAction.getEffectiveWeight();
      }

      let lowerWeightSum = fullBodyWeightSum;
      if (this.turnLeftAction?.isRunning() && this.turnLeftAction.enabled) {
        lowerWeightSum += this.turnLeftAction.getEffectiveWeight();
      }
      if (this.turnRightAction?.isRunning() && this.turnRightAction.enabled) {
        lowerWeightSum += this.turnRightAction.getEffectiveWeight();
      }

      if (this.state !== 'dead' && (upperWeightSum < 0.05 || lowerWeightSum < 0.05)) {
        if (this.currentAttackAction && this.currentAttackAction.isRunning()) {
          this.currentAttackAction.enabled = true;
          this.currentAttackAction.setEffectiveWeight(1.0);
        } else if (!this.isLocomotionActive && this.currentAction && this.currentAction !== this.idleAction && this.currentAction.isRunning()) {
          this.currentAction.enabled = true;
          this.currentAction.setEffectiveWeight(1.0);
        } else if (this.idleAction) {
          this.idleAction.enabled = true;
          this.idleAction.paused = false;
          this.idleAction.setEffectiveTimeScale(1.0);
          this.idleAction.play();
          this.idleAction.setEffectiveWeight(1.0);
          if (!this.currentAttack && this.state !== 'phaseTransition' && this.state !== 'stagger') {
            this.isLocomotionActive = true;
            this.locomotionMasterWeight = Math.max(this.locomotionMasterWeight, 1.0);
          }
        }
      }

      this.mixer.update(delta);
    }
    if (this.kinematicController) {
      this.kinematicController.update(delta, this.group.rotation.y);
      const rootMotionDelta = this.kinematicController.consumeRootMotionDelta();
      if (rootMotionDelta.lengthSq() > 0) {
        this.group.position.add(rootMotionDelta);
      }
    }
    if (this.handBone) {
      this.handBone.updateMatrixWorld(true);
      this.greatswordGroup.updateMatrixWorld(true);
      this.weapon.leftHandGripLocator.getWorldPosition(this.ikGripScratch);
      const shouldHoldTwoHanded =
        this.currentAttack === null &&
        this.state !== 'dead' &&
        this.state !== 'stagger' &&
        this.state !== 'phaseTransition' &&
        this.isLocomotionActive;
      this.twoHandIK.update(delta, this.ikGripScratch, shouldHoldTwoHanded);
    }
    if (this.modelScene) {
      this.modelScene.updateMatrixWorld(true);
    }
    if (this.handBone) {
      this.handBone.updateMatrixWorld(true);
      this.greatswordGroup.updateMatrixWorld(true);
      this.bladeHitbox.updateMatrixWorld(true);
    }

    // Dynamic bone-tracked weapon trail following the physical blade across active swing frames
    const trailShouldBeActive =
      !!this.kinematicController?.isTrailActive &&
      this.currentAttack !== null &&
      this.state !== 'dead' &&
      this.state !== 'stagger';
    if (trailShouldBeActive) {
      if (!this.isBossTrailActive) {
        this.isBossTrailActive = true;
        this.hasSpawnedSlashArc = true;
        const trailColor = this.currentAttack?.isHeavy ? 0xff4411 : 0xff7722;
        this.vfxSystem?.beginBladeTrail('boss', trailColor, this.currentAttack?.isHeavy ? 2.6 : 2.2);
      }
      const seg = this.getWeaponBladeSegment(this.trailBaseScratch, this.trailTipScratch);
      this.vfxSystem?.pushBladeTrailSample('boss', seg.base, seg.tip);
    } else if (this.isBossTrailActive) {
      this.isBossTrailActive = false;
      this.vfxSystem?.endBladeTrail('boss');
    }

    const isKick = this.currentAttack?.animationClip === 'kick';
    const isAttacking = this.isHitboxActive();
    this.swordHitboxDebugger.update(!isKick && isAttacking);
    this.footHitboxDebugger.update(isKick && isAttacking);

    if (this.state === 'dead') {
      if (this.currentActionName !== 'die') {
        this.playAction('die', 0.15, THREE.LoopOnce, true, 1.0);
      }
      return;
    }

    const playerSnapshot: PlayerCombatSnapshot = (player instanceof THREE.Vector3)
      ? {
          position: player,
          velocity: new THREE.Vector3(),
          isHealing: false,
          isAttacking: false,
          isStaggered: false,
        }
      : player;

    // Poise passive regeneration
    if (this.poise < this.maxPoise && this.state !== 'stagger') {
      this.poise = Math.min(this.maxPoise, this.poise + delta * 12.0);
    }

    // Phase 2 check (under 50% HP)
    if (!this.isPhase2 && this.hp <= this.maxHp * 0.5 && this.state !== 'phaseTransition') {
      this.triggerPhase2(playerSnapshot.position);
      return;
    }

    // Update Goal-Stack Boss AI
    this.ai.update(delta, playerSnapshot, arena, arenaRadius);

    // Keep boss inside arena bounds
    const maxR = arenaRadius - this.radius - 0.5;
    const distSq = this.group.position.x * this.group.position.x + this.group.position.z * this.group.position.z;
    if (distSq > maxR * maxR) {
      const dist = Math.sqrt(distSq);
      this.group.position.x = (this.group.position.x / dist) * maxR;
      this.group.position.z = (this.group.position.z / dist) * maxR;
    }
  }

  public chooseAttack(attack: AttackDefinition): void {
    this.ai.clearGoalStack();
    this.ai.pushSubgoal({ type: 'ATTACK', attack });
    this.ai.startAttack(attack);
  }

  public getBladeHitboxWorldPosition(target: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    return BossCombatResolver.resolveBladeHitboxPosition(
      this.weapon,
      this.kinematicController,
      this.currentAttack,
      target,
    );
  }

  public getWeaponBladeSegment(
    outBase = new THREE.Vector3(),
    outTip = new THREE.Vector3(),
  ): WeaponBladeSegment {
    return BossCombatResolver.resolveWeaponBladeSegment(
      this.weapon,
      this.group.position,
      this.group.rotation.y,
      outBase,
      outTip,
    );
  }

  public getFootLocation(outFoot = new THREE.Vector3()): THREE.Vector3 {
    if (this.kinematicController?.leftFootBone) {
      this.kinematicController.leftFootBone.updateMatrixWorld(true);
      this.kinematicController.leftFootBone.getWorldPosition(outFoot);
      return outFoot;
    }
    return outFoot.copy(this.group.position).add(new THREE.Vector3(0, 0.2, 0));
  }

  public getBodyCapsule(): BodyCapsule {
    return BossCombatResolver.resolveBodyCapsule(this.group.position, this.radius, 2.45);
  }

  public takeDamage(damage: number, poiseDamage: number): boolean {
    if (this.state === 'dead') return false;

    const { newHp, isDead } = BossCombatResolver.calculateDamage(this.hp, damage);
    this.hp = newHp;

    if (isDead) {
      this.state = 'dead';
      this.currentAttack = null;
      this.isAttackActiveFrames = false;
      if (this.currentAttackAction) {
        this.currentAction = this.currentAttackAction;
        this.currentAttackAction = null;
      }
      this.playAction('die', 0.15, THREE.LoopOnce, true, 1.0);
      return true;
    }

    const { newPoise, triggerStagger } = BossCombatResolver.calculatePoise(
      this.poise,
      this.maxPoise,
      poiseDamage,
      this.state,
    );
    this.poise = newPoise;

    if (triggerStagger) {
      this.state = 'stagger';
      this.stateTimer = 0;
      this.currentAttack = null;
      this.isAttackActiveFrames = false;
      if (this.currentAttackAction) {
        this.currentAction = this.currentAttackAction;
        this.currentAttackAction = null;
      }
      this.playAction('hit', 0.12, THREE.LoopOnce, true, 0.8);
    }

    return true;
  }

  public triggerPhase2(playerPos?: THREE.Vector3): void {
    this.isPhase2 = true;
    this.state = 'phaseTransition';
    this.stateTimer = 0;
    this.currentAttack = null;
    this.attackTimer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.isAttackActiveFrames = false;
    this.ai.clearGoalStack();
    this.ai.attackCooldown = 0;

    // Cleanly transition from any ongoing attack or turn layer into Phase 2 special
    this.setTurnDirection(null);
    if (this.currentAttackAction) {
      this.currentAction = this.currentAttackAction;
      this.currentAttackAction = null;
    }
    this.kinematicController?.reset();

    if (playerPos) {
      const dx = playerPos.x - this.group.position.x;
      const dz = playerPos.z - this.group.position.z;
      this.group.rotation.y = Math.atan2(-dx, -dz);
    }

    this.playAction('special', 0.25, THREE.LoopOnce, true, 1.0);
  }

  public getLeftHandGripDistance(): number {
    if (!this.handBone) return 0;
    this.weapon.leftHandGripLocator.updateMatrixWorld(true);
    this.weapon.leftHandGripLocator.getWorldPosition(this.ikGripScratch);
    return this.twoHandIK.getLastPalmToGripDistance(this.ikGripScratch);
  }

  public faceTarget(
    targetPos: THREE.Vector3,
    turnRateOrMaxTurnRate: number,
    delta?: number,
    isActivelyMoving = false,
  ): void {
    // Full-body attacks, staggers, and death do not spin in place without turn animations
    if (this.currentAttack !== null || this.state === 'stagger' || this.state === 'dead') {
      this.setTurnDirection(null);
      return;
    }

    const dx = targetPos.x - this.group.position.x;
    const dz = targetPos.z - this.group.position.z;
    const targetAngle = Math.atan2(-dx, -dz);

    let diff = targetAngle - this.group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const absDiff = Math.abs(diff);

    // While actively strafing or walking forward, rotate root smoothly without triggering
    // conflicting turn_left/turn_right stride clips unless the player flanks sharply (> 40 deg).
    if (isActivelyMoving && absDiff <= 0.70) {
      this.setTurnDirection(null);
      if (absDiff > 0.015) {
        if (delta !== undefined) {
          const maxStep = turnRateOrMaxTurnRate * delta;
          this.group.rotation.y += Math.sign(diff) * Math.min(absDiff, maxStep);
        } else {
          this.group.rotation.y += diff * Math.min(1.0, turnRateOrMaxTurnRate);
        }
      }
      return;
    }

    // Schmitt-trigger hysteresis when stationary/wide-flanked prevents 60Hz clip-chatter twitching
    const enterThreshold = 0.20; // ~11.5 deg to start turn clip
    const exitThreshold = 0.05;  // ~2.9 deg to finish turn clip
    if (this.turnDirection === null) {
      if (diff > enterThreshold) {
        this.setTurnDirection('left');
      } else if (diff < -enterThreshold) {
        this.setTurnDirection('right');
      } else {
        return;
      }
    } else if (this.turnDirection === 'left') {
      if (diff < -enterThreshold) {
        this.setTurnDirection('right');
      } else if (diff <= exitThreshold) {
        this.setTurnDirection(null);
        return;
      }
    } else {
      if (diff > enterThreshold) {
        this.setTurnDirection('left');
      } else if (diff >= -exitThreshold) {
        this.setTurnDirection(null);
        return;
      }
    }

    // Strictly sync yaw rotation to active turn animation weight
    const activeTurnWeight =
      diff > 0 ? this.currentTurnLeftWeight : this.currentTurnRightWeight;
    const hasTurnActions = this.turnLeftAction !== null || this.turnRightAction !== null;
    const syncScale = hasTurnActions ? Math.min(1.0, activeTurnWeight) : 1.0;
    if (syncScale <= 0.01) {
      return;
    }

    if (delta !== undefined) {
      const maxStep = turnRateOrMaxTurnRate * delta * syncScale;
      const step = Math.sign(diff) * Math.min(absDiff, maxStep);
      this.group.rotation.y += step;
    } else {
      this.group.rotation.y += diff * Math.min(1.0, turnRateOrMaxTurnRate) * syncScale;
    }
  }

  public distanceTo(pos: THREE.Vector3): number {
    const dx = pos.x - this.group.position.x;
    const dz = pos.z - this.group.position.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  public reset(spawnPos = new THREE.Vector3(0, 0, -10)): void {
    this.hp = this.maxHp;
    this.poise = this.maxPoise;
    this.isPhase2 = false;
    this.state = 'idle';
    this.stateTimer = 0;
    this.currentAttack = null;
    this.attackTimer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.telegraphGlow = 0;
    this.isAttackActiveFrames = false;
    if (this.isBossTrailActive) {
      this.isBossTrailActive = false;
      this.vfxSystem?.endBladeTrail('boss');
    }

    // Reset Goal-Stack AI
    this.ai.reset();

    // 1. Reset kinematic controller
    this.kinematicController?.reset();

    // 2. Stop all actions and restore enabled + baseline weight 1.0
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
    this.outgoingAction = null;
    this.hasStartedRecoveryBlend = false;
    this.currentActionName = 'idle';
    this.currentUpperActionName = 'idle';
    this.currentLowerActionName = 'idle';

    // Reset turn animations
    this.setTurnDirection(null);
    this.currentTurnLeftWeight = 0;
    this.currentTurnRightWeight = 0;
    this.targetTurnLeftWeight = 0;
    this.targetTurnRightWeight = 0;
    this.turnLeftAction?.setEffectiveWeight(0);
    this.turnRightAction?.setEffectiveWeight(0);
    this.turnUpperIdleAction?.setEffectiveWeight(0);

    // 3. Initialize synchronized locomotion blend layer
    this.initLocomotionBlendLayer();
    this.mixer?.update(0);

    // 4. Coordinates, rotation & material reset
    this.group.position.copy(spawnPos);
    this.group.position.y = 0;
    this.group.rotation.set(0, Math.PI, 0);
    this.group.updateMatrixWorld(true);

    this.weapon.resetMaterialColor();
  }

  public dispose(): void {
    this.swordHitboxDebugger.dispose();
    this.footHitboxDebugger.dispose();
    this.turnLeftAction?.stop();
    this.turnRightAction?.stop();
    this.turnUpperIdleAction?.stop();
    this.splitClips.clear();
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    this.weapon.dispose();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
