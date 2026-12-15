import * as THREE from 'three';
import { forwardFromYawXZ } from '../math/SpatialMath';
import { BatchedRenderer, type IParticleSystem } from 'three.quarks';
import {
  SlashArcInstance,
  DynamicWeaponTrail,
  createSlashArcGeometry,
} from '../vfx/SlashArcRibbon';
import { BloodBurstVFX } from '../vfx/BloodBurstVFX';
import { GroundSlamVFX } from '../vfx/GroundSlamVFX';
import { SparkBurstVFX } from '../vfx/SparkBurstVFX';
import { EstusHealVFX } from '../vfx/EstusHealVFX';
import { RoarShockwaveVFX } from '../vfx/RoarShockwaveVFX';
import { FootDustVFX } from '../vfx/FootDustVFX';
import { VFXTextureFactory } from '../vfx/VFXTextureFactory';
import { SettingsManager } from './SettingsManager';
import type { ActiveVFXCounts } from './PerformanceProfiler';
import { BOSS_BLADE_TRAIL_CONFIG } from '../config/bossAttackConfig';
import { resolveSlashArcStyle } from '../config/vfx/vfxStyles.config';

const _trailWorldPos = new THREE.Vector3();
const _trailWorldQuat = new THREE.Quaternion();
const _trailWorldRot = new THREE.Euler();
const _slashFwdScratch = new THREE.Vector3();
const _slashOriginScratch = new THREE.Vector3();
const _slashRotScratch = new THREE.Euler();
const _prewarmOffscreen = new THREE.Vector3(0, -9999, 0);
const _prewarmDir = new THREE.Vector3(0, 1, 0);

export class VFXSystem {
  public readonly scene: THREE.Scene;
  public readonly batchRenderer: BatchedRenderer;

  // Sub-systems
  public readonly bloodVFX: BloodBurstVFX;
  public readonly groundSlamVFX: GroundSlamVFX;
  public readonly sparkVFX: SparkBurstVFX;
  public readonly estusHealVFX: EstusHealVFX;
  public readonly roarShockwaveVFX: RoarShockwaveVFX;
  public readonly footDustVFX: FootDustVFX;

  // Slash Arc Ribbon Pool (static legacy arcs for remote/test hooks)
  private slashArcPool: SlashArcInstance[] = [];
  private slashArcIndex = 0;
  private readonly slashArcPoolSize = 6;
  private slashGeometry: THREE.BufferGeometry;

  // Dynamic Bone-Tracked Blade Trail Pool
  private bladeTrailPool: DynamicWeaponTrail[] = [];
  private bladeTrailIndex = 0;
  private readonly bladeTrailPoolSize = BOSS_BLADE_TRAIL_CONFIG.poolSize;
  private readonly activeOwnerTrails = new Map<string, DynamicWeaponTrail>();

  // Pre-allocated diagnostics scratch & bound Map.forEach accumulator (zero hot-loop alloc)
  private readonly activeCountsScratch: ActiveVFXCounts = {
    slashArcs: 0,
    sparks: 0,
    decals: 0,
    shockwaves: 0,
    particles: 0,
  };
  private readonly accumulateParticleCount = (_batchIdx: number, system: IParticleSystem) => {
    this.activeCountsScratch.particles += (system as unknown as { particleNum?: number }).particleNum ?? 0;
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    VFXTextureFactory.getInstance();

    this.batchRenderer = new BatchedRenderer();
    this.batchRenderer.frustumCulled = false;
    this.scene.add(this.batchRenderer);

    this.bloodVFX = new BloodBurstVFX(this.batchRenderer, this.scene);
    this.groundSlamVFX = new GroundSlamVFX(this.scene, this.batchRenderer);
    this.sparkVFX = new SparkBurstVFX(this.batchRenderer, this.scene);
    this.estusHealVFX = new EstusHealVFX(this.batchRenderer, this.scene);
    this.roarShockwaveVFX = new RoarShockwaveVFX(this.scene, this.batchRenderer);
    this.footDustVFX = new FootDustVFX(this.batchRenderer, this.scene);

    this.slashGeometry = createSlashArcGeometry(0.7, 2.6, Math.PI * 0.8, 44, 4);
    for (let i = 0; i < this.slashArcPoolSize; i++) {
      const arc = new SlashArcInstance(this.slashGeometry);
      this.scene.add(arc.mesh);
      this.slashArcPool.push(arc);
    }
    for (let i = 0; i < this.bladeTrailPoolSize; i++) {
      const trail = new DynamicWeaponTrail();
      this.scene.add(trail.mesh);
      this.bladeTrailPool.push(trail);
    }
  }

  public setGroundTarget(mesh: THREE.Mesh): void {
    this.groundSlamVFX.setGroundTarget(mesh);
  }

  /**
   * Deterministically purges and recycles all active visual effects, ribbons, sparks, and decals.
   */
  public reset(): void {
    for (const arc of this.slashArcPool) {
      arc.active = false;
      arc.mesh.visible = false;
      arc.timer = 0;
    }
    this.slashArcIndex = 0;

    for (const trail of this.bladeTrailPool) {
      trail.reset();
    }
    this.bladeTrailIndex = 0;
    this.activeOwnerTrails.clear();

    this.bloodVFX.reset();
    this.sparkVFX.reset();
    this.estusHealVFX.reset();
    this.groundSlamVFX.reset();
    this.roarShockwaveVFX.reset();
    this.footDustVFX.reset();
    this.batchRenderer.update(0);
  }

  /**
   * Returns live active count of all VFX subsystems for diagnostics profiler (zero-alloc).
   */
  public getActiveCounts(): ActiveVFXCounts {
    let activeSlashArcs = 0;
    for (let i = 0; i < this.slashArcPool.length; i++) {
      if (this.slashArcPool[i].active) activeSlashArcs++;
    }
    for (let i = 0; i < this.bladeTrailPool.length; i++) {
      if (this.bladeTrailPool[i].active) activeSlashArcs++;
    }

    const out = this.activeCountsScratch;
    out.slashArcs = activeSlashArcs;
    out.sparks = this.sparkVFX.getActiveCount();
    out.decals = this.groundSlamVFX.getActiveDecalCount();
    out.shockwaves = this.groundSlamVFX.getActiveShockwaveCount();
    out.particles = 0;
    if (this.batchRenderer && this.batchRenderer.systemToBatchIndex) {
      this.batchRenderer.systemToBatchIndex.forEach(this.accumulateParticleCount);
    }
    return out;
  }

  /**
   * [Purpose]: Compiles all VFX shader programs and warms particle buffers to prevent runtime jank on first hit.
   * @condition Called once during scene initialization or loading screen before gameplay commences.
   * @param renderer Active WebGLRenderer instance; camera Main active scene camera.
   * @returns Void; triggers renderer.compile and off-screen dummy particle emissions.
   */
  public prewarm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (typeof window === 'undefined' || !renderer) return;
    try {
      // 1. Slash Arcs & Dynamic Blade Trails
      for (const arc of this.slashArcPool) {
        arc.mesh.visible = true;
      }
      if (this.bladeTrailPool.length > 0) {
        this.bladeTrailPool[0].mesh.visible = true;
      }

      // 2. Ground Slam Decals & Shockwaves
      this.groundSlamVFX.prewarm(renderer, camera);

      // 3. Force Three.js shader program compilation
      renderer.compile(this.scene, camera);

      // 4. Pre-warm three.quarks particle systems with an off-screen tick
      // Forces the WebGL driver to link StretchedBillboard, Billboard, Mesh, and HorizontalBillboard programs upfront!
      this.bloodVFX.emit(_prewarmOffscreen, _prewarmDir, false);
      this.spawnFootDustKickup(_prewarmOffscreen, 2);
      this.sparkVFX.emit(_prewarmOffscreen, _prewarmDir, false);
      this.estusHealVFX.emit(_prewarmOffscreen);
      this.triggerGroundSlam(_prewarmOffscreen);
      this.spawnRoarShockwave(_prewarmOffscreen);

      this.batchRenderer.update(0.016);
      renderer.render(this.scene, camera);
    } catch {
      // Best-effort pre-warming
    } finally {
      for (const arc of this.slashArcPool) {
        arc.mesh.visible = false;
      }
      for (const trail of this.bladeTrailPool) {
        trail.mesh.visible = false;
      }
      this.reset();
    }
  }

  /**
   * Spawns ground dust kick-up particles at feet bones transitioning from Airborne to Impact/Recovery
   * using three.quarks GPU instanced particles.
   */
  public spawnFootDustKickup(position: THREE.Vector3, _count = 10): void {
    this.footDustVFX.emit(position);
  }

  /**
   * Spawns peak velocity sparks at weapon/hand bone (disabled for minimal realistic combat).
   */
  public spawnPeakVelocitySparks(_origin: THREE.Vector3, _count = 25, _isHeavy = false): void {
    // Disabled: User requested all spark clash VFX removed
  }

  /**
   * Spawns an Elden Ring-style Sword Slash Arc Ribbon attached to or spawned along the slash plane.
   */
  public spawnSlashArc(
    origin: THREE.Vector3,
    rotation: THREE.Euler,
    scale = 1.0,
    colorHex: number | string | THREE.Color = 0xffe066,
    duration = 0.20,
    expansion = 0.22,
    intensity = 2.4,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.slashArcs) return;

    const arc = this.slashArcPool[this.slashArcIndex];
    this.slashArcIndex = (this.slashArcIndex + 1) % this.slashArcPoolSize;
    arc.activate(origin, rotation, scale, colorHex, duration, expansion, intensity);
  }

  /**
   * Spawns an Elden Ring-style combat slash arc along the character's swing plane.
   */
  public spawnAttackSlashArc(
    characterPos: THREE.Vector3,
    rotationY: number,
    attackName = 'light',
    isHeavy = false,
    isBoss = false,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.slashArcs) return;

    forwardFromYawXZ(rotationY, _slashFwdScratch);
    _slashOriginScratch
      .copy(characterPos)
      .addScaledVector(_slashFwdScratch, isBoss ? 1.1 : 0.6);
    _slashOriginScratch.y += isBoss ? 1.4 : 1.0;

    const style = resolveSlashArcStyle(attackName);
    const colorHex = isBoss ? 0xff4411 : (isHeavy ? 0xff1a1a : 0xffe066);
    const scale = (isBoss ? 1.9 : 1.2) * style.scaleMult;
    const duration = style.durationOverride ?? (isHeavy ? 0.24 : 0.18);
    const expansion = isHeavy ? 0.32 : 0.22;
    _slashRotScratch.set(style.rotX, rotationY, style.rotZ);

    this.spawnSlashArc(_slashOriginScratch, _slashRotScratch, scale, colorHex, duration, expansion, 2.6);
  }

  public beginBladeTrail(
    ownerKey: string,
    colorHex: number | string | THREE.Color = 0xffe066,
    intensity = 2.2,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.slashArcs) return;

    const prev = this.activeOwnerTrails.get(ownerKey);
    if (prev && prev.recording) {
      prev.end();
    }

    const trail = this.bladeTrailPool[this.bladeTrailIndex];
    this.bladeTrailIndex = (this.bladeTrailIndex + 1) % this.bladeTrailPoolSize;
    trail.begin(ownerKey, colorHex, intensity);
    this.activeOwnerTrails.set(ownerKey, trail);
  }

  public pushBladeTrailSample(
    ownerKey: string,
    baseWorld: THREE.Vector3,
    tipWorld: THREE.Vector3,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.slashArcs) return;
    const trail = this.activeOwnerTrails.get(ownerKey);
    if (trail && trail.recording) {
      trail.addSample(baseWorld, tipWorld);
    }
  }

  public endBladeTrail(ownerKey: string): void {
    const trail = this.activeOwnerTrails.get(ownerKey);
    if (trail) {
      trail.end();
      this.activeOwnerTrails.delete(ownerKey);
    }
  }

  /**
   * Spawns weapon trail arc ribbon parented to bone/hand position.
   */
  public spawnWeaponTrail(
    bone: THREE.Object3D,
    duration = 0.18,
    colorHex: number | string | THREE.Color = 0xffe066,
    scale = 1.0,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.slashArcs) return;

    bone.getWorldPosition(_trailWorldPos);
    bone.getWorldQuaternion(_trailWorldQuat);
    _trailWorldRot.setFromQuaternion(_trailWorldQuat);

    this.spawnSlashArc(_trailWorldPos, _trailWorldRot, scale, colorHex, duration, 0.24, 2.5);
  }

  /**
   * Spawns a visceral directional blood impact burst using three.quarks.
   * Spawned at the exact collision contact point, spreading outward with natural gravity.
   */
  public spawnBloodBurst(
    contactPoint: THREE.Vector3,
    hitDirection: THREE.Vector3,
    isHeavy = false,
  ): void {
    if (!SettingsManager.getInstance().data.vfx.bloodBursts) return;
    this.bloodVFX.emit(contactPoint, hitDirection, isHeavy);
  }

  /**
   * Spawns heavy colossal ground slam VFX (Decal crack + shockwave + rolling dust + rock debris).
   */
  public triggerGroundSlam(
    impactPoint: THREE.Vector3,
    customGroundMesh?: THREE.Mesh,
  ): void {
    this.groundSlamVFX.triggerGroundSlam(impactPoint, customGroundMesh);
  }

  /**
   * Spawns an expanding radial wind/shockwave burst at the given position (Godfrey-style roar).
   */
  public spawnRoarShockwave(position: THREE.Vector3, radius = 12.0): void {
    if (!SettingsManager.getInstance().data.vfx.groundDecals) return;
    this.roarShockwaveVFX.spawn(position, radius);
  }

  /**
   * Spawns high-energy hit spark burst at the impact contact point using three.quarks.
   */
  public spawnHitSparks(origin: THREE.Vector3, direction: THREE.Vector3, isHeavy = false): void {
    if (!SettingsManager.getInstance().data.vfx.hitSparks) return;
    this.sparkVFX.emit(origin, direction, isHeavy);
  }

  /**
   * Spawns Dark Souls Estus-style golden healing VFX (rising embers, wisps, flask flare, and floor rune).
   */
  public spawnEstusHeal(playerBasePos: THREE.Vector3, flaskWorldPos?: THREE.Vector3): void {
    this.estusHealVFX.emit(playerBasePos, flaskWorldPos);
  }

  public update(delta: number): void {
    // 1. Update three.quarks BatchedRenderer (GPU particles)
    this.batchRenderer.update(delta);

    // 2. Update Blood Burst VFX & Estus Heal VFX
    this.bloodVFX.update(delta);
    this.estusHealVFX.update(delta);

    // 3. Update Ground Slam VFX (shockwaves + decals)
    this.groundSlamVFX.update(delta);

    // 4. Update Slash Arc Ribbons & Dynamic Blade Trails
    for (let i = 0; i < this.slashArcPool.length; i++) {
      const arc = this.slashArcPool[i];
      if (arc.active) {
        arc.update(delta);
      }
    }
    for (let i = 0; i < this.bladeTrailPool.length; i++) {
      const trail = this.bladeTrailPool[i];
      if (trail.active) {
        trail.update(delta);
      }
    }
  }

  public dispose(): void {
    this.sparkVFX.dispose();
    this.estusHealVFX.dispose();

    for (const arc of this.slashArcPool) {
      this.scene.remove(arc.mesh);
      arc.dispose();
    }
    this.slashArcPool = [];
    this.slashGeometry.dispose();

    for (const trail of this.bladeTrailPool) {
      this.scene.remove(trail.mesh);
      trail.dispose();
    }
    this.bladeTrailPool = [];
    this.activeOwnerTrails.clear();

    this.footDustVFX.dispose();
    this.bloodVFX.dispose();
    this.groundSlamVFX.dispose();
    this.roarShockwaveVFX.dispose();

    VFXTextureFactory.getInstance().dispose();
    this.scene.remove(this.batchRenderer);
  }
}
