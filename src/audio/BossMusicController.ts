import { loadBossMusicPresetResources } from './BossMusicPresetLoader';
import { BossMusicVoice } from './BossMusicVoice';
import {
  type BossMusicPreset,
  type DualTrackConfig,
  type SingleTrackConfig,
  DEFAULT_PROCEDURAL_PRESET,
} from './types';

export type MusicPhaseState = 'none' | 'phase1' | 'transitioning' | 'phase2';

export interface BossMusicPlaybackState {
  activePhase: MusicPhaseState;
  activePresetId: string | null;
  volume: number;
  phase1Progress: number;
  phase2Progress: number;
}

/**
 * Adaptive two-phase boss music controller coordinating Phase 1 -> Phase 2 crossfades
 * across decoded AudioBuffers and streaming HTMLAudioElements via BossMusicVoice.
 */
export class BossMusicController {
  private context: AudioContext | null = null;
  private musicMasterGain: GainNode | null = null;
  private currentPreset: BossMusicPreset = DEFAULT_PROCEDURAL_PRESET;

  private singleBuffer: AudioBuffer | null = null;
  private phase1Buffer: AudioBuffer | null = null;
  private phase2Buffer: AudioBuffer | null = null;

  private singleAudio: HTMLAudioElement | null = null;
  private p1Audio: HTMLAudioElement | null = null;
  private p2Audio: HTMLAudioElement | null = null;

  private readonly mediaSourceMap = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private readonly p1Voice = new BossMusicVoice(this.mediaSourceMap);
  private readonly p2Voice = new BossMusicVoice(this.mediaSourceMap);

  private activePhase: MusicPhaseState = 'none';
  private masterVolume = 0.75;
  private stopTimeoutId: number | null = null;
  private transitionTimeoutId: number | null = null;

  public onStateChange?: (state: BossMusicPlaybackState) => void;

  constructor(context?: AudioContext, parentDestination?: AudioNode) {
    if (context) this.init(context, parentDestination);
  }

  public init(context: AudioContext, parentDestination?: AudioNode): void {
    this.context = context;
    this.musicMasterGain = this.context.createGain();
    this.musicMasterGain.gain.setValueAtTime(this.masterVolume, this.context.currentTime);
    this.musicMasterGain.connect(parentDestination || this.context.destination);
  }

  private clearTimers(): void {
    if (this.stopTimeoutId !== null) {
      clearTimeout(this.stopTimeoutId);
      this.stopTimeoutId = null;
    }
    if (this.transitionTimeoutId !== null) {
      clearTimeout(this.transitionTimeoutId);
      this.transitionTimeoutId = null;
    }
  }

  public setVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.context && this.musicMasterGain) {
      this.musicMasterGain.gain.setValueAtTime(this.masterVolume, this.context.currentTime);
    }
    if (this.p1Audio) this.p1Audio.volume = this.masterVolume;
    if (this.p2Audio) this.p2Audio.volume = this.masterVolume;
    if (this.singleAudio) this.singleAudio.volume = this.masterVolume;
    this.notifyState();
  }

  public getVolume(): number {
    return this.masterVolume;
  }

  public getState(): BossMusicPlaybackState {
    return {
      activePhase: this.activePhase,
      activePresetId: this.currentPreset?.id || null,
      volume: this.masterVolume,
      phase1Progress: this.getProgress(1),
      phase2Progress: this.getProgress(2),
    };
  }

  private notifyState(): void {
    this.onStateChange?.(this.getState());
  }

  public getCurrentPreset(): BossMusicPreset {
    return this.currentPreset;
  }

  public isPlaying(): boolean {
    if (this.activePhase === 'none') return false;
    if (this.currentPreset.config.mode === 'single') {
      if (this.singleAudio) {
        return !this.singleAudio.paused && !this.singleAudio.ended && this.singleAudio.currentTime > 0;
      }
      return this.p1Voice.bufferSource !== null || this.p2Voice.bufferSource !== null;
    }
    if (this.activePhase === 'phase1') {
      return this.p1Audio
        ? !this.p1Audio.paused && !this.p1Audio.ended && this.p1Audio.currentTime > 0
        : this.p1Voice.bufferSource !== null;
    }
    return this.p2Audio
      ? !this.p2Audio.paused && !this.p2Audio.ended && this.p2Audio.currentTime > 0
      : this.p2Voice.bufferSource !== null;
  }

  public async loadPreset(preset: BossMusicPreset): Promise<void> {
    this.stop(0.05);
    this.currentPreset = preset;
    this.singleBuffer = null;
    this.phase1Buffer = null;
    this.phase2Buffer = null;
    this.singleAudio = BossMusicVoice.disposeStreamElement(this.singleAudio);
    this.p1Audio = BossMusicVoice.disposeStreamElement(this.p1Audio);
    this.p2Audio = BossMusicVoice.disposeStreamElement(this.p2Audio);

    if (!this.context) return;

    const loaded = await loadBossMusicPresetResources(this.context, preset);
    this.singleBuffer = loaded.singleBuffer;
    this.phase1Buffer = loaded.phase1Buffer;
    this.phase2Buffer = loaded.phase2Buffer;
    this.singleAudio = loaded.singleAudio;
    this.p1Audio = loaded.p1Audio;
    this.p2Audio = loaded.p2Audio;
    this.notifyState();
  }

  public preloadPhase2(): void {
    if (this.currentPreset.config.mode !== 'dual') return;
    const cfg = this.currentPreset.config as DualTrackConfig;
    if (cfg.phase2Url && !this.p2Audio) {
      this.p2Audio = BossMusicVoice.createStreamElement(cfg.phase2Url, cfg.phase2, cfg.phase2Duration);
    }
  }

  public async loadUrlBuffer(url: string): Promise<AudioBuffer> {
    if (!this.context) throw new Error('AudioContext not initialized');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load audio from "${url}": HTTP ${res.status}`);
    return await this.context.decodeAudioData(await res.arrayBuffer());
  }

  public async setDirectBuffer(buffer: AudioBuffer, mode: 'single' | 'p1' | 'p2'): Promise<void> {
    if (mode === 'single') {
      this.singleBuffer = buffer;
      this.singleAudio = null;
    } else if (mode === 'p1') {
      this.phase1Buffer = buffer;
      this.p1Audio = null;
    } else {
      this.phase2Buffer = buffer;
      this.p2Audio = null;
    }
  }

  public startPhase1(fadeDuration = 0.8): void {
    if (!this.context || !this.musicMasterGain) return;
    if (this.activePhase === 'phase1' && this.isPlaying()) return;

    this.clearTimers();
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => {});
    }

    this.p2Voice.fadeOutAndDetach(this.context, fadeDuration);
    if (this.p2Audio) {
      try {
        this.p2Audio.pause();
      } catch {}
    }

    const started = this.startVoiceForPhase(this.p1Voice, 1, fadeDuration, () => {
      if (this.activePhase === 'phase1' && !this.isPlaying()) {
        this.activePhase = 'none';
        this.notifyState();
      }
    });
    if (!started) {
      void this.loadPreset(this.currentPreset).then(() => this.startPhase1(fadeDuration));
      return;
    }

    this.activePhase = 'phase1';
    this.notifyState();
  }

  public transitionToPhase2(crossfadeDuration = 2.0): void {
    if (!this.context || !this.musicMasterGain) return;
    if (this.activePhase === 'phase2' || this.activePhase === 'transitioning') return;

    this.clearTimers();
    const { gain: oldGain, source: oldSource } = this.p1Voice.fadeOutAndDetach(this.context, crossfadeDuration);
    const oldP1Audio = this.p1Audio;

    this.startVoiceForPhase(this.p2Voice, 2, crossfadeDuration);

    this.activePhase = 'transitioning';
    this.notifyState();

    this.transitionTimeoutId = window.setTimeout(() => {
      this.transitionTimeoutId = null;
      try {
        oldSource?.stop();
        oldSource?.disconnect();
        oldGain?.disconnect();
      } catch {}
      if (this.activePhase === 'transitioning') {
        this.activePhase = 'phase2';
        if (oldP1Audio) oldP1Audio.pause();
        this.notifyState();
      }
    }, crossfadeDuration * 1000);
  }

  public playPhase2Direct(fadeDuration = 0.8): void {
    if (!this.context || !this.musicMasterGain) return;
    this.stopActiveSources(fadeDuration);
    this.startVoiceForPhase(this.p2Voice, 2, fadeDuration);
    this.activePhase = 'phase2';
    this.notifyState();
  }

  private startVoiceForPhase(
    voice: BossMusicVoice,
    phase: 1 | 2,
    fadeDuration: number,
    onPlayFailed?: () => void,
  ): boolean {
    if (!this.context || !this.musicMasterGain) return false;

    if (this.currentPreset.config.mode === 'single') {
      const cfg = this.currentPreset.config as SingleTrackConfig;
      const loopCfg = phase === 1 ? cfg.phase1 : cfg.phase2;
      if (this.singleAudio) {
        voice.startStream(
          this.context,
          this.musicMasterGain,
          this.singleAudio,
          loopCfg,
          cfg.duration,
          loopCfg.start || 0,
          this.masterVolume,
          fadeDuration,
          onPlayFailed,
        );
        return true;
      }
      if (!this.singleBuffer) return false;
      voice.startBuffer(
        this.context,
        this.musicMasterGain,
        this.singleBuffer,
        loopCfg.loopStart,
        loopCfg.loopEnd,
        loopCfg.start,
        fadeDuration,
      );
      return true;
    }

    const cfg = this.currentPreset.config as DualTrackConfig;
    const loopCfg = phase === 1 ? cfg.phase1 : cfg.phase2;
    const dur = phase === 1 ? cfg.phase1Duration : cfg.phase2Duration;
    if (phase === 2 && cfg.phase2Url && !this.p2Audio) {
      this.p2Audio = BossMusicVoice.createStreamElement(cfg.phase2Url, cfg.phase2, cfg.phase2Duration);
    }
    const audioEl = phase === 1 ? this.p1Audio : this.p2Audio;
    if (audioEl) {
      voice.startStream(
        this.context,
        this.musicMasterGain,
        audioEl,
        loopCfg,
        dur,
        0,
        this.masterVolume,
        fadeDuration,
        onPlayFailed,
      );
      return true;
    }
    const buf = phase === 1 ? this.phase1Buffer : this.phase2Buffer;
    if (!buf) return false;
    voice.startBuffer(
      this.context,
      this.musicMasterGain,
      buf,
      loopCfg.loopStart ?? 0,
      loopCfg.loopEnd ?? buf.duration,
      0,
      fadeDuration,
    );
    return true;
  }

  public stop(fadeDuration = 1.0): void {
    this.clearTimers();
    this.activePhase = 'none';
    this.stopActiveSources(fadeDuration);
    this.notifyState();
  }

  private stopActiveSources(fadeDuration: number): void {
    this.clearTimers();
    if (!this.context) return;

    const p1 = this.p1Voice.fadeOutAndDetach(this.context, fadeDuration);
    const p2 = this.p2Voice.fadeOutAndDetach(this.context, fadeDuration);
    const a1 = this.p1Audio;
    const a2 = this.p2Audio;
    const as = this.singleAudio;

    this.stopTimeoutId = window.setTimeout(() => {
      this.stopTimeoutId = null;
      for (const src of [p1.source, p2.source]) {
        try {
          src?.stop();
          src?.disconnect();
        } catch {}
      }
      if (this.activePhase === 'none') {
        for (const el of [a1, a2, as]) {
          try {
            el?.pause();
          } catch {}
        }
      }
    }, fadeDuration * 1000 + 50);
  }

  private getProgress(phase: 1 | 2): number {
    const isPhase1 = phase === 1 && (this.activePhase === 'phase1' || this.activePhase === 'transitioning');
    const isPhase2 = phase === 2 && (this.activePhase === 'phase2' || this.activePhase === 'transitioning');
    if (!isPhase1 && !isPhase2) return 0;

    const audioEl = phase === 1 ? this.p1Audio : this.p2Audio;
    if (audioEl?.duration) return audioEl.currentTime / audioEl.duration;
    if (this.singleAudio?.duration) return this.singleAudio.currentTime / this.singleAudio.duration;
    if (!this.context) return 0;

    const voice = phase === 1 ? this.p1Voice : this.p2Voice;
    const buf =
      this.currentPreset.config.mode === 'single'
        ? this.singleBuffer
        : phase === 1
          ? this.phase1Buffer
          : this.phase2Buffer;
    const dur = buf?.duration || 1;
    return ((this.context.currentTime - voice.startTime) % dur) / dur;
  }

  public dispose(): void {
    this.clearTimers();
    this.stop(0.1);
    this.musicMasterGain?.disconnect();
    this.musicMasterGain = null;
    this.p1Audio = BossMusicVoice.disposeStreamElement(this.p1Audio);
    this.p2Audio = BossMusicVoice.disposeStreamElement(this.p2Audio);
    this.singleAudio = BossMusicVoice.disposeStreamElement(this.singleAudio);
  }
}
