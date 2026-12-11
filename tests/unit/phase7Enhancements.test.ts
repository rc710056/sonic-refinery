import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { runDiagnostics } from '../../src/diagnostics/diagnosticEngine.ts';
import { buildCleanNeutralPreset } from '../../src/dsp/adaptiveEngine.ts';
import { processOfflineChain } from '../../src/dsp/chainProcessor.ts';
import { encodeWavBuffer } from '../../src/export/wavEncoder.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSine, mixChannels } from '../signals.ts';

describe('Phase 7: AI De-Artifact Neutral Mastering & 24-bit Export', () => {
  it('populates 48 log-spaced spectrum curve bins and trims excess bass/treble in Clean Neutral mode', () => {
    const sr = 44100;
    const heavyBass = generateSine(sr, 2.0, 90, 0.55);
    const refMid = generateSine(sr, 2.0, 1000, 0.12);
    const brightFizz = generateSine(sr, 2.0, 12000, 0.25);
    const mix = mixChannels(mixChannels(heavyBass, refMid), brightFizz);

    const before = analyzeTrackPcm([mix], sr);
    expect(before.spectral.spectrumCurveDb.length).toBe(48);

    const issues = runDiagnostics(before);
    const preset = buildCleanNeutralPreset(before, issues);

    // Zero positive bass or treble boosts
    expect(preset.chain.parametricEq.bands[0].gainDb).toBeLessThan(0);
    expect(preset.chain.parametricEq.bands[3].gainDb).toBeLessThanOrEqual(0);
    expect(preset.chain.highPass.enabled).toBe(true);
    expect(preset.chain.lowPass.enabled).toBe(true);
    expect(preset.chain.deEsser.enabled).toBe(true);
    expect(preset.chain.compressor.enabled).toBe(false);
  });

  it('transient shaper restores onset punch on a sustained-plus-burst waveform', () => {
    const sr = 44100;
    const tone = generateSine(sr, 1.0, 500, 0.25);
    // Inject transient onset burst at 0.3s
    for (let i = Math.round(sr * 0.3); i < Math.round(sr * 0.31); i++) {
      tone[i] *= 2.0;
    }

    const cfg = createDefaultDspChain();
    cfg.transientShaper = {
      enabled: true,
      attackBoost: 0.5,
      sustainTrim: -0.2,
      highAirProtect: true,
    };
    const [out] = processOfflineChain([tone], sr, cfg);

    let peakIn = 0;
    let peakOut = 0;
    for (let i = Math.round(sr * 0.3); i < Math.round(sr * 0.31); i++) {
      peakIn = Math.max(peakIn, Math.abs(tone[i]));
      peakOut = Math.max(peakOut, Math.abs(out[i]));
    }
    expect(peakOut).toBeGreaterThan(peakIn * 1.1);
  });

  it('encodes 24-bit PCM WAV cleanly with accurate little-endian bytes', () => {
    const sr = 48000;
    const sig = generateSine(sr, 0.1, 440, 0.5);
    const wav24 = encodeWavBuffer([sig], sr, 24);
    const view = new DataView(wav24.buffer);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(34, true)).toBe(24);
    expect(wav24.byteLength).toBe(44 + sig.length * 3);
  });
});
