import * as THREE from 'three';
import type { AttackDefinition } from '../../../combat/FrameCombat';
import type {
  BossActionId,
  BossDodgeDirection,
  BossMeleeActionId,
} from '../../../config/boss/actions/types';
import type { PlayerCombatSnapshot, RepositionIntent } from '../BossAI';
import { DownwardCleaveAction } from './DownwardCleaveAction';
import {
  FULL_BODY_EXEMPT_CLIPS,
  type BossActionHost,
  type IBossAction,
} from './IBossAction';
import { JumpAttackAction } from './JumpAttackAction';
import { LightSlashAction } from './LightSlashAction';
import { Phase2RoarAction } from './Phase2RoarAction';
import { RepositionDodgeAction } from './RepositionDodgeAction';
import { SlashComboAction } from './SlashComboAction';
import { SlideAttackAction } from './SlideAttackAction';
import { SpartanKickAction } from './SpartanKickAction';
import { SpinMaelstromAction } from './SpinMaelstromAction';

/**
 * Pre-allocates all 9 concrete boss action instances once at spawn inside a registry map
 * and swaps `currentAction` by reference with zero runtime object allocations.
 * Also owns active melee/swing/trail flags migrated from BossCharacter.
 */
export class BossActionRunner {
  public readonly lightSlashAction: LightSlashAction;
  public readonly downwardCleaveAction: DownwardCleaveAction;
  public readonly slashComboAction: SlashComboAction;
  public readonly spinMaelstromAction: SpinMaelstromAction;
  public readonly spartanKickAction: SpartanKickAction;
  public readonly slideAttackAction: SlideAttackAction;
  public readonly jumpAttackAction: JumpAttackAction;
  public readonly phase2RoarAction: Phase2RoarAction;
  public readonly repositionDodgeAction: RepositionDodgeAction;

  private readonly actions = new Map<BossActionId, IBossAction>();
  public currentAction: IBossAction | null = null;

  // Move-level runtime state previously loose on BossCharacter
  public currentAttack: AttackDefinition | null = null;
  public attackTimer = 0;
  public hasHitCurrentSwing = false;
  public hasSpawnedSlashArc = false;
  public hasTriggeredGroundSlam = false;
  public hasTriggeredRoarShockwave = false;
  public isAttackActiveFrames = false;
  public isBossTrailActive = false;

  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    this.lightSlashAction = new LightSlashAction(fullBodyExemptClips);
    this.downwardCleaveAction = new DownwardCleaveAction(fullBodyExemptClips);
    this.slashComboAction = new SlashComboAction(fullBodyExemptClips);
    this.spinMaelstromAction = new SpinMaelstromAction(fullBodyExemptClips);
    this.spartanKickAction = new SpartanKickAction(fullBodyExemptClips);
    this.slideAttackAction = new SlideAttackAction(fullBodyExemptClips);
    this.jumpAttackAction = new JumpAttackAction(fullBodyExemptClips);
    this.phase2RoarAction = new Phase2RoarAction();
    this.repositionDodgeAction = new RepositionDodgeAction();

    this.actions.set('light', this.lightSlashAction);
    this.actions.set('downward', this.downwardCleaveAction);
    this.actions.set('combo', this.slashComboAction);
    this.actions.set('jump', this.jumpAttackAction);
    this.actions.set('spin360', this.spinMaelstromAction);
    this.actions.set('kick', this.spartanKickAction);
    this.actions.set('slide', this.slideAttackAction);
    this.actions.set('phase2Roar', this.phase2RoarAction);
    this.actions.set('repositionDodge', this.repositionDodgeAction);
  }

  public resolveMeleeActionId(attack: AttackDefinition | null): BossMeleeActionId {
    switch (attack?.animationClip) {
      case 'attack_light':
        return 'light';
      case 'attack_combo':
        return 'combo';
      case 'attack_jump':
        return 'jump';
      case 'attack_360':
        return 'spin360';
      case 'kick':
        return 'kick';
      case 'attack_slide':
        return 'slide';
      case 'attack_heavy':
      default:
        return 'downward';
    }
  }

  public getAction(id: BossActionId): IBossAction | undefined {
    return this.actions.get(id);
  }

  public startMeleeAction(host: BossActionHost, attack: AttackDefinition): IBossAction {
    if (this.currentAction) {
      this.currentAction.exit(host);
    }
    const id = this.resolveMeleeActionId(attack);
    const next = this.actions.get(id) ?? this.downwardCleaveAction;
    this.currentAction = next;
    next.enter(host, attack);
    return next;
  }

  public startPhase2Roar(host: BossActionHost): Phase2RoarAction {
    if (this.currentAction) {
      this.currentAction.exit(host);
    }
    this.currentAction = this.phase2RoarAction;
    this.phase2RoarAction.enter(host, null);
    return this.phase2RoarAction;
  }

  public startRepositionDodge(
    host: BossActionHost,
    playerPos: THREE.Vector3,
    arena: unknown,
    arenaRadius: number,
    intent: RepositionIntent,
    forcedDir?: BossDodgeDirection,
  ): BossDodgeDirection {
    if (this.currentAction) {
      this.currentAction.exit(host);
    }
    this.currentAction = this.repositionDodgeAction;
    this.repositionDodgeAction.enter(host, null);
    return this.repositionDodgeAction.launch(
      host,
      playerPos,
      arena,
      arenaRadius,
      intent,
      forcedDir,
    );
  }

  public updateMeleeFrame(
    host: BossActionHost,
    dt: number,
    playerPos: THREE.Vector3,
    player: PlayerCombatSnapshot | undefined,
    arena: unknown,
    arenaRadius: number,
  ): void {
    const id = this.resolveMeleeActionId(host.boss.currentAttack);
    const expected = this.actions.get(id) ?? this.downwardCleaveAction;
    if (this.currentAction !== expected) {
      if (this.currentAction) {
        this.currentAction.exit(host);
      }
      this.currentAction = expected;
      expected.enter(host, host.boss.currentAttack);
    }
    expected.update(host, dt, playerPos, player, arena, arenaRadius);
  }

  public updatePhase2Roar(
    host: BossActionHost,
    dt: number,
    playerPos?: THREE.Vector3,
  ): void {
    if (this.currentAction !== this.phase2RoarAction) {
      if (this.currentAction) {
        this.currentAction.exit(host);
      }
      this.currentAction = this.phase2RoarAction;
      this.phase2RoarAction.enter(host, null);
    }
    this.phase2RoarAction.update(host, dt, playerPos, undefined, undefined, 21.0);
  }

  public updateRepositionDodge(
    host: BossActionHost,
    dt: number,
    player: PlayerCombatSnapshot,
    arena: unknown,
    arenaRadius: number,
  ): void {
    if (this.currentAction !== this.repositionDodgeAction) {
      this.currentAction = this.repositionDodgeAction;
    }
    this.repositionDodgeAction.update(host, dt, player.position, player, arena, arenaRadius);
  }

  public cancel(host?: BossActionHost): void {
    if (this.currentAction && host) {
      this.currentAction.exit(host);
    }
    this.currentAction = null;
    this.currentAttack = null;
    this.attackTimer = 0;
    this.hasHitCurrentSwing = false;
    this.hasSpawnedSlashArc = false;
    this.hasTriggeredGroundSlam = false;
    this.hasTriggeredRoarShockwave = false;
    this.isAttackActiveFrames = false;
    this.isBossTrailActive = false;
  }

  public reset(host?: BossActionHost): void {
    this.cancel(host);
  }
}
