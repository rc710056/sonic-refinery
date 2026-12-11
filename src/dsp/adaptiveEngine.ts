import type { AnalysisReport } from '../types/analysis.ts';
import type { DiagnosticIssue } from '../types/diagnostics.ts';
import {
  createDefaultDspChain,
  type DspChainConfig,
  type DspModuleId,
} from '../types/dsp.ts';

export interface AdaptiveDecisionItem {
  moduleId: DspModuleId;
  action: 'enabled' | 'skipped';
  reason: string;
}

export interface AdaptiveProposal {
  profileName: string;
  chain: DspChainConfig;
  decisions: AdaptiveDecisionItem[];
  appliedIssueIds: string[];
}

export function buildAdaptiveProposal(
  report: AnalysisReport,
  diagnostics: DiagnosticIssue[],
): AdaptiveProposal {
  const chain = createDefaultDspChain();
  const decisions: AdaptiveDecisionItem[] = [];
  const appliedIssueIds: string[] = [];

  if (report.amplitude.isDigitalSilence) {
    chain.limiter.enabled = false;
    decisions.push({
      moduleId: 'inputTrim',
      action: 'skipped',
      reason: 'Track is digital silence; no adaptive DSP applied.',
    });
    return {
      profileName: 'Silent Track (No Processing)',
      chain,
      decisions,
      appliedIssueIds,
    };
  }

  const activeIssues = diagnostics.filter(
    (d) => d.status !== 'ignored' && d.confidence >= 0.55,
  );
  const byCategory = new Map(activeIssues.map((d) => [d.category, d]));
  const profileTags: string[] = [];

  // 1. Headroom & Clipping Safety (do NOT drop gain on tracks that already have clean headroom!)
  const clipIssue = byCategory.get('clipping_headroom');
  const overCompIssue = byCategory.get('over_compression');
  if (clipIssue || overCompIssue || report.amplitude.truePeakApproxDb > -0.25) {
    chain.inputTrim.enabled = true;
    chain.inputTrim.removeDc = true;
    chain.inputTrim.gainDb = clipIssue ? -1.8 : overCompIssue ? -1.2 : -0.5;
    chain.limiter.enabled = true;
    chain.limiter.ceilingDb = -1.0;
    if (clipIssue) appliedIssueIds.push(clipIssue.id);
    if (overCompIssue) appliedIssueIds.push(overCompIssue.id);
    decisions.push({
      moduleId: 'inputTrim',
      action: 'enabled',
      reason: `Set input trim to ${chain.inputTrim.gainDb} dB with DC removal for inter-sample headroom.`,
    });
    profileTags.push('Headroom Protection');
  }

  // 2. Sub-sonic rumble (<30 Hz only; never strip 35-65 Hz musical bass!)
  const subIssue = byCategory.get('sub_sonic_rumble');
  if (subIssue) {
    chain.highPass.enabled = true;
    chain.highPass.frequencyHz = 25;
    appliedIssueIds.push(subIssue.id);
    decisions.push({
      moduleId: 'highPass',
      action: 'enabled',
      reason: `Enabled 25 Hz High-Pass Filter to clear sub-sonic rumble (${report.spectral.rumble15_30HzDb.toFixed(1)} dBFS) while preserving musical bass.`,
    });
    profileTags.push('Sub Clean');
  }

  // 3. Low-Mid Mud & Excess Bass Guard (no extra bass)
  const bassExcessDb = report.spectral.bandsDb.bass60_200 - report.spectral.bandsDb.mid500_2k;
  if (bassExcessDb > 5.5 && report.spectral.bandsDb.bass60_200 > -36) {
    const bassCut = -Math.min(3.5, Math.max(1.5, (bassExcessDb - 4.5) * 0.6));
    chain.parametricEq.enabled = true;
    chain.parametricEq.bands[0] = {
      ...chain.parametricEq.bands[0],
      enabled: true,
      frequencyHz: 100,
      gainDb: Number(bassCut.toFixed(1)),
      q: 0.7,
    };
    decisions.push({
      moduleId: 'parametricEq',
      action: 'enabled',
      reason: `Trimmed Low Shelf (100 Hz) by ${bassCut.toFixed(1)} dB to remove excess bass weight (+${bassExcessDb.toFixed(1)} dB over midrange).`,
    });
    profileTags.push('Bass Control');
  }

  const mudIssue = byCategory.get('low_mid_buildup');
  if (mudIssue) {
    const rawGain =
      typeof mudIssue.recommendedParams.gainDb === 'number'
        ? mudIssue.recommendedParams.gainDb
        : -2.4;
    const clampedCut = Math.max(-3.5, Math.min(-1.2, rawGain));
    chain.parametricEq.enabled = true;
    chain.parametricEq.bands[1] = {
      ...chain.parametricEq.bands[1],
      enabled: true,
      frequencyHz: 300,
      gainDb: clampedCut,
      q: 1.2,
    };
    appliedIssueIds.push(mudIssue.id);
    decisions.push({
      moduleId: 'parametricEq',
      action: 'enabled',
      reason: `Attenuated 300 Hz by ${clampedCut.toFixed(1)} dB to reduce 200–500 Hz buildup (+${report.spectral.midBuildupDb.toFixed(1)} dB).`,
    });
    profileTags.push('De-Mud EQ');
  }

  // 4. High-Frequency Harshness & Neural Fizz Guard (no extra treble)
  const harshIssue = byCategory.get('high_freq_harshness');
  const trebleExcess =
    report.spectral.bandsDb.air10k_20k > -45 &&
    report.spectral.bandsDb.air10k_20k - report.spectral.bandsDb.mid500_2k > -3.0;

  if (harshIssue || trebleExcess) {
    chain.deEsser.enabled = true;
    chain.deEsser.frequencyHz = 6800;
    chain.deEsser.thresholdDb = -18;
    chain.deEsser.maxReductionDb = 3.5;

    if (trebleExcess || (harshIssue && report.spectral.spectralCentroidHz > 2300)) {
      chain.lowPass.enabled = true;
      chain.lowPass.frequencyHz = 16500;
      chain.parametricEq.enabled = true;
      chain.parametricEq.bands[3] = {
        ...chain.parametricEq.bands[3],
        enabled: true,
        frequencyHz: 10000,
        gainDb: -1.5,
        q: 0.7,
      };
      decisions.push({
        moduleId: 'lowPass',
        action: 'enabled',
        reason: 'Applied gentle 16.5 kHz neural-sheen roll-off and -1.5 dB Air trim to prevent harsh treble fizz.',
      });
    } else {
      chain.parametricEq.bands[3] = {
        ...chain.parametricEq.bands[3],
        gainDb: Math.min(0, chain.parametricEq.bands[3].gainDb),
      };
    }

    if (harshIssue) appliedIssueIds.push(harshIssue.id);
    decisions.push({
      moduleId: 'deEsser',
      action: 'enabled',
      reason: `Enabled split-band de-esser at 6.8 kHz (max -3.5 dB GR) for presence/sibilance control.`,
    });
    profileTags.push('De-Harsh');
  } else if (byCategory.get('dark_recessed_top_end') || report.trackCharacter.needsClarityLift) {
    const darkIssue = byCategory.get('dark_recessed_top_end');
    chain.parametricEq.enabled = true;
    chain.parametricEq.bands[2] = {
      ...chain.parametricEq.bands[2],
      enabled: true,
      frequencyHz: 2800,
      gainDb: 1.5,
      q: 0.85,
    };
    chain.parametricEq.bands[3] = {
      ...chain.parametricEq.bands[3],
      enabled: true,
      frequencyHz: 10000,
      gainDb: 1.4,
      q: 0.7,
    };
    if (darkIssue) appliedIssueIds.push(darkIssue.id);
    decisions.push({
      moduleId: 'parametricEq',
      action: 'enabled',
      reason:
        'Added gentle +1.5 dB @ 2.8 kHz vocal clarity & +1.4 dB @ 10 kHz silky air to balance dark low-end tilt while keeping bass punch intact.',
    });
    profileTags.push('Vocal & Air Clarity');

    // Also widen narrow stereo mixes gently above 130 Hz while keeping bass centered
    if (
      report.stereo &&
      report.stereo.stereoWidthRatio < 0.28 &&
      report.stereo.monoCompatible &&
      !chain.stereoWidth.enabled
    ) {
      chain.stereoWidth.enabled = true;
      chain.stereoWidth.width = 1.08;
      chain.stereoWidth.bassMonoEnabled = true;
      chain.stereoWidth.bassMonoHz = 130;
      decisions.push({
        moduleId: 'stereoWidth',
        action: 'enabled',
        reason: 'Widened upper stereo stage gently (+8% above 130 Hz) with mono-bass lock for fuller chorus width.',
      });
    }
  }

  // 5. Compressor Guard & Transient Recovery (AI tracks are often squashed/smeared)
  if (overCompIssue || report.amplitude.crestFactorDb < 8.5 || report.loudness.compressionLikelihood > 0.45) {
    chain.compressor.enabled = false;
    decisions.push({
      moduleId: 'compressor',
      action: 'skipped',
      reason: `Skipped compressor to preserve remaining dynamics (Crest ${report.amplitude.crestFactorDb.toFixed(1)} dB).`,
    });
    if (report.amplitude.crestFactorDb < 7.5) {
      chain.transientShaper.enabled = true;
      chain.transientShaper.attackBoost = 0.22;
      chain.transientShaper.sustainTrim = -0.08;
      decisions.push({
        moduleId: 'transientShaper',
        action: 'enabled',
        reason: 'Enabled gentle transient attack recovery (+22%) and tail tightening (-8%) to relieve squashed diffusion smear.',
      });
      profileTags.push('Transient Recovery');
    }
  } else if (
    report.amplitude.crestFactorDb > 15.0 &&
    report.loudness.loudnessVariationDb > 4.5 &&
    !clipIssue
  ) {
    chain.compressor.enabled = true;
    chain.compressor.thresholdDb = -16;
    chain.compressor.ratio = 1.6;
    chain.compressor.attackMs = 24;
    chain.compressor.releaseMs = 160;
    chain.compressor.makeupDb = 0.5;
    decisions.push({
      moduleId: 'compressor',
      action: 'enabled',
      reason: `Enabled gentle 1.6:1 glue compression for wide dynamic range (Crest ${report.amplitude.crestFactorDb.toFixed(1)} dB).`,
    });
    profileTags.push('Gentle Dynamics');
  }

  // 6. Stereo Balance
  const balanceIssue = byCategory.get('channel_imbalance');
  if (balanceIssue && report.stereo) {
    const rawBal =
      typeof balanceIssue.recommendedParams.balanceDb === 'number'
        ? balanceIssue.recommendedParams.balanceDb
        : Math.max(-3, Math.min(3, report.stereo.channelImbalanceDb * 0.75));
    chain.stereoBalance.enabled = true;
    chain.stereoBalance.balanceDb = Number(rawBal.toFixed(2));
    appliedIssueIds.push(balanceIssue.id);
    decisions.push({
      moduleId: 'stereoBalance',
      action: 'enabled',
      reason: `Applied ${chain.stereoBalance.balanceDb >= 0 ? '+' : ''}${chain.stereoBalance.balanceDb} dB balance trim to offset ${report.stereo.channelImbalanceDb.toFixed(2)} dB L/R skew.`,
    });
    profileTags.push('Stereo Centering');
  }

  // 7. Sub-Bass Phase & Width
  const phaseIssue = byCategory.get('sub_bass_phase');
  if (phaseIssue && report.stereo) {
    chain.stereoWidth.enabled = true;
    chain.stereoWidth.width = 0.95;
    chain.stereoWidth.bassMonoEnabled = true;
    chain.stereoWidth.bassMonoHz = 120;
    appliedIssueIds.push(phaseIssue.id);
    decisions.push({
      moduleId: 'stereoWidth',
      action: 'enabled',
      reason: `Summed sub-bass (<120 Hz) to mono to stabilize phase correlation (${report.stereo.subBassCorrelation.toFixed(2)}).`,
    });
    profileTags.push('Bass Mono Safety');
  }

  // 8. Conservative Side Reverb Reduction
  const sideIssue = byCategory.get('excessive_ambient_side');
  if (sideIssue && report.stereo) {
    chain.reverbReducer.enabled = true;
    chain.reverbReducer.amount = 0.22;
    chain.reverbReducer.cutoffHz = 350;
    appliedIssueIds.push(sideIssue.id);
    decisions.push({
      moduleId: 'reverbReducer',
      action: 'enabled',
      reason: `Enabled conservative 22% Side-channel attenuation (>350 Hz) for diffuse stereo wash (stereo-only).`,
    });
    profileTags.push('Ambient Focus');
  }

  // 9. Metallic Comb-Resonances (Neural Vocoder Sheen Peaks)
  const resonanceIssue = byCategory.get('metallic_comb_resonance');
  if (resonanceIssue) {
    chain.spectralDeResonator.enabled = true;
    chain.spectralDeResonator.sensitivityDb = 5.5;
    chain.spectralDeResonator.maxReductionDb = 5.5;
    chain.spectralDeResonator.amount = 0.75;
    appliedIssueIds.push(resonanceIssue.id);
    decisions.push({
      moduleId: 'spectralDeResonator',
      action: 'enabled',
      reason: `Enabled STFT Spectral De-Resonator to tame narrow metallic spikes (${report.spectral.resonancePeaksHz.slice(0, 3).join(', ')} Hz).`,
    });
    profileTags.push('De-Resonance');
  }

  // 10. Auto-Bandwidth Codec Knee Roll-off (ultrasonic AI fizz)
  if (
    !chain.lowPass.enabled &&
    report.spectral.effectiveBandwidthHz >= 10000 &&
    report.spectral.effectiveBandwidthHz < 17500
  ) {
    chain.lowPass.enabled = true;
    chain.lowPass.frequencyHz = Math.min(16500, report.spectral.effectiveBandwidthHz + 500);
    decisions.push({
      moduleId: 'lowPass',
      action: 'enabled',
      reason: `Detected codec bandwidth drop at ${report.spectral.effectiveBandwidthHz} Hz; set smooth Low-Pass at ${chain.lowPass.frequencyHz} Hz.`,
    });
  }

  // 11. Segment Volume / Balance Drift
  const driftIssue = byCategory.get('section_level_drift');
  if (driftIssue) {
    chain.sectionLeveler.enabled = true;
    chain.sectionLeveler.maxGainDb = report.segmentDrift.maxRmsJumpDb >= 8 ? 3.5 : 2.5;
    chain.sectionLeveler.smoothBalance = true;
    appliedIssueIds.push(driftIssue.id);
    decisions.push({
      moduleId: 'sectionLeveler',
      action: 'enabled',
      reason: `Enabled smooth Section Leveler for ${report.segmentDrift.maxRmsJumpDb.toFixed(1)} dB segment jump.`,
    });
    profileTags.push('Section Smooth');
  }

  if (profileTags.length === 0) {
    decisions.push({
      moduleId: 'limiter',
      action: 'enabled',
      reason: 'Source measurements are balanced; keeping only transparent -1.0 dBFS safety ceiling.',
    });
  }

  const profileName =
    profileTags.length > 0 ? profileTags.join(' + ') : 'Transparent / Minimal Intervention';

  return {
    profileName,
    chain,
    decisions,
    appliedIssueIds,
  };
}

/**
 * Clean Neutral Master profile specifically tuned to strip common AI-audio artifacts
 * (sub-rumble, boxy low-mids, 6-9 kHz neural sheen, ultrasonic fizz > 16.5 kHz,
 * wide sub-bass phase) with zero artificial bass or treble boosts.
 */
export function buildCleanNeutralPreset(
  report: AnalysisReport,
  diagnostics: DiagnosticIssue[],
): AdaptiveProposal {
  const base = buildAdaptiveProposal(report, diagnostics);
  if (report.amplitude.isDigitalSilence) return base;

  const chain = structuredClone(base.chain);
  chain.inputTrim.enabled = true;
  chain.inputTrim.removeDc = true;
  chain.inputTrim.gainDb = Math.min(chain.inputTrim.gainDb, -1.0);

  chain.highPass.enabled = true;
  chain.highPass.frequencyHz = Math.max(chain.highPass.frequencyHz, 32);

  chain.lowPass.enabled = true;
  chain.lowPass.frequencyHz = Math.min(chain.lowPass.frequencyHz, 16500);

  // Never boost Low Shelf or Air Shelf in Neutral Clean mode
  chain.parametricEq.enabled = true;
  chain.parametricEq.bands[0].gainDb = Math.min(0, chain.parametricEq.bands[0].gainDb);
  chain.parametricEq.bands[3].gainDb = Math.min(0, chain.parametricEq.bands[3].gainDb);

  if (report.spectral.midBuildupDb > 1.5 && chain.parametricEq.bands[1].gainDb === 0) {
    chain.parametricEq.bands[1].gainDb = -1.8;
  }

  chain.deEsser.enabled = true;
  chain.deEsser.frequencyHz = 6800;
  chain.deEsser.thresholdDb = -20;
  chain.deEsser.maxReductionDb = Math.max(chain.deEsser.maxReductionDb, 3.5);

  if (report.channelCount >= 2) {
    chain.stereoWidth.enabled = true;
    chain.stereoWidth.bassMonoEnabled = true;
    chain.stereoWidth.bassMonoHz = 120;
  }

  chain.compressor.enabled = false;
  chain.limiter.enabled = true;
  chain.limiter.ceilingDb = -1.0;

  return {
    profileName: 'Clean Neutral De-Artifact (No Extra Bass/Treble)',
    chain,
    decisions: [
      ...base.decisions,
      {
        moduleId: 'lowPass',
        action: 'enabled',
        reason: 'Neutral Master: 32 Hz HPF + 16.5 kHz LPF + De-Esser + Zero bass/treble boosts.',
      },
    ],
    appliedIssueIds: base.appliedIssueIds,
  };
}
