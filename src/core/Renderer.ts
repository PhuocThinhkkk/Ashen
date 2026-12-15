import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { isMobileDevice } from '../systems/SettingsManager';

export interface BloomPipeline {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
}

export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const isMobile = isMobileDevice();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile, // Disable MSAA 4x on mobile to avoid GPU bandwidth & VRAM saturation
    alpha: false,
    powerPreference: 'high-performance',
    precision: isMobile ? 'mediump' : 'highp',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.warn('[Renderer] WebGL context lost. Attempting recovery...');
  });

  return renderer;
}

/**
 * [Purpose]: Recalculates canvas backbuffer dimensions, device pixel ratio, and camera projection on viewport change.
 * @condition Called on window resize events and at match initialization before rendering.
 * @param renderer Target WebGLRenderer; camera is PerspectiveCamera; maxDpr clamps high-DPI scaling.
 * @returns True if canvas buffer size or aspect ratio was modified, false if dimensions were unchanged.
 */
export function resizeRenderer(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  maxDpr = 2,
  explicitWidth?: number,
  explicitHeight?: number,
): boolean {
  const canvas = renderer.domElement;
  const width = Math.max(1, Math.floor(explicitWidth ?? canvas.clientWidth));
  const height = Math.max(1, Math.floor(explicitHeight ?? canvas.clientHeight));
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const bufferWidth = Math.floor(width * dpr);
  const bufferHeight = Math.floor(height * dpr);
  const needsResize = canvas.width !== bufferWidth || canvas.height !== bufferHeight;

  if (needsResize) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  return needsResize;
}

/**
 * Creates a lightweight half-resolution UnrealBloomPass EffectComposer (no MSAA target)
 * ending with OutputPass for ACESFilmicToneMapping and SRGBColorSpace parity.
 */
export function createBloomPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): BloomPipeline {
  const width = Math.max(1, renderer.domElement.clientWidth || 1280);
  const height = Math.max(1, renderer.domElement.clientHeight || 720);
  const halfW = Math.max(1, Math.floor(width / 2));
  const halfH = Math.max(1, Math.floor(height / 2));

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(halfW, halfH), 0.35, 0.45, 0.92);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  // Enforce half-resolution blur after addPass (composer.addPass overwrites pass size to full-res)
  bloomPass.setSize(halfW, halfH);
  composer.addPass(outputPass);

  return { composer, bloomPass };
}

export function resizeBloomPipeline(pipeline: BloomPipeline, renderer: THREE.WebGLRenderer): void {
  const width = Math.max(1, renderer.domElement.clientWidth || 1280);
  const height = Math.max(1, renderer.domElement.clientHeight || 720);
  const halfW = Math.max(1, Math.floor(width / 2));
  const halfH = Math.max(1, Math.floor(height / 2));

  pipeline.composer.setPixelRatio(renderer.getPixelRatio());
  pipeline.composer.setSize(width, height);
  // Enforce half-resolution blur after composer.setSize
  pipeline.bloomPass.setSize(halfW, halfH);
}
