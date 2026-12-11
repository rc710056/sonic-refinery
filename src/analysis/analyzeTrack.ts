import type {
  AnalysisConfig,
  AnalysisReport,
  AmplitudeMetrics,
  LoudnessMetrics,
  SegmentAnalysis,
  SpectralMetrics,
  StereoMetrics,
  TrackCharacterProfile,
} from '../types/analysis.ts';
import { analyzeLoudness } from './loudness.ts';
import { analyzeAmplitude } from './metrics.ts';
import { analyzeSegments, computeSegmentDrift, detectSilenceRegions } from './segments.ts';
import { analyzeSpectralRange, mixDownMono } from './spectral.ts';
import { analyzeStereoRange } from './stereo.ts';

export const DEFAULT_ANALYSIS_CONFIG: AnalysisConfig = {
  segmentIntervalSec: 2,
  fftSize: 4096,
};

function classifyTrackCharacter(
  amplitude: AmplitudeMetrics,
  loudness: LoudnessMetrics,
  spectral: SpectralMetrics,
  stereo: StereoMetrics | null,
  segments: SegmentAnalysis[],
): TrackCharacterProfile {
  const active = segments.filter((s) => !s.isSilent);
  const introRmsDb = active[0]?.rmsDb ?? amplitude.rmsDb;
  const sortedRms = active.map((s) => s.rmsDb).sort((a, b) => a - b);
  const bodyRmsDb = sortedRms[Math.floor(sortedRms.length * 0.5)] ?? amplitude.rmsDb;
  const peakSectionRmsDb = sortedRms[Math.floor(sortedRms.length * 0.85)] ?? amplitude.rmsDb;

  const hasStrongMusicalBass =
    spectral.musicalSub30_65HzDb > spectral.bandsDb.mid500_2k - 2.0 ||
    spectral.bandsDb.bass60_200 > spectral.bandsDb.mid500_2k - 1.5;

  const needsClarityLift =
    spectral.tonalTiltDb <= -5.0 &&
    spectral.harshnessDb <= -4.0 &&
    spectral.bandsDb.presence6k_10k < -24;

  let label = 'Balanced Dynamic Mix';
  let summary = 'Frequency and dynamic balance sit within healthy studio boundaries.';

  if (amplitude.isDigitalSilence) {
    label = 'Digital Silence';
    summary = 'No measurable audio signal present.';
  } else if (amplitude.crestFactorDb < 6.8 || loudness.compressionLikelihood > 0.6) {
    label = 'Over-Compressed / Dense';
    summary = 'Tight dynamic margin; prioritize headroom protection and mud/sheen cleanup without extra compression.';
  } else if (needsClarityLift && hasStrongMusicalBass) {
    label = 'Bass-Rich / Warm Dark Top-End';
    summary = 'Strong musical bass and natural drops; top-end clarity and vocal air sit darker than the low end.';
  } else if (spectral.harshnessDb >= 1.5 || spectral.sibilanceIndex >= 1.8) {
    label = 'Bright / Sibilant Sheen';
    summary = 'Elevated 6–10 kHz presence/sibilance; apply dynamic de-essing and resonance control.';
  } else if (stereo && (stereo.subBassCorrelation < 0.35 || !stereo.monoCompatible)) {
    label = 'Wide / Phase-Loose Stereo';
    summary = 'Low-end or mid stereo phase needs mono-bass locking for consistent speaker translation.';
  }

  return {
    label,
    summary,
    introRmsDb,
    bodyRmsDb,
    peakSectionRmsDb,
    hasStrongMusicalBass,
    needsClarityLift,
  };
}

export function analyzeTrackPcm(
  channels: readonly Float32Array[],
  sampleRate: number,
  config: AnalysisConfig = DEFAULT_ANALYSIS_CONFIG,
  onProgress?: (percent: number) => void,
): AnalysisReport {
  const length = channels[0]?.length ?? 0;
  const durationSec = sampleRate > 0 ? length / sampleRate : 0;

  onProgress?.(5);
  const amplitude = analyzeAmplitude(channels, sampleRate);

  onProgress?.(20);
  const loudness = analyzeLoudness(channels, sampleRate, amplitude.crestFactorDb);

  onProgress?.(35);
  const mono = mixDownMono(channels);
  const spectral = analyzeSpectralRange(mono, sampleRate, 0, mono.length, config.fftSize);

  onProgress?.(55);
  const stereo =
    channels.length >= 2
      ? analyzeStereoRange(channels[0], channels[1], sampleRate, 0, length, true)
      : null;

  onProgress?.(65);
  const silenceRegions = detectSilenceRegions(mono, sampleRate);

  const segments = analyzeSegments(
    channels,
    mono,
    sampleRate,
    config.segmentIntervalSec,
    config.fftSize,
    (frac) => onProgress?.(65 + Math.round(frac * 35)),
  );
  const segmentDrift = computeSegmentDrift(segments);
  const trackCharacter = classifyTrackCharacter(amplitude, loudness, spectral, stereo, segments);

  onProgress?.(100);

  return {
    id: `analysis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sampleRate,
    durationSec,
    channelCount: channels.length,
    config,
    amplitude,
    loudness,
    spectral,
    stereo,
    silenceRegions,
    segments,
    segmentDrift,
    trackCharacter,
  };
}
