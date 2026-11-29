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
}
