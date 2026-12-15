import { BossMusicStorage } from './BossMusicStorage';
import { BossMusicVoice } from './BossMusicVoice';
import { generateProceduralBossTheme } from './ProceduralBossMusic';
import { BUILTIN_PROCEDURAL_ID, type BossMusicPreset } from './types';

export interface LoadedMusicResources {
  singleBuffer: AudioBuffer | null;
  phase1Buffer: AudioBuffer | null;
  phase2Buffer: AudioBuffer | null;
  singleAudio: HTMLAudioElement | null;
  p1Audio: HTMLAudioElement | null;
  p2Audio: HTMLAudioElement | null;
}

/**
 * Loads decoded AudioBuffers or streaming HTMLAudioElements for a boss music preset.
 */
export async function loadBossMusicPresetResources(
  context: AudioContext,
  preset: BossMusicPreset,
): Promise<LoadedMusicResources> {
  const res: LoadedMusicResources = {
    singleBuffer: null,
    phase1Buffer: null,
    phase2Buffer: null,
    singleAudio: null,
    p1Audio: null,
    p2Audio: null,
  };

  if (preset.id === BUILTIN_PROCEDURAL_ID) {
    const themes = await generateProceduralBossTheme(context.sampleRate);
    res.phase1Buffer = themes.phase1Buffer;
    res.phase2Buffer = themes.phase2Buffer;
    return res;
  }

  if (preset.config.mode === 'single') {
    const cfg = preset.config;
    if (cfg.url) {
      res.singleAudio = BossMusicVoice.createStreamElement(cfg.url, cfg.phase1, cfg.duration);
    } else if (cfg.fileKey) {
      const arrayBuf = await BossMusicStorage.getAudioBinary(cfg.fileKey);
      if (arrayBuf) {
        res.singleBuffer = await context.decodeAudioData(arrayBuf.slice(0));
      }
    }
    return res;
  }

  const cfg = preset.config;
  if (cfg.phase1Url) {
    res.p1Audio = BossMusicVoice.createStreamElement(cfg.phase1Url, cfg.phase1, cfg.phase1Duration);
  } else if (cfg.phase1FileKey) {
    const buf = await BossMusicStorage.getAudioBinary(cfg.phase1FileKey);
    res.phase1Buffer = buf ? await context.decodeAudioData(buf.slice(0)) : null;
  }

  if (cfg.phase2FileKey && !cfg.phase2Url) {
    const buf = await BossMusicStorage.getAudioBinary(cfg.phase2FileKey);
    res.phase2Buffer = buf ? await context.decodeAudioData(buf.slice(0)) : null;
  }

  return res;
}
