import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { detectProcessingDegradation } from '../../src/dsp/degradationDetector.ts';
import { computeChainEqResponseDb } from '../../src/dsp/eqResponse.ts';
import { buildMasteringProfile } from '../../src/dsp/masteringProfiles.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSine, mixChannels } from '../signals.ts';

function measureRmsDb(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return 10 * Math.log10(Math.max(1e-12, sum / buf.length));
}

describe('Phase 9 Upgrade: Dynamic EQ, Analog Color, EQ Response, Mono Compat & Degradation Guard', () => {
  it('computes exact biquad EQ transfer response matching bell cut & HPF roll-off', () => {
    const sr = 44100;
    const cfg = createDefaultDspChain();
    cfg.highPass = { enabled: true, frequencyHz: 80 };
    cfg.parametricEq.enabled = true;
    cfg.parametricEq.bands[1] = {
      ...cfg.parametricEq.bands[1],
      enabled: true,
      frequencyHz: 300,
      gainDb: -4.0,
      q: 1.5,
    };

    const curve = computeChainEqResponseDb(cfg, sr, 48);
    expect(curve.length).toBe(48);
    // 20 Hz (index 0) strongly attenuated by 80 Hz HPF
    expect(curve[0]).toBeLessThan(-18);
    // Mid-highs (~4 kHz, near bin 36) essentially flat near 0 dB
    expect(Math.abs(curve[36])).toBeLessThan(0.3);
  });

  it('dynamic EQ attenuates loud mud/harshness bursts above threshold while leaving quiet signal untouched', () => {
    const sr = 44100;
    const loudMud = generateSine(sr, 0.5, 290, 0.5); // ~-9 dBFS
    const quietMud = generateSine(sr, 0.5, 290, 0.02); // ~-37 dBFS

    const cfg = createDefaultDspChain();
    cfg.dynamicEq = {
      enabled: true,
      mudFreqHz: 290,
      mudThresholdDb: -20,
      mudMaxCutDb: 4.5,
      harshFreqHz: 3400,
      harshThresholdDb: -18,
      harshMaxCutDb: 3.0,
    };

    const [loudOut] = processOfflineChain([loudMud], sr, cfg);
    const [quietOut] = processOfflineChain([quietMud], sr, cfg);

    expect(measureRmsDb(loudMud) - measureRmsDb(loudOut)).toBeGreaterThan(2.0);
    expect(Math.abs(measureRmsDb(quietMud) - measureRmsDb(quietOut))).toBeLessThan(0.2);
  });

  it('optional analog color remains off by default and stays clip-free when enabled', () => {
    const sr = 44100;
    const base = createDefaultDspChain();
    expect(base.analogColor.enabled).toBe(false);

    const tone = generateSine(sr, 0.5, 440, 0.6);
    const cfg = createDefaultDspChain();
    cfg.analogColor = { enabled: true, drive: 0.25, warmthDb: 1.0, brightnessDb: 0.5 };
    const [out] = processOfflineChain([tone], sr, cfg);
    const post = analyzeTrackPcm([out], sr);
    expect(post.amplitude.clippedSampleCount).toBe(0);
    expect(post.amplitude.samplePeakDb).toBeLessThanOrEqual(-0.98);
  });

  it('measures mono compatibility loss and detects processing degradation', () => {
    const sr = 44100;
    const subL = generateSine(sr, 1.0, 120, 0.5);
    const subR = subL.map((v) => -v);
    const monoReport = analyzeTrackPcm([subL, subR], sr);
    expect(monoReport.stereo?.monoCompatible).toBe(false);
    expect(monoReport.stereo?.monoCompatibilityLossDb).toBeGreaterThan(6);

    const clean = analyzeTrackPcm([generateSine(sr, 1.0, 1000, 0.5)], sr);
    const degraded = analyzeTrackPcm([generateSine(sr, 1.0, 1000, 1.0)], sr);
    const warnings = detectProcessingDegradation(clean, degraded);
    expect(warnings.some((w) => w.id === 'deg-clipping')).toBe(true);
  });

  it('builds Cinematic profile without forcing compressor and Vocal Clarity with dynamic EQ', () => {
    const sr = 44100;
    const mix = mixChannels(generateSine(sr, 2.0, 290, 0.45), generateSine(sr, 2.0, 2600, 0.25));
    const report = analyzeTrackPcm([mix, mix], sr);
    const issues = runDiagnostics(report);

    const cinematic = buildMasteringProfile('cinematic', report, issues);
    expect(cinematic.chain.compressor.enabled).toBe(false);

    const vocal = buildMasteringProfile('vocal_clarity', report, issues);
    expect(vocal.chain.dynamicEq.enabled).toBe(true);
    expect(vocal.chain.deEsser.enabled).toBe(true);
  });
});
