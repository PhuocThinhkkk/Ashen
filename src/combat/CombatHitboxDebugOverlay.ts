import * as THREE from 'three';
import type { BodyCapsule, WeaponBladeSegment } from './WeaponCollisionSystem';
import type { BossCharacter } from '../entities/BossCharacter';
import type { PlayerCharacter } from '../entities/PlayerCharacter';
import { BOSS_CONFIG } from '../entities/boss/BossAI';
import { forwardFromYawXZ } from '../math/SpatialMath';

const _debugFwdScratch = new THREE.Vector3();

const COLOR_ACTIVE_YELLOW = new THREE.Color(0xffff00);
const COLOR_IDLE_YELLOW = new THREE.Color(0xccb800);
const COLOR_HURTBOX_GOLD = new THREE.Color(0xddaa22);

function createLineLoopCircle(segments: number, color: THREE.Color, opacity: number): THREE.Line {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
  });
  const line = new THREE.Line(geo, mat);
  line.renderOrder = 999;
  return line;
}

class WorldBladeSegmentVisual {
  public readonly group = new THREE.Group();
  private readonly lineSegments: THREE.LineSegments;
  private readonly material: THREE.LineBasicMaterial;
  private readonly positions: Float32Array;
  private readonly axis = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly refVec = new THREE.Vector3();
  private readonly ringPts = 12;

  constructor() {
    // 2 end rings (12 segs each = 24 lines) + 4 side edges + 1 center spine = 29 lines = 58 vertices
    this.positions = new Float32Array(58 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({
      color: COLOR_IDLE_YELLOW,
      transparent: true,
      opacity: 0.7,
      depthTest: false,
    });
    this.lineSegments = new THREE.LineSegments(geo, this.material);
    this.lineSegments.frustumCulled = false;
    this.lineSegments.renderOrder = 999;
    this.group.add(this.lineSegments);
  }

  public update(seg: WeaponBladeSegment, isActive: boolean): void {
    this.material.color.copy(isActive ? COLOR_ACTIVE_YELLOW : COLOR_IDLE_YELLOW);
    this.material.opacity = isActive ? 1.0 : 0.45;

    this.axis.subVectors(seg.tip, seg.base);
    if (this.axis.lengthSq() < 1e-6) {
      this.axis.set(0, 1, 0);
    } else {
      this.axis.normalize();
    }

    if (Math.abs(this.axis.y) < 0.9) {
      this.refVec.set(0, 1, 0);
    } else {
      this.refVec.set(1, 0, 0);
    }
    this.u.crossVectors(this.axis, this.refVec).normalize();
    this.v.crossVectors(this.axis, this.u).normalize();

    const r = seg.radius;
    const p = this.positions;
    let idx = 0;

    const pushSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      p[idx++] = ax;
      p[idx++] = ay;
      p[idx++] = az;
      p[idx++] = bx;
      p[idx++] = by;
      p[idx++] = bz;
    };

    // Base & Tip circles
    for (let i = 0; i < this.ringPts; i++) {
      const a0 = (i / this.ringPts) * Math.PI * 2;
      const a1 = ((i + 1) / this.ringPts) * Math.PI * 2;
      const ox0 = (Math.cos(a0) * this.u.x + Math.sin(a0) * this.v.x) * r;
      const oy0 = (Math.cos(a0) * this.u.y + Math.sin(a0) * this.v.y) * r;
      const oz0 = (Math.cos(a0) * this.u.z + Math.sin(a0) * this.v.z) * r;
      const ox1 = (Math.cos(a1) * this.u.x + Math.sin(a1) * this.v.x) * r;
      const oy1 = (Math.cos(a1) * this.u.y + Math.sin(a1) * this.v.y) * r;
      const oz1 = (Math.cos(a1) * this.u.z + Math.sin(a1) * this.v.z) * r;

      pushSeg(seg.base.x + ox0, seg.base.y + oy0, seg.base.z + oz0, seg.base.x + ox1, seg.base.y + oy1, seg.base.z + oz1);
      pushSeg(seg.tip.x + ox0, seg.tip.y + oy0, seg.tip.z + oz0, seg.tip.x + ox1, seg.tip.y + oy1, seg.tip.z + oz1);
    }

    // 4 longitudinal edges
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const ox = (Math.cos(a) * this.u.x + Math.sin(a) * this.v.x) * r;
      const oy = (Math.cos(a) * this.u.y + Math.sin(a) * this.v.y) * r;
      const oz = (Math.cos(a) * this.u.z + Math.sin(a) * this.v.z) * r;
      pushSeg(seg.base.x + ox, seg.base.y + oy, seg.base.z + oz, seg.tip.x + ox, seg.tip.y + oy, seg.tip.z + oz);
    }

    // Center spine
    pushSeg(seg.base.x, seg.base.y, seg.base.z, seg.tip.x, seg.tip.y, seg.tip.z);

    this.lineSegments.geometry.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.lineSegments.geometry.dispose();
    this.material.dispose();
  }
}

class WorldCapsuleVisual {
  public readonly group = new THREE.Group();
  private readonly lineSegments: THREE.LineSegments;
  private readonly material: THREE.LineBasicMaterial;
  private readonly positions: Float32Array;
  private readonly ringPts = 16;

  constructor() {
    // 2 horizontal rings (16 segs each = 32) + 4 vertical ribs = 36 lines = 72 vertices
    this.positions = new Float32Array(72 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({
      color: COLOR_HURTBOX_GOLD,
      transparent: true,
      opacity: 0.45,
      depthTest: false,
    });
    this.lineSegments = new THREE.LineSegments(geo, this.material);
    this.lineSegments.frustumCulled = false;
    this.lineSegments.renderOrder = 998;
    this.group.add(this.lineSegments);
  }

  public update(cap: BodyCapsule): void {
    const p = this.positions;
    let idx = 0;
    const r = cap.radius;
    const y0 = cap.position.y + r * 0.25;
    const y1 = cap.position.y + cap.height;
    const cx = cap.position.x;
    const cz = cap.position.z;

    const pushSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      p[idx++] = ax;
      p[idx++] = ay;
      p[idx++] = az;
      p[idx++] = bx;
      p[idx++] = by;
      p[idx++] = bz;
    };

    for (let i = 0; i < this.ringPts; i++) {
      const a0 = (i / this.ringPts) * Math.PI * 2;
      const a1 = ((i + 1) / this.ringPts) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * r;
      const z0 = cz + Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r;
      const z1 = cz + Math.sin(a1) * r;
      pushSeg(x0, y0, z0, x1, y0, z1);
      pushSeg(x0, y1, z0, x1, y1, z1);
    }

    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      pushSeg(x, y0, z, x, y1, z);
    }

    this.lineSegments.geometry.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.lineSegments.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * World-space bright yellow wireframe overlay rendered directly in the scene
 * so hitboxes, hurtbox capsules, kick sphere, and jump slam AoE stay true to world scale.
 */
export class CombatHitboxDebugOverlay {
  public readonly group = new THREE.Group();
  public isVisible = false;

  private readonly bossBladeVisual = new WorldBladeSegmentVisual();
  private readonly playerBladeVisual = new WorldBladeSegmentVisual();
  private readonly bossCapsuleVisual = new WorldCapsuleVisual();
  private readonly playerCapsuleVisual = new WorldCapsuleVisual();
  private readonly kickSphereGroup = new THREE.Group();
  private readonly kickRings: THREE.Line[] = [];
  private readonly slamAoeGroup = new THREE.Group();
  private readonly slamOuterRing: THREE.Line;
  private readonly slamInnerRing: THREE.Line;

  private slamFlashTimer = 0;
  private readonly slamFlashPos = new THREE.Vector3();
  private slamFlashRadius = BOSS_CONFIG.jumpSlamAoeRadius;

  private readonly tmpBase = new THREE.Vector3();
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpFoot = new THREE.Vector3();

  constructor() {
    this.group.name = 'CombatHitboxDebugOverlay';
    this.group.visible = false;

    this.group.add(this.bossBladeVisual.group);
    this.group.add(this.playerBladeVisual.group);
    this.group.add(this.bossCapsuleVisual.group);
    this.group.add(this.playerCapsuleVisual.group);

    // Kick sphere (2 orthogonal circles)
    const rXY = createLineLoopCircle(16, COLOR_ACTIVE_YELLOW, 0.9);
    rXY.rotation.x = Math.PI * 0.5;
    const rXZ = createLineLoopCircle(16, COLOR_ACTIVE_YELLOW, 0.9);
    this.kickRings.push(rXY, rXZ);
    this.kickSphereGroup.add(rXY, rXZ);
    this.kickSphereGroup.visible = false;
    this.group.add(this.kickSphereGroup);

    // Ground Slam AoE rings
    this.slamOuterRing = createLineLoopCircle(32, COLOR_ACTIVE_YELLOW, 0.95);
    this.slamInnerRing = createLineLoopCircle(24, COLOR_ACTIVE_YELLOW, 0.6);
    this.slamInnerRing.scale.setScalar(0.6);
    this.slamAoeGroup.add(this.slamOuterRing, this.slamInnerRing);
    this.slamAoeGroup.visible = false;
    this.group.add(this.slamAoeGroup);
  }

  public setVisible(visible: boolean): void {
    this.isVisible = visible;
    this.group.visible = visible;
  }

  public triggerGroundSlamFlash(center: THREE.Vector3, radius = BOSS_CONFIG.jumpSlamAoeRadius): void {
    this.slamFlashPos.set(center.x, 0.04, center.z);
    this.slamFlashRadius = radius;
    this.slamFlashTimer = 0.65;
  }

  public update(delta: number, player: PlayerCharacter, boss: BossCharacter): void {
    if (this.slamFlashTimer > 0) {
      this.slamFlashTimer = Math.max(0, this.slamFlashTimer - delta);
    }

    if (!this.isVisible) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;

    const bossActive = boss.isHitboxActive();
    const isKick = boss.currentAttack?.animationClip === 'kick';

    const bossSeg = boss.getWeaponBladeSegment(this.tmpBase, this.tmpTip);
    this.bossBladeVisual.update(bossSeg, !isKick && bossActive);

    const playerSeg = player.getWeaponBladeSegment(this.tmpBase, this.tmpTip);
    this.playerBladeVisual.update(playerSeg, player.isHitboxActive());

    this.bossCapsuleVisual.update(boss.getBodyCapsule());
    this.playerCapsuleVisual.update(player.getBodyCapsule());

    if (isKick) {
      boss.getFootLocation(this.tmpFoot);
      this.kickSphereGroup.position.copy(this.tmpFoot);
      this.kickSphereGroup.scale.setScalar(0.56);
      this.kickSphereGroup.visible = true;
      for (const ring of this.kickRings) {
        const mat = ring.material as THREE.LineBasicMaterial;
        mat.color.copy(bossActive ? COLOR_ACTIVE_YELLOW : COLOR_IDLE_YELLOW);
        mat.opacity = bossActive ? 1.0 : 0.45;
      }
    } else {
      this.kickSphereGroup.visible = false;
    }

    // Show Jump Slam AoE ring during active impact flash OR preview during jump descent
    if (this.slamFlashTimer > 0) {
      this.slamAoeGroup.visible = true;
      this.slamAoeGroup.position.copy(this.slamFlashPos);
      this.slamAoeGroup.scale.setScalar(this.slamFlashRadius);
      (this.slamOuterRing.material as THREE.LineBasicMaterial).opacity = Math.min(1.0, this.slamFlashTimer * 2.0);
      (this.slamInnerRing.material as THREE.LineBasicMaterial).opacity = Math.min(0.75, this.slamFlashTimer * 1.5);
    } else if (boss.currentAttack?.animationClip === 'attack_jump' && boss.state !== 'recovery') {
      forwardFromYawXZ(boss.group.rotation.y, _debugFwdScratch);
      this.slamAoeGroup.visible = true;
      this.slamAoeGroup.position.set(
        boss.group.position.x + _debugFwdScratch.x * BOSS_CONFIG.jumpSlamForwardOffset,
        0.04,
        boss.group.position.z + _debugFwdScratch.z * BOSS_CONFIG.jumpSlamForwardOffset,
      );
      this.slamAoeGroup.scale.setScalar(BOSS_CONFIG.jumpSlamAoeRadius);
      (this.slamOuterRing.material as THREE.LineBasicMaterial).opacity = 0.4;
      (this.slamInnerRing.material as THREE.LineBasicMaterial).opacity = 0.25;
    } else {
      this.slamAoeGroup.visible = false;
    }
  }

  public dispose(): void {
    this.bossBladeVisual.dispose();
    this.playerBladeVisual.dispose();
    this.bossCapsuleVisual.dispose();
    this.playerCapsuleVisual.dispose();
    for (const r of this.kickRings) {
      r.geometry.dispose();
      (r.material as THREE.Material).dispose();
    }
    this.slamOuterRing.geometry.dispose();
    (this.slamOuterRing.material as THREE.Material).dispose();
    this.slamInnerRing.geometry.dispose();
    (this.slamInnerRing.material as THREE.Material).dispose();
  }
}
