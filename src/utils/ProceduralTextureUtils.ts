import * as THREE from 'three';

export interface ProceduralTextureOptions {
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
  repeatX?: number;
  repeatY?: number;
  colorSpace?: THREE.ColorSpace;
  minFilter?: THREE.MinificationTextureFilter;
  magFilter?: THREE.MagnificationTextureFilter;
}

/**
 * Generates a Canvas2D procedural texture in browser contexts and falls back
 * cleanly to a minimal DataTexture in headless Node test environments.
 */
export function createCanvasOrDataTexture(
  width: number,
  height: number,
  drawCanvas: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  fallbackRgba: [number, number, number, number],
  options: ProceduralTextureOptions = {},
): THREE.Texture {
  let texture: THREE.Texture;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawCanvas(ctx, width, height);
    }
    texture = new THREE.CanvasTexture(canvas);
  } else {
    const data = new Uint8Array(fallbackRgba);
    texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  }

  if (options.wrapS !== undefined) texture.wrapS = options.wrapS;
  if (options.wrapT !== undefined) texture.wrapT = options.wrapT;
  if (options.repeatX !== undefined && options.repeatY !== undefined) {
    texture.repeat.set(options.repeatX, options.repeatY);
  }
  if (options.colorSpace !== undefined) texture.colorSpace = options.colorSpace;
  if (options.minFilter !== undefined) texture.minFilter = options.minFilter;
  if (options.magFilter !== undefined) texture.magFilter = options.magFilter;
  texture.needsUpdate = true;
  return texture;
}
