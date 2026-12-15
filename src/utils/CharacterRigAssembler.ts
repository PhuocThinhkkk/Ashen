import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ModelLoader, type EntityType } from './ModelLoader';
import type { SkinEntry } from '../config/skins/SkinTypes';
import type { CloakTrackController } from './CloakTrackController';
import type { HitboxVisualDebugger } from '../combat/HitboxVisualDebugger';
import {
  applyWeaponSocketTransform,
  loadSocketConfig,
  type WeaponSocketTransform,
} from '../combat/WeaponSocketConfig';
import { applyDarkFantasyMaterialFixes, createContactShadowMesh } from './DarkEnvironment';

const _rigBoxScratch = new THREE.Box3();
const _rigSizeScratch = new THREE.Vector3();

const DEFAULT_RIGHT_HAND_CANDIDATES: string[] = [
  'mixamorig:RightHand',
  'mixamorigRightHand',
  'RightHand',
  'hand.R',
  'handR',
  'Palm.R',
  'PalmR',
  'MiddleHand.R',
];

const DEFAULT_LEFT_HAND_CANDIDATES: string[] = [
  'mixamorig:LeftHand',
  'mixamorigLeftHand',
  'LeftHand',
  'Palm.L',
  'PalmL',
  'hand.L',
  'handL',
];

const DEBUG_MESH_NAME_TOKENS = ['icosphere', 'cylinder', 'hand_shape', 'plane'] as const;

function isDebugHelperName(name: string): boolean {
  const lower = name.toLowerCase();
  for (let i = 0; i < DEBUG_MESH_NAME_TOKENS.length; i++) {
    if (lower.includes(DEBUG_MESH_NAME_TOKENS[i])) return true;
  }
  return false;
}

export interface AssembleCharacterRigOptions {
  entityType: EntityType;
  modelId: string;
  targetHeightMeters: number;
  applyDarkFantasyFixes?: boolean;
  rightHandCandidates?: string[];
  cloakController?: CloakTrackController;
}

export interface AssembledCharacterRig {
  resolvedId: string;
  skinEntry: SkinEntry | null;
  gltf: GLTF;
  modelScene: THREE.Group;
  handBone: THREE.Object3D | null;
  mixer: THREE.AnimationMixer;
}

export interface AttachWeaponOptions {
  handBone: THREE.Object3D | null;
  weapon: THREE.Object3D | null;
  socketStorageKey: string;
  defaultSocket: WeaponSocketTransform;
  skinSocket?: WeaponSocketTransform;
  modelSceneScale?: number;
  hitboxDebugger?: HitboxVisualDebugger;
  extraMatrixTarget?: THREE.Object3D;
}

/**
 * Loads, normalizes scale/orientation, hides debug helper meshes, binds optional cloak
 * simulation, and creates an AnimationMixer for a character GLTF rig.
 */
export async function assembleCharacterRig(
  options: AssembleCharacterRigOptions,
): Promise<AssembledCharacterRig> {
  const skinEntry = ModelLoader.getSkinEntry(options.entityType, options.modelId);
  const resolvedId = skinEntry?.id ?? options.modelId;
  const gltf = await ModelLoader.loadModel(options.entityType, resolvedId);
  const modelScene = gltf.scene;

  _rigBoxScratch.setFromObject(modelScene);
  _rigBoxScratch.getSize(_rigSizeScratch);
  const scaleFactor = options.targetHeightMeters / (_rigSizeScratch.y || 1);
  modelScene.scale.set(scaleFactor, scaleFactor, scaleFactor);
  modelScene.rotation.y = Math.PI;
  modelScene.updateMatrixWorld(true);

  modelScene.traverse((obj) => {
    const isDebug = isDebugHelperName(obj.name);
    if (isDebug) {
      obj.visible = false;
    }
    if (obj instanceof THREE.Mesh && !isDebug) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  if (options.applyDarkFantasyFixes !== false) {
    applyDarkFantasyMaterialFixes(modelScene);
  }

  if (options.cloakController) {
    options.cloakController.bind(modelScene, {
      colliderScale: skinEntry?.colliderScale,
      clothOverrides: skinEntry?.clothOverrides,
    });
  }

  const handBone = ModelLoader.findSocketBone(
    modelScene,
    options.rightHandCandidates ?? DEFAULT_RIGHT_HAND_CANDIDATES,
  );

  const mixer = new THREE.AnimationMixer(modelScene);

  return {
    resolvedId,
    skinEntry,
    gltf,
    modelScene,
    handBone,
    mixer,
  };
}

/**
 * Resolves the left-hand socket bone (used for auxiliary items such as the healing flask).
 */
export function resolveLeftHandSocket(modelScene: THREE.Object3D): THREE.Object3D | null {
  return ModelLoader.findSocketBone(modelScene, DEFAULT_LEFT_HAND_CANDIDATES);
}

/**
 * Resolves spine chain bones for procedural target-lock pitch tilting.
 */
export function resolveSpineChainBones(modelScene: THREE.Object3D): THREE.Object3D[] {
  const spine = ModelLoader.findSocketBone(modelScene, ['mixamorig:Spine', 'Spine']);
  const spine1 = ModelLoader.findSocketBone(modelScene, ['mixamorig:Spine1', 'Spine1']);
  const spine2 = ModelLoader.findSocketBone(modelScene, ['mixamorig:Spine2', 'Spine2']);
  const result: THREE.Object3D[] = [];
  if (spine) result.push(spine);
  if (spine1) result.push(spine1);
  if (spine2) result.push(spine2);
  return result;
}

/**
 * Parents a weapon mesh to the character's right-hand bone with socket configuration and
 * refreshes its world matrix (plus optional hitbox debugger attachment).
 */
export function attachWeaponToSocket(options: AttachWeaponOptions): void {
  const { handBone, weapon } = options;
  if (!handBone || !weapon) return;

  const socketCfg =
    options.skinSocket ?? loadSocketConfig(options.socketStorageKey, options.defaultSocket);
  applyWeaponSocketTransform(weapon, socketCfg, handBone, options.modelSceneScale ?? 1);
  handBone.add(weapon);
  options.hitboxDebugger?.attachToBone(handBone);
  handBone.updateMatrixWorld(true);
  weapon.updateMatrixWorld(true);
  options.extraMatrixTarget?.updateMatrixWorld(true);
}

/**
 * Ensures a contact shadow decal mesh exists on the character's root group.
 */
export function ensureContactShadow(
  group: THREE.Group,
  existingShadow: THREE.Mesh | null,
  radius: number,
  opacity: number,
): THREE.Mesh {
  if (existingShadow) return existingShadow;
  const shadow = createContactShadowMesh(radius, opacity);
  group.add(shadow);
  return shadow;
}
