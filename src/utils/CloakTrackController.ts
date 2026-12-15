import * as THREE from 'three';
import { GARMENT_PRIORITY_RANK, GARMENT_PROFILES } from '../config/cloth/clothProfiles.config';
import type { ClothGarmentType, ClothOverrideConfig } from '../config/skins/SkinTypes';

export interface CloakBindOptions {
  colliderScale?: number;
  clothOverrides?: Record<string, ClothOverrideConfig>;
}

export interface CloakDiagnosticsSnapshot {
  chainCount: number;
  nodeWorldPositions: Array<{ x: number; y: number; z: number }>;
  segmentAnglesFromDownDeg: number[];
  bendAnglesDeg: number[];
  minBackClearance: number;
}

const DYN_BONE_RE = /^dyn_(cape|skirt|hair|acc)_([a-z0-9]+)_(\d+)$/i;
const CONSTRAINT_ITERATIONS = 4;
const MAX_COLLIDERS = 7;

interface ClothChain {
  key: string;
  garmentType: ClothGarmentType;
  chainId: string;
  attachBone: THREE.Object3D | null;
  bones: THREE.Bone[];
  restQuats: THREE.Quaternion[];
  restDirsLocal: THREE.Vector3[];
  restOffsetsFromParent: THREE.Vector3[];
  segLens: Float64Array;
  pos: THREE.Vector3[];
  prevPos: THREE.Vector3[];
  gravity: number;
  drag: number;
  stiffness: number;
  slipstreamGain: number;
  windScale: number;
  collarBackBias: number;
  enforceBackHalfSpace: boolean;
  particleRadius: number;
  initialized: boolean;
}

interface BodyCapsule {
  active: boolean;
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

interface BodyLandmarks {
  hips: THREE.Object3D | null;
  spine: THREE.Object3D | null;
  spine2: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  head: THREE.Object3D | null;
  headTop: THREE.Object3D | null;
  leftUpLeg: THREE.Object3D | null;
  leftLeg: THREE.Object3D | null;
  leftFoot: THREE.Object3D | null;
  rightUpLeg: THREE.Object3D | null;
  rightLeg: THREE.Object3D | null;
  rightFoot: THREE.Object3D | null;
}

const LANDMARK_SUFFIXES: ReadonlyArray<readonly [keyof BodyLandmarks, readonly string[]]> = [
  ['hips', ['mixamorig:hips', 'mixamorighips', 'hips', 'pelvis']],
  ['spine', ['mixamorig:spine', 'mixamorigspine', 'spine']],
  ['spine2', ['mixamorig:spine2', 'mixamorigspine2', 'spine2', 'chest']],
  ['neck', ['mixamorig:neck', 'mixamorigneck', 'neck']],
  ['head', ['mixamorig:head', 'mixamorighead', 'head']],
  ['headTop', ['mixamorig:headtop_end', 'mixamorigheadtop_end', 'headtop_end']],
  ['leftUpLeg', ['mixamorig:leftupleg', 'mixamorigleftupleg', 'leftupleg', 'thigh.l']],
  ['leftLeg', ['mixamorig:leftleg', 'mixamorigleftleg', 'leftleg', 'shin.l']],
  ['leftFoot', ['mixamorig:leftfoot', 'mixamorigleftfoot', 'leftfoot', 'foot.l']],
  ['rightUpLeg', ['mixamorig:rightupleg', 'mixamorigrightupleg', 'rightupleg', 'thigh.r']],
  ['rightLeg', ['mixamorig:rightleg', 'mixamorigrightleg', 'rightleg', 'shin.r']],
  ['rightFoot', ['mixamorig:rightfoot', 'mixamorigrightfoot', 'rightfoot', 'foot.r']],
];

// Dedicated setup-time scratch vectors (isolated from 60Hz apply() scratch vectors)
const _vBindA = new THREE.Vector3();
const _vBindB = new THREE.Vector3();
const _vBindC = new THREE.Vector3();
const _vBindD = new THREE.Vector3();
const _qBindParent = new THREE.Quaternion();
const _qBindInvParent = new THREE.Quaternion();

// Pre-allocated scratch vectors/quaternions for zero-GC 60Hz updates
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vAnchor = new THREE.Vector3();
const _vRestDir = new THREE.Vector3();
const _vTargetDir = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vPrev = new THREE.Vector3();
const _vBack = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vSpineRef = new THREE.Vector3();
const _vDown = new THREE.Vector3(0, -1, 0);
const _vSegPrev = new THREE.Vector3();
const _vSegCurr = new THREE.Vector3();
const _qParentWorld = new THREE.Quaternion();
const _qInvParent = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qCombined = new THREE.Quaternion();

function parseDynBone(name: string): { type: ClothGarmentType; chainId: string; index: number } | null {
  const m = DYN_BONE_RE.exec(name);
  if (!m) return null;
  return {
    type: m[1].toLowerCase() as ClothGarmentType,
    chainId: m[2].toLowerCase(),
    index: Number.parseInt(m[3], 10),
  };
}

function matchesLandmarkName(lower: string, candidates: readonly string[]): boolean {
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (lower === c || lower.endsWith(`:${c}`) || lower.endsWith(`_${c}`)) return true;
  }
  return false;
}

function readNumProp(obj: THREE.Object3D, keys: readonly string[]): number | undefined {
  const ud = obj.userData as Record<string, unknown> | undefined;
  if (!ud) return undefined;
  for (const k of keys) {
    const val = ud[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return undefined;
}

function pushOutCapsule(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, minRadius: number): void {
  _vA.subVectors(b, a);
  const abLenSq = _vA.lengthSq();
  let t = 0;
  if (abLenSq > 1e-6) {
    _vB.subVectors(p, a);
    t = Math.max(0, Math.min(1, _vB.dot(_vA) / abLenSq));
  }
  _vC.copy(a).addScaledVector(_vA, t);
  _vD.subVectors(p, _vC);
  const distSq = _vD.lengthSq();
  if (distSq < minRadius * minRadius) {
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      p.addScaledVector(_vD, (minRadius - dist) / dist);
    } else {
      p.y += minRadius;
    }
  }
}

/**
 * Generic data-driven World-Space Verlet & Multi-Capsule Cloth Solver.
 *
 * Strictly driven by `dyn_<type>_<chainId>_<index>` bones (`cape`, `skirt`, `hair`, `acc`),
 * supporting branching chains, per-skin `colliderScale` & `clothOverrides`, Blender `bone.userData`
 * tuning, and O(1) instant early-exit when a skin contains zero cloth bones.
 */
export class CloakTrackController {
  private readonly chains: ClothChain[] = [];
  private readonly capsules: BodyCapsule[] = Array.from({ length: MAX_COLLIDERS }, () => ({
    active: false,
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    radius: 0.12,
  }));

  private landmarks: BodyLandmarks = {
    hips: null,
    spine: null,
    spine2: null,
    neck: null,
    head: null,
    headTop: null,
    leftUpLeg: null,
    leftLeg: null,
    leftFoot: null,
    rightUpLeg: null,
    rightLeg: null,
    rightFoot: null,
  };

  private modelScale = 1.0;
  private colliderScale = 1.0;
  private enabled = true;
  private hasPrevRoot = false;
  private prevRootX = 0;
  private prevRootY = 0;
  private prevRootZ = 0;
  private prevVelX = 0;
  private prevVelZ = 0;
  private windPhase = 0;

  // Per-frame root-motion scratch state (primitive fields for zero-alloc apply)
  private frameVelX = 0;
  private frameVelY = 0;
  private frameVelZ = 0;
  private frameAccelX = 0;
  private frameAccelZ = 0;
  private frameHorizSpeed = 0;
  private frameFwdDot = 0;
  private frameMovingBackward = false;
  private frameFloorY = 0.04;

  // Primary diagnostics cache updated in-place cleanly without heap churn
  private readonly diagPositions: Array<{ x: number; y: number; z: number }> = [];
  private readonly diagAnglesDown: number[] = [];
  private readonly diagBendAngles: number[] = [];
  private diagMinBackClearance = 0;

  public bind(modelScene: THREE.Object3D, options?: CloakBindOptions): void {
    this.resetBindingsAndState(options);
    modelScene.updateMatrixWorld(true);

    const rawPaths = this.discoverDynBonePaths(modelScene);
    if (rawPaths.length === 0) return;

    this.collectBodyLandmarks(modelScene);
    this.computeModelScaleFromHips();

    const overrides = options?.clothOverrides ?? {};
    for (let i = 0; i < rawPaths.length; i++) {
      this.chains.push(this.buildClothChain(rawPaths[i], overrides));
    }

    this.sortChainsByPriority();
    this.initDiagnosticsCache();
  }

  private resetBindingsAndState(options?: CloakBindOptions): void {
    this.chains.length = 0;
    this.diagPositions.length = 0;
    this.diagAnglesDown.length = 0;
    this.diagBendAngles.length = 0;
    this.diagMinBackClearance = 0;
    this.colliderScale =
      typeof options?.colliderScale === 'number' && options.colliderScale > 0
        ? options.colliderScale
        : 1.0;
    this.hasPrevRoot = false;
    this.prevVelX = 0;
    this.prevVelZ = 0;
    this.windPhase = 0;
  }

  private discoverDynBonePaths(modelScene: THREE.Object3D): THREE.Bone[][] {
    const rawPaths: THREE.Bone[][] = [];
    const visitBranch = (bone: THREE.Bone, currentPath: THREE.Bone[]) => {
      currentPath.push(bone);
      const dynChildren = bone.children
        .filter((c): c is THREE.Bone => (c as THREE.Bone).isBone && parseDynBone(c.name) !== null)
        .sort((a, b) => a.name.localeCompare(b.name));

      if (dynChildren.length === 0) {
        if (currentPath.length > 0) rawPaths.push([...currentPath]);
        return;
      }
      if (dynChildren.length === 1) {
        visitBranch(dynChildren[0], currentPath);
        return;
      }
      for (let i = 0; i < dynChildren.length; i++) {
        const branchStart = i === 0 ? [...currentPath] : [bone];
        visitBranch(dynChildren[i], branchStart);
      }
    };

    modelScene.traverse((obj) => {
      if (!(obj as THREE.Bone).isBone) return;
      const bone = obj as THREE.Bone;
      if (!parseDynBone(bone.name)) return;
      const parentIsDyn =
        bone.parent && (bone.parent as THREE.Bone).isBone && parseDynBone(bone.parent.name) !== null;
      if (!parentIsDyn) {
        visitBranch(bone, []);
      }
    });

    return rawPaths;
  }

  private collectBodyLandmarks(modelScene: THREE.Object3D): void {
    const lm: BodyLandmarks = {
      hips: null,
      spine: null,
      spine2: null,
      neck: null,
      head: null,
      headTop: null,
      leftUpLeg: null,
      leftLeg: null,
      leftFoot: null,
      rightUpLeg: null,
      rightLeg: null,
      rightFoot: null,
    };

    modelScene.traverse((obj) => {
      if (!(obj as THREE.Bone).isBone) return;
      const lower = obj.name.toLowerCase();
      for (let i = 0; i < LANDMARK_SUFFIXES.length; i++) {
        const [key, candidates] = LANDMARK_SUFFIXES[i];
        if (!lm[key] && matchesLandmarkName(lower, candidates)) {
          lm[key] = obj;
        }
      }
    });

    this.landmarks = lm;
  }

  private computeModelScaleFromHips(): void {
    let hipsY = 0.9;
    if (this.landmarks.hips) {
      this.landmarks.hips.getWorldPosition(_vBindA);
      hipsY = Math.max(0.5, _vBindA.y);
    }
    this.modelScale = Math.max(0.7, Math.min(2.2, hipsY / 0.9));
  }

  private buildClothChain(
    bones: THREE.Bone[],
    overrides: Record<string, ClothOverrideConfig>,
  ): ClothChain {
    const rootMeta = parseDynBone(bones[0].name)!;
    const chainKey = `${rootMeta.type}_${rootMeta.chainId}`;
    const boneUserType = (bones[0].userData?.clothType as string | undefined)?.toLowerCase();
    const skinOverride = overrides[chainKey] ?? overrides[rootMeta.chainId];
    const garmentType: ClothGarmentType =
      skinOverride?.type ??
      (boneUserType === 'cape' || boneUserType === 'skirt' || boneUserType === 'hair' || boneUserType === 'acc'
        ? boneUserType
        : rootMeta.type);
    const profile = GARMENT_PROFILES[garmentType];

    const boneCount = bones.length;
    const restQuats: THREE.Quaternion[] = [];
    const restDirsLocal: THREE.Vector3[] = [];
    const restOffsetsFromParent: THREE.Vector3[] = [];
    const segLens = new Float64Array(boneCount);
    const pos: THREE.Vector3[] = [];
    const prevPos: THREE.Vector3[] = [];

    let sumLen = 0;
    for (let i = 0; i < boneCount; i++) {
      const b = bones[i];
      restQuats.push(b.quaternion.clone());
      b.getWorldPosition(_vBindA);
      pos.push(_vBindA.clone());
      prevPos.push(_vBindA.clone());

      if (b.parent) {
        b.parent.getWorldQuaternion(_qBindParent);
        _qBindInvParent.copy(_qBindParent).invert();
        b.parent.getWorldPosition(_vBindB);
        _vBindC.subVectors(_vBindA, _vBindB).applyQuaternion(_qBindInvParent);
        restOffsetsFromParent.push(_vBindC.clone());
      } else {
        restOffsetsFromParent.push(new THREE.Vector3());
      }

      if (i + 1 < boneCount) {
        bones[i + 1].getWorldPosition(_vBindB);
        const d = Math.max(0.06, _vBindA.distanceTo(_vBindB));
        segLens[i] = d;
        sumLen += d;

        b.getWorldQuaternion(_qBindParent);
        _qBindInvParent.copy(_qBindParent).invert();
        _vBindC.subVectors(_vBindB, _vBindA).normalize().applyQuaternion(_qBindInvParent).normalize();
        restDirsLocal.push(_vBindC.clone());
      }
    }

    const tipLen = boneCount > 1 ? Math.max(0.08, sumLen / Math.max(1, boneCount - 1)) : 0.25 * this.modelScale;
    segLens[boneCount - 1] = tipLen;

    if (boneCount >= 2) {
      bones[boneCount - 2].getWorldPosition(_vBindA);
      bones[boneCount - 1].getWorldPosition(_vBindB);
      _vBindC.subVectors(_vBindB, _vBindA).normalize();
      const lastBone = bones[boneCount - 1];
      lastBone.getWorldQuaternion(_qBindParent);
      _qBindInvParent.copy(_qBindParent).invert();
      _vBindD.copy(_vBindC).applyQuaternion(_qBindInvParent).normalize();
      restDirsLocal.push(_vBindD.clone());
      pos.push(_vBindB.clone().addScaledVector(_vBindC, tipLen));
      prevPos.push(pos[boneCount].clone());
    } else {
      restDirsLocal.push(new THREE.Vector3(0, -1, 0));
      bones[0].getWorldPosition(_vBindA);
      pos.push(new THREE.Vector3(_vBindA.x, _vBindA.y - tipLen, _vBindA.z));
      prevPos.push(pos[1].clone());
    }

    const b0 = bones[0];
    const stiffness = skinOverride?.stiffness ?? readNumProp(b0, ['clothStiffness', 'stiffness']) ?? profile.stiffness;
    const drag = skinOverride?.drag ?? readNumProp(b0, ['clothDrag', 'drag']) ?? profile.drag;
    const gravityScale = skinOverride?.gravityScale ?? readNumProp(b0, ['clothGravity', 'gravityScale']) ?? 1.0;
    const particleRadius =
      skinOverride?.radius ?? readNumProp(b0, ['clothRadius', 'radius']) ?? profile.particleRadius;

    return {
      key: chainKey,
      garmentType,
      chainId: rootMeta.chainId,
      attachBone: b0.parent ?? null,
      bones,
      restQuats,
      restDirsLocal,
      restOffsetsFromParent,
      segLens,
      pos,
      prevPos,
      gravity: profile.gravity * Math.max(0.1, gravityScale),
      drag: Math.max(0.5, Math.min(0.99, drag)),
      stiffness: Math.max(0.0, Math.min(0.95, stiffness)),
      slipstreamGain: profile.slipstreamGain,
      windScale: profile.windScale,
      collarBackBias: profile.collarBackBias * this.modelScale,
      enforceBackHalfSpace: profile.enforceBackHalfSpace,
      particleRadius: particleRadius * this.modelScale,
      initialized: false,
    };
  }

  private sortChainsByPriority(): void {
    this.chains.sort((a, b) => {
      if (a.garmentType !== b.garmentType) {
        return GARMENT_PRIORITY_RANK[a.garmentType] - GARMENT_PRIORITY_RANK[b.garmentType];
      }
      if (a.chainId === 'center' && b.chainId !== 'center') return -1;
      if (b.chainId === 'center' && a.chainId !== 'center') return 1;
      return a.key.localeCompare(b.key);
    });
  }

  private initDiagnosticsCache(): void {
    const primary = this.chains[0];
    if (!primary) return;
    for (let i = 0; i < primary.pos.length; i++) {
      this.diagPositions.push({ x: primary.pos[i].x, y: primary.pos[i].y, z: primary.pos[i].z });
    }
    for (let i = 0; i < primary.bones.length; i++) {
      this.diagAnglesDown.push(0);
    }
    for (let i = 0; i < Math.max(0, primary.bones.length - 1); i++) {
      this.diagBendAngles.push(0);
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private updateCapsuleFromNodes(
    idx: number,
    nodeA: THREE.Object3D | null,
    nodeB: THREE.Object3D | null,
    radius: number,
  ): void {
    const cap = this.capsules[idx];
    if (nodeA && nodeB) {
      cap.active = true;
      nodeA.getWorldPosition(cap.a);
      nodeB.getWorldPosition(cap.b);
      cap.radius = radius;
    } else {
      cap.active = false;
    }
  }

  private updateBodyCapsules(): void {
    const sc = this.modelScale * this.colliderScale;
    const lm = this.landmarks;

    // 0: Upper Torso (Spine -> Spine2)
    this.updateCapsuleFromNodes(0, lm.spine, lm.spine2, 0.13 * sc);

    // 1: Pelvis / Lower Torso (Hips slightly below -> Spine)
    const pelvis = this.capsules[1];
    if (lm.hips) {
      pelvis.active = true;
      lm.hips.getWorldPosition(pelvis.a);
      if (lm.spine) lm.spine.getWorldPosition(pelvis.b);
      else pelvis.b.copy(pelvis.a).addScaledVector(_vDown, -0.2 * sc);
      pelvis.a.y -= 0.08 * sc;
      pelvis.radius = 0.165 * sc;
    } else {
      pelvis.active = false;
    }

    // 2: Head / Helmet (Head -> HeadTop)
    const headCap = this.capsules[2];
    if (lm.head) {
      headCap.active = true;
      lm.head.getWorldPosition(headCap.a);
      if (lm.headTop) lm.headTop.getWorldPosition(headCap.b);
      else headCap.b.copy(headCap.a).setY(headCap.a.y + 0.16 * sc);
      headCap.radius = 0.125 * sc;
    } else {
      headCap.active = false;
    }

    // 3..6: Thighs & Calves
    this.updateCapsuleFromNodes(3, lm.leftUpLeg, lm.leftLeg, 0.105 * sc);
    this.updateCapsuleFromNodes(4, lm.rightUpLeg, lm.rightLeg, 0.105 * sc);
    this.updateCapsuleFromNodes(5, lm.leftLeg, lm.leftFoot, 0.078 * sc);
    this.updateCapsuleFromNodes(6, lm.rightLeg, lm.rightFoot, 0.078 * sc);
  }

  public apply(delta: number, worldPos: THREE.Vector3, yaw: number): void {
    if (this.chains.length === 0) return;
    if (!this.enabled) {
      this.resetChainsToRestPose();
      return;
    }

    const dt = Math.min(Math.max(delta, 1 / 120), 1 / 24);
    const dtSq = dt * dt;

    this.updateRootMotionState(dt, worldPos, yaw);
    this.updateBodyCapsules();
    this.updateSpineHalfSpaceRef(worldPos);
    this.frameFloorY = worldPos.y + 0.04;

    const airFallLift = Math.max(0, -this.frameVelY * 0.38);

    for (let c = 0; c < this.chains.length; c++) {
      const ch = this.chains[c];
      ch.bones[0].getWorldPosition(_vAnchor);

      if (!ch.initialized) {
        this.initChainParticles(ch);
      }

      ch.pos[0].copy(_vAnchor);
      ch.prevPos[0].copy(_vAnchor);

      const timeDrag = Math.pow(ch.drag, dt * 60);
      this.integrateChainVerlet(ch, dtSq, timeDrag, airFallLift);
      this.solveChainConstraints(ch);
      this.applyChainBoneRotations(ch);

      if (c === 0) {
        this.updatePrimaryDiagnostics(ch);
      }
    }
  }

  private resetChainsToRestPose(): void {
    for (let c = 0; c < this.chains.length; c++) {
      const ch = this.chains[c];
      ch.initialized = false;
      for (let i = 0; i < ch.bones.length; i++) {
        ch.bones[i].quaternion.copy(ch.restQuats[i]);
      }
    }
  }

  private updateRootMotionState(dt: number, worldPos: THREE.Vector3, yaw: number): void {
    let velX = 0;
    let velY = 0;
    let velZ = 0;
    if (this.hasPrevRoot) {
      const dx = worldPos.x - this.prevRootX;
      const dy = worldPos.y - this.prevRootY;
      const dz = worldPos.z - this.prevRootZ;
      if (dx * dx + dy * dy + dz * dz > 6.25) {
        for (let c = 0; c < this.chains.length; c++) {
          this.chains[c].initialized = false;
        }
      } else {
        velX = dx / dt;
        velY = dy / dt;
        velZ = dz / dt;
      }
    }
    this.prevRootX = worldPos.x;
    this.prevRootY = worldPos.y;
    this.prevRootZ = worldPos.z;
    this.hasPrevRoot = true;

    this.frameAccelX = (velX - this.prevVelX) / dt;
    this.frameAccelZ = (velZ - this.prevVelZ) / dt;
    this.prevVelX = velX;
    this.prevVelZ = velZ;
    this.frameVelX = velX;
    this.frameVelY = velY;
    this.frameVelZ = velZ;

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    _vBack.set(sinY, 0, cosY);
    _vRight.set(cosY, 0, -sinY);

    this.frameHorizSpeed = Math.hypot(velX, velZ);
    this.frameFwdDot = velX * -sinY + velZ * -cosY;
    this.frameMovingBackward = -this.frameFwdDot > 0.35;
    this.windPhase += dt * (2.6 + Math.min(4.8, this.frameHorizSpeed * 0.58));
  }

  private updateSpineHalfSpaceRef(worldPos: THREE.Vector3): void {
    if (this.landmarks.spine2) {
      this.landmarks.spine2.getWorldPosition(_vSpineRef);
    } else if (this.landmarks.hips) {
      this.landmarks.hips.getWorldPosition(_vSpineRef);
    } else {
      _vSpineRef.copy(worldPos);
      _vSpineRef.y += 1.15 * this.modelScale;
    }
  }

  private initChainParticles(ch: ClothChain): void {
    const boneCount = ch.bones.length;
    const pCount = ch.pos.length;
    for (let i = 0; i < boneCount; i++) {
      ch.bones[i].getWorldPosition(ch.pos[i]);
      ch.prevPos[i].copy(ch.pos[i]);
    }
    ch.pos[pCount - 1]
      .copy(ch.pos[boneCount - 1])
      .addScaledVector(_vDown, ch.segLens[boneCount - 1]);
    ch.prevPos[pCount - 1].copy(ch.pos[pCount - 1]);
    ch.initialized = true;
  }

  private integrateChainVerlet(
    ch: ClothChain,
    dtSq: number,
    timeDrag: number,
    airFallLift: number,
  ): void {
    const boneCount = ch.bones.length;
    const pCount = ch.pos.length;

    for (let i = 1; i < pCount; i++) {
      _vCur.copy(ch.pos[i]);
      _vPrev.copy(ch.prevPos[i]);
      ch.prevPos[i].copy(_vCur);

      const weightFrac = i / Math.max(1, pCount - 1);
      const lag = i * 1.15;
      const waveStrength = (1.55 + this.frameHorizSpeed * 0.72) * ch.windScale * (0.35 + weightFrac * 0.95);
      const wBack =
        waveStrength * Math.sin(this.windPhase - lag) +
        waveStrength * 0.38 * Math.cos(this.windPhase * 1.75 - lag * 1.3);
      const wSide = waveStrength * 0.85 * Math.cos(this.windPhase * 0.92 - lag * 0.85);

      const aeroScale = ch.slipstreamGain * (0.42 + 0.92 * weightFrac);
      let fx = -this.frameVelX * aeroScale - this.frameAccelX * 0.08 * weightFrac;
      let fy = -ch.gravity + airFallLift * 1.4;
      let fz = -this.frameVelZ * aeroScale - this.frameAccelZ * 0.08 * weightFrac;

      fx += _vBack.x * (wBack + ch.collarBackBias * 28.0 * (1.0 - weightFrac * 0.5)) + _vRight.x * wSide;
      fz += _vBack.z * (wBack + ch.collarBackBias * 28.0 * (1.0 - weightFrac * 0.5)) + _vRight.z * wSide;

      if (this.frameFwdDot > 1.2) {
        fy += Math.min(3.5, this.frameFwdDot * 0.45) * weightFrac;
      }

      if (ch.stiffness > 0.01 && ch.attachBone) {
        ch.attachBone.getWorldQuaternion(_qParentWorld);
        _vB.copy(ch.restDirsLocal[0]).applyQuaternion(_qParentWorld).normalize();
        _vC.copy(_vAnchor).addScaledVector(_vB, ch.segLens[Math.min(i - 1, boneCount - 1)] * i);
        fx += (_vC.x - _vCur.x) * ch.stiffness * 24.0;
        fy += (_vC.y - _vCur.y) * ch.stiffness * 24.0;
        fz += (_vC.z - _vCur.z) * ch.stiffness * 24.0;
      }

      const vx = (_vCur.x - _vPrev.x) * timeDrag;
      const vy = (_vCur.y - _vPrev.y) * timeDrag;
      const vz = (_vCur.z - _vPrev.z) * timeDrag;

      ch.pos[i].set(
        _vCur.x + vx + fx * dtSq,
        _vCur.y + vy + fy * dtSq,
        _vCur.z + vz + fz * dtSq,
      );
    }
  }

  private solveChainConstraints(ch: ClothChain): void {
    const boneCount = ch.bones.length;
    const minClearanceScale = this.modelScale * this.colliderScale;
    const capeBackFloor = (this.frameMovingBackward ? 0.21 : 0.165) * minClearanceScale;
    const bendSmooth = ch.garmentType === 'cape' ? 0.16 : 0.08;

    for (let iter = 0; iter < CONSTRAINT_ITERATIONS; iter++) {
      ch.pos[0].copy(_vAnchor);

      for (let i = 0; i < boneCount; i++) {
        const p1 = ch.pos[i];
        const p2 = ch.pos[i + 1];
        _vD.subVectors(p2, p1);
        const dist = _vD.length();
        const targetLen = ch.segLens[i];
        if (dist > 1e-6) {
          const diff = (dist - targetLen) / dist;
          if (i === 0) {
            p2.addScaledVector(_vD, -diff);
          } else {
            p1.addScaledVector(_vD, diff * 0.22);
            p2.addScaledVector(_vD, -diff * 0.78);
          }
        } else {
          p2.set(p1.x, p1.y - targetLen, p1.z);
        }

        for (let k = 0; k < MAX_COLLIDERS; k++) {
          const cap = this.capsules[k];
          if (!cap.active) continue;
          if (ch.garmentType === 'hair' && k > 2) continue;
          pushOutCapsule(p2, cap.a, cap.b, cap.radius + ch.particleRadius);
        }

        if (ch.enforceBackHalfSpace) {
          _vE.subVectors(p2, _vSpineRef);
          const signedBackDist = _vE.dot(_vBack);
          const minSigned = capeBackFloor + ch.collarBackBias * 0.55;
          if (signedBackDist < minSigned) {
            p2.addScaledVector(_vBack, minSigned - signedBackDist);
          }
        }

        if (p2.y < this.frameFloorY) {
          p2.y = this.frameFloorY;
        }
      }

      for (let i = 1; i < boneCount; i++) {
        _vB.addVectors(ch.pos[i - 1], ch.pos[i + 1]).multiplyScalar(0.5);
        ch.pos[i].lerp(_vB, bendSmooth);
      }
    }
  }

  private applyChainBoneRotations(ch: ClothChain): void {
    const boneCount = ch.bones.length;
    ch.pos[0].copy(_vAnchor);
    for (let i = 0; i < boneCount; i++) {
      const bone = ch.bones[i];
      const p1 = ch.pos[i];
      const p2 = ch.pos[i + 1];

      _vD.subVectors(p2, p1);
      const curLen = _vD.length();
      if (curLen > 1e-6) {
        p2.copy(p1).addScaledVector(_vD, ch.segLens[i] / curLen);
      } else {
        p2.copy(p1).addScaledVector(_vDown, ch.segLens[i]);
      }

      if (bone.parent) {
        bone.parent.updateMatrixWorld(false);
        bone.parent.getWorldQuaternion(_qParentWorld);
        _qInvParent.copy(_qParentWorld).invert();
        _vTargetDir.copy(_vD).normalize().applyQuaternion(_qInvParent).normalize();
      } else {
        _vTargetDir.copy(_vD).normalize();
      }

      _vRestDir.copy(ch.restDirsLocal[i]).applyQuaternion(ch.restQuats[i]).normalize();
      _qDelta.setFromUnitVectors(_vRestDir, _vTargetDir);
      _qCombined.copy(_qDelta).multiply(ch.restQuats[i]).normalize();
      bone.quaternion.copy(_qCombined);
      bone.updateMatrixWorld(false);
    }
  }

  private updatePrimaryDiagnostics(ch: ClothChain): void {
    const boneCount = ch.bones.length;
    const pCount = ch.pos.length;
    let minClear = 999;
    for (let i = 0; i < pCount; i++) {
      const p = ch.pos[i];
      this.diagPositions[i].x = p.x;
      this.diagPositions[i].y = p.y;
      this.diagPositions[i].z = p.z;
      if (i >= 1) {
        _vE.subVectors(p, _vSpineRef);
        const backDist = _vE.dot(_vBack);
        if (backDist < minClear) minClear = backDist;
      }
    }
    this.diagMinBackClearance = minClear === 999 ? 0 : minClear;

    for (let i = 0; i < boneCount; i++) {
      _vSegCurr.subVectors(ch.pos[i + 1], ch.pos[i]).normalize();
      const downCos = Math.max(-1, Math.min(1, _vSegCurr.dot(_vDown)));
      this.diagAnglesDown[i] = (Math.acos(downCos) * 180) / Math.PI;
      if (i > 0) {
        const bendCos = Math.max(-1, Math.min(1, _vSegPrev.dot(_vSegCurr)));
        this.diagBendAngles[i - 1] = (Math.acos(bendCos) * 180) / Math.PI;
      }
      _vSegPrev.copy(_vSegCurr);
    }
  }

  public getDiagnostics(): CloakDiagnosticsSnapshot {
    return {
      chainCount: this.chains.length,
      nodeWorldPositions: this.diagPositions,
      segmentAnglesFromDownDeg: this.diagAnglesDown,
      bendAnglesDeg: this.diagBendAngles,
      minBackClearance: this.diagMinBackClearance,
    };
  }
}
