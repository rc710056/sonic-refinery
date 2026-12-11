export function encodeMp3OffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
  kbps: 128 | 192 | 256 | 320,
  onProgress?: (percent: number) => void,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/mp3Export.worker.ts', import.meta.url), {
      type: 'module',
    });

    const copies = channels.slice(0, 2).map((ch) => new Float32Array(ch));
    const transfers = copies
      .map((ch) => ch.buffer)
      .filter((buf): buf is ArrayBuffer => buf instanceof ArrayBuffer);

    worker.onmessage = (
      event: MessageEvent<
        | { type: 'progress'; percent: number }
        | { type: 'complete'; bytes: ArrayBuffer }
      >,
    ) => {
      if (event.data.type === 'progress') {
        onProgress?.(event.data.percent);
      } else {
        worker.terminate();
        onProgress?.(100);
        resolve(new Uint8Array(event.data.bytes));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`MP3 encoding failed: ${err.message}`));
    };

    worker.postMessage({ channels: copies, sampleRate, kbps }, transfers);
  });
}
