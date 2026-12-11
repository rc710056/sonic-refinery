export type WavBitDepth = 16 | 24 | 32;

/**
 * Triangular Probability Density Function (TPDF) dither generator
 * to eliminate harmonic quantization distortion during 16-bit/24-bit export.
 */
function nextTpdfNoise(state: { seed: number }): number {
  state.seed = (1664525 * state.seed + 1013904223) >>> 0;
  const r1 = state.seed / 0xffffffff;
  state.seed = (1664525 * state.seed + 1013904223) >>> 0;
  const r2 = state.seed / 0xffffffff;
  return r1 - r2; // range [-1, +1] triangular PDF
}

export function encodeWavBuffer(
  channels: readonly Float32Array[],
  sampleRate: number,
  bitDepth: WavBitDepth = 16,
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const numSamples = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth === 32 ? 4 : bitDepth === 24 ? 3 : 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM / IEEE fmt chunk size
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true); // 1 = PCM, 3 = IEEE float
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  const ditherState = { seed: 20261130 };
  let offset = 44;

  if (bitDepth === 32) {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const s = Math.max(-1, Math.min(1, channels[ch][i]));
        view.setFloat32(offset, Number.isFinite(s) ? s : 0, true);
        offset += 4;
      }
    }
  } else if (bitDepth === 24) {
    const scale = 8388607; // 2^23 - 1
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const raw = channels[ch][i];
        const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
        const val = Math.max(
          -8388608,
          Math.min(8388607, Math.round(clamped * scale + nextTpdfNoise(ditherState) * 0.5)),
        );
        const u = val < 0 ? val + 0x1000000 : val;
        view.setUint8(offset, u & 0xff);
        view.setUint8(offset + 1, (u >> 8) & 0xff);
        view.setUint8(offset + 2, (u >> 16) & 0xff);
        offset += 3;
      }
    }
  } else {
    const scale = 32767;
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const raw = channels[ch][i];
        const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
        const int16 = Math.max(
          -32768,
          Math.min(32767, Math.round(clamped * scale + nextTpdfNoise(ditherState) * 0.5)),
        );
        view.setInt16(offset, int16, true);
        offset += 2;
      }
    }
  }

  return new Uint8Array(buffer);
}
