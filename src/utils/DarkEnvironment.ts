import * as THREE from 'three';
import { getAssetUrl } from './assetPath';

/**
 * Generates a true HDR dark-fantasy environment cubemap once via PMREMGenerator.
 * Uses un-clamped HDR light cards (RGB > 1.0, toneMapped: false) aligned with
 * the moonlight direction so brushed steel armor & weapon edges gleam like
 * Elden Ring / Dark Souls 3 while preserving deep gothic shadows.
 */
export function createDarkFantasyEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05070c);

  // Subtle dark slate-blue night sky dome
  const skyGeo = new THREE.SphereGeometry(14, 16, 12);
  const skyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.14, 0.22, 0.38),
    side: THREE.BackSide,
    toneMapped: false,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // HDR Cool Moonlight key lobe (aligned with moonLight at (-14, 24, 16))
  const moonCardGeo = new THREE.PlaneGeometry(7, 7);
  const moonCardMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(5.5, 7.2, 10.5),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const moonCard = new THREE.Mesh(moonCardGeo, moonCardMat);
  moonCard.position.set(-5.6, 9.6, 6.4);
  moonCard.lookAt(0, 0, 0);
  envScene.add(moonCard);

  // Secondary cool rim lobe (opposite/overhead grazing highlight for helmet & pauldrons)
  const rimCardGeo = new THREE.PlaneGeometry(8, 4);
  const rimCardMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(1.8, 2.5, 4.0),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const rimCard = new THREE.Mesh(rimCardGeo, rimCardMat);
  rimCard.position.set(6, 5, -7);
  rimCard.lookAt(0, 0, 0);
  envScene.add(rimCard);

  // Subtle warm ember/ash bounce from the arena floor
  const emberCardGeo = new THREE.PlaneGeometry(8, 4);
  const emberCardMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(2.4, 1.15, 0.55),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const emberCard = new THREE.Mesh(emberCardGeo, emberCardMat);
  emberCard.position.set(4, -3, 5);
  emberCard.lookAt(0, 0, 0);
  envScene.add(emberCard);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.04);

  skyGeo.dispose();
  skyMat.dispose();
  moonCardGeo.dispose();
  moonCardMat.dispose();
  rimCardGeo.dispose();
  rimCardMat.dispose();
  emberCardGeo.dispose();
  emberCardMat.dispose();
  pmrem.dispose();

  return rt.texture;
}

/**
 * Builds a lightweight distant Moon billboard + atmospheric halo aligned with `moonLightPos`.
 * Uses `public/assets/textures/moon.png` (2 planes, 4 triangles, fog: false, depthWrite: false).
 */
export function createMoonBackdrop(moonLightPos: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  group.name = 'MoonSkyBackdrop';

  const dir = moonLightPos.clone().normalize();
  const dist = 380;
  group.position.copy(dir).multiplyScalar(dist);
  group.lookAt(0, 0, 0);

  const texLoader = new THREE.TextureLoader();
  const moonTex = texLoader.load(getAssetUrl('assets/textures/moon.png'));
  moonTex.colorSpace = THREE.SRGBColorSpace;

  // 1. Crisp lunar disc matching Blender Preview_Moon_Disc at 380m
  const discGeo = new THREE.PlaneGeometry(42, 42);
  const discMat = new THREE.MeshBasicMaterial({
    map: moonTex,
    color: new THREE.Color().setRGB(1.45, 1.6, 1.95),
    transparent: true,
    opacity: 0.96,
    fog: false,
    depthWrite: false,
    toneMapped: false,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  group.add(disc);

  // 2. Soft atmospheric moonlight halo behind the disc
  const haloGeo = new THREE.PlaneGeometry(126, 126);
  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x7ca2dc) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - vec2(0.5)) * 2.0;
        float glow = exp(-d * d * 4.5) * 0.42 * smoothstep(1.0, 0.2, d);
        gl_FragColor = vec4(uColor, glow);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.z = -1.5;
  group.add(halo);

  return group;
}

/**
 * Builds a lightweight procedural night-sky gradient dome (`fog: false`, `depthWrite: false`)
 * with procedural multi-scale stars, FBM moonlit clouds, and wide atmospheric moon glow.
 */
export function createNightSkyDome(moonPos: THREE.Vector3 = new THREE.Vector3(-16, 134, -380)): THREE.Mesh {
  const geo = new THREE.SphereGeometry(450, 32, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uHorizonColor: { value: new THREE.Color(0x141d2e) },
      uMidSkyColor: { value: new THREE.Color(0x0c1424) },
      uZenithColor: { value: new THREE.Color(0x050810) },
      uMoonDir: { value: moonPos.clone().normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizonColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uZenithColor;
      uniform vec3 uMoonDir;
      varying vec3 vWorldDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p, p.yxz + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = rot * p * 2.04;
          a *= 0.5;
        }
        return v;
      }

      float starLayer(vec3 dir, float scale, float threshold) {
        vec3 p = dir * scale;
        vec3 id = floor(p);
        vec3 f = fract(p) - 0.5;
        float r = hash31(id);
        if (r < threshold) return 0.0;
        vec3 offset = (vec3(hash31(id + 1.3), hash31(id + 7.1), hash31(id + 13.7)) - 0.5) * 0.55;
        float d = length(f - offset);
        float size = mix(0.06, 0.14, fract(r * 37.0));
        return smoothstep(size, 0.0, d) * fract(r * 91.7);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenithColor, smoothstep(0.20, 0.78, h));

        float skyMask = smoothstep(0.04, 0.22, dir.y);
        float moonDot = max(dot(dir, uMoonDir), 0.0);

        // Wide atmospheric moon scattering in the sky dome
        float wideGlow = pow(moonDot, 5.0) * 0.14 + pow(moonDot, 24.0) * 0.22;
        col += vec3(0.32, 0.48, 0.78) * wideGlow * smoothstep(-0.05, 0.12, dir.y);

        // Multi-scale stars with subtle cool/warm tinting
        float s1 = starLayer(dir, 145.0, 0.965);
        float s2 = starLayer(dir, 240.0, 0.978) * 0.7;
        float tint = hash31(floor(dir * 145.0) + 3.1);
        vec3 starCol = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.92, 0.80), tint);
        col += starCol * (s1 + s2) * 0.75 * skyMask * (1.0 - pow(moonDot, 16.0) * 0.65);

        // Procedural wispy night clouds backlit by moonlight
        if (dir.y > 0.02) {
          vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.15;
          float n1 = fbm(cloudUv + vec2(1.4, -0.8));
          float n2 = fbm(cloudUv * 2.1 + vec2(-2.3, 1.7));
          float cloudDensity = smoothstep(0.46, 0.82, n1 * 0.72 + n2 * 0.28) * skyMask;
          float silverRim = smoothstep(0.42, 0.62, n1) * (0.28 + 0.72 * pow(moonDot, 4.0));
          vec3 cloudBody = vec3(0.025, 0.036, 0.062);
          vec3 cloudLit = vec3(0.26, 0.38, 0.62) * silverRim;
          col = mix(col, cloudBody + cloudLit, cloudDensity * 0.68);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'NightSkyDome';
  return dome;
}

/**
 * Builds a masked emissiveMap from a material's albedo texture isolating only crimson/red pixels
 * (e.g. Ashen Knight helmet horns) so white/silver armor sharing the atlas is never tinted red.
 */
function createRedAccentEmissiveMap(baseMap: THREE.Texture): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || !baseMap.image) return null;
  const img = baseMap.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap;
  const w = Math.min(512, (img as { width?: number }).width || 512);
  const h = Math.min(512, (img as { height?: number }).height || 512);
  if (w <= 0 || h <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Isolate saturated crimson/red pixels only; keep white/grey/silver/dark pixels black
    if (r > 105 && r > g * 1.7 && r > b * 1.7) {
      data[i] = Math.min(255, Math.round(r * 1.1));
      data[i + 1] = Math.round(g * 0.18);
      data[i + 2] = Math.round(b * 0.18);
      data[i + 3] = 255;
    } else {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = baseMap.flipY;
  tex.wrapS = baseMap.wrapS;
  tex.wrapT = baseMap.wrapT;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Normalizes PBR material properties on loaded character/boss GLBs:
 * - Converts alpha-blended tattered cloaks to crisp alphaTest cutouts with depthWrite
 * - Isolates red horn/accent emissive glow on shared top_armor_mat atlases without tinting white plate
 * - Ensures metallic armor receives strong PMREM environment reflections
 */
export function applyDarkFantasyMaterialFixes(root: THREE.Object3D): void {
  const processedMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial) || processedMats.has(mat)) continue;
      processedMats.add(mat);
      const matName = (mat.name || '').toLowerCase();

      if (matName.includes('cloak') && mat.transparent) {
        mat.alphaTest = 0.35;
        mat.transparent = false;
        mat.depthWrite = true;
        mat.side = THREE.DoubleSide;
        mat.needsUpdate = true;
      }

      if (matName.includes('top_armor') && mat.map) {
        const maskedEmissive = createRedAccentEmissiveMap(mat.map);
        if (maskedEmissive) {
          mat.emissiveMap = maskedEmissive;
          mat.emissive.setHex(0xd92626);
          mat.emissiveIntensity = 1.65;
          mat.needsUpdate = true;
        }
      } else if (mat.emissiveMap && mat.emissive.getHex() === 0) {
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 1.1;
      }

      mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1.0, 1.2);
    }
  });
}

/**
 * Builds a lightweight radial-gradient contact shadow disc (`y = 0.015`, `depthWrite: false`)
 * to anchor character boots to the arena floor from all 360° camera angles.
 */
export function createContactShadowMesh(radius: number, opacity: number): THREE.Mesh {
  let tex: THREE.Texture;
  if (typeof document !== 'undefined') {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0.0, 'rgba(4, 5, 8, 1.0)');
    grad.addColorStop(0.45, 'rgba(4, 5, 8, 0.72)');
    grad.addColorStop(0.78, 'rgba(4, 5, 8, 0.22)');
    grad.addColorStop(1.0, 'rgba(4, 5, 8, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
  } else {
    tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  }

  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ContactShadow';
  mesh.position.y = 0.015;
  mesh.renderOrder = 1;
  return mesh;
}
