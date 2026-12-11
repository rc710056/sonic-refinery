import { describe, expect, it } from 'vitest';
import { detectFormatFromHeader } from '../../src/audio/importValidator.ts';
import { encodeWavBuffer } from '../../src/export/wavEncoder.ts';
import { generateSine } from '../signals.ts';

describe('Phase 5: Export Encoders', () => {
  it('encodes valid 16-bit and 32-bit RIFF/WAVE files with accurate headers and sample values', () => {
    const sr = 48000;
    const left = generateSine(sr, 0.25, 440, 0.5);
    const right = generateSine(sr, 0.25, 880, 0.25);

    const wav16 = encodeWavBuffer([left, right], sr, 16);
    expect(detectFormatFromHeader(wav16.subarray(0, 16))).toBe('wav');
    const view16 = new DataView(wav16.buffer);
    expect(view16.getUint16(20, true)).toBe(1); // PCM
    expect(view16.getUint16(22, true)).toBe(2); // channels
    expect(view16.getUint32(24, true)).toBe(sr);
    expect(view16.getUint16(34, true)).toBe(16);
    expect(view16.getUint32(40, true)).toBe(left.length * 2 * 2);

    // Check sample round-trip accuracy at sample index 25
    const decodedL16 = view16.getInt16(44 + 25 * 4, true) / 0x8000;
    expect(decodedL16).toBeCloseTo(left[25], 3);

    const wav32 = encodeWavBuffer([left], 44100, 32);
    expect(detectFormatFromHeader(wav32.subarray(0, 16))).toBe('wav');
    const view32 = new DataView(wav32.buffer);
    expect(view32.getUint16(20, true)).toBe(3); // IEEE float
    expect(view32.getUint16(22, true)).toBe(1); // mono
    expect(view32.getUint32(24, true)).toBe(44100);
    expect(view32.getUint16(34, true)).toBe(32);
    const decodedF32 = view32.getFloat32(44 + 25 * 4, true);
    expect(decodedF32).toBeCloseTo(left[25], 5);
  });
});
