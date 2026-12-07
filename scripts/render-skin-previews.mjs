#!/usr/bin/env node
/**
 * scripts/render-skin-previews.mjs
 * Renders framed 512x512 dark gothic bust/upper-body portrait previews (preview.png)
 * for runtime skin bundles via headless Chromium + Three.js WebGL.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.json': 'application/json',
};

function createStudioHtml() {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<script type="importmap">
{
  "imports": {
    "three": "/node_modules/three/build/three.module.js",
    "three/addons/": "/node_modules/three/examples/jsm/"
  }
}
</script>
</head>
<body style="margin:0;background:transparent;overflow:hidden;">
<canvas id="c" width="512" height="512" style="width:512px;height:512px;display:block;"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(512, 512, false);
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = null;

// Build HDR studio PMREM environment so dark/metallic armor gleams instead of crushing to black
{
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05070c);
  const skyGeo = new THREE.SphereGeometry(14, 16, 12);
  const skyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.16, 0.24, 0.40),
    side: THREE.BackSide,
    toneMapped: false,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  const addCard = (r, g, b, w, h, x, y, z) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(r, g, b),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  };
  addCard(6.0, 5.2, 3.8, 7, 7, 5, 7, 6);
  addCard(2.2, 3.2, 5.2, 8, 5, -6, 5, -6);
  addCard(2.4, 1.4, 0.8, 8, 4, 4, -3, 5);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.04);
  scene.environment = rt.texture;
  scene.environmentIntensity = 1.35;
  pmrem.dispose();
}

const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 50);

// Dark obsidian vignette mood lighting with tarnished gold key & cold silver rim
const hemi = new THREE.HemisphereLight(0x88a4cc, 0x1c1815, 0.45);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xf6d89e, 2.2);
keyLight.position.set(1.6, 2.5, 2.4);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7ca6e8, 2.0);
rimLight.position.set(-2.2, 2.0, -2.0);
scene.add(rimLight);

const fillLight = new THREE.PointLight(0xc8a96e, 0.45, 8);
fillLight.position.set(-0.6, 1.4, 1.8);
scene.add(fillLight);

const loader = new GLTFLoader();

window.__renderSkinPortrait = async (glbUrl, role) => {
  const gltf = await loader.loadAsync(glbUrl);
  const root = gltf.scene;

  // Purge hidden debug artifacts & normalize PBR materials
  root.traverse((obj) => {
    const low = obj.name.toLowerCase();
    if (low.includes('icosphere') || low.includes('cylinder') || low.includes('hand_shape') || low.includes('plane')) {
      obj.visible = false;
    }
    if (obj.isMesh && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat.isMeshStandardMaterial) continue;
        const mName = (mat.name || '').toLowerCase();
        if (mName.includes('cloak') && mat.transparent) {
          mat.alphaTest = 0.35;
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          mat.needsUpdate = true;
        }
        if (mName.includes('top_armor') && mat.map && mat.map.image) {
          const img = mat.map.image;
          const w = Math.min(512, img.width || 512);
          const h = Math.min(512, img.height || 512);
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const c2d = cv.getContext('2d');
          c2d.drawImage(img, 0, 0, w, h);
          const id = c2d.getImageData(0, 0, w, h);
          const d = id.data;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i], g = d[i + 1], b = d[i + 2];
            if (r > 105 && r > g * 1.7 && r > b * 1.7) {
              d[i] = Math.min(255, Math.round(r * 1.1));
              d[i + 1] = Math.round(g * 0.18);
              d[i + 2] = Math.round(b * 0.18);
              d[i + 3] = 255;
            } else {
              d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 255;
            }
          }
          c2d.putImageData(id, 0, 0);
          const eTex = new THREE.CanvasTexture(cv);
          eTex.colorSpace = THREE.SRGBColorSpace;
          eTex.flipY = mat.map.flipY;
          eTex.wrapS = mat.map.wrapS;
          eTex.wrapT = mat.map.wrapT;
          eTex.needsUpdate = true;
          mat.emissiveMap = eTex;
          mat.emissive.setHex(0xd92626);
          mat.emissiveIntensity = 1.65;
          mat.needsUpdate = true;
        } else if (mat.emissiveMap && mat.emissive.getHex() === 0) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = 1.1;
        }
        mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1.0, 1.25);
      }
    }
  });

  // Normalize scale and upright -Z -> +Z facing camera
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const targetH = role === 'boss' ? 2.45 : 1.80;
  const s = targetH / (size.y || 1);
  root.scale.setScalar(s);
  root.position.y = -box.min.y * s;
  root.rotation.y = 0.28; // heroic 3/4 portrait turn toward camera
  scene.add(root);

  // Sample idle pose slightly into clip
  if (gltf.animations && gltf.animations.length > 0) {
    const idle = gltf.animations.find((a) => a.name === 'idle') || gltf.animations[0];
    const mixer = new THREE.AnimationMixer(root);
    const act = mixer.clipAction(idle);
    act.play();
    mixer.update(0.35);
  }
  root.updateMatrixWorld(true);

  const portraitBox = new THREE.Box3().setFromObject(root);
  const pSize = new THREE.Vector3();
  const pCenter = new THREE.Vector3();
  portraitBox.getSize(pSize);
  portraitBox.getCenter(pCenter);

  // Frame upper 68% of silhouette (full head crest/horns down to waist/thighs) cleanly in 1:1 square portrait
  const focusY = portraitBox.min.y + pSize.y * 0.68;
  const dist = pSize.y * 1.04;
  camera.position.set(0.10 * pSize.y, focusY + pSize.y * 0.04, dist);
  camera.lookAt(0, focusY, 0);

  renderer.render(scene, camera);
  const dataUrl = canvas.toDataURL('image/png');
  scene.remove(root);
  return dataUrl;
};
window.__studioReady = true;
</script>
</body>
</html>`;
}

export async function renderPreviewsForSkins(tasks) {
  if (!tasks || tasks.length === 0) return;

  const studioHtml = createStudioHtml();
  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    if (reqUrl === '/__studio.html') {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
      res.end(studioHtml);
      return;
    }

    let filePath;
    if (reqUrl.startsWith('/node_modules/')) {
      filePath = path.join(ROOT_DIR, reqUrl.slice(1));
    } else {
      filePath = path.join(ROOT_DIR, 'public', reqUrl.slice(1));
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      channel: 'chrome',
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
  } catch {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
  }
  try {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
    await page.goto(`${baseUrl}/__studio.html`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__studioReady === true, { timeout: 15000 });

    for (const task of tasks) {
      const relPublic = path.relative(path.join(ROOT_DIR, 'public'), task.modelGlb).replace(/\\/g, '/');
      const dataUrl = await page.evaluate(
        async ({ url, role }) => await window.__renderSkinPortrait(url, role),
        { url: `${baseUrl}/${relPublic}`, role: task.role },
      );
      const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
      fs.mkdirSync(path.dirname(task.previewPng), { recursive: true });
      fs.writeFileSync(task.previewPng, Buffer.from(base64, 'base64'));
      console.log(`[Preview] Captured ${path.relative(ROOT_DIR, task.previewPng)}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}
