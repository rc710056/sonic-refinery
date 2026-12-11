import type { AnalysisConfig, AnalysisReport } from '../types/analysis.ts';

export function runAnalysisOffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
  config: AnalysisConfig,
  onProgress?: (percent: number) => void,
): Promise<AnalysisReport> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), {
      type: 'module',
    });

    const copies = channels.map((ch) => new Float32Array(ch));
    const transfers = copies
      .map((ch) => ch.buffer)
      .filter((buf): buf is ArrayBuffer => buf instanceof ArrayBuffer);

    worker.onmessage = (
      event: MessageEvent<
        { type: 'progress'; percent: number } | { type: 'complete'; report: AnalysisReport }
      >,
    ) => {
      if (event.data.type === 'progress') {
        onProgress?.(event.data.percent);
      } else {
        worker.terminate();
        resolve(event.data.report);
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`Analysis failed: ${err.message}`));
    };

    worker.postMessage({ channels: copies, sampleRate, config }, transfers);
  });
}
