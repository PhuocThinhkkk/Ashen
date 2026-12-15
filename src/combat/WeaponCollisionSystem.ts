import * as THREE from 'three';

export interface WeaponBladeSegment {
  base: THREE.Vector3;
  tip: THREE.Vector3;
  radius: number;
}

export interface BodyCapsule {
  position: THREE.Vector3;
  radius: number;
  height: number;
}

export interface WeaponCollisionResult {
  hit: boolean;
  distance: number;
  contactPoint?: THREE.Vector3;
}

const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _r = new THREE.Vector3();
const _defaultClosest1 = new THREE.Vector3();
const _defaultClosest2 = new THREE.Vector3();
const _bodyBottom = new THREE.Vector3();
const _bodyTop = new THREE.Vector3();
const _c1 = new THREE.Vector3();
const _c2 = new THREE.Vector3();
const _bestContact = new THREE.Vector3();
const _sphereContact = new THREE.Vector3();
const _sweptResult: WeaponCollisionResult = { hit: false, distance: 0, contactPoint: _bestContact };
const _sphereResult: WeaponCollisionResult = { hit: false, distance: 0, contactPoint: _sphereContact };

export class WeaponCollisionSystem {
  private static readonly EPSILON = 1e-6;

  /**
   * [Purpose]: Computes the exact minimum Euclidean distance and closest contact points between two 3D line segments.
   * @condition Called during weapon-to-body hit tests and capsule collision queries.
   * @param p1,q1,p2,q2,outClosest1,outClosest2 Endpoints of segments S1 and S2, and output vectors to receive closest points.
   * @returns Minimum distance (in world units) separating the two line segments.
   */
  public static distSegmentToSegment(
    p1: THREE.Vector3,
    q1: THREE.Vector3,
    p2: THREE.Vector3,
    q2: THREE.Vector3,
    outClosest1: THREE.Vector3 = _defaultClosest1,
    outClosest2: THREE.Vector3 = _defaultClosest2,
  ): number {
    _d1.subVectors(q1, p1);
    _d2.subVectors(q2, p2);
    _r.subVectors(p1, p2);

    const a = _d1.dot(_d1);
    const e = _d2.dot(_d2);
    const f = _d2.dot(_r);

    let s = 0;
    let t = 0;

    if (a <= this.EPSILON && e <= this.EPSILON) {
      outClosest1.copy(p1);
      outClosest2.copy(p2);
      return outClosest1.distanceTo(outClosest2);
    }

    if (a <= this.EPSILON) {
      s = 0;
      t = THREE.MathUtils.clamp(f / e, 0, 1);
    } else {
      const c = _d1.dot(_r);
      if (e <= this.EPSILON) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else {
        const b = _d1.dot(_d2);
        const denom = a * e - b * b;

        if (denom !== 0) {
          s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
        } else {
          s = 0;
        }

        t = (b * s + f) / e;

        if (t < 0) {
          t = 0;
          s = THREE.MathUtils.clamp(-c / a, 0, 1);
        } else if (t > 1) {
          t = 1;
          s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
        }
      }
    }

    outClosest1.copy(p1).addScaledVector(_d1, s);
    outClosest2.copy(p2).addScaledVector(_d2, t);
    return outClosest1.distanceTo(outClosest2);
  }

  /**
   * [Purpose]: Performs continuous swept collision volume testing between weapon blade segments (current/previous frames) and target body capsule.
   * @condition Invoked during active attack hitbox frames to prevent fast weapon swings from tunneling through character capsules.
   * @param currBlade,prevBlade,target Current and previous weapon blade segments (base, tip, radius), and target body capsule geometry.
   * @returns WeaponCollisionResult indicating hit status, shortest distance, contact point, and impact surface normal.
   */
  public static testSweptBladeToBody(
    currBlade: WeaponBladeSegment,
    prevBlade: WeaponBladeSegment | null,
    target: BodyCapsule,
  ): WeaponCollisionResult {
    // Target vertical spine segment
    _bodyBottom.set(
      target.position.x,
      target.position.y + target.radius,
      target.position.z,
    );
    _bodyTop.set(
      target.position.x,
      target.position.y + Math.max(target.radius, target.height - target.radius),
      target.position.z,
    );

    const hitThreshold = currBlade.radius + target.radius;

    // 1. Current frame segment test
    let minDist = this.distSegmentToSegment(
      currBlade.base,
      currBlade.tip,
      _bodyBottom,
      _bodyTop,
      _c1,
      _c2,
    );
    _bestContact.copy(_c2);

    if (minDist <= hitThreshold) {
      _sweptResult.hit = true;
      _sweptResult.distance = minDist;
      _sweptResult.contactPoint = _bestContact;
      return _sweptResult;
    }

    // 2. Continuous Swept Test (against previous frame if available)
    if (prevBlade) {
      // Test A: Previous frame segment
      const dPrev = this.distSegmentToSegment(
        prevBlade.base,
        prevBlade.tip,
        _bodyBottom,
        _bodyTop,
        _c1,
        _c2,
      );
      if (dPrev < minDist) {
        minDist = dPrev;
        _bestContact.copy(_c2);
      }
      if (dPrev <= hitThreshold) {
        _sweptResult.hit = true;
        _sweptResult.distance = dPrev;
        _sweptResult.contactPoint = _bestContact;
        return _sweptResult;
      }

      // Test B: Blade tip swept trajectory
      const dTip = this.distSegmentToSegment(
        prevBlade.tip,
        currBlade.tip,
        _bodyBottom,
        _bodyTop,
        _c1,
        _c2,
      );
      if (dTip < minDist) {
        minDist = dTip;
        _bestContact.copy(_c2);
      }
      if (dTip <= hitThreshold) {
        _sweptResult.hit = true;
        _sweptResult.distance = dTip;
        _sweptResult.contactPoint = _bestContact;
        return _sweptResult;
      }

      // Test C: Blade diagonal 1 (prev base -> curr tip)
      const dDiag1 = this.distSegmentToSegment(
        prevBlade.base,
        currBlade.tip,
        _bodyBottom,
        _bodyTop,
        _c1,
        _c2,
      );
      if (dDiag1 < minDist) {
        minDist = dDiag1;
        _bestContact.copy(_c2);
      }
      if (dDiag1 <= hitThreshold) {
        _sweptResult.hit = true;
        _sweptResult.distance = dDiag1;
        _sweptResult.contactPoint = _bestContact;
        return _sweptResult;
      }

      // Test D: Blade diagonal 2 (curr base -> prev tip)
      const dDiag2 = this.distSegmentToSegment(
        currBlade.base,
        prevBlade.tip,
        _bodyBottom,
        _bodyTop,
        _c1,
        _c2,
      );
      if (dDiag2 < minDist) {
        minDist = dDiag2;
        _bestContact.copy(_c2);
      }
      if (dDiag2 <= hitThreshold) {
        _sweptResult.hit = true;
        _sweptResult.distance = dDiag2;
        _sweptResult.contactPoint = _bestContact;
        return _sweptResult;
      }
    }

    _sweptResult.hit = minDist <= hitThreshold;
    _sweptResult.distance = minDist;
    _sweptResult.contactPoint = _bestContact;
    return _sweptResult;
  }

  /**
   * Tests a point/sphere (such as a kick foot bone) against a target body capsule.
   */
  public static testSphereToBody(
    spherePos: THREE.Vector3,
    sphereRadius: number,
    target: BodyCapsule,
  ): WeaponCollisionResult {
    _bodyBottom.set(
      target.position.x,
      target.position.y + target.radius,
      target.position.z,
    );
    _bodyTop.set(
      target.position.x,
      target.position.y + Math.max(target.radius, target.height - target.radius),
      target.position.z,
    );

    // Treat sphere as zero-length segment at spherePos
    const dist = this.distSegmentToSegment(spherePos, spherePos, _bodyBottom, _bodyTop, _c1, _c2);
    const hitThreshold = sphereRadius + target.radius;

    _sphereContact.copy(_c2);
    _sphereResult.hit = dist <= hitThreshold;
    _sphereResult.distance = dist;
    _sphereResult.contactPoint = _sphereContact;
    return _sphereResult;
  }
}

/**
 * [Purpose]: Pre-allocated per-weapon swept-blade state tracker eliminating per-frame segment clones.
 */
export class SweptBladeTracker {
  private readonly prevSegment: WeaponBladeSegment = {
    base: new THREE.Vector3(),
    tip: new THREE.Vector3(),
    radius: 0.36,
  };
  private hasPrev = false;

  public reset(): void {
    this.hasPrev = false;
  }

  public testAgainstCapsule(
    currBlade: WeaponBladeSegment,
    target: BodyCapsule,
  ): WeaponCollisionResult {
    const result = WeaponCollisionSystem.testSweptBladeToBody(
      currBlade,
      this.hasPrev ? this.prevSegment : null,
      target,
    );
    this.prevSegment.base.copy(currBlade.base);
    this.prevSegment.tip.copy(currBlade.tip);
    this.prevSegment.radius = currBlade.radius;
    this.hasPrev = true;
    return result;
  }
}
