import * as THREE from 'three';
import {
  BatchedRenderer,
  ParticleSystem,
  PointEmitter,
  DonutEmitter,
  ConstantValue,
  ConstantColor,
  ColorOverLife,
  Gradient,
  SizeOverLife,
  SpeedOverLife,
  PiecewiseBezier,
  Bezier,
  RenderMode,
  Vector3,
  Vector4,
} from 'three.quarks';
import { VFXTextureFactory } from './VFXTextureFactory';
import { BOSS_ROAR_VFX_CONFIG } from '../config/bossAttackConfig';

export class RoarShockwaveVFX {
  private readonly scene: THREE.Scene;
  private readonly batchRenderer: BatchedRenderer;

  // Expanding Ground Radial Ring Pool (HorizontalBillBoard)
  private readonly ringPool: ParticleSystem[] = [];
  private ringIndex = 0;
  private readonly poolSize = BOSS_ROAR_VFX_CONFIG.poolSize;
  private readonly ringMaterial: THREE.MeshBasicMaterial;

  // Atmospheric Radial Wind Blast Pool (DonutEmitter with smoke/wind texture)
  private readonly windPool: ParticleSystem[] = [];
  private windIndex = 0;
  private readonly windMaterial: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, batchRenderer: BatchedRenderer) {
    this.scene = scene;
    this.batchRenderer = batchRenderer;
    const cfg = BOSS_ROAR_VFX_CONFIG;
    const [b0, b1, b2, b3] = cfg.ringBezierSizes;
    const texFactory = VFXTextureFactory.getInstance();

    // 1. Broad expanding distortion ring material
    this.ringMaterial = new THREE.MeshBasicMaterial({
      map: texFactory.getShockwaveRingBroadTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < this.poolSize; i++) {
      const ringGradient = new Gradient(
        [
          [new Vector3(1.0, 0.95, 0.80), 0],
          [new Vector3(0.90, 0.70, 0.35), 0.5],
          [new Vector3(0.50, 0.40, 0.20), 1],
        ],
        [
          [0.95, 0],
          [0.85, 0.35],
          [0.0, 1],
        ],
      );
      const ringColor = new ColorOverLife(ringGradient);
      const ringSize = new SizeOverLife(
        new PiecewiseBezier([[new Bezier(b0, b1, b2, b3), 0]]),
      );

      const ps = new ParticleSystem({
        duration: cfg.ringDuration,
        looping: false,
        startLife: new ConstantValue(cfg.ringStartLife),
        startSpeed: new ConstantValue(0),
        startSize: new ConstantValue(1.0),
        startColor: new ConstantColor(new Vector4(1.0, 0.95, 0.80, 0.95)),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: [
          {
            time: 0,
            count: new ConstantValue(1),
            cycle: 1,
            interval: 0.01,
            probability: 1,
          },
        ],
        shape: new PointEmitter(),
        material: this.ringMaterial,
        renderMode: RenderMode.HorizontalBillBoard,
        worldSpace: true,
        behaviors: [ringColor, ringSize],
      });

      this.batchRenderer.addSystem(ps);
      this.scene.add(ps.emitter);
      this.ringPool.push(ps);
    }

    // 2. High-speed expanding radial wind burst
    this.windMaterial = new THREE.MeshBasicMaterial({
      map: texFactory.getSmokeTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < this.poolSize; i++) {
      const donut = new DonutEmitter({
        radius: 0.8,
        donutRadius: 0.3,
        arc: Math.PI * 2,
      });

      const windGradient = new Gradient(
        [
          [new Vector3(1.0, 0.92, 0.75), 0],
          [new Vector3(0.60, 0.50, 0.35), 1],
        ],
        [
          [0.85, 0],
          [0.55, 0.35],
          [0.0, 1],
        ],
      );
      const windColor = new ColorOverLife(windGradient);
      const windSize = new SizeOverLife(
        new PiecewiseBezier([[new Bezier(1.2, 2.5, 3.8, 4.6), 0]]),
      );
      const windDrag = new SpeedOverLife(
        new PiecewiseBezier([[new Bezier(1.0, 0.65, 0.25, 0.05), 0]]),
      );

      const ps = new ParticleSystem({
        duration: cfg.windDuration,
        looping: false,
        startLife: new ConstantValue(cfg.windStartLife),
        startSpeed: new ConstantValue(cfg.windStartSpeed),
        startSize: new ConstantValue(cfg.windStartSize),
        startColor: new ConstantColor(new Vector4(1.0, 0.92, 0.75, 0.85)),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: [
          {
            time: 0,
            count: new ConstantValue(cfg.windParticleCount),
            cycle: 1,
            interval: 0.01,
            probability: 1,
          },
        ],
        shape: donut,
        material: this.windMaterial,
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
        behaviors: [windColor, windSize, windDrag],
      });

      this.batchRenderer.addSystem(ps);
      this.scene.add(ps.emitter);
      this.windPool.push(ps);
    }
  }

  /**
   * Spawns a high-energy expanding radial shockwave and wind burst at the target location.
   */
  public spawn(position: THREE.Vector3, _radius = 12.0): void {
    if (this.ringPool.length > 0) {
      const ring = this.ringPool[this.ringIndex];
      this.ringIndex = (this.ringIndex + 1) % this.ringPool.length;

      ring.emitter.position.set(position.x, position.y + 0.12, position.z);
      ring.emitter.updateMatrixWorld(true);
      ring.restart();
    }

    if (this.windPool.length > 0) {
      const wind = this.windPool[this.windIndex];
      this.windIndex = (this.windIndex + 1) % this.windPool.length;

      wind.emitter.position.set(position.x, position.y + 0.65, position.z);
      wind.emitter.updateMatrixWorld(true);
      wind.restart();
    }
  }

  public reset(): void {
    for (let i = 0; i < this.ringPool.length; i++) {
      this.ringPool[i].stop();
      this.ringPool[i].particles.length = 0;
    }
    for (let i = 0; i < this.windPool.length; i++) {
      this.windPool[i].stop();
      this.windPool[i].particles.length = 0;
    }
    this.ringIndex = 0;
    this.windIndex = 0;
  }

  public dispose(): void {
    for (let i = 0; i < this.ringPool.length; i++) {
      const ps = this.ringPool[i];
      this.batchRenderer.deleteSystem(ps);
      if (ps.emitter.parent) ps.emitter.parent.remove(ps.emitter);
    }
    for (let i = 0; i < this.windPool.length; i++) {
      const ps = this.windPool[i];
      this.batchRenderer.deleteSystem(ps);
      if (ps.emitter.parent) ps.emitter.parent.remove(ps.emitter);
    }
    this.ringPool.length = 0;
    this.windPool.length = 0;
    this.ringMaterial.dispose();
    this.windMaterial.dispose();
  }
}
