import { computeWaveformMipmap } from '../audio/waveformMipmap.ts';

interface MipmapRequest {
  channels: Float32Array[];
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<MipmapRequest>) => {
  const { channels, sampleRate } = event.data;
  const mipmap = computeWaveformMipmap(channels, sampleRate);
  const transferList: ArrayBuffer[] = [];
  for (const level of mipmap.levels) {
    for (const ch of level.channels) {
      if (ch.buffer instanceof ArrayBuffer) {
        transferList.push(ch.buffer);
      }
    }
  }
  self.postMessage(mipmap, { transfer: transferList });
};
