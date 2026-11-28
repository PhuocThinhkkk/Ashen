import * as THREE from 'three';
import { BOSS_ATTACKS, type AttackDefinition } from '../../combat/FrameCombat';
import type { BossCharacter } from '../BossCharacter';

/**
 * ============================================================================
 * BOSS SPEED & MOVEMENT CONFIGURATION
 * Edit these values to adjust all boss speeds, movement, turning, and lunges.
 * ============================================================================
 */
export const BOSS_CONFIG = {
  // 1. Forward Walk / Approach Speeds (m/s)
  approachSpeedPhase1: 2.2,
  approachSpeedPhase2: 3.2,

  // 2. Lateral Strafe / Circling Speeds (m/s)
  strafeSpeedPhase1: 1.4,
  strafeSpeedPhase2: 2.0,

  // 3. Rotation & Tracking Speed (degrees per second)
  turnRateDegreesPerSec: 100, // 100 deg/sec clamped angular tracking

  // 4. Attack Animation Speed Multipliers
  attackSpeedPhase1: 1.0,
  attackSpeedPhase2: 1.12, // Phase 2 attacks execute slightly faster while retaining heavy Souls weight

  // 5. Preferred Orbit Distance (meters)
  preferredOrbitRadius: 5.5,

  // 6. Heavy Jump Attack Speeds (m/s)
  jumpRunStartSpeed: 2.2, // Run-up acceleration start (m/s)
  jumpRunEndSpeed: 5.0,   // Run-up acceleration peak (m/s)
  jumpLeapSpeed: 9.32,    // Airborne forward leap speed (m/s)
  jumpMinDistance: 2.8,   // Minimum jump leap distance for close-mid jump slams (m)
  jumpAirSteerStartFrame: 56, // Airborne steering window start frame
  jumpAirSteerEndFrame: 85,   // Airborne steering locks before descent/slam (~0.35s read window)
  jumpAirMaxSteerDeg: 50,     // Max cumulative airborne yaw adjustment (degrees)
  jumpAirTurnRateDegPerSec: 120,
  jumpSlamAoeRadius: 2.6,     // Ground slam shockwave AoE radius (meters)
  jumpSlamForwardOffset: 2.05,// Fallback forward slam center offset (meters)
  approachPreferredDist: 2.65,// Close within true blade reach before melee swings

  // 7. Forward Lunge Impulses per Attack (meters) - locked to 0 for stationary non-jump attacks
  impulses: {
    combo: 0.0,
    jump: 6.2,
    downward: 0.0,
    spin360: 0.0,
    kick: 0.0,
  },

  // 8. Heal Punish Behavior (punish player healing with jump slam when within valid jump range)
  punishHealWithJump: true,
  jumpPunishMinRange: 2.8,
  jumpPunishMaxRange: 8.2,
};

export const FULL_BODY_EXEMPT_CLIPS = new Set(['attack_jump', 'attack_360']);

export type BossSubgoalType = 'STRAFE_INSPECT' | 'APPROACH' | 'ATTACK' | 'COMBO_CHECK';

export interface BossSubgoal {
  type: BossSubgoalType;
  duration?: number;
  timer?: number;
  attack?: AttackDefinition;
  strafeDir?: 1 | -1;
  preferredDistance?: number;
  maxDistance?: number;
}

export interface PlayerCombatSnapshot {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  isHealing: boolean;
  isAttacking: boolean;
  isStaggered: boolean;
}

export class BossAI {
  public readonly boss: BossCharacter;
  public goalStack: BossSubgoal[] = [];
  public attackCooldown = 0;
  public strafeDir: 1 | -1 = 1;
  public isAttackActiveFrames = false;

  private readonly raycaster = new THREE.Raycaster();
  public readonly preferredOrbitRadius = BOSS_CONFIG.preferredOrbitRadius;
  public readonly maxTurnRate = THREE.MathUtils.degToRad(BOSS_CONFIG.turnRateDegreesPerSec);
  public adaptJumpDistanceToTarget = true;
  private jumpAirSteerAccumRad = 0;
  private isRadialClosing = false;
  private isRadialBacking = false;

  constructor(boss: BossCharacter) {
    this.boss = boss;
    this.attackCooldown = 0;
  }

  public reset(): void {
    this.goalStack = [];
    this.attackCooldown = 0;
    this.strafeDir = 1;
    this.isAttackActiveFrames = false;
    this.jumpAirSteerAccumRad = 0;
    this.isRadialClosing = false;
    this.isRadialBacking = false;
  }

  public pushSubgoal(subgoal: BossSubgoal): void {
    this.goalStack.push(subgoal);
  }

  public popSubgoal(): BossSubgoal | undefined {
    return this.goalStack.pop();
  }

  public clearGoalStack(): void {
    this.goalStack.length = 0;
  }

  public getCurrentSubgoal(): BossSubgoal | null {
    return this.goalStack.length > 0 ? this.goalStack[this.goalStack.length - 1] : null;
  }

  /**
   * Queues a multi-hit combo in reverse LIFO order:
   * ATTACK (followup) -> COMBO_CHECK -> ATTACK (opener)
   */
  public queueCombo(opener: AttackDefinition, followup: AttackDefinition, maxDistance = 4.2): void {
    this.goalStack.push({
      type: 'ATTACK',
      attack: followup,
    });
    this.goalStack.push({
      type: 'COMBO_CHECK',
      maxDistance,
    });
    this.goalStack.push({
      type: 'ATTACK',
      attack: opener,
    });
    // Immediately trigger opener
    this.startAttack(opener);
  }

  public startAttack(attack: AttackDefinition): void {
    const b = this.boss;
    b.currentAttack = attack;
    b.attackTimer = 0;
    b.state = 'windup';
    b.hasHitCurrentSwing = false;
    b.hasSpawnedSlashArc = false;
    b.hasTriggeredGroundSlam = false;
    b.telegraphGlow = 0;
    this.isAttackActiveFrames = false;
    this.jumpAirSteerAccumRad = 0;

    const speedMod = b.isPhase2 ? BOSS_CONFIG.attackSpeedPhase2 : BOSS_CONFIG.attackSpeedPhase1;
    const clipName = attack.animationClip || 'attack_heavy';
    // Play boss attack clips at true 1.0x raw speed in Phase 1 (1.12x in Phase 2) so swing angles & pacing match raw Mixamo timing
    b.startAttackAction(clipName, speedMod);
  }

  public update(
    dt: number,
    player: PlayerCombatSnapshot,
    arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;

    if (b.state === 'dead') {
      return;
    }

    if (b.state === 'stagger') {
      this.updateStagger(dt);
      return;
    }

    if (b.state === 'phaseTransition') {
      this.updatePhaseTransition(dt, player.position);
      return;
    }

    if (this.checkAndExecuteHealPunish(player)) {
      return;
    }

    // --- Attack State Execution ---
    if (b.state === 'windup' || b.state === 'active' || b.state === 'recovery') {
      this.updateAttackFrames(dt, player.position);
      return;
    }

    // --- Attack Cooldown & Stack Population ---
    this.updateCooldownAndEnsureSubgoal(dt);

    // If stack is completely empty, pick next goal based on player distance
    if (this.goalStack.length === 0) {
      this.evaluateNextGoalByDistance(dt, player.position);
      return;
    }

    // --- Execute Active Subgoal (Top of LIFO stack) ---
    const activeSubgoal = this.goalStack[this.goalStack.length - 1];
    if (!activeSubgoal) return;

    this.executeActiveSubgoal(dt, activeSubgoal, player, arena, arenaRadius);
  }

  private checkAndExecuteHealPunish(player: PlayerCombatSnapshot): boolean {
    const b = this.boss;
    const isStrafeOrApproach =
      b.state === 'idle' ||
      b.state === 'approach' ||
      (this.getCurrentSubgoal()?.type === 'STRAFE_INSPECT' || this.getCurrentSubgoal()?.type === 'APPROACH');

    if (BOSS_CONFIG.punishHealWithJump && isStrafeOrApproach && player.isHealing) {
      const dist = b.distanceTo(player.position);
      const inJumpRange =
        dist >= BOSS_CONFIG.jumpPunishMinRange && dist <= BOSS_CONFIG.jumpPunishMaxRange;
      if (!inJumpRange || !this.isFacingTarget(player.position, 0.95)) {
        return false;
      }
      this.clearGoalStack();
      this.attackCooldown = 0;
      const punishAttack = BOSS_ATTACKS.jump; // fast gap-closing punish lunge
      this.pushSubgoal({
        type: 'ATTACK',
        attack: punishAttack,
      });
      this.startAttack(punishAttack);
      return true;
    }
    return false;
  }

  private updateCooldownAndEnsureSubgoal(dt: number): void {
    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
      if (this.goalStack.length === 0) {
        // Whenever attackCooldown > 0, push a STRAFE_INSPECT subgoal (1.5s–3.0s)
        const strafeDuration = Math.min(3.0, Math.max(1.5, this.attackCooldown));
        this.pushSubgoal({
          type: 'STRAFE_INSPECT',
          duration: strafeDuration,
          timer: 0,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
        });
      }
    }
  }

  private isFacingTarget(playerPos: THREE.Vector3, maxAngleRad = 0.38): boolean {
    const b = this.boss;
    const dx = playerPos.x - b.group.position.x;
    const dz = playerPos.z - b.group.position.z;
    const targetAngle = Math.atan2(-dx, -dz);
    let diff = targetAngle - b.group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return Math.abs(diff) <= maxAngleRad;
  }

  private evaluateNextGoalByDistance(dt: number, playerPos: THREE.Vector3): void {
    const b = this.boss;
    const dist = b.distanceTo(playerPos);
    if (dist <= 6.2 && !this.isFacingTarget(playerPos, 0.28)) {
      // Turn to face player using synced Turn Left / Turn Right footwork before committing to a swing
      b.state = 'idle';
      b.faceTarget(playerPos, this.maxTurnRate, dt, false);
      b.updateLocomotionWeights(dt, 0, 0);
      return;
    }
    if (dist <= 3.1) {
      // Close range (within actual blade reach): combo, downward, or kick
      b.stateTimer = 0;
      const opener = Math.random() < 0.28 ? BOSS_ATTACKS.kick : BOSS_ATTACKS.combo;
      const followup = b.isPhase2 && Math.random() < 0.5 ? BOSS_ATTACKS.spin360 : BOSS_ATTACKS.downward;
      this.queueCombo(opener, followup);
    } else if (dist <= 6.2) {
      // Mid range: close the gap into true swing reach or punish with Leaping Wrath jump slam
      b.stateTimer = 0;
      if (Math.random() < 0.38) {
        this.startAttack(BOSS_ATTACKS.jump);
      } else {
        this.pushSubgoal({
          type: 'APPROACH',
          duration: 2.2,
          timer: 0,
          preferredDistance: BOSS_CONFIG.approachPreferredDist,
        });
      }
    } else {
      // Long range (> 6.2m): deliberate observation & turn alignment before approaching or leaping
      b.stateTimer += dt;
      b.state = 'idle';
      b.faceTarget(playerPos, this.maxTurnRate, dt, false);
      b.updateLocomotionWeights(dt, 0, 0);
      const idleLimit = b.isPhase2 ? 0.55 : 0.85;
      if (b.stateTimer >= idleLimit) {
        b.stateTimer = 0;
        if (Math.random() < 0.35) {
          this.startAttack(BOSS_ATTACKS.jump);
        } else {
          this.pushSubgoal({
            type: 'APPROACH',
            duration: 2.5,
            timer: 0,
            preferredDistance: BOSS_CONFIG.approachPreferredDist,
          });
        }
      }
    }
  }

  /**
   * [Purpose]: Dispatches and executes boss behavioral logic for the active subgoal (strafing, approaching, combo checks, attacking).
   * @condition Invoked each frame from AI update tick when a goal plan is actively running.
   * @param dt,activeSubgoal,player,arena,arenaRadius Time delta, active subgoal definition, player state snapshot, arena context, and boundary radius.
   * @returns Mutates boss state, orientation, locomotion impulses, or initiates queued attack sequences.
   */
  private executeActiveSubgoal(
    dt: number,
    activeSubgoal: BossSubgoal,
    player: PlayerCombatSnapshot,
    arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;

    switch (activeSubgoal.type) {
      case 'COMBO_CHECK': {
        const dist = b.distanceTo(player.position);
        const maxDist = activeSubgoal.maxDistance ?? 4.2;
        if (dist > maxDist) {
          // Player dodged out of range! Clear remaining queued attacks and return directly to STRAFE_INSPECT
          this.clearGoalStack();
          b.endAttackAction?.();
          this.attackCooldown = 1.8 + Math.random() * 1.4;
          this.pushSubgoal({
            type: 'STRAFE_INSPECT',
            duration: Math.min(3.2, Math.max(1.8, this.attackCooldown)),
            timer: 0,
            strafeDir: Math.random() < 0.5 ? 1 : -1,
          });
        } else {
          // Player is still in range: pop COMBO_CHECK and smoothly crossfade into followup attack
          this.goalStack.pop();
          const next = this.goalStack[this.goalStack.length - 1];
          if (next && next.type === 'ATTACK' && next.attack) {
            this.startAttack(next.attack);
          } else {
            b.endAttackAction?.();
          }
        }
        break;
      }

      case 'ATTACK': {
        if (activeSubgoal.attack && b.state !== 'windup' && b.state !== 'active' && b.state !== 'recovery') {
          this.startAttack(activeSubgoal.attack);
        }
        break;
      }

      case 'STRAFE_INSPECT': {
        activeSubgoal.timer = (activeSubgoal.timer ?? 0) + dt;
        b.state = 'idle';

        const dist = b.distanceTo(player.position);

        // If player pushes in close during strafe (< 3.2m), respond only if facing player (or spin360 in Phase 2)
        if (dist <= 3.2 && activeSubgoal.timer >= 0.5) {
          if (this.isFacingTarget(player.position, 0.42)) {
            this.goalStack.pop();
            const opener = Math.random() < 0.28 ? BOSS_ATTACKS.kick : BOSS_ATTACKS.combo;
            const followup = b.isPhase2 ? BOSS_ATTACKS.spin360 : BOSS_ATTACKS.downward;
            this.queueCombo(opener, followup);
            return;
          } else if (b.isPhase2) {
            this.goalStack.pop();
            this.startAttack(BOSS_ATTACKS.spin360);
            return;
          }
          // Otherwise keep strafing/turning to face player before committing to a swing
        }

        // If player is behind boss (> ~40 deg off-axis), stop strafing sideways and turn around to face them
        if (!this.isFacingTarget(player.position, 0.70)) {
          b.faceTarget(player.position, this.maxTurnRate, dt, false);
          b.updateLocomotionWeights(dt, 0, 0);
          break;
        }

        // 1. Capped turn rate: lock yaw onto player without turn-clip chatter during active strafing
        b.faceTarget(player.position, this.maxTurnRate, dt, true);

        // 2. Lateral right vector & orbit radius ~5.5m (with hysteresis to avoid forward/back blend chatter)
        const preferred = this.preferredOrbitRadius;
        if (dist > preferred + 0.55) {
          this.isRadialClosing = true;
          this.isRadialBacking = false;
        } else if (dist < preferred + 0.20) {
          this.isRadialClosing = false;
        }
        if (dist < preferred - 0.55) {
          this.isRadialBacking = true;
          this.isRadialClosing = false;
        } else if (dist > preferred - 0.20) {
          this.isRadialBacking = false;
        }
        let radialFactor = 0;
        if (this.isRadialClosing) {
          radialFactor = Math.min(1.0, (dist - preferred) * 0.7);
        } else if (this.isRadialBacking) {
          radialFactor = -Math.min(1.0, (preferred - dist) * 0.7);
        }

        const currentStrafeDir: 1 | -1 = activeSubgoal.strafeDir ?? this.strafeDir;
        const yaw = b.group.rotation.y;
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
        const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
        let strafeVec = right.clone().multiplyScalar(currentStrafeDir);

        // 3. Short raycaster (~2m) in active strafe direction every frame
        const rayOrigin = b.group.position.clone();
        rayOrigin.y = 1.0;
        this.raycaster.set(rayOrigin, strafeVec.clone().normalize());
        this.raycaster.far = 2.0;

        let hitWall = false;
        const obstacles = arena?.getCollisionObstacles ? arena.getCollisionObstacles() : [];
        if (obstacles.length > 0) {
          const hits = this.raycaster.intersectObjects(obstacles, false);
          if (hits.length > 0 && hits[0].distance <= 2.0) {
            hitWall = true;
          }
        }

        // Boundary check against arena radius
        const futurePos = b.group.position.clone().addScaledVector(strafeVec, 2.0);
        if (futurePos.length() >= arenaRadius - b.radius - 0.5) {
          hitWall = true;
        }

        if (hitWall) {
          const inverted: 1 | -1 = currentStrafeDir === 1 ? -1 : 1;
          this.strafeDir = inverted;
          activeSubgoal.strafeDir = inverted;
          strafeVec = right.clone().multiplyScalar(inverted);
        }

        const strafeSpeed = b.isPhase2 ? BOSS_CONFIG.strafeSpeedPhase2 : BOSS_CONFIG.strafeSpeedPhase1;
        const moveStep = strafeVec.multiplyScalar(strafeSpeed);
        if (radialFactor !== 0) {
          moveStep.addScaledVector(fwd, radialFactor * (strafeSpeed * 0.65));
        }
        b.group.position.addScaledVector(moveStep, dt);

        // Smooth locomotion weight blending update
        b.updateLocomotionWeights(dt, activeSubgoal.strafeDir ?? this.strafeDir, radialFactor);

        const maxDuration = activeSubgoal.duration ?? 2.5;
        if (activeSubgoal.timer >= maxDuration || (this.attackCooldown <= 0 && activeSubgoal.timer >= 1.5)) {
          this.goalStack.pop();
        }
        break;
      }

      case 'APPROACH': {
        activeSubgoal.timer = (activeSubgoal.timer ?? 0) + dt;
        b.state = 'approach';

        // Face player with capped turn rate without interrupting walk stride with turn overlays
        b.faceTarget(player.position, this.maxTurnRate, dt, true);

        const dist = b.distanceTo(player.position);
        const speed = b.isPhase2 ? BOSS_CONFIG.approachSpeedPhase2 : BOSS_CONFIG.approachSpeedPhase1;
        const yaw = b.group.rotation.y;
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();

        b.group.position.addScaledVector(fwd, speed * dt);

        // Locomotion blend: forward walk
        b.updateLocomotionWeights(dt, 0, 1.0);

        const prefDist = activeSubgoal.preferredDistance ?? BOSS_CONFIG.approachPreferredDist;
        const maxTime = activeSubgoal.duration ?? 2.2;
        if (dist <= prefDist || activeSubgoal.timer >= maxTime) {
          this.goalStack.pop();
          if (this.goalStack.length === 0) {
            if (!this.isFacingTarget(player.position, 0.42)) {
              // Player slipped behind/flanked: turn to face before starting a directional swing (or spin360 if Phase 2 close)
              if (b.isPhase2 && dist <= 3.5) {
                this.startAttack(BOSS_ATTACKS.spin360);
              } else {
                b.state = 'idle';
                b.faceTarget(player.position, this.maxTurnRate, dt, false);
              }
            } else if (dist > 3.6) {
              this.startAttack(BOSS_ATTACKS.jump);
            } else {
              const roll = Math.random();
              if (b.isPhase2 && roll < 0.35) {
                this.startAttack(BOSS_ATTACKS.spin360);
              } else if (roll < 0.65) {
                this.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward);
              } else {
                this.startAttack(BOSS_ATTACKS.downward);
              }
            }
          }
        }
        break;
      }
    }
  }

  /**
   * [Purpose]: Advances attack phase timers through startup, active hitbox frames, and recovery windows with phase-based speed modifiers.
   * @condition Executed every frame during active attack states ('windup', 'active', 'recovery').
   * @param dt,playerPos Simulation delta time in seconds, and current player position vector for tracking/turning.
   * @returns Updates boss combat state, enables/disables active hitboxes, and triggers attack completion or combo transitions.
   */
  public updateAttackFrames(dt: number, playerPos: THREE.Vector3): void {
    const b = this.boss;
    if (!b.currentAttack) {
      b.state = 'idle';
      this.isAttackActiveFrames = false;
      b.endAttackAction();
      return;
    }

    b.attackTimer += dt;
    const speedMod = b.isPhase2 ? BOSS_CONFIG.attackSpeedPhase2 : BOSS_CONFIG.attackSpeedPhase1;
    const startup = b.currentAttack.startup / speedMod;
    const active = b.currentAttack.active / speedMod;
    const recovery = b.currentAttack.recovery / speedMod;

    if (b.attackTimer < startup) {
      b.state = 'windup';
      this.isAttackActiveFrames = false;
      const progress = b.attackTimer / startup;
      b.telegraphGlow = progress;

      if (b.currentAttack.animationClip === 'attack_jump') {
        this.updateJumpTrackingAndRange(dt, playerPos);
      }
    } else if (b.attackTimer < startup + active) {
      // Hitbox / active swing frame
      if (b.state !== 'active') {
        b.state = 'active';
      }
      b.telegraphGlow = 1.0;

      if (b.currentAttack.animationClip && FULL_BODY_EXEMPT_CLIPS.has(b.currentAttack.animationClip)) {
        // Jump / 360 Attack exception
        this.isAttackActiveFrames = true;
      } else {
        this.isAttackActiveFrames = false;
      }
    } else if (b.attackTimer < startup + active + recovery) {
      b.state = 'recovery';
      b.telegraphGlow = Math.max(0, 1.0 - (b.attackTimer - startup - active) / (recovery * 0.5));
      this.isAttackActiveFrames = false;
      b.setTurnDirection?.(null);

      // Blend smoothly from late recovery back into the 2-handed idle stance once follow-through finishes,
      // unless a combo follow-up is ready to chain immediately at recovery end.
      const recoveryElapsed = b.attackTimer - (startup + active);
      const willCheckCombo =
        this.goalStack.some((g) => g.type === 'COMBO_CHECK');
      if (!willCheckCombo && recoveryElapsed >= recovery * 0.55) {
        (b as any).beginRecoveryBlendToIdle?.(Math.max(0.25, recovery * 0.45));
      }
    } else {
      // Attack complete!
      b.state = 'idle';
      b.stateTimer = 0;
      b.currentAttack = null;
      b.telegraphGlow = 0;
      this.isAttackActiveFrames = false;
      b.setTurnDirection?.(null);

      // Pop the completed ATTACK subgoal from the stack before deciding whether to chain or return to locomotion
      const top = this.getCurrentSubgoal();
      if (top && top.type === 'ATTACK') {
        this.popSubgoal();
      }

      const nextGoal = this.getCurrentSubgoal();
      if (nextGoal && nextGoal.type === 'COMBO_CHECK') {
        const dist = b.distanceTo(playerPos);
        const maxDist = nextGoal.maxDistance ?? 4.2;
        if (dist <= maxDist) {
          this.popSubgoal();
          const followup = this.getCurrentSubgoal();
          if (
            followup &&
            followup.type === 'ATTACK' &&
            followup.attack &&
            (followup.attack.animationClip === 'attack_360' || this.isFacingTarget(playerPos, 0.55))
          ) {
            // Direct smooth crossfade from Hit 1 recovery into Hit 2 windup without popping back to idle
            this.startAttack(followup.attack);
            return;
          } else {
            this.clearGoalStack();
          }
        } else {
          this.clearGoalStack();
        }
      }

      // Cross-fade smoothly back into locomotion blend layer
      b.endAttackAction();

      // Check if stack is now empty (combo finished)
      if (this.goalStack.length === 0) {
        this.attackCooldown = 1.8 + Math.random() * 1.4; // 1.8s–3.2s breathing room
        this.pushSubgoal({
          type: 'STRAFE_INSPECT',
          duration: Math.min(3.2, Math.max(1.8, this.attackCooldown)),
          timer: 0,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
        });
      }
    }
  }

  private updateJumpTrackingAndRange(dt: number, playerPos: THREE.Vector3): void {
    const b = this.boss;
    const kc = b.kinematicController;
    const frame = kc ? kc.currentFrame : Math.floor(b.attackTimer * 60) + 1;

    // Adapt landing leap distance during run-up and early/mid airborne window (before f85)
    // so mid-range jumps drop the slam (~2.0m ahead) onto the player rather than overshooting.
    if (this.adaptJumpDistanceToTarget && frame <= BOSS_CONFIG.jumpAirSteerEndFrame) {
      const dist = b.distanceTo(playerPos);
      kc?.setJumpTargetDistance?.(dist - 1.9);
    }

    // Airborne micro-steering (f56..f85): smoothly adjust landing heading up to ±50 deg,
    // then lock trajectory completely before descent & active slam (f103..f112).
    if (
      frame >= BOSS_CONFIG.jumpAirSteerStartFrame &&
      frame <= BOSS_CONFIG.jumpAirSteerEndFrame
    ) {
      const dx = playerPos.x - b.group.position.x;
      const dz = playerPos.z - b.group.position.z;
      const targetAngle = Math.atan2(-dx, -dz);
      let diff = targetAngle - b.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const maxBudget = THREE.MathUtils.degToRad(BOSS_CONFIG.jumpAirMaxSteerDeg);
      const remainingBudget = Math.max(0, maxBudget - Math.abs(this.jumpAirSteerAccumRad));
      if (remainingBudget > 1e-4 && Math.abs(diff) > 0.01) {
        const maxRate = THREE.MathUtils.degToRad(BOSS_CONFIG.jumpAirTurnRateDegPerSec);
        const stepMag = Math.min(Math.abs(diff), maxRate * dt, remainingBudget);
        const step = Math.sign(diff) * stepMag;
        b.group.rotation.y += step;
        this.jumpAirSteerAccumRad += step;
      }
    }
  }

  public updateStagger(dt: number): void {
    const b = this.boss;
    b.stateTimer += dt;
    this.isAttackActiveFrames = false;
    if (b.stateTimer >= 2.2) {
      b.state = 'idle';
      b.stateTimer = 0;
      (b as any).returnToLocomotion ? (b as any).returnToLocomotion(0.25) : b.playAction('idle', 0.25);
    }
  }

  public updatePhaseTransition(dt: number, playerPos?: THREE.Vector3): void {
    const b = this.boss;
    b.stateTimer += dt;
    this.isAttackActiveFrames = false;
    if (playerPos) {
      b.faceTarget(playerPos, this.maxTurnRate, dt);
    }
    b.telegraphGlow = Math.sin(b.stateTimer * 8.0) * 0.5 + 0.5;
    if (b.stateTimer >= 1.72) {
      (b as any).beginRecoveryBlendToIdle?.(0.36);
    }
    if (b.stateTimer >= 2.08) {
      b.state = 'idle';
      b.stateTimer = 0;
      b.telegraphGlow = 0;
      this.clearGoalStack();
      this.attackCooldown = 1.5;
      this.pushSubgoal({
        type: 'STRAFE_INSPECT',
        duration: 2.0,
        timer: 0,
        strafeDir: 1,
      });
      (b as any).returnToLocomotion ? (b as any).returnToLocomotion(0.34) : b.playAction('idle', 0.34);
    }
  }

  // --- Static legacy wrappers for backward compatibility ---
  public static updateIdle(boss: BossCharacter, delta: number, playerPos: THREE.Vector3): void {
    boss.ai.update(delta, {
      position: playerPos,
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    });
  }

  public static updateApproach(boss: BossCharacter, delta: number, playerPos: THREE.Vector3): void {
    boss.ai.update(delta, {
      position: playerPos,
      velocity: new THREE.Vector3(),
      isHealing: false,
      isAttacking: false,
      isStaggered: false,
    });
  }

  public static chooseAttack(boss: BossCharacter, attack: AttackDefinition): void {
    boss.ai.clearGoalStack();
    boss.ai.pushSubgoal({ type: 'ATTACK', attack });
    boss.ai.startAttack(attack);
  }

  public static updateAttackFrames(boss: BossCharacter, delta: number, playerPos: THREE.Vector3): void {
    boss.ai.updateAttackFrames(delta, playerPos);
  }

  public static updateStagger(boss: BossCharacter, delta: number): void {
    boss.ai.updateStagger(delta);
  }

  public static updatePhaseTransition(boss: BossCharacter, delta: number, playerPos?: THREE.Vector3): void {
    boss.ai.updatePhaseTransition(delta, playerPos);
  }
}
