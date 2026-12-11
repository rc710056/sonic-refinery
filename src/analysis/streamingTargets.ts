import type { AnalysisReport } from '../types/analysis.ts';

export type StreamingPlatformId = 'spotify' | 'apple' | 'youtube' | 'soundcloud' | 'club' | 'cd';

export interface StreamingPlatformSpec {
  id: StreamingPlatformId;
  name: string;
  targetLufs: number;
  maxTruePeakDb: number;
  recommendedLraRange: [number, number];
  notes: string;
}

export interface StreamingPlatformAudit {
  spec: StreamingPlatformSpec;
  measuredLufs: number;
  measuredPeakDb: number;
  lraLu: number | null;
  gainChangeDb: number; // negative = platform turns track down; positive = turns track up
  predictedPeakAfterNormDb: number;
  peakRisk: 'safe' | 'caution' | 'clip_risk';
  verdict: string;
}

export const STREAMING_PLATFORM_SPECS: StreamingPlatformSpec[] = [
  {
    id: 'spotify',
    name: 'Spotify / Tidal',
    targetLufs: -14.0,
    maxTruePeakDb: -1.0,
    recommendedLraRange: [4.0, 9.0],
    notes: 'Normalizes loudly mastered tracks down to -14 LUFS; leaves -1.0 dBTP ceiling for Ogg/AAC encoding.',
  },
  {
    id: 'apple',
    name: 'Apple Music (Sound Check)',
    targetLufs: -16.0,
    maxTruePeakDb: -1.0,
    recommendedLraRange: [4.5, 10.0],
    notes: 'Preserves dynamic contrast around -16 LUFS; over-compressed AI tracks get penalized more.',
  },
  {
    id: 'youtube',
    name: 'YouTube / Music',
    targetLufs: -14.0,
    maxTruePeakDb: -1.0,
    recommendedLraRange: [4.0, 9.5],
    notes: 'Never boosts tracks louder, only turns down tracks above -14 LUFS.',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud / Social',
    targetLufs: -9.5,
    maxTruePeakDb: -1.0,
    recommendedLraRange: [3.0, 7.5],
    notes: 'Minimal automatic loudness leveling; aggressive 128k Opus/AAC streaming benefits from -1.0 dBTP headroom.',
  },
  {
    id: 'club',
    name: 'Club / DJ Ready',
    targetLufs: -8.5,
    maxTruePeakDb: -0.5,
    recommendedLraRange: [2.5, 6.5],
    notes: 'High-energy dancefloor target; keeps bass mono-locked and crests controlled.',
  },
  {
    id: 'cd',
    name: 'Lossless / Bandcamp / Archive',
    targetLufs: -11.5,
    maxTruePeakDb: -0.3,
    recommendedLraRange: [4.5, 12.0],
    notes: 'Full uncompressed master delivery without forced streaming normalization.',
  },
];

export function evaluateStreamingTargets(
  report: AnalysisReport,
  ebur128LraLu: number | null = null,
): StreamingPlatformAudit[] {
  const measuredLufs = report.loudness.integratedLufs;
  const measuredPeakDb = Math.max(
    report.amplitude.samplePeakDb,
    report.amplitude.truePeakApproxDb,
  );

  return STREAMING_PLATFORM_SPECS.map((spec) => {
    const rawDelta = spec.targetLufs - measuredLufs;
    // YouTube never boosts; Spotify boosts quietly if within headroom, others clamp safely
    const effectiveGainChange =
      spec.id === 'youtube' ? Math.min(0, rawDelta) : Math.max(-18, Math.min(10, rawDelta));
    const predictedPeakAfterNormDb = measuredPeakDb + effectiveGainChange;

    let peakRisk: StreamingPlatformAudit['peakRisk'] = 'safe';
    if (predictedPeakAfterNormDb > -0.1) {
      peakRisk = 'clip_risk';
    } else if (predictedPeakAfterNormDb > spec.maxTruePeakDb + 0.15) {
      peakRisk = 'caution';
    }

    let verdict: string;
    if (peakRisk === 'clip_risk') {
      verdict = `Clipping risk (+${predictedPeakAfterNormDb.toFixed(1)} dBTP after normalization). Lower ceiling to ${spec.maxTruePeakDb.toFixed(1)} dBFS.`;
    } else if (effectiveGainChange < -2.5) {
      verdict = `Platform will turn this track down by ${Math.abs(effectiveGainChange).toFixed(1)} dB. Consider relaxing limiter/trim slightly for punch.`;
    } else if (effectiveGainChange > 2.0 && peakRisk === 'caution') {
      verdict = `Track is ${Math.abs(effectiveGainChange).toFixed(1)} dB quieter than target; platform boost may push peaks near 0 dBFS.`;
    } else if (
      ebur128LraLu !== null &&
      ebur128LraLu < spec.recommendedLraRange[0]
    ) {
      verdict = `Aligned on level, though LRA (${ebur128LraLu.toFixed(1)} LU) is compressed vs. ${spec.recommendedLraRange[0].toFixed(1)}–${spec.recommendedLraRange[1].toFixed(1)} LU ideal.`;
    } else {
      verdict = `Clean streaming alignment (${effectiveGainChange >= 0 ? '+' : ''}${effectiveGainChange.toFixed(1)} dB shift, ${predictedPeakAfterNormDb.toFixed(1)} dBTP peak).`;
    }

    return {
      spec,
      measuredLufs,
      measuredPeakDb,
      lraLu: ebur128LraLu,
      gainChangeDb: effectiveGainChange,
      predictedPeakAfterNormDb,
      peakRisk,
      verdict,
    };
  });
}

/**
 * Compute conservative inputTrim delta (clamped) to align refined LUFS with a chosen target platform.
 */
export function computePlatformGainTrimDeltaDb(
  currentLufs: number,
  targetPlatformId: StreamingPlatformId,
): number {
  const spec = STREAMING_PLATFORM_SPECS.find((s) => s.id === targetPlatformId);
  if (!spec || currentLufs <= -70) return 0;
  return Math.max(-8, Math.min(6, Math.round((spec.targetLufs - currentLufs) * 10) / 10));
}
