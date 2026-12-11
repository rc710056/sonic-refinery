export function generateSine(
  sampleRate: number,
  durationSec: number,
  freqHz: number,
  amplitude = 0.5,
): Float32Array {
  const length = Math.round(sampleRate * durationSec);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

export function generateClippedSine(
  sampleRate: number,
  durationSec: number,
  freqHz: number,
  driveGain = 2.0,
): Float32Array {
  const length = Math.round(sampleRate * durationSec);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const raw = driveGain * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    out[i] = Math.max(-1, Math.min(1, raw));
  }
  return out;
}

export function generateSilence(sampleRate: number, durationSec: number): Float32Array {
  return new Float32Array(Math.round(sampleRate * durationSec));
}

export function generateDcOffsetSine(
  sampleRate: number,
  durationSec: number,
  freqHz: number,
  amplitude = 0.4,
  dcOffset = 0.15,
): Float32Array {
  const out = generateSine(sampleRate, durationSec, freqHz, amplitude);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(-1, Math.min(1, out[i] + dcOffset));
  }
  return out;
}

export function mixChannels(a: Float32Array, b: Float32Array): Float32Array {
  const len = Math.min(a.length, b.length);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = a[i] + b[i];
  }
  return out;
}

/** Deterministic PRNG noise for reproducible DSP/analysis tests */
export function generateWhiteNoise(
  sampleRate: number,
  durationSec: number,
  amplitude = 0.25,
  seed = 1337,
): Float32Array {
  const length = Math.round(sampleRate * durationSec);
  const out = new Float32Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const u = (state / 0xffffffff) * 2 - 1;
    out[i] = u * amplitude;
  }
  return out;
}

export function encodeTestWav16(channels: Float32Array[], sampleRate: number): Uint8Array {
  const numChannels = channels.length;
  const numSamples = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      const int16 = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}
