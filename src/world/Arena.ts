import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SettingsManager } from '../systems/SettingsManager';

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
  private floorTexture?: THREE.CanvasTexture;
  private floorNormal?: THREE.CanvasTexture;
  private floorRoughness?: THREE.CanvasTexture;
  private pillarTexture?: THREE.CanvasTexture;
  private pillarRoughness?: THREE.CanvasTexture;

  constructor(config: ArenaConfig = { radius: 21.0 }) {
    this.radius = config.radius;
    this.buildFlatPlain();
    this.buildPerimeterRuins();
    this.particleSystem = this.buildAmbientDust();
    this.group.add(this.particleSystem);
  }

  private buildFlatPlain(): void {
    // 1. Procedural Earthy Ground Texture
    this.floorTexture = this.createPlainTexture();
    this.floorNormal = this.createPlainNormal();
    this.floorRoughness = this.createPlainRoughness();

    this.floorTexture.wrapS = THREE.RepeatWrapping;
    this.floorTexture.wrapT = THREE.RepeatWrapping;
    this.floorTexture.repeat.set(52, 52);

    this.floorNormal.wrapS = THREE.RepeatWrapping;
    this.floorNormal.wrapT = THREE.RepeatWrapping;
    this.floorNormal.repeat.set(52, 52);

    this.floorRoughness.wrapS = THREE.RepeatWrapping;
    this.floorRoughness.wrapT = THREE.RepeatWrapping;
    this.floorRoughness.repeat.set(26, 26);

    // Wide flat plain ground at y = 0 extending beyond fog horizon (260x260)
    const floorGeo = new THREE.PlaneGeometry(260, 260, 2, 2);
    floorGeo.rotateX(-Math.PI / 2);

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x625a4e,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.22,
      map: this.floorTexture,
      normalMap: this.floorNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.floorRoughness,
    });

    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.floorMesh = floor;
    this.group.add(floor);

    // Subtle dark weathered stone/ash border marking the combat zone
    const boundaryGeo = new THREE.RingGeometry(this.radius - 0.45, this.radius + 0.45, 72);
    boundaryGeo.rotateX(-Math.PI / 2);
    const boundaryMat = new THREE.MeshStandardMaterial({
      color: 0x26211c,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.18,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const boundary = new THREE.Mesh(boundaryGeo, boundaryMat);
    boundary.position.y = 0.01;
    boundary.receiveShadow = true;
    this.group.add(boundary);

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

  private buildPerimeterRuins(): void {
    // 1. Stepped base plinth + tapered weathered shaft + angled jagged broken top cap
    const lowerPlinth = new THREE.BoxGeometry(2.3, 0.55, 2.3, 2, 1, 2);
    lowerPlinth.translate(0, 0.275, 0);

    const upperPlinth = new THREE.BoxGeometry(1.75, 0.5, 1.75, 2, 1, 2);
    upperPlinth.translate(0, 0.8, 0);

    const shaft = new THREE.CylinderGeometry(0.62, 0.78, 6.2, 8, 6, false);
    shaft.translate(0, 4.15, 0);

    // Jagged broken top cap (tilted/sheared)
    const topCap = new THREE.CylinderGeometry(0.32, 0.64, 1.15, 7, 3, false);
    topCap.rotateZ(0.28);
    topCap.rotateX(-0.18);
    topCap.translate(0.06, 7.55, 0);

    const merged = mergeGeometries([lowerPlinth, upperPlinth, shaft, topCap], false);
    lowerPlinth.dispose();
    upperPlinth.dispose();
    shaft.dispose();
    topCap.dispose();
    if (!merged) return;

    // Deterministic stone weathering displacement (keep y <= 0.05 flat on ground)
    const pos = merged.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      if (vy > 0.05) {
        const n = Math.sin(vx * 3.7 + vy * 2.3) * Math.cos(vz * 4.1 - vy * 1.9);
        const chip = Math.sin(vy * 5.2 + vx * 6.1) * 0.045;
        pos.setXYZ(i, vx + n * 0.065, vy + (vy > 6.8 ? chip * 2.2 : 0), vz + chip);
      }
    }
    pos.needsUpdate = true;
    merged.computeVertexNormals();

    this.pillarTexture = this.createPillarStoneTexture();
    this.pillarRoughness = this.createPillarRoughnessTexture();

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x5c574f,
      map: this.pillarTexture,
      roughness: 1.0,
      roughnessMap: this.pillarRoughness,
      metalness: 0.06,
      envMapIntensity: 0.35,
      fog: true,
    });

    const count = 24;
    const instanced = new THREE.InstancedMesh(merged, pillarMat, count);
    instanced.name = 'arena_perimeter_pillars';
    instanced.castShadow = true;
    instanced.receiveShadow = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random distribution around 360° perimeter (28m–42m)
      const hash1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hash2 = Math.abs(Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1;
      const hash3 = Math.abs(Math.sin(i * 39.425 + 4.1) * 43758.5453) % 1;

      const angle = (i / count) * Math.PI * 2 + (hash1 - 0.5) * 0.18;
      const dist = 28.0 + hash2 * 14.0;
      const widthScale = 0.8 + hash3 * 0.6;
      // Dramatic height range: ~2.5m broken stumps to ~13m towering monoliths
      const heightScale = 0.31 + Math.pow(hash1, 1.35) * 1.29;

      dummy.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      dummy.rotation.set((hash1 - 0.5) * 0.12, hash2 * Math.PI * 2, (hash3 - 0.5) * 0.12);
      dummy.scale.set(widthScale, heightScale, widthScale);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    this.group.add(instanced);
  }

  private createPillarStoneTexture(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([80, 76, 70, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#47433d';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 60; i++) {
      const y = (i / 60) * 256;
      const v = 55 + Math.floor(Math.random() * 35);
      ctx.fillStyle = `rgba(${v},${v - 3},${v - 7},0.35)`;
      ctx.fillRect(0, y, 256, 2 + Math.random() * 4);
    }
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 30 + Math.floor(Math.random() * 65);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.45)`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  private createPillarRoughnessTexture(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([220, 220, 220, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgb(218,218,218)';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      const v = 165 + Math.floor(Math.random() * 85);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 3, 3);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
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
      const data = new Uint8Array([70, 63, 53, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    // Base earthy dirt & stone tone
    ctx.fillStyle = '#3a332a';
    ctx.fillRect(0, 0, 512, 512);

    // Natural soil & rock speckling
    for (let i = 0; i < 3000; i++) {
      const px = Math.random() * 512;
      const py = Math.random() * 512;
      const shade = Math.floor(Math.random() * 30 - 15);
      const r = Math.min(255, Math.max(0, 65 + shade));
      const g = Math.min(255, Math.max(0, 58 + shade));
      const b = Math.min(255, Math.max(0, 48 + shade));
      const radius = 1 + Math.random() * 2.5;

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Coarse gravel grains
    for (let i = 0; i < 1500; i++) {
      const px = Math.random() * 512;
      const py = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(90, 80, 68, 0.4)' : 'rgba(25, 20, 15, 0.5)';
      ctx.fillRect(px, py, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPlainRoughness(): THREE.CanvasTexture {
    if (typeof document === 'undefined') {
      const data = new Uint8Array([225, 225, 225, 255]);
      return new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Base dry stone/ash roughness (~0.88)
    ctx.fillStyle = 'rgb(225,225,225)';
    ctx.fillRect(0, 0, 256, 256);

    // Macro-scale damp/burnished stone patches (lower roughness ~0.62-0.78) to catch moonlight grazing speculars
    for (let i = 0; i < 45; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const r = 18 + Math.random() * 36;
      const val = Math.floor(158 + Math.random() * 48);
      const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(${val},${val},${val},0.65)`);
      grad.addColorStop(1, 'rgba(225,225,225,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine grit roughness breakup
    for (let i = 0; i < 900; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const v = Math.floor(190 + Math.random() * 60);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(px, py, 2, 2);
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

    for (let i = 0; i < 1200; i++) {
      const px = Math.random() * 256;
      const py = Math.random() * 256;
      const nx = Math.floor(128 + (Math.random() - 0.5) * 40);
      const ny = Math.floor(128 + (Math.random() - 0.5) * 40);
      ctx.fillStyle = `rgb(${nx},${ny},255)`;
      ctx.fillRect(px, py, 2, 2);
    }

    return new THREE.CanvasTexture(canvas);
  }

  public dispose(): void {
    if (this.floorTexture) this.floorTexture.dispose();
    if (this.floorNormal) this.floorNormal.dispose();
    if (this.floorRoughness) this.floorRoughness.dispose();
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
