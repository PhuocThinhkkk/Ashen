import * as THREE from 'three';
import { checkAttackHit } from '../combat/HitDetection';
import { WeaponCollisionSystem, type WeaponBladeSegment } from '../combat/WeaponCollisionSystem';
import { BOSS_ATTACKS } from '../combat/FrameCombat';
import { BOSS_CONFIG } from '../entities/boss/BossAI';
import type { PlayerCharacter } from '../entities/PlayerCharacter';
import type { BossCharacter } from '../entities/BossCharacter';
import type { RemotePlayerProxy } from '../network/RemotePlayerProxy';
import type { NetworkManager } from '../network/NetworkManager';
import type { VFXSystem } from '../systems/VFXSystem';
import type { AudioSystem } from '../systems/AudioSystem';
import type { Hud } from '../systems/Hud';
import type { SoulslikeCamera } from '../systems/SoulslikeCamera';
import type { SettingsManager } from '../systems/SettingsManager';
import type { PerformanceProfiler } from '../systems/PerformanceProfiler';
import { forwardFromYawXZ } from '../math/SpatialMath';

export interface CollisionResolverContext {
  player: PlayerCharacter;
  boss: BossCharacter;
  remotePlayer: RemotePlayerProxy | null;
  isMultiplayerDuel: boolean;
  opponentSessionId: string;
  network: NetworkManager;
  vfx: VFXSystem;
  audio: AudioSystem;
  hud: Hud;
  cameraRig: SoulslikeCamera;
  settingsManager: SettingsManager;
  profiler: PerformanceProfiler;
  projectToScreen: (worldPos: THREE.Vector3, heightOffset?: number) => THREE.Vector2;
  setHitstop: (time: number) => void;
}

let hasPrevPlayerSegment = false;
let hasPrevBossSegment = false;
const prevPlayerBladeSegment: WeaponBladeSegment = {
  base: new THREE.Vector3(),
  tip: new THREE.Vector3(),
  radius: 0.36,
};
const prevBossBladeSegment: WeaponBladeSegment = {
  base: new THREE.Vector3(),
  tip: new THREE.Vector3(),
  radius: 0.36,
};

const _scratchToTarget = new THREE.Vector3();
const _scratchHitPoint = new THREE.Vector3();
const _scratchHitDir = new THREE.Vector3();
const _scratchPlayerSegBase = new THREE.Vector3();
const _scratchPlayerSegTip = new THREE.Vector3();
const _noFallbackHit = Object.freeze({
  hit: false,
  damage: 0,
  poiseDamage: 0,
  isHeavy: false,
  contactPoint: undefined as THREE.Vector3 | undefined,
});

function copyBladeSegment(dest: WeaponBladeSegment, src: WeaponBladeSegment): void {
  dest.base.copy(src.base);
  dest.tip.copy(src.tip);
  dest.radius = src.radius;
}

/**
 * [Purpose]: Evaluates hitbox-to-hurtbox intersections between player and enemies, dispatching damage, VFX, and audio.
 * @condition Called during the 60Hz simulation loop after entity kinematic and state updates.
 * @param ctx Context object containing combat entities, systems (VFX/audio), and screen projection helpers.
 * @returns Mutates entity HP, combat hit states, hitstop timers, and triggers particle effects.
 */
export function resolveCombatCollisions(ctx: CollisionResolverContext): void {
  const {
    player,
    boss,
    remotePlayer,
    isMultiplayerDuel,
    opponentSessionId,
    network,
    vfx,
    audio,
    hud,
    cameraRig,
    settingsManager,
    profiler,
    projectToScreen,
    setHitstop,
  } = ctx;

  // 1. Multiplayer Duel Collisions
  if (isMultiplayerDuel && remotePlayer && remotePlayer.hp > 0) {
    const playerHitboxActive = player.isHitboxActive();
    if (
      player.state === 'attack' &&
      (player.attackPhase === 'active' || playerHitboxActive) &&
      player.currentAttack &&
      !player.hasHitCurrentSwing
    ) {
      const hit = checkAttackHit(
        player.group.position,
        player.group.rotation.y,
        player.currentAttack,
        remotePlayer.group.position,
        remotePlayer.radius,
        remotePlayer.isInvulnerable,
      );

      if (hit.hit) {
        player.hasHitCurrentSwing = true;
        const hitPoint = hit.contactPoint || player.getHitboxWorldPosition();
        forwardFromYawXZ(player.group.rotation.y, _scratchHitDir);
        _scratchHitDir.y = 0.25;
        _scratchHitDir.normalize();

        network.sendCombatHit({
          targetSessionId: opponentSessionId,
          damage: hit.damage,
          isHeavy: hit.isHeavy,
          hitPoint: { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
          hitDir: { x: _scratchHitDir.x, y: _scratchHitDir.y, z: _scratchHitDir.z },
        });

        vfx.spawnBloodBurst(hitPoint, _scratchHitDir, hit.isHeavy);
        audio.hitConfirm(hit.isHeavy);
        audio.damageTaken(hit.isHeavy, true);

        if (settingsManager.data.vfx.cameraShake) {
          cameraRig.addShake(hit.isHeavy ? 0.32 : 0.16);
        }
        setHitstop(0.05);
      }
    }
    return;
  }

  // 2. Player Attack Hits Boss
  const playerHitboxActive = player.isHitboxActive();
  if (!playerHitboxActive) {
    hasPrevPlayerSegment = false;
  }
  if (
    (player.state === 'attack' || player.isAirborneAttack) &&
    playerHitboxActive &&
    player.currentAttack &&
    !player.hasHitCurrentSwing &&
    boss.state !== 'dead'
  ) {
    const currBlade = player.getWeaponBladeSegment(_scratchPlayerSegBase, _scratchPlayerSegTip);
    const bossCapsule = boss.getBodyCapsule();
    const swept = WeaponCollisionSystem.testSweptBladeToBody(
      currBlade,
      hasPrevPlayerSegment ? prevPlayerBladeSegment : null,
      bossCapsule,
    );
    copyBladeSegment(prevPlayerBladeSegment, currBlade);
    hasPrevPlayerSegment = true;

    // Fallback horizontal check only if sword mesh isn't mounted on hand bone
    const fallbackHit = !player.swordObject
      ? checkAttackHit(
          player.group.position,
          player.group.rotation.y,
          player.currentAttack,
          boss.group.position,
          boss.radius,
          false,
        )
      : _noFallbackHit;

    const didHit = swept.hit || fallbackHit.hit;
    const hitDamage = player.currentAttack.damage;
    const hitPoiseDamage = player.currentAttack.poiseDamage;
    const hitIsHeavy = !!player.currentAttack.isHeavy;

    if (didHit) {
      boss.takeDamage(hitDamage, hitPoiseDamage);
      player.hasHitCurrentSwing = true;

      // Visual & Audio Feedback
      const screenPos = projectToScreen(boss.group.position, 1.5);
      hud.spawnDamageNumber(hitDamage, screenPos.x, screenPos.y, false);

      // Combat VFX: Minimal Elden Ring blade-slash blood spit right on target surface
      _scratchToTarget.subVectors(boss.group.position, player.group.position);
      _scratchToTarget.y = 0;
      if (swept.contactPoint) {
        _scratchHitPoint.copy(swept.contactPoint);
      } else if (_scratchToTarget.lengthSq() > 0.0001) {
        _scratchToTarget.normalize();
        _scratchHitPoint.copy(boss.group.position).addScaledVector(_scratchToTarget, -boss.radius * 0.75);
        _scratchHitPoint.y = boss.group.position.y + 1.15;
      } else if (fallbackHit.contactPoint) {
        _scratchHitPoint.copy(fallbackHit.contactPoint);
      } else {
        _scratchHitPoint.set(boss.group.position.x, boss.group.position.y + 1.15, boss.group.position.z);
      }

      const fwdAngle = player.group.rotation.y;
      _scratchHitDir
        .set(
          Math.cos(fwdAngle) * 0.75 - Math.sin(fwdAngle) * 0.35,
          0.15,
          -Math.sin(fwdAngle) * 0.75 - Math.cos(fwdAngle) * 0.35,
        )
        .normalize();

      vfx.spawnBloodBurst(_scratchHitPoint, _scratchHitDir, hitIsHeavy);
      profiler.markCombatEvent('PLAYER_HIT_BOSS', { damage: hitDamage, isHeavy: hitIsHeavy });

      audio.hitConfirm(hitIsHeavy);
      audio.damageTaken(hitIsHeavy, true);

      if (settingsManager.data.vfx.cameraShake) {
        cameraRig.addShake(hitIsHeavy ? 0.32 : 0.16);
      }

      if (hitIsHeavy) {
        setHitstop(0.05);
      }

      if ((boss.state as string) === 'dead') {
        audio.victoryStinger();
        audio.stopBossMusic(2.0);
        cameraRig.setLockedTarget(null);
      } else if (boss.state === 'stagger') {
        audio.staggerClang();
      }
    }
  }

  // 3. Boss Attack Hits Player
  const bossHitboxActive = boss.isHitboxActive();
  if (!bossHitboxActive) {
    hasPrevBossSegment = false;
  }
  if (
    bossHitboxActive &&
    boss.currentAttack &&
    !boss.hasHitCurrentSwing &&
    player.state !== 'dead'
  ) {
    const isKick = boss.currentAttack.animationClip === 'kick';
    const playerCapsule = player.getBodyCapsule();
    let sweptHit = false;
    let sweptContact: THREE.Vector3 | undefined;

    if (isKick) {
      const footPos = boss.getFootLocation();
      const footRes = WeaponCollisionSystem.testSphereToBody(footPos, 0.56, playerCapsule);
      sweptHit = footRes.hit;
      sweptContact = footRes.contactPoint;
    } else {
      const currBossBlade = boss.getWeaponBladeSegment();
      const bladeRes = WeaponCollisionSystem.testSweptBladeToBody(
        currBossBlade,
        hasPrevBossSegment ? prevBossBladeSegment : null,
        playerCapsule,
      );
      copyBladeSegment(prevBossBladeSegment, currBossBlade);
      hasPrevBossSegment = true;
      sweptHit = bladeRes.hit;
      sweptContact = bladeRes.contactPoint;
    }

    if (sweptHit && !player.isInvulnerable) {
      const dmg = boss.currentAttack.damage;
      const isHeavy = !!boss.currentAttack.isHeavy;
      const damageDealt = player.takeDamage(dmg, isHeavy);
      boss.hasHitCurrentSwing = true;

      if (damageDealt) {
        const screenPos = projectToScreen(player.group.position, 1.2);
        hud.spawnDamageNumber(dmg, screenPos.x, screenPos.y, true);

        // Combat VFX: Minimal Elden Ring blade-slash blood spit right on player surface
        _scratchToTarget.subVectors(player.group.position, boss.group.position);
        _scratchToTarget.y = 0;
        if (sweptContact) {
          _scratchHitPoint.copy(sweptContact);
        } else if (_scratchToTarget.lengthSq() > 0.0001) {
          _scratchToTarget.normalize();
          _scratchHitPoint.copy(player.group.position).addScaledVector(_scratchToTarget, -player.radius * 0.75);
          _scratchHitPoint.y = player.group.position.y + 1.10;
        } else {
          _scratchHitPoint.set(player.group.position.x, player.group.position.y + 1.10, player.group.position.z);
        }

        const fwdAngle = boss.group.rotation.y;
        _scratchHitDir
          .set(
            -Math.cos(fwdAngle) * 0.75 - Math.sin(fwdAngle) * 0.35,
            0.15,
            Math.sin(fwdAngle) * 0.75 - Math.cos(fwdAngle) * 0.35,
          )
          .normalize();

        vfx.spawnBloodBurst(_scratchHitPoint, _scratchHitDir, true);
        profiler.markCombatEvent('BOSS_HIT_PLAYER', { damage: dmg });

        audio.hitConfirm(true);
        audio.damageTaken(true, false);

        if (settingsManager.data.vfx.cameraShake) {
          cameraRig.addShake(0.42);
        }
        setHitstop(0.06);

        if ((player.state as string) === 'dead') {
          audio.deathStinger();
          audio.stopBossMusic(1.5);
        }
      }
    }
  }
}

/**
 * Resolves ground-slam AoE damage when Malakhor's jump slam strikes the arena floor.
 * Respects player roll i-frames, vertical jump clearance, and boss.hasHitCurrentSwing (no double hit).
 */
export function resolveGroundSlamAoe(
  ctx: CollisionResolverContext,
  slamPos: THREE.Vector3,
  aoeRadius = BOSS_CONFIG.jumpSlamAoeRadius,
): boolean {
  const { player, boss, vfx, audio, hud, cameraRig, settingsManager, profiler, projectToScreen, setHitstop } = ctx;
  if (boss.hasHitCurrentSwing || player.state === 'dead' || player.isInvulnerable) {
    return false;
  }

  const dx = player.group.position.x - slamPos.x;
  const dz = player.group.position.z - slamPos.z;
  const horizDist = Math.hypot(dx, dz) - player.radius;
  const withinRadius = horizDist <= aoeRadius;
  const withinHeight = player.group.position.y < 1.35;

  if (!withinRadius || !withinHeight) {
    return false;
  }

  const dmg = Math.round(BOSS_ATTACKS.jump.damage * 0.8);
  const damageDealt = player.takeDamage(dmg, true);
  boss.hasHitCurrentSwing = true;

  if (!damageDealt) return false;

  const screenPos = projectToScreen(player.group.position, 1.2);
  hud.spawnDamageNumber(dmg, screenPos.x, screenPos.y, true);

  _scratchHitPoint.set(
    player.group.position.x,
    player.group.position.y + 0.8,
    player.group.position.z,
  );
  _scratchHitDir.set(dx, 0.5, dz);
  if (_scratchHitDir.lengthSq() < 1e-4) _scratchHitDir.set(0, 0.5, 1);
  _scratchHitDir.normalize();

  vfx.spawnBloodBurst(_scratchHitPoint, _scratchHitDir, true);
  profiler.markCombatEvent('BOSS_GROUND_SLAM_HIT', { damage: dmg, dist: horizDist });

  audio.hitConfirm(true);
  audio.damageTaken(true, false);

  if (settingsManager.data.vfx.cameraShake) {
    cameraRig.addShake(0.45);
  }
  setHitstop(0.06);

  if ((player.state as string) === 'dead') {
    audio.deathStinger();
    audio.stopBossMusic(1.5);
  }
  return true;
}
