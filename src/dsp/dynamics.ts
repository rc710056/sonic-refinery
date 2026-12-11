export interface CompressorParams {
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  attackMs: number;
  releaseMs: number;
  makeupDb: number;
}

export class StereoCompressor {
  private sampleRate: number;
  private envDb = -120;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
  }

  reset(): void {
    this.envDb = -120;
  }

  process(channels: Float32Array[], length: number, params: CompressorParams): void {
    const chCount = channels.length;
    if (chCount === 0 || length === 0) return;

    const attackCoeff = Math.exp(-1 / Math.max(1, (params.attackMs / 1000) * this.sampleRate));
    const releaseCoeff = Math.exp(-1 / Math.max(1, (params.releaseMs / 1000) * this.sampleRate));
    const makeupGain = Math.pow(10, params.makeupDb / 20);
    const ratio = Math.max(1, params.ratio);
    const kneeWidth = Math.max(0, Math.min(12, params.kneeDb ?? 4));

    for (let i = 0; i < length; i++) {
      // Stereo-linked peak/RMS hybrid detector
      let maxAbs = 0;
      for (let ch = 0; ch < chCount; ch++) {
        const a = Math.abs(channels[ch][i]);
        if (a > maxAbs) maxAbs = a;
      }
      const levelDb = maxAbs > 1e-6 ? 20 * Math.log10(maxAbs) : -120;

      if (levelDb > this.envDb) {
        this.envDb = attackCoeff * this.envDb + (1 - attackCoeff) * levelDb;
      } else {
        this.envDb = releaseCoeff * this.envDb + (1 - releaseCoeff) * levelDb;
      }

      // Soft-knee gain computer
      let gainReductionDb = 0;
      const overshoot = this.envDb - params.thresholdDb;
      if (kneeWidth <= 0.1) {
        if (overshoot > 0) gainReductionDb = overshoot * (1 - 1 / ratio);
      } else if (overshoot > kneeWidth / 2) {
        gainReductionDb = overshoot * (1 - 1 / ratio);
      } else if (overshoot > -kneeWidth / 2) {
        const x = overshoot + kneeWidth / 2;
        gainReductionDb = ((1 - 1 / ratio) * x * x) / (2 * kneeWidth);
      }

      const gain = Math.pow(10, -gainReductionDb / 20) * makeupGain;
      for (let ch = 0; ch < chCount; ch++) {
        channels[ch][i] *= gain;
      }
    }
  }
}

export interface LimiterParams {
  ceilingDb: number;
  releaseMs: number;
}

/**
 * Lookahead Peak Limiter with fixed lookahead buffer and hard safety ceiling clamp.
 */
export class LookaheadLimiter {
  readonly lookaheadSamples: number;
  private sampleRate: number;
  private delayBuffers: Float32Array[];
  private writeIdx = 0;
  private gainEnv = 1;

  constructor(channelCount: number, sampleRate: number, lookaheadMs = 4) {
    this.sampleRate = sampleRate;
    this.lookaheadSamples = Math.max(1, Math.round((lookaheadMs / 1000) * sampleRate));
    this.delayBuffers = Array.from(
      { length: channelCount },
      () => new Float32Array(this.lookaheadSamples),
    );
  }

  reset(): void {
    for (const buf of this.delayBuffers) buf.fill(0);
    this.writeIdx = 0;
    this.gainEnv = 1;
  }

  process(channels: Float32Array[], length: number, params: LimiterParams): void {
    const chCount = Math.min(channels.length, this.delayBuffers.length);
    if (chCount === 0 || length === 0) return;

    const ceilingLinear = Math.min(0.999, Math.pow(10, params.ceilingDb / 20));
    const attackCoeff = Math.exp(-1 / Math.max(1, this.lookaheadSamples * 0.5));
    const releaseCoeff = Math.exp(-1 / Math.max(1, (params.releaseMs / 1000) * this.sampleRate));

    for (let i = 0; i < length; i++) {
      let peakIn = 0;
      for (let ch = 0; ch < chCount; ch++) {
        const a = Math.abs(channels[ch][i]);
        if (a > peakIn) peakIn = a;
      }

      const targetGain = peakIn > ceilingLinear ? ceilingLinear / peakIn : 1;
      if (targetGain < this.gainEnv) {
        this.gainEnv = attackCoeff * this.gainEnv + (1 - attackCoeff) * targetGain;
      } else {
        this.gainEnv = releaseCoeff * this.gainEnv + (1 - releaseCoeff) * targetGain;
      }

      for (let ch = 0; ch < chCount; ch++) {
        const delayBuf = this.delayBuffers[ch];
        const delayed = delayBuf[this.writeIdx];
        delayBuf[this.writeIdx] = channels[ch][i];
        let out = delayed * this.gainEnv;
        // Hard safety clamp guarantees zero output clipping
        if (out > ceilingLinear) out = ceilingLinear;
        else if (out < -ceilingLinear) out = -ceilingLinear;
        channels[ch][i] = out;
      }

      this.writeIdx = (this.writeIdx + 1) % this.lookaheadSamples;
    }
  }
}
