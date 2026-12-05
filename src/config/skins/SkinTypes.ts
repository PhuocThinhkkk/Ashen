import type { WeaponSocketTransform } from '../../combat/WeaponSocketConfig';

export type SkinRole = 'player' | 'boss';
export type SkinVisibility = 'pub' | 'priv';
export type PlayerClassId = 'knight';
export type BossEntityId = 'titan';
export type ClothGarmentType = 'cape' | 'skirt' | 'hair' | 'acc';

export interface ClothOverrideConfig {
  type?: ClothGarmentType;
  stiffness?: number;
  drag?: number;
  gravityScale?: number;
  radius?: number;
}

export interface SkinJsonConfig {
  id: string;
  name: string;
  description: string;
  role: SkinRole;
  classId: string;
  weaponSocket: WeaponSocketTransform;
  potionSocket?: WeaponSocketTransform;
  colliderScale: number;
  clothOverrides?: Record<string, ClothOverrideConfig>;
}

export interface SkinEntry extends SkinJsonConfig {
  visibility: SkinVisibility;
  entityId: string;
  modelUrl: string;
  previewUrl: string;
}

export interface ClassAttributeSet {
  level: number;
  vigor: number;
  mind: number;
  endurance: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  faith: number;
  arcane: number;
}

export interface ClassEquipmentItem {
  id: string;
  name: string;
  slot: 'weapon' | 'flask' | 'armor';
}

export interface PlayerClassDefinition {
  id: PlayerClassId;
  name: string;
  subtitle: string;
  description: string;
  defaultSkinId: string;
  attributes: ClassAttributeSet;
  equipment: ClassEquipmentItem[];
}
