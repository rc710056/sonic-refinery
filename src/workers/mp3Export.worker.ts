import { Mp3Encoder } from '@breezystack/lamejs';

interface Mp3WorkerRequest {
  channels: Float32Array[];
  sampleRate: number;
  kbps: number;
}

type Mp3WorkerResponse =
  | { type: 'progress'; percent: number }
  | { type: 'complete'; bytes: ArrayBuffer };

function floatToInt16(src: Float32Array): Int16Array {
  const out = new Int16Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const raw = src[i];
    const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

self.onmessage = (event: MessageEvent<Mp3WorkerRequest>) => {
  const { channels, sampleRate, kbps } = event.data;
  const numChannels = Math.min(2, Math.max(1, channels.length));
  const length = channels[0]?.length ?? 0;

  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
  const left16 = floatToInt16(channels[0] ?? new Float32Array(0));
  const right16 = numChannels === 2 ? floatToInt16(channels[1]) : undefined;

  const chunks: Uint8Array[] = [];
  const blockSize = 1152;

  for (let i = 0; i < length; i += blockSize) {
    const lSlice = left16.subarray(i, i + blockSize);
    const rSlice = right16?.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(lSlice, rSlice);
    if (encoded.length > 0) {
      chunks.push(new Uint8Array(encoded));
    }
    if (i % (blockSize * 40) === 0 && length > 0) {
      const prog: Mp3WorkerResponse = {
        type: 'progress',
        percent: Math.round((i / length) * 95),
      };
      self.postMessage(prog);
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    chunks.push(new Uint8Array(tail));
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const done: Mp3WorkerResponse = { type: 'complete', bytes: merged.buffer };
  self.postMessage(done, { transfer: [merged.buffer] });
};
