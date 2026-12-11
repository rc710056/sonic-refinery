import { separateStemsHpss } from './hpssSplitter.ts';
import type { StemSet } from './stemTypes.ts';

let activeStemWorker: Worker | null = null;

export async function separateStemsHpssOffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
  onProgress?: (pct: number) => void,
): Promise<StemSet> {
  if (typeof Worker === 'undefined') {
    return separateStemsHpss(channels, sampleRate, onProgress);
  }

  return new Promise((resolve, reject) => {
    try {
      if (activeStemWorker) {
        activeStemWorker.terminate();
      }
      const worker = new Worker(new URL('../workers/stem.worker.ts', import.meta.url), {
        type: 'module',
      });
      activeStemWorker = worker;

      const copies = channels.map((ch) => new Float32Array(ch));
      const transfers = copies
        .map((c) => c.buffer)
        .filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);

      worker.onmessage = (
        event: MessageEvent<{ type: string; percent?: number; stems?: StemSet; error?: string }>,
      ) => {
        if (event.data.type === 'progress' && typeof event.data.percent === 'number') {
          onProgress?.(event.data.percent);
        } else if (event.data.type === 'complete' && event.data.stems) {
          worker.terminate();
          if (activeStemWorker === worker) activeStemWorker = null;
          resolve(event.data.stems);
        } else if (event.data.type === 'error') {
          worker.terminate();
          if (activeStemWorker === worker) activeStemWorker = null;
          reject(new Error(event.data.error ?? 'Stem separation failed.'));
        }
      };

      worker.onerror = () => {
        worker.terminate();
        if (activeStemWorker === worker) activeStemWorker = null;
        resolve(separateStemsHpss(channels, sampleRate, onProgress));
      };

      worker.postMessage({ channels: copies, sampleRate }, transfers);
    } catch {
      resolve(separateStemsHpss(channels, sampleRate, onProgress));
    }
  });
}
