export * from './types';
export { LIGHT_SLASH_CONFIG } from './lightSlash.config';
export { DOWNWARD_CLEAVE_CONFIG } from './downwardCleave.config';
export { SLASH_COMBO_CONFIG } from './slashCombo.config';
export { SPIN_MAELSTROM_CONFIG } from './spinMaelstrom.config';
export { SPARTAN_KICK_CONFIG } from './spartanKick.config';
export {
  BOSS_SLIDE_ATTACK_CONFIG,
  SLIDE_ATTACK_COMBAT_CONFIG,
} from './slideAttack.config';
export {
  BOSS_JUMP_ATTACK_CONFIG,
  JUMP_ATTACK_COMBAT_CONFIG,
} from './jumpAttack.config';
export {
  BOSS_PHASE2_ROAR_CONFIG,
  BOSS_ROAR_VFX_CONFIG,
} from './phase2Roar.config';
export { BOSS_REPOSITION_DODGE_CONFIG } from './repositionDodge.config';

import { DOWNWARD_CLEAVE_CONFIG } from './downwardCleave.config';
import { JUMP_ATTACK_COMBAT_CONFIG } from './jumpAttack.config';
import { LIGHT_SLASH_CONFIG } from './lightSlash.config';
import { SLASH_COMBO_CONFIG } from './slashCombo.config';
import { SLIDE_ATTACK_COMBAT_CONFIG } from './slideAttack.config';
import { SPARTAN_KICK_CONFIG } from './spartanKick.config';
import { SPIN_MAELSTROM_CONFIG } from './spinMaelstrom.config';
import type { BossMeleeActionConfig, BossMeleeActionId } from './types';

export const BOSS_MELEE_ACTION_CONFIGS: Readonly<
  Record<BossMeleeActionId, BossMeleeActionConfig>
> = Object.freeze({
  light: LIGHT_SLASH_CONFIG,
  downward: DOWNWARD_CLEAVE_CONFIG,
  combo: SLASH_COMBO_CONFIG,
  jump: JUMP_ATTACK_COMBAT_CONFIG,
  spin360: SPIN_MAELSTROM_CONFIG,
  kick: SPARTAN_KICK_CONFIG,
  slide: SLIDE_ATTACK_COMBAT_CONFIG,
});
