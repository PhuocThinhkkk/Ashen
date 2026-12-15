export interface LoopSegmentConfig {
  loopStart?: number;
  loopEnd?: number;
}

/**
 * Encapsulates a single boss-music channel (GainNode + AudioBufferSourceNode or
 * streaming HTMLAudioElement) with uniform fade-in/out and disposal.
 */
export class BossMusicVoice {
  public gainNode: GainNode | null = null;
  public bufferSource: AudioBufferSourceNode | null = null;
  public startTime = 0;

  private readonly mediaSourceMap: WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>;

  constructor(mediaSourceMap: WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>) {
    this.mediaSourceMap = mediaSourceMap;
  }

  public startBuffer(
    context: AudioContext,
    masterGain: GainNode,
    buffer: AudioBuffer,
    loopStart: number,
    loopEnd: number,
    startOffset: number,
    fadeDuration: number,
  ): void {
    this.stopImmediate();
    const now = context.currentTime;
    const gain = this.createFadeInGain(context, masterGain, now, fadeDuration);

    const src = context.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.max(0, loopStart);
    src.loopEnd = loopEnd > src.loopStart ? loopEnd : buffer.duration;
    src.connect(gain);

    const clampedOffset = Math.max(0, Math.min(startOffset, buffer.duration - 0.1));
    src.start(now, clampedOffset);

    this.bufferSource = src;
    this.startTime = now;
  }

  public startStream(
    context: AudioContext,
    masterGain: GainNode,
    audioEl: HTMLAudioElement,
    loopCfg: LoopSegmentConfig | undefined,
    duration: number | undefined,
    startOffset: number,
    masterVolume: number,
    fadeDuration: number,
    onPlayFailed?: () => void,
  ): void {
    this.stopImmediate();
    const now = context.currentTime;
    const gain = this.createFadeInGain(context, masterGain, now, fadeDuration);

    this.connectMediaElement(context, audioEl, gain, masterVolume);
    BossMusicVoice.setupAudioLoop(audioEl, loopCfg, duration);
    audioEl.currentTime = Math.max(0, startOffset);
    this.startTime = now;

    const playPromise = audioEl.play();
    if (playPromise !== undefined && onPlayFailed) {
      playPromise.catch(onPlayFailed);
    }
  }

  public fadeOutAndDetach(context: AudioContext, fadeDuration: number): {
    gain: GainNode | null;
    source: AudioBufferSourceNode | null;
  } {
    const oldGain = this.gainNode;
    const oldSource = this.bufferSource;
    if (oldGain) {
      try {
        const now = context.currentTime;
        oldGain.gain.setValueAtTime(oldGain.gain.value, now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeDuration);
      } catch {
        // Ignore ramp errors on closed/inactive nodes
      }
    }
    this.gainNode = null;
    this.bufferSource = null;
    return { gain: oldGain, source: oldSource };
  }

  public stopImmediate(audioEl?: HTMLAudioElement | null): void {
    if (this.bufferSource) {
      try {
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.bufferSource = null;
    }
    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.gainNode = null;
    }
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // Ignore pause errors
      }
    }
  }

  private createFadeInGain(
    context: AudioContext,
    masterGain: GainNode,
    now: number,
    fadeDuration: number,
  ): GainNode {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + fadeDuration);
    gain.connect(masterGain);
    this.gainNode = gain;
    return gain;
  }

  private connectMediaElement(
    context: AudioContext,
    audioEl: HTMLAudioElement,
    gainNode: GainNode,
    masterVolume: number,
  ): void {
    try {
      let source = this.mediaSourceMap.get(audioEl);
      if (!source) {
        source = context.createMediaElementSource(audioEl);
        this.mediaSourceMap.set(audioEl, source);
      }
      source.disconnect();
      source.connect(gainNode);
    } catch {
      audioEl.volume = masterVolume;
    }
  }

  public static createStreamElement(
    url: string,
    loopCfg?: LoopSegmentConfig,
    duration?: number,
  ): HTMLAudioElement {
    const audio = new Audio(url);
    audio.preload = 'auto';
    if (/^https?:\/\//i.test(url)) {
      audio.crossOrigin = 'anonymous';
    }
    BossMusicVoice.setupAudioLoop(audio, loopCfg, duration);
    return audio;
  }

  public static setupAudioLoop(
    audioEl: HTMLAudioElement,
    loopCfg?: LoopSegmentConfig,
    duration?: number,
  ): void {
    const lStart = loopCfg?.loopStart ?? 0;
    const lEnd = loopCfg?.loopEnd && loopCfg.loopEnd > lStart ? loopCfg.loopEnd : 0;
    const isFullTrack = lStart <= 0.05 && (!lEnd || (duration !== undefined && lEnd >= duration - 0.5));

    if (isFullTrack) {
      audioEl.loop = true;
      audioEl.ontimeupdate = null;
      audioEl.onended = null;
      return;
    }

    audioEl.loop = false;
    audioEl.ontimeupdate = () => {
      if (lEnd > 0 && audioEl.currentTime >= lEnd) {
        audioEl.currentTime = lStart;
        void audioEl.play().catch(() => {});
      }
    };
    audioEl.onended = () => {
      audioEl.currentTime = lStart;
      void audioEl.play().catch(() => {});
    };
  }

  public static disposeStreamElement(audioEl: HTMLAudioElement | null): null {
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
    }
    return null;
  }
}
