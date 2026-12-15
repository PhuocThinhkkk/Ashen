import { AudioSynthUtils } from './audioSynthUtils';

/**
 * Pure procedural SFX sound recipes for souls combat.
 */
export class SfxGenerators {
  public static playSwordSwoosh(ctx: AudioContext, dest: AudioNode, heavy = false): void {
    const now = ctx.currentTime;
    const duration = heavy ? 0.28 : 0.18;
    const startFreq = heavy ? 600 : 900;
    const endFreq = heavy ? 180 : 320;
    const peakGain = heavy ? 0.35 : 0.22;

    AudioSynthUtils.createNoiseBurst(ctx, dest, now, duration, startFreq, endFreq, peakGain);
  }

  public static playDodgeWhoosh(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, now, 0.28, 'sine', 260, 90, 0.18);
  }

  public static playHitImpact(ctx: AudioContext, dest: AudioNode, isHeavy = false): void {
    const now = ctx.currentTime;
    // Low thud
    const thudDuration = isHeavy ? 0.24 : 0.14;
    AudioSynthUtils.createPitchDropOscillator(
      ctx,
      dest,
      now,
      thudDuration,
      'triangle',
      isHeavy ? 140 : 200,
      35,
      isHeavy ? 0.45 : 0.28,
    );
    // Metallic ring
    const ringDuration = isHeavy ? 0.35 : 0.18;
    AudioSynthUtils.createMetallicRing(
      ctx,
      dest,
      now,
      ringDuration,
      isHeavy ? 1240 : 1680,
      isHeavy ? 0.25 : 0.15,
    );
  }

  public static playBossRoar(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;

    // 1. Deep guttural sub-bass sweep (160Hz -> 48Hz)
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, now, 1.8, 'sawtooth', 160, 48, 0.42);

    // 2. Resonant throat roar noise burst
    AudioSynthUtils.createNoiseBurst(ctx, dest, now, 1.5, 620, 110, 0.38);

    // 3. Sub-harmonic chest resonance stack
    [55, 82, 110].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 1.6, now + 0.5);
      osc.frequency.exponentialRampToValueAtTime(32, now + 1.8);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650, now);
      filter.frequency.exponentialRampToValueAtTime(95, now + 1.8);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);

      osc.connect(filter).connect(gain).connect(dest);
      osc.start(now);
      osc.stop(now + 1.9);
    });
  }

  public static playShockwaveBlast(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;

    // 1. Violent air compression / low-end pressure displacement (190Hz -> 28Hz)
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, now, 0.55, 'triangle', 190, 28, 0.55);

    // 2. Explosive wind rush
    AudioSynthUtils.createNoiseBurst(ctx, dest, now, 0.72, 880, 50, 0.45);
  }

  public static playLightningIgnition(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;

    // 1. High-frequency electrical arc crackles
    [0.0, 0.04, 0.09, 0.15].forEach((offset, idx) => {
      const t = now + offset;
      const crackleOsc = ctx.createOscillator();
      const crackleGain = ctx.createGain();
      crackleOsc.type = 'sawtooth';
      crackleOsc.frequency.setValueAtTime(1800 + idx * 300, t);
      crackleOsc.frequency.exponentialRampToValueAtTime(320, t + 0.06);

      crackleGain.gain.setValueAtTime(0.22, t);
      crackleGain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

      crackleOsc.connect(crackleGain).connect(dest);
      crackleOsc.start(t);
      crackleOsc.stop(t + 0.07);
    });

    // 2. Ignition flame whoosh
    AudioSynthUtils.createNoiseBurst(ctx, dest, now + 0.05, 0.65, 380, 950, 0.32);
  }

  public static playHitConfirm(ctx: AudioContext, dest: AudioNode, isHeavy = false): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isHeavy ? 1800 : 2400, now);
    osc.frequency.exponentialRampToValueAtTime(isHeavy ? 420 : 680, now + 0.12);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isHeavy ? 1200 : 1800, now);
    filter.Q.setValueAtTime(2.8, now);

    gain.gain.setValueAtTime(isHeavy ? 0.4 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(filter).connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.15);

    SfxGenerators.playHitImpact(ctx, dest, isHeavy);
  }

  public static playDamageTaken(ctx: AudioContext, dest: AudioNode, isHeavy = false, isBoss = false): void {
    const baseFreq = isBoss ? (isHeavy ? 80 : 120) : (isHeavy ? 130 : 170);
    AudioSynthUtils.createPitchDropOscillator(
      ctx,
      dest,
      ctx.currentTime,
      isHeavy ? 0.3 : 0.18,
      'triangle',
      baseFreq,
      30,
      isHeavy ? 0.45 : 0.3,
    );
  }

  public static playBossTelegraphRoar(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(85, now);
    osc.frequency.linearRampToValueAtTime(140, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.7);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(450, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.7);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.35, now + 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);

    osc.connect(filter).connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.8);
  }

  public static playStaminaDepleted(ctx: AudioContext, dest: AudioNode): void {
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, ctx.currentTime, 0.18, 'sine', 180, 90, 0.2);
  }

  public static playEstusUncork(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.045);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public static playEstusDrink(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    AudioSynthUtils.createNoiseBurst(ctx, dest, now, 0.34, 340, 1150, 0.18, 1.4);

    const freqs = [392.0, 587.33, 783.99, 1174.66];
    for (let idx = 0; idx < freqs.length; idx++) {
      const freq = freqs[idx];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      const delay = idx * 0.025;
      osc.frequency.setValueAtTime(freq * 0.992, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq, now + delay + 0.14);

      const peak = 0.14 / (idx * 0.55 + 1);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(peak, now + delay + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.85);

      osc.connect(gain).connect(dest);
      osc.start(now + delay);
      osc.stop(now + delay + 0.9);
    }
  }

  public static playStaggerClang(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const freqs = [840, 1260, 1680];
    for (let idx = 0; idx < freqs.length; idx++) {
      AudioSynthUtils.createMetallicRing(ctx, dest, now, 0.85, freqs[idx], 0.25 / (idx + 1));
    }
  }

  public static playVictoryStinger(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const notes = [293.66, 369.99, 440.0, 587.33];
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], now + i * 0.12);

      gain.gain.setValueAtTime(0.001, now + i * 0.12);
      gain.gain.linearRampToValueAtTime(0.18, now + i * 0.12 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 1.6);

      osc.connect(gain).connect(dest);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 1.8);
    }
  }

  public static playDeathStinger(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const notes = [146.83, 174.61, 220.0];
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(notes[i], now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(260, now);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

      osc.connect(filter).connect(gain).connect(dest);
      osc.start(now);
      osc.stop(now + 2.5);
    }
  }

  public static playPeakSwoosh(ctx: AudioContext, dest: AudioNode, frequency = 380, duration = 0.16, isHeavy = false): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isHeavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, frequency * 0.28), now + duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency * 0.8, now);
    filter.Q.setValueAtTime(isHeavy ? 2.5 : 3.5, now);

    const peakGain = isHeavy ? 0.32 : 0.22;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + duration * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter).connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  public static playFootstep(ctx: AudioContext, dest: AudioNode): void {
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, ctx.currentTime, 0.06, 'triangle', 95, 35, 0.22);
  }

  public static playLandingThud(ctx: AudioContext, dest: AudioNode): void {
    AudioSynthUtils.createPitchDropOscillator(ctx, dest, ctx.currentTime, 0.22, 'triangle', 120, 25, 0.45);
  }

  public static playGroundSlam(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(85, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + 0.8);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);

    gain.gain.setValueAtTime(0.7, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

    osc.connect(filter).connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 1.0);
  }
}
