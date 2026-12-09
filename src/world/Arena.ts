import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SettingsManager } from '../systems/SettingsManager';
import { getAssetUrl } from '../utils/assetPath';

export interface ArenaConfig {
  radius: number;
}

/**
 * Open flat plain arena designed for clean VFX visibility and unobstructed combat.
 * Replaces high raised dais and pillars with an expansive grounded terrain.
 */
const DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPointSize;
  void main() {
    vec3 pos = position;
    pos.y = 0.2 + mod(pos.y - 0.2 + uTime * 0.35, 4.3);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = uPointSize * (300.0 / max(1.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d2 = dot(c, c);
    if (d2 > 0.25) discard;
    float alpha = (1.0 - d2 * 4.0) * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export class Arena {
  public readonly group = new THREE.Group();
  public readonly radius: number;
  public floorMesh!: THREE.Mesh;
  public wallMesh!: THREE.Mesh;
  private readonly particleSystem: THREE.Points;
  private dustMaterial!: THREE.ShaderMaterial;
  private floorTexture?: THREE.Texture;
  private floorNormal?: THREE.Texture;
  private floorRoughness?: THREE.Texture;
  private lightMapTex?: THREE.Texture;
  private pillarTexture?: THREE.CanvasTexture;
  private pillarRoughness?: THREE.CanvasTexture;

  constructor(config: ArenaConfig = { radius: 21.0 }) {
    this.radius = config.radius;
    this.buildFlatPlain();
    this.loadGothicEnvironment();
    this.particleSystem = this.buildAmbientDust();
    this.group.add(this.particleSystem);
  }

  private buildFlatPlain(): void {
    // 1. Poly Haven CC0 1K Flagstone Courtyard PBR Textures (with Node fallback)
    if (typeof window !== 'undefined') {
      const texLoader = new THREE.TextureLoader();
      this.floorTexture = texLoader.load(getAssetUrl('assets/environment/textures/floor_albedo.jpg'));
      this.floorTexture.colorSpace = THREE.SRGBColorSpace;
      this.floorNormal = texLoader.load(getAssetUrl('assets/environment/textures/floor_normal.jpg'));
      this.floorNormal.colorSpace = THREE.NoColorSpace;
      this.floorRoughness = texLoader.load(getAssetUrl('assets/environment/textures/floor_roughness.jpg'));
      this.floorRoughness.colorSpace = THREE.NoColorSpace;
      this.lightMapTex = texLoader.load(getAssetUrl('assets/environment/textures/arena_lightmap.jpg'));
      this.lightMapTex.colorSpace = THREE.SRGBColorSpace;
      this.lightMapTex.flipY = false;
      this.lightMapTex.channel = 1;
    } else {
      this.floorTexture = this.createPlainTexture();
      this.floorNormal = this.createPlainNormal();
      this.floorRoughness = this.createPlainRoughness();
    }

    this.floorTexture.wrapS = THREE.RepeatWrapping;
    this.floorTexture.wrapT = THREE.RepeatWrapping;
    this.floorTexture.repeat.set(9, 9);

    this.floorNormal.wrapS = THREE.RepeatWrapping;
    this.floorNormal.wrapT = THREE.RepeatWrapping;
    this.floorNormal.repeat.set(9, 9);

    this.floorRoughness.wrapS = THREE.RepeatWrapping;
    this.floorRoughness.wrapT = THREE.RepeatWrapping;
    this.floorRoughness.repeat.set(9, 9);

    // Circular high-altitude floating stone platform at y = 0 (exposes cliff drop-off beyond r = 21.55m)
    // Radial segments allow subtle world-space ash/soot vertex-color weathering to break up tiling
    const floorRadius = this.radius + 0.55;
    const floorGeo = new THREE.RingGeometry(0.001, floorRadius, 64, 14);
    floorGeo.rotateX(-Math.PI / 2);

    const posAttr = floorGeo.attributes.position as THREE.BufferAttribute;
    const uvAttr = floorGeo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const invDiam = 1.0 / (floorRadius * 2.0);
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      // Planar XZ UVs for distortion-free 9x9 flagstone tiling
      uvAttr.setXY(i, x * invDiam + 0.5, z * invDiam + 0.5);

      const r = Math.sqrt(x * x + z * z);
      const ang = Math.atan2(z, x);
      const wallSoot = THREE.MathUtils.smoothstep(r, 15.5, floorRadius);
      const noise =
        0.06 * Math.sin(ang * 3.0 + r * 0.35) * Math.cos(ang * 5.0 - r * 0.22) +
        0.04 * Math.cos(ang * 7.0 + r * 0.18);
      const shade = THREE.MathUtils.clamp(0.95 - wallSoot * 0.28 + noise, 0.58, 1.02);
      colors[i * 3] = shade * 0.96;
      colors[i * 3 + 1] = shade * 0.98;
      colors[i * 3 + 2] = shade * 1.02;
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x8e97a8,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.08,
      vertexColors: true,
      map: this.floorTexture,
      normalMap: this.floorNormal,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: this.floorRoughness,
    });

    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.floorMesh = floor;
    this.group.add(floor);

    // Invisible perimeter cylinder wall for raycast obstacle/boundary collision detection
    const wallGeo = new THREE.CylinderGeometry(this.radius, this.radius, 12, 64, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });
    this.wallMesh = new THREE.Mesh(wallGeo, wallMat);
    this.wallMesh.name = 'arena_wall';
    this.wallMesh.position.y = 6;
    this.group.add(this.wallMesh);
  }

  private applyFloorWeatheringColors(geo: THREE.BufferGeometry, floorRadius: number): void {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      const ang = Math.atan2(z, x);
      const wallSoot = THREE.MathUtils.smoothstep(r, 15.5, floorRadius);
      const noise =
        0.06 * Math.sin(ang * 3.0 + r * 0.35) * Math.cos(ang * 5.0 - r * 0.22) +
        0.04 * Math.cos(ang * 7.0 + r * 0.18);
      const shade = THREE.MathUtils.clamp(0.95 - wallSoot * 0.28 + noise, 0.58, 1.02);
      colors[i * 3] = shade * 0.96;
      colors[i * 3 + 1] = shade * 0.98;
      colors[i * 3 + 2] = shade * 1.02;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  private loadGothicEnvironment(): void {
    if (typeof window === 'undefined') return;
    const loader = new GLTFLoader();

    loader.load(
      getAssetUrl('assets/environment/arena_floor.glb'),
      (gltf) => {
        let floorGeo: THREE.BufferGeometry | null = null;
        gltf.scene.traverse((obj) => {
          if (!floorGeo && obj instanceof THREE.Mesh && obj.geometry) {
            floorGeo = obj.geometry;
          }
        });
        if (!floorGeo) return;
        const geo = floorGeo as THREE.BufferGeometry;
        this.applyFloorWeatheringColors(geo, this.radius + 0.55);
        const oldGeo = this.floorMesh.geometry;
        this.floorMesh.geometry = geo;
        oldGeo.dispose();

        const floorMat = this.floorMesh.material;
        if (floorMat instanceof THREE.MeshStandardMaterial && this.lightMapTex && geo.attributes.uv1) {
          floorMat.lightMap = this.lightMapTex;
          floorMat.lightMapIntensity = 0.95;
          floorMat.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <lights_fragment_maps>',
              `#include <lights_fragment_maps>
               #ifdef USE_LIGHTMAP
                 float lmLuma = dot(lightMapTexel.rgb, vec3(0.299, 0.587, 0.114));
                 float bakedSunVis = smoothstep(0.16, 0.42, lmLuma);
                 reflectedLight.directDiffuse *= mix(0.06, 1.0, bakedSunVis);
                 reflectedLight.directSpecular *= mix(0.06, 1.0, bakedSunVis);
                 irradiance *= mix(0.48, 1.0, bakedSunVis);
               #endif`
            );
          };
          floorMat.customProgramCacheKey = () => 'arena-floor-lightmap-shadow-v3';
          floorMat.needsUpdate = true;
        }
      },
      undefined,
      (err) => {
        console.warn('[Arena] Failed to load arena_floor.glb:', err);
      },
    );

    loader.load(
      getAssetUrl('assets/environment/arena_perimeter.glb'),
      (gltf) => {
        const root = gltf.scene;
        root.name = 'gothic_arena_perimeter';
        const basaltFallback = new THREE.MeshStandardMaterial({
          name: 'Perimeter_Basalt_Fallback',
          color: new THREE.Color(0x1a202c),
          roughness: 0.94,
          metalness: 0.0,
          envMapIntensity: 0.05,
        });
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const n = obj.name.toLowerCase();
            const mat = obj.material as THREE.MeshStandardMaterial;
            const mName = mat?.name?.toLowerCase() || '';
            const isEmber = n.includes('ember') || mName.includes('ember');
            const isIron = n.includes('iron') || n.includes('portcullis') || mName.includes('iron');
            const isCliff = n.includes('cliff') || n.includes('crag');
            // Static perimeter shadows are baked into arena_lightmap.jpg (uv1), freeing moonLight strictly for player & boss
            obj.castShadow = false;
            obj.receiveShadow = !isEmber;
            if (isEmber) {
              obj.material = new THREE.MeshBasicMaterial({
                name: 'Brazier_Ember_Live',
                color: new THREE.Color(0.96, 0.42, 0.12),
                toneMapped: true,
              });
            } else if (!mat || (!mat.map && !isIron)) {
              obj.material = basaltFallback;
            } else if (mat instanceof THREE.MeshStandardMaterial) {
              mat.envMapIntensity = 0.22;
              mat.roughness = isIron ? 0.55 : 0.88;
              if (!isIron && !isCliff && !n.includes('rubble')) {
                mat.color.setHex(0xb8c3d8);
              } else if (isCliff || n.includes('rubble')) {
                mat.color.setHex(0x8e9ab0);
              }
              if (this.lightMapTex && obj.geometry.attributes.uv1) {
                mat.lightMap = this.lightMapTex;
                mat.lightMapIntensity = 1.05;
                mat.needsUpdate = true;
              }
            }
          }
        });
        // Add 2 warm unshadowed ember pool lights for the north gatehouse braziers (62 deg, 118 deg)
        for (const side of [-1, 1]) {
          const brazierLight = new THREE.PointLight(0xff7824, 6.2, 15.0, 1.8);
          brazierLight.position.set(side * 9.44, 1.65, -17.75);
          brazierLight.castShadow = false;
          root.add(brazierLight);
        }
        this.group.add(root);
      },
      undefined,
      (err) => {
        console.warn('[Arena] Failed to load arena_perimeter.glb:', err);
      },
    );

    loader.load(
      getAssetUrl('assets/environment/arena_floor_trim.glb'),
      (gltf) => {
        const root = gltf.scene;
        root.name = 'gothic_arena_floor_trim';
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const isRubble = obj.name.toLowerCase().includes('rubble');
            obj.castShadow = false;
            obj.receiveShadow = true;
            if (obj.material instanceof THREE.MeshStandardMaterial) {
              obj.material.envMapIntensity = 0.08;
              obj.material.metalness = 0.02;
              obj.material.roughness = 0.92;
              if (!isRubble && obj.material.roughnessMap) {
                obj.material.roughnessMap = null;
              }
              if (this.lightMapTex && obj.geometry.attributes.uv1) {
                obj.material.lightMap = this.lightMapTex;
                obj.material.lightMapIntensity = 0.85;
                obj.material.onBeforeCompile = (shader) => {
                  shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <lights_fragment_maps>',
                    `#include <lights_fragment_maps>
                     #ifdef USE_LIGHTMAP
                       float lmLuma = dot(lightMapTexel.rgb, vec3(0.299, 0.587, 0.114));
                       float bakedSunVis = smoothstep(0.16, 0.42, lmLuma);
                       reflectedLight.directDiffuse *= mix(0.06, 1.0, bakedSunVis);
                       reflectedLight.directSpecular *= mix(0.06, 1.0, bakedSunVis);
                       irradiance *= mix(0.48, 1.0, bakedSunVis);
                     #endif`
                  );
                };
                obj.material.customProgramCacheKey = () => 'arena-trim-lightmap-shadow-v3';
              }
              obj.material.needsUpdate = true;
            }
          }
        });
        this.group.add(root);
      },
      undefined,
      (err) => {
        console.warn('[Arena] Failed to load arena_floor_trim.glb:', err);
      },
    );

    loader.load(
      getAssetUrl('assets/environment/midground_ruins.glb'),
      (gltf) => {
        const root = gltf.scene;
        root.name = 'gothic_midground_ruins';
        const basaltFallback = new THREE.MeshStandardMaterial({
          name: 'Midground_Dark_Basalt',
          color: new THREE.Color(0x0b0f17),
          roughness: 0.96,
          metalness: 0.0,
          envMapIntensity: 0.04,
        });
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
            const mat = obj.material as THREE.MeshStandardMaterial;
            const n = obj.name.toLowerCase();
            if (!mat || !mat.map) {
              obj.material = basaltFallback;
            } else if (
              n.includes('terrace') ||
              n.includes('ridge') ||
              n.includes('boulder') ||
              n.includes('crag') ||
              n.includes('shard')
            ) {
              mat.color.setHex(0x68748a);
              mat.envMapIntensity = 0.06;
              mat.roughness = 0.94;
            } else {
              mat.color.setHex(0x6b7588);
              mat.envMapIntensity = 0.06;
              mat.roughness = 0.92;
            }
          }
        });
        this.group.add(root);
      },
      undefined,
      (err) => {
        console.warn('[Arena] Failed to load midground_ruins.glb:', err);
      },
    );

    loader.load(
      getAssetUrl('assets/environment/distant_citadel.glb'),
      (gltf) => {
        const root = gltf.scene;
        root.name = 'gothic_distant_citadel';
        root.scale.setScalar(0.68);
        root.position.set(0, -0.8, -30);
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
            const mat = obj.material as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
            if (
              obj.name.toLowerCase().includes('glass') ||
              obj.name.toLowerCase().includes('window') ||
              (mat && mat.name && mat.name.includes('Window_Ember')) ||
              (mat && mat.emissive && mat.emissive.r > 0.1)
            ) {
              obj.material = new THREE.MeshBasicMaterial({
                name: 'Citadel_Window_Ember_Live',
                color: new THREE.Color(0.95, 0.48, 0.14),
                side: THREE.DoubleSide,
                fog: true,
                toneMapped: true,
              });
            }
          }
        });
        this.group.add(root);
      },
      undefined,
      (err) => {
        console.warn('[Arena] Failed to load distant_citadel.glb:', err);
      },
    );
  }

  public getCollisionObstacles(): THREE.Object3D[] {
    return this.wallMesh ? [this.wallMesh] : [];
  }

  private buildAmbientDust(): THREE.Points {
    const count = 120;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const r = Math.random() * (this.radius - 1);
      const theta = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = 0.2 + Math.random() * 4.0;
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    this.dustMaterial = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPointSize: { value: 0.06 },
        uColor: { value: new THREE.Color(0xd4a373) },
        uOpacity: { value: 0.35 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    return new THREE.Points(geo, this.dustMaterial);
  }

  public update(_delta: number, elapsed: number): void {
    const arenaDustEnabled = SettingsManager.getInstance().data.vfx.arenaDust;
    this.particleSystem.visible = arenaDustEnabled;

    if (arenaDustEnabled) {
      // Animate ambient dust on GPU via uniform — zero CPU loop and zero buffer uploads
      this.dustMaterial.uniforms.uTime.value = elapsed;
    }
  }

  /**
   * [Purpose]: Restricts a 3D position vector within the circular arena boundary factoring entity collision radius.
   * @condition Called per-frame by player and boss kinematic movement updates to enforce world boundaries.
   * @param position Entity 3D position vector in-place clamped on XZ plane; entityRadius is collision margin.
   * @returns True if position breached arena perimeter and was clamped, false if within bounds.
   */
  public clampToArena(position: THREE.Vector3, entityRadius = 0.6): boolean {
    const maxR = this.radius - entityRadius - 0.5;
    const distSq = position.x * position.x + position.z * position.z;
    if (distSq > maxR * maxR) {
      const dist = Math.sqrt(distSq);
      position.x = (position.x / dist) * maxR;
      position.z = (position.z / dist) * maxR;
      return true;
    }
    return false;
  }

  private createPlainTexture(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([43, 39, 33, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    // Dark volcanic ash & weathered stone base (~38% darker)
    ctx.fillStyle = '#24201a';
    ctx.fillRect(0, 0, 512, 512);

    // Natural dark ash & rock speckling
    for (let i = 0; i < 3000; i++) {
      const px = Math.random() * 512;
      const py = Math.random() * 512;
      const shade = Math.floor(Math.random() * 18 - 9);
      const r = Math.min(255, Math.max(0, 40 + shade));
      const g = Math.min(255, Math.max(0, 36 + shade));
      const b = Math.min(255, Math.max(0, 30 + shade));
      const radius = 1 + Math.random() * 2.5;

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Coarse dark gravel grains
    for (let i = 0; i < 1500; i++) {
      const px = Math.random() * 512;
      const py = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(56, 50, 42, 0.4)' : 'rgba(16, 13, 10, 0.5)';
      ctx.fillRect(px, py, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPlainRoughness(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([229, 229, 229, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Uniform matte volcanic ash base roughness (~0.90)
    ctx.fillStyle = 'rgb(229,229,229)';
    ctx.fillRect(0, 0, 256, 256);

    // Fine high-frequency micro-grain clamped to matte stone/ash range (0.85-0.95 -> 217-242)
    for (let i = 0; i < 2400; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const v = Math.floor(217 + Math.random() * 26);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(px, py, 1, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  private createPlainNormal(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([128, 128, 255, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#8080ff';
    ctx.fillRect(0, 0, 256, 256);

    // Fine procedural stone/ash micro-relief (no circular blotches)
    for (let i = 0; i < 1600; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const nx = Math.floor(128 + (Math.random() - 0.5) * 44);
      const ny = Math.floor(128 + (Math.random() - 0.5) * 44);
      ctx.fillStyle = `rgb(${nx},${ny},255)`;
      ctx.fillRect(px, py, 2, 2);
    }
    for (let i = 0; i < 1200; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const nx = Math.floor(128 + (Math.random() - 0.5) * 28);
      const ny = Math.floor(128 + (Math.random() - 0.5) * 28);
      ctx.fillStyle = `rgb(${nx},${ny},255)`;
      ctx.fillRect(px, py, 1, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  public dispose(): void {
    if (this.floorTexture) this.floorTexture.dispose();
    if (this.floorNormal) this.floorNormal.dispose();
    if (this.floorRoughness) this.floorRoughness.dispose();
    if (this.lightMapTex) this.lightMapTex.dispose();
    if (this.pillarTexture) this.pillarTexture.dispose();
    if (this.pillarRoughness) this.pillarRoughness.dispose();
    this.particleSystem.geometry.dispose();
    this.dustMaterial.dispose();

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
