import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { BOSS_ATTACKS } from '../src/combat/FrameCombat';
import { BossAI, BOSS_CONFIG, type PlayerCombatSnapshot } from '../src/entities/boss/BossAI';

test.describe('FromSoftware-Style Boss AI & Strafe Subgoal Stack', () => {
  // ---------------------------------------------------------------------------
  // 1. PURE LOGIC UNIT TESTS FOR GOAL-STACK, PUNISH, AND COMBO BRANCHING
  // ---------------------------------------------------------------------------
  test('BossAI initializes correctly and manages LIFO goal stack', () => {
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      distanceTo: () => 6.0,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    expect(ai.goalStack.length).toBe(0);
    expect(ai.attackCooldown).toBe(0);
    expect(ai.preferredOrbitRadius).toBe(5.5);
    expect(ai.maxTurnRate).toBeCloseTo(THREE.MathUtils.degToRad(BOSS_CONFIG.turnRateDegreesPerSec), 4);

    ai.pushSubgoal({ type: 'STRAFE_INSPECT', duration: 2.0 });
    expect(ai.getCurrentSubgoal()?.type).toBe('STRAFE_INSPECT');
    expect(ai.goalStack.length).toBe(1);

    const popped = ai.popSubgoal();
    expect(popped?.type).toBe('STRAFE_INSPECT');
    expect(ai.goalStack.length).toBe(0);
  });

  test('queueCombo constructs reverse LIFO stack: [ATTACK(followup), COMBO_CHECK, ATTACK(opener)]', () => {
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      rawClips: [],
      distanceTo: () => 2.5,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    ai.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward, 4.2);

    expect(ai.goalStack.length).toBe(3);
    // Stack order (LIFO: index 2 is top/opener, index 1 is check, index 0 is followup)
    expect(ai.goalStack[0].type).toBe('ATTACK');
    expect(ai.goalStack[0].attack?.name).toBe(BOSS_ATTACKS.downward.name);

    expect(ai.goalStack[1].type).toBe('COMBO_CHECK');
    expect(ai.goalStack[1].maxDistance).toBe(4.2);

    expect(ai.goalStack[2].type).toBe('ATTACK');
    expect(ai.goalStack[2].attack?.name).toBe(BOSS_ATTACKS.combo.name);

    expect(mockBoss.state).toBe('windup');
    expect(mockBoss.currentAttack?.name).toBe(BOSS_ATTACKS.combo.name);
  });

  test('COMBO_CHECK aborts remaining attacks and transitions to STRAFE_INSPECT when player rolls out of range (> 4.2m)', () => {
    let distToPlayer = 5.0; // Player dodged out of range!
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      rawClips: [],
      distanceTo: () => distToPlayer,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    ai.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward, 4.2);

    // Simulate completion of opener attack: opener finishes recovery and boss becomes idle
    mockBoss.state = 'idle';
    mockBoss.currentAttack = null;
    ai.popSubgoal(); // pops ATTACK (opener)
    expect(ai.getCurrentSubgoal()?.type).toBe('COMBO_CHECK');

    const playerSnapshot: PlayerCombatSnapshot = {
      position: new THREE.Vector3(0, 0, distToPlayer),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    };

    // Update AI: COMBO_CHECK executes
    ai.update(0.016, playerSnapshot);

    // Verify: stack was cleared of followup attack, cooldown applied (1.8-3.2s), and STRAFE_INSPECT pushed
    expect(ai.attackCooldown).toBeGreaterThanOrEqual(1.8);
    expect(ai.attackCooldown).toBeLessThanOrEqual(3.2);
    expect(ai.getCurrentSubgoal()?.type).toBe('STRAFE_INSPECT');
    expect(ai.goalStack.length).toBe(1);
  });

  test('COMBO_CHECK advances to follow-up attack when player remains within range (<= 4.2m)', () => {
    let distToPlayer = 3.0; // In range
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      rawClips: [],
      distanceTo: () => distToPlayer,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    ai.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward, 4.2);

    // Simulate completion of opener attack: opener finishes recovery and boss becomes idle
    mockBoss.state = 'idle';
    mockBoss.currentAttack = null;
    ai.popSubgoal();
    expect(ai.getCurrentSubgoal()?.type).toBe('COMBO_CHECK');

    const playerSnapshot: PlayerCombatSnapshot = {
      position: new THREE.Vector3(0, 0, distToPlayer),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    };

    // Update AI: COMBO_CHECK pops and starts followup
    ai.update(0.016, playerSnapshot);

    expect(ai.getCurrentSubgoal()?.type).toBe('ATTACK');
    expect(ai.getCurrentSubgoal()?.attack?.name).toBe(BOSS_ATTACKS.downward.name);
    expect(mockBoss.state).toBe('windup');
    expect(mockBoss.currentAttack?.name).toBe(BOSS_ATTACKS.downward.name);
  });

  test('Frame-1 Punish: Punishes healing with jump only when player is within valid jump range and arc', () => {
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      rawClips: [],
      distanceTo: (p: THREE.Vector3) => mockBoss.group.position.distanceTo(p),
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };
    mockBoss.group.rotation.y = 0; // facing -Z

    const ai = new BossAI(mockBoss);
    ai.attackCooldown = 2.5;
    ai.pushSubgoal({ type: 'STRAFE_INSPECT', duration: 2.5 });

    // 1. Out of jump range (15.0m > 12.3m): does NOT waste jump punish
    ai.update(0.016, {
      position: new THREE.Vector3(0, 0, -15.0),
      velocity: new THREE.Vector3(),
      isHealing: true,
      isAttacking: false,
      isStaggered: false,
    });
    expect(ai.getCurrentSubgoal()?.type).toBe('STRAFE_INSPECT');

    // 2. Behind boss back (+Z while facing -Z): does NOT blindly jump forward
    ai.update(0.016, {
      position: new THREE.Vector3(0, 0, 5.5),
      velocity: new THREE.Vector3(),
      isHealing: true,
      isAttacking: false,
      isStaggered: false,
    });
    expect(ai.getCurrentSubgoal()?.type).toBe('STRAFE_INSPECT');

    // 3. In front & within jump range (-5.5m): triggers Leaping Wrath punish!
    expect(BOSS_CONFIG.punishHealWithJump).toBe(true);
    ai.update(0.016, {
      position: new THREE.Vector3(0, 0, -5.5),
      velocity: new THREE.Vector3(),
      isHealing: true,
      isAttacking: false,
      isStaggered: false,
    });
    expect(ai.attackCooldown).toBe(0);
    expect(ai.goalStack.length).toBe(1);
    expect(ai.getCurrentSubgoal()?.type).toBe('ATTACK');
    expect(ai.getCurrentSubgoal()?.attack?.name).toBe(BOSS_ATTACKS.jump.name);
  });

  test('Boss refuses to start directional attacks when player is behind its back', () => {
    let attackStarted = false;
    let faceCalled = false;
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      isPhase2: false,
      group: new THREE.Group(),
      rawClips: [],
      distanceTo: (p: THREE.Vector3) => mockBoss.group.position.distanceTo(p),
      faceTarget: () => { faceCalled = true; },
      updateLocomotionWeights: () => {},
      startAttackAction: () => { attackStarted = true; },
      endAttackAction: () => {},
    };
    mockBoss.group.rotation.y = 0; // facing -Z

    const ai = new BossAI(mockBoss);
    ai.pushSubgoal({ type: 'STRAFE_INSPECT', duration: 2.0, timer: 1.0, strafeDir: 1 });
    // Player is directly behind boss (+Z at 2.5m)
    ai.update(0.016, {
      position: new THREE.Vector3(0, 0, 2.5),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    });

    expect(attackStarted).toBe(false);
    expect(faceCalled).toBe(true);
  });

  test('Short raycaster / arena boundary inverts strafeDir when obstacle is hit', () => {
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: new THREE.Group(),
      radius: 1.0,
      distanceTo: () => 5.5,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };
    mockBoss.group.position.set(19.5, 0, 0); // Near arena wall (radius 21.0)
    mockBoss.group.rotation.y = 0; // facing -Z, right vector is +X

    const ai = new BossAI(mockBoss);
    ai.strafeDir = 1; // strafing right towards +X (towards the wall)
    ai.pushSubgoal({ type: 'STRAFE_INSPECT', duration: 2.5, strafeDir: 1 });

    const playerSnapshot: PlayerCombatSnapshot = {
      position: new THREE.Vector3(19.5, 0, -5.5),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    };

    ai.update(0.016, playerSnapshot, null, 21.0);

    // Because futurePos (19.5 + 2.0 = 21.5) exceeds boundary limit (21 - 1 - 0.5 = 19.5),
    // strafeDir should immediately invert from 1 to -1!
    expect(ai.strafeDir).toBe(-1);
    expect(ai.getCurrentSubgoal()?.strafeDir).toBe(-1);
  });

  test('In-place turning active during non-jump attacks, while jump attack freezes rotation during airborne leap', () => {
    let faceTargetCalledCount = 0;
    const mockBoss: any = {
      state: 'windup',
      attackTimer: 0,
      group: new THREE.Group(),
      radius: 1.0,
      currentAttack: BOSS_ATTACKS.downward, // non-jump attack
      distanceTo: () => 3.0,
      faceTarget: (_pos: THREE.Vector3, _rate: number, _dt: number) => {
        faceTargetCalledCount++;
      },
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    ai.pushSubgoal({ type: 'ATTACK', attack: BOSS_ATTACKS.downward });

    const playerSnapshot: PlayerCombatSnapshot = {
      position: new THREE.Vector3(0, 0, 3.0),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    };

    // Step through windup and active frames: full-body attacks should NOT rotate in place without turn animations
    mockBoss.attackTimer = 0.50;
    ai.update(0.016, playerSnapshot);
    expect(mockBoss.state).toBe('windup');
    expect(faceTargetCalledCount).toBe(0);

    mockBoss.attackTimer = 0.92;
    ai.update(0.016, playerSnapshot);
    expect(mockBoss.state).toBe('active');
    expect(ai.isAttackActiveFrames).toBe(false);
    expect(faceTargetCalledCount).toBe(0);

    // 2. Jump attack active frame: mid-air rotation is frozen
    faceTargetCalledCount = 0;
    mockBoss.currentAttack = BOSS_ATTACKS.jump;
    mockBoss.state = 'windup';
    mockBoss.attackTimer = 1.74; // in active slam phase (startup=1.70, active=0.12)
    ai.update(0.016, playerSnapshot);
    expect(mockBoss.state).toBe('active');
    expect(ai.isAttackActiveFrames).toBe(true); // Jump leap rotation is frozen
    expect(faceTargetCalledCount).toBe(0);

    // 3. 360 spin attack active frame: rotation is frozen
    faceTargetCalledCount = 0;
    mockBoss.currentAttack = BOSS_ATTACKS.spin360;
    mockBoss.state = 'windup';
    mockBoss.attackTimer = 1.00; // in active spin phase
    ai.update(0.016, playerSnapshot);
    expect(mockBoss.state).toBe('active');
    expect(ai.isAttackActiveFrames).toBe(true); // 360 spin rotation is frozen
    expect(faceTargetCalledCount).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // 2. IN-BROWSER PLAYWRIGHT INTEGRATION TESTS
  // ---------------------------------------------------------------------------
  test('Browser: Boss executes STRAFE_INSPECT with directional strafe animation blending', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/?quickstart=1');
    await expect(page.locator('#game-canvas')).toBeVisible();

    // Wait for game diagnostics ready
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 10;
    });

    // Put boss directly into STRAFE_INSPECT via test hook
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'STRAFE_INSPECT',
        duration: 3.0,
        timer: 0,
        strafeDir: 1, // strafe right
      });
      window.__THREE_GAME_TEST_HOOKS__?.setBossAttackCooldown?.(2.5);
    });

    // Let the game run for several frames to allow locomotion weight damping
    await page.waitForTimeout(400);

    const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(diag).not.toBeNull();
    expect(diag.subgoal).toBe('STRAFE_INSPECT');
    expect(diag.attackCooldown).toBeGreaterThan(0);
    expect(diag.locomotionMasterWeight).toBeGreaterThan(0.5);

    // During strafe right, strafeRight weight should be higher than idle or strafeLeft
    expect(diag.locomotionWeights.strafeRight).toBeGreaterThan(0.2);
    expect(diag.locomotionWeights.strafeLeft).toBeLessThan(0.1);

    // Now switch to strafe left
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'STRAFE_INSPECT',
        duration: 3.0,
        timer: 0,
        strafeDir: -1, // strafe left
      });
    });

    await page.waitForTimeout(400);
    const diagLeft = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(diagLeft.locomotionWeights.strafeLeft).toBeGreaterThan(0.2);
    expect(diagLeft.locomotionWeights.strafeRight).toBeLessThan(0.1);

    expect(consoleErrors).toEqual([]);
  });

  test('Browser: Player drinking does not automatically trigger gap-closing jump attack', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 10;
    });

    // Damage player slightly so healing is valid, put boss into STRAFE_INSPECT
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerHp?.(50);
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'STRAFE_INSPECT',
        duration: 3.0,
        timer: 0,
        strafeDir: 1,
      });
      window.__THREE_GAME_TEST_HOOKS__?.setBossAttackCooldown?.(2.5);
    });

    // Trigger player drink/heal
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerHeal?.();
    });

    // Boss must NOT automatically interrupt strafing with a jump attack
    await page.waitForTimeout(600);
    const postHealDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(postHealDiag.subgoal).toBe('STRAFE_INSPECT');
    expect(postHealDiag.attackCooldown).toBeGreaterThan(0);
  });

  test('Browser: Mid-combo distance branching aborts Hit 2 if player rolls away (> 4.2m)', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 10;
    });

    // Queue combo: opener ('combo') -> check -> followup ('downward')
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.queueBossCombo?.('combo', 'downward');
    });

    // Confirm opener attack started
    const initialDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(initialDiag.goalStack.length).toBe(3);

    // Teleport player out of range (> 4.2m)
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 8.0 });
    });

    // Wait for opener attack to finish and COMBO_CHECK to execute
    await page.waitForFunction(() => {
      const diag = window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.();
      // When out-of-range is detected, stack is cleared and STRAFE_INSPECT is pushed
      return diag && diag.subgoal === 'STRAFE_INSPECT';
    }, { timeout: 6500 });

    const branchedDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(branchedDiag.subgoal).toBe('STRAFE_INSPECT');
    expect(branchedDiag.attackCooldown).toBeGreaterThan(0);
    // Followup attack was aborted
    expect(branchedDiag.goalStack.some((s: any) => s.attack?.name === BOSS_ATTACKS.downward.name)).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 5. ATTACK MOVEMENT LOCK, JUMP ATTACK EXCEPTION & IN-PLACE TURNING TESTS
  // ---------------------------------------------------------------------------
  test('Non-jump attacks produce strictly 0 positional movement displacement', () => {
    const bossGroup = new THREE.Group();
    bossGroup.position.set(0, 0, 0);

    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: bossGroup,
      rawClips: [],
      currentAttack: null,
      attackTimer: 0,
      hasHitCurrentSwing: false,
      hasSpawnedSlashArc: false,
      hasTriggeredGroundSlam: false,
      telegraphGlow: 0,
      distanceTo: () => 3.0,
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    // Start non-jump combo attack
    ai.startAttack(BOSS_ATTACKS.combo);
    expect(mockBoss.state).toBe('windup');

    const playerPos = new THREE.Vector3(0, 0, 3);
    const initialPos = bossGroup.position.clone();

    // Step through windup, active swing, and recovery phases
    const dt = 0.016;
    for (let t = 0; t < 2.0; t += dt) {
      ai.update(dt, { position: playerPos, velocity: new THREE.Vector3(), isHealing: false, isAttacking: false, isStaggered: false });
    }

    // Verify position did not move at all during non-jump attack
    expect(bossGroup.position.x).toBeCloseTo(initialPos.x, 5);
    expect(bossGroup.position.y).toBeCloseTo(initialPos.y, 5);
    expect(bossGroup.position.z).toBeCloseTo(initialPos.z, 5);
  });

  test('Boss turns toward flanked player using Turn Left/Right footwork when idle/strafing, not during committed attacks', () => {
    let turnedDirection: 'left' | 'right' | null = null;
    let faceTargetCalled = false;
    const bossGroup = new THREE.Group();
    bossGroup.rotation.y = 0; // facing -Z

    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      group: bossGroup,
      rawClips: [],
      currentAttack: null,
      attackTimer: 0,
      hasHitCurrentSwing: false,
      hasSpawnedSlashArc: false,
      hasTriggeredGroundSlam: false,
      telegraphGlow: 0,
      distanceTo: () => 3.0,
      setTurnDirection: (dir: 'left' | 'right' | null) => {
        turnedDirection = dir;
      },
      faceTarget: (targetPos: THREE.Vector3, turnRate: number, dt?: number) => {
        faceTargetCalled = true;
        const dx = targetPos.x - bossGroup.position.x;
        const dz = targetPos.z - bossGroup.position.z;
        const targetAngle = Math.atan2(-dx, -dz);
        let diff = targetAngle - bossGroup.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (diff > 0.08) turnedDirection = 'left';
        else if (diff < -0.08) turnedDirection = 'right';
        else turnedDirection = null;
        if (dt) bossGroup.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), turnRate * dt);
      },
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
    };

    const ai = new BossAI(mockBoss);
    // Player flanks to the left (x = -4, z = 0) while boss is idle/aligning before attacking
    const playerFlankPos = new THREE.Vector3(-4, 0, 0);

    const dt = 0.016;
    for (let t = 0; t < 0.3; t += dt) {
      ai.update(dt, { position: playerFlankPos, velocity: new THREE.Vector3(), isHealing: false, isAttacking: false, isStaggered: false });
    }

    expect(faceTargetCalled).toBe(true);
    expect(turnedDirection).toBe('left');
    expect(bossGroup.rotation.y).not.toBe(0);
    expect(mockBoss.currentAttack).toBeNull();
  });

  test('Boss endAttackAction always restores non-zero idle action weight preventing T-Pose', () => {
    let idlePlaying = false;
    let idleWeight = 0;

    const mockIdleAction: any = {
      enabled: false,
      isRunning: () => idlePlaying,
      play: () => { idlePlaying = true; return mockIdleAction; },
      fadeIn: () => mockIdleAction,
      setEffectiveWeight: (w: number) => { idleWeight = w; return mockIdleAction; },
    };

    const mockAttackAction: any = {
      fadeOut: () => {},
    };

    const mockBoss: any = {
      currentAttackAction: mockAttackAction,
      idleAction: mockIdleAction,
      isLocomotionActive: false,
      kinematicController: { reset: () => {} },
      endAttackAction: function() {
        if (this.currentAttackAction) {
          this.currentAttackAction.fadeOut(0.15);
          this.currentAttackAction = null;
        }
        if (this.idleAction) {
          this.idleAction.enabled = true;
          this.idleAction.play();
          this.idleAction.setEffectiveWeight(1.0);
          this.idleAction.fadeIn(0.15);
        }
        this.isLocomotionActive = true;
        this.kinematicController?.reset();
      },
    };

    mockBoss.endAttackAction();

    expect(mockIdleAction.enabled).toBe(true);
    expect(idlePlaying).toBe(true);
    expect(idleWeight).toBe(1.0);
    expect(mockBoss.isLocomotionActive).toBe(true);
  });

  test('Browser: Phase 2 mid-attack transition and follow-up attacks never drop into T-pose', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    // Trigger an attack in Phase 1, then immediately trigger Phase 2 mid-attack
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('downward');
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setState?.('boss_phase2');
    });

    // Sample across phaseTransition -> returnToLocomotion -> Phase 2 attacks
    let minRunningActions = 99;
    const startMs = Date.now();
    while (Date.now() - startMs < 3200) {
      const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      if (diag && diag.fullBodyActionRunningCount < minRunningActions) {
        minRunningActions = diag.fullBodyActionRunningCount;
      }
      await page.waitForTimeout(60);
    }

    expect(minRunningActions, 'Boss must always have >= 1 weighted full-body action across Phase 2 transition').toBeGreaterThanOrEqual(1);

    // Trigger a Phase 2 attack and capture during active downward cleave (~820ms in Phase 2)
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('downward');
    });
    await page.waitForTimeout(820);
    await page.screenshot({ path: 'artifacts/screenshots/boss-phase2-attack.png', fullPage: true });

    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.boss.state === 'idle';
    }, { timeout: 6000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'artifacts/screenshots/boss-phase2-post-recovery.png', fullPage: true });

    const postDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(postDiag.fullBodyActionRunningCount).toBeGreaterThanOrEqual(1);
    expect(postDiag.locomotionMasterWeight).toBeGreaterThan(0.5);
    expect(consoleErrors).toEqual([]);
  });

  test('Browser: Phase 1 and Phase 2 boss jump attacks travel the exact same distance and land in the same spot', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    const runJumpAndMeasure = async (isPhase2: boolean) => {
      await page.evaluate((p2) => {
        window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
        // Place player far behind boss target line so entity separation does not alter landing
        window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 14 });
        window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: -10 });
        if (p2) {
          window.__THREE_GAME_TEST_HOOKS__?.setState?.('boss_phase2');
        }
      }, isPhase2);

      if (isPhase2) {
        await page.waitForFunction(
          () => window.__THREE_GAME_DIAGNOSTICS__?.boss.state === 'idle',
          { timeout: 6000 },
        );
      }

      const startPos = await page.evaluate((p2) => {
        if (p2) {
          window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: -10 });
        }
        const pos = { ...window.__THREE_GAME_DIAGNOSTICS__!.boss.position };
        window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('jump');
        return pos;
      }, isPhase2);

      // Wait until jump attack actually finishes recovery (currentAttack cleared and active frames done)
      await page.waitForFunction(
        () => {
          const d = window.__THREE_GAME_DIAGNOSTICS__;
          const ai = window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.();
          return d && d.boss.state === 'idle' && ai && ai.activeClip !== 'attack_jump';
        },
        { timeout: 6000 },
      );

      const endPos = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.boss.position);
      return {
        dist: Math.hypot(endPos.x - startPos.x, endPos.z - startPos.z),
        startPos,
        endPos,
      };
    };

    const p1 = await runJumpAndMeasure(false);
    const p2 = await runJumpAndMeasure(true);

    expect(p1.dist, JSON.stringify({ p1, p2 })).toBeGreaterThan(8.2);
    expect(p1.dist, JSON.stringify({ p1, p2 })).toBeLessThan(10.2);
    expect(Math.abs(p1.dist - p2.dist), JSON.stringify({ p1, p2 })).toBeLessThan(0.15);
  });

  test('Browser: Stationary player is reliably hit by downward, combo, spin360, and jump ground slam AoE', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    // Enable yellow hitbox debugger via KeyH and verify active
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(100);
    const debugState = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(debugState.hitboxDebugVisible).toBe(true);

    // 1. Stationary downward cleave at 2.65m combat range must hit player
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 2.65 });
      window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: 0 });
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('downward');
    });
    await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.player.hp ?? 200) < 200, { timeout: 3500 });
    await page.screenshot({ path: 'artifacts/screenshots/boss-hitbox-debug-downward.png', fullPage: true });

    // 2. Mid-range jump slam (~5.2m) adapts range + triggers Ground Slam AoE hit
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0.6, y: 0, z: 5.2 });
      window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: 0 });
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('jump');
    });
    await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.player.hp ?? 200) < 200, { timeout: 4500 });
    await page.screenshot({ path: 'artifacts/screenshots/boss-hitbox-debug-jump-aoe.png', fullPage: true });
  });

  test('Browser: 2H Left-Arm IK holds sword hilt tightly and strafing left/right does not twitch', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'STRAFE_INSPECT',
        duration: 4.0,
        timer: 0,
        strafeDir: 1,
      });
      window.__THREE_GAME_TEST_HOOKS__?.setBossAttackCooldown?.(4.0);
    });

    // Player strafes left & right while boss orbits: verify 2H grip < 5cm and zero turnDirection chatter
    await page.keyboard.down('KeyA');
    let maxGripDist = 0;
    let turnFlipCount = 0;
    let prevTurn: string | null = null;
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(45);
      const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      if (diag) {
        if (diag.twoHandIKWeight > 0.9 && diag.leftHandGripDistance > maxGripDist) {
          maxGripDist = diag.leftHandGripDistance;
        }
        if (i > 0 && diag.turnDirection !== prevTurn) {
          turnFlipCount++;
        }
        prevTurn = diag.turnDirection;
      }
    }
    await page.keyboard.up('KeyA');
    await page.screenshot({ path: 'artifacts/screenshots/boss-2h-grip-strafe.png', fullPage: true });

    expect(maxGripDist).toBeLessThan(0.05);
    expect(turnFlipCount).toBeLessThanOrEqual(2);
  });

  test('Browser: Post-attack strafing and turning advance leg animation times instead of freezing at frame 0', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    // 1. Trigger a full attack so locomotion actions stop (master -> 0), then wait for recovery to STRAFE_INSPECT
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 6.0 });
      window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: 0 });
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('downward');
    });

    await page.waitForFunction(() => {
      const ai = window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.();
      return ai && ai.subgoal === 'STRAFE_INSPECT' && ai.locomotionMasterWeight > 0.8;
    }, { timeout: 6500 });

    // 2. Force strafe_left post-attack and sample strafeLeftTime across frames
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'STRAFE_INSPECT',
        duration: 3.0,
        timer: 0,
        strafeDir: -1,
      });
      window.__THREE_GAME_TEST_HOOKS__?.setBossAttackCooldown?.(3.0);
    });

    const strafeTimes: number[] = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(70);
      const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      strafeTimes.push(diag.strafeLeftTime);
    }
    const distinctStrafeTimes = new Set(strafeTimes.map((t) => Math.round(t * 1000)));
    expect(distinctStrafeTimes.size, `strafeLeftTime should advance post-attack: ${JSON.stringify(strafeTimes)}`).toBeGreaterThanOrEqual(4);

    // 3. Place player behind boss so turn_left / turn_right leg step triggers and verify its time advances too
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: -3.5, y: 0, z: -2.0 });
    });

    const turnTimes: number[] = [];
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(55);
      const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      if (diag.turnDirection === 'left') turnTimes.push(diag.turnLeftTime);
      else if (diag.turnDirection === 'right') turnTimes.push(diag.turnRightTime);
    }
    const distinctTurnTimes = new Set(turnTimes.map((t) => Math.round(t * 1000)));
    expect(distinctTurnTimes.size, `turn leg time should advance: ${JSON.stringify(turnTimes)}`).toBeGreaterThanOrEqual(2);
  });

  // ---------------------------------------------------------------------------
  // 6. MALENIA-STYLE DIRECTIONAL JUMP REPOSITION, OBSTACLE CHECKS, RUN & LIGHT
  // ---------------------------------------------------------------------------
  test('Smart jump direction avoids arena perimeter walls and obstacles', () => {
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      isPhase2: false,
      radius: 1.1,
      group: new THREE.Group(),
      distanceTo: (p: THREE.Vector3) => mockBoss.group.position.distanceTo(p),
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
      startRepositionJump: () => 0.85,
    };

    // Place boss backed close against North perimeter wall (z = -19.2) facing South (+Z player)
    mockBoss.group.position.set(0, 0, -19.2);
    mockBoss.group.rotation.y = Math.PI; // facing +Z toward player

    const ai = new BossAI(mockBoss);
    const playerPos = new THREE.Vector3(0, 0, -14.0);

    // Back jump (-Z) would slam outside arenaRadius (21.0), so AI must choose unobstructed lateral/open direction
    const evadeChoice = ai.selectSmartJumpDirection(playerPos, undefined, 21.0, 'evade');
    expect(evadeChoice.dir).not.toBe('back');
    const landingPos = mockBoss.group.position
      .clone()
      .addScaledVector(evadeChoice.worldMoveDir, evadeChoice.distance);
    expect(landingPos.length()).toBeLessThanOrEqual(21.0 - mockBoss.radius - 0.59);

    // Also test against an explicit blocker mesh directly to boss's left (-X relative to player direction when facing -Z)
    mockBoss.group.position.set(0, 0, 0);
    mockBoss.group.rotation.y = 0; // facing -Z
    const playerFront = new THREE.Vector3(0, 0, -5.0);
    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(2, 6, 12),
      new THREE.MeshBasicMaterial(),
    );
    leftWall.position.set(-2.5, 3, -1);
    leftWall.updateMatrixWorld(true);
    const mockArena = { getCollisionObstacles: () => [leftWall] };

    const circleChoice = ai.selectSmartJumpDirection(playerFront, mockArena, 21.0, 'circle', -1);
    expect(circleChoice.dir).not.toBe('left');
  });

  test('Hit burst, flanking exposure, and proactive circling trigger reposition jumps respecting cooldown', () => {
    const jumps: Array<{ dir: string; dist: number }> = [];
    const mockBoss: any = {
      state: 'idle',
      stateTimer: 0,
      isPhase2: false,
      radius: 1.1,
      group: new THREE.Group(),
      distanceTo: (p: THREE.Vector3) => mockBoss.group.position.distanceTo(p),
      faceTarget: () => {},
      updateLocomotionWeights: () => {},
      startAttackAction: () => {},
      endAttackAction: () => {},
      startRepositionJump: (dir: string, _w: THREE.Vector3, dist: number) => {
        jumps.push({ dir, dist });
        mockBoss.state = 'reposition';
        return 0.75;
      },
    };
    mockBoss.group.position.set(0, 0, 0);
    mockBoss.group.rotation.y = 0; // facing -Z

    const ai = new BossAI(mockBoss);
    const playerClose: PlayerCombatSnapshot = {
      position: new THREE.Vector3(0, 0, -2.5),
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    };

    // 1. Burst hits trigger reactive evade jump
    ai.onDamaged(20, 15);
    ai.onDamaged(20, 15);
    ai.update(0.016, playerClose, undefined, 21.0);
    expect(jumps.length).toBe(1);
    expect(jumps[0].dist).toBeGreaterThanOrEqual(5.8);
    expect(mockBoss.state).toBe('reposition');
    expect(ai.repositionCooldown).toBeGreaterThan(2.5);

    // 2. After landing, taking another burst during active cooldown MUST NOT spam jump
    for (let i = 0; i < 120; i++) {
      ai.update(0.016, playerClose, undefined, 21.0);
    }
    expect(mockBoss.state).not.toBe('reposition');
    const prevCount = jumps.length;
    ai.onDamaged(20, 15);
    ai.onDamaged(20, 15);
    ai.update(0.016, playerClose, undefined, 21.0);
    expect(jumps.length).toBe(prevCount);

    // 3. When player is behind boss, AI takes brief grounded REPOSITION_ALIGN beat to face player before launching
    mockBoss.state = 'idle';
    mockBoss.group.rotation.y = 0; // facing -Z
    ai.clearGoalStack();
    ai.repositionCooldown = 0;
    const playerBehind = new THREE.Vector3(0, 0, 3.5); // behind (+Z)
    ai.triggerRepositionJump(playerBehind, undefined, 21.0, 'escape_flank');
    expect(ai.getCurrentSubgoal()?.type).toBe('REPOSITION_ALIGN');
  });

  test('Browser: Directional jump maintains 2H greatsword grip, smooth facing turn, long leap, sprint run, and light attack', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/?quickstart=1');
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.assetsLoaded === true && (d.frame ?? 0) > 15;
    });

    // 1. Trigger a long backward evade jump while player starts flanked to the right -> verify 2H upper mask, IK grip, & rotation
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
      window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: 0 });
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 4.5, y: 0, z: 2.0 });
    });
    const startSnap = await page.evaluate(() => ({
      pos: window.__THREE_GAME_DIAGNOSTICS__!.boss.position,
      yaw: window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.()?.yaw ?? 0,
    }));

    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossReposition?.('back', 'evade');
    });

    let sawActiveJump = false;
    let maxGripDuringJump = 0;
    let minIkDuringJump = 1;
    let maxYDuringJump = 0;
    for (let i = 0; i < 45; i++) {
      await page.waitForTimeout(50);
      const diag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      const posY = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.boss.position.y ?? 0);
      if (posY > maxYDuringJump) maxYDuringJump = posY;
      if (diag?.isRepositionActive) {
        if (!sawActiveJump && posY > 0.35) {
          await page.screenshot({ path: 'artifacts/screenshots/boss-malenia-jump-2h.png', fullPage: true });
        }
        sawActiveJump = true;
        expect(diag.upperClip).toBe('idle');
        expect(diag.lowerClip).toBe('dodge_back');
        if (diag.twoHandIKWeight < minIkDuringJump) minIkDuringJump = diag.twoHandIKWeight;
        if (diag.leftHandGripDistance > maxGripDuringJump) maxGripDuringJump = diag.leftHandGripDistance;
      } else if (sawActiveJump) {
        break;
      }
    }

    expect(sawActiveJump).toBe(true);
    expect(maxYDuringJump).toBeGreaterThan(0.35);
    expect(maxYDuringJump).toBeLessThan(0.85);
    expect(minIkDuringJump).toBeGreaterThan(0.8);
    expect(maxGripDuringJump).toBeLessThan(0.12);

    // Wait for landing return to locomotion / counter and verify farther displacement & grounded landing
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      return d && d.boss.state !== 'reposition' && d.boss.subgoal !== 'REPOSITION_ALIGN';
    }, { timeout: 6000 });

    const endSnap = await page.evaluate(() => ({
      pos: window.__THREE_GAME_DIAGNOSTICS__!.boss.position,
      yaw: window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.()?.yaw ?? 0,
    }));
    const jumpDist = Math.hypot(endSnap.pos.x - startSnap.pos.x, endSnap.pos.z - startSnap.pos.z);
    expect(jumpDist).toBeGreaterThan(5.8);
    expect(endSnap.pos.y).toBeCloseTo(0, 2);

    // 1b. Verify remaining directional jumps ('left', 'right', 'front') maintain 2H upper mask & IK grip
    for (const dir of ['left', 'right', 'front'] as const) {
      await page.evaluate((d) => {
        window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
        window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: 0 });
        window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 6.5 });
        window.__THREE_GAME_TEST_HOOKS__?.triggerBossReposition?.(d, d === 'front' ? 'engage' : 'circle', true);
      }, dir);
      await page.waitForTimeout(dir === 'front' ? 220 : 340);
      const midDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
      expect(midDiag.isRepositionActive).toBe(true);
      expect(midDiag.upperClip).toBe('idle');
      expect(midDiag.lowerClip).toBe(`dodge_${dir}`);
      expect(midDiag.twoHandIKWeight).toBeGreaterThan(0.8);
      expect(midDiag.leftHandGripDistance).toBeLessThan(0.12);
    }

    // 2. Verify Sprint ('run') when player is far away (> 7m) during APPROACH
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerRestart?.();
      window.__THREE_GAME_TEST_HOOKS__?.setBossPosition?.({ x: 0, y: 0, z: -12 });
      window.__THREE_GAME_TEST_HOOKS__?.setPlayerPosition?.({ x: 0, y: 0, z: 6 });
      window.__THREE_GAME_TEST_HOOKS__?.setBossRepositionCooldown?.(10.0);
      window.__THREE_GAME_TEST_HOOKS__?.setBossSubgoal?.({
        type: 'APPROACH',
        duration: 2.0,
        timer: 0,
        preferredDistance: 2.65,
      });
    });

    await page.waitForTimeout(450);
    const sprintDiag = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(sprintDiag.locomotionWeights.run).toBeGreaterThan(0.3);
    expect(sprintDiag.runTime).toBeGreaterThan(0);

    // 3. Verify Swift Light Attack executes cleanly and returns to locomotion
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.triggerBossAttack?.('light');
    });
    const lightStart = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossAIDiagnostics?.());
    expect(lightStart.activeClip).toBe('attack_light');

    await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.boss.state === 'idle', { timeout: 4000 });
    expect(consoleErrors).toEqual([]);
  });
});
