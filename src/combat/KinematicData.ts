import { ATTACK_KINEMATIC_ACTIONS } from './kinematics/attacks.kinematic';
import { DODGE_CONFIG, DODGE_KINEMATIC_ACTIONS } from './kinematics/dodge.kinematic';
import { LOCOMOTION_KINEMATIC_ACTIONS } from './kinematics/locomotion.kinematic';
import type { KinematicActionConfig } from './kinematics/types';

export type {
  KinematicPhaseType,
  KinematicPhase,
  KinematicHitboxConfig,
  KinematicVFXConfig,
  RootMotionCurveKind,
  KinematicAudioConfig,
  KinematicActionConfig,
} from './kinematics/types';
export { DODGE_CONFIG };

export const KINEMATIC_ACTIONS: Record<string, KinematicActionConfig> = {
  ...ATTACK_KINEMATIC_ACTIONS,
  ...LOCOMOTION_KINEMATIC_ACTIONS,
  ...DODGE_KINEMATIC_ACTIONS,
};

// Compatibility aliases
KINEMATIC_ACTIONS.walking = KINEMATIC_ACTIONS.walk;

// Pre-indexed Map + flat list for O(1) exact lookup and zero-allocation fuzzy fallback
const KINEMATIC_ACTION_MAP = new Map<string, KinematicActionConfig>();
const KINEMATIC_ACTION_ENTRIES: Array<{ idLower: string; fileLower: string; cfg: KinematicActionConfig }> = [];

for (const [id, cfg] of Object.entries(KINEMATIC_ACTIONS)) {
  const idLower = id.toLowerCase();
  KINEMATIC_ACTION_MAP.set(id, cfg);
  KINEMATIC_ACTION_MAP.set(idLower, cfg);
  KINEMATIC_ACTION_ENTRIES.push({ idLower, fileLower: cfg.fileName.toLowerCase(), cfg });
}

export function toFrame(timeInSeconds: number, fps = 60): number {
  return Math.max(1, Math.floor(timeInSeconds * fps) + 1);
}

export function toTime(frame: number, fps = 60): number {
  return (frame - 1) / fps;
}

/**
 * Retrieves the kinematic frame data configuration for a given animation clip identifier
 * using O(1) Map lookup with zero-allocation fuzzy fallback.
 */
export function getKinematicAction(clipName: string): KinematicActionConfig | undefined {
  const exact = KINEMATIC_ACTION_MAP.get(clipName);
  if (exact) return exact;
  const lower = clipName.toLowerCase();
  const exactLower = KINEMATIC_ACTION_MAP.get(lower);
  if (exactLower) return exactLower;

  for (let i = 0; i < KINEMATIC_ACTION_ENTRIES.length; i++) {
    const entry = KINEMATIC_ACTION_ENTRIES[i];
    if (entry.fileLower.includes(lower) || lower.includes(entry.idLower)) {
      return entry.cfg;
    }
  }
  return undefined;
}
