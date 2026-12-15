import * as THREE from 'three';
import { createGLTFLoader } from '../utils/ModelLoader';
import { getAssetUrl } from '../utils/assetPath';

function loadArenaAsset(
  loader: ReturnType<typeof createGLTFLoader>,
  assetPath: string,
  label: string,
  onSceneReady: (scene: THREE.Group) => void,
): void {
  loader.load(
    getAssetUrl(assetPath),
    (gltf) => onSceneReady(gltf.scene),
    undefined,
    (err) => {
      console.warn(`[Arena] Failed to load ${label}:`, err);
    },
  );
}

/**
 * Computes radial vertex-color soot/ash weathering on arena floor geometry.
 */
export function applyFloorWeatheringColors(
  geo: THREE.BufferGeometry,
  floorRadius: number,
): void {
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

function configureArenaFloor(
  scene: THREE.Group,
  floorMesh: THREE.Mesh,
  floorRadius: number,
): void {
  let floorGeo: THREE.BufferGeometry | null = null;
  scene.traverse((obj) => {
    if (!floorGeo && obj instanceof THREE.Mesh && obj.geometry) {
      floorGeo = obj.geometry;
    }
  });
  if (!floorGeo) return;

  const geo = floorGeo as THREE.BufferGeometry;
  applyFloorWeatheringColors(geo, floorRadius);
  const oldGeo = floorMesh.geometry;
  floorMesh.geometry = geo;
  oldGeo.dispose();

  const floorMat = floorMesh.material;
  if (floorMat instanceof THREE.MeshStandardMaterial) {
    floorMat.lightMap = null;
    floorMat.onBeforeCompile = () => {};
    floorMat.customProgramCacheKey = () => 'arena-floor-realtime-shadow';
    floorMat.needsUpdate = true;
  }
}

function configurePerimeterRoot(root: THREE.Group): void {
  root.name = 'gothic_arena_perimeter';
  const basaltFallback = new THREE.MeshStandardMaterial({
    name: 'Perimeter_Basalt_Fallback',
    color: new THREE.Color(0x1a202c),
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.05,
  });
  const sharedEmberMat = new THREE.MeshBasicMaterial({
    name: 'Brazier_Ember_Live',
    color: new THREE.Color(0.96, 0.44, 0.14),
    toneMapped: true,
  });

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const n = obj.name.toLowerCase();
    const mat = obj.material as THREE.MeshStandardMaterial;
    const mName = mat?.name?.toLowerCase() || '';
    const isEmber = n.includes('ember') || mName.includes('ember') || n.includes('flame') || mName.includes('flame');
    const isIron = n.includes('iron') || n.includes('portcullis') || mName.includes('iron');
    const isCliff = n.includes('cliff') || n.includes('crag');
    const isColorMat = mName.includes('wax') || mName.includes('banner') || mName.includes('ivy');

    obj.castShadow = !isEmber;
    obj.receiveShadow = !isEmber;
    if (isEmber) {
      obj.material = sharedEmberMat;
    } else if (isColorMat && mat instanceof THREE.MeshStandardMaterial) {
      mat.envMapIntensity = 0.16;
      mat.lightMap = null;
      mat.needsUpdate = true;
    } else if (!mat || (!mat.map && !isIron)) {
      obj.material = basaltFallback;
    } else if (mat instanceof THREE.MeshStandardMaterial) {
      mat.envMapIntensity = 0.16;
      mat.roughness = isIron ? 0.55 : 0.88;
      if (!isIron && !isCliff && !n.includes('rubble')) {
        mat.color.setHex(0x9aa6ba);
      } else if (isCliff || n.includes('rubble')) {
        mat.color.setHex(0x768296);
      }
      mat.lightMap = null;
      mat.needsUpdate = true;
    }
  });
}

function configureFloorTrimRoot(root: THREE.Group): void {
  root.name = 'gothic_arena_floor_trim';
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isRubble = obj.name.toLowerCase().includes('rubble');
    obj.castShadow = isRubble;
    obj.receiveShadow = true;
    if (obj.material instanceof THREE.MeshStandardMaterial) {
      obj.material.envMapIntensity = 0.08;
      obj.material.metalness = 0.02;
      obj.material.roughness = 0.92;
      if (!isRubble && obj.material.roughnessMap) {
        obj.material.roughnessMap = null;
      }
      obj.material.lightMap = null;
      obj.material.onBeforeCompile = () => {};
      obj.material.customProgramCacheKey = () => 'arena-trim-realtime-shadow';
      obj.material.needsUpdate = true;
    }
  });
}

function configureMidgroundRuinsRoot(root: THREE.Group): void {
  root.name = 'gothic_midground_ruins';
  const basaltFallback = new THREE.MeshStandardMaterial({
    name: 'Midground_Dark_Basalt',
    color: new THREE.Color(0x0b0f17),
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.04,
  });

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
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
  });
}

function configureDistantCitadelRoot(root: THREE.Group): void {
  root.name = 'gothic_distant_citadel';
  root.scale.setScalar(0.68);
  root.position.set(0, -0.8, -30);
  const sharedWindowEmberMat = new THREE.MeshBasicMaterial({
    name: 'Citadel_Window_Ember_Live',
    color: new THREE.Color(0.95, 0.48, 0.14),
    side: THREE.DoubleSide,
    fog: true,
    toneMapped: true,
  });

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = false;
    const mat = obj.material as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
    const lowerName = obj.name.toLowerCase();
    if (
      lowerName.includes('glass') ||
      lowerName.includes('window') ||
      (mat && mat.name && mat.name.includes('Window_Ember')) ||
      (mat && mat.emissive && mat.emissive.r > 0.1)
    ) {
      obj.material = sharedWindowEmberMat;
    }
  });
}

/**
 * Loads all 5 modular gothic arena GLBs and configures shared materials & shadows.
 */
export function loadGothicArenaEnvironment(
  arenaGroup: THREE.Group,
  floorMesh: THREE.Mesh,
  floorRadius: number,
): void {
  if (typeof window === 'undefined') return;
  const loader = createGLTFLoader();

  loadArenaAsset(loader, 'assets/environment/arena_floor.glb', 'arena_floor.glb', (scene) => {
    configureArenaFloor(scene, floorMesh, floorRadius);
  });
  loadArenaAsset(loader, 'assets/environment/arena_perimeter.glb', 'arena_perimeter.glb', (root) => {
    configurePerimeterRoot(root);
    arenaGroup.add(root);
  });
  loadArenaAsset(loader, 'assets/environment/arena_floor_trim.glb', 'arena_floor_trim.glb', (root) => {
    configureFloorTrimRoot(root);
    arenaGroup.add(root);
  });
  loadArenaAsset(loader, 'assets/environment/midground_ruins.glb', 'midground_ruins.glb', (root) => {
    configureMidgroundRuinsRoot(root);
    arenaGroup.add(root);
  });
  loadArenaAsset(loader, 'assets/environment/distant_citadel.glb', 'distant_citadel.glb', (root) => {
    configureDistantCitadelRoot(root);
    arenaGroup.add(root);
  });
}
