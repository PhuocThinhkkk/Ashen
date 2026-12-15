export interface SlashArcStyleSpec {
  readonly rotX: number;
  readonly rotZ: number;
  readonly scaleMult: number;
  readonly durationOverride: number | null;
}

export const SLASH_ARC_STYLE_TABLE: Readonly<Record<'heavy' | 'spin' | 'combo' | 'default', SlashArcStyleSpec>> =
  Object.freeze({
    heavy: Object.freeze({ rotX: 0.3, rotZ: Math.PI * 0.45, scaleMult: 1.25, durationOverride: null }),
    spin: Object.freeze({ rotX: 0, rotZ: 0, scaleMult: 1.45, durationOverride: 0.28 }),
    combo: Object.freeze({ rotX: -0.25, rotZ: -Math.PI * 0.18, scaleMult: 1.0, durationOverride: null }),
    default: Object.freeze({ rotX: 0.08, rotZ: -0.05, scaleMult: 1.0, durationOverride: null }),
  });

const HEAVY_RE = /heavy|downward|jump/i;
const SPIN_RE = /360|spin|maelstrom/i;
const COMBO_RE = /light2|combo/i;

/**
 * Zero-allocation lookup for slash arc orientation and scale modifiers.
 */
export function resolveSlashArcStyle(attackName: string): SlashArcStyleSpec {
  if (HEAVY_RE.test(attackName)) return SLASH_ARC_STYLE_TABLE.heavy;
  if (SPIN_RE.test(attackName)) return SLASH_ARC_STYLE_TABLE.spin;
  if (COMBO_RE.test(attackName)) return SLASH_ARC_STYLE_TABLE.combo;
  return SLASH_ARC_STYLE_TABLE.default;
}

export const GROUND_SLAM_VFX_CONFIG = Object.freeze({
  dustPoolSize: 4,
  debrisPoolSize: 4,
  shockwavePoolSize: 4,
  decalPoolSize: 4,
});

export const ESTUS_HEAL_VFX_CONFIG = Object.freeze({
  poolSize: 2,
  lightDuration: 0.55,
  lightPeakIntensity: 3.6,
  lightColor: 0xffaa33,
  lightDistance: 6.5,
  lightDecay: 2.0,
});
