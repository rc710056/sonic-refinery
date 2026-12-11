import type { AnalysisReport, SegmentAnalysis } from '../types/analysis.ts';
import type { DiagnosticIssue } from '../types/diagnostics.ts';

function findWorstWindow(
  segments: SegmentAnalysis[],
  predicate: (seg: SegmentAnalysis) => boolean,
  fallbackDuration: number,
): { startTime: number; endTime: number; count: number } {
  const matching = segments.filter((s) => !s.isSilent && predicate(s));
  if (matching.length === 0) {
    return { startTime: 0, endTime: fallbackDuration, count: 0 };
  }
  return {
    startTime: matching[0].startSec,
    endTime: matching[matching.length - 1].endSec,
    count: matching.length,
  };
}

export function runDiagnostics(report: AnalysisReport): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const { amplitude, loudness, spectral, stereo, segments, segmentDrift, durationSec } = report;

  if (amplitude.isDigitalSilence) {
    return [];
  }

  const activeSegments = segments.filter((s) => !s.isSilent);

  // 1. Clipping & Inter-Sample Headroom Risk (requires consecutive clip runs AND hot peak)
  if (amplitude.clippedRegions.length > 0 && amplitude.truePeakApproxDb >= -0.3) {
    const firstClip = amplitude.clippedRegions[0];
    const lastClip = amplitude.clippedRegions[amplitude.clippedRegions.length - 1];
    const severity = amplitude.clippedSampleCount > 50 || amplitude.truePeakApproxDb > 0.2 ? 'high' : 'medium';
    const confidence = Math.min(
      0.98,
      0.65 + Math.min(0.25, amplitude.clippedRegions.length * 0.03) + (amplitude.truePeakApproxDb > 0 ? 0.08 : 0),
    );
    issues.push({
      id: 'issue-clipping-headroom',
      category: 'clipping_headroom',
      title: 'Digital Clipping & Hot Inter-Sample Peaks',
      severity,
      confidence,
      startTime: firstClip.startSec,
      endTime: Math.max(firstClip.endSec, lastClip.endSec),
      explanation:
        'Detected consecutive full-scale samples paired with inter-sample peaks near or above 0 dBFS. Reducing input gain before limiting prevents downstream distortion.',
      evidence: [
        `${amplitude.clippedSampleCount} samples >= -0.01 dBFS across ${amplitude.clippedRegions.length} clipped run(s)`,
        `Estimated True Peak: ${amplitude.truePeakApproxDb.toFixed(2)} dBTP (Sample Peak ${amplitude.samplePeakDb.toFixed(2)} dBFS)`,
      ],
      recommendedModule: 'inputTrim',
      recommendedParams: { gainDb: -1.5, removeDc: true, limiterCeilingDb: -1.0 },
      status: 'pending',
    });
  }

  // 2. Over-Compression / Brickwall Limiting (requires low crest AND flat loudness or hot LUFS)
  const hasFlatDynamics =
    activeSegments.length >= 2 ? loudness.loudnessVariationDb < 2.2 : loudness.integratedLufs > -10.5;
  if (amplitude.crestFactorDb < 6.8 && hasFlatDynamics) {
    const severity = amplitude.crestFactorDb < 4.5 ? 'high' : 'medium';
    const confidence = Math.min(0.95, 0.55 + (6.8 - amplitude.crestFactorDb) * 0.12);
    issues.push({
      id: 'issue-over-compression',
      category: 'over_compression',
      title: 'Low Dynamic Margin / Heavy Limiting',
      severity,
      confidence,
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Peak-to-RMS crest factor is compressed and short-term loudness varies minimally. Avoid adding compression; create headroom with input trim and gentle spectral clarity.',
      evidence: [
        `Crest Factor: ${amplitude.crestFactorDb.toFixed(2)} dB (compressed < 6.8 dB)`,
        `Short-term loudness variation: ${loudness.loudnessVariationDb.toFixed(2)} dB · Integrated: ${loudness.integratedLufs.toFixed(1)} LUFS`,
      ],
      recommendedModule: 'inputTrim',
      recommendedParams: { gainDb: -1.2, bypassCompressor: true },
      status: 'pending',
    });
  }

  // 3. Sub-Sonic Rumble / DC Offset (only flags true 15-30 Hz waste exceeding musical 30-65 Hz sub-bass, OR significant DC offset)
  const trueRumbleExcess =
    (spectral.rumble15_30HzDb > -42 &&
      spectral.rumble15_30HzDb >= spectral.musicalSub30_65HzDb - 4.0 &&
      spectral.rumble15_30HzDb > spectral.bandsDb.mid500_2k - 6.0) ||
    (Math.abs(amplitude.dcOffset) > 0.015 && spectral.bandsDb.subBass20_60 > -45);
  const subCorroborated =
    Math.abs(amplitude.dcOffset) > 0.005 ||
    (spectral.rumble15_30HzDb > spectral.bandsDb.bass60_200 - 2.0 && spectral.spectralCentroidHz < 1100);
  if (trueRumbleExcess && subCorroborated) {
    issues.push({
      id: 'issue-sub-sonic-rumble',
      category: 'sub_sonic_rumble',
      title: 'Sub-Sonic Rumble / DC Offset (<30 Hz)',
      severity: Math.abs(amplitude.dcOffset) > 0.02 || spectral.rumble15_30HzDb > -24 ? 'medium' : 'low',
      confidence: Math.min(0.92, 0.62 + Math.max(0, spectral.rumble15_30HzDb + 40) * 0.01),
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Detected ultra-low rumble below 30 Hz paired with DC offset or weak low-end focus. A gentle 25 Hz high-pass filter cleans inaudible rumble while preserving 35–65 Hz musical bass.',
      evidence: [
        `Rumble (15–30 Hz): ${spectral.rumble15_30HzDb.toFixed(1)} dBFS vs Musical Sub (30–65 Hz): ${spectral.musicalSub30_65HzDb.toFixed(1)} dBFS`,
        `DC offset: ${(amplitude.dcOffset * 100).toFixed(2)}% · Spectral Centroid: ${Math.round(spectral.spectralCentroidHz)} Hz`,
      ],
      recommendedModule: 'highPass',
      recommendedParams: { frequencyHz: 25 },
      status: 'pending',
    });
  }

  // 4. Low-Mid Mud / Buildup (requires 200-500 Hz buildup AND depressed centroid or multi-segment confirmation)
  const mudWindow = findWorstWindow(activeSegments, (s) => s.lowMidBuildupDb >= 3.2, durationSec);
  if (
    spectral.midBuildupDb >= 3.2 &&
    (spectral.spectralCentroidHz < 1450 || mudWindow.count >= 1)
  ) {
    const cutDb = -Math.min(3.5, Math.max(1.8, (spectral.midBuildupDb - 2.0) * 0.65));
    issues.push({
      id: 'issue-low-mid-buildup',
      category: 'low_mid_buildup',
      title: 'Low-Mid Buildup (200–500 Hz Mud)',
      severity: spectral.midBuildupDb >= 6.0 ? 'high' : 'medium',
      confidence: Math.min(0.94, 0.62 + (spectral.midBuildupDb - 3.2) * 0.06),
      startTime: mudWindow.startTime,
      endTime: mudWindow.endTime,
      explanation:
        'Energy in the 200–500 Hz region outweighs adjacent bass and midrange bands, reducing vocal and transient definition. A conservative bell attenuation restores separation.',
      evidence: [
        `Low-Mid buildup index: +${spectral.midBuildupDb.toFixed(1)} dB vs neighbor bands`,
        `Spectral Centroid: ${Math.round(spectral.spectralCentroidHz)} Hz (${mudWindow.count} active segment(s) affected)`,
      ],
      recommendedModule: 'parametricEq',
      recommendedParams: {
        bandIndex: 1,
        frequencyHz: 300,
        gainDb: Number(cutDb.toFixed(1)),
        q: 1.2,
      },
      status: 'pending',
    });
  }

  // 5. High-Frequency Harshness / Sibilance (requires 6-10k tilt AND peakiness or bright centroid)
  const harshWindow = findWorstWindow(activeSegments, (s) => s.harshnessDb >= 1.5, durationSec);
  if (
    (spectral.harshnessDb >= 1.5 || harshWindow.count >= 2) &&
    (spectral.highBandPeakiness >= 2.3 || spectral.spectralCentroidHz >= 2100)
  ) {
    const isNarrowSibilance = spectral.highBandPeakiness >= 2.6;
    issues.push({
      id: 'issue-high-harshness',
      category: 'high_freq_harshness',
      title: isNarrowSibilance
        ? 'High-Frequency Sibilance / Neural Sheen (6–10 kHz)'
        : 'Excessive High-Mid Brightness',
      severity: spectral.harshnessDb >= 4.0 ? 'high' : 'medium',
      confidence: Math.min(0.93, 0.58 + Math.max(0, spectral.harshnessDb) * 0.06 + (spectral.highBandPeakiness >= 2.6 ? 0.1 : 0)),
      startTime: harshWindow.startTime,
      endTime: harshWindow.endTime,
      explanation:
        'Presence/sibilance frequencies (6–10 kHz) exceed the 1–4 kHz reference with sharp spectral peaks. Split-band de-essing tames harshness dynamically without dulling transients.',
      evidence: [
        `6–10 kHz vs 1–4 kHz ratio: ${spectral.harshnessDb >= 0 ? '+' : ''}${spectral.harshnessDb.toFixed(1)} dB`,
        `5–10 kHz spectral peakiness: ${spectral.highBandPeakiness.toFixed(2)}x · Centroid: ${Math.round(spectral.spectralCentroidHz)} Hz`,
      ],
      recommendedModule: 'deEsser',
      recommendedParams: {
        frequencyHz: 6800,
        thresholdDb: -18,
        maxReductionDb: 3.5,
      },
      status: 'pending',
    });
  }

  // 6. Sub-Bass Stereo Phase Instability (requires stereo + sub correlation < 0.4 AND meaningful sub-bass L/R energy)
  if (
    stereo &&
    stereo.subBassCorrelation < 0.4 &&
    (stereo.subBassRmsDb > -42 || spectral.bandsDb.bass60_200 > -42)
  ) {
    issues.push({
      id: 'issue-sub-bass-phase',
      category: 'sub_bass_phase',
      title: 'Sub-Bass Stereo Phase Decorrelation',
      severity: stereo.subBassCorrelation < 0.0 ? 'high' : 'medium',
      confidence: Math.min(0.96, 0.65 + (0.4 - stereo.subBassCorrelation) * 0.25),
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Frequencies below 120 Hz show weak or negative left/right phase correlation, causing low-end cancellation on mono playback systems. Summing sub-bass to mono stabilizes punch.',
      evidence: [
        `Sub-bass (<120 Hz) correlation: ${stereo.subBassCorrelation.toFixed(2)}`,
        `60–200 Hz band energy: ${spectral.bandsDb.bass60_200.toFixed(1)} dBFS · Overall width: ${(stereo.stereoWidthRatio * 100).toFixed(0)}%`,
      ],
      recommendedModule: 'stereoWidth',
      recommendedParams: { width: 0.95, bassMonoEnabled: true, bassMonoHz: 120 },
      status: 'pending',
    });
  }

  // 7. Channel Imbalance (requires global > 1.2 dB AND consistent direction across >= 60% of segments)
  if (stereo && Math.abs(stereo.channelImbalanceDb) > 1.2) {
    const sign = Math.sign(stereo.channelImbalanceDb);
    const consistentCount = activeSegments.filter(
      (s) => s.channelImbalanceDb !== null && Math.sign(s.channelImbalanceDb) === sign && Math.abs(s.channelImbalanceDb) > 0.9,
    ).length;
    const ratio = activeSegments.length > 0 ? consistentCount / activeSegments.length : 1;

    if (ratio >= 0.6) {
      const correctionDb = Number(
        Math.max(-3, Math.min(3, stereo.channelImbalanceDb * 0.75)).toFixed(2),
      );
      issues.push({
        id: 'issue-channel-imbalance',
        category: 'channel_imbalance',
        title: `Stereo Channel Imbalance (${stereo.channelImbalanceDb > 0 ? 'Left-Heavy' : 'Right-Heavy'})`,
        severity: Math.abs(stereo.channelImbalanceDb) > 2.5 ? 'high' : 'medium',
        confidence: Math.min(0.95, 0.6 + ratio * 0.3),
        startTime: 0,
        endTime: durationSec,
        explanation:
          'One stereo channel consistently carries more RMS energy than the other across the track. Applying a conservative balance trim recenters the stereo image.',
        evidence: [
          `L/R RMS delta: ${stereo.channelImbalanceDb >= 0 ? '+' : ''}${stereo.channelImbalanceDb.toFixed(2)} dB`,
          `Consistent across ${Math.round(ratio * 100)}% of active segments`,
        ],
        recommendedModule: 'stereoBalance',
        recommendedParams: { balanceDb: correctionDb },
        status: 'pending',
      });
    }
  }

  // 8. Excessive Uncorrelated Side / Ambient Wash (requires high width AND low overall correlation)
  if (stereo && stereo.stereoWidthRatio > 0.48 && stereo.correlationOverall < 0.35) {
    issues.push({
      id: 'issue-excessive-side',
      category: 'excessive_ambient_side',
      title: 'Diffuse Side Energy / Ambient Wash',
      severity: stereo.correlationOverall < 0.1 ? 'high' : 'low',
      confidence: Math.min(0.88, 0.55 + (stereo.stereoWidthRatio - 0.48) * 0.8),
      startTime: 0,
      endTime: durationSec,
      explanation:
        'High Side-to-Mid ratio combined with low overall stereo correlation indicates diffuse ambient wash or excessive stereo widening. Conservative Side attenuation tightens focus (stereo-only; ineffective on mono reverb).',
      evidence: [
        `Stereo width ratio (Side/(Mid+Side)): ${(stereo.stereoWidthRatio * 100).toFixed(1)}%`,
        `Overall L/R correlation: ${stereo.correlationOverall.toFixed(2)}`,
      ],
      recommendedModule: 'reverbReducer',
      recommendedParams: { amount: 0.25, cutoffHz: 350 },
      status: 'pending',
    });
  }

  // 9. Weak Low Frequencies (requires bass deficit vs mid AND bright tonal tilt)
  if (
    spectral.bandsDb.bass60_200 > -70 &&
    spectral.bandsDb.bass60_200 < spectral.bandsDb.mid500_2k - 9.0 &&
    spectral.tonalTiltDb > 4.0
  ) {
    issues.push({
      id: 'issue-weak-low-end',
      category: 'weak_low_end',
      title: 'Weak Low-Frequency Foundation',
      severity: spectral.bandsDb.bass60_200 < spectral.bandsDb.mid500_2k - 14 ? 'medium' : 'low',
      confidence: 0.72,
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Bass energy (60–200 Hz) sits significantly below midrange energy alongside a positive tonal tilt, making the track feel thin.',
      evidence: [
        `Bass (60–200 Hz): ${spectral.bandsDb.bass60_200.toFixed(1)} dBFS vs Mid: ${spectral.bandsDb.mid500_2k.toFixed(1)} dBFS`,
        `Tonal tilt (High vs Low): +${spectral.tonalTiltDb.toFixed(1)} dB`,
      ],
      recommendedModule: 'parametricEq',
      recommendedParams: { bandIndex: 0, frequencyHz: 95, gainDb: 1.8, q: 0.7 },
      status: 'pending',
    });
  }

  // 10. Mono Compatibility Risk (requires measurable mono downmix cancellation AND high width)
  if (stereo && stereo.monoCompatibilityLossDb >= 2.8 && stereo.stereoWidthRatio > 0.38) {
    issues.push({
      id: 'issue-mono-compatibility',
      category: 'mono_compatibility_risk',
      title: 'Mono Compatibility Cancellation Risk',
      severity: stereo.monoCompatibilityLossDb >= 5.0 ? 'high' : 'medium',
      confidence: Math.min(0.95, 0.65 + (stereo.monoCompatibilityLossDb - 2.8) * 0.08),
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Summing Left and Right to mono drops average energy significantly due to out-of-phase stereo content. Narrowing stereo width and locking sub-bass to mono preserves playback translation.',
      evidence: [
        `Mono sum energy loss: -${stereo.monoCompatibilityLossDb.toFixed(2)} dB`,
        `Overall correlation: ${stereo.correlationOverall.toFixed(2)} · Width: ${(stereo.stereoWidthRatio * 100).toFixed(0)}%`,
      ],
      recommendedModule: 'stereoWidth',
      recommendedParams: { width: 0.85, bassMonoEnabled: true, bassMonoHz: 120 },
      status: 'pending',
    });
  }

  // 11. Metallic Vocoder Comb-Resonances (requires narrow peaks >= 6.5 dB AND actual presence/high-mid energy — avoids notching sparse dark flute/vocal harmonics)
  const hasPresenceContext =
    spectral.harshnessDb > -4.5 ||
    spectral.bandsDb.highMid2k_6k > spectral.bandsDb.mid500_2k - 5.5 ||
    spectral.resonanceSeverityDb >= 11.0;
  if (
    spectral.resonancePeaksHz.length >= 1 &&
    spectral.resonanceSeverityDb >= 6.5 &&
    hasPresenceContext &&
    (spectral.highBandPeakiness >= 2.1 || spectral.harshnessDb >= 0.5)
  ) {
    issues.push({
      id: 'issue-metallic-resonance',
      category: 'metallic_comb_resonance',
      title: 'Metallic Comb-Resonances (Neural Sheen Peaks)',
      severity: spectral.resonanceSeverityDb >= 10 ? 'high' : 'medium',
      confidence: Math.min(0.95, 0.62 + (spectral.resonanceSeverityDb - 6.5) * 0.04),
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Detected narrow stationary spectral spikes in the 2.2–10.5 kHz presence band typical of neural vocoder ringing. Spectral De-Resonance smoothly tames those peaks without dulling surrounding instruments.',
      evidence: [
        `Resonance peaks: ${spectral.resonancePeaksHz.slice(0, 4).map((f) => `${f} Hz`).join(', ')} (+${spectral.resonanceSeverityDb.toFixed(1)} dB above neighbors)`,
        `High-band peakiness: ${spectral.highBandPeakiness.toFixed(2)}x · Codec bandwidth knee: ${spectral.effectiveBandwidthHz} Hz`,
      ],
      recommendedModule: 'spectralDeResonator',
      recommendedParams: { sensitivityDb: 5.5, maxReductionDb: 5.5, amount: 0.75 },
      status: 'pending',
    });
  }

  // 12. Section-to-Section Level or Balance Drift (requires >= 3 active segments AND significant jump)
  if (activeSegments.length >= 3 && segmentDrift.driftDetected) {
    issues.push({
      id: 'issue-section-drift',
      category: 'section_level_drift',
      title: 'Segment Volume / Stereo Balance Drift',
      severity: segmentDrift.maxRmsJumpDb >= 5.5 || segmentDrift.maxBalanceDriftDb >= 3.0 ? 'high' : 'medium',
      confidence: 0.82,
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Detected abrupt segment-to-segment loudness or Left/Right balance shifts across generation windows. Smooth Section Leveling stabilizes consistency without squashing transients.',
      evidence: [
        `Max adjacent segment RMS jump: ${segmentDrift.maxRmsJumpDb.toFixed(2)} dB`,
        `Max adjacent L/R balance drift: ${segmentDrift.maxBalanceDriftDb.toFixed(2)} dB`,
      ],
      recommendedModule: 'sectionLeveler',
      recommendedParams: { maxGainDb: 2.5, smoothBalance: true },
      status: 'pending',
    });
  }

  // 13. Dark / Recessed Upper Clarity & Air (requires negative tilt AND low harshness/sibilance)
  if (
    report.trackCharacter.needsClarityLift &&
    spectral.tonalTiltDb <= -5.0 &&
    spectral.harshnessDb <= -4.0
  ) {
    issues.push({
      id: 'issue-dark-recessed-top',
      category: 'dark_recessed_top_end',
      title: 'Dark / Recessed Vocal Presence & Air',
      severity: spectral.tonalTiltDb <= -8.0 ? 'medium' : 'low',
      confidence: 0.84,
      startTime: 0,
      endTime: durationSec,
      explanation:
        'Upper presence (2–6 kHz) and air (6–20 kHz) sit significantly below the bass and midrange with zero harsh sibilance. A gentle presence & air lift opens vocal and melodic definition while keeping your low-end intact.',
      evidence: [
        `Tonal tilt: ${spectral.tonalTiltDb.toFixed(1)} dB · Centroid: ${Math.round(spectral.spectralCentroidHz)} Hz`,
        `6–10 kHz: ${spectral.bandsDb.presence6k_10k.toFixed(1)} dBFS (Sibilance: ${spectral.sibilanceIndex.toFixed(2)})`,
      ],
      recommendedModule: 'parametricEq',
      recommendedParams: { bandIndex: 2, frequencyHz: 2800, gainDb: 1.5, q: 0.85 },
      status: 'pending',
    });
  }

  return issues;
}
