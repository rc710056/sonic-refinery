import { describe, expect, it } from 'vitest';
import { bufferRegistry } from '../../src/audio/bufferRegistry.ts';
import {
  detectFormatFromHeader,
  MAX_FILE_SIZE_BYTES,
  validateAudioFileMeta,
  validateDecodedAudio,
} from '../../src/audio/importValidator.ts';
import { computeWaveformMipmap, selectMipLevel } from '../../src/audio/waveformMipmap.ts';
import { computePlaybackCursor, resolvePlaybackBounds } from '../../src/playback/transportClock.ts';
import { encodeTestWav16, generateSilence, generateSine } from '../signals.ts';

describe('Phase 1: Import Validation', () => {
  it('detects WAV, FLAC, and MP3 headers accurately', () => {
    const wavBytes = encodeTestWav16([generateSine(44100, 0.1, 440, 0.5)], 44100);
    expect(detectFormatFromHeader(wavBytes.subarray(0, 16))).toBe('wav');

    const flacHeader = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0x00, 0x00, 0x00, 0x22]);
    expect(detectFormatFromHeader(flacHeader)).toBe('flac');

    const id3Mp3Header = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
    expect(detectFormatFromHeader(id3Mp3Header)).toBe('mp3');

    const syncMp3Header = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
    expect(detectFormatFromHeader(syncMp3Header)).toBe('mp3');

    const bogus = new Uint8Array([0x50, 0x4b, 0x03, 0x04]); // ZIP
    expect(detectFormatFromHeader(bogus)).toBeNull();
  });

  it('rejects empty, oversized, mismatched, or corrupted files', () => {
    const wavHeader = encodeTestWav16([generateSine(44100, 0.1, 440)], 44100).subarray(0, 16);

    expect(validateAudioFileMeta('empty.wav', 0, 'audio/wav', wavHeader).valid).toBe(false);
    expect(
      validateAudioFileMeta('huge.wav', MAX_FILE_SIZE_BYTES + 1, 'audio/wav', wavHeader).valid,
    ).toBe(false);
    expect(validateAudioFileMeta('fake.mp3', 4096, 'audio/mpeg', wavHeader).valid).toBe(false);
    expect(
      validateAudioFileMeta('corrupt.wav', 4096, 'audio/wav', new Uint8Array([1, 2, 3, 4])).valid,
    ).toBe(false);
    expect(validateAudioFileMeta('ok.wav', 4096, 'audio/wav', wavHeader).valid).toBe(true);
  });

  it('validates decoded duration, channel count, and sample rate boundaries', () => {
    expect(validateDecodedAudio(0.01, 44100, 2, 441).valid).toBe(false);
    expect(validateDecodedAudio(2, 44100, 0, 88200).valid).toBe(false);
    expect(validateDecodedAudio(2, 44100, 1, 88200).valid).toBe(true);
    expect(validateDecodedAudio(2, 96000, 2, 192000).valid).toBe(true);
  });
});

describe('Phase 1: Waveform Mipmap & Buffer Immutability', () => {
  it('computes accurate min/max mipmap levels for sine, stereo, and silent audio', () => {
    const sr = 44100;
    const left = generateSine(sr, 1.0, 220, 0.75);
    const right = generateSilence(sr, 1.0);
    const mipmap = computeWaveformMipmap([left, right], sr);

    expect(mipmap.channelCount).toBe(2);
    expect(mipmap.levels.length).toBe(3);

    const fine = selectMipLevel(mipmap, 80);
    expect(fine.bucketSize).toBe(64);
    // Right channel is silent -> all min/max must be 0
    for (let i = 0; i < fine.channels[1].length; i++) {
      expect(fine.channels[1][i]).toBe(0);
    }
    // Left channel peak should be close to ±0.75
    let maxPeak = 0;
    for (let i = 1; i < fine.channels[0].length; i += 2) {
      maxPeak = Math.max(maxPeak, fine.channels[0][i]);
    }
    expect(maxPeak).toBeGreaterThan(0.73);
    expect(maxPeak).toBeLessThanOrEqual(0.751);
  });

  it('preserves original PCM buffer even if input array is mutated externally', () => {
    const src = generateSine(44100, 0.2, 440, 0.5);
    const expectedFirst = src[10];
    bufferRegistry.setOriginal(
      {
        id: 'test-1',
        fileName: 'sine.wav',
        format: 'wav',
        fileSizeBytes: 1000,
        durationSec: 0.2,
        sampleRate: 44100,
        channelCount: 1,
        lengthSamples: src.length,
        estimatedPcmBytes: src.byteLength,
        warnings: [],
      },
      [src],
    );

    src[10] = -0.999; // Mutate caller's array
    const stored = bufferRegistry.getOriginal();
    expect(stored).not.toBeNull();
    expect(stored!.channels[0][10]).toBeCloseTo(expectedFirst, 6);
    bufferRegistry.clearAll();
  });
});

describe('Phase 1: Transport Clock & Segment Bounds', () => {
  it('resolves selection bounds and computes linear & looped playback cursors', () => {
    const bounds = resolvePlaybackBounds(10, { startSec: 2, endSec: 4 }, true);
    expect(bounds).toEqual({ startSec: 2, endSec: 4, loop: true });

    const looped = computePlaybackCursor(2, 100, 102.5, bounds);
    expect(looped.finished).toBe(false);
    expect(looped.timeSec).toBeCloseTo(2.5, 5);

    const fullBounds = resolvePlaybackBounds(5, null, false);
    const ended = computePlaybackCursor(1, 50, 55, fullBounds);
    expect(ended.finished).toBe(true);
    expect(ended.timeSec).toBe(5);
  });
});
