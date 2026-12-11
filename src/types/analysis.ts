export type SegmentIntervalSec = 1 | 2 | 5;

export interface AnalysisConfig {
  segmentIntervalSec: SegmentIntervalSec;
  fftSize: 2048 | 4096;
}

export interface ClippedRegion {
  startSec: number;
  endSec: number;
  peakLinear: number;
  channel: number;
}

export interface SilenceRegion {
  startSec: number;
  endSec: number;
  rmsDb: number;
}

export interface AmplitudeMetrics {
  samplePeakLinear: number;
  samplePeakDb: number;
  truePeakApproxDb: number;
  rmsDb: number;
  crestFactorDb: number;
  dcOffset: number;
  clippedSampleCount: number;
  clippedRegions: ClippedRegion[];
  isDigitalSilence: boolean;
}

export interface LoudnessMetrics {
  integratedLufs: number;
  shortTermLufsMin: number;
  shortTermLufsMax: number;
  loudnessVariationDb: number;
  compressionLikelihood: number; // 0..1
}

export interface BandEnergyDb {
  subBass20_60: number;
  bass60_200: number;
  lowMid200_500: number;
  mid500_2k: number;
  highMid2k_6k: number;
  presence6k_10k: number;
  air10k_20k: number;
}

export interface SpectralMetrics {
  bandsDb: BandEnergyDb;
  /** 15–30 Hz pure sub-sonic rumble separated from 30–65 Hz musical sub-bass */
  rumble15_30HzDb: number;
  musicalSub30_65HzDb: number;
  /** 48 log-spaced frequency bins (20 Hz .. 20 kHz) for side-by-side spectrum diff */
  spectrumCurveDb: number[];
  spectralCentroidHz: number;
  spectralFluxMean: number;
  lowBuildupDb: number;
  midBuildupDb: number;
  harshnessDb: number;
  sibilanceIndex: number;
  tonalTiltDb: number;
  highBandPeakiness: number;
  resonancePeaksHz: number[];
  resonanceSeverityDb: number;
  effectiveBandwidthHz: number;
}

export interface StereoMetrics {
  correlationOverall: number; // -1..+1
  subBassCorrelation: number; // < 120 Hz
  subBassRmsDb: number; // < 120 Hz average L/R RMS
  stereoWidthRatio: number; // 0..1 (0 = pure mono, 1 = pure anti-phase Side)
  channelImbalanceDb: number; // L - R in dB
  monoCompatibilityLossDb: number; // energy loss in dB when summed (L+R)*0.5
  monoCompatible: boolean;
}

export interface SegmentAnalysis {
  index: number;
  startSec: number;
  endSec: number;
  rmsDb: number;
  peakDb: number;
  crestFactorDb: number;
  spectralCentroidHz: number;
  spectralFlux: number;
  lowMidBuildupDb: number;
  harshnessDb: number;
  stereoCorrelation: number | null;
  channelImbalanceDb: number | null;
  isSilent: boolean;
}

export interface SegmentDriftMetrics {
  maxRmsJumpDb: number;
  maxBalanceDriftDb: number;
  steadyBodyDriftDb: number;
  driftDetected: boolean;
}

export interface TrackCharacterProfile {
  label: string;
  summary: string;
  introRmsDb: number;
  bodyRmsDb: number;
  peakSectionRmsDb: number;
  hasStrongMusicalBass: boolean;
  needsClarityLift: boolean;
}

export interface AnalysisReport {
  id: string;
  sampleRate: number;
  durationSec: number;
  channelCount: number;
  config: AnalysisConfig;
  amplitude: AmplitudeMetrics;
  loudness: LoudnessMetrics;
  spectral: SpectralMetrics;
  stereo: StereoMetrics | null;
  silenceRegions: SilenceRegion[];
  segments: SegmentAnalysis[];
  segmentDrift: SegmentDriftMetrics;
  trackCharacter: TrackCharacterProfile;
}
