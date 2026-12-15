import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import { PLAYER_CONFIG } from '../../../config/player/player.config';

export type PlayerState = 'idle' | 'moving' | 'dodge' | 'attack' | 'stagger' | 'dead' | 'jumping';

export const enum PlayerLifecycleState {
  Idle = 0,
  Moving = 1,
  Dodge = 2,
  Attack = 3,
  Stagger = 4,
  Dead = 5,
  Jumping = 6,
}

export type PlayerAttackPhase = 'startup' | 'active' | 'recovery' | 'none';

export const enum PlayerAttackPhaseCode {
  None = 0,
  Startup = 1,
  Active = 2,
  Recovery = 3,
}

/**
 * Single-responsibility state owner for Player stats, combat phases, dodge i-frames,
 * airborne physics, locomotion inertia, and Estus drinking progress. Zero hot-loop allocations.
 */
export class PlayerCombatState {
  // Core Vitals
  public maxHp: number = PLAYER_CONFIG.stats.maxHp;
  public hp: number = PLAYER_CONFIG.stats.maxHp;
  public maxStamina: number = PLAYER_CONFIG.stats.maxStamina;
  public stamina: number = PLAYER_CONFIG.stats.maxStamina;
  public staminaRegenDelay = 0;

  // Lifecycle State
  public state: PlayerState = 'idle';
  public lifecycleState: PlayerLifecycleState = PlayerLifecycleState.Idle;

  // Combat Frame Data
  public currentAttack: AttackDefinition | null = null;
  public attackTimer = 0;
  public attackPhase: PlayerAttackPhase = 'none';
  public attackPhaseCode: PlayerAttackPhaseCode = PlayerAttackPhaseCode.None;
  public comboStep = 0;
  public comboQueued = false;
  public hasHitCurrentSwing = false;
  public hasSpawnedSlashArc = false;

  // Dodge Frame Data
  public dodgeTimer = 0;
  public readonly dodgeDirection = new THREE.Vector3();
  public isInvulnerable = false;
  public isIFrameVisualActive = false;

  // Stagger
  public staggerTimer = 0;

  // Jump & Airborne Physics
  public isGrounded = true;
  public verticalVelocity = 0;
  public isAirborneAttack = false;

  // Estus Drinking Overlay State
  public isDrinking = false;
  public drinkTimer = 0;
  public hasHealedDuringDrink = false;
  public maxHealCharges: number = PLAYER_CONFIG.flask.maxCharges;
  public healCharges: number = PLAYER_CONFIG.flask.maxCharges;

  // Locomotion Inertia
  public isPivot180 = false;
  public pivot180Timer = 0;
  public pivotTargetYaw = 0;
  public isRunStopping = false;
  public runStopTimer = 0;
  public wasSprinting = false;

  public setState(next: PlayerState): void {
    this.state = next;
    switch (next) {
      case 'idle':
        this.lifecycleState = PlayerLifecycleState.Idle;
        break;
      case 'moving':
        this.lifecycleState = PlayerLifecycleState.Moving;
        break;
      case 'dodge':
        this.lifecycleState = PlayerLifecycleState.Dodge;
        break;
      case 'attack':
        this.lifecycleState = PlayerLifecycleState.Attack;
        break;
      case 'stagger':
        this.lifecycleState = PlayerLifecycleState.Stagger;
        break;
      case 'dead':
        this.lifecycleState = PlayerLifecycleState.Dead;
        break;
      case 'jumping':
        this.lifecycleState = PlayerLifecycleState.Jumping;
        break;
    }
  }

  public setAttackPhase(phase: PlayerAttackPhase): void {
    this.attackPhase = phase;
    switch (phase) {
      case 'none':
        this.attackPhaseCode = PlayerAttackPhaseCode.None;
        break;
      case 'startup':
        this.attackPhaseCode = PlayerAttackPhaseCode.Startup;
        break;
      case 'active':
        this.attackPhaseCode = PlayerAttackPhaseCode.Active;
        break;
      case 'recovery':
        this.attackPhaseCode = PlayerAttackPhaseCode.Recovery;
        break;
    }
  }

  public clearAttackState(): void {
    this.currentAttack = null;
    this.attackTimer = 0;
    this.setAttackPhase('none');
    this.comboStep = 0;
    this.comboQueued = false;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.isAirborneAttack = false;
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.staminaRegenDelay = 0;
    this.setState('idle');

    this.clearAttackState();

    this.dodgeTimer = 0;
    this.dodgeDirection.set(0, 0, 0);
    this.isInvulnerable = false;
    this.isIFrameVisualActive = false;

    this.staggerTimer = 0;

    this.isGrounded = true;
    this.verticalVelocity = 0;

    this.isDrinking = false;
    this.drinkTimer = 0;
    this.hasHealedDuringDrink = false;
    this.healCharges = this.maxHealCharges;

    this.isPivot180 = false;
    this.pivot180Timer = 0;
    this.pivotTargetYaw = 0;
    this.isRunStopping = false;
    this.runStopTimer = 0;
    this.wasSprinting = false;
  }
}
