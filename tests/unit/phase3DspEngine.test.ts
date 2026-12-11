import { describe, expect, it } from 'vitest';
import { analyzeAmplitude } from '../../src/analysis/metrics.ts';
import { analyzeStereoRange } from '../../src/analysis/stereo.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSine, mixChannels } from '../signals.ts';

function measureRmsDb(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return 10 * Math.log10(Math.max(1e-12, sum / buf.length));
}

describe('Phase 3: DSP Processing Engine', () => {
  it('high-pass and low-pass filters attenuate target bands without harming passband', () => {
    const sr = 44100;
    const sub30 = generateSine(sr, 1.0, 30, 0.5);
    const mid1k = generateSine(sr, 1.0, 1000, 0.5);
    const hi15k = generateSine(sr, 1.0, 15000, 0.5);

    const cfg = createDefaultDspChain();
    cfg.highPass = { enabled: true, frequencyHz: 80 };
    cfg.lowPass = { enabled: true, frequencyHz: 6000 };

    const [subOut] = processOfflineChain([sub30], sr, cfg);
    const [midOut] = processOfflineChain([mid1k], sr, cfg);
    const [hiOut] = processOfflineChain([hi15k], sr, cfg);

    expect(measureRmsDb(sub30) - measureRmsDb(subOut)).toBeGreaterThan(12);
    expect(Math.abs(measureRmsDb(mid1k) - measureRmsDb(midOut))).toBeLessThan(0.5);
    expect(measureRmsDb(hi15k) - measureRmsDb(hiOut)).toBeGreaterThan(12);
  });

  it('parametric EQ cuts 300 Hz mud while leaving 2 kHz untouched', () => {
    const sr = 44100;
    const lowMid = generateSine(sr, 1.0, 300, 0.5);
    const ref2k = generateSine(sr, 1.0, 2000, 0.5);

    const cfg = createDefaultDspChain();
    cfg.parametricEq.enabled = true;
    cfg.parametricEq.bands[1] = {
      ...cfg.parametricEq.bands[1],
      frequencyHz: 300,
      gainDb: -4.0,
      q: 1.5,
    };

    const [lowOut] = processOfflineChain([lowMid], sr, cfg);
    const [refOut] = processOfflineChain([ref2k], sr, cfg);

    expect(measureRmsDb(lowMid) - measureRmsDb(lowOut)).toBeGreaterThan(3.2);
    expect(Math.abs(measureRmsDb(ref2k) - measureRmsDb(refOut))).toBeLessThan(0.3);
  });

  it('split-band de-esser attenuates loud 7 kHz burst while preserving 400 Hz tone', () => {
    const sr = 44100;
    const sibilant = generateSine(sr, 0.5, 7000, 0.6);
    const body = generateSine(sr, 0.5, 400, 0.4);

    const cfg = createDefaultDspChain();
    cfg.deEsser = { enabled: true, frequencyHz: 7000, thresholdDb: -24, maxReductionDb: 6 };

    const [sibOut] = processOfflineChain([sibilant], sr, cfg);
    const [bodyOut] = processOfflineChain([body], sr, cfg);

    expect(measureRmsDb(sibilant) - measureRmsDb(sibOut)).toBeGreaterThan(2.5);
    expect(Math.abs(measureRmsDb(body) - measureRmsDb(bodyOut))).toBeLessThan(0.4);
  });

  it('bass-mono crossover restores phase correlation on wide quadrature 70 Hz sub-bass', () => {
    const sr = 44100;
    const subL = generateSine(sr, 1.0, 70, 0.4);
    // 90-degree phase-shifted R channel -> ~0.0 correlation (wide/unfocused sub-bass)
    const subR = new Float32Array(subL.length);
    for (let i = 0; i < subR.length; i++) {
      subR[i] = 0.4 * Math.cos((2 * Math.PI * 70 * i) / sr);
    }
    const hi = generateSine(sr, 1.0, 2000, 0.25);
    const L = mixChannels(subL, hi);
    const R = mixChannels(subR, hi);

    const beforeStereo = analyzeStereoRange(L, R, sr, 0, L.length, true);
    expect(Math.abs(beforeStereo.subBassCorrelation)).toBeLessThan(0.15);

    const cfg = createDefaultDspChain();
    cfg.stereoWidth = { enabled: true, width: 1.0, bassMonoEnabled: true, bassMonoHz: 160 };
    const [outL, outR] = processOfflineChain([L, R], sr, cfg);

    const afterStereo = analyzeStereoRange(outL, outR, sr, 0, outL.length, true);
    expect(afterStereo.subBassCorrelation).toBeGreaterThan(0.95);
  });

  it('stereo balance recenters L/R energy asymmetry', () => {
    const sr = 44100;
    const L = generateSine(sr, 0.8, 1000, 0.6);
    const R = generateSine(sr, 0.8, 1000, 0.3);
    const before = analyzeStereoRange(L, R, sr, 0, L.length, false);
    expect(before.channelImbalanceDb).toBeCloseTo(6.02, 1);

    const cfg = createDefaultDspChain();
    cfg.stereoBalance = { enabled: true, balanceDb: 6.0 };
    const [outL, outR] = processOfflineChain([L, R], sr, cfg);
    const after = analyzeStereoRange(outL, outR, sr, 0, outL.length, false);
    expect(Math.abs(after.channelImbalanceDb)).toBeLessThan(0.2);
  });

  it('safety lookahead limiter prevents output clipping on hot +10 dB gain boosts and preserves source', () => {
    const sr = 44100;
    const src = generateSine(sr, 0.5, 440, 0.8);
    const snapshot = new Float32Array(src);

    const cfg = createDefaultDspChain();
    cfg.inputTrim = { enabled: true, gainDb: 6, removeDc: false };
    cfg.parametricEq.enabled = true;
    cfg.parametricEq.bands[1].gainDb = 4;
    cfg.limiter = { enabled: true, ceilingDb: -1.0, releaseMs: 50 };

    const [out] = processOfflineChain([src], sr, cfg);
    const amp = analyzeAmplitude([out], sr);

    expect(amp.samplePeakDb).toBeLessThanOrEqual(-0.98);
    expect(amp.clippedSampleCount).toBe(0);
    // Original buffer untouched
    expect(src).toEqual(snapshot);
  });
});
