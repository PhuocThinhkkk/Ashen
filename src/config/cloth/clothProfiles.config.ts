import type { ClothGarmentType } from '../skins/SkinTypes';

export interface GarmentProfile {
  readonly gravity: number;
  readonly drag: number;
  readonly stiffness: number;
  readonly slipstreamGain: number;
  readonly windScale: number;
  readonly collarBackBias: number;
  readonly enforceBackHalfSpace: boolean;
  readonly particleRadius: number;
}

export const GARMENT_PROFILES: Readonly<Record<ClothGarmentType, GarmentProfile>> = Object.freeze({
  cape: Object.freeze({
    gravity: 13.5,
    drag: 0.905,
    stiffness: 0.0,
    slipstreamGain: 1.65,
    windScale: 1.0,
    collarBackBias: 0.055,
    enforceBackHalfSpace: true,
    particleRadius: 0.032,
  }),
  skirt: Object.freeze({
    gravity: 14.0,
    drag: 0.89,
    stiffness: 0.38,
    slipstreamGain: 0.95,
    windScale: 0.45,
    collarBackBias: 0.0,
    enforceBackHalfSpace: false,
    particleRadius: 0.028,
  }),
  hair: Object.freeze({
    gravity: 7.2,
    drag: 0.86,
    stiffness: 0.45,
    slipstreamGain: 1.1,
    windScale: 0.6,
    collarBackBias: 0.0,
    enforceBackHalfSpace: false,
    particleRadius: 0.018,
  }),
  acc: Object.freeze({
    gravity: 15.0,
    drag: 0.84,
    stiffness: 0.42,
    slipstreamGain: 1.2,
    windScale: 0.5,
    collarBackBias: 0.0,
    enforceBackHalfSpace: false,
    particleRadius: 0.022,
  }),
});

export const GARMENT_PRIORITY_RANK: Readonly<Record<ClothGarmentType, number>> = Object.freeze({
  cape: 0,
  skirt: 1,
  hair: 2,
  acc: 3,
});
