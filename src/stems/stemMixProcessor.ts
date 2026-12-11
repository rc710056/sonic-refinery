import { designBiquad, MultiChannelBiquad } from '../dsp/biquad.ts';
import { SplitBandDeEsser } from '../dsp/deesser.ts';
import { SideReverbReducer } from '../dsp/reverbReducer.ts';
import { StereoWidthProcessor } from '../dsp/stereoDsp.ts';
import { StereoTransientShaper } from '../dsp/transientAndTone.ts';
import type { StemId, StemMixConfig, StemSet } from './stemTypes.ts';

function cloneChannels(chans: readonly Float32Array[]): Float32Array[] {
  return chans.map((c) => new Float32Array(c));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function runInBlocks(
  channels: Float32Array[],
  totalSamples: number,
  fn: (views: Float32Array[], len: number) => void,
): void {
  const blockSize = 2048;
  for (let start = 0; start < totalSamples; start += blockSize) {
    const len = Math.min(blockSize, totalSamples - start);
    const views = channels.map((ch) => ch.subarray(start, start + len));
    fn(views, len);
  }
}

/**
 * Apply stem-specific surgical processing using the core DSP classes
 * and re-sum all stems cleanly back into a stereo mix.
 */
export function processAndSumStems(stems: StemSet, config: StemMixConfig): Float32Array[] {
  const numChannels = stems.vocals.length;
  const length = stems.lengthSamples;
  const sampleRate = stems.sampleRate;

  if (numChannels === 0 || length === 0) {
    return [];
  }

  const shouldInclude = (id: StemId): boolean => {
    if (config.soloStem !== null) {
      return config.soloStem === id;
    }
    return !config.mutedStems[id];
  };

  const out = Array.from({ length: numChannels }, () => new Float32Array(length));

  // 1. Vocals stem + dedicated vocal cleanup (De-Ess, De-Reverb, 2.85 kHz Presence)
  if (shouldInclude('vocals')) {
    const v = cloneChannels(stems.vocals);
    const deEsser =
      config.vocalDeEssAmount > 0.02
        ? new SplitBandDeEsser(numChannels, sampleRate, 2048)
        : null;
    const revReducer =
      config.vocalDeReverbAmount > 0.02 && numChannels >= 2
        ? new SideReverbReducer(sampleRate, 2048)
        : null;
    const presenceEq =
      Math.abs(config.vocalPresenceDb) > 0.05
        ? new MultiChannelBiquad(
            numChannels,
            designBiquad('peaking', 2850, sampleRate, 1.0, config.vocalPresenceDb),
          )
        : null;

    if (deEsser || revReducer || presenceEq) {
      runInBlocks(v, length, (views, len) => {
        if (deEsser) {
          deEsser.process(views, len, {
            frequencyHz: 6500,
            thresholdDb: -22 + (1 - config.vocalDeEssAmount) * 10,
            maxReductionDb: config.vocalDeEssAmount * 7.5,
          });
        }
        if (revReducer) {
          revReducer.process(views, len, {
            amount: config.vocalDeReverbAmount,
            cutoffHz: 320,
          });
        }
        if (presenceEq) {
          presenceEq.process(views, len);
        }
      });
    }

    const g = dbToLinear(config.gainsDb.vocals);
    for (let ch = 0; ch < numChannels; ch++) {
      const dst = out[ch];
      const src = v[ch];
      for (let i = 0; i < length; i++) {
        dst[i] += src[i] * g;
      }
    }
  }

  // 2. Drums stem + dedicated transient punch
  if (shouldInclude('drums')) {
    const d = cloneChannels(stems.drums);
    if (config.drumPunchAmount > 0.02) {
      const shaper = new StereoTransientShaper(sampleRate, numChannels, 2048);
      runInBlocks(d, length, (views, len) => {
        shaper.process(views, len, {
          attackBoost: config.drumPunchAmount,
          sustainTrim: -config.drumPunchAmount * 0.25,
          highAirProtect: true,
        });
      });
    }
    const g = dbToLinear(config.gainsDb.drums);
    for (let ch = 0; ch < numChannels; ch++) {
      const dst = out[ch];
      const src = d[ch];
      for (let i = 0; i < length; i++) {
        dst[i] += src[i] * g;
      }
    }
  }

  // 3. Bass stem + strict mono phase alignment < 120 Hz
  if (shouldInclude('bass')) {
    const b = cloneChannels(stems.bass);
    if (config.bassMonoTighten && numChannels >= 2) {
      const stereoProc = new StereoWidthProcessor(sampleRate, 2048);
      runInBlocks(b, length, (views, len) => {
        stereoProc.process(views, len, {
          width: 1.0,
          bassMonoEnabled: true,
          bassMonoHz: 120,
        });
      });
    }
    const g = dbToLinear(config.gainsDb.bass);
    for (let ch = 0; ch < numChannels; ch++) {
      const dst = out[ch];
      const src = b[ch];
      for (let i = 0; i < length; i++) {
        dst[i] += src[i] * g;
      }
    }
  }

  // 4. Other instruments stem
  if (shouldInclude('other')) {
    const g = dbToLinear(config.gainsDb.other);
    for (let ch = 0; ch < numChannels; ch++) {
      const dst = out[ch];
      const src = stems.other[ch];
      for (let i = 0; i < length; i++) {
        dst[i] += src[i] * g;
      }
    }
  }

  return out;
}
