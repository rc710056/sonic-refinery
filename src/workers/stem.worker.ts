import { separateStemsHpss } from '../stems/hpssSplitter.ts';

interface StemWorkerRequest {
  channels: Float32Array[];
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<StemWorkerRequest>) => {
  try {
    const { channels, sampleRate } = event.data;
    const stems = separateStemsHpss(channels, sampleRate, (pct) => {
      self.postMessage({ type: 'progress', percent: pct });
    });

    const transfers = [
      ...stems.vocals.map((c) => c.buffer),
      ...stems.drums.map((c) => c.buffer),
      ...stems.bass.map((c) => c.buffer),
      ...stems.other.map((c) => c.buffer),
    ].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);

    self.postMessage({ type: 'complete', stems }, { transfer: transfers });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
