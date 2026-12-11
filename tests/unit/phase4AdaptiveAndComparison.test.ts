import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { buildAdaptiveProposal } from '../../src/dsp/adaptiveEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { computeLoudnessMatchTrimDb } from '../../src/state/studioStore.ts';
import { generateClippedSine, generateSine, mixChannels } from '../signals.ts';

describe('Phase 4: Adaptive Refinement & Before/After Re-Analysis', () => {
  it('proposes minimal intervention on a clean balanced signal', () => {
    const sr = 44100;
    const clean = generateSine(sr, 2.0, 1000, 0.5);
    const report = analyzeTrackPcm([clean], sr);
    const issues = runDiagnostics(report);
    const proposal = buildAdaptiveProposal(report, issues);

    expect(proposal.chain.parametricEq.enabled).toBe(false);
    expect(proposal.chain.compressor.enabled).toBe(false);
    expect(proposal.chain.deEsser.enabled).toBe(false);
    expect(proposal.chain.stereoWidth.enabled).toBe(false);
  });

  it('skips compressor and removes clipping on over-compressed hot tracks', () => {
    const sr = 44100;
    const hotClipped = generateClippedSine(sr, 2.0, 440, 2.5);
    const before = analyzeTrackPcm([hotClipped], sr);
    const issues = runDiagnostics(before);
    const proposal = buildAdaptiveProposal(before, issues);

    expect(proposal.chain.compressor.enabled).toBe(false);
    expect(proposal.chain.inputTrim.gainDb).toBeLessThan(0);

    const processed = processOfflineChain([hotClipped], sr, proposal.chain);
    const after = analyzeTrackPcm(processed, sr);
    expect(after.amplitude.clippedSampleCount).toBe(0);
    expect(after.amplitude.samplePeakDb).toBeLessThanOrEqual(-0.98);
  });

  it('resolves mud + harshness without contradictory Air shelf boosts and improves metrics', () => {
    const sr = 44100;
    const mud = generateSine(sr, 2.0, 280, 0.5);
    const mid = generateSine(sr, 2.0, 1000, 0.14);
    const harsh = generateSine(sr, 2.0, 7500, 0.42);
    const mix = mixChannels(mixChannels(mud, mid), harsh);

    const before = analyzeTrackPcm([mix], sr);
    const issues = runDiagnostics(before);
    const proposal = buildAdaptiveProposal(before, issues);

    expect(proposal.chain.parametricEq.enabled).toBe(true);
    expect(proposal.chain.deEsser.enabled).toBe(true);
    // Air shelf must not boost into de-essed region
    expect(proposal.chain.parametricEq.bands[3].gainDb).toBeLessThanOrEqual(0);

    const processed = processOfflineChain([mix], sr, proposal.chain);
    const after = analyzeTrackPcm(processed, sr);

    expect(after.spectral.midBuildupDb).toBeLessThan(before.spectral.midBuildupDb);
    expect(after.spectral.harshnessDb).toBeLessThan(before.spectral.harshnessDb);
  });

  it('computes bounded loudness match trim between original and refined', () => {
    const sr = 44100;
    const orig = analyzeTrackPcm([generateSine(sr, 1.0, 1000, 0.6)], sr);
    const quiet = analyzeTrackPcm([generateSine(sr, 1.0, 1000, 0.3)], sr);
    const trim = computeLoudnessMatchTrimDb(orig, quiet);
    expect(trim).toBeCloseTo(6.02, 0);
  });
});
