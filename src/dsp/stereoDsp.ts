import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export function applyStereoBalance(
  channels: Float32Array[],
  length: number,
  balanceDb: number,
): void {
  if (channels.length < 2 || Math.abs(balanceDb) < 0.01) return;
  const clamped = Math.max(-6, Math.min(6, balanceDb));
  // Positive balanceDb shifts energy toward Right; negative shifts toward Left.
  const leftGain = Math.pow(10, -clamped / 40);
  const rightGain = Math.pow(10, clamped / 40);
  const left = channels[0];
  const right = channels[1];
  for (let i = 0; i < length; i++) {
    left[i] *= leftGain;
    right[i] *= rightGain;
  }
}

export interface StereoWidthParams {
  width: number;
  bassMonoEnabled: boolean;
  bassMonoHz: number;
}

/**
 * Mid/Side Width processor with a transparent 4th-order (24 dB/oct) Side High-Pass
 * for bass-mono safety, leaving the Mid (center) signal completely uncolored.
 */
export class StereoWidthProcessor {
  private sampleRate: number;
  private lastCrossoverHz = -1;
  private sideHp1: MultiChannelBiquad;
  private sideHp2: MultiChannelBiquad;
  private sideScratch: Float32Array;

  constructor(sampleRate: number, maxBlockSize = 4096) {
    this.sampleRate = sampleRate;
    const init = designBiquad('highpass', 120, sampleRate, 0.707);
    this.sideHp1 = new MultiChannelBiquad(1, init);
    this.sideHp2 = new MultiChannelBiquad(1, init);
    this.sideScratch = new Float32Array(maxBlockSize);
  }

  private ensureCrossover(hz: number): void {
    const safeHz = Math.max(50, Math.min(250, hz));
    if (Math.abs(safeHz - this.lastCrossoverHz) < 1) return;
    this.lastCrossoverHz = safeHz;
    const coeffs = designBiquad('highpass', safeHz, this.sampleRate, 0.707);
    this.sideHp1.setCoefficients(coeffs);
    this.sideHp2.setCoefficients(coeffs);
  }

  private ensureScratch(length: number): void {
    if (this.sideScratch.length < length) {
      this.sideScratch = new Float32Array(length);
    }
  }

  reset(): void {
    this.sideHp1.reset();
    this.sideHp2.reset();
  }

  process(channels: Float32Array[], length: number, params: StereoWidthParams): void {
    if (channels.length < 2 || length === 0) return;

    const width = Math.max(0, Math.min(1.6, params.width));
    const left = channels[0];
    const right = channels[1];

    if (!params.bassMonoEnabled) {
      for (let i = 0; i < length; i++) {
        const m = 0.5 * (left[i] + right[i]);
        const s = 0.5 * (left[i] - right[i]) * width;
        left[i] = m + s;
        right[i] = m - s;
      }
      return;
    }

    this.ensureCrossover(params.bassMonoHz);
    this.ensureScratch(length);

    for (let i = 0; i < length; i++) {
      this.sideScratch[i] = 0.5 * (left[i] - right[i]);
    }

    const sideArr = [this.sideScratch];
    this.sideHp1.process(sideArr, length);
    this.sideHp2.process(sideArr, length);

    for (let i = 0; i < length; i++) {
      const m = 0.5 * (left[i] + right[i]);
      const s = this.sideScratch[i] * width;
      left[i] = m + s;
      right[i] = m - s;
    }
  }
}
