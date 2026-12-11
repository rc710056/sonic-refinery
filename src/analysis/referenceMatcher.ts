import type { AnalysisReport } from '../types/analysis.ts';
import type { DspChainConfig } from '../types/dsp.ts';

/**
 * Client-side Reference Track Matcher (Matchering-inspired spectral & RMS alignment in pure TS).
 * Compares the AI track against any human-mastered reference track across all 48 log bins,
 * 7 tonal bands, LUFS, Crest Factor, and Stereo Width — and derives a conservative +/-4.0 dB
 * parametric EQ match patch while guarding against boosting dead AI high-frequency alias bands.
 */

export interface ReferenceTrackSummary {
  fileName: string;
  durationSec: number;
  sampleRate: number;
  report: AnalysisReport;
}

export interface BandDiffItem {
  id: 'sub' | 'bass' | 'lowMid' | 'mid' | 'highMid' | 'presence' | 'air';
  label: string;
  targetHz: number;
  trackDb: number;
  referenceDb: number;
  deltaDb: number; // reference - track (positive = track has less than reference)
}

export interface ReferenceComparison {
  bandDiffs: BandDiffItem[];
  curveDeltaDb: number[]; // reference - track across 48 bins (mean-aligned)
  lufsDeltaDb: number; // reference - track
  crestDeltaDb: number;
  stereoWidthDelta: number;
  matchScorePct: number; // 0..100 spectral closeness index
  summaryNote: string;
}

export function compareTrackToReference(
  track: AnalysisReport,
  reference: AnalysisReport,
): ReferenceComparison {
  const tCurve = track.spectral.spectrumCurveDb;
  const rCurve = reference.spectral.spectrumCurveDb;
  const nBins = Math.min(tCurve.length, rCurve.length);

  // Align overall curve RMS level (relative tonal balance only, independent of loudness)
  let tMean = 0;
  let rMean = 0;
  for (let i = 0; i < nBins; i++) {
    tMean += tCurve[i];
    rMean += rCurve[i];
  }
  tMean /= Math.max(1, nBins);
  rMean /= Math.max(1, nBins);

  const curveDeltaDb: number[] = [];
  let sumAbsDiff = 0;
  for (let i = 0; i < nBins; i++) {
    const diff = (rCurve[i] - rMean) - (tCurve[i] - tMean);
    curveDeltaDb.push(diff);
    sumAbsDiff += Math.abs(diff);
  }
  const meanAbsDiff = nBins > 0 ? sumAbsDiff / nBins : 0;
  const matchScorePct = Math.round(Math.max(0, Math.min(100, 100 - meanAbsDiff * 7.5)));

  // Normalize 7-band comparison relative to mid500_2k anchor so level offsets don't skew EQ diff
  const tAnchor = track.spectral.bandsDb.mid500_2k;
  const rAnchor = reference.spectral.bandsDb.mid500_2k;

  const rawBands: BandDiffItem[] = [
    {
      id: 'sub',
      label: 'Sub (20–60 Hz)',
      targetHz: 45,
      trackDb: track.spectral.bandsDb.subBass20_60 - tAnchor,
      referenceDb: reference.spectral.bandsDb.subBass20_60 - rAnchor,
      deltaDb: 0,
    },
    {
      id: 'bass',
      label: 'Bass (60–200 Hz)',
      targetHz: 110,
      trackDb: track.spectral.bandsDb.bass60_200 - tAnchor,
      referenceDb: reference.spectral.bandsDb.bass60_200 - rAnchor,
      deltaDb: 0,
    },
    {
      id: 'lowMid',
      label: 'Low-Mid (200–500 Hz)',
      targetHz: 310,
      trackDb: track.spectral.bandsDb.lowMid200_500 - tAnchor,
      referenceDb: reference.spectral.bandsDb.lowMid200_500 - rAnchor,
      deltaDb: 0,
    },
    {
      id: 'mid',
      label: 'Mid (500–2k Hz)',
      targetHz: 1000,
      trackDb: 0,
      referenceDb: 0,
      deltaDb: 0,
    },
    {
      id: 'highMid',
      label: 'High-Mid (2k–6k Hz)',
      targetHz: 3200,
      trackDb: track.spectral.bandsDb.highMid2k_6k - tAnchor,
      referenceDb: reference.spectral.bandsDb.highMid2k_6k - rAnchor,
      deltaDb: 0,
    },
    {
      id: 'presence',
      label: 'Presence (6k–10k Hz)',
      targetHz: 7500,
      trackDb: track.spectral.bandsDb.presence6k_10k - tAnchor,
      referenceDb: reference.spectral.bandsDb.presence6k_10k - rAnchor,
      deltaDb: 0,
    },
    {
      id: 'air',
      label: 'Air (10k–20k Hz)',
      targetHz: 11500,
      trackDb: track.spectral.bandsDb.air10k_20k - tAnchor,
      referenceDb: reference.spectral.bandsDb.air10k_20k - rAnchor,
      deltaDb: 0,
    },
  ];
  const bandDiffs: BandDiffItem[] = rawBands.map((b) => ({
    ...b,
    deltaDb: b.referenceDb - b.trackDb,
  }));

  const lufsDeltaDb = reference.loudness.integratedLufs - track.loudness.integratedLufs;
  const crestDeltaDb = reference.amplitude.crestFactorDb - track.amplitude.crestFactorDb;
  const stereoWidthDelta =
    (reference.stereo?.stereoWidthRatio ?? 0) - (track.stereo?.stereoWidthRatio ?? 0);

  const largestMismatch = bandDiffs
    .slice()
    .sort((a, b) => Math.abs(b.deltaDb) - Math.abs(a.deltaDb))[0];

  const summaryNote =
    largestMismatch && Math.abs(largestMismatch.deltaDb) > 1.5
      ? `${largestMismatch.deltaDb > 0 ? 'Track is quieter' : 'Track is heavier'} than reference in ${largestMismatch.label} (${largestMismatch.deltaDb > 0 ? '+' : ''}${largestMismatch.deltaDb.toFixed(1)} dB relative delta).`
      : 'Track tonal curve closely tracks the reference balance.';

  return {
    bandDiffs,
    curveDeltaDb,
    lufsDeltaDb,
    crestDeltaDb,
    stereoWidthDelta,
    matchScorePct,
    summaryNote,
  };
}

function clampGain(v: number, min = -4.0, max = 4.0): number {
  return Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;
}

/**
 * Derive a conservative, AI-safe parametric EQ + gain trim patch toward a reference track.
 * Strength 0..100 controls interpolation from 0 to full conservative correction (clamped +/-4 dB).
 */
export function buildReferenceMatchDspPatch(
  baseChain: DspChainConfig,
  track: AnalysisReport,
  reference: AnalysisReport,
  strengthPct: number,
): DspChainConfig {
  const next = structuredClone(baseChain);
  const cmp = compareTrackToReference(track, reference);
  const scale = Math.max(0, Math.min(1, strengthPct / 100)) * 0.72; // conservative 72% match factor

  const subBass = cmp.bandDiffs.find((b) => b.id === 'bass')?.deltaDb ?? 0;
  const lowMid = cmp.bandDiffs.find((b) => b.id === 'lowMid')?.deltaDb ?? 0;
  const highMid = cmp.bandDiffs.find((b) => b.id === 'highMid')?.deltaDb ?? 0;
  const presence = cmp.bandDiffs.find((b) => b.id === 'presence')?.deltaDb ?? 0;
  const air = cmp.bandDiffs.find((b) => b.id === 'air')?.deltaDb ?? 0;

  // Guard: never push high air above +1.5 dB if AI generator has low codec bandwidth (<15.5 kHz)
  const airMaxBoost = track.spectral.effectiveBandwidthHz < 15500 ? 1.5 : 3.2;

  const targetBands: [number, number, number, number] = [
    clampGain(subBass * scale, -3.5, 4.0),
    clampGain(lowMid * scale, -4.0, 3.0),
    clampGain(highMid * scale, -3.5, 3.0),
    clampGain((presence * 0.45 + air * 0.55) * scale, -3.5, airMaxBoost),
  ];

  next.parametricEq.enabled = true;
  next.parametricEq.bands = [
    { ...next.parametricEq.bands[0], enabled: true, frequencyHz: 95, gainDb: targetBands[0], q: 0.7 },
    { ...next.parametricEq.bands[1], enabled: true, frequencyHz: 300, gainDb: targetBands[1], q: 1.15 },
    { ...next.parametricEq.bands[2], enabled: true, frequencyHz: 3000, gainDb: targetBands[2], q: 1.05 },
    { ...next.parametricEq.bands[3], enabled: true, frequencyHz: 9800, gainDb: targetBands[3], q: 0.7 },
  ];

  // Gently nudge stereo width toward reference (bounded conservatively)
  if (Math.abs(cmp.stereoWidthDelta) > 0.04) {
    next.stereoWidth.enabled = true;
    next.stereoWidth.bassMonoEnabled = true;
    const widthAdj = Math.max(0.85, Math.min(1.2, 1 + cmp.stereoWidthDelta * scale * 0.8));
    next.stereoWidth.width = Math.round(widthAdj * 100) / 100;
  }

  return next;
}
