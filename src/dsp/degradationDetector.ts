import type { AnalysisReport } from '../types/analysis.ts';

export interface DegradationWarning {
  id: string;
  severity: 'warn' | 'critical';
  message: string;
}

export function detectProcessingDegradation(
  before: AnalysisReport | null,
  after: AnalysisReport | null,
): DegradationWarning[] {
  if (!before || !after) return [];
  if (before.amplitude.isDigitalSilence) return [];

  const warnings: DegradationWarning[] = [];

  if (after.amplitude.clippedSampleCount > before.amplitude.clippedSampleCount) {
    warnings.push({
      id: 'deg-clipping',
      severity: 'critical',
      message: `Processing introduced ${after.amplitude.clippedSampleCount - before.amplitude.clippedSampleCount} new clipped sample(s). Enable Safety Limiter or reduce Input Trim.`,
    });
  }

  const crestDrop = before.amplitude.crestFactorDb - after.amplitude.crestFactorDb;
  if (crestDrop > 2.5) {
    warnings.push({
      id: 'deg-crest',
      severity: 'warn',
      message: `Dynamic crest factor dropped by ${crestDrop.toFixed(1)} dB. Reduce compression ratio/limiter drive to preserve musical dynamics.`,
    });
  }

  if (
    after.spectral.bandsDb.presence6k_10k > -55 &&
    after.spectral.harshnessDb - before.spectral.harshnessDb > 1.5
  ) {
    warnings.push({
      id: 'deg-harshness',
      severity: 'warn',
      message: `6–10 kHz harshness increased by +${(after.spectral.harshnessDb - before.spectral.harshnessDb).toFixed(1)} dB. Lower Air/Presence boost or enable De-Esser.`,
    });
  }

  if (before.stereo && after.stereo) {
    const monoLossIncrease =
      after.stereo.monoCompatibilityLossDb - before.stereo.monoCompatibilityLossDb;
    if (monoLossIncrease > 1.5 || (!after.stereo.monoCompatible && before.stereo.monoCompatible)) {
      warnings.push({
        id: 'deg-mono',
        severity: 'warn',
        message: `Mono compatibility degraded (mono sum loss ${after.stereo.monoCompatibilityLossDb.toFixed(1)} dB). Enable Bass-Mono Lock or reduce Stereo Width.`,
      });
    }

    if (after.stereo.correlationOverall < 0.15 && before.stereo.correlationOverall >= 0.25) {
      warnings.push({
        id: 'deg-phase',
        severity: 'critical',
        message: `Stereo phase correlation fell to ${after.stereo.correlationOverall.toFixed(2)}. Narrow stereo width immediately.`,
      });
    }
  }

  return warnings;
}
