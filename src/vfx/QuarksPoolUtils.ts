import type * as THREE from 'three';
import type { BatchedRenderer, ParticleSystem } from 'three.quarks';

/**
 * Registers a three.quarks ParticleSystem into a BatchedRenderer and attaches its emitter
 * to the given parent container (scene or group), optionally pushing it into a pool array.
 */
export function registerParticlePoolSystem(
  batchRenderer: BatchedRenderer,
  emitterParent: THREE.Object3D,
  ps: ParticleSystem,
  pool?: ParticleSystem[],
): ParticleSystem {
  batchRenderer.addSystem(ps);
  emitterParent.add(ps.emitter);
  pool?.push(ps);
  return ps;
}

/**
 * Stops and clears all active particles across a pre-allocated ParticleSystem pool.
 */
export function resetParticlePool(pool: readonly ParticleSystem[]): void {
  for (let i = 0; i < pool.length; i++) {
    pool[i].stop();
    pool[i].particles.length = 0;
  }
}

/**
 * Unregisters and detaches all ParticleSystems in a pool from BatchedRenderer and scene graph.
 */
export function disposeParticlePool(
  batchRenderer: BatchedRenderer,
  pool: ParticleSystem[],
): void {
  for (let i = 0; i < pool.length; i++) {
    const ps = pool[i];
    batchRenderer.deleteSystem(ps);
    if (ps.emitter.parent) {
      ps.emitter.parent.remove(ps.emitter);
    }
  }
  pool.length = 0;
}

/**
 * Counts how many ParticleSystems in a pool are currently emitting.
 */
export function countBurstingSystems(pool: readonly ParticleSystem[]): number {
  let count = 0;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].emissionState.isBursting) count++;
  }
  return count;
}
