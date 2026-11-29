import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getAssetUrl } from '../../utils/assetPath';
import type { WeaponBladeSegment } from '../../combat/WeaponCollisionSystem';
import { VFXTextureFactory } from '../../vfx/VFXTextureFactory';

export class BossWeapon {
  public readonly greatswordGroup = new THREE.Group();
  public swordObject: THREE.Object3D | null = null;
  public bladeMesh: THREE.Mesh | null = null;
  public readonly bladeHitbox = new THREE.Object3D();
  public readonly bladeBaseLocator = new THREE.Object3D();
  public readonly bladeTipLocator = new THREE.Object3D();
  public readonly leftHandGripLocator = new THREE.Object3D();
  public bladeMaterial: THREE.MeshStandardMaterial;
  public readonly defaultBladeColor = new THREE.Color(0xffffff);
  public readonly defaultEmissive = new THREE.Color(0x000000);
  public defaultEmissiveIntensity = 0.0;

  // Phase 2 Yellow Lightning-Flame Aura
  public isPhase2FlameActive = false;
  private auraGroup: THREE.Group | null = null;
  private auraMaterial: THREE.MeshBasicMaterial | null = null;
  private sparkMaterial: THREE.MeshBasicMaterial | null = null;
  private bladePointLight: THREE.PointLight | null = null;
  private flameTexture: THREE.Texture | null = null;
  private sparkTexture: THREE.Texture | null = null;
  private auraTimer = 0;

  private readonly loader = new GLTFLoader();

  constructor() {
    this.bladeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
    });
    this.defaultBladeColor.copy(this.bladeMaterial.color);
    this.defaultEmissive.copy(this.bladeMaterial.emissive);
    this.defaultEmissiveIntensity = this.bladeMaterial.emissiveIntensity;

    // Collision hitbox and blade locators
    this.bladeHitbox.name = 'BossBladeHitbox';
    this.bladeHitbox.position.set(0, 1.05, 0);
    this.greatswordGroup.add(this.bladeHitbox);

    this.bladeBaseLocator.name = 'BossBladeBase';
    this.bladeBaseLocator.position.set(0, 0.25, 0);
    this.greatswordGroup.add(this.bladeBaseLocator);

    this.bladeTipLocator.name = 'BossBladeTip';
    this.bladeTipLocator.position.set(0, 1.72, 0);
    this.greatswordGroup.add(this.bladeTipLocator);

    this.leftHandGripLocator.name = 'BossLeftHandGrip';
    this.leftHandGripLocator.position.set(0, -0.02, 0.03);
    this.greatswordGroup.add(this.leftHandGripLocator);

    this.initPhase2Aura();
  }

  private initPhase2Aura(): void {
    this.auraGroup = new THREE.Group();
    this.auraGroup.name = 'BossPhase2FlameAura';
    this.auraGroup.visible = false;

    // Geometry centered between base (0.25) and tip (1.72): height 1.48, center 0.985
    const planeGeo = new THREE.PlaneGeometry(0.38, 1.48);
    planeGeo.translate(0, 0.985, 0);

    const factory = VFXTextureFactory.getInstance();
    this.flameTexture = factory.getFlameBurstTexture().clone();
    this.flameTexture.wrapS = THREE.RepeatWrapping;
    this.flameTexture.wrapT = THREE.RepeatWrapping;
    this.flameTexture.repeat.set(1, 2);

    this.auraMaterial = new THREE.MeshBasicMaterial({
      map: this.flameTexture,
      color: new THREE.Color(0xffcc22),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const mesh1 = new THREE.Mesh(planeGeo, this.auraMaterial);
    const mesh2 = new THREE.Mesh(planeGeo, this.auraMaterial);
    mesh2.rotation.y = Math.PI * 0.5;
    this.auraGroup.add(mesh1, mesh2);

    // Lightning spark layer
    this.sparkTexture = factory.getLightningSparkTexture().clone();
    this.sparkTexture.wrapS = THREE.RepeatWrapping;
    this.sparkTexture.wrapT = THREE.RepeatWrapping;

    this.sparkMaterial = new THREE.MeshBasicMaterial({
      map: this.sparkTexture,
      color: new THREE.Color(0xffffff),
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const sparkGeo = new THREE.PlaneGeometry(0.42, 1.5);
    sparkGeo.translate(0, 0.985, 0);
    const sparkMesh1 = new THREE.Mesh(sparkGeo, this.sparkMaterial);
    const sparkMesh2 = new THREE.Mesh(sparkGeo, this.sparkMaterial);
    sparkMesh2.rotation.y = Math.PI * 0.5;
    this.auraGroup.add(sparkMesh1, sparkMesh2);

    // Dynamic point light along the sword blade
    this.bladePointLight = new THREE.PointLight(0xffaa11, 2.6, 5.5, 1.5);
    this.bladePointLight.position.set(0, 1.05, 0);
    this.bladePointLight.castShadow = false;
    this.bladePointLight.visible = false;
    this.auraGroup.add(this.bladePointLight);

    this.greatswordGroup.add(this.auraGroup);
  }

  public enablePhase2LightningFlame(): void {
    this.isPhase2FlameActive = true;
    if (this.auraGroup) this.auraGroup.visible = true;
    if (this.bladePointLight) this.bladePointLight.visible = true;
    this.applyPhase2FlameMaterial();
  }

  public disablePhase2LightningFlame(): void {
    this.isPhase2FlameActive = false;
    if (this.auraGroup) this.auraGroup.visible = false;
    if (this.bladePointLight) this.bladePointLight.visible = false;
    this.bladeMaterial.emissive.copy(this.defaultEmissive);
    this.bladeMaterial.emissiveIntensity = this.defaultEmissiveIntensity;
  }

  private applyPhase2FlameMaterial(): void {
    if (!this.bladeMaterial) return;
    this.bladeMaterial.emissive.setHex(0xffaa00);
    this.bladeMaterial.emissiveIntensity = 2.8;
  }

  public update(delta: number): void {
    if (!this.isPhase2FlameActive) return;
    this.auraTimer += delta;

    if (this.flameTexture) {
      this.flameTexture.offset.y = (this.auraTimer * 3.2) % 1.0;
    }
    if (this.sparkTexture) {
      this.sparkTexture.offset.y = (this.auraTimer * 6.5 + Math.sin(this.auraTimer * 20.0) * 0.1) % 1.0;
    }

    const flicker = Math.sin(this.auraTimer * 26.0) * 0.15 + (Math.random() - 0.5) * 0.08;
    if (this.auraMaterial) {
      this.auraMaterial.opacity = THREE.MathUtils.clamp(0.82 + flicker, 0.5, 1.0);
    }
    if (this.sparkMaterial) {
      this.sparkMaterial.opacity = Math.random() > 0.35 ? 0.85 : 0.25;
    }
    if (this.bladePointLight) {
      this.bladePointLight.intensity = Math.max(1.8, 2.6 + flicker * 1.6);
    }
    if (this.bladeMaterial) {
      this.bladeMaterial.emissiveIntensity = Math.max(2.0, 2.8 + flicker * 0.9);
    }
  }

  public async ensureLoaded(): Promise<void> {
    if (this.swordObject) return;

    const gltf = await this.loader.loadAsync(getAssetUrl('assets/weapons/lower_orc_great_sword.glb'));
    this.swordObject = gltf.scene;
    // Align grip to weapon origin (Y=0.7 shifts local grip at ~-0.65 to around hand level)
    this.swordObject.position.set(0, 0.7, 0);

    this.swordObject.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.bladeMesh = obj;
        if (obj.material) {
          const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as THREE.MeshStandardMaterial;
          if (mat) {
            this.bladeMaterial = mat;
            this.defaultBladeColor.copy(mat.color);
            this.defaultEmissive.copy(mat.emissive || new THREE.Color(0x000000));
            this.defaultEmissiveIntensity = mat.emissiveIntensity ?? 0.0;
            if (this.isPhase2FlameActive) {
              this.applyPhase2FlameMaterial();
            }
          }
        }
      }
    });

    this.greatswordGroup.add(this.swordObject);
  }

  public getBladeHitboxWorldPosition(target: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    this.bladeHitbox.updateMatrixWorld(true);
    return this.bladeHitbox.getWorldPosition(target);
  }

  public getWeaponBladeSegment(
    groupPos: THREE.Vector3,
    groupRotationY: number,
    outBase = new THREE.Vector3(),
    outTip = new THREE.Vector3(),
  ): WeaponBladeSegment {
    if (this.bladeBaseLocator.parent && this.bladeTipLocator.parent) {
      this.bladeBaseLocator.updateMatrixWorld(true);
      this.bladeTipLocator.updateMatrixWorld(true);
      this.bladeBaseLocator.getWorldPosition(outBase);
      this.bladeTipLocator.getWorldPosition(outTip);
      return { base: outBase, tip: outTip, radius: 0.36 };
    }
    const fwd = new THREE.Vector3(
      -Math.sin(groupRotationY),
      0,
      -Math.cos(groupRotationY),
    );
    outBase.copy(groupPos).add(new THREE.Vector3(0, 1.2, 0));
    outTip.copy(outBase).addScaledVector(fwd, 2.5);
    return { base: outBase, tip: outTip, radius: 0.36 };
  }

  public resetMaterialColor(): void {
    this.bladeMaterial.color.copy(this.defaultBladeColor);
    this.disablePhase2LightningFlame();
  }

  public dispose(): void {
    this.disablePhase2LightningFlame();
    if (this.auraMaterial) this.auraMaterial.dispose();
    if (this.sparkMaterial) this.sparkMaterial.dispose();
    if (this.flameTexture) this.flameTexture.dispose();
    if (this.sparkTexture) this.sparkTexture.dispose();
    if (this.bladePointLight) this.bladePointLight.dispose();

    if (this.greatswordGroup.parent) {
      this.greatswordGroup.parent.remove(this.greatswordGroup);
    }
    if (this.swordObject) {
      this.swordObject.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      this.swordObject = null;
    }
    this.greatswordGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.bladeMaterial.dispose();
  }
}
