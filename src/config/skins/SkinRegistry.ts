import { discoveredSkins } from 'virtual:skin-registry';
import {
  DEFAULT_BOSS_WEAPON_SOCKET,
  DEFAULT_PLAYER_POTION_SOCKET,
  DEFAULT_PLAYER_WEAPON_SOCKET,
} from '../../combat/WeaponSocketConfig';
import { getAssetUrl } from '../../utils/assetPath';
import type {
  PlayerClassDefinition,
  PlayerClassId,
  SkinEntry,
  SkinRole,
} from './SkinTypes';

export const DEFAULT_PLAYER_CLASS_ID: PlayerClassId = 'knight';
export const DEFAULT_PLAYER_SKIN_ID = 'ashen_knight';
export const DEFAULT_BOSS_ENTITY_ID = 'titan';
export const DEFAULT_BOSS_SKIN_ID = 'malakhor';

export const PLAYER_CLASSES: readonly PlayerClassDefinition[] = Object.freeze([
  {
    id: 'knight',
    name: 'Knight',
    subtitle: 'Oathbound Vanguard',
    description: 'Armored wanderer of the Ashen Sanctuary. Balanced vigor, martial poise, and greatsword mastery.',
    defaultSkinId: DEFAULT_PLAYER_SKIN_ID,
    attributes: {
      level: 9,
      vigor: 15,
      mind: 10,
      endurance: 11,
      strength: 14,
      dexterity: 12,
      intelligence: 9,
      faith: 9,
      arcane: 7,
    },
    equipment: [
      { id: 'chevalier_sword', name: 'Chevalier Broadsword', slot: 'weapon' },
      { id: 'crimson_flask', name: 'Crimson Tears Flask', slot: 'flask' },
      { id: 'ashen_plate', name: 'Ashen Knight Plate', slot: 'armor' },
    ],
  },
]);

function buildSkinEntry(rec: (typeof discoveredSkins)[number]): SkinEntry {
  const category = rec.role === 'boss' ? 'bosses' : 'players';
  const baseFolder = `assets/models/${category}/${rec.entityId}/skins/${rec.visibility}/${rec.id}`;
  return {
    id: rec.id,
    name: rec.name || rec.id,
    description: rec.description || '',
    role: rec.role,
    classId: rec.classId || rec.entityId,
    visibility: rec.visibility,
    entityId: rec.entityId,
    weaponSocket:
      rec.weaponSocket ??
      (rec.role === 'boss' ? { ...DEFAULT_BOSS_WEAPON_SOCKET } : { ...DEFAULT_PLAYER_WEAPON_SOCKET }),
    potionSocket:
      rec.role === 'player'
        ? (rec.potionSocket ?? { ...DEFAULT_PLAYER_POTION_SOCKET })
        : rec.potionSocket,
    colliderScale: typeof rec.colliderScale === 'number' && rec.colliderScale > 0 ? rec.colliderScale : 1.0,
    clothOverrides: rec.clothOverrides,
    modelUrl: getAssetUrl(`${baseFolder}/model.glb`),
    previewUrl: getAssetUrl(
      rec.hasPreview ? `${baseFolder}/preview.png` : 'assets/items/health_potions.png',
    ),
  };
}

const ALL_SKINS: SkinEntry[] = discoveredSkins
  .map(buildSkinEntry)
  .sort((a, b) => {
    if (a.visibility !== b.visibility) return a.visibility === 'pub' ? -1 : 1;
    if (a.id === DEFAULT_PLAYER_SKIN_ID || a.id === DEFAULT_BOSS_SKIN_ID) return -1;
    if (b.id === DEFAULT_PLAYER_SKIN_ID || b.id === DEFAULT_BOSS_SKIN_ID) return 1;
    return a.name.localeCompare(b.name);
  });

export class SkinRegistry {
  public static getAllSkins(): SkinEntry[] {
    return ALL_SKINS;
  }

  public static getPlayerClasses(): readonly PlayerClassDefinition[] {
    return PLAYER_CLASSES;
  }

  public static getPlayerClass(classId: string = DEFAULT_PLAYER_CLASS_ID): PlayerClassDefinition {
    return PLAYER_CLASSES.find((c) => c.id === classId) ?? PLAYER_CLASSES[0];
  }

  public static getSkinsByRole(role: SkinRole, classOrEntityId?: string): SkinEntry[] {
    return ALL_SKINS.filter(
      (s) => s.role === role && (!classOrEntityId || s.classId === classOrEntityId || s.entityId === classOrEntityId),
    );
  }

  public static getPlayerSkins(classId: string = DEFAULT_PLAYER_CLASS_ID): SkinEntry[] {
    return this.getSkinsByRole('player', classId);
  }

  public static getBossSkins(bossEntityId: string = DEFAULT_BOSS_ENTITY_ID): SkinEntry[] {
    return this.getSkinsByRole('boss', bossEntityId);
  }

  /**
   * Resolves a skin ID (or legacy entity ID like 'knight' / 'titan') to a SkinEntry.
   */
  public static resolveSkin(role: SkinRole, skinOrEntityId: string): SkinEntry | null {
    const candidates = this.getSkinsByRole(role);
    const exact = candidates.find((s) => s.id === skinOrEntityId);
    if (exact) return exact;

    const byClass = candidates.find(
      (s) =>
        (s.classId === skinOrEntityId || s.entityId === skinOrEntityId) &&
        s.visibility === 'pub',
    );
    if (byClass) return byClass;

    const preferredId = role === 'boss' ? DEFAULT_BOSS_SKIN_ID : DEFAULT_PLAYER_SKIN_ID;
    return candidates.find((s) => s.id === preferredId) ?? candidates[0] ?? null;
  }

  public static getDefaultSkinId(role: SkinRole): string {
    const resolved = this.resolveSkin(
      role,
      role === 'boss' ? DEFAULT_BOSS_SKIN_ID : DEFAULT_PLAYER_SKIN_ID,
    );
    return resolved?.id ?? (role === 'boss' ? DEFAULT_BOSS_SKIN_ID : DEFAULT_PLAYER_SKIN_ID);
  }
}
