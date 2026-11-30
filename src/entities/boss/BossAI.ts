import * as THREE from 'three';
import { BOSS_ATTACKS, type AttackDefinition } from '../../combat/FrameCombat';
import { BOSS_ATTACK_CONFIG } from '../../config/bossAttackConfig';
import type { BossCharacter, BossDodgeDirection } from '../BossCharacter';

/**
 * ============================================================================
 * BOSS SPEED & MOVEMENT CONFIGURATION
 * Edit these values to adjust all boss speeds, movement, turning, and lunges.
 * ============================================================================
 */
export const BOSS_CONFIG = {
  // 1. Forward Walk & Sprint / Approach Speeds (m/s)
  approachSpeedPhase1: 2.2,
  approachSpeedPhase2: BOSS_ATTACK_CONFIG.phase2.approachSpeed,
  runSpeedPhase1: 4.5,
  runSpeedPhase2: BOSS_ATTACK_CONFIG.phase2.runSpeed,
  runThresholdDist: 6.8,

  // 2. Lateral Strafe / Circling Speeds (m/s)
  strafeSpeedPhase1: 1.4,
  strafeSpeedPhase2: BOSS_ATTACK_CONFIG.phase2.strafeSpeed,

  // 3. Rotation & Tracking Speed (degrees per second)
  turnRateDegreesPerSec: 125, // 125 deg/sec agile Souls-boss angular tracking
  minCombatSpacing: 2.35,    // Minimum comfortable spacing during strafe/turn repositioning

  // 4. Attack Animation Speed Multipliers
  attackSpeedPhase1: 1.0,
  attackSpeedPhase2: BOSS_ATTACK_CONFIG.phase2.attackSpeedMultiplier, // Phase 2 attacks execute slightly faster while retaining heavy Souls weight

  // 5. Preferred Orbit Distance (meters)
  preferredOrbitRadius: 5.5,

  // 6. Heavy Jump Attack Speeds (m/s)
  jumpRunStartSpeed: BOSS_ATTACK_CONFIG.jump.runStartSpeed, // Run-up acceleration start (m/s)
  jumpRunEndSpeed: BOSS_ATTACK_CONFIG.jump.runEndSpeed,     // Run-up acceleration peak (m/s)
  jumpLeapSpeed: BOSS_ATTACK_CONFIG.jump.leapSpeed,         // Airborne forward leap speed (m/s)
  jumpMinDistance: BOSS_ATTACK_CONFIG.jump.minLeapDistance, // Old: 2.8 -> New: 4.2 (1.5x reach)
  jumpAirSteerStartFrame: BOSS_ATTACK_CONFIG.jump.airSteerStartFrame, // Airborne steering window start frame
  jumpAirSteerEndFrame: BOSS_ATTACK_CONFIG.jump.airSteerEndFrame,     // Airborne steering locks before descent/slam (~0.35s read window)
  jumpAirMaxSteerDeg: BOSS_ATTACK_CONFIG.jump.airMaxSteerDeg,         // Max cumulative airborne yaw adjustment (degrees)
  jumpAirTurnRateDegPerSec: BOSS_ATTACK_CONFIG.jump.airTurnRateDegPerSec,
  jumpSlamAoeRadius: BOSS_ATTACK_CONFIG.jump.slamAoeRadius,     // Ground slam shockwave AoE radius (meters)
  jumpSlamForwardOffset: BOSS_ATTACK_CONFIG.jump.slamForwardOffset,// Fallback forward slam center offset (meters)
  approachPreferredDist: 2.65,// Close within true blade reach before melee swings

  // 7. Forward Lunge Impulses per Attack (meters)
  impulses: {
    combo: 0.0,
    jump: BOSS_ATTACK_CONFIG.jump.maxLeapDistance, // Old: 6.2 -> New: 9.3 (1.5x reach)
    slide: BOSS_ATTACK_CONFIG.slide.distance,
    downward: 0.0,
    spin360: 0.0,
    kick: 0.0,
  },

  // 8. Heal Punish Behavior (punish player healing with jump slam when within valid jump range)
  punishHealWithJump: BOSS_ATTACK_CONFIG.jump.punishHeal,
  jumpPunishMinRange: BOSS_ATTACK_CONFIG.jump.punishMinRange, // Old: 2.8 -> New: 4.2 (1.5x)
  jumpPunishMaxRange: BOSS_ATTACK_CONFIG.jump.punishMaxRange, // Old: 8.2 -> New: 12.3 (1.5x)

  // 9. Malenia-Style Directional Jump Reposition Configuration
  repositionCooldownPhase1: 4.5,
  repositionCooldownPhase2: 3.0,
  repositionPreAlignMaxDuration: 0.48,
  repositionWindupTurnRateDegPerSec: 180,
  repositionAirTurnRateDegPerSec: 20,
  repositionRecoveryTurnRateDegPerSec: 90,
  repositionHitWindow: 2.2,
  repositionHitBurstCount: 2,
  repositionFlankDelay: 0.65,
  // Edit these per-direction tables to tune jump distance (m), vertical arc height (m),
  // playback speed (higher = faster, lower = slower), and mid-air apex hang-time slow-down [0..0.85]
  repositionDistances: {
    front: 6.8,
    back: 7.2,
    left: 6.4,
    right: 6.4,
  } as Record<BossDodgeDirection, number>,
  repositionJumpHeights: {
    front: 0.60,
    back: 0.66,
    left: 0.56,
    right: 0.56,
  } as Record<BossDodgeDirection, number>,
  repositionTimeScales: {
    front: 0.92, // Fast, snappy forward gap-close pounce
    back: 0.52,  // Slower, lingering backward evade
    left: 0.42,  // Slower circling/flanking glide
    right: 0.42, // Slower circling/flanking glide
  } as Record<BossDodgeDirection, number>,
  repositionAirSlowdowns: {
    front: 0.15, // Minimal apex stall on fast forward lunge
    back: 0.64,  // Strong mid-air float before landing
    left: 0.60,  // Strong mid-air float while circling
    right: 0.60, // Strong mid-air float while circling
  } as Record<BossDodgeDirection, number>,
};

export const FULL_BODY_EXEMPT_CLIPS = new Set(['attack_jump', 'attack_360', 'attack_slide', 'taunt_battlecry']);

export type BossSubgoalType =
  | 'STRAFE_INSPECT'
  | 'APPROACH'
  | 'ATTACK'
  | 'COMBO_CHECK'
  | 'REPOSITION_ALIGN'
  | 'REPOSITION_JUMP';

export type RepositionIntent = 'evade' | 'escape_flank' | 'circle' | 'engage';

export interface BossSubgoal {
  type: BossSubgoalType;
  duration?: number;
  timer?: number;
  attack?: AttackDefinition;
  strafeDir?: 1 | -1;
  preferredDistance?: number;
  maxDistance?: number;
  dodgeDir?: BossDodgeDirection;
  intent?: RepositionIntent;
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
  public repositionCooldown = 0;
  public recentHitTimestamps: number[] = [];
  public flankExposureTimer = 0;
  private elapsedClock = 0;
  private lastJumpIntent: RepositionIntent = 'evade';
  private repositionTimer = 0;
  private repositionDuration = 0.8;
  private hasPerformedAttackSinceJump = true;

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
    this.repositionCooldown = 0;
    this.recentHitTimestamps = [];
    this.flankExposureTimer = 0;
    this.elapsedClock = 0;
    this.repositionTimer = 0;
    this.repositionDuration = 0.8;
    this.hasPerformedAttackSinceJump = true;
    this.jumpAirSteerAccumRad = 0;
    this.isRadialClosing = false;
    this.isRadialBacking = false;
  }

  public onDamaged(_damage: number, _poiseDamage: number): void {
    this.recentHitTimestamps.push(this.elapsedClock);
    const cutoff = this.elapsedClock - BOSS_CONFIG.repositionHitWindow;
    this.recentHitTimestamps = this.recentHitTimestamps.filter((t) => t >= cutoff);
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
    this.hasPerformedAttackSinceJump = true;

    const speedMod = this.getAttackPlaybackSpeed(attack);
    const clipName = attack.animationClip || 'attack_heavy';
    // Play boss attack clips scaled by phase speed and per-attack tuning (e.g., slower weightier slide)
    b.startAttackAction(clipName, speedMod);
  }

  private getAttackPlaybackSpeed(attack: AttackDefinition | null): number {
    const baseSpeed = this.boss.isPhase2 ? BOSS_CONFIG.attackSpeedPhase2 : BOSS_CONFIG.attackSpeedPhase1;
    const clipScale =
      attack?.animationClip === 'attack_slide' ? BOSS_ATTACK_CONFIG.slide.playbackSpeedScale : 1.0;
    return baseSpeed * clipScale;
  }

  public canTriggerRepositionJump(): boolean {
    return (
      this.repositionCooldown <= 0 &&
      typeof (this.boss as any).startRepositionJump === 'function'
    );
  }

  public update(
    dt: number,
    player: PlayerCombatSnapshot,
    arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;
    this.elapsedClock += dt;
    this.repositionCooldown = Math.max(0, this.repositionCooldown - dt);

    const hitCutoff = this.elapsedClock - BOSS_CONFIG.repositionHitWindow;
    if (this.recentHitTimestamps.length > 0 && this.recentHitTimestamps[0] < hitCutoff) {
      this.recentHitTimestamps = this.recentHitTimestamps.filter((t) => t >= hitCutoff);
    }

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

    // Track how long the player lingers behind/flanking the boss
    const dist = b.distanceTo(player.position);
    if (!this.isFacingTarget(player.position, 1.25) && dist <= 5.5) {
      this.flankExposureTimer += dt;
    } else {
      this.flankExposureTimer = Math.max(0, this.flankExposureTimer - dt * 3.0);
    }

    if (b.state === 'reposition') {
      this.updateRepositionJump(dt, player, arena, arenaRadius);
      return;
    }

    if (this.checkAndExecuteHealPunish(player)) {
      return;
    }

    // Emergency Malenia-style evade jump if burst-hit while idle, moving, or late recovery
    const inEmergencyCancelState =
      b.state === 'idle' ||
      b.state === 'approach' ||
      (b.state === 'recovery' &&
        b.currentAttack &&
        b.attackTimer >= (b.currentAttack.startup + b.currentAttack.active + b.currentAttack.recovery * 0.45) /
          (b.isPhase2 ? BOSS_CONFIG.attackSpeedPhase2 : BOSS_CONFIG.attackSpeedPhase1));
    if (
      inEmergencyCancelState &&
      this.recentHitTimestamps.length >= BOSS_CONFIG.repositionHitBurstCount &&
      this.canTriggerRepositionJump()
    ) {
      this.recentHitTimestamps = [];
      this.triggerRepositionJump(player.position, arena, arenaRadius, 'evade');
      return;
    }

    // --- Attack State Execution ---
    if (b.state === 'windup' || b.state === 'active' || b.state === 'recovery') {
      this.updateAttackFrames(dt, player.position, player, arena, arenaRadius);
      return;
    }

    // --- Attack Cooldown & Stack Population ---
    this.updateCooldownAndEnsureSubgoal(dt);

    // If stack is completely empty, pick next goal based on player distance
    if (this.goalStack.length === 0) {
      this.evaluateNextGoalByDistance(dt, player, arena, arenaRadius);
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

  private evaluateNextGoalByDistance(
    dt: number,
    player: PlayerCombatSnapshot,
    arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;
    const playerPos = player.position;
    const dist = b.distanceTo(playerPos);

    if (dist <= 6.2 && !this.isFacingTarget(playerPos, 0.28)) {
      // If flanked persistently or attacked from behind, evade-jump & spin to face
      if (
        this.canTriggerRepositionJump() &&
        ((player.isAttacking && !this.isFacingTarget(playerPos, 1.15)) ||
          this.flankExposureTimer >= BOSS_CONFIG.repositionFlankDelay)
      ) {
        this.triggerRepositionJump(playerPos, arena, arenaRadius, 'escape_flank');
        return;
      }
      // Turn to face player using synced Turn Left / Turn Right footwork before committing to a swing
      b.state = 'idle';
      b.faceTarget(playerPos, this.maxTurnRate, dt, false);
      b.updateLocomotionWeights(dt, 0, 0);
      return;
    }
    if (dist <= 3.1) {
      // Close range (within actual blade reach): swift light slash, kick, or combo (combo weight reduced in Phase 2)
      b.stateTimer = 0;
      const roll = Math.random();
      const slideCutoff = 1.0 - BOSS_ATTACK_CONFIG.phase2.comboOpenerWeight;
      const kickCutoff = slideCutoff - BOSS_ATTACK_CONFIG.slide.closeIdleWeight;
      const opener = b.isPhase2
        ? roll < 0.45
          ? BOSS_ATTACKS.light
          : roll < kickCutoff
            ? BOSS_ATTACKS.kick
            : roll < slideCutoff
              ? BOSS_ATTACKS.slide
              : BOSS_ATTACKS.combo
        : roll < 0.34
          ? BOSS_ATTACKS.light
          : roll < 0.56
            ? BOSS_ATTACKS.kick
            : BOSS_ATTACKS.combo;
      const followup = b.isPhase2 && Math.random() < 0.5 ? BOSS_ATTACKS.spin360 : BOSS_ATTACKS.downward;
      this.queueCombo(opener, followup);
    } else if (dist <= BOSS_ATTACK_CONFIG.jump.midRangeMaxDist) {
      // Mid range: tactical surprise jump / flank reposition, Leaping Wrath slam, or approach
      b.stateTimer = 0;
      if (
        dist >= 3.6 &&
        this.canTriggerRepositionJump() &&
        this.hasPerformedAttackSinceJump &&
        Math.random() < (b.isPhase2 ? 0.45 : 0.34)
      ) {
        const intent: RepositionIntent = Math.random() < 0.55 ? 'engage' : 'circle';
        this.triggerRepositionJump(playerPos, arena, arenaRadius, intent);
        return;
      }
      if (Math.random() < BOSS_ATTACK_CONFIG.jump.midRangeTriggerChance) {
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
      // Long range: deliberate observation & turn alignment before sprinting or leaping
      b.stateTimer += dt;
      b.state = 'idle';
      b.faceTarget(playerPos, this.maxTurnRate, dt, false);
      b.updateLocomotionWeights(dt, 0, 0);
      const idleLimit = b.isPhase2 ? 0.45 : 0.75;
      if (b.stateTimer >= idleLimit) {
        b.stateTimer = 0;
        if (Math.random() < BOSS_ATTACK_CONFIG.jump.longRangeTriggerChance) {
          this.startAttack(BOSS_ATTACKS.jump);
        } else {
          this.pushSubgoal({
            type: 'APPROACH',
            duration: 2.8,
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
          this.attackCooldown = b.isPhase2 ? 0.9 + Math.random() * 0.7 : 1.8 + Math.random() * 1.4;
          this.pushSubgoal({
            type: 'STRAFE_INSPECT',
            duration: Math.min(b.isPhase2 ? 1.6 : 3.2, Math.max(0.9, this.attackCooldown)),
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

        // If player attacks into back/flank or circles persistently behind -> smart reactive evade jump
        if (
          this.canTriggerRepositionJump() &&
          dist <= 5.5 &&
          ((!this.isFacingTarget(player.position, 1.15) && player.isAttacking) ||
            this.flankExposureTimer >= BOSS_CONFIG.repositionFlankDelay)
        ) {
          this.triggerRepositionJump(player.position, arena, arenaRadius, 'escape_flank');
          return;
        }

        // If player pushes in close during strafe (< 3.2m), respond with swift counter or Phase 2 spin
        if (dist <= 3.2 && activeSubgoal.timer >= 0.5) {
          if (this.isFacingTarget(player.position, 0.42)) {
            this.goalStack.pop();
            const roll = Math.random();
            const slideCutoff = 1.0 - BOSS_ATTACK_CONFIG.phase2.comboOpenerWeight;
            const kickCutoff = slideCutoff - BOSS_ATTACK_CONFIG.slide.closeStrafeWeight;
            const opener = b.isPhase2
              ? roll < 0.45
                ? BOSS_ATTACKS.light
                : roll < kickCutoff
                  ? BOSS_ATTACKS.kick
                  : roll < slideCutoff
                    ? BOSS_ATTACKS.slide
                    : BOSS_ATTACKS.combo
              : roll < 0.36
                ? BOSS_ATTACKS.light
                : roll < 0.62
                  ? BOSS_ATTACKS.kick
                  : BOSS_ATTACKS.combo;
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

        // If player is behind boss (> ~40 deg off-axis), pivot on stepping legs and backstep if nose-to-nose
        if (!this.isFacingTarget(player.position, 0.70)) {
          b.faceTarget(player.position, this.maxTurnRate, dt, false);
          if (dist < BOSS_CONFIG.minCombatSpacing) {
            const yaw = b.group.rotation.y;
            const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
            const backSpeed = (b.isPhase2 ? BOSS_CONFIG.strafeSpeedPhase2 : BOSS_CONFIG.strafeSpeedPhase1) * 0.75;
            b.group.position.addScaledVector(fwd, -backSpeed * dt);
            b.updateLocomotionWeights(dt, 0, -0.8);
          } else {
            b.updateLocomotionWeights(dt, 0, 0);
          }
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

          // If backed near a boundary while inspecting, hop cleanly toward open arena floor
          if (activeSubgoal.timer >= 0.70 && this.canTriggerRepositionJump() && !player.isHealing) {
            this.triggerRepositionJump(player.position, arena, arenaRadius, 'circle');
            return;
          }
        }

        // Proactive Malenia-style movement around the player to inspect or launch a surprise gap-close
        if (
          activeSubgoal.timer >= 1.0 &&
          this.canTriggerRepositionJump() &&
          this.hasPerformedAttackSinceJump &&
          !player.isHealing &&
          dist <= 7.4
        ) {
          const intent: RepositionIntent =
            dist >= 4.2 && Math.random() < 0.45 ? 'engage' : 'circle';
          this.triggerRepositionJump(player.position, arena, arenaRadius, intent);
          return;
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

        // Face player with capped turn rate without interrupting walk/run stride with turn overlays
        b.faceTarget(player.position, this.maxTurnRate, dt, true);

        const dist = b.distanceTo(player.position);
        const sprintThreshold = b.isPhase2
          ? BOSS_ATTACK_CONFIG.phase2.sprintThresholdDist
          : BOSS_CONFIG.runThresholdDist;
        const shouldSprint = dist > sprintThreshold;
        const speed = shouldSprint
          ? b.isPhase2
            ? BOSS_CONFIG.runSpeedPhase2
            : BOSS_CONFIG.runSpeedPhase1
          : b.isPhase2
            ? BOSS_CONFIG.approachSpeedPhase2
            : BOSS_CONFIG.approachSpeedPhase1;
        const yaw = b.group.rotation.y;
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();

        b.group.position.addScaledVector(fwd, speed * dt);

        // Blend smoothly between forward walk (1.0) and sprint run (2.0) when far away
        b.updateLocomotionWeights(dt, 0, shouldSprint ? 2.0 : 1.0);

        // Gap-Closing Running Combos:
        // When closing in while sprinting and facing the player, smoothly commit into running combo:
        if ((shouldSprint || b.isPhase2) && activeSubgoal.timer >= 0.28 && this.isFacingTarget(player.position, 0.48)) {
          // 1. Run -> Slide Attack Combo at mid/close-mid range
          if (
            dist <= BOSS_ATTACK_CONFIG.slide.approachMaxDist &&
            dist >= BOSS_ATTACK_CONFIG.slide.approachMinDist
          ) {
            this.goalStack.pop();
            this.startAttack(BOSS_ATTACKS.slide);
            return;
          }
          // 2. Run -> Jump Attack Combo at extended mid/long range (1.5x reach)
          if (
            dist <= BOSS_ATTACK_CONFIG.jump.approachMaxRange &&
            dist >= BOSS_ATTACK_CONFIG.jump.approachMinRange &&
            Math.random() < BOSS_ATTACK_CONFIG.jump.approachTriggerChance
          ) {
            this.goalStack.pop();
            this.startAttack(BOSS_ATTACKS.jump);
            return;
          }
        }

        // Occasional surprise hop during mid-range approach to flank or close fast
        if (
          dist >= 4.2 &&
          dist <= 5.8 &&
          activeSubgoal.timer >= 0.55 &&
          this.canTriggerRepositionJump() &&
          this.hasPerformedAttackSinceJump &&
          Math.random() < 0.18 * dt * 10
        ) {
          this.triggerRepositionJump(
            player.position,
            arena,
            arenaRadius,
            Math.random() < 0.6 ? 'engage' : 'circle',
          );
          return;
        }

        const prefDist = activeSubgoal.preferredDistance ?? BOSS_CONFIG.approachPreferredDist;
        const maxTime = activeSubgoal.duration ?? 2.2;
        if (dist <= prefDist || activeSubgoal.timer >= maxTime) {
          this.goalStack.pop();
          if (this.goalStack.length === 0) {
            if (!this.isFacingTarget(player.position, 0.42)) {
              // Player slipped behind/flanked: reactive jump evade or turn/spin360
              if (this.canTriggerRepositionJump() && this.flankExposureTimer >= BOSS_CONFIG.repositionFlankDelay) {
                this.triggerRepositionJump(player.position, arena, arenaRadius, 'escape_flank');
              } else if (b.isPhase2 && dist <= 3.5) {
                this.startAttack(BOSS_ATTACKS.spin360);
              } else {
                b.state = 'idle';
                b.faceTarget(player.position, this.maxTurnRate, dt, false);
              }
            } else if (dist > 3.6) {
              if (this.canTriggerRepositionJump() && Math.random() < 0.35) {
                this.triggerRepositionJump(player.position, arena, arenaRadius, 'engage');
              } else if (Math.random() < BOSS_ATTACK_CONFIG.slide.approachFinishWeight) {
                this.startAttack(BOSS_ATTACKS.slide);
              } else {
                this.startAttack(BOSS_ATTACKS.jump);
              }
            } else {
              const roll = Math.random();
              if (b.isPhase2 && roll < 0.25) {
                this.startAttack(BOSS_ATTACKS.spin360);
              } else if (roll < 0.48) {
                this.queueCombo(BOSS_ATTACKS.light, BOSS_ATTACKS.downward);
              } else if (roll < 0.70) {
                this.startAttack(BOSS_ATTACKS.slide);
              } else if (roll < 0.85) {
                this.queueCombo(BOSS_ATTACKS.combo, BOSS_ATTACKS.downward);
              } else {
                this.startAttack(BOSS_ATTACKS.downward);
              }
            }
          }
        }
        break;
      }

      case 'REPOSITION_ALIGN': {
        activeSubgoal.timer = (activeSubgoal.timer ?? 0) + dt;
        b.state = 'idle';
        b.faceTarget(player.position, this.maxTurnRate * 1.6, dt, false);
        b.updateLocomotionWeights(dt, 0, 0);

        const maxWait = activeSubgoal.duration ?? BOSS_CONFIG.repositionPreAlignMaxDuration;
        if (this.isFacingTarget(player.position, 0.24) || activeSubgoal.timer >= maxWait) {
          this.launchRepositionJump(
            player.position,
            arena,
            arenaRadius,
            activeSubgoal.intent ?? 'evade',
            activeSubgoal.dodgeDir,
          );
        }
        break;
      }

      case 'REPOSITION_JUMP': {
        this.updateRepositionJump(dt, player, arena, arenaRadius);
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
  public updateAttackFrames(
    dt: number,
    playerPos: THREE.Vector3,
    player?: PlayerCombatSnapshot,
    arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;
    if (!b.currentAttack) {
      b.state = 'idle';
      this.isAttackActiveFrames = false;
      b.endAttackAction();
      return;
    }

    b.attackTimer += dt;
    const speedMod = this.getAttackPlaybackSpeed(b.currentAttack);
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
      // If player rushes in swinging during late recovery, cancel out into a reactive evade jump
      if (
        !willCheckCombo &&
        recoveryElapsed >= recovery * 0.55 &&
        player?.isAttacking &&
        b.distanceTo(playerPos) <= 2.85 &&
        this.canTriggerRepositionJump()
      ) {
        this.triggerRepositionJump(playerPos, arena, arenaRadius, 'evade');
        return;
      }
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
        this.attackCooldown = b.isPhase2
          ? BOSS_ATTACK_CONFIG.phase2.attackCooldownMin +
            Math.random() * BOSS_ATTACK_CONFIG.phase2.attackCooldownRange
          : 1.8 + Math.random() * 1.4; // 1.8s–3.2s breathing room in Phase 1
        this.pushSubgoal({
          type: 'STRAFE_INSPECT',
          duration: Math.min(b.isPhase2 ? 1.6 : 3.2, Math.max(0.9, this.attackCooldown)),
          timer: 0,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
        });
      }
    }
  }

  /**
   * Evaluates all 4 directional jump options against arena bounds & raycast obstacles,
   * then selects the highest-scoring unobstructed vector for the given tactical intent.
   */
  public selectSmartJumpDirection(
    playerPos: THREE.Vector3,
    arena?: any,
    arenaRadius = 21.0,
    intent: RepositionIntent = 'evade',
    preferredSide?: 1 | -1,
  ): { dir: BossDodgeDirection; worldMoveDir: THREE.Vector3; distance: number } {
    const b = this.boss;
    const bossPos = b.group.position;
    const bRadius = b.radius ?? 1.1;
    const toPlayer = playerPos.clone().sub(bossPos);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const targetYaw =
      dist > 1e-4 ? Math.atan2(-toPlayer.x, -toPlayer.z) : b.group.rotation.y;
    const fwdToPlayer = new THREE.Vector3(-Math.sin(targetYaw), 0, -Math.cos(targetYaw)).normalize();
    const rightToPlayer = new THREE.Vector3(Math.cos(targetYaw), 0, -Math.sin(targetYaw)).normalize();
    const sideChoice: 1 | -1 = preferredSide ?? (this.strafeDir || 1);
    const safeMaxR = arenaRadius - bRadius - 0.6;
    const obstacles = arena?.getCollisionObstacles ? arena.getCollisionObstacles() : [];

    // Compute which side player is currently relative to boss facing so flank escapes go opposite
    const bossRight = new THREE.Vector3(
      Math.cos(b.group.rotation.y),
      0,
      -Math.sin(b.group.rotation.y),
    ).normalize();
    const playerSideDot = dist > 1e-4 ? toPlayer.clone().normalize().dot(bossRight) : 0;

    const candidates: Array<{
      dir: BossDodgeDirection;
      worldMoveDir: THREE.Vector3;
      distance: number;
      baseScore: number;
    }> = [
      {
        dir: 'back',
        worldMoveDir: fwdToPlayer.clone().negate(),
        distance: BOSS_CONFIG.repositionDistances.back,
        baseScore:
          intent === 'evade'
            ? 1.0
            : intent === 'escape_flank'
              ? 0.78
              : intent === 'circle'
                ? 0.30
                : 0.15,
      },
      {
        dir: 'left',
        worldMoveDir: rightToPlayer
          .clone()
          .multiplyScalar(-1)
          .addScaledVector(fwdToPlayer, intent === 'circle' || intent === 'engage' ? 0.36 : -0.32)
          .normalize(),
        distance: BOSS_CONFIG.repositionDistances.left,
        baseScore:
          intent === 'circle'
            ? (sideChoice === -1 ? 1.0 : 0.85)
            : intent === 'escape_flank'
              ? (playerSideDot > 0 ? 1.0 : 0.82)
              : intent === 'evade'
                ? 0.84
                : 0.82,
      },
      {
        dir: 'right',
        worldMoveDir: rightToPlayer
          .clone()
          .addScaledVector(fwdToPlayer, intent === 'circle' || intent === 'engage' ? 0.36 : -0.32)
          .normalize(),
        distance: BOSS_CONFIG.repositionDistances.right,
        baseScore:
          intent === 'circle'
            ? (sideChoice === 1 ? 1.0 : 0.85)
            : intent === 'escape_flank'
              ? (playerSideDot < 0 ? 1.0 : 0.82)
              : intent === 'evade'
                ? 0.84
                : 0.82,
      },
      {
        dir: 'front',
        worldMoveDir:
          intent === 'engage' && dist > 3.6
            ? fwdToPlayer.clone()
            : fwdToPlayer.clone().addScaledVector(rightToPlayer, sideChoice * 0.48).normalize(),
        distance:
          intent === 'engage' && dist > 3.6
            ? Math.min(BOSS_CONFIG.repositionDistances.front, Math.max(2.4, dist - 2.05))
            : BOSS_CONFIG.repositionDistances.front,
        baseScore:
          intent === 'engage'
            ? (dist > 3.6 ? 1.0 : 0.45)
            : intent === 'circle'
              ? (dist > 4.4 ? 0.65 : 0.25)
              : intent === 'escape_flank'
                ? 0.65
                : 0.40,
      },
    ];

    const rayOrigin = bossPos.clone();
    rayOrigin.y = 1.0;

    let bestClear: {
      dir: BossDodgeDirection;
      worldMoveDir: THREE.Vector3;
      distance: number;
      score: number;
    } | null = null;
    let bestFallback: {
      dir: BossDodgeDirection;
      worldMoveDir: THREE.Vector3;
      distance: number;
      clearance: number;
    } | null = null;

    for (const cand of candidates) {
      const midPos = bossPos.clone().addScaledVector(cand.worldMoveDir, cand.distance * 0.5);
      const endPos = bossPos.clone().addScaledVector(cand.worldMoveDir, cand.distance);

      let isClear = midPos.length() <= safeMaxR && endPos.length() <= safeMaxR;
      let obstacleDist = Math.max(0, safeMaxR - bossPos.length());

      if (obstacles.length > 0) {
        this.raycaster.set(rayOrigin, cand.worldMoveDir);
        this.raycaster.far = cand.distance + bRadius + 0.6;
        const hits = this.raycaster.intersectObjects(obstacles, false);
        if (hits.length > 0 && hits[0].distance <= cand.distance + bRadius + 0.5) {
          isClear = false;
          obstacleDist = Math.min(obstacleDist, Math.max(0, hits[0].distance - bRadius - 0.5));
        }
      }

      if (isClear) {
        const opennessBonus = Math.max(0, safeMaxR - endPos.length()) * 0.03;
        const score = cand.baseScore + opennessBonus;
        if (!bestClear || score > bestClear.score) {
          bestClear = {
            dir: cand.dir,
            worldMoveDir: cand.worldMoveDir,
            distance: cand.distance,
            score,
          };
        }
      } else {
        if (!bestFallback || obstacleDist > bestFallback.clearance) {
          bestFallback = {
            dir: cand.dir,
            worldMoveDir: cand.worldMoveDir,
            distance: Math.max(1.5, obstacleDist),
            clearance: obstacleDist,
          };
        }
      }
    }

    if (bestClear) {
      return {
        dir: bestClear.dir,
        worldMoveDir: bestClear.worldMoveDir,
        distance: bestClear.distance,
      };
    }

    return {
      dir: bestFallback?.dir ?? 'front',
      worldMoveDir: bestFallback?.worldMoveDir ?? fwdToPlayer,
      distance: bestFallback?.distance ?? 2.0,
    };
  }

  public triggerRepositionJump(
    playerPos: THREE.Vector3,
    arena?: any,
    arenaRadius = 21.0,
    intent: RepositionIntent = 'evade',
    forcedDir?: BossDodgeDirection,
    skipAlign = false,
  ): BossDodgeDirection | undefined {
    const b = this.boss;
    // Take a brief grounded step-turn beat to face the player before launching if flanked/off-axis
    if (!skipAlign && !this.isFacingTarget(playerPos, 0.30)) {
      this.clearGoalStack();
      b.state = 'idle';
      this.isAttackActiveFrames = false;
      this.flankExposureTimer = 0;
      this.pushSubgoal({
        type: 'REPOSITION_ALIGN',
        dodgeDir: forcedDir,
        intent,
        duration: BOSS_CONFIG.repositionPreAlignMaxDuration,
        timer: 0,
      });
      return forcedDir;
    }

    return this.launchRepositionJump(playerPos, arena, arenaRadius, intent, forcedDir);
  }

  private launchRepositionJump(
    playerPos: THREE.Vector3,
    arena?: any,
    arenaRadius = 21.0,
    intent: RepositionIntent = 'evade',
    forcedDir?: BossDodgeDirection,
  ): BossDodgeDirection {
    const b = this.boss;
    const selection = this.selectSmartJumpDirection(playerPos, arena, arenaRadius, intent);
    const chosenDir = forcedDir ?? selection.dir;

    let worldMoveDir = selection.worldMoveDir;
    let jumpDist = selection.distance;
    if (forcedDir && forcedDir !== selection.dir) {
      const yaw = b.group.rotation.y;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
      if (forcedDir === 'front') worldMoveDir = fwd;
      else if (forcedDir === 'back') worldMoveDir = fwd.negate();
      else if (forcedDir === 'left') worldMoveDir = right.negate();
      else worldMoveDir = right;
      jumpDist = BOSS_CONFIG.repositionDistances[forcedDir];
    }

    const timeScale = BOSS_CONFIG.repositionTimeScales[chosenDir] ?? 0.45;
    const jumpHeight = BOSS_CONFIG.repositionJumpHeights[chosenDir] ?? 0.60;
    this.clearGoalStack();
    this.isAttackActiveFrames = false;
    this.flankExposureTimer = 0;
    this.hasPerformedAttackSinceJump = false;
    this.lastJumpIntent = intent;
    this.repositionTimer = 0;
    this.repositionCooldown = b.isPhase2
      ? BOSS_CONFIG.repositionCooldownPhase2
      : BOSS_CONFIG.repositionCooldownPhase1;

    const animDur = (b as any).startRepositionJump?.(chosenDir, worldMoveDir, jumpDist, jumpHeight, timeScale) ?? 1.4;
    this.repositionDuration = Math.max(0.85, animDur);

    this.pushSubgoal({
      type: 'REPOSITION_JUMP',
      dodgeDir: chosenDir,
      intent,
      duration: this.repositionDuration,
      timer: 0,
    });
    return chosenDir;
  }

  private updateRepositionJump(
    dt: number,
    player: PlayerCombatSnapshot,
    _arena?: any,
    arenaRadius = 21.0,
  ): void {
    const b = this.boss;
    this.repositionTimer += dt;
    const subgoal = this.getCurrentSubgoal();
    if (subgoal && subgoal.type === 'REPOSITION_JUMP') {
      subgoal.timer = this.repositionTimer;
    }

    // Align smoothly on grounded Windup/Recovery, and keep airborne heading nearly locked (no awkward mid-air spin)
    const phase = b.kinematicController?.currentPhase ?? 'Airborne';
    const turnRateDeg =
      phase === 'Windup'
        ? BOSS_CONFIG.repositionWindupTurnRateDegPerSec
        : phase === 'Airborne'
          ? BOSS_CONFIG.repositionAirTurnRateDegPerSec
          : BOSS_CONFIG.repositionRecoveryTurnRateDegPerSec;
    const dx = player.position.x - b.group.position.x;
    const dz = player.position.z - b.group.position.z;
    const targetAngle = Math.atan2(-dx, -dz);
    let diff = targetAngle - b.group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const maxStep = THREE.MathUtils.degToRad(turnRateDeg) * dt;
    if (Math.abs(diff) > 0.01) {
      b.group.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), maxStep);
    }

    // Keep inside safe arena radius
    const maxR = arenaRadius - (b.radius ?? 1.1) - 0.5;
    const dSq = b.group.position.x * b.group.position.x + b.group.position.z * b.group.position.z;
    if (dSq > maxR * maxR) {
      const len = Math.sqrt(dSq);
      b.group.position.x = (b.group.position.x / len) * maxR;
      b.group.position.z = (b.group.position.z / len) * maxR;
    }

    const isFinished =
      typeof (b as any).isRepositionJumpFinished === 'function'
        ? (b as any).isRepositionJumpFinished() || this.repositionTimer >= 3.0
        : this.repositionTimer >= this.repositionDuration;

    if (isFinished) {
      b.group.position.y = 0;
      this.clearGoalStack();
      const dist = b.distanceTo(player.position);
      const isFacing = this.isFacingTarget(player.position, 0.72);
      const shouldSurpriseCounter =
        isFacing &&
        dist <= 4.1 &&
        (this.lastJumpIntent === 'engage' ||
          (this.lastJumpIntent === 'circle' && Math.random() < (b.isPhase2 ? 0.65 : 0.5)) ||
          (this.lastJumpIntent === 'evade' && Math.random() < (b.isPhase2 ? 0.55 : 0.35)));

      if (shouldSurpriseCounter) {
        const r = Math.random();
        if (b.isPhase2 && dist <= 3.6 && r < 0.3) {
          this.startAttack(BOSS_ATTACKS.spin360);
        } else if (r < 0.72) {
          this.queueCombo(BOSS_ATTACKS.light, BOSS_ATTACKS.downward);
        } else {
          this.startAttack(BOSS_ATTACKS.light);
        }
        return;
      }

      // Smoothly transition into inspection strafe (or sprint approach if far)
      if ((b as any).returnToLocomotion) {
        (b as any).returnToLocomotion(0.18);
      } else {
        b.endAttackAction?.(0.18);
      }
      b.state = 'idle';
      this.attackCooldown = 0.75 + Math.random() * 0.85;
      if (dist > 7.5 && this.lastJumpIntent === 'engage') {
        this.pushSubgoal({
          type: 'APPROACH',
          duration: 2.5,
          timer: 0,
          preferredDistance: BOSS_CONFIG.approachPreferredDist,
        });
      } else {
        this.pushSubgoal({
          type: 'STRAFE_INSPECT',
          duration: 1.4 + Math.random() * 0.9,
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
      kc?.setJumpTargetDistance?.(dist - BOSS_ATTACK_CONFIG.jump.landingOffsetFromTarget);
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
    const roarCfg = BOSS_ATTACK_CONFIG.phase2Roar;
    b.stateTimer += dt;
    this.isAttackActiveFrames = false;
    if (playerPos) {
      b.faceTarget(playerPos, this.maxTurnRate, dt);
    }
    b.telegraphGlow = Math.sin(b.stateTimer * 8.0) * 0.5 + 0.5;

    // Exact-frame roar shockwave trigger at frame 15 (~0.48s at 1.0x -> 0.64s at 0.75x)
    if (b.stateTimer >= roarCfg.roarBurstTimeSec && !b.hasTriggeredRoarShockwave) {
      b.hasTriggeredRoarShockwave = true;
      b.weapon.enablePhase2LightningFlame();
      b.vfxSystem?.spawnRoarShockwave(b.position, roarCfg.maxRadius);
      b.onRoarShockwave?.(b.position);

      if (playerPos) {
        const knockbackDir = new THREE.Vector3().subVectors(playerPos, b.position);
        knockbackDir.y = 0;
        const dist = knockbackDir.length();
        if (dist > 0.001) {
          knockbackDir.normalize();
        } else {
          knockbackDir.set(0, 0, 1);
        }
        const maxRoarRadius = roarCfg.maxRadius;
        if (dist <= maxRoarRadius) {
          const falloff = 1.0 - Math.min(1.0, dist / maxRoarRadius);
          const force =
            roarCfg.knockbackMaxForce *
            (roarCfg.knockbackMinFactor + roarCfg.knockbackFalloffWeight * falloff);
          b.onRoarKnockback?.(knockbackDir, force, dist);
        }
      }
    }

    if (b.stateTimer >= roarCfg.recoveryBlendStartSec) {
      (b as any).beginRecoveryBlendToIdle?.(roarCfg.recoveryBlendFadeSec);
    }
    if (b.stateTimer >= roarCfg.totalDurationSec) {
      b.state = 'idle';
      b.stateTimer = 0;
      b.telegraphGlow = 0;
      this.clearGoalStack();
      this.attackCooldown = roarCfg.postRoarAttackCooldown;
      this.pushSubgoal({
        type: 'APPROACH',
        duration: BOSS_ATTACK_CONFIG.phase2.postRoarApproachDuration,
        timer: 0,
        preferredDistance: BOSS_CONFIG.approachPreferredDist,
      });
      (b as any).returnToLocomotion
        ? (b as any).returnToLocomotion(roarCfg.exitBlendFadeSec)
        : b.playAction('idle', roarCfg.exitBlendFadeSec);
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
