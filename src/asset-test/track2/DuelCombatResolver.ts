import * as THREE from 'three';
import type { PlayerCharacter } from '../../entities/PlayerCharacter';
import type { BossCharacter } from '../../entities/BossCharacter';
import {
  WeaponCollisionSystem,
  SweptBladeTracker,
} from '../../combat/WeaponCollisionSystem';

const _duelPlayerBaseScratch = new THREE.Vector3();
const _duelPlayerTipScratch = new THREE.Vector3();
const _duelBossBaseScratch = new THREE.Vector3();
const _duelBossTipScratch = new THREE.Vector3();

export class DuelCombatResolver {
  private static readonly playerBladeTracker = new SweptBladeTracker();
  private static readonly bossBladeTracker = new SweptBladeTracker();

  public static lastBladeToPlayerDistance = 999;
  public static lastBladeToBossDistance = 999;

  public static resolve(
    player: PlayerCharacter | null,
    boss: BossCharacter | null,
    onCombatLog: (text: string) => void,
    onContact?: (point: THREE.Vector3) => void,
  ): void {
    if (!player || !boss) return;

    // 1. Player Weapon Segment & Hit Boss
    const playerBlade = player.getWeaponBladeSegment(_duelPlayerBaseScratch, _duelPlayerTipScratch);
    const bossCapsule = boss.getBodyCapsule();

    const playerCol = this.playerBladeTracker.testAgainstCapsule(playerBlade, bossCapsule);
    this.lastBladeToBossDistance = playerCol.distance;

    if (
      player.state === 'attack' &&
      player.attackPhase === 'active' &&
      player.currentAttack &&
      !player.hasHitCurrentSwing &&
      boss.state !== 'dead'
    ) {
      if (playerCol.hit) {
        player.hasHitCurrentSwing = true;
        boss.takeDamage(player.currentAttack.damage, player.currentAttack.poiseDamage);
        if (playerCol.contactPoint) onContact?.(playerCol.contactPoint);
        onCombatLog(
          `[HIT] WEAPON HIT BOSS! DMG: ${player.currentAttack.damage} (Blade Dist: ${playerCol.distance.toFixed(2)}m) | Boss HP: ${Math.round(boss.hp)}`,
        );
      }
    }

    // 2. Boss Weapon Segment & Hit Player
    const isKick = boss.currentAttack?.animationClip === 'kick';
    const playerCapsule = player.getBodyCapsule();
    let bossCol;

    if (isKick) {
      this.bossBladeTracker.reset();
      const footPos = boss.getFootLocation();
      bossCol = WeaponCollisionSystem.testSphereToBody(footPos, 0.35, playerCapsule);
    } else {
      const bossBlade = boss.getWeaponBladeSegment(_duelBossBaseScratch, _duelBossTipScratch);
      bossCol = this.bossBladeTracker.testAgainstCapsule(bossBlade, playerCapsule);
    }
    this.lastBladeToPlayerDistance = bossCol.distance;

    if (
      (boss.state === 'active' || boss.isHitboxActive()) &&
      boss.currentAttack &&
      !boss.hasHitCurrentSwing &&
      player.state !== 'dead'
    ) {
      if (bossCol.hit) {
        boss.hasHitCurrentSwing = true;
        if (player.isInvulnerable) {
          onCombatLog(
            `[EVADED] WEAPON EVADED BY DODGE ROLL I-FRAMES! (Blade Dist: ${bossCol.distance.toFixed(2)}m)`,
          );
        } else {
          player.takeDamage(boss.currentAttack.damage, !!boss.currentAttack.isHeavy);
          if (bossCol.contactPoint) onContact?.(bossCol.contactPoint);
          onCombatLog(
            `[HIT] WEAPON HIT PLAYER! DMG: ${boss.currentAttack.damage} (Blade Dist: ${bossCol.distance.toFixed(2)}m) | Player HP: ${Math.round(player.hp)}`,
          );
        }
      }
    }
  }

  public static reset(): void {
    this.playerBladeTracker.reset();
    this.bossBladeTracker.reset();
    this.lastBladeToPlayerDistance = 999;
    this.lastBladeToBossDistance = 999;
  }
}
