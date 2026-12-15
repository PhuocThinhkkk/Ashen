import { AudioEngineContext } from '../audio/AudioEngineContext';
import { BossMusicController } from '../audio/BossMusicController';
import { BossMusicStorage } from '../audio/BossMusicStorage';
import { SfxBufferBank, type SoundKey } from '../audio/SfxBufferBank';
import { SfxGenerators } from '../audio/synth/sfxGenerators';
import { DEFAULT_PROCEDURAL_PRESET } from '../audio/types';

export type { SoundKey };

/**
 * Facade for Soulslike combat SFX (sampled buffers + procedural Web Audio fallbacks)
 * and adaptive two-phase boss music.
 */
export class AudioSystem {
  public readonly bossMusic = new BossMusicController();
  private readonly bufferBank = new SfxBufferBank();
  private readonly engine: AudioEngineContext;

  constructor() {
    this.engine = new AudioEngineContext(this.bossMusic, async () => {
      await this.bufferBank.ensureLoaded(this.engine.context);
    });
  }

  public get context(): AudioContext | null {
    return this.engine.context;
  }

  public get unlocked(): boolean {
    return this.engine.unlocked;
  }

  private get isRunning(): boolean {
    return !!this.engine.context && this.engine.context.state === 'running';
  }

  public async unlock(): Promise<void> {
    await this.engine.unlock();
  }

  public async setBossMusicTrack(presetId: string): Promise<void> {
    if (!this.isRunning || !this.engine.unlocked) {
      this.engine.pendingPresetId = presetId;
      if (this.engine.context) {
        const preset = BossMusicStorage.getPresetById(presetId) || DEFAULT_PROCEDURAL_PRESET;
        await this.bossMusic.loadPreset(preset);
      }
      return;
    }
    const preset = BossMusicStorage.getPresetById(presetId) || DEFAULT_PROCEDURAL_PRESET;
    await this.bossMusic.loadPreset(preset);
  }

  public getAudioDiagnostics() {
    return {
      contextState: (this.engine.context?.state || 'uninitialized') as
        | 'suspended'
        | 'running'
        | 'closed'
        | 'uninitialized',
      isUnlocked: this.engine.unlocked,
      activePhase: this.bossMusic.getState().activePhase,
      isPlaying: this.bossMusic.isPlaying(),
      activeTrackId: this.bossMusic.getState().activePresetId,
    };
  }

  public setMusicVolume(volume: number): void {
    this.engine.setMusicVolume(volume);
  }

  public setSfxVolume(volume: number): void {
    this.engine.setSfxVolume(volume);
  }

  public async startBossMusic(): Promise<void> {
    if (!this.isRunning || !this.engine.unlocked) {
      this.engine.pendingStartBossMusic = true;
      await this.engine.unlock();
      return;
    }
    this.bossMusic.startPhase1();
  }

  public preloadBossPhase2(): void {
    this.bossMusic.preloadPhase2();
  }

  public transitionToBossPhase2(): void {
    if (!this.engine.unlocked || !this.engine.context) return;
    this.bossMusic.transitionToPhase2();
  }

  public stopBossMusic(fadeDuration = 1.0): void {
    this.engine.pendingStartBossMusic = false;
    this.bossMusic.stop(fadeDuration);
  }

  private playBuffer(key: SoundKey, volume = 1.0, pitchVariation = 0.08): boolean {
    return this.bufferBank.play(
      this.engine.context,
      this.isRunning ? this.engine.sfxDestination : null,
      key,
      volume,
      pitchVariation,
    );
  }

  public attackSwing(heavy = false): void {
    this.swordSwing(heavy);
  }

  public swordSwing(heavy = false): void {
    const played = heavy
      ? this.playBuffer(this.bufferBank.get('swingHeavy') ? 'swingHeavy' : 'swingLight', 0.75)
      : this.playBuffer('swingLight', 0.65);
    if (played || !this.isRunning) return;
    SfxGenerators.playSwordSwoosh(this.engine.context!, this.engine.sfxDestination, heavy);
  }

  public dodgeWhoosh(): void {
    if (!this.isRunning) return;
    SfxGenerators.playDodgeWhoosh(this.engine.context!, this.engine.sfxDestination);
  }

  public hitImpact(isHeavy = false): void {
    if (!this.isRunning) return;
    SfxGenerators.playHitImpact(this.engine.context!, this.engine.sfxDestination, isHeavy);
  }

  public hitConfirm(isHeavy = false): void {
    if (this.playBuffer('swordClash', isHeavy ? 0.95 : 0.7) || !this.isRunning) return;
    SfxGenerators.playHitConfirm(this.engine.context!, this.engine.sfxDestination, isHeavy);
  }

  public damageTaken(isHeavy = false, isBoss = false): void {
    if (!isBoss) this.playBuffer('damageGrunt', 0.85);
    if (!this.isRunning) return;
    SfxGenerators.playDamageTaken(this.engine.context!, this.engine.sfxDestination, isHeavy, isBoss);
  }

  public bossTelegraph(): void {
    this.bossTelegraphRoar();
  }

  public bossSmash(): void {
    this.playGroundSlam();
  }

  public bossTelegraphRoar(): void {
    if (!this.isRunning) return;
    SfxGenerators.playBossTelegraphRoar(this.engine.context!, this.engine.sfxDestination);
  }

  public phase2Roar(): void {
    this.playBossRoar();
  }

  public playBossRoar(): void {
    if (!this.isRunning) return;
    SfxGenerators.playBossRoar(this.engine.context!, this.engine.sfxDestination);
  }

  public playShockwaveBlast(): void {
    if (!this.isRunning) return;
    SfxGenerators.playShockwaveBlast(this.engine.context!, this.engine.sfxDestination);
  }

  public playLightningIgnition(): void {
    if (!this.isRunning) return;
    SfxGenerators.playLightningIgnition(this.engine.context!, this.engine.sfxDestination);
  }

  public staminaDepleted(): void {
    if (!this.isRunning) return;
    SfxGenerators.playStaminaDepleted(this.engine.context!, this.engine.sfxDestination);
  }

  public estusUncork(): void {
    if (!this.isRunning) return;
    SfxGenerators.playEstusUncork(this.engine.context!, this.engine.sfxDestination);
  }

  public estusDrink(): void {
    if (!this.isRunning) return;
    SfxGenerators.playEstusDrink(this.engine.context!, this.engine.sfxDestination);
  }

  public staggerClang(): void {
    if (this.playBuffer('swordClash', 1.0) || !this.isRunning) return;
    SfxGenerators.playStaggerClang(this.engine.context!, this.engine.sfxDestination);
  }

  public victoryStinger(): void {
    if (!this.isRunning) return;
    SfxGenerators.playVictoryStinger(this.engine.context!, this.engine.sfxDestination);
  }

  public deathStinger(): void {
    if (!this.isRunning) return;
    SfxGenerators.playDeathStinger(this.engine.context!, this.engine.sfxDestination);
  }

  public playPeakSwoosh(frequency = 380, duration = 0.16, isHeavy = false): void {
    const played = this.playBuffer(isHeavy ? 'swingHeavy' : 'swingLight', isHeavy ? 0.8 : 0.65);
    if (played || !this.isRunning) return;
    SfxGenerators.playPeakSwoosh(this.engine.context!, this.engine.sfxDestination, frequency, duration, isHeavy);
  }

  public playFootstep(_heavy = false): void {
    if (this.playBuffer('footstepHeavy', 0.55) || !this.isRunning) return;
    SfxGenerators.playFootstep(this.engine.context!, this.engine.sfxDestination);
  }

  public playLandingThud(heavy = false): void {
    if (heavy) {
      this.playGroundSlam();
      return;
    }
    if (this.playBuffer('footstepHeavy', 0.85) || !this.isRunning) return;
    SfxGenerators.playLandingThud(this.engine.context!, this.engine.sfxDestination);
  }

  public playGroundSlam(): void {
    if (this.playBuffer('groundSlam', 1.0, 0.04) || !this.isRunning) return;
    SfxGenerators.playGroundSlam(this.engine.context!, this.engine.sfxDestination);
  }

  public dispose(): void {
    this.bossMusic.dispose();
    this.engine.dispose();
  }
}
