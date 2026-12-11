import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export interface ReverbReducerParams {
  amount: number; // 0..0.6
  cutoffHz: number; // 200..1000
}

/**
 * Conservative Stereo Side-Channel Ambient Attenuator.
 * Targets uncorrelated diffuse Side energy above cutoffHz relative to Mid transient energy.
 * Limitation: Has no effect on mono tracks or reverb embedded solely in the Mid channel.
 */
export class SideReverbReducer {
  private sampleRate: number;
  private lastCutoff = -1;
  private sideHpFilter: MultiChannelBiquad;
  private sideScratch: Float32Array;
  private midFastEnv = 0;
  private midSlowEnv = 0;
  private sideEnv = 0;

  constructor(sampleRate: number, maxBlockSize = 4096) {
    this.sampleRate = sampleRate;
    this.sideHpFilter = new MultiChannelBiquad(1, designBiquad('highpass', 350, sampleRate));
    this.sideScratch = new Float32Array(maxBlockSize);
  }

  private ensureFilter(cutoffHz: number): void {
    const safe = Math.max(150, Math.min(1200, cutoffHz));
    if (Math.abs(safe - this.lastCutoff) < 1) return;
    this.lastCutoff = safe;
    this.sideHpFilter.setCoefficients(designBiquad('highpass', safe, this.sampleRate, 0.707));
  }

  reset(): void {
    this.sideHpFilter.reset();
    this.midFastEnv = 0;
    this.midSlowEnv = 0;
    this.sideEnv = 0;
  }

  process(channels: Float32Array[], length: number, params: ReverbReducerParams): void {
    if (channels.length < 2 || length === 0 || params.amount <= 0.001) return;

    this.ensureFilter(params.cutoffHz);
    if (this.sideScratch.length < length) {
      this.sideScratch = new Float32Array(length);
    }

    const left = channels[0];
    const right = channels[1];
    const amount = Math.max(0, Math.min(0.6, params.amount));

    for (let i = 0; i < length; i++) {
      this.sideScratch[i] = 0.5 * (left[i] - right[i]);
    }
    this.sideHpFilter.process([this.sideScratch], length);

    const fastCoeff = Math.exp(-1 / Math.max(1, 0.006 * this.sampleRate));
    const slowCoeff = Math.exp(-1 / Math.max(1, 0.09 * this.sampleRate));

    for (let i = 0; i < length; i++) {
      const mid = 0.5 * (left[i] + right[i]);
      const fullSide = 0.5 * (left[i] - right[i]);
      const highSide = this.sideScratch[i];
      const lowSide = fullSide - highSide;

      const absMid = Math.abs(mid);
      this.midFastEnv = fastCoeff * this.midFastEnv + (1 - fastCoeff) * absMid;
      this.midSlowEnv = slowCoeff * this.midSlowEnv + (1 - slowCoeff) * absMid;
      this.sideEnv = slowCoeff * this.sideEnv + (1 - slowCoeff) * Math.abs(highSide);

      // Flux/transient gate: preserve wide dry transients; attenuate mostly during decaying diffuse tails
      const isTransient = this.midFastEnv > this.midSlowEnv * 1.35;
      const ratio = this.midSlowEnv > 1e-5 ? this.sideEnv / (this.midSlowEnv + 1e-5) : 1;
      const excess = Math.max(0, Math.min(1, ratio - 0.35));
      const transientScale = isTransient ? 0.25 : 1.0;
      const sideGain = 1 - amount * excess * transientScale;
      const outSide = lowSide + highSide * sideGain;

      left[i] = mid + outSide;
      right[i] = mid - outSide;
    }
  }
}
