import { SettingsManager } from '../systems/SettingsManager';
import type { BossMusicController } from './BossMusicController';
import { BossMusicStorage } from './BossMusicStorage';
import { DEFAULT_PROCEDURAL_PRESET } from './types';

/**
 * Owns Web Audio API AudioContext lifecycle, master/sfx/music GainNode bus routing,
 * single-source gesture unlock listeners, and pending boss-music queue flushing.
 */
export class AudioEngineContext {
  public context: AudioContext | null = null;
  public unlocked = false;
  public masterGain: GainNode | null = null;
  public sfxGain: GainNode | null = null;
  public musicGain: GainNode | null = null;

  public pendingStartBossMusic = false;
  public pendingPresetId: string | null = null;

  private userInteractionCleanup: (() => void) | null = null;
  private readonly bossMusic: BossMusicController;
  private readonly onContextReady: () => Promise<void>;

  constructor(bossMusic: BossMusicController, onContextReady: () => Promise<void>) {
    this.bossMusic = bossMusic;
    this.onContextReady = onContextReady;
    this.attachInteractionListeners();
  }

  public get sfxDestination(): AudioNode {
    return this.sfxGain ?? this.context!.destination;
  }

  private attachInteractionListeners(): void {
    if (typeof window === 'undefined') return;

    const onUserInteraction = async () => {
      if (!this.context) {
        await this.unlock();
      } else if (this.context.state === 'suspended') {
        try {
          await this.context.resume();
        } catch {
          // Ignore gesture resume errors until next user interaction
        }
      }
      if (this.context?.state === 'running') {
        await this.flushUnlockedQueue();
      }
    };

    const removeListeners = () => {
      window.removeEventListener('pointerdown', onUserInteraction);
      window.removeEventListener('keydown', onUserInteraction);
      window.removeEventListener('touchstart', onUserInteraction);
      this.userInteractionCleanup = null;
    };

    this.userInteractionCleanup = removeListeners;
    window.addEventListener('pointerdown', onUserInteraction);
    window.addEventListener('keydown', onUserInteraction);
    window.addEventListener('touchstart', onUserInteraction, { passive: true });
  }

  public async unlock(): Promise<void> {
    if (this.unlocked && this.context?.state === 'running') return;

    if (!this.context && !this.initAudioGraph()) return;

    if (this.context!.state === 'suspended') {
      try {
        await this.context!.resume();
      } catch {
        // Ignore resume failure before gesture
      }
    }

    if (this.context!.state === 'running') {
      await this.flushUnlockedQueue();
    }
  }

  private initAudioGraph(): boolean {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return false;

    const ctx = new AudioContextClass();
    this.context = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(1.0, ctx.currentTime);
    this.masterGain.connect(ctx.destination);

    const initialSettings = SettingsManager.getInstance().data.audio;
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.setValueAtTime(initialSettings.sfxVolume, ctx.currentTime);
    this.sfxGain.connect(this.masterGain);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.setValueAtTime(initialSettings.bossMusicVolume, ctx.currentTime);
    this.musicGain.connect(this.masterGain);

    this.bossMusic.init(ctx, this.musicGain);
    return true;
  }

  private async flushUnlockedQueue(): Promise<void> {
    this.unlocked = true;

    const presetId =
      this.pendingPresetId ?? SettingsManager.getInstance().data.audio.selectedTrackId;
    if (this.pendingPresetId !== null || this.bossMusic.getState().activePresetId !== presetId) {
      const preset = BossMusicStorage.getPresetById(presetId) || DEFAULT_PROCEDURAL_PRESET;
      await this.bossMusic.loadPreset(preset);
      this.pendingPresetId = null;
    }

    await this.onContextReady();

    if (this.pendingStartBossMusic) {
      this.pendingStartBossMusic = false;
      this.bossMusic.startPhase1();
    }

    this.userInteractionCleanup?.();
  }

  public setMusicVolume(volume: number): void {
    if (this.context && this.musicGain) {
      this.musicGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), this.context.currentTime);
    }
    this.bossMusic.setVolume(volume);
  }

  public setSfxVolume(volume: number): void {
    if (this.context && this.sfxGain) {
      this.sfxGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), this.context.currentTime);
    }
  }

  public dispose(): void {
    this.userInteractionCleanup?.();
    this.masterGain?.disconnect();
    this.sfxGain?.disconnect();
    this.musicGain?.disconnect();
    void this.context?.close();
    this.context = null;
  }
}
