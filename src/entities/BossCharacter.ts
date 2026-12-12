import * as THREE from 'three';
import { type AttackDefinition } from '../combat/FrameCombat';
import { HitboxVisualDebugger } from '../combat/HitboxVisualDebugger';
import { KinematicCombatController } from '../combat/KinematicCombatController';
import type { AudioSystem } from '../systems/AudioSystem';
import type { VFXSystem } from '../systems/VFXSystem';
import { ModelLoader } from '../utils/ModelLoader';
import {
  DEFAULT_BOSS_WEAPON_SOCKET,
  loadSocketConfig,
  applyWeaponSocketTransform,
} from '../combat/WeaponSocketConfig';
import type { WeaponBladeSegment, BodyCapsule } from '../combat/WeaponCollisionSystem';
import { BossAI, BOSS_CONFIG, type PlayerCombatSnapshot } from './boss/BossAI';
import { BOSS_ATTACK_CONFIG } from '../config/bossAttackConfig';
import type { BossDodgeDirection } from '../config/boss/actions/types';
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
import { BossLocomotionAnimator, type BossLocomotionWeights } from './boss/animation/BossLocomotionAnimator';
import { CloakTrackController } from '../utils/CloakTrackController';
import { applyDarkFantasyMaterialFixes, createContactShadowMesh } from '../utils/DarkEnvironment';
import { BossUpperLowerBodyController } from './boss/animation/BossUpperLowerBodyController';
import { BossActionRunner } from './boss/actions/BossActionRunner';
import { BossTwoHandIK } from './boss/BossTwoHandIK';
import { disposeObject3D } from '../utils/dispose';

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
export type { BossDodgeDirection } from '../config/boss/actions/types';

const BOSS_SCALE_MULTIPLIER = 1.2;
const BOSS_TARGET_HEIGHT_METERS = 2.45 * BOSS_SCALE_MULTIPLIER;

export class BossCharacter {
  public readonly group = new THREE.Group();
  public readonly radius = 1.1 * BOSS_SCALE_MULTIPLIER;
  private contactShadow: THREE.Mesh | null = null;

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

  // AI & Action State (pre-allocated Action Runner + Locomotion/Body/Combat controllers)
  public readonly actionRunner = new BossActionRunner();
  public readonly ai: BossAI = new BossAI(this);
  public get state(): BossState {
    return this.combatState.state;
  }
  public set state(v: BossState) {
    this.combatState.setState(v);
  }
  public get currentAttack(): AttackDefinition | null {
    return this.actionRunner.currentAttack;
  }
  public set currentAttack(v: AttackDefinition | null) {
    this.actionRunner.currentAttack = v;
  }
  public get attackTimer(): number {
    return this.actionRunner.attackTimer;
  }
  public set attackTimer(v: number) {
    this.actionRunner.attackTimer = v;
  }
  public get stateTimer(): number {
    return this.combatState.stateTimer;
  }
  public set stateTimer(v: number) {
    this.combatState.stateTimer = v;
  }
  public get hasHitCurrentSwing(): boolean {
    return this.actionRunner.hasHitCurrentSwing;
  }
  public set hasHitCurrentSwing(v: boolean) {
    this.actionRunner.hasHitCurrentSwing = v;
  }
  public get hasSpawnedSlashArc(): boolean {
    return this.actionRunner.hasSpawnedSlashArc;
  }
  public set hasSpawnedSlashArc(v: boolean) {
    this.actionRunner.hasSpawnedSlashArc = v;
  }
  public get isAttackActiveFrames(): boolean {
    return this.actionRunner.isAttackActiveFrames;
  }
  public set isAttackActiveFrames(v: boolean) {
    this.actionRunner.isAttackActiveFrames = v;
  }
  private get isBossTrailActive(): boolean {
    return this.actionRunner.isBossTrailActive;
  }
  private set isBossTrailActive(v: boolean) {
    this.actionRunner.isBossTrailActive = v;
  }
  private readonly trailBaseScratch = new THREE.Vector3();
  private readonly trailTipScratch = new THREE.Vector3();

  // Locomotion Blend & Split Upper/Lower Body Animation Controllers
  public readonly locomotion = new BossLocomotionAnimator();
  public readonly bodyController = new BossUpperLowerBodyController(this.locomotion);

  public get idleAction(): THREE.AnimationAction | null { return this.locomotion.idleAction; }
  public set idleAction(v: THREE.AnimationAction | null) { this.locomotion.idleAction = v; }
  public get walkForwardAction(): THREE.AnimationAction | null { return this.locomotion.walkForwardAction; }
  public set walkForwardAction(v: THREE.AnimationAction | null) { this.locomotion.walkForwardAction = v; }
  public get walkBackAction(): THREE.AnimationAction | null { return this.locomotion.walkBackAction; }
  public set walkBackAction(v: THREE.AnimationAction | null) { this.locomotion.walkBackAction = v; }
  public get strafeLeftAction(): THREE.AnimationAction | null { return this.locomotion.strafeLeftAction; }
  public set strafeLeftAction(v: THREE.AnimationAction | null) { this.locomotion.strafeLeftAction = v; }
  public get strafeRightAction(): THREE.AnimationAction | null { return this.locomotion.strafeRightAction; }
  public set strafeRightAction(v: THREE.AnimationAction | null) { this.locomotion.strafeRightAction = v; }
  public get runAction(): THREE.AnimationAction | null { return this.locomotion.runAction; }
  public set runAction(v: THREE.AnimationAction | null) { this.locomotion.runAction = v; }
  public get currentAttackAction(): THREE.AnimationAction | null { return this.bodyController.currentAttackAction; }
  public set currentAttackAction(v: THREE.AnimationAction | null) { this.bodyController.currentAttackAction = v; }
  public get locomotionMasterWeight(): number { return this.locomotion.locomotionMasterWeight; }
  public set locomotionMasterWeight(v: number) { this.locomotion.locomotionMasterWeight = v; }
  public get repositionCrossfadeWeight(): number { return this.locomotion.repositionCrossfadeWeight; }
  public set repositionCrossfadeWeight(v: number) { this.locomotion.repositionCrossfadeWeight = v; }
  public get isLocomotionActive(): boolean { return this.locomotion.isLocomotionActive; }
  public set isLocomotionActive(v: boolean) { this.locomotion.isLocomotionActive = v; }
  public get isRepositionActive(): boolean { return this.locomotion.isRepositionActive; }
  public set isRepositionActive(v: boolean) { this.locomotion.isRepositionActive = v; }
  public get currentWeights(): BossLocomotionWeights { return this.locomotion.currentWeights; }

  public get splitClips(): Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }> { return this.bodyController.splitClips; }
  public get dodgeLowerActions(): Map<BossDodgeDirection, THREE.AnimationAction> { return this.bodyController.dodgeLowerActions; }
  public get activeDodgeLowerAction(): THREE.AnimationAction | null { return this.bodyController.activeDodgeLowerAction; }
  public set activeDodgeLowerAction(v: THREE.AnimationAction | null) { this.bodyController.activeDodgeLowerAction = v; }
  public get activeDodgeDirection(): BossDodgeDirection | null { return this.bodyController.activeDodgeDirection; }
  public set activeDodgeDirection(v: BossDodgeDirection | null) { this.bodyController.activeDodgeDirection = v; }
  public get repositionUpperGuardAction(): THREE.AnimationAction | null { return this.bodyController.repositionUpperGuardAction; }
  public set repositionUpperGuardAction(v: THREE.AnimationAction | null) { this.bodyController.repositionUpperGuardAction = v; }
  public get isFullBodyExemptAttack(): boolean { return this.bodyController.isFullBodyExemptAttack; }
  public set isFullBodyExemptAttack(v: boolean) { this.bodyController.isFullBodyExemptAttack = v; }
  public get currentUpperActionName(): string { return this.bodyController.currentUpperActionName; }
  public set currentUpperActionName(v: string) { this.bodyController.currentUpperActionName = v; }
  private readonly cloakController = new CloakTrackController();

  public setCloakAnimationEnabled(enabled: boolean): void {
    this.cloakController.setEnabled(enabled);
  }

  public getCloakDiagnostics() {
    return this.cloakController.getDiagnostics();
  }
  public get currentLowerActionName(): string { return this.bodyController.currentLowerActionName; }
  public set currentLowerActionName(v: string) { this.bodyController.currentLowerActionName = v; }
  public get turnLeftAction(): THREE.AnimationAction | null { return this.bodyController.turnLeftAction; }
  public set turnLeftAction(v: THREE.AnimationAction | null) { this.bodyController.turnLeftAction = v; }
  public get turnRightAction(): THREE.AnimationAction | null { return this.bodyController.turnRightAction; }
  public set turnRightAction(v: THREE.AnimationAction | null) { this.bodyController.turnRightAction = v; }
  public get turnUpperIdleAction(): THREE.AnimationAction | null { return this.bodyController.turnUpperIdleAction; }
  public set turnUpperIdleAction(v: THREE.AnimationAction | null) { this.bodyController.turnUpperIdleAction = v; }
  public get turnDirection(): 'left' | 'right' | null { return this.bodyController.turnDirection; }
  public set turnDirection(v: 'left' | 'right' | null) { this.bodyController.turnDirection = v; }
  public get currentTurnLeftWeight(): number { return this.bodyController.currentTurnLeftWeight; }
  public set currentTurnLeftWeight(v: number) { this.bodyController.currentTurnLeftWeight = v; }
  public get currentTurnRightWeight(): number { return this.bodyController.currentTurnRightWeight; }
  public set currentTurnRightWeight(v: number) { this.bodyController.currentTurnRightWeight = v; }
  public get targetTurnLeftWeight(): number { return this.bodyController.targetTurnLeftWeight; }
  public set targetTurnLeftWeight(v: number) { this.bodyController.targetTurnLeftWeight = v; }
  public get targetTurnRightWeight(): number { return this.bodyController.targetTurnRightWeight; }
  public set targetTurnRightWeight(v: number) { this.bodyController.targetTurnRightWeight = v; }

  // Telegraph warning & combat signal bus
  public get telegraphGlow(): number {
    return this.combatState.telegraphGlow;
  }
  public set telegraphGlow(v: number) {
    this.combatState.telegraphGlow = v;
  }
  public readonly signals = new BossCombatSignalBus();
  public get hasTriggeredGroundSlam(): boolean {
    return this.actionRunner.hasTriggeredGroundSlam;
  }
  public set hasTriggeredGroundSlam(v: boolean) {
    this.actionRunner.hasTriggeredGroundSlam = v;
  }
  public get hasTriggeredRoarShockwave(): boolean {
    return this.actionRunner.hasTriggeredRoarShockwave;
  }
  public set hasTriggeredRoarShockwave(v: boolean) {
    this.actionRunner.hasTriggeredRoarShockwave = v;
  }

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
  public get currentActionName(): string { return this.bodyController.currentActionName; }
  public set currentActionName(v: string) { this.bodyController.currentActionName = v; }
  public currentModelId = 'malakhor';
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
  public get actions(): Map<string, THREE.AnimationAction> { return this.bodyController.actions; }
  private get currentAction(): THREE.AnimationAction | null { return this.bodyController.currentAction; }
  private set currentAction(v: THREE.AnimationAction | null) { this.bodyController.currentAction = v; }
  private modelScene: THREE.Group | null = null;
  public rawClips: THREE.AnimationClip[] = [];

  public get modelId(): string {
    return this.currentModelId;
  }

  constructor(initialModelId = 'malakhor') {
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
      if (this.modelScene) {
        this.mixer.uncacheRoot(this.modelScene);
      }
      this.mixer = null;
    }
    this.bodyController.clearBindings();
    this.currentActionName = '';

    if (this.modelScene) {
      this.group.remove(this.modelScene);
      disposeObject3D(this.modelScene);
      this.modelScene = null;
      this.handBone = null;
      this.twoHandIK.clear();
    }

    // 3. Ensure Weapon (lower_orc_great_sword.glb) is loaded
    await this.weapon.ensureLoaded();

    // 4. Load GLTF model dynamically via ModelLoader / SkinRegistry
    const skinEntry = ModelLoader.getSkinEntry('boss', modelId);
    const resolvedId = skinEntry?.id ?? modelId;
    const bossGltf = await ModelLoader.loadModel('boss', resolvedId);
    this.modelScene = bossGltf.scene;
    this.rawClips = bossGltf.animations;

    // Scale to 1.2x height (2.94m) and align forward orientation (-Z)
    const rawBox = new THREE.Box3().setFromObject(this.modelScene);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const scaleFactor = BOSS_TARGET_HEIGHT_METERS / (rawSize.y || 1);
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

    applyDarkFantasyMaterialFixes(this.modelScene);

    // 4. Locate target socket hand bone (specifically mixamorig:RightHand, RightHand, PalmR)
    this.cloakController.bind(this.modelScene, {
      colliderScale: skinEntry?.colliderScale,
      clothOverrides: skinEntry?.clothOverrides,
    });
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
      const socketCfg = skinEntry?.weaponSocket ?? loadSocketConfig('boss', DEFAULT_BOSS_WEAPON_SOCKET);
      applyWeaponSocketTransform(this.greatswordGroup, socketCfg, this.handBone, this.modelScene.scale.x);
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

    // Bind animations, split upper/lower layers, turn clips, dodge clips, and locomotion blend
    this.bodyController.bindModel(
      this.mixer,
      this.modelScene,
      this.rawClips,
      this.kinematicController,
      bossGltf.animations,
    );

    this.group.add(this.modelScene);
    if (!this.contactShadow) {
      this.contactShadow = createContactShadowMesh(1.45 * BOSS_SCALE_MULTIPLIER, 0.52);
      this.group.add(this.contactShadow);
    }
    this.currentModelId = resolvedId;
    this.isLoaded = true;
  }

  public findAction(name: string): THREE.AnimationAction | null {
    return this.bodyController.findAction(name);
  }

  public initLocomotionBlendLayer(): void {
    this.bodyController.initLocomotionBlendLayer();
  }

  public updateLocomotionWeights(delta: number, strafeDir: number, radialFactor: number): void {
    this.bodyController.updateLocomotionWeights(delta, strafeDir, radialFactor);
  }

  public setTurnDirection(dir: 'left' | 'right' | null): void {
    this.bodyController.setTurnDirection(dir, this.currentAttack !== null);
  }

  public updateTurnWeights(delta: number): void {
    this.bodyController.updateTurnWeights(
      delta,
      this.currentAttack !== null,
      this.combatState.lifecycleState,
    );
  }

  public startAttackAction(clipName: string, timeScale: number, fadeDuration = 0.18): THREE.AnimationAction | null {
    return this.bodyController.startAttackAction(clipName, timeScale, fadeDuration, this.group.position);
  }

  public startRepositionJump(
    dir: BossDodgeDirection,
    worldMoveDir: THREE.Vector3,
    distanceMeters: number,
    heightMeters = 1.15,
    timeScale = 0.65,
    fadeDuration = 0.14,
  ): number {
    this.currentAttack = null;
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
    return this.bodyController.startRepositionJump(
      dir,
      worldMoveDir,
      distanceMeters,
      heightMeters,
      timeScale,
      fadeDuration,
    );
  }

  public isRepositionJumpFinished(): boolean {
    return this.bodyController.isRepositionJumpFinished();
  }

  public beginRecoveryBlendToIdle(fadeDuration = 0.40): void {
    this.bodyController.beginRecoveryBlendToIdle(fadeDuration);
  }

  public returnToLocomotion(fadeDuration = 0.34): void {
    this.bodyController.returnToLocomotion(fadeDuration);
    this.group.position.y = 0;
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
    return this.bodyController.playAction(
      name,
      fadeDuration,
      loop,
      clampWhenFinished,
      timeScale,
      this.currentAttack !== null,
    );
  }

  /**
   * [Purpose]: Orchestrates per-frame boss lifecycle updates including animation mixer, kinematic motion, hitbox tracking, and AI subgoals.
   * @condition Invoked every tick from the primary 60Hz game loop when boss entity is active.
   * @param delta,elapsed,player,arenaRadius,arena Time step (seconds), total time, player spatial snapshot, arena bounding radius, and arena reference.
   * @returns Advances boss animation, physics transform, combat state, and telegraph/hitbox evaluations.
   */
  public update(
    delta: number,
    _elapsed: number,
    player: THREE.Vector3 | PlayerCombatSnapshot,
    arenaRadius: number,
    arena?: any,
  ): void {
    if (!this.isLoaded) return;
    this.bodyController.updateFrame(
      delta,
      this.group.position,
      this.combatState,
      this.currentAttack !== null,
      BOSS_CONFIG.repositionAirSlowdowns,
    );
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
    // Single world-matrix update after mixer.update() so colliders, cloak chain, IK, and weapon sockets read fresh transforms
    if (this.modelScene) {
      this.modelScene.updateMatrixWorld(true);
    } else if (this.handBone) {
      this.handBone.updateMatrixWorld(true);
    }
    if (this.contactShadow) {
      this.contactShadow.position.y = 0.015 - this.group.position.y;
    }
    this.cloakController.apply(delta, this.group.position, this.group.rotation.y);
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
    return BossCombatResolver.resolveBodyCapsule(this.group.position, this.radius, BOSS_TARGET_HEIGHT_METERS);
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
    this.bodyController.faceTarget(
      this.group,
      targetPos,
      turnRateOrMaxTurnRate,
      delta,
      isActivelyMoving,
      this.currentAttack !== null || this.state === 'stagger' || this.state === 'dead',
    );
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

    // Reset Goal-Stack AI & Kinematic controller
    this.ai.reset();
    this.kinematicController?.reset();

    // Reset split layers & synchronized locomotion blend layer
    this.bodyController.reset();

    // Coordinates, rotation & material reset
    this.group.position.copy(spawnPos);
    this.group.position.y = 0;
    this.group.rotation.set(0, Math.PI, 0);
    this.group.updateMatrixWorld(true);
    this.locomotion.syncSpawnPosition(this.group.position);

    this.weapon.resetMaterialColor();
  }

  public dispose(): void {
    this.swordHitboxDebugger.dispose();
    this.footHitboxDebugger.dispose();
    this.bodyController.dispose();
    this.weapon.dispose();
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.modelScene) {
        this.mixer.uncacheRoot(this.modelScene);
      }
      this.mixer = null;
    }
    disposeObject3D(this.group);
  }
}
