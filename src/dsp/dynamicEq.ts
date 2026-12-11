import { designBiquad, MultiChannelBiquad } from './biquad.ts';

export interface DynamicEqParams {
  mudFreqHz: number;
  mudThresholdDb: number;
  mudMaxCutDb: number;
  harshFreqHz: number;
  harshThresholdDb: number;
  harshMaxCutDb: number;
}

/**
 * 2-Band Dynamic EQ for transparent mud & vocal harshness control:
 * Extracts each target band with a constant-Q bandpass filter, tracks its envelope,
 * and dynamically subtracts excess resonance ONLY when it exceeds thresholdDb.
 */
export class DynamicEqProcessor {
  private sampleRate: number;
  private lastMudFreq = -1;
  private lastHarshFreq = -1;
  private mudBp: MultiChannelBiquad;
  private harshBp: MultiChannelBiquad;
  private mudScratch: Float32Array[];
  private harshScratch: Float32Array[];
  private mudEnvDb = -120;
  private harshEnvDb = -120;

  constructor(channelCount: number, sampleRate: number, maxBlockSize = 4096) {
    this.sampleRate = sampleRate;
    const init = designBiquad('bandpass', 300, sampleRate, 1.4);
    this.mudBp = new MultiChannelBiquad(channelCount, init);
    this.harshBp = new MultiChannelBiquad(channelCount, init);
    this.mudScratch = Array.from({ length: channelCount }, () => new Float32Array(maxBlockSize));
    this.harshScratch = Array.from({ length: channelCount }, () => new Float32Array(maxBlockSize));
  }

  private ensureFilters(mudHz: number, harshHz: number): void {
    const safeMud = Math.max(150, Math.min(500, mudHz));
    const safeHarsh = Math.max(2000, Math.min(6000, harshHz));
    if (Math.abs(safeMud - this.lastMudFreq) >= 1) {
      this.lastMudFreq = safeMud;
      this.mudBp.setCoefficients(designBiquad('bandpass', safeMud, this.sampleRate, 1.4));
    }
    if (Math.abs(safeHarsh - this.lastHarshFreq) >= 1) {
      this.lastHarshFreq = safeHarsh;
      this.harshBp.setCoefficients(designBiquad('bandpass', safeHarsh, this.sampleRate, 1.6));
    }
  }

  private ensureScratch(length: number): void {
    if (this.mudScratch[0].length < length) {
      const chCount = this.mudScratch.length;
      this.mudScratch = Array.from({ length: chCount }, () => new Float32Array(length));
      this.harshScratch = Array.from({ length: chCount }, () => new Float32Array(length));
    }
  }

  reset(): void {
    this.mudBp.reset();
    this.harshBp.reset();
    this.mudEnvDb = -120;
    this.harshEnvDb = -120;
  }

  process(channels: Float32Array[], length: number, params: DynamicEqParams): void {
    const chCount = Math.min(channels.length, this.mudScratch.length);
    if (chCount === 0 || length === 0) return;

    this.ensureFilters(params.mudFreqHz, params.harshFreqHz);
    this.ensureScratch(length);

    for (let ch = 0; ch < chCount; ch++) {
      this.mudScratch[ch].set(channels[ch].subarray(0, length));
      this.harshScratch[ch].set(channels[ch].subarray(0, length));
    }

    this.mudBp.process(this.mudScratch, length);
    this.harshBp.process(this.harshScratch, length);

    const mudAtt = Math.exp(-1 / Math.max(1, 0.015 * this.sampleRate));
    const mudRel = Math.exp(-1 / Math.max(1, 0.12 * this.sampleRate));
    const harshAtt = Math.exp(-1 / Math.max(1, 0.005 * this.sampleRate));
    const harshRel = Math.exp(-1 / Math.max(1, 0.07 * this.sampleRate));

    const mudMax = Math.max(0, Math.min(6, params.mudMaxCutDb));
    const harshMax = Math.max(0, Math.min(6, params.harshMaxCutDb));

    for (let i = 0; i < length; i++) {
      let mudPeak = 0;
      let harshPeak = 0;
      for (let ch = 0; ch < chCount; ch++) {
        const am = Math.abs(this.mudScratch[ch][i]);
        const ah = Math.abs(this.harshScratch[ch][i]);
        if (am > mudPeak) mudPeak = am;
        if (ah > harshPeak) harshPeak = ah;
      }

      const mudDb = mudPeak > 1e-6 ? 20 * Math.log10(mudPeak) : -120;
      const harshDb = harshPeak > 1e-6 ? 20 * Math.log10(harshPeak) : -120;

      this.mudEnvDb =
        mudDb > this.mudEnvDb
          ? mudAtt * this.mudEnvDb + (1 - mudAtt) * mudDb
          : mudRel * this.mudEnvDb + (1 - mudRel) * mudDb;

      this.harshEnvDb =
        harshDb > this.harshEnvDb
          ? harshAtt * this.harshEnvDb + (1 - harshAtt) * harshDb
          : harshRel * this.harshEnvDb + (1 - harshRel) * harshDb;

      const mudRedDb =
        this.mudEnvDb > params.mudThresholdDb
          ? Math.min(mudMax, (this.mudEnvDb - params.mudThresholdDb) * 0.5)
          : 0;
      const harshRedDb =
        this.harshEnvDb > params.harshThresholdDb
          ? Math.min(harshMax, (this.harshEnvDb - params.harshThresholdDb) * 0.55)
          : 0;

      // Subtracting (1 - gain) * bandpass cleanly attenuates the peaking band dynamically
      const mudSub = 1 - Math.pow(10, -mudRedDb / 20);
      const harshSub = 1 - Math.pow(10, -harshRedDb / 20);

      for (let ch = 0; ch < chCount; ch++) {
        channels[ch][i] -= mudSub * this.mudScratch[ch][i] + harshSub * this.harshScratch[ch][i];
      }
    }
  }
}
