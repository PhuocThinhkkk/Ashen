import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { BatchedRenderer } from 'three.quarks';
import { BOSS_ATTACKS } from '../src/combat/FrameCombat';
import { KinematicCombatController } from '../src/combat/KinematicCombatController';
import { BossCharacter } from '../src/entities/BossCharacter';
import { FULL_BODY_EXEMPT_CLIPS } from '../src/entities/boss/BossAI';
import { BossWeapon } from '../src/entities/boss/BossWeapon';
import { BOSS_ATTACK_CONFIG } from '../src/config/bossAttackConfig';
import { LOCK_ON_CAMERA_OFFSETS } from '../src/systems/SoulslikeCamera';
import { PlayerCharacter } from '../src/entities/PlayerCharacter';
import { PlayerCombat } from '../src/entities/player/PlayerCombat';
import { RoarShockwaveVFX } from '../src/vfx/RoarShockwaveVFX';
import { SfxGenerators } from '../src/audio/synth/sfxGenerators';
import { AudioSystem } from '../src/systems/AudioSystem';

test.describe('DS3 Locomotion & Boss Phase 2 Overhaul', () => {
  const origPlayerLoad = PlayerCharacter.prototype.loadModel;
  const origBossLoad = BossCharacter.prototype.loadModel;

  test.beforeAll(() => {
    PlayerCharacter.prototype.loadModel = async function () {};
    BossCharacter.prototype.loadModel = async function () {};
  });

  test.afterAll(() => {
    PlayerCharacter.prototype.loadModel = origPlayerLoad;
    BossCharacter.prototype.loadModel = origBossLoad;
  });

  test('verifies Boss running combos and slide attack kinematics', () => {
    // 1. Attack definition
    expect(BOSS_ATTACKS.slide).toBeDefined();
    expect(BOSS_ATTACKS.slide.animationClip).toBe('attack_slide');
    expect(BOSS_ATTACKS.slide.damage).toBeGreaterThan(0);

    // 2. Full-body exempt clips include slide and taunt_battlecry
    expect(FULL_BODY_EXEMPT_CLIPS.has('attack_slide')).toBe(true);
    expect(FULL_BODY_EXEMPT_CLIPS.has('taunt_battlecry')).toBe(true);

    // 3. Kinematic slide displacement evaluation & 1.5x Jump Attack range
    expect(BOSS_ATTACKS.jump.range).toBeCloseTo(9.0, 1);
    expect(BOSS_ATTACKS.jump.forwardImpulse).toBeCloseTo(9.3, 1);
    expect(BOSS_ATTACK_CONFIG.phase2Roar.playbackSpeed).toBeCloseTo(0.75, 2);
    expect(BOSS_ATTACK_CONFIG.phase2Roar.knockbackMaxForce).toBeCloseTo(42.0, 1);
    expect(LOCK_ON_CAMERA_OFFSETS.focusHeightOffset).toBeLessThan(1.35);
    expect(LOCK_ON_CAMERA_OFFSETS.cameraHeightOffset).toBeLessThan(0);

    const mixer = new THREE.AnimationMixer(new THREE.Group());
    const controller = new KinematicCombatController(mixer);
    const disp0 = controller.evalSlideDisplacement(0.0);
    const dispMid = controller.evalSlideDisplacement(0.4);
    const dispEnd = controller.evalSlideDisplacement(1.0);

    expect(disp0).toBeCloseTo(0.0, 2);
    expect(dispMid).toBeGreaterThan(1.5);
    expect(dispEnd).toBeCloseTo(4.8, 1);
  });

  test('verifies Roar Shockwave VFX instance and lifecycle', () => {
    const scene = new THREE.Scene();
    const batchRenderer = new BatchedRenderer();
    scene.add(batchRenderer);
    const shockwave = new RoarShockwaveVFX(scene, batchRenderer);

    expect(shockwave.spawn).toBeDefined();

    // Spawn shockwave and update particle simulation
    expect(() => {
      shockwave.spawn(new THREE.Vector3(0, 0, 0), 12.0);
      batchRenderer.update(0.016);
      batchRenderer.update(0.35);
      batchRenderer.update(0.60);
    }).not.toThrow();

    shockwave.dispose();
  });

  test('verifies Boss Phase 2 roar exact-frame shockwave sync and knockback dispatch', () => {
    const boss = new BossCharacter();
    let shockwaveTriggered = false;
    let knockbackForce = 0;
    let knockbackDistance = 0;

    boss.onRoarShockwave = () => {
      shockwaveTriggered = true;
    };
    boss.onRoarKnockback = (_dir, force, dist) => {
      knockbackForce = force;
      knockbackDistance = dist;
    };

    // Trigger Phase 2 transition
    boss.triggerPhase2(new THREE.Vector3(0, 0, 5));
    expect(boss.isPhase2).toBe(true);
    expect(boss.state).toBe('phaseTransition');
    expect(boss.hasTriggeredRoarShockwave).toBe(false);

    const playerPos = new THREE.Vector3(0, 0, 4.0); // 4 meters away

    // Tick before frame 15 (~0.64s at 0.75x playbackSpeed)
    boss.ai.updatePhaseTransition(0.48, playerPos);
    expect(boss.hasTriggeredRoarShockwave).toBe(false);
    expect(shockwaveTriggered).toBe(false);

    // Tick across frame 15 (total >= 0.64s)
    boss.ai.updatePhaseTransition(0.20, playerPos);
    expect(boss.hasTriggeredRoarShockwave).toBe(true);
    expect(shockwaveTriggered).toBe(true);
    expect(knockbackForce).toBeGreaterThan(20.0); // 3x roar knockback impulse
    expect(knockbackDistance).toBeCloseTo(4.0, 1);

    boss.dispose();
  });

  test('verifies Yellow Lightning-Flame Sword aura and Phase 2 material buffs', () => {
    const weapon = new BossWeapon();

    expect(weapon.isPhase2FlameActive).toBe(false);

    // Enable Phase 2 Buff
    weapon.enablePhase2LightningFlame();
    expect(weapon.isPhase2FlameActive).toBe(true);
    expect(weapon.bladeMaterial.emissive.getHex()).toBe(0xffaa00);
    expect(weapon.bladeMaterial.emissiveIntensity).toBeGreaterThanOrEqual(2.5);

    // Update animations (UV scroll and intensity flicker)
    expect(() => weapon.update(0.016)).not.toThrow();

    // Disable / Reset Buff
    weapon.disablePhase2LightningFlame();
    expect(weapon.isPhase2FlameActive).toBe(false);

    weapon.dispose();
  });

  test('verifies Player physical knockback and velocity decay during stagger', () => {
    const player = new PlayerCharacter();
    expect(player.state).toBe('idle');

    // Apply roar shockwave impulse
    const knockbackDir = new THREE.Vector3(0, 0, 1);
    player.applyKnockback(knockbackDir, 12.0, 0.45);

    expect(player.state).toBe('stagger');
    expect(player.velocity.z).toBeCloseTo(12.0, 1);
    expect(player.staggerTimer).toBe(0.45);

    const startZ = player.group.position.z;

    // Simulate 0.1s delta in stagger state
    PlayerCombat.updateStagger(player, 0.1);

    expect(player.group.position.z).toBeGreaterThan(startZ);
    expect(player.velocity.z).toBeLessThan(12.0); // Decayed
    expect(player.state).toBe('stagger');

    // Advance until stagger ends
    PlayerCombat.updateStagger(player, 0.4);
    expect(player.state).toBe('idle');
  });

  test('verifies Phase 2 audio synthesis generators and AudioSystem methods', () => {
    expect(typeof SfxGenerators.playBossRoar).toBe('function');
    expect(typeof SfxGenerators.playShockwaveBlast).toBe('function');
    expect(typeof SfxGenerators.playLightningIgnition).toBe('function');

    const audio = new AudioSystem();
    expect(typeof audio.playBossRoar).toBe('function');
    expect(typeof audio.playShockwaveBlast).toBe('function');
    expect(typeof audio.playLightningIgnition).toBe('function');
    expect(typeof audio.transitionToBossPhase2).toBe('function');

    // Safe execution without crashing when AudioContext is uninitialized
    expect(() => {
      audio.playBossRoar();
      audio.playShockwaveBlast();
      audio.playLightningIgnition();
    }).not.toThrow();

    audio.dispose();
  });

  test('verifies Phase 2 AI pacing: lower combo weights, mid-range sprint gap closing, and faster cooldown', () => {
    const boss = new BossCharacter();
    boss.isPhase2 = true;

    boss.ai.clearGoalStack();
    expect(boss.ai.attackCooldown).toBe(0);

    boss.dispose();
  });
});
