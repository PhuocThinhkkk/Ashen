import * as THREE from 'three';
import {
  type AttackDefinition,
  type DodgeDefinition,
  PLAYER_DODGE,
} from '../combat/FrameCombat';
import { PLAYER_CONFIG } from '../config/player/player.config';
import { KinematicCombatController } from '../combat/KinematicCombatController';
import { HitboxVisualDebugger } from '../combat/HitboxVisualDebugger';
import type { CombatInputs } from '../core/types';
import type { AudioSystem } from '../systems/AudioSystem';
import type { VFXSystem } from '../systems/VFXSystem';
import { createGLTFLoader } from '../utils/ModelLoader';
import { getAssetUrl } from '../utils/assetPath';
import { DEFAULT_PLAYER_WEAPON_SOCKET } from '../combat/WeaponSocketConfig';
import type { WeaponBladeSegment, BodyCapsule } from '../combat/WeaponCollisionSystem';
import { loadHealingFlaskMesh } from './player/HealingFlask';
import { updateSpinePitchTilt } from './player/PlayerSpineTilt';
import { PlayerDualLayerAnimator } from './player/PlayerDualLayerAnimator';
import { PlayerActionRunner } from './player/actions/PlayerActionRunner';
import {
  PlayerCombatState,
  PlayerLifecycleState,
  type PlayerAttackPhase,
  type PlayerState,
} from './player/combat/PlayerCombatState';
import { CloakTrackController } from '../utils/CloakTrackController';
import {
  assembleCharacterRig,
  attachWeaponToSocket,
  ensureContactShadow,
  resolveLeftHandSocket,
  resolveSpineChainBones,
} from '../utils/CharacterRigAssembler';
import { disposeObject3D } from '../utils/dispose';
import { clampCircleXZ, forwardFromYawXZ } from '../math/SpatialMath';

const _playerHitboxScratch = new THREE.Vector3();
const _playerSegBaseScratch = new THREE.Vector3();
const _playerSegTipScratch = new THREE.Vector3();
const _playerFwdScratch = new THREE.Vector3();
const _flaskWorldPosScratch = new THREE.Vector3();
const _defaultPlayerSpawn = new THREE.Vector3(0, 0, 10);

export type { PlayerState };

export class PlayerCharacter {
  public readonly group = new THREE.Group();
  public readonly velocity = new THREE.Vector3();
  public readonly radius = PLAYER_CONFIG.stats.radius;

  public get position(): THREE.Vector3 {
    return this.group.position;
  }

  // Flat Composition Root Modules
  public readonly combatState = new PlayerCombatState();
  public readonly animator = new PlayerDualLayerAnimator();
  public readonly actionRunner = new PlayerActionRunner();
  public readonly dodgeConfig: DodgeDefinition = PLAYER_DODGE;

  // Compatibility Pass-Through Accessors for CombatState
  public get maxHp(): number { return this.combatState.maxHp; }
  public set maxHp(v: number) { this.combatState.maxHp = v; }
  public get hp(): number { return this.combatState.hp; }
  public set hp(v: number) { this.combatState.hp = v; }

  public get maxStamina(): number { return this.combatState.maxStamina; }
  public set maxStamina(v: number) { this.combatState.maxStamina = v; }
  public get stamina(): number { return this.combatState.stamina; }
  public set stamina(v: number) { this.combatState.stamina = v; }
  public get staminaRegenDelay(): number { return this.combatState.staminaRegenDelay; }
  public set staminaRegenDelay(v: number) { this.combatState.staminaRegenDelay = v; }

  public get state(): PlayerState { return this.combatState.state; }
  public set state(v: PlayerState) { this.combatState.setState(v); }

  public get currentAttack(): AttackDefinition | null { return this.combatState.currentAttack; }
  public set currentAttack(v: AttackDefinition | null) { this.combatState.currentAttack = v; }
  public get attackTimer(): number { return this.combatState.attackTimer; }
  public set attackTimer(v: number) { this.combatState.attackTimer = v; }
  public get attackPhase(): PlayerAttackPhase { return this.combatState.attackPhase; }
  public set attackPhase(v: PlayerAttackPhase) { this.combatState.setAttackPhase(v); }
  public get comboStep(): number { return this.combatState.comboStep; }
  public set comboStep(v: number) { this.combatState.comboStep = v; }
  public get comboQueued(): boolean { return this.combatState.comboQueued; }
  public set comboQueued(v: boolean) { this.combatState.comboQueued = v; }
  public get hasHitCurrentSwing(): boolean { return this.combatState.hasHitCurrentSwing; }
  public set hasHitCurrentSwing(v: boolean) { this.combatState.hasHitCurrentSwing = v; }
  public get hasSpawnedSlashArc(): boolean { return this.combatState.hasSpawnedSlashArc; }
  public set hasSpawnedSlashArc(v: boolean) { this.combatState.hasSpawnedSlashArc = v; }

  private isPlayerTrailActive = false;
  private readonly trailBaseScratch = new THREE.Vector3();
  private readonly trailTipScratch = new THREE.Vector3();

  public get dodgeTimer(): number { return this.combatState.dodgeTimer; }
  public set dodgeTimer(v: number) { this.combatState.dodgeTimer = v; }
  public get dodgeDirection(): THREE.Vector3 { return this.combatState.dodgeDirection; }
  public get isInvulnerable(): boolean { return this.combatState.isInvulnerable; }
  public set isInvulnerable(v: boolean) { this.combatState.isInvulnerable = v; }
  public get isIFrameVisualActive(): boolean { return this.combatState.isIFrameVisualActive; }
  public set isIFrameVisualActive(v: boolean) { this.combatState.isIFrameVisualActive = v; }

  public get staggerTimer(): number { return this.combatState.staggerTimer; }
  public set staggerTimer(v: number) { this.combatState.staggerTimer = v; }

  public get isGrounded(): boolean { return this.combatState.isGrounded; }
  public set isGrounded(v: boolean) { this.combatState.isGrounded = v; }
  public get verticalVelocity(): number { return this.combatState.verticalVelocity; }
  public set verticalVelocity(v: number) { this.combatState.verticalVelocity = v; }
  public readonly gravity = PLAYER_CONFIG.physics.gravity;
  public readonly jumpImpulse = PLAYER_CONFIG.physics.jumpImpulse;
  public get isAirborneAttack(): boolean { return this.combatState.isAirborneAttack; }
  public set isAirborneAttack(v: boolean) { this.combatState.isAirborneAttack = v; }

  // Target-Lock Procedural Downward Spine Tilt
  public currentTiltAngle = 0;
  private spineBones: THREE.Object3D[] = [];

  // Drinking While Walking State & Limited Heal Charges
  public get isDrinking(): boolean { return this.combatState.isDrinking; }
  public set isDrinking(v: boolean) { this.combatState.isDrinking = v; }
  public get drinkTimer(): number { return this.combatState.drinkTimer; }
  public set drinkTimer(v: number) { this.combatState.drinkTimer = v; }
  public readonly drinkDuration = PLAYER_CONFIG.flask.drinkDuration;
  public get hasHealedDuringDrink(): boolean { return this.combatState.hasHealedDuringDrink; }
  public set hasHealedDuringDrink(v: boolean) { this.combatState.hasHealedDuringDrink = v; }
  public get maxHealCharges(): number { return this.combatState.maxHealCharges; }
  public set maxHealCharges(v: number) { this.combatState.maxHealCharges = v; }
  public get healCharges(): number { return this.combatState.healCharges; }
  public set healCharges(v: number) { this.combatState.healCharges = v; }
  public flaskMesh: THREE.Group | null = null;
  public leftHandBone: THREE.Object3D | null = null;

  public get isPivot180(): boolean { return this.combatState.isPivot180; }
  public set isPivot180(v: boolean) { this.combatState.isPivot180 = v; }
  public get pivot180Timer(): number { return this.combatState.pivot180Timer; }
  public set pivot180Timer(v: number) { this.combatState.pivot180Timer = v; }
  public get pivotTargetYaw(): number { return this.combatState.pivotTargetYaw; }
  public set pivotTargetYaw(v: number) { this.combatState.pivotTargetYaw = v; }
  public get isRunStopping(): boolean { return this.combatState.isRunStopping; }
  public set isRunStopping(v: boolean) { this.combatState.isRunStopping = v; }
  public get runStopTimer(): number { return this.combatState.runStopTimer; }
  public set runStopTimer(v: number) { this.combatState.runStopTimer = v; }
  public get wasSprinting(): boolean { return this.combatState.wasSprinting; }
  public set wasSprinting(v: boolean) { this.combatState.wasSprinting = v; }

  public get upperBodyAction(): THREE.AnimationAction | null {
    return this.animator.upperBodyAction;
  }
  public set upperBodyAction(action: THREE.AnimationAction | null) {
    this.animator.upperBodyAction = action;
  }

  public get lowerBodyAction(): THREE.AnimationAction | null {
    return this.animator.lowerBodyAction;
  }
  public set lowerBodyAction(action: THREE.AnimationAction | null) {
    this.animator.lowerBodyAction = action;
  }

  public get currentUpperActionName(): string {
    return this.animator.currentUpperActionName;
  }
  public set currentUpperActionName(name: string) {
    this.animator.currentUpperActionName = name;
  }

  public get currentLowerActionName(): string {
    return this.animator.currentLowerActionName;
  }
  public set currentLowerActionName(name: string) {
    this.animator.currentLowerActionName = name;
  }

  public get currentActionName(): string {
    return this.animator.currentActionName;
  }
  public set currentActionName(name: string) {
    this.animator.currentActionName = name;
  }

  public get currentAction(): THREE.AnimationAction | null {
    return this.animator.currentAction;
  }
  public set currentAction(action: THREE.AnimationAction | null) {
    this.animator.currentAction = action;
  }

  public get isUpperBodyOverride(): boolean {
    return this.animator.isUpperBodyOverride;
  }
  public set isUpperBodyOverride(val: boolean) {
    this.animator.isUpperBodyOverride = val;
  }

  public get upperActions(): Map<string, THREE.AnimationAction> {
    return this.animator.upperActions;
  }

  public get lowerActions(): Map<string, THREE.AnimationAction> {
    return this.animator.lowerActions;
  }

  public get splitClips(): Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }> {
    return this.animator.splitClips;
  }

  public get actions(): Map<string, THREE.AnimationAction> {
    return this.animator.actions;
  }

  // Model & Animation State
  public isLoaded = false;
  public loadPromise: Promise<void>;
  public mixer: THREE.AnimationMixer | null = null;
  public kinematicController: KinematicCombatController | null = null;
  public handBone: THREE.Object3D | null = null;
  public swordObject: THREE.Object3D | null = null;
  public readonly bladeBaseLocator = new THREE.Object3D();
  public readonly bladeTipLocator = new THREE.Object3D();
  public currentModelId = 'ashen_knight';
  public readonly hitboxDebugger = new HitboxVisualDebugger({
    size: new THREE.Vector3(0.28, 1.4, 0.28),
    offset: new THREE.Vector3(0, 0.7, 0),
  });
  public vfxSystem: VFXSystem | null = null;
  public audioSystem: AudioSystem | null = null;
  private readonly loader = createGLTFLoader();
  public modelScene: THREE.Group | null = null;
  private contactShadow: THREE.Mesh | null = null;
  private readonly cloakController = new CloakTrackController();

  public setCloakAnimationEnabled(enabled: boolean): void {
    this.cloakController.setEnabled(enabled);
  }

  public getCloakDiagnostics() {
    return this.cloakController.getDiagnostics();
  }

  public get modelId(): string {
    return this.currentModelId;
  }

  constructor(initialModelId = 'ashen_knight') {
    this.loadPromise = this.loadModel(initialModelId);
  }

  /**
   * [Purpose]: Asynchronously loads the player character GLB model, configures materials, binds skeletal bones, and initializes dual-layer animation actions.
   * @condition Invoked during player construction or upon character model variant hot-swap.
   * @param modelId Unique string identifier for the player model asset.
   * @returns Resolves when skeletal meshes, weapon sockets, and animation split layers are ready.
   */
  public async loadModel(modelId: string): Promise<void> {
    this.isLoaded = false;

    // 1. Detach weapon and items from existing bones
    if (this.swordObject && this.swordObject.parent) {
      this.swordObject.parent.remove(this.swordObject);
    }
    if (this.flaskMesh && this.flaskMesh.parent) {
      this.flaskMesh.parent.remove(this.flaskMesh);
    }
    if (this.flaskMesh) {
      disposeObject3D(this.flaskMesh);
    }
    this.flaskMesh = null;
    this.leftHandBone = null;
    this.spineBones = [];

    // 2. Stop and dispose existing model scene & animations
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.modelScene) {
        this.mixer.uncacheRoot(this.modelScene);
      }
      this.mixer = null;
    }
    this.animator.clear();

    if (this.modelScene) {
      this.group.remove(this.modelScene);
      disposeObject3D(this.modelScene);
      this.modelScene = null;
      this.handBone = null;
    }

    if (!this.swordObject) {
      const swordGltf = await this.loader.loadAsync(getAssetUrl('assets/weapons/chevalier_sword.glb'));
      this.swordObject = swordGltf.scene;
      this.swordObject.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
        }
      });
      this.bladeBaseLocator.name = 'PlayerBladeBase';
      this.bladeBaseLocator.position.set(0, 0, 0.25);
      this.swordObject.add(this.bladeBaseLocator);

      this.bladeTipLocator.name = 'PlayerBladeTip';
      this.bladeTipLocator.position.set(0, 0, 1.45);
      this.swordObject.add(this.bladeTipLocator);
    }

    // 4. Load & assemble Player Model dynamically via CharacterRigAssembler
    const assembled = await assembleCharacterRig({
      entityType: 'player',
      modelId,
      targetHeightMeters: PLAYER_CONFIG.stats.targetHeightMeters,
      cloakController: this.cloakController,
    });
    const { resolvedId, skinEntry, gltf } = assembled;
    this.modelScene = assembled.modelScene;
    this.handBone = assembled.handBone;
    this.mixer = assembled.mixer;

    if (!this.handBone) {
      console.warn(`[PlayerCharacter] Hand socket bone not found in model "${modelId}".`);
    }

    // Locate LeftHand bone for flask mesh
    this.leftHandBone = resolveLeftHandSocket(this.modelScene);
    if (this.leftHandBone) {
      this.flaskMesh = await loadHealingFlaskMesh(
        this.loader,
        this.leftHandBone,
        skinEntry?.potionSocket,
      );
      this.leftHandBone.add(this.flaskMesh);
      this.leftHandBone.updateMatrixWorld(true);
    }

    // Locate Spine bones for procedural target-lock pitch tilt
    this.spineBones = resolveSpineChainBones(this.modelScene);

    // 5. Parent weapon directly to socket bone (scaled to 1.4m broadsword proportion)
    attachWeaponToSocket({
      handBone: this.handBone,
      weapon: this.swordObject,
      socketStorageKey: 'player',
      defaultSocket: DEFAULT_PLAYER_WEAPON_SOCKET,
      skinSocket: skinEntry?.weaponSocket,
      hitboxDebugger: this.hitboxDebugger,
    });

    // 6. Setup Kinematic Combat Controller & bind armature
    this.kinematicController = new KinematicCombatController(this.mixer);
    this.kinematicController.bindArmature(this.modelScene);
    this.updateKinematicCallbacks();

    // Initialize dual-layer animation actions
    this.animator.initAnimations(this.mixer, gltf.animations, this.kinematicController);

    this.group.add(this.modelScene);
    this.contactShadow = ensureContactShadow(
      this.group,
      this.contactShadow,
      PLAYER_CONFIG.shadow.radius,
      PLAYER_CONFIG.shadow.opacity,
    );
    this.currentModelId = resolvedId;
    this.isLoaded = true;

    // Play default standardized idle across both layers
    this.playFullBodyAction('idle', 0.1);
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
      onPeakSwoosh: (freq, duration, isHeavy) => this.audioSystem?.playPeakSwoosh(freq, duration, isHeavy),
      onPeakImpact: (isHeavy) => this.audioSystem?.hitImpact(isHeavy),
      onFootstep: (heavy) => this.audioSystem?.playFootstep(heavy),
      onLandingThud: (heavy) => this.audioSystem?.playLandingThud(heavy),
    });
  }

  public isHitboxActive(): boolean {
    if (
      this.kinematicController?.currentConfig?.hitbox &&
      (this.state === 'attack' || this.isAirborneAttack)
    ) {
      return this.kinematicController.isAttacking;
    }
    if (this.isAirborneAttack) {
      return this.attackPhase === 'active';
    }
    return this.attackPhase === 'active';
  }

  public getHitboxWorldPosition(target: THREE.Vector3 = _playerHitboxScratch): THREE.Vector3 {
    if (this.kinematicController && this.kinematicController.activeHitboxBone) {
      return this.kinematicController.getHitboxWorldPosition(target);
    }
    if (this.swordObject) {
      this.swordObject.getWorldPosition(target);
      return target;
    }
    return target.set(this.group.position.x, this.group.position.y + 1.0, this.group.position.z);
  }

  public getWeaponBladeSegment(
    outBase = _playerSegBaseScratch,
    outTip = _playerSegTipScratch,
  ): WeaponBladeSegment {
    if (this.bladeBaseLocator.parent && this.bladeTipLocator.parent) {
      this.bladeBaseLocator.updateMatrixWorld(false);
      this.bladeTipLocator.updateMatrixWorld(false);
      this.bladeBaseLocator.getWorldPosition(outBase);
      this.bladeTipLocator.getWorldPosition(outTip);
      return { base: outBase, tip: outTip, radius: 0.18 };
    }
    forwardFromYawXZ(this.group.rotation.y, _playerFwdScratch);
    outBase.set(this.group.position.x, this.group.position.y + 1.0, this.group.position.z);
    outTip.copy(outBase).addScaledVector(_playerFwdScratch, 1.4);
    return { base: outBase, tip: outTip, radius: 0.16 };
  }

  public getBodyCapsule(): BodyCapsule {
    return {
      position: this.group.position,
      radius: this.radius,
      height: 1.8,
    };
  }

  public toggleHitboxDebug(visible?: boolean): boolean {
    if (visible !== undefined) {
      this.hitboxDebugger.setVisible(visible);
      return visible;
    }
    return this.hitboxDebugger.toggle();
  }

  public playFullBodyAction(
    name: string,
    fadeDuration = 0.15,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopRepeat,
    clampWhenFinished = false,
    timeScale = 1.0,
    forceRestart = false,
  ): { upper: THREE.AnimationAction | null; lower: THREE.AnimationAction | null } {
    return this.animator.playFullBodyAction(name, fadeDuration, loop, clampWhenFinished, timeScale, forceRestart);
  }

  public playUpperBodyAction(
    name: string,
    fadeDuration = 0.18,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopOnce,
    clampWhenFinished = true,
    timeScale = 1.0,
  ): THREE.AnimationAction | null {
    return this.animator.playUpperBodyAction(name, fadeDuration, loop, clampWhenFinished, timeScale);
  }

  public playLowerBodyAction(
    name: string,
    fadeDuration = 0.15,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopRepeat,
    clampWhenFinished = false,
    timeScale = 1.0,
  ): THREE.AnimationAction | null {
    return this.animator.playLowerBodyAction(name, fadeDuration, loop, clampWhenFinished, timeScale);
  }

  public clearUpperBodyOverride(fadeDuration = 0.18): void {
    this.animator.clearUpperBodyOverride(fadeDuration);
  }

  public playAction(
    name: string,
    fadeDuration = 0.15,
    loop: THREE.AnimationActionLoopStyles = THREE.LoopRepeat,
    clampWhenFinished = false,
    timeScale = 1.0,
  ): THREE.AnimationAction | null {
    return this.animator.playAction(name, fadeDuration, loop, clampWhenFinished, timeScale);
  }

  /**
   * Triggers healing flask drink while grounded.
   */
  public startDrink(): void {
    this.actionRunner.startDrink(this);
  }

  /**
   * Interrupts drinking action cleanly.
   * Since heal charge is only decremented when the heal tick actually occurs (~55%),
   * interrupting before the heal naturally leaves heal charges untouched.
   */
  public interruptDrink(): void {
    this.actionRunner.interruptDrink(this);
  }

  /**
   * Restores player HP and triggers visual/audio feedback.
   */
  public heal(amount = PLAYER_CONFIG.flask.healAmount): void {
    if (this.combatState.lifecycleState === PlayerLifecycleState.Dead || this.hp <= 0) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this.vfxSystem) {
      let flaskWorldPos: THREE.Vector3 | undefined;
      if (this.flaskMesh) {
        this.flaskMesh.updateMatrixWorld(true);
        flaskWorldPos = this.flaskMesh.getWorldPosition(_flaskWorldPosScratch);
      }
      this.vfxSystem.spawnEstusHeal(this.group.position, flaskWorldPos);
    }
    if (this.audioSystem) {
      this.audioSystem.estusDrink();
    }
  }

  /**
   * Triggers a vertical jump with physics and ground detection.
   */
  public startJump(): void {
    this.actionRunner.startJump(this);
  }

  /**
   * Triggers an upper-body attack while airborne without interrupting lower-body jumping locomotion.
   */
  public startMidAirAttack(attack: AttackDefinition): void {
    this.actionRunner.startMidAirAttack(this, attack);
  }

  /**
   * [Purpose]: Computes and applies procedural late-update spine flexion and pitch tilt to keep player orientation aimed toward target lock.
   * @condition Called in late-update phase after mixer.update() to prevent animation clips from overwriting procedural bone rotation.
   * @param delta,lockedTargetPos Simulation delta time in seconds, and target position vector in world coordinates (or null if unlocked).
   * @returns Updates spine bone local rotations and sets currentTiltAngle state.
   */
  private updateSpinePitchTilt(delta: number, lockedTargetPos: THREE.Vector3 | null): void {
    const isAirborne = !this.isGrounded || this.group.position.y > PLAYER_CONFIG.physics.airborneThresholdY;
    this.currentTiltAngle = updateSpinePitchTilt(
      delta,
      lockedTargetPos,
      isAirborne,
      this.group.position,
      this.currentTiltAngle,
      this.spineBones,
      this.modelScene,
      this.handBone,
      this.isAirborneAttack && this.isUpperBodyOverride,
    );
  }

  /**
   * [Purpose]: Coordinates the primary per-frame update loop for player animations, locomotion, kinematic physics, combat states, and hitboxes.
   * @condition Invoked every frame from the fixed 60Hz main simulation loop.
   * @param delta,elapsed,inputs,cameraYaw,lockedTargetPos,arenaRadius Frame delta time, elapsed time, user input state, camera yaw, lock-on target, and arena boundary.
   * @returns Drives player state transitions, transforms, stamina, and combat actions for the current tick.
   */
  public update(
    delta: number,
    elapsed: number,
    inputs: CombatInputs,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null,
    arenaRadius: number,
  ): void {
    if (!this.isLoaded) return;
    // 1. Sync upper/lower time & timeScale BEFORE mixer.update so both layers evaluate cleanly
    this.animator.syncNormalizedTime();
    if (this.mixer) {
      this.mixer.update(delta);
    }

    // 2. Airborne Physics & Ground Detection
    this.actionRunner.updateAirbornePhysics(this, delta, inputs);

    // 3. Drinking While Walking Progress & Heal Timing
    this.actionRunner.updateDrinking(this, delta);

    if (this.combatState.lifecycleState === PlayerLifecycleState.Dead) {
      if (this.isPlayerTrailActive) {
        this.isPlayerTrailActive = false;
        this.vfxSystem?.endBladeTrail('player');
      }
      if (this.currentActionName !== 'death') {
        this.playFullBodyAction('death', 0.1, THREE.LoopOnce, true, 1.0);
      }
      return;
    }

    // 4. Stamina Regeneration
    if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay -= delta;
    } else if (
      this.stamina < this.maxStamina &&
      this.combatState.lifecycleState !== PlayerLifecycleState.Dodge &&
      this.combatState.lifecycleState !== PlayerLifecycleState.Attack &&
      this.combatState.lifecycleState !== PlayerLifecycleState.Jumping
    ) {
      const regenRate =
        inputs.sprint && inputs.move.lengthSq() > 0 ? 0 : PLAYER_CONFIG.stats.staminaRegenPerSec;
      this.stamina = Math.min(this.maxStamina, this.stamina + regenRate * delta);
    }

    // 5. Handle Current State via Pre-Allocated ActionRunner
    this.actionRunner.updateState(this, delta, elapsed, inputs, cameraYaw, lockedTargetPos);

    // 6. Keep Inside Arena
    clampCircleXZ(
      this.group.position,
      arenaRadius - this.radius - PLAYER_CONFIG.stats.arenaMargin,
    );

    // 7. Late-update Procedural Pitch Tilt, Cloak Hybrid Bias, World Matrix, Kinematic Hitboxes & Blade Trail
    // Executed AFTER mixer.update and movement/facing updates so world transforms match pose & position
    this.updateSpinePitchTilt(delta, lockedTargetPos);
    this.modelScene?.updateMatrixWorld(true);
    if (this.contactShadow) {
      this.contactShadow.position.y = PLAYER_CONFIG.shadow.baseOffsetY - this.group.position.y;
    }
    this.cloakController.apply(delta, this.group.position, this.group.rotation.y);

    if (this.kinematicController) {
      this.kinematicController.update(delta, this.group.rotation.y);
    }
    this.hitboxDebugger.update(this.isHitboxActive());

    // Dynamic bone-tracked weapon trail following the player's physical sword blade
    const trailShouldBeActive =
      !!this.kinematicController?.isTrailActive &&
      (this.combatState.lifecycleState === PlayerLifecycleState.Attack || this.isAirborneAttack) &&
      this.currentAttack !== null &&
      this.combatState.lifecycleState !== PlayerLifecycleState.Stagger;
    if (trailShouldBeActive) {
      if (!this.isPlayerTrailActive) {
        this.isPlayerTrailActive = true;
        this.hasSpawnedSlashArc = true;
        const isHeavy = !!this.currentAttack?.isHeavy;
        const trailColor = isHeavy
          ? PLAYER_CONFIG.combat.heavyTrailColorHex
          : PLAYER_CONFIG.combat.lightTrailColorHex;
        const trailScale = isHeavy
          ? PLAYER_CONFIG.combat.heavyTrailScale
          : PLAYER_CONFIG.combat.lightTrailScale;
        this.vfxSystem?.beginBladeTrail('player', trailColor, trailScale);
      }
      const seg = this.getWeaponBladeSegment(this.trailBaseScratch, this.trailTipScratch);
      this.vfxSystem?.pushBladeTrailSample('player', seg.base, seg.tip);
    } else if (this.isPlayerTrailActive) {
      this.isPlayerTrailActive = false;
      this.vfxSystem?.endBladeTrail('player');
    }
  }

  public startDodge(inputs?: CombatInputs, cameraYaw = 0, explicitDirection?: THREE.Vector3): void {
    this.actionRunner.startDodge(this, inputs, cameraYaw, explicitDirection);
  }

  public setDodgeIFrameVisual(active: boolean): void {
    this.actionRunner.setDodgeIFrameVisual(this, active);
  }

  public startAttack(attack: AttackDefinition, comboStep: number): void {
    this.actionRunner.startAttack(this, attack, comboStep);
  }

  public updateAttack(delta: number, inputs: CombatInputs, lockedTargetPos: THREE.Vector3 | null = null): void {
    this.actionRunner.updateAttack(this, delta, inputs, lockedTargetPos);
  }

  public takeDamage(damage: number, isHeavy: boolean): boolean {
    return this.actionRunner.takeDamage(this, damage, isHeavy);
  }

  public updateStagger(delta: number): void {
    this.actionRunner.updateStagger(this, delta);
  }

  public applyKnockback(
    dir: THREE.Vector3,
    speed: number,
    staggerDuration: number = PLAYER_CONFIG.physics.knockbackDefaultDuration,
  ): void {
    this.actionRunner.applyKnockback(this, dir, speed, staggerDuration);
  }

  public reset(spawnPos = _defaultPlayerSpawn): void {
    this.combatState.reset();
    this.isPlayerTrailActive = false;
    this.vfxSystem?.endBladeTrail('player');
    this.actionRunner.dodgeAction.setIFrameVisual(this.modelScene, false);

    this.currentTiltAngle = 0;
    if (this.flaskMesh) this.flaskMesh.visible = false;

    // 1. Reset kinematic controller
    this.kinematicController?.reset();

    // 2. Stop all actions and restore enabled + baseline weight 1.0
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    for (const action of this.upperActions.values()) {
      action.stop();
      action.reset();
      action.enabled = true;
      action.setEffectiveWeight(1.0);
      action.setEffectiveTimeScale(1.0);
      action.clampWhenFinished = false;
      action.paused = false;
    }
    for (const action of this.lowerActions.values()) {
      action.stop();
      action.reset();
      action.enabled = true;
      action.setEffectiveWeight(1.0);
      action.setEffectiveTimeScale(1.0);
      action.clampWhenFinished = false;
      action.paused = false;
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

    this.upperBodyAction = null;
    this.lowerBodyAction = null;
    this.currentUpperActionName = '';
    this.currentLowerActionName = '';
    this.currentAction = null;
    this.currentActionName = '';
    this.isUpperBodyOverride = false;

    // 3. Play Idle immediately with 0 fade so reset() never freezes in T-pose on first frame
    this.playFullBodyAction('idle', 0.0);
    this.mixer?.update(0.016);

    // 4. Coordinates, rotation & physics reset
    this.group.position.copy(spawnPos);
    this.group.position.y = 0;
    this.group.rotation.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.group.updateMatrixWorld(true);
  }

  public dispose(): void {
    this.setDodgeIFrameVisual(false);
    this.hitboxDebugger.dispose();
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    if (this.swordObject && this.swordObject.parent) {
      this.swordObject.parent.remove(this.swordObject);
    }
    if (this.flaskMesh && this.flaskMesh.parent) {
      this.flaskMesh.parent.remove(this.flaskMesh);
    }
    if (this.flaskMesh) {
      disposeObject3D(this.flaskMesh);
    }
    if (this.swordObject) {
      disposeObject3D(this.swordObject);
    }
    disposeObject3D(this.group);
  }
}
