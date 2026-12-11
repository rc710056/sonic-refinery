import type {
  SegmentAnalysis,
  SegmentDriftMetrics,
  SegmentIntervalSec,
  SilenceRegion,
} from '../types/analysis.ts';
import { linearToDb, powerToDb } from './fft.ts';
import { analyzeSpectralRange } from './spectral.ts';
import { analyzeStereoRange } from './stereo.ts';

const SILENCE_RMS_THRESHOLD_DB = -55;
const MIN_SILENCE_DURATION_SEC = 0.5;

export function detectSilenceRegions(
  mono: Float32Array,
  sampleRate: number,
): SilenceRegion[] {
  if (mono.length === 0) return [];
  const winSamples = Math.max(1, Math.round(sampleRate * 0.1)); // 100ms hop
  const numWins = Math.ceil(mono.length / winSamples);
  const regions: SilenceRegion[] = [];

  let runStartWin = -1;
  let runPowerSum = 0;
  let runWins = 0;

  for (let w = 0; w < numWins; w++) {
    const start = w * winSamples;
    const end = Math.min(mono.length, start + winSamples);
    let sq = 0;
    for (let i = start; i < end; i++) {
      sq += mono[i] * mono[i];
    }
    const meanSq = sq / Math.max(1, end - start);
    const db = powerToDb(meanSq);

    if (db < SILENCE_RMS_THRESHOLD_DB) {
      if (runStartWin === -1) {
        runStartWin = w;
        runPowerSum = meanSq;
        runWins = 1;
      } else {
        runPowerSum += meanSq;
        runWins++;
      }
    } else if (runStartWin !== -1) {
      const startSec = (runStartWin * winSamples) / sampleRate;
      const endSec = (w * winSamples) / sampleRate;
      if (endSec - startSec >= MIN_SILENCE_DURATION_SEC) {
        regions.push({
          startSec,
          endSec,
          rmsDb: powerToDb(runPowerSum / runWins),
        });
      }
      runStartWin = -1;
    }
  }

  if (runStartWin !== -1) {
    const startSec = (runStartWin * winSamples) / sampleRate;
    const endSec = mono.length / sampleRate;
    if (endSec - startSec >= MIN_SILENCE_DURATION_SEC) {
      regions.push({
        startSec,
        endSec,
        rmsDb: powerToDb(runPowerSum / Math.max(1, runWins)),
      });
    }
  }

  return regions;
}

export function analyzeSegments(
  channels: readonly Float32Array[],
  mono: Float32Array,
  sampleRate: number,
  intervalSec: SegmentIntervalSec,
  fftSize: 2048 | 4096,
  onProgress?: (fraction: number) => void,
): SegmentAnalysis[] {
  const length = mono.length;
  if (length === 0) return [];

  const segSamples = Math.max(fftSize, Math.round(intervalSec * sampleRate));
  const count = Math.max(1, Math.ceil(length / segSamples));
  const isStereo = channels.length >= 2;
  const segments: SegmentAnalysis[] = [];

  for (let idx = 0; idx < count; idx++) {
    const start = idx * segSamples;
    const end = Math.min(length, start + segSamples);
    const span = Math.max(1, end - start);

    let peak = 0;
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const s = mono[i];
      const absS = Math.abs(s);
      if (absS > peak) peak = absS;
      sumSq += s * s;
    }

    const rmsDb = powerToDb(sumSq / span);
    const peakDb = linearToDb(peak);
    const isSilent = rmsDb < SILENCE_RMS_THRESHOLD_DB;
    const crestFactorDb = isSilent ? 0 : Math.max(0, peakDb - rmsDb);

    const spec = isSilent
      ? {
          spectralCentroidHz: 0,
          spectralFluxMean: 0,
          midBuildupDb: 0,
          harshnessDb: 0,
        }
      : analyzeSpectralRange(mono, sampleRate, start, end, fftSize);

    let stereoCorrelation: number | null = null;
    let channelImbalanceDb: number | null = null;
    if (isStereo && !isSilent) {
      const st = analyzeStereoRange(channels[0], channels[1], sampleRate, start, end, false);
      stereoCorrelation = st.correlationOverall;
      channelImbalanceDb = st.channelImbalanceDb;
    }

    segments.push({
      index: idx,
      startSec: start / sampleRate,
      endSec: end / sampleRate,
      rmsDb,
      peakDb,
      crestFactorDb,
      spectralCentroidHz: spec.spectralCentroidHz,
      spectralFlux: spec.spectralFluxMean,
      lowMidBuildupDb: spec.midBuildupDb,
      harshnessDb: spec.harshnessDb,
      stereoCorrelation,
      channelImbalanceDb,
      isSilent,
    });

    onProgress?.((idx + 1) / count);
  }

  return segments;
}

export function computeSegmentDrift(segments: readonly SegmentAnalysis[]): SegmentDriftMetrics {
  const active = segments.filter((s) => !s.isSilent);
  if (active.length < 2) {
    return { maxRmsJumpDb: 0, maxBalanceDriftDb: 0, steadyBodyDriftDb: 0, driftDetected: false };
  }

  let maxRmsJumpDb = 0;
  let maxBalanceDriftDb = 0;
  let steadyBodyDriftDb = 0;

  // For full-length songs (>= 6 segments), ignore first/last segment fade transitions when flagging drift
  const skipEnds = active.length >= 6 ? 1 : 0;

  for (let i = 1; i < active.length; i++) {
    const prev = active[i - 1];
    const curr = active[i];
    const rmsJump = Math.abs(curr.rmsDb - prev.rmsDb);
    if (rmsJump > maxRmsJumpDb) maxRmsJumpDb = rmsJump;

    if (i > skipEnds && i < active.length - skipEnds) {
      if (rmsJump > steadyBodyDriftDb) steadyBodyDriftDb = rmsJump;
    }

    if (curr.channelImbalanceDb !== null && prev.channelImbalanceDb !== null) {
      const balDrift = Math.abs(curr.channelImbalanceDb - prev.channelImbalanceDb);
      if (balDrift > maxBalanceDriftDb) maxBalanceDriftDb = balDrift;
    }
  }

  return {
    maxRmsJumpDb,
    maxBalanceDriftDb,
    steadyBodyDriftDb,
    driftDetected: maxBalanceDriftDb >= 3.5 || steadyBodyDriftDb >= 8.0,
  };
}
