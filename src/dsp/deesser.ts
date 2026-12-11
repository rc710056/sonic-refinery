import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export interface DeEsserParams {
  frequencyHz: number;
  thresholdDb: number;
  maxReductionDb: number;
}

/**
 * Split-band De-Esser:
 * Splits signal into Low (< crossover) and High (>= crossover) using complementary
 * 2nd-order filters; detects sibilant peaks around frequencyHz and smoothly ducks only High band.
 */
export class SplitBandDeEsser {
  private sampleRate: number;
  private lastFreq = -1;
  private lpFilter: MultiChannelBiquad;
  private hpFilter: MultiChannelBiquad;
  private scFilter: MultiChannelBiquad;
  private lowScratch: Float32Array[];
  private scScratch: Float32Array[];
  private envDb = -120;

  constructor(channelCount: number, sampleRate: number, maxBlockSize = 4096) {
    this.sampleRate = sampleRate;
    const initCoeff = designBiquad('lowpass', 6000, sampleRate);
    this.lpFilter = new MultiChannelBiquad(channelCount, initCoeff);
    this.hpFilter = new MultiChannelBiquad(channelCount, initCoeff);
    this.scFilter = new MultiChannelBiquad(channelCount, initCoeff);
    this.lowScratch = Array.from({ length: channelCount }, () => new Float32Array(maxBlockSize));
    this.scScratch = Array.from({ length: channelCount }, () => new Float32Array(maxBlockSize));
  }

  private ensureFilters(frequencyHz: number): void {
    const safeCenter = Math.max(4000, Math.min(10000, frequencyHz));
    if (Math.abs(safeCenter - this.lastFreq) < 1) return;
    this.lastFreq = safeCenter;
    const splitHz = Math.max(3000, safeCenter * 0.7);
    this.lpFilter.setCoefficients(designBiquad('lowpass', splitHz, this.sampleRate, 0.707));
    this.hpFilter.setCoefficients(designBiquad('highpass', splitHz, this.sampleRate, 0.707));
    this.scFilter.setCoefficients(designBiquad('bandpass', safeCenter, this.sampleRate, 1.5));
  }

  private ensureScratch(length: number): void {
    if (this.lowScratch[0].length < length) {
      const chCount = this.lowScratch.length;
      this.lowScratch = Array.from({ length: chCount }, () => new Float32Array(length));
      this.scScratch = Array.from({ length: chCount }, () => new Float32Array(length));
    }
  }

  reset(): void {
    this.lpFilter.reset();
    this.hpFilter.reset();
    this.scFilter.reset();
    this.envDb = -120;
  }

  process(channels: Float32Array[], length: number, params: DeEsserParams): void {
    const chCount = Math.min(channels.length, this.lowScratch.length);
    if (chCount === 0 || length === 0) return;

    this.ensureFilters(params.frequencyHz);
    this.ensureScratch(length);

    for (let ch = 0; ch < chCount; ch++) {
      this.lowScratch[ch].set(channels[ch].subarray(0, length));
      this.scScratch[ch].set(channels[ch].subarray(0, length));
    }

    // Split low & high bands (phase-inverted HPF sums cleanly with LPF for 2nd-order Butterworth crossover)
    this.lpFilter.process(this.lowScratch, length);
    this.hpFilter.process(channels, length);
    this.scFilter.process(this.scScratch, length);

    const attackCoeff = Math.exp(-1 / Math.max(1, 0.002 * this.sampleRate)); // 2ms fast sibilance attack
    const releaseCoeff = Math.exp(-1 / Math.max(1, 0.05 * this.sampleRate)); // 50ms release
    const maxRed = Math.max(0, Math.min(12, params.maxReductionDb));

    for (let i = 0; i < length; i++) {
      let scPeak = 0;
      for (let ch = 0; ch < chCount; ch++) {
        const a = Math.abs(this.scScratch[ch][i]);
        if (a > scPeak) scPeak = a;
      }
      const scDb = scPeak > 1e-6 ? 20 * Math.log10(scPeak) : -120;

      if (scDb > this.envDb) {
        this.envDb = attackCoeff * this.envDb + (1 - attackCoeff) * scDb;
      } else {
        this.envDb = releaseCoeff * this.envDb + (1 - releaseCoeff) * scDb;
      }

      let redDb = 0;
      if (this.envDb > params.thresholdDb) {
        redDb = Math.min(maxRed, (this.envDb - params.thresholdDb) * 0.75);
      }
      const highGain = Math.pow(10, -redDb / 20);

      for (let ch = 0; ch < chCount; ch++) {
        channels[ch][i] = this.lowScratch[ch][i] + channels[ch][i] * highGain;
      }
    }
  }
}
