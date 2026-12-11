import Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import { EssentiaWASM } from 'essentia.js/dist/essentia-wasm.es.js';
import type { MusicalAnalysisReport } from './musicalAnalysis.ts';

let cachedEssentia: Essentia | null = null;

function getEssentia(): Essentia {
  if (!cachedEssentia) {
    cachedEssentia = new Essentia(EssentiaWASM, false);
  }
  return cachedEssentia;
}

function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const len = channels[0]?.length ?? 0;
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(len);
  const left = channels[0];
  const right = channels[1];
  for (let i = 0; i < len; i++) {
    mono[i] = 0.5 * (left[i] + right[i]);
  }
  return mono;
}

function medianOf(arr: Float32Array): number | null {
  const valid: number[] = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (Number.isFinite(v) && v > 400 && v < 480) {
      valid.push(v);
    }
  }
  if (valid.length === 0) return null;
  valid.sort((a, b) => a - b);
  return valid[Math.floor(valid.length / 2)];
}

/**
 * Synchronous Essentia WASM extraction (used inside Web Worker & unit tests).
 * Cleans up all C++ WASM vectors to prevent memory leaks.
 */
export function analyzeMusicalDescriptorsSync(
  channels: readonly Float32Array[],
  sampleRate: number,
): MusicalAnalysisReport {
  const length = channels[0]?.length ?? 0;
  const durationSec = sampleRate > 0 ? length / sampleRate : 0;
  const notes: string[] = [];

  if (length === 0 || durationSec < 0.8) {
    return {
      bpm: null,
      key: null,
      scale: null,
      keyConfidence: null,
      tuningHz: null,
      tuningCents: null,
      ebur128IntegratedLufs: null,
      ebur128LraLu: null,
      notes: ['Track is under 0.8s; musical BPM/Key/LRA estimation skipped.'],
    };
  }

  const essentia = getEssentia();
  const monoFull = mixToMono(channels);

  const maxSliceSamples = Math.min(length, Math.round(sampleRate * 75));
  const sliceStart = Math.max(0, Math.floor((length - maxSliceSamples) / 2));
  const monoSlice = monoFull.subarray(sliceStart, sliceStart + maxSliceSamples);
  const sliceVec = essentia.arrayToVector(monoSlice);

  let bpm: number | null = null;
  let key: string | null = null;
  let scale: string | null = null;
  let keyConfidence: number | null = null;
  let tuningHz: number | null = null;
  let tuningCents: number | null = null;
  let ebur128IntegratedLufs: number | null = null;
  let ebur128LraLu: number | null = null;

  try {
    if (durationSec >= 2.0) {
      try {
        const res = essentia.PercivalBpmEstimator(
          sliceVec,
          1024,
          2048,
          128,
          128,
          210,
          50,
          sampleRate,
        );
        if (Number.isFinite(res.bpm) && res.bpm > 20 && res.bpm < 300) {
          bpm = Math.round(res.bpm * 10) / 10;
        }
      } catch {
        notes.push('BPM estimation unavailable for this signal.');
      }
    }

    try {
      const k = essentia.KeyExtractor(
        sliceVec,
        true,
        4096,
        4096,
        12,
        3500,
        60,
        25,
        0.2,
        'bgate',
        sampleRate,
      );
      if (k.key && k.scale) {
        key = k.key;
        scale = k.scale;
        keyConfidence = Number.isFinite(k.strength) ? Math.round(k.strength * 100) / 100 : null;
      }
    } catch {
      notes.push('Musical key estimation unavailable.');
    }

    try {
      const t = essentia.TuningFrequencyExtractor(sliceVec, 4096, 2048);
      if (t.tuningFrequency) {
        const arr = essentia.vectorToArray(t.tuningFrequency);
        const med = medianOf(arr);
        t.tuningFrequency.delete();
        if (med !== null) {
          tuningHz = Math.round(med * 10) / 10;
          tuningCents = Math.round(1200 * Math.log2(med / 440));
          if (Math.abs(tuningCents) >= 15) {
            notes.push(
              `Tuning drifts ${tuningCents > 0 ? '+' : ''}${tuningCents} cents from 440 Hz concert pitch.`,
            );
          }
        }
      }
    } catch {
      notes.push('Tuning offset estimation unavailable.');
    }
  } finally {
    sliceVec.delete();
  }

  const left = channels[0];
  const right = channels[1] ?? channels[0];
  const leftVec = essentia.arrayToVector(left);
  const rightVec = essentia.arrayToVector(right);
  try {
    const lRes = essentia.LoudnessEBUR128(leftVec, rightVec, 0.1, sampleRate, false);
    lRes.momentaryLoudness?.delete?.();
    lRes.shortTermLoudness?.delete?.();
    if (Number.isFinite(lRes.integratedLoudness) && lRes.integratedLoudness > -100) {
      ebur128IntegratedLufs = Math.round(lRes.integratedLoudness * 10) / 10;
    }
    if (Number.isFinite(lRes.loudnessRange) && lRes.loudnessRange >= 0) {
      ebur128LraLu = Math.round(lRes.loudnessRange * 10) / 10;
    }
  } catch {
    notes.push('EBU R128 LRA computation skipped for ultra-short clip.');
  } finally {
    leftVec.delete();
    rightVec.delete();
  }

  return {
    bpm,
    key,
    scale,
    keyConfidence,
    tuningHz,
    tuningCents,
    ebur128IntegratedLufs,
    ebur128LraLu,
    notes,
  };
}
