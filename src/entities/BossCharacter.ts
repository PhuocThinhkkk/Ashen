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
import { BOSS_ATTACK_CONFIG } from '../config/bossAttackConfig';
import { BossWeapon } from './boss/BossWeapon';
import { BossCombatResolver } from './boss/combat/BossCombatResolver';
import {
  BossCombatState,
  BossDamageOutcome,
  type BossState,
} from './boss/combat/BossCombatState';
import {
  BossCombatSignalBus,
  type BossGroundSlamPrimitiveSignal,
  type BossRoarKnockbackPrimitiveSignal,
  type BossRoarShockwavePrimitiveSignal,
} from './boss/combat/BossCombatSignals';
import { BossTwoHandIK } from './boss/BossTwoHandIK';

const _slamPosScratch = new THREE.Vector3();
const _slamFwdScratch = new THREE.Vector3();
const _rootMotionScratch = new THREE.Vector3();
const _defaultBladePosScratch = new THREE.Vector3();
const _defaultSegBaseScratch = new THREE.Vector3();
const _defaultSegTipScratch = new THREE.Vector3();
const _defaultFootPosScratch = new THREE.Vector3();
const _emptyPlayerVelocity = new THREE.Vector3();
const _fallbackPlayerSnapshot: PlayerCombatSnapshot = {
  position: new THREE.Vector3(),
  velocity: _emptyPlayerVelocity,
  isHealing: false,
  isAttacking: false,
  isStaggered: false,
};

export type { BossState } from './boss/combat/BossCombatState';

export type BossDodgeDirection = 'front' | 'back' | 'left' | 'right';

export class BossCharacter {
  public readonly group = new THREE.Group();
  public readonly radius = 1.1;

  public get position(): THREE.Vector3 {
    return this.group.position;
  }

  // Stats & Lifecycle State Owner
  public readonly name = 'MALAKHOR, THE ASHEN KNIGHT';
  public readonly combatState = new BossCombatState();

  public get maxHp(): number {
    return this.combatState.maxHp;
  }
  public set maxHp(v: number) {
    this.combatState.maxHp = v;
  }
  public get hp(): number {
    return this.combatState.hp;
  }
  public set hp(v: number) {
    this.combatState.hp = v;
  }
  public get maxPoise(): number {
    return this.combatState.maxPoise;
  }
  public set maxPoise(v: number) {
    this.combatState.maxPoise = v;
  }
  public get poise(): number {
    return this.combatState.poise;
  }
  public set poise(v: number) {
    this.combatState.poise = v;
  }
  public get isPhase2(): boolean {
    return this.combatState.isPhase2;
  }
  public set isPhase2(v: boolean) {
    this.combatState.isPhase2 = v;
  }

  // AI & Frame State
  public readonly ai: BossAI = new BossAI(this);
  public get state(): BossState {
    return this.combatState.state;
  }
  public set state(v: BossState) {
    this.combatState.setState(v);
  }
  public currentAttack: AttackDefinition | null = null;
  public attackTimer = 0;
  public get stateTimer(): number {
    return this.combatState.stateTimer;
  }
  public set stateTimer(v: number) {
    this.combatState.stateTimer = v;
  }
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
  public runAction: THREE.AnimationAction | null = null;
  public currentAttackAction: THREE.AnimationAction | null = null;
  public locomotionMasterWeight = 1.0;
  public repositionCrossfadeWeight = 0.0;
  private locomotionFadeDuration = 0.25;
  private outgoingAction: THREE.AnimationAction | null = null;
  private hasStartedRecoveryBlend = false;
  public isLocomotionActive = true;
  public isRepositionActive = false;
  private locomotionPhase = 0;
  private readonly prevWorldPos = new THREE.Vector3();
  private hasPrevWorldPos = false;
  private actualGroundSpeed = 0;
  public currentWeights = {
    idle: 1.0,
    walkForward: 0.0,
    walkBack: 0.0,
    strafeLeft: 0.0,
    strafeRight: 0.0,
    run: 0.0,
  };

  // Lower-Body Turn & Reposition Dodge Layers + Upper-Body Two-Handed Idle Guard
  public readonly splitClips = new Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();
  public readonly dodgeLowerActions = new Map<BossDodgeDirection, THREE.AnimationAction>();
  public activeDodgeLowerAction: THREE.AnimationAction | null = null;
  public activeDodgeDirection: BossDodgeDirection | null = null;
  public repositionUpperGuardAction: THREE.AnimationAction | null = null;
  private repositionBaseTimeScale = 0.72;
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

  // Telegraph warning & combat signal bus
  public get telegraphGlow(): number {
    return this.combatState.telegraphGlow;
  }
  public set telegraphGlow(v: number) {
    this.combatState.telegraphGlow = v;
  }
  public readonly signals = new BossCombatSignalBus();
  public hasTriggeredGroundSlam = false;
  public hasTriggeredRoarShockwave = false;

  public get onGroundSlamPrimitives(): BossGroundSlamPrimitiveSignal | undefined {
    return this.signals.onGroundSlamPrimitives;
  }
  public set onGroundSlamPrimitives(cb: BossGroundSlamPrimitiveSignal | undefined) {
    this.signals.onGroundSlamPrimitives = cb;
  }
  public get onRoarShockwavePrimitives(): BossRoarShockwavePrimitiveSignal | undefined {
    return this.signals.onRoarShockwavePrimitives;
  }
  public set onRoarShockwavePrimitives(cb: BossRoarShockwavePrimitiveSignal | undefined) {
    this.signals.onRoarShockwavePrimitives = cb;
  }
  public get onRoarKnockbackPrimitives(): BossRoarKnockbackPrimitiveSignal | undefined {
    return this.signals.onRoarKnockbackPrimitives;
  }
  public set onRoarKnockbackPrimitives(cb: BossRoarKnockbackPrimitiveSignal | undefined) {
    this.signals.onRoarKnockbackPrimitives = cb;
  }

  public get onGroundSlamImpact(): ((pos: THREE.Vector3) => void) | undefined {
    return this.signals.onGroundSlamImpact;
  }
  public set onGroundSlamImpact(cb: ((pos: THREE.Vector3) => void) | undefined) {
    this.signals.onGroundSlamImpact = cb;
  }
  public get onRoarShockwave(): ((pos: THREE.Vector3) => void) | undefined {
    return this.signals.onRoarShockwave;
  }
  public set onRoarShockwave(cb: ((pos: THREE.Vector3) => void) | undefined) {
    this.signals.onRoarShockwave = cb;
  }
  public get onRoarKnockback(): ((dir: THREE.Vector3, force: number, dist: number) => void) | undefined {
    return this.signals.onRoarKnockback;
  }
  public set onRoarKnockback(cb: ((dir: THREE.Vector3, force: number, dist: number) => void) | undefined) {
    this.signals.onRoarKnockback = cb;
  }

  public emitGroundSlamSignal(x: number, y: number, z: number): void {
    this.signals.emitGroundSlam(x, y, z);
  }
  public emitRoarShockwaveSignal(x: number, y: number, z: number, radius: number): void {
    this.signals.emitRoarShockwave(x, y, z, radius);
  }
  public emitRoarKnockbackSignal(dirX: number, dirZ: number, force: number, distance: number): void {
    this.signals.emitRoarKnockback(dirX, dirZ, force, distance);
  }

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
  private readonly locoActionSet = new Set<THREE.AnimationAction>();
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

    // Reset turn/dodge split clips
    this.splitClips.clear();
    this.dodgeLowerActions.clear();
    this.activeDodgeLowerAction = null;
    this.activeDodgeDirection = null;
    this.repositionUpperGuardAction = null;

    for (const clip of bossGltf.animations) {
      this.kinematicController.stripRootMotion(clip);
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name, action);
    }

    // Setup Lower-Body Turn Actions + Upper-Body Two-Handed Idle Guard + Directional Dodge Lower Clips
    const idleClip = ModelLoader.findClip(this.rawClips, 'idle');
    const sampleDodgeClip = ModelLoader.findClip(this.rawClips, 'dodge_back') || ModelLoader.findClip(this.rawClips, 'dodge_front');
    if (idleClip) {
      const idleSplit = splitClipByBodyPart(idleClip);
      this.splitClips.set(idleClip.name, idleSplit);
      this.turnUpperIdleAction = this.mixer.clipAction(idleSplit.upper);
      this.turnUpperIdleAction.enabled = true;
      this.turnUpperIdleAction.setLoop(THREE.LoopRepeat, Infinity);
      this.turnUpperIdleAction.clampWhenFinished = false;
      this.turnUpperIdleAction.setEffectiveWeight(0.0);
      this.turnUpperIdleAction.play();

      // Dedicated decoupled 2H upper-body guard clip for directional jump repositions.
      // Counter-rotates Spine so upper torso + 2H greatsword point dead-ahead onto player even though
      // Mixamo Standing Dodge pelvis (Hips) is angled ~46 deg sideways in boxing guard.
      const repoUpperClip = idleSplit.upper.clone();
      repoUpperClip.name = `${idleClip.name}__reposition_upper`;
      const findQuatTrack = (clip: THREE.AnimationClip, boneSuffix: string) =>
        clip.tracks.find(
          (t): t is THREE.QuaternionKeyframeTrack =>
            t instanceof THREE.QuaternionKeyframeTrack &&
            t.name.toLowerCase().endsWith(boneSuffix),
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
        const armObj = this.modelScene?.getObjectByName('Armature');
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

      this.repositionUpperGuardAction = this.mixer.clipAction(repoUpperClip);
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
    for (const { dir, clipName } of dodgeDirs) {
      const dodgeClip = ModelLoader.findClip(this.rawClips, clipName);
      if (dodgeClip) {
        const split = this.splitClips.get(dodgeClip.name) || splitClipByBodyPart(dodgeClip);
        this.splitClips.set(dodgeClip.name, split);
        const lowerAction = this.mixer.clipAction(split.lower);
        lowerAction.enabled = false;
        lowerAction.setLoop(THREE.LoopOnce, 1);
        lowerAction.clampWhenFinished = true;
        lowerAction.setEffectiveWeight(0.0);
        this.dodgeLowerActions.set(dir, lowerAction);
      }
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
    this.runAction = this.findAction('run');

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

    this.currentWeights.idle = 1.0;
    this.currentWeights.walkForward = 0.0;
    this.currentWeights.walkBack = 0.0;
    this.currentWeights.strafeLeft = 0.0;
    this.currentWeights.strafeRight = 0.0;
    this.currentWeights.run = 0.0;
    this.locomotionMasterWeight = 1.0;
    this.repositionCrossfadeWeight = 0.0;
    this.isLocomotionActive = true;
    this.isRepositionActive = false;
    this.currentActionName = 'idle';
  }

  /**
   * [Purpose]: Computes blended locomotion animation weights and synchronizes locomotion phase timers for directional walking and strafing.
   * @condition Called per-tick during locomotion update when the boss is actively moving or repositioning.
   * @param delta,strafeDir,radialFactor Frame delta in seconds, lateral strafe sign (-1/0/1), and radial distance weighting factor.
   * @returns Updates blended weights across idle, walkForward, walkBack, and strafe animation actions.
   */
  public updateLocomotionWeights(delta: number, strafeDir: number, radialFactor: number): void {
    // 1. Smoothly calculate directional target weights (radialFactor > 1.0 blends walkForward -> run sprint)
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
      const rawFwd = Math.max(0, clampedRadial);
      const rawBack = Math.max(0, -clampedRadial);
      const rawLeft = Math.max(0, -strafeDir);
      const rawRight = Math.max(0, strafeDir);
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

    // 3. Smooth interpolation (damp)
    const blendRate = 10.0;
    this.currentWeights.idle = THREE.MathUtils.damp(this.currentWeights.idle, targetIdle, blendRate, delta);
    this.currentWeights.walkForward = THREE.MathUtils.damp(this.currentWeights.walkForward, targetFwd, blendRate, delta);
    this.currentWeights.walkBack = THREE.MathUtils.damp(this.currentWeights.walkBack, targetBack, blendRate, delta);
    this.currentWeights.strafeLeft = THREE.MathUtils.damp(this.currentWeights.strafeLeft, targetLeft, blendRate, delta);
    this.currentWeights.strafeRight = THREE.MathUtils.damp(this.currentWeights.strafeRight, targetRight, blendRate, delta);
    this.currentWeights.run = THREE.MathUtils.damp(this.currentWeights.run, targetRun, blendRate, delta);

    // Weight floor & normalization to guarantee mixer never drops to 0 total weight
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

    // 4. Advance locomotion blend weights (zero-allocation direct slot update + zero-weight culling)
    const master = this.locomotionMasterWeight;
    const totalTurnWeight = Math.min(1.0, this.currentTurnLeftWeight + this.currentTurnRightWeight);
    const locoBaseScale = master * (1.0 - totalTurnWeight);

    this.applyLocomotionActionWeight(this.idleAction, this.currentWeights.idle * locoBaseScale, master, false);
    this.applyLocomotionActionWeight(
      this.walkForwardAction,
      this.currentWeights.walkForward * locoBaseScale,
      master,
      true,
    );
    this.applyLocomotionActionWeight(this.walkBackAction, this.currentWeights.walkBack * locoBaseScale, master, true);
    this.applyLocomotionActionWeight(
      this.strafeLeftAction,
      this.currentWeights.strafeLeft * locoBaseScale,
      master,
      true,
    );
    this.applyLocomotionActionWeight(
      this.strafeRightAction,
      this.currentWeights.strafeRight * locoBaseScale,
      master,
      true,
    );
    this.applyLocomotionActionWeight(this.runAction, this.currentWeights.run * locoBaseScale, master, true);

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
      if (this.currentWeights.run > maxWeight) {
        maxWeight = this.currentWeights.run;
        dominant = 'run';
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
        const tDur = this.turnLeftAction.getClip().duration;
        if (tDur > 0) {
          this.turnLeftAction.time = this.locomotionPhase * tDur;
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
          this.turnRightAction.time = this.locomotionPhase * tDur;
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
    // 1. Yield locomotion, reposition dodge, & turn layer smoothly into full-body attack
    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning()
        ? this.currentAttackAction
        : null;
    this.isLocomotionActive = false;
    this.isRepositionActive = false;
    this.locomotionFadeDuration = fadeDuration;
    this.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null);
    this.isFullBodyExemptAttack = true;
    this.group.position.y = 0;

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
    for (const action of this.actions.values()) {
      if (action !== fullAction && action !== prevAttack && !this.locoActionSet.has(action)) {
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
        // Direct combo chain: zero locomotion & reposition immediately and crossfade cleanly attack -> attack
        this.locomotionMasterWeight = 0;
        this.repositionCrossfadeWeight = 0;
        this.currentTurnLeftWeight = 0;
        this.currentTurnRightWeight = 0;
        this.outgoingAction = prevAttack;
        fullAction.setEffectiveWeight(1.0);
        prevAttack.crossFadeTo(fullAction, fadeDuration, false);
        fullAction.play();
      } else {
        this.outgoingAction = null;
        const incomingWeight = Math.max(0.0, 1.0 - this.locomotionMasterWeight - this.repositionCrossfadeWeight);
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

  /**
   * Starts a Malenia-style directional jump reposition using split lower-body dodge animation
   * paired with upper-body 2-handed greatsword guard + Left-Arm IK grip lock.
   */
  public startRepositionJump(
    dir: BossDodgeDirection,
    worldMoveDir: THREE.Vector3,
    distanceMeters: number,
    heightMeters = 1.15,
    timeScale = 0.65,
    fadeDuration = 0.14,
  ): number {
    const lowerAction = this.dodgeLowerActions.get(dir) ?? null;
    const clipName = `dodge_${dir}`;

    const prevAttack =
      this.currentAttackAction && this.currentAttackAction.isRunning()
        ? this.currentAttackAction
        : null;

    this.currentAttack = null;
    this.currentAttackAction = null;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.isAttackActiveFrames = false;
    this.telegraphGlow = 0;
    this.group.position.y = 0;
    if (this.isBossTrailActive) {
      this.isBossTrailActive = false;
      this.vfxSystem?.endBladeTrail('boss');
    }

    this.state = 'reposition';
    this.isLocomotionActive = false;
    this.isRepositionActive = true;
    this.isFullBodyExemptAttack = false;
    this.hasStartedRecoveryBlend = false;
    this.repositionBaseTimeScale = timeScale;
    this.locomotionFadeDuration = Math.max(0.08, fadeDuration);
    this.setTurnDirection(null);

    if (prevAttack) {
      // Smoothly crossfade out of late attack recovery directly into dodge
      this.locomotionMasterWeight = 0;
      this.repositionCrossfadeWeight = 0;
      this.outgoingAction = prevAttack;
    } else if (this.repositionCrossfadeWeight > 0.01 && this.activeDodgeLowerAction && this.activeDodgeLowerAction !== lowerAction) {
      this.activeDodgeLowerAction.stop();
      this.activeDodgeLowerAction.setEffectiveWeight(0);
      this.repositionCrossfadeWeight = 0;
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
      this.repositionUpperGuardAction.setEffectiveWeight(this.repositionCrossfadeWeight);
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
      lowerAction.setEffectiveWeight(this.repositionCrossfadeWeight);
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
      // Fallback: drive motion synthetically even if dodge clip is missing in unit mocks
      this.isRepositionActive = false;
      this.isLocomotionActive = true;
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
    this.currentWeights.idle = 1.0;
    this.currentWeights.walkForward = 0.0;
    this.currentWeights.walkBack = 0.0;
    this.currentWeights.strafeLeft = 0.0;
    this.currentWeights.strafeRight = 0.0;
    this.currentWeights.run = 0.0;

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
    for (const action of this.actions.values()) {
      if (action !== finishing && !this.locoActionSet.has(action)) {
        action.stop();
        action.setEffectiveWeight(0);
      }
    }

    const alreadyBlendingOut =
      this.hasStartedRecoveryBlend &&
      this.isLocomotionActive &&
      this.outgoingAction === finishing;
    if (!alreadyBlendingOut) {
      this.outgoingAction = finishing && finishing.isRunning() && !this.isRepositionActive ? finishing : null;
      this.locomotionFadeDuration = fadeDuration;
    }
    this.hasStartedRecoveryBlend = false;
    this.currentAttackAction = null;
    this.isFullBodyExemptAttack = false;
    this.isRepositionActive = false;
    this.isLocomotionActive = true;
    this.group.position.y = 0;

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

    if (customPos) {
      _slamPosScratch.copy(customPos);
    } else if (this.weapon.bladeBaseLocator.parent && this.weapon.bladeTipLocator.parent) {
      this.weapon.bladeBaseLocator.updateMatrixWorld(true);
      this.weapon.bladeTipLocator.updateMatrixWorld(true);
      const base = this.weapon.bladeBaseLocator.getWorldPosition(this.trailBaseScratch);
      const tip = this.weapon.bladeTipLocator.getWorldPosition(this.trailTipScratch);
      _slamPosScratch.copy(base).lerp(tip, 0.5);
    } else {
      _slamFwdScratch.set(-Math.sin(this.group.rotation.y), 0, -Math.cos(this.group.rotation.y));
      _slamPosScratch.copy(this.group.position).addScaledVector(_slamFwdScratch, BOSS_CONFIG.jumpSlamForwardOffset);
    }
    _slamPosScratch.y = 0;

    this.vfxSystem?.triggerGroundSlam(_slamPosScratch);
    this.audioSystem?.playGroundSlam();
    this.emitGroundSlamSignal(_slamPosScratch.x, _slamPosScratch.y, _slamPosScratch.z);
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

    // Non-locomotion full-body action (special, hit, die): smoothly yield locomotion & reposition layers
    this.isLocomotionActive = false;
    this.isRepositionActive = false;
    this.locomotionFadeDuration = fadeDuration;
    this.hasStartedRecoveryBlend = false;
    this.setTurnDirection(null);

    const prevNonLoco =
      this.currentAction &&
      this.currentAction !== this.idleAction &&
      this.currentAction !== this.activeDodgeLowerAction &&
      this.currentAction.isRunning()
        ? this.currentAction
        : null;

    for (const a of this.actions.values()) {
      if (a !== action && a !== prevNonLoco && !this.locoActionSet.has(a)) {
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

    if (this.isRepositionActive) {
      this.locomotionMasterWeight = Math.max(0.0, this.locomotionMasterWeight - step);
      this.repositionCrossfadeWeight = Math.min(1.0, this.repositionCrossfadeWeight + step);
    } else if (this.isLocomotionActive) {
      this.locomotionMasterWeight = Math.min(1.0, this.locomotionMasterWeight + step);
      this.repositionCrossfadeWeight = Math.max(0.0, this.repositionCrossfadeWeight - step);
    } else {
      this.locomotionMasterWeight = Math.max(0.0, this.locomotionMasterWeight - step);
      this.repositionCrossfadeWeight = Math.max(0.0, this.repositionCrossfadeWeight - step);
    }

    // Apply split dodge lower + 2H upper guard weights
    if (this.activeDodgeLowerAction) {
      if (this.repositionCrossfadeWeight <= 0.001 && !this.isRepositionActive) {
        this.activeDodgeLowerAction.setEffectiveWeight(0);
        this.activeDodgeLowerAction.stop();
        this.activeDodgeLowerAction = null;
        this.activeDodgeDirection = null;
      } else {
        this.activeDodgeLowerAction.setEffectiveWeight(this.repositionCrossfadeWeight);
      }
    }
    if (this.repositionUpperGuardAction) {
      if (this.repositionCrossfadeWeight <= 0.001 && !this.isRepositionActive) {
        this.repositionUpperGuardAction.setEffectiveWeight(0);
        if (this.repositionUpperGuardAction.isRunning()) {
          this.repositionUpperGuardAction.stop();
        }
      } else {
        if (!this.repositionUpperGuardAction.isRunning()) {
          this.repositionUpperGuardAction.play();
        }
        this.repositionUpperGuardAction.setEffectiveWeight(this.repositionCrossfadeWeight);
      }
    }

    const fullBodyWeight = Math.max(0.0, 1.0 - this.locomotionMasterWeight - this.repositionCrossfadeWeight);

    if (this.outgoingAction) {
      const targetOutWeight = Math.max(0.0, 1.0 - Math.max(this.locomotionMasterWeight, this.repositionCrossfadeWeight));
      if (this.isLocomotionActive && this.locomotionMasterWeight >= 1.0) {
        this.outgoingAction.stop();
        this.outgoingAction.setEffectiveWeight(0);
        this.outgoingAction = null;
      } else if (this.isRepositionActive && this.repositionCrossfadeWeight >= 1.0) {
        this.outgoingAction.stop();
        this.outgoingAction.setEffectiveWeight(0);
        this.outgoingAction = null;
      } else if (this.isLocomotionActive || this.isRepositionActive) {
        this.outgoingAction.setEffectiveWeight(targetOutWeight);
      }
    }

    if (!this.isLocomotionActive && !this.isRepositionActive) {
      const activeFullBody =
        this.currentAttackAction ??
        (this.currentAction !== this.idleAction && this.currentAction !== this.activeDodgeLowerAction
          ? this.currentAction
          : null);
      if (activeFullBody && (!this.outgoingAction || !this.outgoingAction.isRunning())) {
        activeFullBody.setEffectiveWeight(fullBodyWeight);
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
    // Measure actual ground displacement speed to drive anti-slide stride cadence
    if (this.hasPrevWorldPos && delta > 1e-4) {
      const dx = this.group.position.x - this.prevWorldPos.x;
      const dz = this.group.position.z - this.prevWorldPos.z;
      this.actualGroundSpeed = Math.hypot(dx, dz) / delta;
    } else {
      this.actualGroundSpeed = 0;
      this.hasPrevWorldPos = true;
    }
    this.prevWorldPos.copy(this.group.position);

    // Advance continuous monotonic stride phase whenever locomotion or turning is active
    const activeMoveWeight =
      this.currentWeights.walkForward +
      this.currentWeights.walkBack +
      this.currentWeights.strafeLeft +
      this.currentWeights.strafeRight +
      this.currentWeights.run;
    const activeTurnWeight = Math.min(1.0, this.currentTurnLeftWeight + this.currentTurnRightWeight);
    if (this.locomotionMasterWeight > 0.01 && (activeMoveWeight > 0.02 || activeTurnWeight > 0.02)) {
      const denom = 1.65 + 1.35 * this.currentWeights.run;
      const moveCadence =
        activeMoveWeight > 0.02 ? THREE.MathUtils.clamp(this.actualGroundSpeed / denom, 0.55, 1.95) : 0;
      const turnCadence = activeTurnWeight > 0.02 ? 1.05 * activeTurnWeight : 0;
      const cadence = Math.max(moveCadence, turnCadence);
      this.locomotionPhase = (this.locomotionPhase + delta * cadence) % 1.0;
    }

    // Advance crossfade & turn layer every tick (even during attack recovery blend-out)
    this.advanceCrossfade(delta);
    this.updateTurnWeights(delta);
    if (!this.isLocomotionActive || this.hasStartedRecoveryBlend) {
      this.updateLocomotionWeights(delta, 0, 0);
    }

    if (this.mixer) {
      // T-Pose Fail-Safe Guard: Ensure BOTH upper-body and lower-body hierarchies always have active weight >= 0.05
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

      if (this.state !== 'dead' && (upperWeightSum < 0.05 || lowerWeightSum < 0.05)) {
        if (this.isRepositionActive && this.activeDodgeLowerAction && this.repositionUpperGuardAction) {
          this.activeDodgeLowerAction.enabled = true;
          this.activeDodgeLowerAction.setEffectiveWeight(1.0);
          this.activeDodgeLowerAction.play();
          this.repositionUpperGuardAction.enabled = true;
          this.repositionUpperGuardAction.setEffectiveWeight(1.0);
          this.repositionUpperGuardAction.play();
        } else if (this.currentAttackAction && this.currentAttackAction.isRunning()) {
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

      if (this.state === 'reposition' && this.activeDodgeLowerAction && this.kinematicController) {
        const airProg = this.kinematicController.getAirborneProgress();
        if (airProg >= 0) {
          // Per-direction apex hang-time slow-down from BOSS_CONFIG.repositionAirSlowdowns
          const hangSlowdown =
            BOSS_CONFIG.repositionAirSlowdowns[this.activeDodgeDirection ?? 'back'] ?? 0.60;
          const apexFactor = 1.0 - hangSlowdown * Math.sin(Math.PI * airProg);
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * apexFactor);
        } else if (this.kinematicController.currentPhase === 'Windup') {
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * 1.1);
        } else {
          this.activeDodgeLowerAction.setEffectiveTimeScale(this.repositionBaseTimeScale * 1.0);
        }
      }

      this.mixer.update(delta);
    }
    if (this.kinematicController) {
      this.kinematicController.update(delta, this.group.rotation.y);
      const rootMotionDelta = this.kinematicController.consumeRootMotionDelta(_rootMotionScratch);
      if (rootMotionDelta.lengthSq() > 0) {
        this.group.position.add(rootMotionDelta);
      }
      this.group.position.y = this.state === 'reposition' ? this.kinematicController.currentDodgeHeight : 0;
    } else if (this.state !== 'reposition') {
      this.group.position.y = 0;
    }
    // Single world-matrix update after mixer.update() so IK and weapon sockets read fresh transforms
    if (this.modelScene) {
      this.modelScene.updateMatrixWorld(true);
    } else if (this.handBone) {
      this.handBone.updateMatrixWorld(true);
    }
    if (this.handBone) {
      this.weapon.leftHandGripLocator.getWorldPosition(this.ikGripScratch);
      const shouldHoldTwoHanded =
        this.currentAttack === null &&
        this.state !== 'dead' &&
        this.state !== 'stagger' &&
        this.state !== 'phaseTransition' &&
        (this.isLocomotionActive || this.isRepositionActive || this.repositionCrossfadeWeight > 0.05);
      this.twoHandIK.update(delta, this.ikGripScratch, shouldHoldTwoHanded);
    }
    this.weapon.update(delta);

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
        const trailCfg = BOSS_ATTACK_CONFIG.bladeTrails;
        const trailColor = this.isPhase2
          ? (this.currentAttack?.isHeavy ? trailCfg.phase2HeavyColor : trailCfg.phase2LightColor)
          : (this.currentAttack?.isHeavy ? trailCfg.phase1HeavyColor : trailCfg.phase1LightColor);
        const trailIntensity = this.isPhase2
          ? trailCfg.phase2Intensity
          : (this.currentAttack?.isHeavy ? trailCfg.phase1HeavyIntensity : trailCfg.phase1LightIntensity);
        this.vfxSystem?.beginBladeTrail('boss', trailColor, trailIntensity);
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

    let playerSnapshot: PlayerCombatSnapshot;
    if (player instanceof THREE.Vector3) {
      _fallbackPlayerSnapshot.position.copy(player);
      playerSnapshot = _fallbackPlayerSnapshot;
    } else {
      playerSnapshot = player;
    }

    // Poise passive regeneration & Phase 2 threshold check
    this.combatState.regeneratePoise(delta, 12.0);

    if (this.combatState.shouldTriggerPhase2(BOSS_ATTACK_CONFIG.phase2.hpThresholdRatio)) {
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

  private getRunningFullBodyWeightSum(): number {
    let sum = 0;
    const idle = this.idleAction;
    const fwd = this.walkForwardAction;
    const back = this.walkBackAction;
    const left = this.strafeLeftAction;
    const right = this.strafeRightAction;
    const run = this.runAction;
    const atk = this.currentAttackAction;
    const curr = this.currentAction;
    const out = this.outgoingAction;

    if (idle && idle.isRunning() && idle.enabled && !idle.paused) sum += idle.getEffectiveWeight();
    if (fwd && fwd.isRunning() && fwd.enabled && !fwd.paused) sum += fwd.getEffectiveWeight();
    if (back && back.isRunning() && back.enabled && !back.paused) sum += back.getEffectiveWeight();
    if (left && left.isRunning() && left.enabled && !left.paused) sum += left.getEffectiveWeight();
    if (right && right.isRunning() && right.enabled && !right.paused) sum += right.getEffectiveWeight();
    if (run && run.isRunning() && run.enabled && !run.paused) sum += run.getEffectiveWeight();
    if (atk && !this.locoActionSet.has(atk) && atk.isRunning() && atk.enabled && !atk.paused) {
      sum += atk.getEffectiveWeight();
    }
    if (curr && curr !== atk && !this.locoActionSet.has(curr) && curr.isRunning() && curr.enabled && !curr.paused) {
      sum += curr.getEffectiveWeight();
    }
    if (out && out !== atk && out !== curr && !this.locoActionSet.has(out) && out.isRunning() && out.enabled && !out.paused) {
      sum += out.getEffectiveWeight();
    }
    return sum;
  }

  private applyLocomotionActionWeight(
    action: THREE.AnimationAction | null,
    weight: number,
    master: number,
    cullZeroWeight: boolean,
  ): void {
    if (!action) return;
    if (master <= 0 || (cullZeroWeight && weight <= 0.001)) {
      if (action.getEffectiveWeight() !== 0) {
        action.setEffectiveWeight(0);
      }
      if (action.isRunning() && action !== this.currentAction) {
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

  public getBladeHitboxWorldPosition(target: THREE.Vector3 = _defaultBladePosScratch): THREE.Vector3 {
    return BossCombatResolver.resolveBladeHitboxPosition(
      this.weapon,
      this.kinematicController,
      this.currentAttack,
      target,
    );
  }

  public getWeaponBladeSegment(
    outBase: THREE.Vector3 = _defaultSegBaseScratch,
    outTip: THREE.Vector3 = _defaultSegTipScratch,
  ): WeaponBladeSegment {
    return BossCombatResolver.resolveWeaponBladeSegment(
      this.weapon,
      this.group.position,
      this.group.rotation.y,
      outBase,
      outTip,
    );
  }

  public getFootLocation(outFoot: THREE.Vector3 = _defaultFootPosScratch): THREE.Vector3 {
    if (this.kinematicController?.leftFootBone) {
      this.kinematicController.leftFootBone.updateMatrixWorld(false);
      this.kinematicController.leftFootBone.getWorldPosition(outFoot);
      return outFoot;
    }
    return outFoot.set(this.group.position.x, this.group.position.y + 0.2, this.group.position.z);
  }

  public getBodyCapsule(): BodyCapsule {
    return BossCombatResolver.resolveBodyCapsule(this.group.position, this.radius, 2.45);
  }

  public takeDamage(damage: number, poiseDamage: number): boolean {
    const outcome = this.combatState.applyDamage(damage, poiseDamage);
    if (outcome === BossDamageOutcome.Ignored) return false;

    const pos = this.group.position;
    if (outcome === BossDamageOutcome.Killed) {
      this.currentAttack = null;
      this.isAttackActiveFrames = false;
      if (this.currentAttackAction) {
        this.currentAction = this.currentAttackAction;
        this.currentAttackAction = null;
      }
      this.playAction('die', 0.15, THREE.LoopOnce, true, 1.0);
      this.signals.emitDied(pos.x, pos.y, pos.z);
      return true;
    }

    if (outcome === BossDamageOutcome.Staggered) {
      this.isRepositionActive = false;
      this.repositionCrossfadeWeight = 0;
      pos.y = 0;
      this.currentAttack = null;
      this.isAttackActiveFrames = false;
      if (this.currentAttackAction) {
        this.currentAction = this.currentAttackAction;
        this.currentAttackAction = null;
      }
      this.playAction('hit', 0.12, THREE.LoopOnce, true, 0.8);
      this.signals.emitStaggered(pos.x, pos.y, pos.z);
    }

    this.signals.emitDamageApplied(damage, pos.x, pos.y, pos.z);
    this.ai.onDamaged?.(damage, poiseDamage);
    return true;
  }

  public triggerPhase2(playerPos?: THREE.Vector3): void {
    this.combatState.beginPhase2();
    this.currentAttack = null;
    this.attackTimer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.hasTriggeredRoarShockwave = false;
    this.isAttackActiveFrames = false;
    this.ai.clearGoalStack();
    this.ai.attackCooldown = 0;
    this.ai.startPhaseTransition?.();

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

    this.playAction(
      'taunt_battlecry',
      BOSS_ATTACK_CONFIG.phase2Roar.fadeInDurationSec,
      THREE.LoopOnce,
      true,
      BOSS_ATTACK_CONFIG.phase2Roar.playbackSpeed,
    );
    this.signals.emitPhase2Triggered(
      this.group.position.x,
      this.group.position.y,
      this.group.position.z,
    );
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
    const enterThreshold = 0.11; // ~6.3 deg to start turn clip immediately without sliding
    const exitThreshold = 0.035; // ~2.0 deg to finish turn clip cleanly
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
    this.combatState.reset();
    this.currentAttack = null;
    this.attackTimer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.hasTriggeredRoarShockwave = false;
    this.isAttackActiveFrames = false;
    this.weapon.disablePhase2LightningFlame();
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

    // Reset turn & reposition animations
    this.setTurnDirection(null);
    this.isRepositionActive = false;
    this.repositionCrossfadeWeight = 0;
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

    // 3. Initialize synchronized locomotion blend layer
    this.initLocomotionBlendLayer();
    this.mixer?.update(0);

    // 4. Coordinates, rotation & material reset
    this.group.position.copy(spawnPos);
    this.group.position.y = 0;
    this.group.rotation.set(0, Math.PI, 0);
    this.group.updateMatrixWorld(true);
    this.prevWorldPos.copy(this.group.position);
    this.hasPrevWorldPos = true;
    this.actualGroundSpeed = 0;
    this.locomotionPhase = 0;

    this.weapon.resetMaterialColor();
  }

  public dispose(): void {
    this.swordHitboxDebugger.dispose();
    this.footHitboxDebugger.dispose();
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
