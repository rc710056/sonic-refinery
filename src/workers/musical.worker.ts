import { analyzeMusicalDescriptorsSync } from '../analysis/musicalExtractor.ts';

interface MusicalWorkerMessage {
  channels: Float32Array[];
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<MusicalWorkerMessage>) => {
  try {
    const { channels, sampleRate } = event.data;
    const report = analyzeMusicalDescriptorsSync(channels, sampleRate);
    self.postMessage({ type: 'complete', report });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
