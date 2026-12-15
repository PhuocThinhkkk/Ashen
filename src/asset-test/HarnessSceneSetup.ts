import * as THREE from 'three';
import { CONFIG } from './config';

export interface HarnessSceneBundle {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
}

/**
 * Builds the dual-track asset-test WebGLRenderer, dark-fantasy lighting rig,
 * circular stone stage floor, and reference grid.
 */
export function createHarnessScene(canvas: HTMLCanvasElement): HarnessSceneBundle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0e16);
  scene.fog = new THREE.Fog(0x0b101a, 20, 75);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const hemiLight = new THREE.HemisphereLight(0x506888, 0x222a36, 1.8);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0xbcd6ff, 2.8);
  moonLight.position.set(-14, 24, 16);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.bias = -0.0001;
  scene.add(moonLight);

  const rimLight = new THREE.DirectionalLight(0x5577aa, 0.85);
  rimLight.position.set(16, 12, -14);
  scene.add(rimLight);

  const floorGeo = new THREE.CylinderGeometry(
    CONFIG.arena.floorRadius,
    CONFIG.arena.floorRadius,
    0.5,
    48,
  );
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x141b24,
    roughness: 0.85,
    metalness: 0.1,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.25;
  floor.receiveShadow = true;
  scene.add(floor);

  const gridHelper = new THREE.GridHelper(
    CONFIG.arena.gridSize,
    CONFIG.arena.gridSize,
    0x7a5e2a,
    0x1b2332,
  );
  gridHelper.position.y = 0.01;
  scene.add(gridHelper);

  return { scene, renderer };
}
