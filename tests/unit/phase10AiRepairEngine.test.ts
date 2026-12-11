import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { buildAdaptiveProposal } from '../../src/dsp/adaptiveEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { applySpectralDeResonator } from '../../src/dsp/spectralDeResonator.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSine, generateWhiteNoise, mixChannels } from '../signals.ts';

describe('Phase 10: AI-Specific Flaw Detection & Repair DSP', () => {
  it('detects narrow metallic comb-resonances and attenuates them via STFT De-Resonator', () => {
    const sr = 44100;
    const baseNoise = generateWhiteNoise(sr, 2.0, 0.08, 777);
    const ring1 = generateSine(sr, 2.0, 4500, 0.28);
    const ring2 = generateSine(sr, 2.0, 7200, 0.22);
    const metallicMix = mixChannels(baseNoise, mixChannels(ring1, ring2));

    const before = analyzeTrackPcm([metallicMix], sr);
    expect(before.spectral.resonancePeaksHz.length).toBeGreaterThanOrEqual(2);
    expect(before.spectral.resonanceSeverityDb).toBeGreaterThan(8);

    const issues = runDiagnostics(before);
    expect(issues.some((i) => i.category === 'metallic_comb_resonance')).toBe(true);

    const proposal = buildAdaptiveProposal(before, issues);
    expect(proposal.chain.spectralDeResonator.enabled).toBe(true);

    const processed = processOfflineChain([metallicMix], sr, proposal.chain);
    const after = analyzeTrackPcm(processed, sr);
    expect(after.spectral.resonanceSeverityDb).toBeLessThan(before.spectral.resonanceSeverityDb - 2.0);
  });

  it('detects codec bandwidth cutoff knee when upper highs drop out', () => {
    const sr = 44100;
    const base = mixChannels(generateSine(sr, 1.5, 800, 0.3), generateSine(sr, 1.5, 4000, 0.25));
    const cfg = createDefaultDspChain();
    cfg.lowPass = { enabled: true, frequencyHz: 9500 };
    const [bandLimited] = processOfflineChain([base], sr, cfg);

    const report = analyzeTrackPcm([bandLimited], sr);
    expect(report.spectral.effectiveBandwidthHz).toBeLessThan(15000);
  });

  it('detects section RMS drift and smooths adjacent jump via Section Leveler', () => {
    const sr = 44100;
    const total = Math.round(sr * 6.0);
    const track = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const sec = i / sr;
      const amp = sec < 2.0 ? 0.14 : sec < 4.0 ? 0.65 : 0.16;
      track[i] = amp * Math.sin((2 * Math.PI * 440 * i) / sr);
    }

    const before = analyzeTrackPcm([track, track], sr, { segmentIntervalSec: 2, fftSize: 4096 });
    expect(before.segmentDrift.driftDetected).toBe(true);
    expect(before.segmentDrift.maxRmsJumpDb).toBeGreaterThan(10);

    const issues = runDiagnostics(before);
    expect(issues.some((i) => i.category === 'section_level_drift')).toBe(true);

    const proposal = buildAdaptiveProposal(before, issues);
    expect(proposal.chain.sectionLeveler.enabled).toBe(true);

    const processed = processOfflineChain([track, track], sr, proposal.chain);
    const after = analyzeTrackPcm(processed, sr, { segmentIntervalSec: 2, fftSize: 4096 });
    expect(after.segmentDrift.maxRmsJumpDb).toBeLessThan(before.segmentDrift.maxRmsJumpDb - 2.0);
  });

  it('preserves WOLA unity reconstruction when STFT De-Resonator triggers no notches', () => {
    const sr = 44100;
    const src = generateWhiteNoise(sr, 0.8, 0.15, 123);
    const copy = new Float32Array(src);
    applySpectralDeResonator([copy], sr, {
      sensitivityDb: 12,
      maxReductionDb: 4,
      amount: 1.0,
    });

    // Check interior reconstruction (away from 0.02s boundary fade)
    let maxErr = 0;
    for (let i = 2048; i < src.length - 2048; i++) {
      maxErr = Math.max(maxErr, Math.abs(src[i] - copy[i]));
    }
    expect(maxErr).toBeLessThan(0.05);
  });
});
