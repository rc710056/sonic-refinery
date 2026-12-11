import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { buildAdaptiveProposal } from '../../src/dsp/adaptiveEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { encodeWavBuffer } from '../../src/export/wavEncoder.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import {
  generateClippedSine,
  generateSilence,
  generateSine,
  generateWhiteNoise,
} from '../signals.ts';

describe('Phase 6: Edge Cases & Stress QA', () => {
  it('handles 44.1 kHz, 48 kHz, and 96 kHz sample rates accurately', () => {
    for (const sr of [44100, 48000, 96000]) {
      const sig = generateSine(sr, 1.0, 1000, 0.5);
      const report = analyzeTrackPcm([sig], sr);
      expect(report.sampleRate).toBe(sr);
      expect(report.spectral.spectralCentroidHz).toBeGreaterThan(940);
      expect(report.spectral.spectralCentroidHz).toBeLessThan(1060);

      const processed = processOfflineChain([sig], sr, createDefaultDspChain());
      const wav = encodeWavBuffer(processed, sr, 16);
      expect(wav.byteLength).toBe(44 + sig.length * 2);
    }
  });

  it('processes mono, silent, and clipped audio cleanly end-to-end', () => {
    const sr = 44100;

    // Mono
    const mono = generateSine(sr, 1.0, 440, 0.4);
    const monoReport = analyzeTrackPcm([mono], sr);
    expect(monoReport.stereo).toBeNull();
    const monoProc = processOfflineChain([mono], sr, createDefaultDspChain());
    expect(monoProc.length).toBe(1);

    // Silence
    const silent = generateSilence(sr, 1.5);
    const silReport = analyzeTrackPcm([silent, silent], sr);
    const silIssues = runDiagnostics(silReport);
    const silAdaptive = buildAdaptiveProposal(silReport, silIssues);
    const silProc = processOfflineChain([silent, silent], sr, silAdaptive.chain);
    expect(silProc[0].every((v) => v === 0)).toBe(true);

    // Clipped
    const clipped = generateClippedSine(sr, 1.5, 440, 2.5);
    const clipReport = analyzeTrackPcm([clipped, clipped], sr);
    const clipIssues = runDiagnostics(clipReport);
    const clipAdaptive = buildAdaptiveProposal(clipReport, clipIssues);
    const clipProc = processOfflineChain([clipped, clipped], sr, clipAdaptive.chain);
    const postClip = analyzeTrackPcm(clipProc, sr);
    expect(postClip.amplitude.clippedSampleCount).toBe(0);
  });

  it('processes a 30-second 48kHz stereo track cleanly without mutating source', () => {
    const sr = 48000;
    const L = generateWhiteNoise(sr, 30.0, 0.3, 42);
    const R = generateWhiteNoise(sr, 30.0, 0.3, 99);
    const snapL0 = L[100];

    const cfg = createDefaultDspChain();
    cfg.highPass = { enabled: true, frequencyHz: 35 };
    cfg.parametricEq.enabled = true;
    cfg.parametricEq.bands[1].gainDb = -2.0;

    const out = processOfflineChain([L, R], sr, cfg);
    expect(out.length).toBe(2);
    expect(out[0].length).toBe(L.length);
    expect(L[100]).toBe(snapL0);
    const post = analyzeTrackPcm(out, sr, { segmentIntervalSec: 5, fftSize: 4096 });
    expect(post.segments.length).toBe(6);
  });
});
