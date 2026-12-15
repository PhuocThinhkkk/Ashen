import * as THREE from 'three';
import {
  BatchedRenderer,
  ParticleSystem,
  ConeEmitter,
  IntervalValue,
  ConstantValue,
  ConstantColor,
  ColorOverLife,
  Gradient,
  SizeOverLife,
  PiecewiseBezier,
  Bezier,
  RenderMode,
  Vector3,
  Vector4,
} from 'three.quarks';
import { SettingsManager } from '../systems/SettingsManager';
import { VFXTextureFactory } from './VFXTextureFactory';
import { disposeParticlePool, registerParticlePoolSystem, resetParticlePool } from './QuarksPoolUtils';

/**
 * Pooled three.quarks foot-dust kick-up emitter for landings and heavy steps.
 */
export class FootDustVFX {
  private readonly batchRenderer: BatchedRenderer;
  private readonly pool: ParticleSystem[] = [];
  private readonly poolSize = 6;
  private poolIndex = 0;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(batchRenderer: BatchedRenderer, scene: THREE.Scene) {
    this.batchRenderer = batchRenderer;
    const texFactory = VFXTextureFactory.getInstance();

    this.material = new THREE.MeshBasicMaterial({
      map: texFactory.getSmokeTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    for (let i = 0; i < this.poolSize; i++) {
      registerParticlePoolSystem(batchRenderer, scene, this.createDustSystem(), this.pool);
    }
  }

  private createDustSystem(): ParticleSystem {
    const cone = new ConeEmitter({ radius: 0.12, angle: 0.65 });
    const dustGradient = new Gradient(
      [
        [new Vector3(0.78, 0.70, 0.58), 0],
        [new Vector3(0.48, 0.43, 0.35), 1],
      ],
      [
        [0.75, 0],
        [0.0, 1],
      ],
    );

    return new ParticleSystem({
      duration: 0.4,
      looping: false,
      startLife: new IntervalValue(0.24, 0.38),
      startSpeed: new IntervalValue(1.6, 3.4),
      startSize: new IntervalValue(0.18, 0.34),
      startColor: new ConstantColor(new Vector4(0.78, 0.70, 0.58, 0.75)),
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [
        {
          time: 0,
          count: new IntervalValue(10, 16),
          cycle: 1,
          interval: 0.01,
          probability: 1,
        },
      ],
      shape: cone,
      material: this.material,
      renderMode: RenderMode.BillBoard,
      worldSpace: true,
      behaviors: [
        new ColorOverLife(dustGradient),
        new SizeOverLife(new PiecewiseBezier([[new Bezier(1.0, 1.6, 2.2, 2.8), 0]])),
      ],
    });
  }

  public emit(position: THREE.Vector3): void {
    if (!SettingsManager.getInstance().data.vfx.groundDust) return;
    const ps = this.pool[this.poolIndex];
    this.poolIndex = (this.poolIndex + 1) % this.poolSize;

    ps.emitter.position.set(position.x, Math.max(0.04, position.y), position.z);
    ps.emitter.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.2, 0, 0);
    ps.emitter.updateMatrixWorld(true);
    ps.restart();
  }

  public reset(): void {
    resetParticlePool(this.pool);
    this.poolIndex = 0;
  }

  public dispose(): void {
    disposeParticlePool(this.batchRenderer, this.pool);
    this.material.dispose();
  }
}
