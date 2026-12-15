import { BOSS_ATTACK_CONFIG } from '../config/bossAttackConfig';
import type { BossCharacter } from '../entities/BossCharacter';
import type { PlayerCharacter } from '../entities/PlayerCharacter';
import type { AudioSystem } from '../systems/AudioSystem';
import type { PerformanceProfiler } from '../systems/PerformanceProfiler';

/**
 * Tracks edge-triggered player/boss state transitions to fire combat audio cues
 * and profiler markers once per transition without per-frame allocations.
 */
export class CombatAudioTriggerMonitor {
  private prevPlayerState = 'idle';
  private prevBossState = 'idle';
  private prevBossIsPhase2 = false;
  public bossStateChangedThisTick = false;

  public reset(): void {
    this.prevPlayerState = 'idle';
    this.prevBossState = 'idle';
    this.prevBossIsPhase2 = false;
    this.bossStateChangedThisTick = false;
  }

  public update(
    player: PlayerCharacter,
    boss: BossCharacter,
    audio: AudioSystem,
    profiler: PerformanceProfiler,
  ): void {
    if (player.state === 'dodge' && this.prevPlayerState !== 'dodge') {
      audio.dodgeWhoosh();
      profiler.markCombatEvent('PLAYER_DODGE');
    } else if (player.state === 'attack' && this.prevPlayerState !== 'attack') {
      audio.attackSwing(player.currentAttack?.isHeavy);
      profiler.markCombatEvent('PLAYER_ATTACK', { attack: player.currentAttack?.name });
    }
    this.prevPlayerState = player.state;

    this.bossStateChangedThisTick = boss.state !== this.prevBossState;
    if (boss.state === 'windup' && this.prevBossState !== 'windup') {
      audio.bossTelegraph();
      profiler.markCombatEvent('BOSS_WINDUP', { attack: boss.currentAttack?.name });
    } else if (boss.state === 'active' && this.prevBossState !== 'active') {
      audio.attackSwing(true);
      profiler.markCombatEvent('BOSS_ATTACK', { attack: boss.currentAttack?.name });
    }
    this.prevBossState = boss.state;

    if (boss.hp <= boss.maxHp * BOSS_ATTACK_CONFIG.phase2.audioPreloadRatio && !boss.isPhase2) {
      audio.preloadBossPhase2();
    }

    if (boss.isPhase2 && !this.prevBossIsPhase2) {
      audio.transitionToBossPhase2();
      profiler.markCombatEvent('BOSS_PHASE2_TRANSITION');
    }
    this.prevBossIsPhase2 = boss.isPhase2;
  }
}
