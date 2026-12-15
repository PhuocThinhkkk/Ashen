import * as THREE from 'three';

export type BossGroundSlamPrimitiveSignal = (x: number, y: number, z: number) => void;
export type BossRoarShockwavePrimitiveSignal = (x: number, y: number, z: number, radius: number) => void;
export type BossRoarKnockbackPrimitiveSignal = (
  dirX: number,
  dirZ: number,
  force: number,
  distance: number,
) => void;
export type BossAttackDamagePrimitiveSignal = (damage: number, x: number, y: number, z: number) => void;
export type BossPositionPrimitiveSignal = (x: number, y: number, z: number) => void;

const _legacyPos = new THREE.Vector3();
const _legacyDir = new THREE.Vector3();

/**
 * Decouples boss combat state & action logic from VFX, audio, camera shake, and HUD
 * via pre-bound typed primitive callbacks with zero per-signal object/Vector3 allocations.
 */
export class BossCombatSignalBus {
  public onGroundSlamPrimitives?: BossGroundSlamPrimitiveSignal;
  public onRoarShockwavePrimitives?: BossRoarShockwavePrimitiveSignal;
  public onRoarKnockbackPrimitives?: BossRoarKnockbackPrimitiveSignal;
  public onDamageAppliedPrimitives?: BossAttackDamagePrimitiveSignal;
  public onPhase2TriggeredPrimitives?: BossPositionPrimitiveSignal;
  public onStaggeredPrimitives?: BossPositionPrimitiveSignal;
  public onDiedPrimitives?: BossPositionPrimitiveSignal;

  // Legacy Vector3 callbacks preserved for existing harnesses and unit specs
  public onGroundSlamImpact?: (pos: THREE.Vector3) => void;
  public onRoarShockwave?: (pos: THREE.Vector3) => void;
  public onRoarKnockback?: (dir: THREE.Vector3, force: number, dist: number) => void;

  public emitGroundSlam(x: number, y: number, z: number): void {
    this.onGroundSlamPrimitives?.(x, y, z);
    if (this.onGroundSlamImpact) {
      _legacyPos.set(x, y, z);
      this.onGroundSlamImpact(_legacyPos);
    }
  }

  public emitRoarShockwave(x: number, y: number, z: number, radius: number): void {
    this.onRoarShockwavePrimitives?.(x, y, z, radius);
    if (this.onRoarShockwave) {
      _legacyPos.set(x, y, z);
      this.onRoarShockwave(_legacyPos);
    }
  }

  public emitRoarKnockback(dirX: number, dirZ: number, force: number, distance: number): void {
    this.onRoarKnockbackPrimitives?.(dirX, dirZ, force, distance);
    if (this.onRoarKnockback) {
      _legacyDir.set(dirX, 0, dirZ);
      this.onRoarKnockback(_legacyDir, force, distance);
    }
  }

  public emitDamageApplied(damage: number, x: number, y: number, z: number): void {
    this.onDamageAppliedPrimitives?.(damage, x, y, z);
  }

  public emitPhase2Triggered(x: number, y: number, z: number): void {
    this.onPhase2TriggeredPrimitives?.(x, y, z);
  }

  public emitStaggered(x: number, y: number, z: number): void {
    this.onStaggeredPrimitives?.(x, y, z);
  }

  public emitDied(x: number, y: number, z: number): void {
    this.onDiedPrimitives?.(x, y, z);
  }
}
