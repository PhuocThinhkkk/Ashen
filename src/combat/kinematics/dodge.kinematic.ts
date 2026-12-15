import type { KinematicActionConfig } from './types';

/**
 * =========================================================================
 * SINGLE SOURCE OF TRUTH: DODGE ROLL TIMING, FRAMES & PHYSICS
 * =========================================================================
 */
export const DODGE_CONFIG = Object.freeze({
  startupStartFrame: 1,
  startupEndFrame: 32,
  startupDuration: 0.2,

  iframeStartFrame: 33,
  iframeEndFrame: 90,
  iframeDuration: 0.5,

  recoveryStartFrame: 91,
  recoveryEndFrame: 120,
  recoveryDuration: 0.3,

  totalDistanceMeters: 2.35,
  staminaCost: 20,
});

export const DODGE_KINEMATIC_ACTIONS: Record<string, KinematicActionConfig> = {
  dodge: {
    id: 'dodge',
    fileName: 'Stand To Roll.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 143,
    fps: 60,
    duration:
      DODGE_CONFIG.startupDuration +
      DODGE_CONFIG.iframeDuration +
      DODGE_CONFIG.recoveryDuration,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      {
        type: 'Windup',
        startFrame: DODGE_CONFIG.startupStartFrame,
        endFrame: DODGE_CONFIG.startupEndFrame,
      },
      {
        type: 'Airborne',
        startFrame: DODGE_CONFIG.iframeStartFrame,
        endFrame: DODGE_CONFIG.iframeEndFrame,
      },
      {
        type: 'Recovery',
        startFrame: DODGE_CONFIG.recoveryStartFrame,
        endFrame: DODGE_CONFIG.recoveryEndFrame,
      },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {
      landingDustFrames: [
        { frame: DODGE_CONFIG.iframeStartFrame, bones: ['mixamorig:Hips'] },
        {
          frame: DODGE_CONFIG.recoveryStartFrame,
          bones: ['mixamorig:LeftFoot', 'mixamorig:RightFoot'],
        },
        { frame: 106, bones: ['mixamorig:LeftFoot'] },
      ],
    },
    audio: {
      peakSwooshFrame: DODGE_CONFIG.iframeStartFrame,
      peakSwooshFreq: 180,
      peakSwooshDuration: 0.24,
      footstepFrames: [
        { frame: DODGE_CONFIG.recoveryStartFrame, bone: 'mixamorig:LeftFoot', heavy: false },
        { frame: 106, bone: 'mixamorig:LeftFoot', heavy: false },
      ],
    },
  },

  dodge_front: {
    id: 'dodge_front',
    fileName: 'Standing Dodge Forward.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 31,
    fps: 60,
    duration: 31 / 60,
    rootMotion: { type: 'Root Motion', deltaY: 2.16, deltaX: 0, curve: 'dodgeHop' },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 8 },
      { type: 'Airborne', startFrame: 9, endFrame: 22 },
      { type: 'Recovery', startFrame: 23, endFrame: 31 },
    ],
    crossfadeDurationOut: 0.16,
    vfx: {
      landingDustFrames: [{ frame: 23, bones: ['mixamorig:LeftFoot', 'mixamorig:RightFoot'] }],
    },
    audio: {
      peakSwooshFrame: 9,
      peakSwooshFreq: 210,
      peakSwooshDuration: 0.22,
      footstepFrames: [{ frame: 23, bone: 'mixamorig:LeftFoot', heavy: true }],
    },
  },

  dodge_back: {
    id: 'dodge_back',
    fileName: 'Standing Dodge Backward.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 50,
    fps: 60,
    duration: 50 / 60,
    rootMotion: { type: 'Root Motion', deltaY: -2.19, deltaX: 0, curve: 'dodgeHop' },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 9 },
      { type: 'Airborne', startFrame: 10, endFrame: 28 },
      { type: 'Recovery', startFrame: 29, endFrame: 50 },
    ],
    crossfadeDurationOut: 0.18,
    vfx: {
      landingDustFrames: [{ frame: 29, bones: ['mixamorig:LeftFoot', 'mixamorig:RightFoot'] }],
    },
    audio: {
      peakSwooshFrame: 10,
      peakSwooshFreq: 195,
      peakSwooshDuration: 0.26,
      footstepFrames: [{ frame: 29, bone: 'mixamorig:RightFoot', heavy: true }],
    },
  },

  dodge_left: {
    id: 'dodge_left',
    fileName: 'Standing Dodge Left.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 30,
    fps: 60,
    duration: 30 / 60,
    rootMotion: { type: 'Root Motion', deltaY: 0, deltaX: 1.87, curve: 'dodgeHop' },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 8 },
      { type: 'Airborne', startFrame: 9, endFrame: 22 },
      { type: 'Recovery', startFrame: 23, endFrame: 30 },
    ],
    crossfadeDurationOut: 0.16,
    vfx: {
      landingDustFrames: [{ frame: 23, bones: ['mixamorig:LeftFoot', 'mixamorig:RightFoot'] }],
    },
    audio: {
      peakSwooshFrame: 9,
      peakSwooshFreq: 225,
      peakSwooshDuration: 0.22,
      footstepFrames: [{ frame: 23, bone: 'mixamorig:LeftFoot', heavy: true }],
    },
  },

  dodge_right: {
    id: 'dodge_right',
    fileName: 'Standing Dodge Right.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 30,
    fps: 60,
    duration: 30 / 60,
    rootMotion: { type: 'Root Motion', deltaY: 0, deltaX: -1.92, curve: 'dodgeHop' },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 7 },
      { type: 'Airborne', startFrame: 8, endFrame: 21 },
      { type: 'Recovery', startFrame: 22, endFrame: 30 },
    ],
    crossfadeDurationOut: 0.16,
    vfx: {
      landingDustFrames: [{ frame: 22, bones: ['mixamorig:LeftFoot', 'mixamorig:RightFoot'] }],
    },
    audio: {
      peakSwooshFrame: 8,
      peakSwooshFreq: 225,
      peakSwooshDuration: 0.22,
      footstepFrames: [{ frame: 22, bone: 'mixamorig:RightFoot', heavy: true }],
    },
  },
};
