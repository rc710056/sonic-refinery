import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export interface TransientShaperParams {
  attackBoost: number; // -0.5..+0.8
  sustainTrim: number; // -0.5..+0.4
  highAirProtect?: boolean; // Protects >3.5 kHz from amplifying AI high-end fizz
}

/**
 * Envelope-Differential Transient Shaper with optional >3.5 kHz High-Air Protection.
 * Compares fast attack (1.5 ms) vs slower body (35 ms) to sharpen kick/snare/pluck onsets
 * on Low & Mid frequencies while leaving high-frequency neural sheen unpumped.
 */
export class StereoTransientShaper {
  private sampleRate: number;
  private fastEnv = 0;
  private slowEnv = 0;
  private lpFilter: MultiChannelBiquad;
  private hpFilter: MultiChannelBiquad;
  private highScratch: Float32Array[];

  constructor(sampleRate: number, channelCount = 2, maxBlockSize = 4096) {
    this.sampleRate = sampleRate;
    this.lpFilter = new MultiChannelBiquad(
      channelCount,
      designBiquad('lowpass', 3500, sampleRate, 0.707),
    );
    this.hpFilter = new MultiChannelBiquad(
      channelCount,
      designBiquad('highpass', 3500, sampleRate, 0.707),
    );
    this.highScratch = Array.from({ length: channelCount }, () => new Float32Array(maxBlockSize));
  }

  reset(): void {
    this.fastEnv = 0;
    this.slowEnv = 0;
    this.lpFilter.reset();
    this.hpFilter.reset();
  }

  private ensureScratch(chCount: number, length: number): void {
    if (this.highScratch.length < chCount || this.highScratch[0].length < length) {
      this.highScratch = Array.from({ length: chCount }, () => new Float32Array(length));
    }
  }

  process(channels: Float32Array[], length: number, params: TransientShaperParams): void {
    const chCount = channels.length;
    if (chCount === 0 || length === 0) return;
    if (Math.abs(params.attackBoost) < 0.01 && Math.abs(params.sustainTrim) < 0.01) return;

    const protectAir = params.highAirProtect !== false;
    if (protectAir) {
      this.ensureScratch(chCount, length);
      for (let ch = 0; ch < chCount; ch++) {
        this.highScratch[ch].set(channels[ch].subarray(0, length));
      }
      this.lpFilter.process(channels, length);
      this.hpFilter.process(this.highScratch, length);
    }

    const fastAttack = Math.exp(-1 / Math.max(1, 0.0015 * this.sampleRate));
    const fastRelease = Math.exp(-1 / Math.max(1, 0.025 * this.sampleRate));
    const slowAttack = Math.exp(-1 / Math.max(1, 0.035 * this.sampleRate));
    const slowRelease = Math.exp(-1 / Math.max(1, 0.16 * this.sampleRate));

    const attackAmt = Math.max(-0.5, Math.min(0.8, params.attackBoost));
    const sustainAmt = Math.max(-0.5, Math.min(0.4, params.sustainTrim));

    for (let i = 0; i < length; i++) {
      let peak = 0;
      for (let ch = 0; ch < chCount; ch++) {
        const a = Math.abs(channels[ch][i]);
        if (a > peak) peak = a;
      }

      this.fastEnv =
        peak > this.fastEnv
          ? fastAttack * this.fastEnv + (1 - fastAttack) * peak
          : fastRelease * this.fastEnv + (1 - fastRelease) * peak;

      this.slowEnv =
        peak > this.slowEnv
          ? slowAttack * this.slowEnv + (1 - slowAttack) * peak
          : slowRelease * this.slowEnv + (1 - slowRelease) * peak;

      const diff = this.fastEnv - this.slowEnv;
      let gainDb = 0;
      if (diff > 1e-4) {
        const onsetRatio = Math.min(1, diff / (this.slowEnv + 0.02));
        gainDb += attackAmt * 6.0 * onsetRatio;
      } else if (this.slowEnv > 1e-4) {
        const tailRatio = Math.min(1, (-diff + 0.005) / (this.slowEnv + 0.03));
        gainDb += sustainAmt * 3.5 * tailRatio;
      }

      const clampedDb = Math.max(-6, Math.min(6, gainDb));
      const gain = Math.pow(10, clampedDb / 20);
      for (let ch = 0; ch < chCount; ch++) {
        const shaped = channels[ch][i] * gain;
        channels[ch][i] = protectAir ? shaped + this.highScratch[ch][i] : shaped;
      }
    }
  }
}
