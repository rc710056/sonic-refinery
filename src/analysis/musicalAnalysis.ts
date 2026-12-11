export interface MusicalAnalysisReport {
  bpm: number | null;
  key: string | null;
  scale: string | null;
  keyConfidence: number | null;
  tuningHz: number | null;
  tuningCents: number | null;
  ebur128IntegratedLufs: number | null;
  ebur128LraLu: number | null;
  notes: string[];
}

let activeMusicalWorker: Worker | null = null;

async function runFallbackSync(
  channels: readonly Float32Array[],
  sampleRate: number,
): Promise<MusicalAnalysisReport> {
  const { analyzeMusicalDescriptorsSync } = await import('./musicalExtractor.ts');
  return analyzeMusicalDescriptorsSync(channels, sampleRate);
}

export async function runMusicalAnalysisOffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
): Promise<MusicalAnalysisReport> {
  if (typeof Worker === 'undefined') {
    return runFallbackSync(channels, sampleRate);
  }

  return new Promise((resolve) => {
    try {
      if (activeMusicalWorker) {
        activeMusicalWorker.terminate();
      }
      const worker = new Worker(new URL('../workers/musical.worker.ts', import.meta.url), {
        type: 'module',
      });
      activeMusicalWorker = worker;

      const copies = channels.map((ch) => new Float32Array(ch));
      const transfers = copies
        .map((c) => c.buffer)
        .filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);

      worker.onmessage = (event: MessageEvent<{ type: string; report?: MusicalAnalysisReport }>) => {
        if (event.data.type === 'complete' && event.data.report) {
          worker.terminate();
          if (activeMusicalWorker === worker) activeMusicalWorker = null;
          resolve(event.data.report);
        } else if (event.data.type === 'error') {
          worker.terminate();
          if (activeMusicalWorker === worker) activeMusicalWorker = null;
          void runFallbackSync(channels, sampleRate).then(resolve);
        }
      };

      worker.onerror = () => {
        worker.terminate();
        if (activeMusicalWorker === worker) activeMusicalWorker = null;
        void runFallbackSync(channels, sampleRate).then(resolve);
      };

      worker.postMessage({ channels: copies, sampleRate }, transfers);
    } catch {
      void runFallbackSync(channels, sampleRate).then(resolve);
    }
  });
}
