export type BossState =
  | 'idle'
  | 'approach'
  | 'reposition'
  | 'windup'
  | 'active'
  | 'recovery'
  | 'stagger'
  | 'phaseTransition'
  | 'dead';

export const enum BossLifecycleState {
  Idle = 0,
  Approach = 1,
  Reposition = 2,
  Windup = 3,
  Active = 4,
  Recovery = 5,
  Stagger = 6,
  PhaseTransition = 7,
  Dead = 8,
}

export const enum BossDamageOutcome {
  Ignored = 0,
  Damaged = 1,
  Staggered = 2,
  Killed = 3,
}

/**
 * Single-responsibility state owner for boss health, poise, Phase 2 status,
 * lifecycle state enum, and telegraph glow. Zero per-frame object allocations.
 */
export class BossCombatState {
  public maxHp = 800;
  public hp = 800;
  public maxPoise = 100;
  public poise = 100;
  public isPhase2 = false;
  public state: BossState = 'idle';
  public lifecycleState: BossLifecycleState = BossLifecycleState.Idle;
  public stateTimer = 0;
  public telegraphGlow = 0;

  public setState(next: BossState): void {
    this.state = next;
    switch (next) {
      case 'idle':
        this.lifecycleState = BossLifecycleState.Idle;
        break;
      case 'approach':
        this.lifecycleState = BossLifecycleState.Approach;
        break;
      case 'reposition':
        this.lifecycleState = BossLifecycleState.Reposition;
        break;
      case 'windup':
        this.lifecycleState = BossLifecycleState.Windup;
        break;
      case 'active':
        this.lifecycleState = BossLifecycleState.Active;
        break;
      case 'recovery':
        this.lifecycleState = BossLifecycleState.Recovery;
        break;
      case 'stagger':
        this.lifecycleState = BossLifecycleState.Stagger;
        break;
      case 'phaseTransition':
        this.lifecycleState = BossLifecycleState.PhaseTransition;
        break;
      case 'dead':
        this.lifecycleState = BossLifecycleState.Dead;
        break;
    }
  }

  public applyDamage(damage: number, poiseDamage: number): BossDamageOutcome {
    if (this.lifecycleState === BossLifecycleState.Dead) {
      return BossDamageOutcome.Ignored;
    }

    const newHp = this.hp - damage;
    this.hp = newHp > 0 ? newHp : 0;
    if (this.hp <= 0) {
      this.setState('dead');
      return BossDamageOutcome.Killed;
    }

    const remainingPoise = this.poise - poiseDamage;
    if (
      remainingPoise <= 0 &&
      this.lifecycleState !== BossLifecycleState.Stagger &&
      this.lifecycleState !== BossLifecycleState.PhaseTransition
    ) {
      this.poise = this.maxPoise;
      this.setState('stagger');
      this.stateTimer = 0;
      return BossDamageOutcome.Staggered;
    }

    this.poise = remainingPoise > 0 ? remainingPoise : 0;
    return BossDamageOutcome.Damaged;
  }

  public regeneratePoise(delta: number, ratePerSec = 12.0): void {
    if (this.poise < this.maxPoise && this.lifecycleState !== BossLifecycleState.Stagger) {
      const next = this.poise + delta * ratePerSec;
      this.poise = next < this.maxPoise ? next : this.maxPoise;
    }
  }

  public shouldTriggerPhase2(hpThresholdRatio: number): boolean {
    return (
      !this.isPhase2 &&
      this.hp <= this.maxHp * hpThresholdRatio &&
      this.lifecycleState !== BossLifecycleState.PhaseTransition
    );
  }

  public beginPhase2(): void {
    this.isPhase2 = true;
    this.setState('phaseTransition');
    this.stateTimer = 0;
    this.telegraphGlow = 0;
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.poise = this.maxPoise;
    this.isPhase2 = false;
    this.setState('idle');
    this.stateTimer = 0;
    this.telegraphGlow = 0;
  }
}
