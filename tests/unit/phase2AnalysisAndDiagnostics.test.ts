import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import {
  generateClippedSine,
  generateDcOffsetSine,
  generateSilence,
  generateSine,
  mixChannels,
} from '../signals.ts';

describe('Phase 2: Genuine PCM Analysis Engine', () => {
  it('measures exact peak, RMS, crest, and spectral centroid on a 1kHz -6 dBFS sine', () => {
    const sr = 44100;
    const tone = generateSine(sr, 2.0, 1000, 0.5);
    const report = analyzeTrackPcm([tone], sr, { segmentIntervalSec: 1, fftSize: 4096 });

    expect(report.amplitude.samplePeakDb).toBeCloseTo(-6.02, 1);
    expect(report.amplitude.rmsDb).toBeCloseTo(-9.03, 1);
    expect(report.amplitude.crestFactorDb).toBeCloseTo(3.01, 1);
    expect(report.amplitude.dcOffset).toBeCloseTo(0, 3);
    expect(report.spectral.spectralCentroidHz).toBeGreaterThan(950);
    expect(report.spectral.spectralCentroidHz).toBeLessThan(1050);
    expect(report.stereo).toBeNull();
    expect(report.segments.length).toBe(2);
  });

  it('handles pure digital silence without NaN or Infinity', () => {
    const sr = 44100;
    const silent = generateSilence(sr, 2.0);
    const report = analyzeTrackPcm([silent, silent], sr);
    const issues = runDiagnostics(report);

    expect(report.amplitude.isDigitalSilence).toBe(true);
    expect(Number.isFinite(report.amplitude.rmsDb)).toBe(true);
    expect(Number.isFinite(report.spectral.spectralCentroidHz)).toBe(true);
    expect(report.silenceRegions.length).toBe(1);
    expect(issues.length).toBe(0);
  });

  it('detects clipped runs and recommends headroom trim', () => {
    const sr = 44100;
    const clipped = generateClippedSine(sr, 1.5, 440, 2.2);
    const report = analyzeTrackPcm([clipped], sr);
    const issues = runDiagnostics(report);

    expect(report.amplitude.clippedSampleCount).toBeGreaterThan(100);
    expect(report.amplitude.clippedRegions.length).toBeGreaterThan(0);
    expect(issues.some((i) => i.category === 'clipping_headroom')).toBe(true);
  });

  it('detects sub-sonic rumble + DC offset, low-mid mud, and 7.5 kHz harshness', () => {
    const sr = 44100;

    // 1. Sub-sonic 32 Hz + DC offset
    const rumble = generateDcOffsetSine(sr, 2.0, 32, 0.45, 0.08);
    const rumbleIssues = runDiagnostics(analyzeTrackPcm([rumble], sr));
    expect(rumbleIssues.some((i) => i.category === 'sub_sonic_rumble')).toBe(true);

    // 2. Low-mid buildup (280 Hz strong + 1 kHz modest)
    const mud = mixChannels(generateSine(sr, 2.0, 280, 0.55), generateSine(sr, 2.0, 1000, 0.15));
    const mudReport = analyzeTrackPcm([mud], sr);
    expect(mudReport.spectral.midBuildupDb).toBeGreaterThan(3.5);
    expect(runDiagnostics(mudReport).some((i) => i.category === 'low_mid_buildup')).toBe(true);

    // 3. High-freq sibilance (7.5 kHz narrow peak + 1 kHz modest)
    const harsh = mixChannels(generateSine(sr, 2.0, 1000, 0.12), generateSine(sr, 2.0, 7500, 0.4));
    const harshReport = analyzeTrackPcm([harsh], sr);
    expect(harshReport.spectral.harshnessDb).toBeGreaterThan(1.5);
    expect(runDiagnostics(harshReport).some((i) => i.category === 'high_freq_harshness')).toBe(true);
  });

  it('detects out-of-phase sub-bass and L/R channel imbalance in stereo', () => {
    const sr = 44100;
    const subL = generateSine(sr, 2.0, 80, 0.5);
    const subR = subL.map((v) => -v);
    const phaseReport = analyzeTrackPcm([subL, subR], sr);
    expect(phaseReport.stereo?.subBassCorrelation).toBeLessThan(-0.9);
    expect(runDiagnostics(phaseReport).some((i) => i.category === 'sub_bass_phase')).toBe(true);

    const left = generateSine(sr, 2.0, 1000, 0.6);
    const right = generateSine(sr, 2.0, 1000, 0.3);
    const imbReport = analyzeTrackPcm([left, right], sr, { segmentIntervalSec: 1, fftSize: 4096 });
    expect(imbReport.stereo?.channelImbalanceDb).toBeCloseTo(6.02, 1);
    expect(runDiagnostics(imbReport).some((i) => i.category === 'channel_imbalance')).toBe(true);
  });

  it('respects configurable segment interval (1s vs 2s)', () => {
    const sr = 44100;
    const sig = generateSine(sr, 4.0, 440, 0.4);
    const r1 = analyzeTrackPcm([sig], sr, { segmentIntervalSec: 1, fftSize: 4096 });
    const r2 = analyzeTrackPcm([sig], sr, { segmentIntervalSec: 2, fftSize: 4096 });
    expect(r1.segments.length).toBe(4);
    expect(r2.segments.length).toBe(2);
  });
});
