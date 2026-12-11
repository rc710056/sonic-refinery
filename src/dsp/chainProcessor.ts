import type { DspChainConfig, DspModuleId } from '../types/dsp.ts';
import { AnalogColorProcessor } from './analogColor.ts';
import { designBiquad, MultiChannelBiquad } from './biquad.ts';
import { SplitBandDeEsser } from './deesser.ts';
import { DynamicEqProcessor } from './dynamicEq.ts';
import { LookaheadLimiter, StereoCompressor } from './dynamics.ts';
import { SideReverbReducer } from './reverbReducer.ts';
import { applySectionLeveler } from './sectionLeveler.ts';
import { applySpectralDeResonator } from './spectralDeResonator.ts';
import { applyStereoBalance, StereoWidthProcessor } from './stereoDsp.ts';
import { StereoTransientShaper } from './transientAndTone.ts';

export class DspChainProcessor {
  private sampleRate: number;
  private channelCount: number;
  private config: DspChainConfig;

  private dcPrevX: Float64Array;
  private dcPrevY: Float64Array;
  private hpf: MultiChannelBiquad;
  private lpf: MultiChannelBiquad;
  private eqFilters: MultiChannelBiquad[];
  private dynamicEq: DynamicEqProcessor;
  private deEsser: SplitBandDeEsser;
  private reverbReducer: SideReverbReducer;
  private transientShaper: StereoTransientShaper;
  private compressor: StereoCompressor;
  private analogColor: AnalogColorProcessor;
  private stereoWidth: StereoWidthProcessor;
  private limiter: LookaheadLimiter;

  constructor(channelCount: number, sampleRate: number, config: DspChainConfig) {
    this.channelCount = Math.max(1, channelCount);
    this.sampleRate = sampleRate;
    this.config = config;

    this.dcPrevX = new Float64Array(this.channelCount);
    this.dcPrevY = new Float64Array(this.channelCount);
    this.hpf = new MultiChannelBiquad(
      this.channelCount,
      designBiquad('highpass', config.highPass.frequencyHz, sampleRate),
    );
    this.lpf = new MultiChannelBiquad(
      this.channelCount,
      designBiquad('lowpass', config.lowPass.frequencyHz, sampleRate),
    );
    this.eqFilters = config.parametricEq.bands.map(
      (b) =>
        new MultiChannelBiquad(
          this.channelCount,
          designBiquad(b.type, b.frequencyHz, sampleRate, b.q, b.gainDb),
        ),
    );
    this.dynamicEq = new DynamicEqProcessor(this.channelCount, sampleRate);
    this.deEsser = new SplitBandDeEsser(this.channelCount, sampleRate);
    this.reverbReducer = new SideReverbReducer(sampleRate);
    this.transientShaper = new StereoTransientShaper(sampleRate);
    this.compressor = new StereoCompressor(sampleRate);
    this.analogColor = new AnalogColorProcessor(this.channelCount, sampleRate);
    this.stereoWidth = new StereoWidthProcessor(sampleRate);
    this.limiter = new LookaheadLimiter(this.channelCount, sampleRate, 4);
  }

  updateConfig(next: DspChainConfig): void {
    this.config = next;
    this.hpf.setCoefficients(
      designBiquad('highpass', next.highPass.frequencyHz, this.sampleRate),
    );
    this.lpf.setCoefficients(
      designBiquad('lowpass', next.lowPass.frequencyHz, this.sampleRate),
    );
    next.parametricEq.bands.forEach((b, idx) => {
      this.eqFilters[idx]?.setCoefficients(
        designBiquad(b.type, b.frequencyHz, this.sampleRate, b.q, b.gainDb),
      );
    });
  }

  getLimiterLookaheadSamples(): number {
    return this.limiter.lookaheadSamples;
  }

  reset(): void {
    this.dcPrevX.fill(0);
    this.dcPrevY.fill(0);
    this.hpf.reset();
    this.lpf.reset();
    for (const eq of this.eqFilters) eq.reset();
    this.dynamicEq.reset();
    this.deEsser.reset();
    this.reverbReducer.reset();
    this.transientShaper.reset();
    this.compressor.reset();
    this.analogColor.reset();
    this.stereoWidth.reset();
    this.limiter.reset();
  }

  private applyInputTrim(channels: Float32Array[], length: number): void {
    const { gainDb, removeDc } = this.config.inputTrim;
    const gain = Math.pow(10, Math.max(-18, Math.min(12, gainDb)) / 20);
    const r = 0.995;

    for (let ch = 0; ch < Math.min(channels.length, this.channelCount); ch++) {
      const buf = channels[ch];
      let px = this.dcPrevX[ch];
      let py = this.dcPrevY[ch];
      for (let i = 0; i < length; i++) {
        let s = buf[i];
        if (removeDc) {
          const y = s - px + r * py;
          px = s;
          py = y;
          s = y;
        }
        buf[i] = s * gain;
      }
      this.dcPrevX[ch] = px;
      this.dcPrevY[ch] = py;
    }
  }

  processBlock(
    channels: Float32Array[],
    length: number,
    options?: { soloModule?: DspModuleId; skipLimiter?: boolean },
  ): void {
    const solo = options?.soloModule;
    const shouldRun = (id: DspModuleId, enabled: boolean) =>
      solo ? solo === id : enabled;

    if (shouldRun('inputTrim', this.config.inputTrim.enabled)) {
      this.applyInputTrim(channels, length);
    }

    if (shouldRun('highPass', this.config.highPass.enabled)) {
      this.hpf.process(channels, length);
    }

    if (shouldRun('lowPass', this.config.lowPass.enabled)) {
      this.lpf.process(channels, length);
    }

    if (shouldRun('parametricEq', this.config.parametricEq.enabled)) {
      this.config.parametricEq.bands.forEach((b, idx) => {
        if (b.enabled && Math.abs(b.gainDb) >= 0.05) {
          this.eqFilters[idx]?.process(channels, length);
        }
      });
    }

    if (shouldRun('dynamicEq', this.config.dynamicEq.enabled)) {
      this.dynamicEq.process(channels, length, this.config.dynamicEq);
    }

    if (shouldRun('deEsser', this.config.deEsser.enabled)) {
      this.deEsser.process(channels, length, this.config.deEsser);
    }

    if (shouldRun('reverbReducer', this.config.reverbReducer.enabled)) {
      this.reverbReducer.process(channels, length, this.config.reverbReducer);
    }

    if (shouldRun('transientShaper', this.config.transientShaper.enabled)) {
      this.transientShaper.process(channels, length, this.config.transientShaper);
    }

    if (shouldRun('compressor', this.config.compressor.enabled)) {
      this.compressor.process(channels, length, this.config.compressor);
    }

    if (shouldRun('analogColor', this.config.analogColor.enabled)) {
      this.analogColor.process(channels, length, this.config.analogColor);
    }

    if (shouldRun('stereoBalance', this.config.stereoBalance.enabled)) {
      applyStereoBalance(channels, length, this.config.stereoBalance.balanceDb);
    }

    if (shouldRun('stereoWidth', this.config.stereoWidth.enabled)) {
      this.stereoWidth.process(channels, length, this.config.stereoWidth);
    }

    // Safety limiter always protects output unless explicitly skipped (e.g. before offline normalize)
    const runLimiter =
      !options?.skipLimiter && (solo ? true : this.config.limiter.enabled);
    if (runLimiter) {
      this.limiter.process(channels, length, this.config.limiter);
    }
  }
}

/**
 * Full-track non-destructive offline DSP processor.
 * Clones source channels, runs deterministic chunked DSP, applies optional 2-pass Peak Normalizer,
 * and latency-compensates Lookahead Limiter so output aligns sample-for-sample with original.
 */
export function processOfflineChain(
  sourceChannels: readonly Float32Array[],
  sampleRate: number,
  config: DspChainConfig,
  options?: {
    soloModule?: DspModuleId;
    onProgress?: (percent: number) => void;
  },
): Float32Array[] {
  const numChannels = sourceChannels.length;
  const length = sourceChannels[0]?.length ?? 0;
  if (numChannels === 0 || length === 0) return [];

  const out = sourceChannels.map((ch) => new Float32Array(ch));
  const processor = new DspChainProcessor(numChannels, sampleRate, config);
  const blockSize = 2048;

  const solo = options?.soloModule;
  const useNormalizer = !solo && config.peakNormalizer.enabled;
  const useLimiter = solo ? true : config.limiter.enabled;

  // Pre-Pass: Section-to-section level & L/R drift smoothing (full-track envelope)
  if (solo === 'sectionLeveler' || (!solo && config.sectionLeveler.enabled)) {
    applySectionLeveler(out, sampleRate, config.sectionLeveler);
  }

  // Pass 1: Run all chunked non-limiter stages
  for (let start = 0; start < length; start += blockSize) {
    const len = Math.min(blockSize, length - start);
    const views = out.map((ch) => ch.subarray(start, start + len));
    processor.processBlock(views, len, {
      soloModule: solo,
      skipLimiter: true,
    });
    if (options?.onProgress && start % (blockSize * 16) === 0) {
      options.onProgress(Math.round((start / length) * 60));
    }
  }

  // Pass 1b: Overlap-add STFT Spectral De-Resonator (targets metallic vocoder peaks)
  if (solo === 'spectralDeResonator' || (!solo && config.spectralDeResonator.enabled)) {
    applySpectralDeResonator(out, sampleRate, config.spectralDeResonator);
  }
  options?.onProgress?.(75);

  // Pass 2: Peak Normalization (headroom-safe)
  if (useNormalizer || solo === 'peakNormalizer') {
    let peak = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const buf = out[ch];
      for (let i = 0; i < length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak > 1e-6) {
      const targetLin = Math.pow(10, Math.min(-0.1, config.peakNormalizer.targetPeakDb) / 20);
      // Cap boost at +12 dB to avoid pulling noise floor up excessively on near-silent tracks
      const scale = Math.min(4, targetLin / peak);
      for (let ch = 0; ch < numChannels; ch++) {
        const buf = out[ch];
        for (let i = 0; i < length; i++) {
          buf[i] *= scale;
        }
      }
    }
  }

  // Pass 3: Latency-compensated Lookahead Safety Limiter (prevents clipping introduced by processing)
  if (useLimiter) {
    const limiter = new LookaheadLimiter(numChannels, sampleRate, 4);
    const delay = limiter.lookaheadSamples;
    const paddedLen = length + delay;
    const padded = out.map((ch) => {
      const p = new Float32Array(paddedLen);
      p.set(ch, 0);
      return p;
    });

    for (let start = 0; start < paddedLen; start += blockSize) {
      const len = Math.min(blockSize, paddedLen - start);
      const views = padded.map((ch) => ch.subarray(start, start + len));
      limiter.process(views, len, config.limiter);
    }

    // Shift left by `delay` samples so sample indices match Original 1:1
    for (let ch = 0; ch < numChannels; ch++) {
      out[ch].set(padded[ch].subarray(delay, delay + length));
    }
  }

  options?.onProgress?.(100);
  return out;
}
