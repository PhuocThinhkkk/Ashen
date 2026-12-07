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
  const dist = 175;
  group.position.copy(dir).multiplyScalar(dist);
  group.lookAt(0, 0, 0);

  const texLoader = new THREE.TextureLoader();
  const moonTex = texLoader.load(getAssetUrl('assets/textures/moon.png'));
  moonTex.colorSpace = THREE.SRGBColorSpace;

  // 1. Crisp lunar disc
  const discGeo = new THREE.PlaneGeometry(24, 24);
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
  const haloGeo = new THREE.PlaneGeometry(76, 76);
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
 * that blends smoothly from the misty slate-blue horizon into deep obsidian zenith.
 */
export function createNightSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(220, 24, 16);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uHorizonColor: { value: new THREE.Color(0x101622) },
      uMidSkyColor: { value: new THREE.Color(0x0a101d) },
      uZenithColor: { value: new THREE.Color(0x04060b) },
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
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenithColor, smoothstep(0.20, 0.78, h));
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
          mat.emissive.setHex(0x8b1515);
          mat.emissiveIntensity = 0.75;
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
