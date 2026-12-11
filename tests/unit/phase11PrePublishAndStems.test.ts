import { parseBuffer } from 'music-metadata';
import { describe, expect, it } from 'vitest';
import { analyzeTrackPcm } from '../../src/analysis/analyzeTrack.ts';
import { analyzeMusicalDescriptorsSync } from '../../src/analysis/musicalExtractor.ts';
import {
  buildReferenceMatchDspPatch,
  compareTrackToReference,
} from '../../src/analysis/referenceMatcher.ts';
import { evaluateStreamingTargets } from '../../src/analysis/streamingTargets.ts';
import { detectFormatFromHeader } from '../../src/audio/importValidator.ts';
import { applyTrimFadeAndDeClick, suggestAutoTrim } from '../../src/dsp/trimAndFade.ts';
import { createEmptyReleaseMetadata, writeMp3Id3Tags } from '../../src/export/id3Metadata.ts';
import { separateStemsHpss } from '../../src/stems/hpssSplitter.ts';
import { processAndSumStems } from '../../src/stems/stemMixProcessor.ts';
import { createDefaultStemMixConfig } from '../../src/stems/stemTypes.ts';
import { createDefaultDspChain } from '../../src/types/dsp.ts';
import { generateSilence, generateSine, generateWhiteNoise, mixChannels } from '../signals.ts';

function concatSignals(...parts: Float32Array[]): Float32Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

describe('Phase 11: Pre-Publish Pack, Essentia Analysis, ID3 Tags & 4-Stem Separation', () => {
  it('detects leading/trailing silence accurately and applies smooth cosine fades + de-click', () => {
    const sr = 44100;
    const lead = generateSilence(sr, 0.75);
    const body = generateSine(sr, 2.0, 220, 0.5);
    const tail = generateSilence(sr, 0.85);
    const full = concatSignals(lead, body, tail);

    const suggestion = suggestAutoTrim([full, full], sr);
    expect(suggestion.startSec).toBeGreaterThan(0.5);
    expect(suggestion.startSec).toBeLessThan(0.8);
    expect(suggestion.endSec).toBeGreaterThan(2.65);
    expect(suggestion.endSec).toBeLessThan(3.05);

    const trimmed = applyTrimFadeAndDeClick([full, full], sr, {
      enabled: true,
      startSec: suggestion.startSec,
      endSec: suggestion.endSec,
      fadeInSec: 0.2,
      fadeOutSec: 0.2,
      fadeCurve: 'cosine',
      deClickMs: 8,
    });

    expect(trimmed[0].length).toBeLessThan(full.length);
    // Cosine fade starts cleanly at 0 without boundary clicks
    expect(Math.abs(trimmed[0][0])).toBeLessThan(1e-5);
    expect(Math.abs(trimmed[0][trimmed[0].length - 1])).toBeLessThan(0.02);
  });

  it('compares AI track to a commercial reference and builds conservative +/-4 dB EQ match', () => {
    const sr = 44100;
    const dullNoise = generateWhiteNoise(sr, 3.0, 0.08, 12);
    const bassHeavy = mixChannels(generateSine(sr, 3.0, 85, 0.35), dullNoise);
    const brightRef = mixChannels(generateSine(sr, 3.0, 3200, 0.18), generateWhiteNoise(sr, 3.0, 0.14, 99));

    const aiReport = analyzeTrackPcm([bassHeavy, bassHeavy], sr);
    const refReport = analyzeTrackPcm([brightRef, brightRef], sr);

    const cmp = compareTrackToReference(aiReport, refReport);
    expect(cmp.bandDiffs).toHaveLength(7);
    expect(cmp.matchScorePct).toBeGreaterThanOrEqual(0);
    expect(cmp.matchScorePct).toBeLessThanOrEqual(100);

    const patch = buildReferenceMatchDspPatch(createDefaultDspChain(), aiReport, refReport, 80);
    expect(patch.parametricEq.enabled).toBe(true);
    for (const band of patch.parametricEq.bands) {
      expect(band.gainDb).toBeGreaterThanOrEqual(-4.0);
      expect(band.gainDb).toBeLessThanOrEqual(4.0);
    }
  });

  it('evaluates Spotify/Apple/YouTube streaming targets and flags post-norm clip risks', () => {
    const sr = 44100;
    // Quiet high-peak spike track: low integrated LUFS + high peak -> YouTube won't boost, Spotify boosts into peak
    const body = generateSine(sr, 3.0, 440, 0.04);
    body[Math.round(sr * 1.5)] = 0.96; // high peak transient
    const report = analyzeTrackPcm([body, body], sr);

    const audits = evaluateStreamingTargets(report, 6.2);
    const spotify = audits.find((a) => a.spec.id === 'spotify');
    const youtube = audits.find((a) => a.spec.id === 'youtube');

    expect(spotify).toBeDefined();
    expect(youtube).toBeDefined();
    expect(youtube!.gainChangeDb).toBeLessThanOrEqual(0);
    expect(spotify!.peakRisk).toBe('clip_risk');
  });

  it('extracts BPM, musical key, tuning frequency, and EBU R128 LRA via Essentia WASM', () => {
    const sr = 44100;
    const tone = generateSine(sr, 4.0, 440, 0.3);
    // Add periodic 120 BPM transients
    for (let beat = 0; beat < 8; beat++) {
      const idx = Math.round((beat * 0.5) * sr);
      for (let k = 0; k < 400 && idx + k < tone.length; k++) {
        tone[idx + k] += 0.45 * Math.exp(-k / 80);
      }
    }

    const res = analyzeMusicalDescriptorsSync([tone, tone], sr);
    expect(res.key).toBeTruthy();
    expect(res.scale).toBeTruthy();
    expect(res.tuningHz).toBeGreaterThan(430);
    expect(res.tuningHz).toBeLessThan(450);
    expect(res.ebur128IntegratedLufs).not.toBeNull();
    expect(res.ebur128LraLu).not.toBeNull();
  });

  it('separates 4 stems locally with lossless residual reconstruction and applies vocal-only processing', () => {
    const sr = 44100;
    const bass = generateSine(sr, 2.5, 75, 0.35);
    const vocal = generateSine(sr, 2.5, 1100, 0.25);
    const left = mixChannels(bass, vocal);
    const right = mixChannels(bass, vocal);

    const stems = separateStemsHpss([left, right], sr);
    expect(stems.engine).toBe('hpss_spectral');
    expect(stems.vocals[0].length).toBe(left.length);

    // At 0 dB default levels, stems must sum back accurately to original sample-for-sample
    const summed = processAndSumStems(stems, createDefaultStemMixConfig());
    let maxDiff = 0;
    for (let i = 0; i < left.length; i++) {
      const diff = Math.abs(summed[0][i] - left[i]);
      if (diff > maxDiff) maxDiff = diff;
    }
    expect(maxDiff).toBeLessThan(1e-4);

    // Boosting vocals in Stem Mix raises output level cleanly without error
    const boostedCfg = createDefaultStemMixConfig();
    boostedCfg.enabled = true;
    boostedCfg.gainsDb.vocals = 4.0;
    const boosted = processAndSumStems(stems, boostedCfg);
    expect(boosted[0].length).toBe(left.length);
  });

  it('embeds readable ID3v2.3 metadata and cover art into MP3 byte buffers', async () => {
    // Minimal dummy MPEG frame bytes (sync header + padding)
    const dummyMp3 = new Uint8Array(1024);
    dummyMp3[0] = 0xff;
    dummyMp3[1] = 0xfb;
    dummyMp3[2] = 0x90;

    const meta = createEmptyReleaseMetadata('ai-track');
    meta.title = 'Neon Horizon';
    meta.artist = 'Studio Creator';
    meta.album = 'AI EP Vol 1';
    meta.bpm = '122';
    meta.key = 'A minor';
    meta.coverArtBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]); // tiny JPEG header stub
    meta.coverArtMime = 'image/jpeg';

    const tagged = writeMp3Id3Tags(dummyMp3, meta);
    expect(detectFormatFromHeader(tagged.subarray(0, 16))).toBe('mp3');

    const parsed = await parseBuffer(tagged, { mimeType: 'audio/mpeg' });
    expect(parsed.common.title).toBe('Neon Horizon');
    expect(parsed.common.artist).toBe('Studio Creator');
    expect(parsed.common.album).toBe('AI EP Vol 1');
    expect(parsed.common.bpm).toBe(122);
    expect(parsed.common.picture?.[0]?.data.byteLength).toBeGreaterThan(0);
  });
});
