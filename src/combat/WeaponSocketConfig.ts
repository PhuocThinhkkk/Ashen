import * as THREE from 'three';

export interface WeaponSocketTransform {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number; // degrees
  rotY: number; // degrees
  rotZ: number; // degrees
  scale: number;
}


export const DEFAULT_PLAYER_WEAPON_SOCKET: WeaponSocketTransform = {
  posX: -31.7,
  posY: 23,
  posZ: -3.3,
  rotX: -80,
  rotY: -72,
  rotZ: 174,
  scale: 53,
};

export const DEFAULT_BOSS_WEAPON_SOCKET: WeaponSocketTransform = {
  posX: 12,
  posY: 5.5,
  posZ: -3.3,
  rotX: -166,
  rotY: 7,
  rotZ: 113,
  scale: 143,
};

export const DEFAULT_PLAYER_POTION_SOCKET: WeaponSocketTransform = {
  posX: -3.3,
  posY: 16.4,
  posZ: -3.3,
  rotX: -96,
  rotY: 95,
  rotZ: 84,
  scale: 20,
};
export function loadSocketConfig(key: string, fallback: WeaponSocketTransform): WeaponSocketTransform {
  try {
    const raw = localStorage.getItem(`weapon_socket_${key}`);
    if (raw) {
      return { ...fallback, ...JSON.parse(raw) };
    }
  } catch {
    // Ignore storage errors
  }
  return { ...fallback };
}

export function saveSocketConfig(key: string, cfg: WeaponSocketTransform): void {
  try {
    localStorage.setItem(`weapon_socket_${key}`, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}

const _socketScaleScratch = new THREE.Vector3();

export function applyWeaponSocketTransform(
  obj: THREE.Object3D,
  cfg: WeaponSocketTransform,
  parentBone?: THREE.Object3D | null,
  modelSceneScale = 1,
): void {
  let factor = 1;
  const resolvedParent = parentBone ?? obj.parent;
  if (resolvedParent) {
    resolvedParent.updateMatrixWorld(true);
    resolvedParent.getWorldScale(_socketScaleScratch);
    // Strip the character's root modelScene scale so we detect the rig's intrinsic bone scale
    // (metric ~1.0 vs legacy Mixamo FBX ~0.01) without cancelling out intentional boss/character scaling.
    const safeModelScale = modelSceneScale > 1e-4 ? modelSceneScale : 1;
    const intrinsicBoneScale = _socketScaleScratch.x / safeModelScale;
    if (intrinsicBoneScale > 0.1) {
      factor = 0.01 / intrinsicBoneScale;
    }
  }
  obj.position.set(cfg.posX * factor, cfg.posY * factor, cfg.posZ * factor);
  obj.rotation.set(
    THREE.MathUtils.degToRad(cfg.rotX),
    THREE.MathUtils.degToRad(cfg.rotY),
    THREE.MathUtils.degToRad(cfg.rotZ)
  );
  obj.scale.setScalar(cfg.scale * factor);
  obj.updateMatrixWorld(true);
}

