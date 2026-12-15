export type KinematicPhaseType = 'Windup' | 'Airborne' | 'Impact' | 'Recovery';

export interface KinematicPhase {
  type: KinematicPhaseType;
  startFrame: number;
  endFrame: number;
  metrics?: Record<string, unknown>;
}

export interface KinematicHitboxConfig {
  boneName: 'mixamorig:RightHand' | 'mixamorig:LeftFoot';
  activeStartFrame: number;
  activeEndFrame: number;
  activeWindows?: Array<{ startFrame: number; endFrame: number }>;
  peakVelocityFrame: number;
  peakVelocityMs: number;
  peakVelocityBone: string;
}

export interface KinematicVFXConfig {
  landingDustFrames?: Array<{
    frame: number;
    bones: Array<'mixamorig:LeftFoot' | 'mixamorig:RightFoot' | 'mixamorig:Hips' | 'mixamorig:RightHand' | string>;
  }>;
  peakSparksFrame?: number;
  peakSparksBone?: string;
  peakSparksCount?: number;
  weaponTrailFrames?: {
    startFrame: number;
    endFrame: number;
    bone: string;
  };
  weaponTrailWindows?: Array<{
    startFrame: number;
    endFrame: number;
    bone: string;
  }>;
}

export type RootMotionCurveKind = 'none' | 'jumpLeap' | 'slideSineOut' | 'dodgeHop';

export interface KinematicAudioConfig {
  peakSwooshFrame?: number;
  peakSwooshFreq?: number;
  peakSwooshDuration?: number;
  peakImpactFrame?: number;
  peakImpactHeavy?: boolean;
  triggersGroundSlam?: boolean;
  footstepFrames?: Array<{
    frame: number;
    bone: 'mixamorig:LeftFoot' | 'mixamorig:RightFoot';
    heavy?: boolean;
  }>;
}

export interface KinematicActionConfig {
  id: string;
  fileName: string;
  actionName: string;
  totalFrames: number;
  fps: number;
  duration: number;
  rootMotion: {
    type: 'In-Place' | 'Root Motion';
    deltaY: number;
    deltaX: number;
    curve?: RootMotionCurveKind;
  };
  phases: KinematicPhase[];
  hitbox?: KinematicHitboxConfig;
  crossfadeDurationOut: number;
  vfx: KinematicVFXConfig;
  audio: KinematicAudioConfig;
}
