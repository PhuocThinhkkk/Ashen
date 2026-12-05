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
