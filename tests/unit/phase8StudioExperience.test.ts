import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import {
  applyMusicalBalancePatch,
  buildMasteringProfile,
  extractMusicalBalance,
  MASTERING_PROFILES,
} from '../../src/dsp/masteringProfiles.ts';
import { estimateExportFileSizeBytes } from '../../src/export/exportSizeEstimator.ts';
import { encodeWavBuffer } from '../../src/export/wavEncoder.ts';
import { MONITOR_PROFILES } from '../../src/playback/monitorProfiles.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSine, mixChannels } from '../signals.ts';

describe('Phase 8: Studio Mastering Profiles, Mix Balance Bars, Monitor Profiles & Size Estimation', () => {
  it('builds valid non-clipping chains for every Studio Mastering Profile', () => {
    const sr = 44100;
    const mix = mixChannels(
      generateSine(sr, 2.0, 120, 0.4),
      mixChannels(generateSine(sr, 2.0, 290, 0.35), generateSine(sr, 2.0, 2600, 0.25)),
    );
    const report = analyzeTrackPcm([mix, mix], sr);
    const issues = runDiagnostics(report);

    for (const meta of MASTERING_PROFILES) {
      const proposal = buildMasteringProfile(meta.id, report, issues);
      const out = processOfflineChain([mix, mix], sr, proposal.chain);
      const post = analyzeTrackPcm(out, sr);
      expect(post.amplitude.clippedSampleCount).toBe(0);
    }
  });

  it('maps Bass, Music/Body, Vocals, Treble, and Punch bars cleanly to DSP config', () => {
    const base = createDefaultDspChain();
    const updated = applyMusicalBalancePatch(base, {
      bassDb: -2.5,
      musicBodyDb: -1.8,
      vocalsDb: 3.0,
      trebleAirDb: 1.2,
      punchPercent: 50,
    });

    const extracted = extractMusicalBalance(updated);
    expect(extracted.bassDb).toBeCloseTo(-2.5, 2);
    expect(extracted.musicBodyDb).toBeCloseTo(-1.8, 2);
    expect(extracted.vocalsDb).toBeCloseTo(3.0, 2);
    expect(extracted.trebleAirDb).toBeCloseTo(1.2, 2);
    expect(extracted.punchPercent).toBe(50);
  });

  it('estimates WAV export byte size identically to encoded output for 16, 24, and 32-bit', () => {
    const sr = 48000;
    const sig = generateSine(sr, 0.5, 440, 0.5);
    for (const bitDepth of [16, 24, 32] as const) {
      const wav = encodeWavBuffer([sig, sig], sr, bitDepth);
      const est = estimateExportFileSizeBytes({
        format: 'wav',
        wavBitDepth: bitDepth,
        mp3Kbps: 320,
        durationSec: 0.5,
        sourceSampleRate: sr,
        targetSampleRate: 'original',
        channelCount: 2,
      });
      expect(est).toBe(wav.byteLength);
    }
  });

  it('provides all 5 playback monitor profiles including headphones, earphones, party, and phone', () => {
    const ids = MONITOR_PROFILES.map((m) => m.id);
    expect(ids).toEqual(['flat', 'headphones', 'earphones', 'party', 'phone']);
  });
});
