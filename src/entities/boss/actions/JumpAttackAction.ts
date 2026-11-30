import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import {
  BOSS_JUMP_ATTACK_CONFIG,
  JUMP_ATTACK_COMBAT_CONFIG,
} from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS, type BossActionHost } from './IBossAction';

/**
 * State+Strategy action for Leaping Wrath (Run -> Jump Attack) with dynamic
 * landing distance adaptation and capped airborne yaw micro-steering.
 */
export class JumpAttackAction extends BaseBossMeleeAction {
  private airSteerAccumRad = 0;

  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(JUMP_ATTACK_COMBAT_CONFIG, fullBodyExemptClips);
  }

  public override enter(host: BossActionHost, attack: AttackDefinition | null): void {
    super.enter(host, attack);
    this.airSteerAccumRad = 0;
  }

  public override exit(host: BossActionHost): void {
    this.airSteerAccumRad = 0;
    super.exit(host);
  }

  protected override onWindup(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3,
    _attack: AttackDefinition,
  ): void {
    const b = host.boss;
    const kc = b.kinematicController;
    const frame = kc ? kc.currentFrame : Math.floor(this.timer * 60) + 1;
    const jumpCfg = BOSS_JUMP_ATTACK_CONFIG;

    if (host.adaptJumpDistanceToTarget && frame <= jumpCfg.airSteerEndFrame) {
      const dist = b.distanceTo(playerPos);
      kc?.setJumpTargetDistance?.(dist - jumpCfg.landingOffsetFromTarget);
    }

    if (frame >= jumpCfg.airSteerStartFrame && frame <= jumpCfg.airSteerEndFrame) {
      const dx = playerPos.x - b.group.position.x;
      const dz = playerPos.z - b.group.position.z;
      const targetAngle = Math.atan2(-dx, -dz);
      let diff = targetAngle - b.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const maxBudget = THREE.MathUtils.degToRad(jumpCfg.airMaxSteerDeg);
      const remainingBudget = Math.max(0, maxBudget - Math.abs(this.airSteerAccumRad));
      if (remainingBudget > 1e-4 && Math.abs(diff) > 0.01) {
        const maxRate = THREE.MathUtils.degToRad(jumpCfg.airTurnRateDegPerSec);
        const stepMag = Math.min(Math.abs(diff), maxRate * dt, remainingBudget);
        const step = Math.sign(diff) * stepMag;
        b.group.rotation.y += step;
        this.airSteerAccumRad += step;
      }
    }
  }
}
