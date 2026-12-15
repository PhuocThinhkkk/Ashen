import { getAssetUrl } from '../utils/assetPath';

export type SoundKey =
  | 'swingLight'
  | 'swingHeavy'
  | 'swordClash'
  | 'groundSlam'
  | 'damageGrunt'
  | 'footstepHeavy';

const SFX_MANIFEST: ReadonlyArray<{ readonly key: SoundKey; readonly assetPath: string }> = Object.freeze([
  { key: 'swingLight', assetPath: 'assets/sfx/sword_swing_light.mp3' },
  { key: 'swingHeavy', assetPath: 'assets/sfx/sword_swing_heavy.mp3' },
  { key: 'swordClash', assetPath: 'assets/sfx/sword_clash_heavy.mp3' },
  { key: 'groundSlam', assetPath: 'assets/sfx/ground_slam.mp3' },
  { key: 'damageGrunt', assetPath: 'assets/sfx/damage_grunt.mp3' },
  { key: 'footstepHeavy', assetPath: 'assets/sfx/footstep_heavy.mp3' },
]);

/**
 * Sampled SFX buffer bank with single in-flight load guard so buffers are never
 * fetched before AudioContext exists or double-fetched during unlock races.
 */
export class SfxBufferBank {
  private readonly buffers: Partial<Record<SoundKey, AudioBuffer>> = {};
  private inFlightLoad: Promise<void> | null = null;

  public get(key: SoundKey): AudioBuffer | undefined {
    return this.buffers[key];
  }

  public ensureLoaded(context: AudioContext | null): Promise<void> {
    if (!context) return Promise.resolve();
    if (this.inFlightLoad) return this.inFlightLoad;

    this.inFlightLoad = this.loadMissing(context).finally(() => {
      this.inFlightLoad = null;
    });
    return this.inFlightLoad;
  }

  private async loadMissing(context: AudioContext): Promise<void> {
    for (let i = 0; i < SFX_MANIFEST.length; i++) {
      const { key, assetPath } = SFX_MANIFEST[i];
      if (this.buffers[key]) continue;
      try {
        const res = await fetch(getAssetUrl(assetPath));
        if (!res.ok) continue;
        const arrayBuf = await res.arrayBuffer();
        this.buffers[key] = await context.decodeAudioData(arrayBuf);
      } catch {
        // Silently fall back to synthesized audio if fetch/decode unavailable
      }
    }
  }

  public play(
    context: AudioContext | null,
    destination: AudioNode | null,
    key: SoundKey,
    volume = 1.0,
    pitchVariation = 0.08,
  ): boolean {
    const buffer = this.buffers[key];
    if (!context || context.state !== 'running' || !destination || !buffer) {
      return false;
    }

    try {
      const source = context.createBufferSource();
      source.buffer = buffer;
      if (pitchVariation > 0) {
        source.playbackRate.value = 1.0 + (Math.random() - 0.5) * pitchVariation * 2;
      }
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain).connect(destination);
      source.start();
      return true;
    } catch {
      return false;
    }
  }
}
