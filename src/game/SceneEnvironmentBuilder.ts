import * as THREE from 'three';
import type { ShadowQuality } from '../systems/SettingsManager';
import { createMoonBackdrop, createNightSkyDome } from '../utils/DarkEnvironment';

export interface SceneEnvironmentHandles {
  moonLight: THREE.DirectionalLight;
  moonBackdrop: THREE.Group;
}

/**
 * Builds the dark-fantasy night sky, exponential fog, hemisphere fill,
 * moon directional key light, and moon backdrop disc for the sanctuary arena.
 */
export function buildDarkFantasySceneEnvironment(
  scene: THREE.Scene,
  moonSkyVisible: boolean,
): SceneEnvironmentHandles {
  const moonDirPos = new THREE.Vector3(-16, 134, -380);
  scene.background = new THREE.Color(0x0b101b);
  scene.fog = new THREE.FogExp2(0x0b101b, 0.0022);
  scene.add(createNightSkyDome(moonDirPos));

  const hemiLight = new THREE.HemisphereLight(0x4a6288, 0x100d0b, 0.22);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0xbcd6ff, 2.55);
  moonLight.position.set(-16, 86, -215);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.bias = -0.0002;
  moonLight.shadow.normalBias = 0.024;
  moonLight.shadow.radius = 1.2;
  moonLight.shadow.camera.near = 10;
  moonLight.shadow.camera.far = 265;
  moonLight.shadow.camera.left = -28;
  moonLight.shadow.camera.right = 28;
  moonLight.shadow.camera.top = 28;
  moonLight.shadow.camera.bottom = -28;
  scene.add(moonLight);

  const moonBackdrop = createMoonBackdrop(moonDirPos);
  moonBackdrop.visible = moonSkyVisible;
  scene.add(moonBackdrop);

  return { moonLight, moonBackdrop };
}

/**
 * Applies shadow map resolution and enablement cleanly to the renderer and moon key light.
 */
export function applyShadowQuality(
  renderer: THREE.WebGLRenderer,
  moonLight: THREE.DirectionalLight | null,
  quality: ShadowQuality,
): void {
  if (quality === 'off') {
    renderer.shadowMap.enabled = false;
    if (moonLight) moonLight.castShadow = false;
    return;
  }

  renderer.shadowMap.enabled = true;
  if (moonLight) {
    moonLight.castShadow = true;
    const size = quality === 'low' ? 512 : quality === 'medium' ? 1024 : 2048;
    moonLight.shadow.mapSize.set(size, size);
    if (moonLight.shadow.map) {
      moonLight.shadow.map.dispose();
      (moonLight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
  }
}
