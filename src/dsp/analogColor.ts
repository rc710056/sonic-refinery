import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export interface AnalogColorParams {
  drive: number; // 0..0.35
  warmthDb: number; // 0..2.0
  brightnessDb: number; // -1.5..+1.5
}

/**
 * Optional Subtle Harmonic Color & Warmth Processor.
 * Strictly conservative: uses gentle level-compensated asymmetric tanh saturation
 * with DC blocking and subtle tonal shelves. Off by default.
 */
export class AnalogColorProcessor {
  private sampleRate: number;
  private warmthFilter: MultiChannelBiquad;
  private brightFilter: MultiChannelBiquad;
  private lastWarmth = -99;
  private lastBright = -99;
  private dcPrevX: Float64Array;
  private dcPrevY: Float64Array;

  constructor(channelCount: number, sampleRate: number) {
    this.sampleRate = sampleRate;
    this.warmthFilter = new MultiChannelBiquad(
      channelCount,
      designBiquad('lowshelf', 140, sampleRate, 0.7, 0),
    );
    this.brightFilter = new MultiChannelBiquad(
      channelCount,
      designBiquad('highshelf', 8500, sampleRate, 0.7, 0),
    );
    this.dcPrevX = new Float64Array(channelCount);
    this.dcPrevY = new Float64Array(channelCount);
  }

  private ensureFilters(warmthDb: number, brightnessDb: number): void {
    const safeW = Math.max(0, Math.min(2.0, warmthDb));
    const safeB = Math.max(-1.5, Math.min(1.5, brightnessDb));
    if (Math.abs(safeW - this.lastWarmth) >= 0.02) {
      this.lastWarmth = safeW;
      this.warmthFilter.setCoefficients(designBiquad('lowshelf', 140, this.sampleRate, 0.7, safeW));
    }
    if (Math.abs(safeB - this.lastBright) >= 0.02) {
      this.lastBright = safeB;
      this.brightFilter.setCoefficients(designBiquad('highshelf', 8500, this.sampleRate, 0.7, safeB));
    }
  }

  reset(): void {
    this.warmthFilter.reset();
    this.brightFilter.reset();
    this.dcPrevX.fill(0);
    this.dcPrevY.fill(0);
  }

  process(channels: Float32Array[], length: number, params: AnalogColorParams): void {
    const chCount = Math.min(channels.length, this.dcPrevX.length);
    if (chCount === 0 || length === 0) return;

    this.ensureFilters(params.warmthDb, params.brightnessDb);
    if (Math.abs(params.warmthDb) >= 0.05) {
      this.warmthFilter.process(channels, length);
    }
    if (Math.abs(params.brightnessDb) >= 0.05) {
      this.brightFilter.process(channels, length);
    }

    const drive = Math.max(0, Math.min(0.35, params.drive));
    if (drive < 0.005) return;

    // Gentle even+odd harmonic blend: bias adds subtle 2nd harmonic warmth; DC blocker cleans bias
    const preGain = 1 + drive * 2.2;
    const normScale = 1 / Math.tanh(preGain * 0.75);
    const bias = drive * 0.08;
    const r = 0.995;

    for (let ch = 0; ch < chCount; ch++) {
      const buf = channels[ch];
      let px = this.dcPrevX[ch];
      let py = this.dcPrevY[ch];
      for (let i = 0; i < length; i++) {
        const dry = buf[i];
        const shaped = (Math.tanh(dry * preGain + bias) - Math.tanh(bias)) * normScale * 0.75;
        // DC block shaped signal
        const y = shaped - px + r * py;
        px = shaped;
        py = y;
        // Parallel wet/dry blend scaled by drive for smooth non-destructive harmonic density
        const wetMix = Math.min(0.45, drive * 1.2);
        buf[i] = dry * (1 - wetMix) + y * wetMix;
      }
      this.dcPrevX[ch] = px;
      this.dcPrevY[ch] = py;
    }
  }
}
