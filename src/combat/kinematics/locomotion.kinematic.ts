import type { KinematicActionConfig } from './types';

export const LOCOMOTION_KINEMATIC_ACTIONS: Record<string, KinematicActionConfig> = {
  hit: {
    id: 'hit',
    fileName: 'Great Sword Impact.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 76,
    fps: 60,
    duration: 76 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Impact', startFrame: 1, endFrame: 16 },
      { type: 'Recovery', startFrame: 17, endFrame: 76 },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {
      peakSparksFrame: 12,
      peakSparksBone: 'mixamorig:RightHand',
      peakSparksCount: 10,
    },
    audio: {
      peakImpactFrame: 1,
      peakImpactHeavy: false,
    },
  },

  idle: {
    id: 'idle',
    fileName: 'Great Sword Idle.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 121,
    fps: 60,
    duration: 121 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 61 },
      { type: 'Recovery', startFrame: 62, endFrame: 121 },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {},
    audio: {},
  },

  run: {
    id: 'run',
    fileName: 'Great Sword Run.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 37,
    fps: 60,
    duration: 37 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 10 },
      { type: 'Airborne', startFrame: 11, endFrame: 28 },
      { type: 'Recovery', startFrame: 29, endFrame: 37 },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {
      landingDustFrames: [{ frame: 29, bones: ['mixamorig:RightFoot'] }],
    },
    audio: {
      footstepFrames: [
        { frame: 5, bone: 'mixamorig:LeftFoot', heavy: false },
        { frame: 29, bone: 'mixamorig:RightFoot', heavy: false },
      ],
    },
  },

  strafe_left: {
    id: 'strafe_left',
    fileName: 'Great Sword Strafe Left.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 39,
    fps: 60,
    duration: 39 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 10 },
      { type: 'Airborne', startFrame: 11, endFrame: 30 },
      { type: 'Recovery', startFrame: 31, endFrame: 39 },
    ],
    crossfadeDurationOut: 0.15,
    vfx: {
      landingDustFrames: [{ frame: 31, bones: ['mixamorig:LeftFoot'] }],
    },
    audio: {
      footstepFrames: [
        { frame: 10, bone: 'mixamorig:RightFoot', heavy: false },
        { frame: 31, bone: 'mixamorig:LeftFoot', heavy: false },
      ],
    },
  },

  strafe_right: {
    id: 'strafe_right',
    fileName: 'Great Sword Strafe right.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 66,
    fps: 60,
    duration: 66 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 17 },
      { type: 'Airborne', startFrame: 18, endFrame: 50 },
      { type: 'Recovery', startFrame: 51, endFrame: 66 },
    ],
    crossfadeDurationOut: 0.15,
    vfx: {
      landingDustFrames: [{ frame: 51, bones: ['mixamorig:RightFoot'] }],
    },
    audio: {
      footstepFrames: [
        { frame: 17, bone: 'mixamorig:LeftFoot', heavy: false },
        { frame: 51, bone: 'mixamorig:RightFoot', heavy: false },
      ],
    },
  },

  walk_backward: {
    id: 'walk_backward',
    fileName: 'Great Sword Walk backward.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 78,
    fps: 60,
    duration: 78 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 20 },
      { type: 'Airborne', startFrame: 21, endFrame: 59 },
      { type: 'Recovery', startFrame: 60, endFrame: 78 },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {
      landingDustFrames: [{ frame: 60, bones: ['mixamorig:RightFoot'] }],
    },
    audio: {
      footstepFrames: [
        { frame: 20, bone: 'mixamorig:LeftFoot', heavy: false },
        { frame: 60, bone: 'mixamorig:RightFoot', heavy: false },
      ],
    },
  },

  walk: {
    id: 'walk',
    fileName: 'Great Sword Walk forward.fbx',
    actionName: 'Armature|mixamo.com|Layer0',
    totalFrames: 82,
    fps: 60,
    duration: 82 / 60,
    rootMotion: { type: 'In-Place', deltaY: 0, deltaX: 0 },
    phases: [
      { type: 'Windup', startFrame: 1, endFrame: 21 },
      { type: 'Airborne', startFrame: 22, endFrame: 62 },
      { type: 'Recovery', startFrame: 63, endFrame: 82 },
    ],
    crossfadeDurationOut: 0.20,
    vfx: {
      landingDustFrames: [{ frame: 63, bones: ['mixamorig:RightFoot'] }],
    },
    audio: {
      footstepFrames: [
        { frame: 21, bone: 'mixamorig:LeftFoot', heavy: false },
        { frame: 63, bone: 'mixamorig:RightFoot', heavy: false },
      ],
    },
  },
};
