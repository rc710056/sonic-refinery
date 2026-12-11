import type { AnalysisReport } from '../types/analysis.ts';
import type { DiagnosticIssue } from '../types/diagnostics.ts';
import type { DspChainConfig } from '../types/dsp.ts';
import { buildAdaptiveProposal, buildCleanNeutralPreset, type AdaptiveProposal } from './adaptiveEngine.ts';

export type MasteringProfileId =
  | 'clean_balanced'
  | 'vocal_clarity'
  | 'deep_powerful'
  | 'cinematic'
  | 'warm_natural'
  | 'punch';

export interface MasteringProfileMeta {
  id: MasteringProfileId;
  name: string;
  tagline: string;
  bestFor: string;
}

export const MASTERING_PROFILES: readonly MasteringProfileMeta[] = [
  {
    id: 'clean_balanced',
    name: 'Clean & Balanced',
    tagline: 'Neutral de-artifacting: clears mud, rumble & AI fizz with zero artificial bass/treble.',
    bestFor: 'Accurate neutral master',
  },
  {
    id: 'vocal_clarity',
    name: 'Vocal Clarity',
    tagline: 'Dynamic mud/harshness control, +2.6 kHz presence, de-esser & focused center.',
    bestFor: 'Vocal-led tracks',
  },
  {
    id: 'deep_powerful',
    name: 'Deep & Powerful',
    tagline: 'Clean sub foundation, 120 Hz mono-bass lock, tight mud scoop & transient weight.',
    bestFor: 'Bass-driven & club mixes',
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    tagline: 'Preserves full emotional dynamic range (no compressor) with wide upper stereo.',
    bestFor: 'Orchestral, ambient & score',
  },
  {
    id: 'warm_natural',
    name: 'Warm & Natural',
    tagline: 'Softens brittle AI highs, adds gentle 100 Hz warmth & optional subtle analog density.',
    bestFor: 'Harsh or thin AI audio',
  },
  {
    id: 'punch',
    name: 'Punch',
    tagline: 'Restores kick/snare/pluck attack (+35% transient recovery) with clean headroom.',
    bestFor: 'Rhythmic & squashed mixes',
  },
];

export function buildMasteringProfile(
  profileId: MasteringProfileId,
  report: AnalysisReport,
  diagnostics: DiagnosticIssue[],
): AdaptiveProposal {
  if (profileId === 'clean_balanced') {
    return buildCleanNeutralPreset(report, diagnostics);
  }

  const base = buildAdaptiveProposal(report, diagnostics);
  if (report.amplitude.isDigitalSilence) return base;

  const chain = structuredClone(base.chain);
  const decisions = [...base.decisions];

  chain.inputTrim.enabled = true;
  chain.inputTrim.removeDc = true;
  chain.inputTrim.gainDb = Math.min(chain.inputTrim.gainDb, -1.2);
  chain.highPass.enabled = true;
  chain.highPass.frequencyHz = Math.max(chain.highPass.frequencyHz, 28);
  chain.parametricEq.enabled = true;
  chain.limiter.enabled = true;
  chain.limiter.ceilingDb = -1.0;

  if (report.channelCount >= 2) {
    chain.stereoWidth.enabled = true;
    chain.stereoWidth.bassMonoEnabled = true;
    chain.stereoWidth.bassMonoHz = 120;
  }

  switch (profileId) {
    case 'vocal_clarity': {
      chain.dynamicEq.enabled = true;
      chain.dynamicEq.mudFreqHz = 290;
      chain.dynamicEq.mudMaxCutDb = 3.0;
      chain.dynamicEq.harshFreqHz = 3600;
      chain.dynamicEq.harshMaxCutDb = 2.8;
      chain.parametricEq.bands[1] = { ...chain.parametricEq.bands[1], frequencyHz: 270, gainDb: -1.8, q: 1.2 };
      chain.parametricEq.bands[2] = { ...chain.parametricEq.bands[2], frequencyHz: 2600, gainDb: 2.0, q: 1.0 };
      chain.deEsser.enabled = true;
      chain.deEsser.frequencyHz = 6500;
      chain.deEsser.thresholdDb = -20;
      chain.deEsser.maxReductionDb = 4.0;
      if (report.channelCount >= 2) {
        chain.stereoWidth.width = 0.92;
        if (report.stereo && report.stereo.stereoWidthRatio > 0.35) {
          chain.reverbReducer.enabled = true;
          chain.reverbReducer.amount = 0.2;
        }
      }
      decisions.push({
        moduleId: 'dynamicEq',
        action: 'enabled',
        reason: 'Vocal Clarity: Dynamic EQ mud/harshness control + 2.6 kHz presence + 6.5 kHz de-essing.',
      });
      return { profileName: 'Vocal Clarity', chain, decisions, appliedIssueIds: base.appliedIssueIds };
    }

    case 'deep_powerful': {
      chain.highPass.frequencyHz = 30;
      // Only add low weight if source isn't already bass-bloated
      const bassExcess = report.spectral.bandsDb.bass60_200 - report.spectral.bandsDb.mid500_2k;
      const lowBoost = bassExcess > 4 ? 0 : 1.5;
      chain.parametricEq.bands[0] = { ...chain.parametricEq.bands[0], frequencyHz: 85, gainDb: lowBoost, q: 0.75 };
      chain.parametricEq.bands[1] = { ...chain.parametricEq.bands[1], frequencyHz: 290, gainDb: -2.0, q: 1.2 };
      chain.transientShaper.enabled = true;
      chain.transientShaper.attackBoost = 0.25;
      chain.transientShaper.sustainTrim = -0.05;
      if (report.channelCount >= 2) {
        chain.stereoWidth.width = 1.06;
        chain.stereoWidth.bassMonoHz = 130;
      }
      decisions.push({
        moduleId: 'stereoWidth',
        action: 'enabled',
        reason: `Deep & Powerful: ${lowBoost > 0 ? '+1.5 dB sub foundation, ' : 'controlled sub, '}130 Hz mono-bass lock & transient weight.`,
      });
      return { profileName: 'Deep & Powerful', chain, decisions, appliedIssueIds: base.appliedIssueIds };
    }

    case 'cinematic': {
      // Preserve emotional dynamic range: explicitly skip compression
      chain.compressor.enabled = false;
      chain.highPass.frequencyHz = 24;
      chain.parametricEq.bands[1] = { ...chain.parametricEq.bands[1], frequencyHz: 300, gainDb: -1.2, q: 1.1 };
      if (report.spectral.harshnessDb > 1.0) {
        chain.deEsser.enabled = true;
        chain.deEsser.maxReductionDb = 2.5;
      }
      if (report.channelCount >= 2) {
        chain.stereoWidth.width = Math.min(1.18, Math.max(1.05, chain.stereoWidth.width));
        chain.stereoWidth.bassMonoHz = 100;
      }
      decisions.push({
        moduleId: 'compressor',
        action: 'skipped',
        reason: 'Cinematic: Compressor kept off to preserve full emotional dynamic swells and wide upper stereo.',
      });
      return { profileName: 'Cinematic', chain, decisions, appliedIssueIds: base.appliedIssueIds };
    }

    case 'warm_natural': {
      chain.parametricEq.bands[0] = { ...chain.parametricEq.bands[0], frequencyHz: 100, gainDb: 1.1, q: 0.7 };
      chain.parametricEq.bands[1] = { ...chain.parametricEq.bands[1], frequencyHz: 310, gainDb: -1.4, q: 1.1 };
      chain.parametricEq.bands[3] = { ...chain.parametricEq.bands[3], frequencyHz: 10000, gainDb: -1.4, q: 0.7 };
      chain.lowPass.enabled = true;
      chain.lowPass.frequencyHz = 15800;
      chain.deEsser.enabled = true;
      chain.deEsser.maxReductionDb = 3.0;
      // Very conservative harmonic warmth only if track isn't clipping
      if (report.amplitude.clippedSampleCount === 0) {
        chain.analogColor.enabled = true;
        chain.analogColor.drive = 0.1;
        chain.analogColor.warmthDb = 0.6;
        chain.analogColor.brightnessDb = -0.3;
      }
      decisions.push({
        moduleId: 'analogColor',
        action: chain.analogColor.enabled ? 'enabled' : 'skipped',
        reason: 'Warm & Natural: Gentle 15.8 kHz top smoothing + subtle low warmth & conservative harmonic density.',
      });
      return { profileName: 'Warm & Natural', chain, decisions, appliedIssueIds: base.appliedIssueIds };
    }

    case 'punch': {
      chain.highPass.frequencyHz = 32;
      chain.parametricEq.bands[1] = { ...chain.parametricEq.bands[1], frequencyHz: 280, gainDb: -2.0, q: 1.2 };
      chain.parametricEq.bands[2] = { ...chain.parametricEq.bands[2], frequencyHz: 3000, gainDb: 1.1, q: 1.0 };
      chain.transientShaper.enabled = true;
      chain.transientShaper.attackBoost = 0.36;
      chain.transientShaper.sustainTrim = -0.14;
      if (report.amplitude.crestFactorDb >= 8.0) {
        chain.compressor.enabled = true;
        chain.compressor.thresholdDb = -16;
        chain.compressor.ratio = 1.7;
        chain.compressor.attackMs = 28; // slow attack lets transient snap through!
        chain.compressor.releaseMs = 130;
        chain.compressor.makeupDb = 0.5;
      }
      decisions.push({
        moduleId: 'transientShaper',
        action: 'enabled',
        reason: 'Punch: +36% attack snap, -14% tail tighten, and slow-attack punch protection.',
      });
      return { profileName: 'Punch', chain, decisions, appliedIssueIds: base.appliedIssueIds };
    }
  }
}

export interface MusicalBalanceState {
  bassDb: number;
  musicBodyDb: number;
  vocalsDb: number;
  trebleAirDb: number;
  punchPercent: number;
}

export function extractMusicalBalance(chain: DspChainConfig): MusicalBalanceState {
  return {
    bassDb: chain.parametricEq.bands[0].gainDb,
    musicBodyDb: chain.parametricEq.bands[1].gainDb,
    vocalsDb: chain.parametricEq.bands[2].gainDb,
    trebleAirDb: chain.parametricEq.bands[3].gainDb,
    punchPercent: chain.transientShaper.enabled
      ? Math.max(0, Math.min(100, Math.round((chain.transientShaper.attackBoost / 0.8) * 100)))
      : 0,
  };
}

export function applyMusicalBalancePatch(
  prev: DspChainConfig,
  patch: Partial<MusicalBalanceState>,
): DspChainConfig {
  const next = structuredClone(prev);
  const bands = next.parametricEq.bands;

  if (typeof patch.bassDb === 'number') {
    next.parametricEq.enabled = true;
    bands[0] = { ...bands[0], enabled: true, gainDb: patch.bassDb };
  }
  if (typeof patch.musicBodyDb === 'number') {
    next.parametricEq.enabled = true;
    bands[1] = { ...bands[1], enabled: true, gainDb: patch.musicBodyDb };
  }
  if (typeof patch.vocalsDb === 'number') {
    next.parametricEq.enabled = true;
    bands[2] = { ...bands[2], enabled: true, frequencyHz: 2600, gainDb: patch.vocalsDb, q: 1.0 };
  }
  if (typeof patch.trebleAirDb === 'number') {
    next.parametricEq.enabled = true;
    bands[3] = { ...bands[3], enabled: true, gainDb: patch.trebleAirDb };
  }
  if (typeof patch.punchPercent === 'number') {
    const pct = Math.max(0, Math.min(100, patch.punchPercent));
    next.transientShaper.enabled = pct > 0;
    next.transientShaper.attackBoost = Number(((pct / 100) * 0.8).toFixed(2));
  }

  return next;
}
